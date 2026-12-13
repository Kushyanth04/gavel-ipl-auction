// Persistence. Rooms are kept in memory while they run; this module saves them so a server
// restart (Render's free plan restarts whenever it likes) brings every room back.
//
//   TURSO_DATABASE_URL + TURSO_AUTH_TOKEN set  -> a hosted Turso (libSQL) database, survives restarts
//   otherwise                                  -> a local SQLite file at DB_PATH (local dev, tests)
//
// Every write is fire-and-forget and goes through one queue, so writes land in order and a slow
// network never blocks the game. Room snapshots are coalesced: at most one write per room every
// ROOM_SAVE_MS, always with the latest state. On shutdown, flush() writes whatever is pending.
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { createClient } = require('@libsql/client');

const REMOTE = !!process.env.TURSO_DATABASE_URL;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'auction.db');
if (!REMOTE) fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const client = createClient(REMOTE
  ? { url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN }
  : { url: `file:${DB_PATH}` });
const ROOM_SAVE_MS = Number(process.env.ROOM_SAVE_MS || 2000);

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS room_snapshots (
    code TEXT PRIMARY KEY,
    host_id TEXT NOT NULL,
    status TEXT NOT NULL,
    state_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS game_results (
    room_code TEXT NOT NULL,
    game_no INTEGER NOT NULL,
    stage TEXT NOT NULL,
    judge TEXT NOT NULL,
    winner TEXT,
    result_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (room_code, game_no, stage)
  )`,
  // Player profiles: an ID the player picks plus a 4-digit PIN. uid is the device identity the game
  // already uses; signing in on a new phone hands that phone the same uid.
  `CREATE TABLE IF NOT EXISTS profiles (
    handle TEXT PRIMARY KEY,
    uid TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    pin_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  // One line per player per finished game. Kept forever (tiny); rooms themselves expire.
  `CREATE TABLE IF NOT EXISTS game_history (
    uid TEXT NOT NULL,
    room_code TEXT NOT NULL,
    game_no INTEGER NOT NULL,
    ts INTEGER NOT NULL,
    name TEXT NOT NULL,
    team TEXT NOT NULL,
    rank INTEGER NOT NULL,
    of_teams INTEGER NOT NULL,
    points REAL NOT NULL,
    champion INTEGER NOT NULL,
    oracles INTEGER NOT NULL,
    mission INTEGER,
    mega_score INTEGER,
    final_score INTEGER,
    best_buy TEXT,
    best_buy_price INTEGER,
    PRIMARY KEY (uid, room_code, game_no)
  )`,
  `CREATE INDEX IF NOT EXISTS game_history_uid ON game_history (uid, ts)`,
];

let chain = Promise.resolve();
let pendingWrites = 0;
function enqueue(label, fn) {
  pendingWrites++;
  chain = chain.then(fn).catch((e) => console.error(`db ${label} failed:`, e.message)).finally(() => { pendingWrites--; });
  return chain;
}

// latest snapshot waiting to be written, per room
const pendingRooms = new Map();
const roomTimers = new Map();
const lastRoomWrite = new Map();
function writeRoom(code) {
  roomTimers.delete(code);
  const row = pendingRooms.get(code);
  if (!row) return;
  pendingRooms.delete(code);
  lastRoomWrite.set(code, Date.now());
  enqueue('saveRoom', () => client.execute({
    sql: `INSERT INTO room_snapshots (code,host_id,status,state_json,created_at,updated_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(code) DO UPDATE SET host_id=excluded.host_id,status=excluded.status,state_json=excluded.state_json,updated_at=excluded.updated_at`,
    args: row,
  }));
}

const hashPin = (pin, salt = crypto.randomBytes(12).toString('hex')) => `${salt}:${crypto.scryptSync(String(pin), salt, 32).toString('hex')}`;
function pinMatches(pin, stored) {
  const [salt, hash] = String(stored).split(':');
  const a = Buffer.from(hashPin(pin, salt).split(':')[1], 'hex');
  const b = Buffer.from(hash || '', 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
  remote: REMOTE,
  async init() {
    for (const sql of SCHEMA) await client.execute(sql);
  },
  // Snapshot of a whole room (state_json carries everything the room needs to come back)
  saveRoom(code, hostId, status, _settings, state, createdAt) {
    pendingRooms.set(code, [code, hostId, status, JSON.stringify(state), createdAt, Date.now()]);
    if (roomTimers.has(code)) return;
    const wait = Math.max(0, ROOM_SAVE_MS - (Date.now() - (lastRoomWrite.get(code) || 0)));
    if (wait === 0) writeRoom(code);
    else roomTimers.set(code, setTimeout(() => writeRoom(code), wait));
  },
  saveResult(code, gameNo, stage, judge, result) {
    enqueue('saveResult', () => client.execute({
      sql: `INSERT OR REPLACE INTO game_results (room_code,game_no,stage,judge,winner,result_json,created_at) VALUES (?,?,?,?,?,?,?)`,
      args: [code, gameNo, stage, judge, result.winner || null, JSON.stringify(result), Date.now()],
    }));
  },
  // The room snapshot already holds members, purchases and lineups, so these are not stored separately
  saveMember() {},
  savePurchase() {},
  deletePurchase() {},
  saveLineup() {},
  clearPurchases() {},
  async loadRecentRooms(sinceMs) {
    const r = await client.execute({ sql: 'SELECT * FROM room_snapshots WHERE updated_at > ?', args: [Date.now() - sinceMs] });
    return r.rows;
  },
  purgeOlderThan(ms) {
    enqueue('purge', () => client.execute({ sql: 'DELETE FROM room_snapshots WHERE updated_at < ?', args: [Date.now() - ms] }));
  },
  // Write everything still pending (called on shutdown)
  async flush() {
    for (const code of [...pendingRooms.keys()]) {
      clearTimeout(roomTimers.get(code));
      writeRoom(code);
    }
    while (pendingWrites > 0) await chain;
  },

  // ---------- player profiles ----------
  async profileByUid(uid) {
    const r = await client.execute({ sql: 'SELECT handle,uid,name,created_at FROM profiles WHERE uid = ?', args: [uid] });
    return r.rows[0] || null;
  },
  async createProfile(handle, uid, name, pin) {
    const now = Date.now();
    await client.execute({
      sql: 'INSERT INTO profiles (handle,uid,name,pin_hash,created_at,updated_at) VALUES (?,?,?,?,?,?)',
      args: [handle, uid, name, hashPin(pin), now, now],
    });
  },
  async handleTaken(handle) {
    const r = await client.execute({ sql: 'SELECT 1 FROM profiles WHERE handle = ?', args: [handle] });
    return r.rows.length > 0;
  },
  // Returns the profile if the PIN is right, otherwise null
  async checkLogin(handle, pin) {
    const r = await client.execute({ sql: 'SELECT handle,uid,name,pin_hash FROM profiles WHERE handle = ?', args: [handle] });
    const p = r.rows[0];
    if (!p || !pinMatches(pin, p.pin_hash)) return null;
    return { handle: p.handle, uid: p.uid, name: p.name };
  },
  async resetPin(handle, pin) {
    const r = await client.execute({ sql: 'UPDATE profiles SET pin_hash = ?, updated_at = ? WHERE handle = ?', args: [hashPin(pin), Date.now(), handle] });
    return r.rowsAffected > 0;
  },
  // Guest games played on a phone move to the profile that signs in there
  async mergeHistory(fromUid, toUid) {
    if (!fromUid || fromUid === toUid) return;
    await client.execute({ sql: 'UPDATE OR IGNORE game_history SET uid = ? WHERE uid = ?', args: [toUid, fromUid] });
  },
  async renameProfile(uid, name) {
    await client.execute({ sql: 'UPDATE profiles SET name = ?, updated_at = ? WHERE uid = ?', args: [name, Date.now(), uid] });
  },
  // lines: one per player for a finished game
  recordGames(lines) {
    if (!lines.length) return;
    enqueue('recordGames', () => client.batch(lines.map((l) => ({
      sql: `INSERT OR REPLACE INTO game_history (uid,room_code,game_no,ts,name,team,rank,of_teams,points,champion,oracles,mission,mega_score,final_score,best_buy,best_buy_price)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      args: [l.uid, l.roomCode, l.gameNo, l.ts, l.name, l.team, l.rank, l.of, l.points, l.champion ? 1 : 0, l.oracles,
        l.mission == null ? null : l.mission ? 1 : 0, l.megaScore ?? null, l.finalScore ?? null, l.bestBuy || null, l.bestBuyPrice ?? null],
    })), 'write'));
  },
  async history(uid, limit = 10) {
    const r = await client.execute({ sql: 'SELECT * FROM game_history WHERE uid = ? ORDER BY ts DESC LIMIT ?', args: [uid, limit] });
    return r.rows.map((x) => ({ ...x }));
  },
  async stats(uid) {
    const r = await client.execute({
      sql: `SELECT COUNT(*) AS games, COALESCE(SUM(champion),0) AS wins, COALESCE(SUM(oracles),0) AS oracles,
        COALESCE(SUM(CASE WHEN mission = 1 THEN 1 ELSE 0 END),0) AS missions_done, COUNT(mission) AS missions,
        AVG(rank) AS avg_rank, AVG(COALESCE(final_score, mega_score)) AS avg_score, COALESCE(SUM(points),0) AS points,
        MAX(best_buy_price) AS biggest_price FROM game_history WHERE uid = ?`,
      args: [uid],
    });
    const s = { ...r.rows[0] };
    const fav = await client.execute({ sql: 'SELECT team, COUNT(*) AS n FROM game_history WHERE uid = ? GROUP BY team ORDER BY n DESC LIMIT 1', args: [uid] });
    s.favTeam = fav.rows[0]?.team || null;
    if (s.biggest_price != null) {
      const b = await client.execute({ sql: 'SELECT best_buy FROM game_history WHERE uid = ? AND best_buy_price = ? LIMIT 1', args: [uid, s.biggest_price] });
      s.biggestBuy = b.rows[0]?.best_buy || null;
    }
    return s;
  },
  async close() {
    await this.flush();
    client.close();
  },
};
