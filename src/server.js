const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const zlib = require('node:zlib');
const express = require('express');
const compression = require('compression');
const { Server } = require('socket.io');
const store = require('./db');
const { PLAYERS } = require('./data/players');
const { TEAMS, DEFAULT_SETTINGS, SETTING_LIMITS } = require('./game/constants');
const { Room, GameError } = require('./game/room');
const REACTIONS = ['🔥', '😂', '💸', '🤡'];
// one-tap banter lines that float up with the sender's team and name
const BANTER = ['Paisa barbaad 💸', 'Steal deal! 🤑', 'Overpaid much? 😂', 'Enti ra idi? 🤦',
  'Dabbulu chetlaku kaayavu ra 💸', 'Thaggedhe le 😤', 'Mass ra mama 🔥', 'Pakka steal ra idhi 🤑',
  'Inka penchu chuddam 😏', 'Budget ayipoyindha? 😂', 'Asalu em kontunnav ra? 🤡', 'Ayyo paapam 😢'];
const { LineupError } = require('./game/lineup');
const { buildPrompt, parseReply, heuristicJudge } = require('./game/judge');
const seasons = require('./game/seasons');
const crests = require('./game/crests');

const PORT = Number(process.env.PORT) || 3000;
// ---------- WebRTC ICE servers for voice chat ----------
// STUN alone works when both people are on friendly networks. Phones on mobile data or strict
// Wi-Fi usually need a TURN relay. Supported (all optional, combine freely):
//   METERED_TURN_URL   https://<app>.metered.live/api/v1/turn/credentials?apiKey=...  (Metered Open Relay, free tier)
//   CF_TURN_KEY_ID + CF_TURN_API_TOKEN   Cloudflare Realtime TURN key (free tier)
//   ICE_SERVERS        raw JSON array of ICE servers
//   TURN_URL + TURN_USERNAME + TURN_CREDENTIAL   one static TURN server
function staticIceServers() {
  if (process.env.ICE_SERVERS) {
    try { return JSON.parse(process.env.ICE_SERVERS); } catch { console.error('ICE_SERVERS is not valid JSON'); }
  }
  const list = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
  if (process.env.TURN_URL) {
    list.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
  }
  return list;
}
const hasRelayConfig = () => !!(process.env.METERED_TURN_URL || (process.env.CF_TURN_KEY_ID && process.env.CF_TURN_API_TOKEN)
  || process.env.TURN_URL || /turn:/.test(process.env.ICE_SERVERS || ''));

let iceCache = { at: 0, list: null };
async function iceServers() {
  if (iceCache.list && Date.now() - iceCache.at < 6 * 3600 * 1000) return iceCache.list;
  const list = staticIceServers();
  const grab = async (label, fn) => {
    try {
      const extra = await fn();
      if (Array.isArray(extra) && extra.length) list.push(...extra);
    } catch (e) {
      console.error(`${label} TURN credentials failed:`, e.message);
    }
  };
  if (process.env.METERED_TURN_URL) {
    await grab('Metered', async () => {
      const r = await fetch(process.env.METERED_TURN_URL, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });
  }
  if (process.env.CF_TURN_KEY_ID && process.env.CF_TURN_API_TOKEN) {
    await grab('Cloudflare', async () => {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${process.env.CF_TURN_KEY_ID}/credentials/generate-ice-servers`, {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${process.env.CF_TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 86400 }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      // browsers block port 53, so drop those URLs
      return (data.iceServers ? [].concat(data.iceServers) : []).map((s) => ({
        ...s, urls: [].concat(s.urls).filter((u) => !/:53(\?|$)/.test(u)),
      })).filter((s) => s.urls.length);
    });
  }
  const relayed = list.some((s) => [].concat(s.urls).some((u) => /^turns?:/.test(u)));
  // only cache when the relay fetch worked, so a temporary failure is retried next time
  if (relayed || !hasRelayConfig()) iceCache = { at: Date.now(), list };
  return list;
}

const catalog = new Map(PLAYERS.map((p) => [p.id, p]));
// the judge's detailed line stays on the server
const PUBLIC_PLAYERS = PLAYERS.map(({ judgeDesc, ...p }) => p);
const rooms = new Map();

const app = express();
const server = http.createServer(app);
// WebSocket compression stays on for places that pass it through (it doesn't survive Render's proxy).
const io = new Server(server, {
  pingInterval: 10000,
  pingTimeout: 8000,
  perMessageDeflate: { threshold: 512, zlibDeflateOptions: { level: 6, memLevel: 8 } },
  httpCompression: { threshold: 512 },
});

// ---------- state fan-out (coalesced to one push per tick per room) ----------
// Bandwidth: Render's proxy doesn't pass WebSocket compression through, so the game does its own.
// Phones that ask for it (auth.delta) get only the parts of the state that changed since the last
// push to that connection ("sd"), and when they can unpack deflate (auth.z) anything bigger than a
// few hundred bytes goes out compressed ("sz"). Older pages still get the whole state ("state").
const bw = { full: 0, sent: 0, pushes: 0, since: Date.now(), conns: 0, deltaConns: 0, zConns: 0, wsDeflate: 0 };
function pushState(sock, state, parts) {
  if (!sock.data.delta) {
    const j = JSON.stringify(state);
    bw.full += j.length; bw.sent += j.length; bw.pushes++;
    sock.emit('state', state);
    return;
  }
  let sent = sock.data.sent;
  const full = !sent;
  if (full) sent = sock.data.sent = new Map();
  const changed = [];
  let fullLen = 2;
  for (const [k, j] of parts) {
    fullLen += k.length + j.length + 4;
    if (sent.get(k) !== j) { changed.push(`${JSON.stringify(k)}:${j}`); sent.set(k, j); }
  }
  const del = [];
  for (const k of sent.keys()) if (!parts.has(k)) del.push(k);
  for (const k of del) sent.delete(k);
  const body = `{${full ? '"f":1,' : ''}"p":{${changed.join(',')}}${del.length ? `,"d":${JSON.stringify(del)}` : ''}}`;
  bw.full += fullLen; bw.pushes++;
  if (sock.data.z && body.length > 300) {
    const z = zlib.deflateRawSync(body, { level: 9 });
    bw.sent += z.length;
    sock.emit('sz', z);
  } else {
    bw.sent += body.length;
    sock.emit('sd', body);
  }
}
const pending = new Set();
function emitRoom(room) {
  if (pending.has(room)) return;
  pending.add(room);
  setImmediate(() => {
    pending.delete(room);
    for (const m of room.members.values()) {
      if (!m.sockets.size) continue;
      const state = room.stateFor(m.userId);
      let parts = null;
      for (const sid of m.sockets) {
        const sock = io.sockets.sockets.get(sid);
        if (!sock) continue;
        if (sock.data.delta && !parts) {
          parts = new Map();
          for (const [k, v] of Object.entries(state)) if (v !== undefined) parts.set(k, JSON.stringify(v));
        }
        pushState(sock, state, parts);
      }
    }
  });
}
// one line an hour in the Render log: how much state went out and how much the savings cut
setInterval(() => {
  if (!bw.pushes) { bw.since = Date.now(); return; }
  const mb = (n) => (n / 1048576).toFixed(1);
  console.log(`Bandwidth: ${mb(bw.sent)} MB of game updates sent in the last ${Math.round((Date.now() - bw.since) / 60000)} min (${mb(bw.full)} MB without savings, ${bw.pushes} pushes). Connections ${bw.conns}: ${bw.deltaConns} changes-only, ${bw.zConns} compressed, ${bw.wsDeflate} offered WebSocket compression.`);
  Object.assign(bw, { full: 0, sent: 0, pushes: 0, since: Date.now(), conns: 0, deltaConns: 0, zConns: 0, wsDeflate: 0 });
}, 60 * 60 * 1000).unref();
function fxRoom(room, event) {
  io.to(`room:${room.code}`).emit('fx', event);
}

function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let code = '';
    for (let i = 0; i < 6; i++) code += alphabet[crypto.randomInt(alphabet.length)];
    if (!rooms.has(code)) return code;
  }
}

function wire(room) {
  room.fx = fxRoom;
  // a finished game adds one line per player to their profile history, plus the game's totals;
  // once they're saved, a group room's season standings are worked out again
  room.onGameFinal = (lines, summary) => {
    store.recordGames(lines);
    store.recordSummary(summary);
    store.writesDone().then(() => refreshSeason(room));
  };
  return room;
}

// ---------- group seasons ----------
async function loadSeasons(code) {
  const d = await store.groupSeasonData(code);
  if (!d) return null;
  return { group: d.group, members: d.members, seasons: seasons.buildSeasons({ code, roomCode: d.group.room_code, members: d.members, rows: d.rows, summaries: d.summaries }) };
}
// One line per group in the logs at startup: where each group's season stands
async function logSeasons() {
  try {
    for (const g of await store.allGroups()) {
      const x = await loadSeasons(g.code);
      if (!x) continue;
      const done = x.seasons.filter((s) => s.complete).length;
      const cur = x.seasons[x.seasons.length - 1];
      console.log(`Season check: ${g.name} has ${done} finished season(s); season ${cur.no} has ${cur.games} of ${cur.of} games`);
    }
  } catch (e) {
    console.error('season check failed', e.message);
  }
}
// A group room shows the group's season: the one in progress, or the one its last game finished
async function refreshSeason(room) {
  try {
    if (!room.groupCode) {
      const g = await store.groupByRoom(room.code);
      if (!g) return;
      room.groupCode = g.code;
      room.groupName = g.name;
    }
    const x = await loadSeasons(room.groupCode);
    if (!x) return;
    const latest = x.seasons.filter((s) => s.games).slice(-1)[0] || x.seasons[x.seasons.length - 1];
    const picks = await store.groupCrests(room.groupCode);
    room.crests = Object.fromEntries(picks.map((p) => [p.uid, p.crest]));
    room.season = {
      code: room.groupCode, name: x.group.name, no: latest.no, games: latest.games, of: latest.of,
      complete: latest.complete, champion: latest.awards.champion?.name || null, rows: latest.rows,
    };
    room.touch();
  } catch (e) {
    console.error('season refresh failed', room.code, e.message);
  }
}
function makeRoom(code, hostId) {
  const room = wire(new Room({ code, hostId, catalog, emit: emitRoom }));
  store.saveRoom(code, hostId, room.status, room.settings, room.toJSON(), room.createdAt);
  rooms.set(code, room);
  return room;
}

// Bring back rooms touched in the last 3 days (after a restart, before anyone can connect)
async function restoreRooms() {
  for (const row of await store.loadRecentRooms(3 * 24 * 3600 * 1000)) {
    try {
      const room = wire(Room.fromJSON(row.code, row.host_id, JSON.parse(row.state_json), catalog, emitRoom));
      rooms.set(row.code, room);
      if (Date.now() - Number(row.updated_at) < 6 * 3600 * 1000 && room.status !== 'lobby') {
        room.addChat(null, `⚡ The server restarted, but your game was saved.${room.status === 'auction' ? ' Host: tap Resume to carry on.' : ''}`);
      }
    } catch (e) {
      console.error('Could not restore room', row.code, e.message);
    }
  }
  console.log(`Restored ${rooms.size} room(s) from ${store.remote ? 'Turso' : 'the local database'}`);
  for (const room of rooms.values()) refreshSeason(room);
  logSeasons();
}

// ---------- HTTP ----------
// gzip pages, scripts and JSON (app.js and the player list shrink to about a fifth)
app.use(compression({ threshold: 1024 }));
app.use(express.json());
// Build version: phones running an older saved copy of the page reload once when it changes
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const APP_JS = fs.readFileSync(path.join(PUBLIC_DIR, 'app.js'), 'utf8');
const VERSION = crypto.createHash('sha1')
  .update(APP_JS).update(fs.readFileSync(path.join(PUBLIC_DIR, 'styles.css'))).update(fs.readFileSync(path.join(PUBLIC_DIR, 'icons.js')))
  .digest('hex').slice(0, 10);
app.get('/api/health', (_req, res) => { res.set('Cache-Control', 'no-store'); res.json({ ok: true, rooms: rooms.size, v: VERSION }); });
app.get('/app.js', (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.type('application/javascript').send(`window.GAVEL_V=${JSON.stringify(VERSION)};\n${APP_JS}`);
});
app.get('/api/meta', (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.json({ players: PUBLIC_PLAYERS, teams: TEAMS, defaults: DEFAULT_SETTINGS, limits: SETTING_LIMITS, iceServers: staticIceServers(), voiceRelay: hasRelayConfig(), reactions: REACTIONS, banter: BANTER });
});
app.get('/api/ice', async (_req, res) => {
  const list = await iceServers();
  res.set('Cache-Control', 'no-store');
  res.json({ iceServers: list, relay: list.some((s) => [].concat(s.urls).some((u) => /^turns?:/.test(u))) });
});
app.get('/api/rooms/:code', (req, res) => {
  const room = rooms.get(String(req.params.code).toUpperCase());
  if (!room) return res.status(404).json({ error: 'Room not found' });
  res.json({
    code: room.code, status: room.status, members: room.members.size, taken: room.claimedTeams,
    // seats for "rejoin as" on the join screen (names and teams only)
    seats: [...room.members.values()].filter((m) => m.team && !m.bot).map((m) => ({ name: m.name, team: m.team, online: m.sockets.size > 0 })),
  });
});
app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  // the offline copy (sw.js) and the page itself are always checked for updates
  setHeaders: (res, file) => { if (/sw\.js$|\.html$/.test(file)) res.set('Cache-Control', 'no-cache'); },
}));
app.get('/room/:code', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// Host ends the room for everyone
function closeRoom(r, byName) {
  r.closed = true;
  r.dispose();
  io.to([`room:${r.code}`, `voice:${r.code}`]).emit('room:ended', { by: byName });
  io.in(`room:${r.code}`).socketsLeave(`room:${r.code}`);
  io.in(`voice:${r.code}`).socketsLeave(`voice:${r.code}`);
  rooms.delete(r.code);
  store.deleteRoom(r.code);
  console.log(`Room ${r.code} ended by the host`);
}

// What the home screen shows about a group's room, if it's still running
function liveRoom(code) {
  const r = code && rooms.get(code);
  if (!r) return null;
  const people = [...r.members.values()].filter((m) => !m.bot);
  return { code: r.code, status: r.status, people: people.length, online: people.filter((m) => m.sockets.size > 0).length };
}

// ---------- sockets ----------
io.on('connection', (socket) => {
  const auth = socket.handshake.auth || {};
  socket.data.delta = auth.delta === 1;
  socket.data.z = socket.data.delta && auth.z === 1;
  socket.data.sent = null;
  bw.conns++;
  if (socket.data.delta) bw.deltaConns++;
  if (socket.data.z) bw.zConns++;
  if (/permessage-deflate/.test(socket.request.headers['sec-websocket-extensions'] || '')) bw.wsDeflate++;
  // the page lost track of the game (left a room, reloaded part of it): start again from a full state
  socket.on('state:resync', () => { socket.data.sent = null; if (room && !room.closed) emitRoom(room); });
  let userId = null;
  let room = null;
  let voiceRoom = null; // voice can outlive being on the room screen (exit to home keeps talking)

  const handle = (event, fn) => {
    socket.on(event, async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const out = await fn(payload || {});
        reply({ ok: true, ...(out || {}) });
      } catch (e) {
        if (!(e instanceof GameError) && !(e instanceof LineupError)) console.error(event, e);
        reply({ ok: false, error: e instanceof GameError || e instanceof LineupError ? e.message : 'Something went wrong.' });
      }
    });
  };
  const needRoom = () => {
    if (room?.closed) { room = null; throw new GameError('This room has ended.'); }
    if (!room || !userId) throw new GameError('Join a room first.');
    return room;
  };
  const attach = (r, uid, name, claimTeam) => {
    socket.data.sent = null; // first push after joining is the full game
    if (voiceRoom && voiceRoom !== r) { dropVoice(); socket.emit('voice:closed'); }
    if (room && room !== r) {
      room.leaveSocket(userId, socket.id);
      socket.leave(`room:${room.code}`);
    }
    room = r;
    userId = uid;
    socket.join(`room:${r.code}`);
    return r.join(uid, name, socket.id, claimTeam);
  };
  const cleanId = (id) => {
    const s = String(id || '');
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(s)) throw new GameError('Bad player id. Refresh the page.');
    return s;
  };

  handle('room:create', ({ userId: uid, name, team }) => {
    uid = cleanId(uid);
    const r = makeRoom(newCode(), uid);
    attach(r, uid, name);
    if (team) r.pickTeam(uid, team);
    r.addChat(null, `${r.members.get(uid).name} created the room.`);
    return { code: r.code };
  });
  handle('room:join', ({ code, userId: uid, name, claimTeam }) => {
    uid = cleanId(uid);
    const r = rooms.get(String(code || '').toUpperCase().trim());
    if (!r) throw new GameError('Room not found. Check the code.');
    const isNew = !r.members.has(uid);
    if (isNew && r.status !== 'lobby' && r.members.size >= 16 && !claimTeam) throw new GameError('Room is full.');
    const m = attach(r, uid, name, claimTeam ? String(claimTeam) : null);
    if (m.reclaimed) {
      delete m.reclaimed;
      r.addChat(null, `${m.name} is back${m.team ? ` (${m.team})` : ''}.`);
    } else if (isNew) r.addChat(null, `${m.name} joined${r.status !== 'lobby' ? ' as a spectator' : ''}.`);
    return { code: r.code, team: m.team || null };
  });

  handle('team:pick', ({ team }) => needRoom().pickTeam(userId, team ?? null));
  handle('settings:update', (patch) => needRoom().updateSettings(userId, patch));
  // Chat: short messages also float across everyone's screen for a few seconds (one every 5 s each)
  let lastFloat = 0;
  handle('chat', ({ text }) => {
    const r = needRoom();
    r.addChat(userId, text);
    const t = String(text || '').trim();
    const now = Date.now();
    if (t && t.length <= 40 && now - lastFloat >= 5000) {
      lastFloat = now;
      const m = r.members.get(userId);
      io.to(`room:${r.code}`).emit('float', { kind: 'chat', text: t, userId, name: m?.name || '', team: m?.team || null });
    }
  });
  // Emoji reactions and banter: relayed live, never stored. One per person every 2 seconds.
  let lastReact = 0;
  handle('banter', ({ i }) => {
    const r = needRoom();
    const line = BANTER[Number(i)];
    if (!line) throw new GameError('Unknown line.');
    const now = Date.now();
    if (now - lastReact < 2000) return { throttled: true };
    lastReact = now;
    const m = r.members.get(userId);
    io.to(`room:${r.code}`).emit('float', { kind: 'banter', text: line, userId, name: m?.name || '', team: m?.team || null });
  });
  handle('react', ({ emoji }) => {
    const r = needRoom();
    if (!REACTIONS.includes(emoji)) throw new GameError('Unknown reaction.');
    const now = Date.now();
    if (now - lastReact < 2000) return { throttled: true };
    lastReact = now;
    const m = r.members.get(userId);
    io.to(`room:${r.code}`).emit('react', { emoji, userId, name: m?.name || '', team: m?.team || null });
  });
  handle('rtm:decide', ({ use }) => needRoom().rtmDecide(userId, use));
  handle('rtm:raise', ({ amount }) => needRoom().rtmRaise(userId, amount == null ? null : amount));
  handle('auction:start', () => needRoom().startAuction(userId));
  handle('bid', ({ amount }) => needRoom().bid(userId, amount));
  handle('pass', () => needRoom().pass(userId));
  handle('wish:toggle', ({ playerId }) => needRoom().toggleWish(userId, playerId));
  handle('done:toggle', () => needRoom().toggleDone(userId));
  handle('host:pause', () => needRoom().pause(userId));
  handle('host:resume', () => needRoom().resume(userId));
  handle('host:skip', () => needRoom().skip(userId));
  handle('host:skipSet', () => needRoom().skipSet(userId));
  handle('host:dropSets', ({ sets }) => needRoom().dropSets(userId, sets));
  handle('host:reshuffle', () => needRoom().reshuffle(userId));
  handle('host:accelerate', () => needRoom().accelerate(userId));
  handle('host:end', () => needRoom().endAuction(userId));
  handle('host:reopen', () => needRoom().backToAuction(userId));
  handle('host:claim', () => needRoom().claimHost(userId));

  // ---------- player profiles (ID + 4-digit PIN, no email) ----------
  const cleanHandle = (h) => {
    const s = String(h || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,16}$/.test(s)) throw new GameError('Player IDs are 3 to 16 letters, numbers or _ (like kush07).');
    return s;
  };
  const cleanPin = (p) => {
    const s = String(p || '').trim();
    if (!/^[0-9]{4}$/.test(s)) throw new GameError('The PIN is 4 digits.');
    return s;
  };
  handle('profile:get', async ({ userId: uid }) => {
    uid = cleanId(uid);
    const [profile, stats, history] = await Promise.all([store.profileByUid(uid), store.stats(uid), store.history(uid, 30)]);
    const groups = profile ? await store.groupsFor(uid) : [];
    for (const g of groups) {
      g.live = liveRoom(g.roomCode);
      g.owner = (await store.groupOwner(g.code)) === uid;
      delete g.roomCode;
      try {
        const x = await loadSeasons(g.code);
        g.season = x ? seasons.seasonView(x.seasons, uid) : null;
        const live = x ? x.seasons[x.seasons.length - 1].no : 1;
        const picks = await store.groupCrests(g.code);
        const handleOf = new Map((x?.members || []).map((m) => [m.uid, m.handle]));
        g.crests = Object.fromEntries(picks.filter((p) => handleOf.has(p.uid)).map((p) => [handleOf.get(p.uid), p.crest]));
        g.myCrest = crests.crestState(picks.find((p) => p.uid === uid), live);
        g.liveSeason = live;
      } catch (e) {
        console.error('season view failed', g.code, e.message);
        g.season = null;
      }
    }
    return { profile: profile ? { handle: profile.handle, name: profile.name } : null, stats, history, groups };
  });
  handle('profile:rename', async ({ userId: uid, name }) => {
    const me = await needProfile(uid);
    name = String(name || '').trim().slice(0, 20);
    if (!name) throw new GameError('Enter a name.');
    await store.renameProfile(me.uid, name);
    return { name };
  });
  // Anyone's stats card by their player ID (home screen "Find a player", group leaderboards)
  handle('profile:lookup', async ({ handle: h }) => {
    const p = await store.profileByHandle(String(h || '').trim().toLowerCase());
    if (!p) throw new GameError(`No player with the ID "${String(h || '').trim()}".`);
    const [stats, history] = await Promise.all([store.stats(p.uid), store.history(p.uid, 10)]);
    return { name: p.name, profile: { handle: p.handle }, stats, history };
  });
  // A room for a group: reuses the group's room while it's still around, otherwise makes a new one
  handle('group:room', async ({ userId: uid, code }) => {
    const me = await needProfile(uid);
    code = cleanGroupCode(code);
    const g = await store.group(code);
    if (!g || !(await store.inGroup(code, me.uid))) throw new GameError('You are not in that group.');
    if (g.room_code && rooms.has(g.room_code)) {
      const ex = rooms.get(g.room_code);
      if (!ex.groupCode) { ex.groupCode = code; ex.groupName = g.name; refreshSeason(ex); }
      return { code: g.room_code, existing: true };
    }
    const r = makeRoom(newCode(), me.uid);
    r.groupName = g.name;
    r.groupCode = code;
    r.addChat(null, `${me.name} started this room for ${g.name}.`);
    await store.setGroupRoom(code, r.code);
    refreshSeason(r);
    return { code: r.code, existing: false };
  });
  // A season wrapped for one of your groups, personalised for you
  handle('group:wrapped', async ({ userId: uid, code, season }) => {
    const me = await needProfile(uid);
    code = cleanGroupCode(code);
    if (!(await store.inGroup(code, me.uid))) throw new GameError('You are not in that group.');
    const x = await loadSeasons(code);
    const s = x?.seasons.find((v) => v.no === Number(season));
    if (!s || !s.games) throw new GameError('That season has no games yet.');
    const picks = await store.groupCrests(code);
    return { group: { code, name: x.group.name }, wrapped: seasons.wrappedFor(s, me.uid, Object.fromEntries(picks.map((p) => [p.uid, p.crest]))) };
  });
  // Someone's stats card, tapped from the room's player list
  handle('profile:peek', async ({ targetUserId }) => {
    const r = needRoom();
    const t = r.members.get(String(targetUserId || ''));
    if (!t || t.bot) throw new GameError('That player is not in this room.');
    const [profile, stats, history] = await Promise.all([store.profileByUid(t.userId), store.stats(t.userId), store.history(t.userId, 5)]);
    return { name: t.name, profile: profile ? { handle: profile.handle } : null, stats, history };
  });

  // ---------- friend groups ----------
  const needProfile = async (uid) => {
    const p = await store.profileByUid(cleanId(uid));
    if (!p) throw new GameError('Make a player ID first (on the home screen) to use groups.');
    return p;
  };
  const GROUP_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const groupCode = () => Array.from({ length: 6 }, () => GROUP_ABC[crypto.randomInt(GROUP_ABC.length)]).join('');
  const cleanGroupCode = (c) => {
    const s = String(c || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(s)) throw new GameError('Group codes are 6 letters and numbers.');
    return s;
  };
  const MAX_GROUPS = 10;
  const MAX_GROUP_SIZE = 30;
  handle('group:create', async ({ userId: uid, name }) => {
    const me = await needProfile(uid);
    name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    if (name.length < 2) throw new GameError('Give the group a name.');
    if ((await store.groupCount(me.uid)) >= MAX_GROUPS) throw new GameError(`You can be in up to ${MAX_GROUPS} groups.`);
    let code = groupCode();
    while (await store.group(code)) code = groupCode();
    await store.createGroup(code, name, me.uid);
    return { code };
  });
  handle('group:join', async ({ userId: uid, code }) => {
    const me = await needProfile(uid);
    code = cleanGroupCode(code);
    const g = await store.group(code);
    if (!g) throw new GameError('No group with that code.');
    if (await store.inGroup(code, me.uid)) return { code, name: g.name };
    if ((await store.groupCount(me.uid)) >= MAX_GROUPS) throw new GameError(`You can be in up to ${MAX_GROUPS} groups.`);
    if ((await store.groupSize(code)) >= MAX_GROUP_SIZE) throw new GameError('That group is full.');
    await store.addToGroup(code, me.uid, me.uid);
    return { code, name: g.name };
  });
  handle('group:add', async ({ userId: uid, code, handle: h }) => {
    const me = await needProfile(uid);
    code = cleanGroupCode(code);
    if (!(await store.inGroup(code, me.uid))) throw new GameError('You are not in that group.');
    const friend = await store.profileByHandle(String(h || '').trim().toLowerCase());
    if (!friend) throw new GameError(`No player with the ID "${String(h || '').trim()}".`);
    if (await store.inGroup(code, friend.uid)) throw new GameError(`${friend.handle} is already in the group.`);
    if ((await store.groupSize(code)) >= MAX_GROUP_SIZE) throw new GameError('That group is full.');
    if ((await store.groupCount(friend.uid)) >= MAX_GROUPS) throw new GameError(`${friend.handle} is already in ${MAX_GROUPS} groups.`);
    await store.addToGroup(code, friend.uid, me.uid);
    return { handle: friend.handle };
  });
  // Only the group's owner (who made it) can take someone out. Their games stay in their own
  // history; the group's tables and seasons are worked out again without them.
  handle('group:remove', async ({ userId: uid, code, handle: h }) => {
    const me = await needProfile(uid);
    code = cleanGroupCode(code);
    if ((await store.groupOwner(code)) !== me.uid) throw new GameError('Only the person who made the group can remove members.');
    const who = await store.profileByHandle(String(h || '').trim().toLowerCase());
    if (!who || !(await store.inGroup(code, who.uid))) throw new GameError('That player is not in the group.');
    if (who.uid === me.uid) throw new GameError('Use Leave to leave your own group.');
    await store.removeFromGroup(code, who.uid);
    const g = await store.group(code);
    if (g?.room_code && rooms.has(g.room_code)) refreshSeason(rooms.get(g.room_code));
    return { handle: who.handle };
  });
  // Pick your crest for a group. Locked until the season it was picked in ends.
  handle('group:crest', async ({ userId: uid, code, crest }) => {
    const me = await needProfile(uid);
    code = cleanGroupCode(code);
    if (!(await store.inGroup(code, me.uid))) throw new GameError('You are not in that group.');
    const x = await loadSeasons(code);
    const live = x ? x.seasons[x.seasons.length - 1].no : 1;
    const picks = await store.groupCrests(code);
    const chk = crests.checkPick({ picks, uid: me.uid, crest: String(crest || ''), liveSeason: live });
    if (chk.error) throw new GameError(chk.error);
    await store.setCrest(code, me.uid, crest, live);
    const g = await store.group(code);
    if (g?.room_code && rooms.has(g.room_code)) refreshSeason(rooms.get(g.room_code));
    return { crest, until: live };
  });
  handle('group:leave', async ({ userId: uid, code }) => {
    const me = await needProfile(uid);
    await store.leaveGroup(cleanGroupCode(code), me.uid);
    return {};
  });
  handle('profile:claim', async ({ userId: uid, handle: h, pin, name }) => {
    uid = cleanId(uid);
    h = cleanHandle(h);
    pin = cleanPin(pin);
    if (await store.profileByUid(uid)) throw new GameError('This phone already has a player ID.');
    if (await store.handleTaken(h)) throw new GameError(`"${h}" is taken. Try another.`);
    await store.createProfile(h, uid, String(name || h).trim().slice(0, 20) || h, pin);
    return { handle: h };
  });
  const loginFails = new Map(); // handle -> [timestamps], slows down PIN guessing
  handle('profile:login', async ({ handle: h, pin, userId: guestUid }) => {
    h = cleanHandle(h);
    pin = cleanPin(pin);
    const now = Date.now();
    const fails = (loginFails.get(h) || []).filter((t) => now - t < 15 * 60000);
    if (fails.length >= 5) throw new GameError('Too many wrong PINs. Try again in 15 minutes.');
    const p = await store.checkLogin(h, pin);
    if (!p) {
      fails.push(now);
      loginFails.set(h, fails);
      throw new GameError('That ID and PIN don\'t match.');
    }
    loginFails.delete(h);
    // this phone's guest games (if it has no ID of its own) join the profile
    try {
      const g = cleanId(guestUid);
      if (!(await store.profileByUid(g))) await store.mergeHistory(g, p.uid);
    } catch {}
    return { uid: p.uid, handle: p.handle, name: p.name };
  });
  handle('host:addBot', () => needRoom().addBot(userId));
  handle('takeover:ask', ({ team }) => needRoom().requestTakeover(userId, String(team || '')));
  handle('takeover:cancel', () => needRoom().cancelTakeover(userId));
  handle('takeover:answer', ({ userId: who, allow }) => needRoom().answerTakeover(userId, String(who || ''), !!allow));
  handle('botvote', ({ yes }) => needRoom().voteBot(userId, !!yes));
  handle('set:skipvote', () => needRoom().voteSkipSet(userId));
  handle('host:startNow', () => needRoom().startNow(userId));
  handle('host:closeBotVote', () => needRoom().closeBotVote(userId));
  handle('host:removeBot', ({ team }) => needRoom().removeBot(userId, String(team)));
  handle('host:transfer', ({ to }) => {
    const r = needRoom();
    r.requireHost(userId);
    r.transferHost(String(to));
  });
  handle('lineup:save', ({ lineup, submit }) => needRoom().saveLineup(userId, lineup, submit));
  handle('lineup:unsubmit', () => needRoom().unsubmit(userId));
  handle('host:startJudging', () => needRoom().startJudging(userId));
  handle('host:judgePrompt', () => ({ prompt: needRoom().judgePrompt(userId, buildPrompt) }));
  handle('host:judgeManual', ({ text }) => needRoom().judgeManual(userId, text, parseReply));
  handle('host:judgeBuiltin', () => needRoom().judgeBuiltin(userId, heuristicJudge));
  handle('guess', ({ qid, team }) => needRoom().guess(userId, String(qid), team == null ? null : String(team)));
  handle('host:cancelJudge', () => needRoom().cancelJudge(userId));

  // post-mega flow
  handle('vote', ({ yes }) => needRoom().vote(userId, yes));
  handle('host:closeVote', () => needRoom().closeVote(userId));
  handle('trade:release', ({ playerId }) => needRoom().releasePlayer(userId, playerId));
  handle('trade:unrelease', ({ playerId }) => needRoom().unrelease(userId, playerId));
  handle('trade:propose', (offer) => needRoom().proposeTrade(userId, offer));
  handle('trade:respond', ({ id, accept }) => needRoom().respondTrade(userId, id, accept));
  handle('trade:cancel', ({ id }) => needRoom().cancelTrade(userId, id));
  handle('trade:ready', () => needRoom().toggleTradeReady(userId));
  handle('host:startMini', ({ mode }) => needRoom().startMini(userId, mode));
  handle('host:restart', () => needRoom().restartGame(userId));
  handle('host:restartGame', () => needRoom().scrapGame(userId));
  // End a room: from inside it, or from the home screen banner (host only)
  handle('room:end', ({ code, userId: uid }) => {
    uid = cleanId(uid || userId);
    const r = code ? rooms.get(String(code).toUpperCase().trim()) : room;
    if (!r) return {};
    if (r.hostId !== uid) throw new GameError('Only the host can end the room.');
    closeRoom(r, r.members.get(uid)?.name || 'The host');
    if (room === r) room = null;
    return {};
  });
  // Home screen banner: is this room still going, and am I its host?
  handle('room:status', ({ code, userId: uid }) => {
    uid = cleanId(uid);
    const r = rooms.get(String(code || '').toUpperCase().trim());
    if (!r) throw new GameError('Room not found.');
    return { status: r.status, isHost: r.hostId === uid };
  });
  handle('host:endGame', () => needRoom().endGame(userId));

  // voice chat signalling (audio flows peer-to-peer). Voice has its own channel, so someone who
  // exits to the home screen can keep talking.
  const inVoice = (sid) => !!voiceRoom?.voice?.has(sid);
  function dropVoice() {
    if (!voiceRoom) return;
    const r = voiceRoom;
    voiceRoom = null;
    r.voiceLeave(socket.id);
    io.to(`voice:${r.code}`).emit('voice:peer-left', { socketId: socket.id });
    socket.leave(`voice:${r.code}`);
  }
  handle('voice:join', ({ code, userId: uid } = {}) => {
    let r = room;
    if (!r && code) {
      // rejoining voice from the home screen after a reconnect
      uid = cleanId(uid);
      r = rooms.get(String(code).toUpperCase().trim());
      if (!r || !r.members.has(uid)) throw new GameError('That room has ended.');
      userId = uid;
    }
    if (!r || !userId) throw new GameError('Join a room first.');
    if (voiceRoom && voiceRoom !== r) dropVoice();
    const { peers, stale } = r.voiceJoin(userId, socket.id);
    for (const sid of stale) {
      io.to(`voice:${r.code}`).emit('voice:peer-left', { socketId: sid });
      io.to(sid).emit('voice:kicked');
    }
    voiceRoom = r;
    socket.join(`voice:${r.code}`);
    return { peers, self: socket.id };
  });
  handle('voice:leave', () => dropVoice());
  handle('voice:mute', ({ muted }) => voiceRoom?.voiceMute(socket.id, muted));
  socket.on('voice:signal', ({ to, data } = {}) => {
    if (!voiceRoom || !inVoice(socket.id) || !inVoice(to)) return;
    io.to(to).emit('voice:signal', { from: socket.id, userId, data });
  });

  // Exit to the home screen: the seat and team stay, rejoin any time
  handle('room:leave', ({ keepVoice } = {}) => {
    if (room && userId) {
      const keep = !!keepVoice && voiceRoom === room;
      if (!keep) dropVoice();
      room.leaveSocket(userId, socket.id, keep);
      socket.leave(`room:${room.code}`);
    }
    room = null;
    return {};
  });
  socket.on('disconnect', () => {
    dropVoice();
    if (room && userId) room.leaveSocket(userId, socket.id);
  });
});

// ---------- housekeeping ----------
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    const online = [...r.members.values()].some((m) => m.sockets.size);
    const last = Math.max(r.createdAt, ...r.chat.map((c) => c.ts), ...r.log.map((l) => l.ts));
    if (!online && now - last > 12 * 3600 * 1000) {
      r.dispose();
      rooms.delete(code);
    }
  }
  store.purgeOlderThan(14 * 24 * 3600 * 1000);
}, 10 * 60 * 1000).unref();

// ---------- safety nets ----------
// One bad error should never take the whole server (and everyone's game) down
process.on('uncaughtException', (e) => console.error('Uncaught error (server kept running):', e));
process.on('unhandledRejection', (e) => console.error('Unhandled promise rejection (server kept running):', e));
// Render stops the server with SIGTERM on restarts and deploys: save every room first
let stopping = false;
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    console.log(`${sig}: saving ${rooms.size} room(s) before shutting down`);
    for (const r of rooms.values()) r.saveNow();
    await Promise.race([store.flush(), new Promise((res) => setTimeout(res, 8000))]);
    process.exit(0);
  });
}

(async () => {
  try {
    await store.init();
    await restoreRooms();
  } catch (e) {
    console.error('Could not load saved rooms, starting empty:', e.message);
  }
  // can't open the port: exit so the host restarts us, instead of idling with no server
  server.once('error', (e) => { console.error('Server could not start:', e.message); process.exit(1); });
  server.listen(PORT, () => {
    console.log(`IPL Auction running on http://localhost:${PORT}`);
  });
})();

module.exports = { app, server, rooms };
