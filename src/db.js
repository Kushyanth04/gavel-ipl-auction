// SQLite persistence using Node's built-in node:sqlite (Node >= 22.13, no native deps).
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { PLAYERS } = require('./data/players');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'auction.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    country TEXT NOT NULL,
    overseas INTEGER NOT NULL,
    role TEXT NOT NULL,
    bat INTEGER NOT NULL,
    bowl INTEGER NOT NULL,
    bowl_type TEXT,
    bat_pos TEXT,
    rating INTEGER NOT NULL,
    base_price INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rooms (
    code TEXT PRIMARY KEY,
    host_id TEXT NOT NULL,
    status TEXT NOT NULL,
    settings_json TEXT NOT NULL,
    state_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS members (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    team_code TEXT,
    is_host INTEGER NOT NULL DEFAULT 0,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (room_code, user_id)
  );

  CREATE TABLE IF NOT EXISTS purchases (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    player_id INTEGER NOT NULL,
    team_code TEXT NOT NULL,
    price INTEGER NOT NULL,
    sold_at INTEGER NOT NULL,
    PRIMARY KEY (room_code, player_id)
  );

  CREATE TABLE IF NOT EXISTS lineups (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    team_code TEXT NOT NULL,
    lineup_json TEXT NOT NULL,
    submitted INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (room_code, team_code)
  );

  CREATE TABLE IF NOT EXISTS game_results (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    game_no INTEGER NOT NULL,
    stage TEXT NOT NULL,
    judge TEXT NOT NULL,
    winner TEXT,
    result_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (room_code, game_no, stage)
  );
`);

// Re-seed the player catalogue from src/data/players.js on every boot.
function seedPlayers() {
  const ins = db.prepare(`INSERT INTO players (id,name,country,overseas,role,bat,bowl,bowl_type,bat_pos,rating,base_price)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,country=excluded.country,overseas=excluded.overseas,role=excluded.role,
      bat=excluded.bat,bowl=excluded.bowl,bowl_type=excluded.bowl_type,bat_pos=excluded.bat_pos,rating=excluded.rating,base_price=excluded.base_price`);
  db.exec('BEGIN');
  for (const p of PLAYERS) {
    ins.run(p.id, p.name, p.country, p.overseas ? 1 : 0, p.role, p.bat, p.bowl, p.bowlType, p.batPos, p.rating, p.basePrice);
  }
  const keep = new Set(PLAYERS.map((p) => p.id));
  for (const { id } of db.prepare('SELECT id FROM players').all()) {
    if (!keep.has(id)) db.prepare('DELETE FROM players WHERE id = ?').run(id);
  }
  db.exec('COMMIT');
}
seedPlayers();

const stmts = {
  upsertRoom: db.prepare(`INSERT INTO rooms (code,host_id,status,settings_json,state_json,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(code) DO UPDATE SET host_id=excluded.host_id,status=excluded.status,settings_json=excluded.settings_json,
      state_json=excluded.state_json,updated_at=excluded.updated_at`),
  upsertMember: db.prepare(`INSERT INTO members (room_code,user_id,name,team_code,is_host,joined_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(room_code,user_id) DO UPDATE SET name=excluded.name,team_code=excluded.team_code,is_host=excluded.is_host`),
  insPurchase: db.prepare(`INSERT OR REPLACE INTO purchases (room_code,player_id,team_code,price,sold_at) VALUES (?,?,?,?,?)`),
  upsertLineup: db.prepare(`INSERT INTO lineups (room_code,team_code,lineup_json,submitted,updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(room_code,team_code) DO UPDATE SET lineup_json=excluded.lineup_json,submitted=excluded.submitted,updated_at=excluded.updated_at`),
  upsertResult: db.prepare(`INSERT OR REPLACE INTO game_results (room_code,game_no,stage,judge,winner,result_json,created_at) VALUES (?,?,?,?,?,?,?)`),
  delPurchase: db.prepare(`DELETE FROM purchases WHERE room_code = ? AND player_id = ?`),
  clearPurchases: db.prepare(`DELETE FROM purchases WHERE room_code = ?`),
  clearLineups: db.prepare(`DELETE FROM lineups WHERE room_code = ?`),
  recentRooms: db.prepare(`SELECT * FROM rooms WHERE updated_at > ?`),
  roomExists: db.prepare(`SELECT 1 FROM rooms WHERE code = ?`),
  purgeOld: db.prepare(`DELETE FROM rooms WHERE updated_at < ?`),
};

module.exports = {
  db,
  saveRoom(code, hostId, status, settings, state, createdAt) {
    stmts.upsertRoom.run(code, hostId, status, JSON.stringify(settings), JSON.stringify(state), createdAt, Date.now());
  },
  saveMember(code, m) {
    stmts.upsertMember.run(code, m.userId, m.name, m.team || null, m.isHost ? 1 : 0, m.joinedAt);
  },
  savePurchase(code, playerId, team, price) {
    stmts.insPurchase.run(code, playerId, team, price, Date.now());
  },
  saveLineup(code, team, lineup, submitted) {
    stmts.upsertLineup.run(code, team, JSON.stringify(lineup), submitted ? 1 : 0, Date.now());
  },
  saveResult(code, gameNo, stage, judge, result) {
    stmts.upsertResult.run(code, gameNo, stage, judge, result.winner || null, JSON.stringify(result), Date.now());
  },
  deletePurchase(code, playerId) {
    stmts.delPurchase.run(code, playerId);
  },
  clearPurchases(code) {
    stmts.clearPurchases.run(code);
    stmts.clearLineups.run(code);
  },
  loadRecentRooms(sinceMs) {
    return stmts.recentRooms.all(Date.now() - sinceMs);
  },
  roomExists(code) {
    return !!stmts.roomExists.get(code);
  },
  purgeOlderThan(ms) {
    stmts.purgeOld.run(Date.now() - ms);
  },
};
