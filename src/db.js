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
  // Friend groups: a name, a join code, and members (anyone with a player ID)
  `CREATE TABLE IF NOT EXISTS friend_groups (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS group_members (
    code TEXT NOT NULL,
    uid TEXT NOT NULL,
    added_by TEXT,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (code, uid)
  )`,
  `CREATE INDEX IF NOT EXISTS group_members_uid ON group_members (uid)`,
  // One line per finished game: totals for the season wrapped and the three highlight cards
  `CREATE TABLE IF NOT EXISTS game_summaries (
    room_code TEXT NOT NULL,
    game_no INTEGER NOT NULL,
    ts INTEGER NOT NULL,
    group_code TEXT,
    spend INTEGER,
    sold INTEGER,
    wars INTEGER,
    trades INTEGER,
    highlights_json TEXT,
    PRIMARY KEY (room_code, game_no)
  )`,
  `CREATE INDEX IF NOT EXISTS game_summaries_group ON game_summaries (group_code)`,
  // Each member's crest in a group, and the group season it was picked in (locked until it ends)
  `CREATE TABLE IF NOT EXISTS group_crests (
    code TEXT NOT NULL,
    uid TEXT NOT NULL,
    crest TEXT NOT NULL,
    season INTEGER NOT NULL,
    picked_at INTEGER NOT NULL,
    PRIMARY KEY (code, uid)
  )`,
];
// columns added after the first release (ALTER fails harmlessly once they exist)
const ADDED_COLUMNS = [
  'ALTER TABLE game_history ADD COLUMN mega_points REAL',
  'ALTER TABLE game_history ADD COLUMN final_points REAL',
  'ALTER TABLE game_history ADD COLUMN mission_text TEXT',
  'ALTER TABLE friend_groups ADD COLUMN room_code TEXT',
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
    for (const sql of ADDED_COLUMNS) {
      try { await client.execute(sql); } catch (e) { if (!/duplicate column/i.test(e.message)) throw e; }
    }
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
  // a room the host ended: drop any pending save and the snapshot
  deleteRoom(code) {
    pendingRooms.delete(code);
    clearTimeout(roomTimers.get(code));
    roomTimers.delete(code);
    enqueue('deleteRoom', () => client.execute({ sql: 'DELETE FROM room_snapshots WHERE code = ?', args: [code] }));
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
      sql: `INSERT OR REPLACE INTO game_history (uid,room_code,game_no,ts,name,team,rank,of_teams,points,champion,oracles,mission,mega_score,final_score,best_buy,best_buy_price,mega_points,final_points,mission_text)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      args: [l.uid, l.roomCode, l.gameNo, l.ts, l.name, l.team, l.rank, l.of, l.points, l.champion ? 1 : 0, l.oracles,
        l.mission == null ? null : l.mission ? 1 : 0, l.megaScore ?? null, l.finalScore ?? null, l.bestBuy || null, l.bestBuyPrice ?? null,
        l.megaPoints ?? null, l.finalPoints ?? null, l.missionText || null],
    })), 'write'));
  },
  recordSummary(x) {
    if (!x) return;
    enqueue('recordSummary', () => client.execute({
      sql: `INSERT OR REPLACE INTO game_summaries (room_code,game_no,ts,group_code,spend,sold,wars,trades,highlights_json) VALUES (?,?,?,?,?,?,?,?,?)`,
      args: [x.roomCode, x.gameNo, x.ts, x.groupCode || null, x.spend, x.sold, x.wars, x.trades, JSON.stringify(x.highlights || null)],
    }));
  },
  // resolves once every queued write so far has landed
  async writesDone() {
    while (pendingWrites > 0) await chain;
  },
  // Everything a group's seasons are built from: members, their history lines, and game summaries
  async groupSeasonData(code) {
    const g = await this.group(code);
    if (!g) return null;
    const m = await client.execute({
      sql: 'SELECT p.uid, p.handle, p.name FROM group_members gm JOIN profiles p ON p.uid = gm.uid WHERE gm.code = ?',
      args: [code],
    });
    const members = m.rows.map((x) => ({ ...x }));
    if (!members.length) return { group: g, members, rows: [], summaries: [] };
    const marks = members.map(() => '?').join(',');
    const h = await client.execute({ sql: `SELECT * FROM game_history WHERE uid IN (${marks})`, args: members.map((x) => x.uid) });
    const rows = h.rows.map((x) => ({ ...x }));
    const rooms = [...new Set(rows.map((x) => x.room_code))];
    let summaries = [];
    if (rooms.length) {
      const sm = await client.execute({ sql: `SELECT * FROM game_summaries WHERE room_code IN (${rooms.map(() => '?').join(',')})`, args: rooms });
      summaries = sm.rows.map((x) => ({ ...x }));
    }
    return { group: g, members, rows, summaries };
  },
  async history(uid, limit = 10) {
    const r = await client.execute({ sql: 'SELECT * FROM game_history WHERE uid = ? ORDER BY ts DESC LIMIT ?', args: [uid, limit] });
    return r.rows.map((x) => ({ ...x }));
  },
  async stats(uid) {
    const r = await client.execute({
      sql: `SELECT COUNT(*) AS games, COALESCE(SUM(champion),0) AS wins, COALESCE(SUM(oracles),0) AS oracles,
        COALESCE(SUM(CASE WHEN mission = 1 THEN 1 ELSE 0 END),0) AS missions_done, COUNT(mission) AS missions,
        COALESCE(SUM(points),0) AS points,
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
  // ---------- friend groups ----------
  async createGroup(code, name, uid) {
    const now = Date.now();
    await client.batch([
      { sql: 'INSERT INTO friend_groups (code,name,created_by,created_at) VALUES (?,?,?,?)', args: [code, name, uid, now] },
      { sql: 'INSERT INTO group_members (code,uid,added_by,joined_at) VALUES (?,?,?,?)', args: [code, uid, uid, now] },
    ], 'write');
  },
  async group(code) {
    const r = await client.execute({ sql: 'SELECT code,name,created_by,room_code FROM friend_groups WHERE code = ?', args: [code] });
    return r.rows[0] ? { ...r.rows[0] } : null;
  },
  async groupSize(code) {
    const r = await client.execute({ sql: 'SELECT COUNT(*) AS n FROM group_members WHERE code = ?', args: [code] });
    return Number(r.rows[0].n);
  },
  async groupCount(uid) {
    const r = await client.execute({ sql: 'SELECT COUNT(*) AS n FROM group_members WHERE uid = ?', args: [uid] });
    return Number(r.rows[0].n);
  },
  async inGroup(code, uid) {
    const r = await client.execute({ sql: 'SELECT 1 FROM group_members WHERE code = ? AND uid = ?', args: [code, uid] });
    return r.rows.length > 0;
  },
  async addToGroup(code, uid, addedBy) {
    await client.execute({ sql: 'INSERT OR IGNORE INTO group_members (code,uid,added_by,joined_at) VALUES (?,?,?,?)', args: [code, uid, addedBy, Date.now()] });
  },
  async leaveGroup(code, uid) {
    await client.execute({ sql: 'DELETE FROM group_members WHERE code = ? AND uid = ?', args: [code, uid] });
    await client.execute({ sql: 'DELETE FROM group_crests WHERE code = ? AND uid = ?', args: [code, uid] });
    // an empty group goes away
    const left = await this.groupSize(code);
    if (!left) await client.execute({ sql: 'DELETE FROM friend_groups WHERE code = ?', args: [code] });
  },
  async allGroups() {
    const r = await client.execute('SELECT code,name FROM friend_groups');
    return r.rows.map((x) => ({ ...x }));
  },
  async groupByRoom(roomCode) {
    const r = await client.execute({ sql: 'SELECT code,name,room_code FROM friend_groups WHERE room_code = ?', args: [roomCode] });
    return r.rows[0] ? { ...r.rows[0] } : null;
  },
  // Who runs the group: whoever made it, or if they've left, the member who joined first
  async groupOwner(code) {
    const g = await this.group(code);
    if (!g) return null;
    if (await this.inGroup(code, g.created_by)) return g.created_by;
    const r = await client.execute({ sql: 'SELECT uid FROM group_members WHERE code = ? ORDER BY joined_at LIMIT 1', args: [code] });
    return r.rows[0]?.uid || null;
  },
  async removeFromGroup(code, uid) {
    await client.execute({ sql: 'DELETE FROM group_members WHERE code = ? AND uid = ?', args: [code, uid] });
    await client.execute({ sql: 'DELETE FROM group_crests WHERE code = ? AND uid = ?', args: [code, uid] });
  },
  // crest picks of the group's current members
  async groupCrests(code) {
    const r = await client.execute({
      sql: 'SELECT c.uid, c.crest, c.season FROM group_crests c JOIN group_members m ON m.code = c.code AND m.uid = c.uid WHERE c.code = ?',
      args: [code],
    });
    return r.rows.map((x) => ({ ...x }));
  },
  async setCrest(code, uid, crest, season) {
    await client.execute({
      sql: `INSERT INTO group_crests (code,uid,crest,season,picked_at) VALUES (?,?,?,?,?)
        ON CONFLICT(code,uid) DO UPDATE SET crest=excluded.crest, season=excluded.season, picked_at=excluded.picked_at`,
      args: [code, uid, crest, season, Date.now()],
    });
  },
  async setGroupRoom(code, roomCode) {
    await client.execute({ sql: 'UPDATE friend_groups SET room_code = ? WHERE code = ?', args: [roomCode, code] });
  },
  async profileByHandle(handle) {
    const r = await client.execute({ sql: 'SELECT handle,uid,name FROM profiles WHERE handle = ?', args: [handle] });
    return r.rows[0] ? { ...r.rows[0] } : null;
  },
  // Every group this player is in, each with a leaderboard over all of its members' games
  async groupsFor(uid) {
    const gs = await client.execute({
      sql: 'SELECT g.code, g.name, g.room_code FROM friend_groups g JOIN group_members m ON m.code = g.code WHERE m.uid = ? ORDER BY m.joined_at',
      args: [uid],
    });
    const out = [];
    for (const g of gs.rows) {
      const lb = await client.execute({
        sql: `SELECT p.handle, p.name, m.uid, COUNT(h.uid) AS games, COALESCE(SUM(h.champion),0) AS wins,
            COALESCE(SUM(h.points),0) AS points, COALESCE(SUM(h.oracles),0) AS oracles,
            COALESCE(SUM(CASE WHEN h.mission = 1 THEN 1 ELSE 0 END),0) AS missions_done, COUNT(h.mission) AS missions
          FROM group_members m JOIN profiles p ON p.uid = m.uid LEFT JOIN game_history h ON h.uid = m.uid
          WHERE m.code = ? GROUP BY m.uid ORDER BY wins DESC, points DESC, games DESC`,
        args: [g.code],
      });
      out.push({ code: g.code, name: g.name, roomCode: g.room_code || null, members: lb.rows.map((x) => ({ ...x, me: x.uid === uid, uid: undefined })) });
    }
    return out;
  },
  async close() {
    await this.flush();
    client.close();
  },
};
