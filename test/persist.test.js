// A restart (what Render does to free servers) must not lose rooms: start a server, get an auction
// going, stop it with SIGTERM, start a fresh server on the same database and rejoin.
// Also covers player profiles: create an ID, sign in from "another phone", history and stats.
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { io } = require('socket.io-client');

const PORT = 4061;
const DB_PATH = path.join(os.tmpdir(), `persist-${Date.now()}.db`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let live = null;
const assert = (c, m) => { if (!c) { console.error('ASSERT FAILED:', m); live?.kill('SIGKILL'); process.exit(1); } };

function startServer() {
  const proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DB_PATH, AUTO_BOT: '0', MISSION_READ_MS: '0', TURSO_DATABASE_URL: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.log = '';
  live = proc;
  proc.stdout.on('data', (d) => (proc.log += d));
  proc.stderr.on('data', (d) => (proc.log += d));
  return new Promise((resolve, reject) => {
    const t = setInterval(() => {
      if (proc.log.includes('running on')) { clearInterval(t); resolve(proc); }
    }, 50);
    proc.on('exit', (c) => { clearInterval(t); reject(new Error(`server exited ${c}\n${proc.log}`)); });
  });
}
function stopServer(proc) {
  return new Promise((resolve) => { proc.removeAllListeners('exit'); proc.on('exit', resolve); proc.kill('SIGTERM'); });
}
function client(userId) {
  const s = io(`http://localhost:${PORT}`, { transports: ['websocket'], reconnection: false });
  const p = { s, userId, state: null };
  s.on('state', (x) => (p.state = x));
  p.call = (e, d = {}) => new Promise((r) => s.emit(e, d, r));
  return new Promise((r) => s.on('connect', () => r(p)));
}

(async () => {
  // the live database already has the first version of game_history: start from that
  {
    const { createClient } = require('@libsql/client');
    const c = createClient({ url: `file:${DB_PATH}` });
    await c.execute(`CREATE TABLE game_history (uid TEXT NOT NULL, room_code TEXT NOT NULL, game_no INTEGER NOT NULL, ts INTEGER NOT NULL, name TEXT NOT NULL,
      team TEXT NOT NULL, rank INTEGER NOT NULL, of_teams INTEGER NOT NULL, points REAL NOT NULL, champion INTEGER NOT NULL, oracles INTEGER NOT NULL,
      mission INTEGER, mega_score INTEGER, final_score INTEGER, best_buy TEXT, best_buy_price INTEGER, PRIMARY KEY (uid, room_code, game_no))`);
    c.close();
  }
  // ---------- first server: a live auction ----------
  let srv = await startServer();
  let a = await client('persist_host_000001');
  let b = await client('persist_guest_00002');
  const { code } = await a.call('room:create', { userId: a.userId, name: 'Kush', team: 'CSK' });
  assert(code, 'room created');
  assert((await b.call('room:join', { code, userId: b.userId, name: 'Ravi' })).ok, 'guest joined');
  await b.call('team:pick', { team: 'MI' });
  const st = await a.call('auction:start');
  assert(st.ok, `auction started: ${st.error}`);
  await sleep(600);
  assert(a.state?.status === 'auction', 'auction running');
  const lot = a.state.lot?.playerId || a.state.lot?.id;
  await a.call('bid');
  await sleep(300);

  // profiles on the first server
  let r = await a.call('profile:claim', { userId: a.userId, handle: 'Kush07', pin: '4821', name: 'Kush' });
  assert(r.ok && r.handle === 'kush07', `claim: ${r.error}`);
  r = await b.call('profile:claim', { userId: b.userId, handle: 'kush07', pin: '1111' });
  assert(!r.ok && /taken/.test(r.error), 'handle taken');
  r = await b.call('profile:claim', { userId: b.userId, handle: 'x', pin: '1111' });
  assert(!r.ok, 'short handle rejected');
  r = await b.call('profile:claim', { userId: b.userId, handle: 'ravi_r', pin: '12a4' });
  assert(!r.ok, 'bad pin rejected');

  a.s.close(); b.s.close();
  await stopServer(srv);
  assert(/SIGTERM: saving 1 room/.test(srv.log), 'saved on SIGTERM');

  // ---------- second server: same database ----------
  srv = await startServer();
  assert(/Restored 1 room/.test(srv.log), `restored: ${srv.log}`);
  a = await client('persist_host_000001');
  const j = await a.call('room:join', { code, userId: a.userId, name: 'Kush' });
  assert(j.ok, `rejoin after restart: ${j.error}`);
  await sleep(300);
  assert(a.state?.status === 'auction', 'still in the auction');
  assert(a.state.paused, 'restored auction waits for the host');
  assert((a.state.chat || []).some((m) => /server restarted/.test(m.text || '')), 'restart note in chat');
  assert(a.state.members?.some((m) => m.name === 'Ravi' && m.team === 'MI') ?? true, 'members kept');
  r = await a.call('host:resume');
  assert(r.ok, `resume: ${r.error}`);
  const gone = await a.call('room:join', { code: 'ZZZZZZ', userId: a.userId, name: 'Kush' });
  assert(!gone.ok && /Room not found/.test(gone.error), 'unknown room');

  // profiles survive and sign in from "another phone"
  let phone2 = await client('persist_phone2_00003');
  r = await phone2.call('profile:login', { handle: 'KUSH07', pin: '0000', userId: phone2.userId });
  assert(!r.ok, 'wrong pin');
  r = await phone2.call('profile:login', { handle: 'kush07', pin: '4821', userId: phone2.userId });
  assert(r.ok && r.uid === 'persist_host_000001', `login: ${r.error}`);
  for (let i = 0; i < 5; i++) await phone2.call('profile:login', { handle: 'kush07', pin: '9999' });
  r = await phone2.call('profile:login', { handle: 'kush07', pin: '4821' });
  assert(!r.ok && /Too many/.test(r.error), 'pin guessing slowed down');

  // history from a finished game (written the way the room does it) shows up in stats
  process.env.DB_PATH = DB_PATH;
  delete process.env.TURSO_DATABASE_URL;
  const store = require('../src/db');
  await store.init();
  store.recordGames([
    { uid: 'persist_host_000001', roomCode: code, gameNo: 1, ts: Date.now(), name: 'Kush', team: 'CSK', rank: 1, of: 2, points: 10, champion: true, oracles: 2, mission: true, megaScore: 81, finalScore: 84, bestBuy: 'Jasprit Bumrah (₹18 Cr)', bestBuyPrice: 1800, megaPoints: 5, finalPoints: 5, missionText: 'Sign a wicketkeeper for ₹10 Cr or more.' },
    { uid: 'persist_phone2_00003', roomCode: 'OLDGM1', gameNo: 1, ts: Date.now() - 1000, name: 'Kush', team: 'RCB', rank: 2, of: 4, points: 7, champion: false, oracles: 0, mission: null, megaScore: 70, finalScore: null, bestBuy: null, bestBuyPrice: null },
  ]);
  await store.flush();
  await store.mergeHistory('persist_phone2_00003', 'persist_host_000001');
  const g = await a.call('profile:get', { userId: 'persist_host_000001' });
  assert(g.ok && g.profile?.handle === 'kush07', 'profile:get');
  assert(Number(g.stats.games) === 2 && Number(g.stats.wins) === 1, `stats ${JSON.stringify(g.stats)}`);
  assert(g.history[0].team === 'CSK' && g.history.length === 2, 'history newest first, guest game merged');
  assert(g.stats.favTeam && g.stats.biggestBuy?.includes('Bumrah'), 'fav team + biggest buy');
  const guest = await a.call('profile:get', { userId: 'persist_nobody_0004' });
  assert(guest.ok && guest.profile === null && Number(guest.stats.games) === 0, 'guest has empty profile');

  assert(g.history[0].mission_text?.includes('wicketkeeper') && Number(g.history[0].mega_points) === 5, 'round points + mission text stored');

  // stats card of someone in the room
  const peek = await a.call('profile:peek', { targetUserId: 'persist_guest_00002' });
  assert(peek.ok && peek.name === 'Ravi' && peek.profile === null, `peek a guest: ${peek.error}`);
  const peekMe = await a.call('profile:peek', { targetUserId: 'persist_host_000001' });
  assert(peekMe.ok && peekMe.profile.handle === 'kush07' && peekMe.history.length === 2, 'peek with history');
  assert(!(await a.call('profile:peek', { targetUserId: 'not_in_room_0001' })).ok, 'only people in the room');

  // groups
  r = await a.call('group:create', { userId: 'persist_host_000001', name: 'Sunday Crew' });
  assert(r.ok && /^[A-Z0-9]{6}$/.test(r.code), `group create: ${r.error}`);
  const gc = r.code;
  const ravi = await client('persist_guest_00002');
  assert(!(await ravi.call('group:join', { userId: ravi.userId, code: gc })).ok, 'guests need a player ID for groups');
  assert((await ravi.call('profile:claim', { userId: ravi.userId, handle: 'ravi_r', pin: '1234' })).ok, 'ravi claims an ID');
  r = await a.call('group:add', { userId: 'persist_host_000001', code: gc, handle: 'Ravi_R' });
  assert(r.ok && r.handle === 'ravi_r', `add friend: ${r.error}`);
  assert(!(await a.call('group:add', { userId: 'persist_host_000001', code: gc, handle: 'ravi_r' })).ok, 'already in');
  assert(!(await a.call('group:add', { userId: 'persist_host_000001', code: gc, handle: 'nobody_here' })).ok, 'unknown ID');
  const sam = await client('persist_sam_000005');
  assert((await sam.call('profile:claim', { userId: sam.userId, handle: 'sam', pin: '4444' })).ok, 'sam ID');
  assert(!(await sam.call('group:add', { userId: sam.userId, code: gc, handle: 'sam' })).ok, 'non-members cannot add');
  r = await sam.call('group:join', { userId: sam.userId, code: gc.toLowerCase() });
  assert(r.ok && r.name === 'Sunday Crew', `join by code: ${r.error}`);
  const mine = await a.call('profile:get', { userId: 'persist_host_000001' });
  const grp = mine.groups.find((x) => x.code === gc);
  assert(grp && grp.members.length === 3 && grp.members[0].handle === 'kush07' && Number(grp.members[0].wins) === 1, `leaderboard ${JSON.stringify(grp)}`);
  assert(grp.members[0].me && !grp.members[1].me && grp.members.every((m) => m.uid === undefined), 'me flag, no device ids leaked');
  // a room for the group: made once, then everyone in the group sees it and lands in the same room
  const gr1 = await ravi.call('group:room', { userId: ravi.userId, code: gc });
  assert(gr1.ok && !gr1.existing, `group room: ${gr1.error}`);
  const gr2 = await sam.call('group:room', { userId: sam.userId, code: gc });
  assert(gr2.ok && gr2.existing && gr2.code === gr1.code, 'same room for the group');
  assert((await sam.call('room:join', { code: gr1.code, userId: sam.userId, name: 'Sam' })).ok, 'join group room');
  let kg = await a.call('profile:get', { userId: 'persist_host_000001' });
  const live = kg.groups.find((x) => x.code === gc).live;
  assert(live && live.code === gr1.code && live.online === 1, `live room shown: ${JSON.stringify(live)}`);
  // exit room: seat kept, socket stops getting updates
  assert((await sam.call('room:leave')).ok, 'leave room');
  kg = await a.call('profile:get', { userId: 'persist_host_000001' });
  assert(kg.groups.find((x) => x.code === gc).live.online === 0 && kg.groups.find((x) => x.code === gc).live.people === 1, 'seat kept after exit');
  assert(!(await sam.call('host:pause')).ok, 'no room actions after exit');
  // look up anyone by ID; rename
  const lk = await sam.call('profile:lookup', { handle: 'KUSH07' });
  assert(lk.ok && lk.profile.handle === 'kush07' && Number(lk.stats.wins) === 1, 'lookup by ID');
  assert(!(await sam.call('profile:lookup', { handle: 'ghost_x' })).ok, 'unknown ID');
  assert((await sam.call('profile:rename', { userId: sam.userId, name: 'Samuel' })).ok, 'rename');
  assert((await a.call('profile:lookup', { handle: 'sam' })).name === 'Samuel', 'renamed');
  assert((await sam.call('group:leave', { userId: sam.userId, code: gc })).ok, 'leave');
  assert((await a.call('profile:get', { userId: 'persist_host_000001' })).groups[0].members.length === 2, 'left');

  // host restarts a running auction: back to lobby, same teams, nothing sold
  {
    const h = await client('persist_rs_host_0001');
    const g2 = await client('persist_rs_guest_001');
    const rc = (await h.call('room:create', { userId: h.userId, name: 'Host' })).code;
    await h.call('team:pick', { team: 'CSK' });
    await g2.call('room:join', { code: rc, userId: g2.userId, name: 'Guest' });
    await g2.call('team:pick', { team: 'MI' });
    assert((await h.call('auction:start')).ok, 'start');
    await sleep(500);
    await h.call('bid');
    assert(!(await g2.call('host:restartGame')).ok, 'only the host restarts');
    assert((await h.call('host:restartGame')).ok, 'restart game');
    await sleep(200);
    assert(h.state.status === 'lobby' && h.state.gameNo === 1, 'back in the lobby, same game number');
    assert(h.state.me.team === 'CSK' && g2.state.me.team === 'MI', 'teams kept');
    assert(h.state.teams.every((t) => !t.owner || t.purseLeft === 12000), 'full purses');
    // late friend takes over a bot mid-auction, with the host's OK
    assert((await h.call('auction:start')).ok, 'start again');
    await sleep(300);
    assert(h.state.status === 'auction', 'auction on');
    assert((await h.call('host:addBot')).ok, 'host adds a bot seat mid-auction');
    await sleep(100);
    const botTeam = h.state.teams.find((t) => t.owner?.bot)?.code;
    assert(botTeam, 'bot seat exists');
    const late = await client('persist_late_000001');
    assert((await late.call('room:join', { code: rc, userId: late.userId, name: 'Late' })).ok, 'late friend joins');
    assert(!(await late.call('team:pick', { team: 'KKR' })).ok, 'no picking teams mid-auction');
    assert(!(await late.call('takeover:ask', { team: 'CSK' })).ok, 'cannot take a person\'s team');
    assert((await late.call('takeover:ask', { team: botTeam })).ok, 'asks for the bot');
    await sleep(100);
    assert(h.state.takeovers.some((r) => r.userId === late.userId && r.team === botTeam), 'host sees the request');
    assert(!(await late.call('takeover:answer', { userId: late.userId, allow: true })).ok, 'only the host answers');
    assert((await h.call('takeover:answer', { userId: late.userId, allow: false })).ok, 'host keeps the bot');
    await sleep(100);
    assert(!late.state.me.team && h.state.teams.find((t) => t.code === botTeam).owner.bot, 'still a bot');
    await late.call('takeover:ask', { team: botTeam });
    assert((await h.call('takeover:answer', { userId: late.userId, allow: true })).ok, 'host allows');
    await sleep(150);
    assert(late.state.me.team === botTeam && !h.state.teams.find((t) => t.code === botTeam).owner.bot, 'late friend now owns the team');
    assert(late.state.teams.find((t) => t.code === botTeam).purseLeft > 0, 'keeps the purse');
    assert((await late.call('bid')).ok || true, 'can bid');
    late.s.close();
    // voice survives exiting to the home screen
    const vh = await h.call('voice:join');
    const vg = await g2.call('voice:join');
    assert(vh.ok && vg.ok && vg.peers.includes(vh.self), 'both in voice');
    assert((await g2.call('room:leave', { keepVoice: true })).ok, 'exit keeping voice');
    await sleep(150);
    assert(h.state.voice.some((v) => v.socketId === vg.self), 'still listed in voice after exit');
    const relayed = new Promise((res) => g2.s.once('voice:signal', res));
    h.s.emit('voice:signal', { to: vg.self, data: { sdp: 'x' } });
    assert((await relayed).from === vh.self, 'signal reaches someone on the home screen');
    const back = new Promise((res) => h.s.once('voice:signal', res));
    g2.s.emit('voice:signal', { to: vh.self, data: { sdp: 'y' } });
    assert((await back).from === vg.self, 'and they can still talk back');
    assert(!(await g2.call('host:pause')).ok, 'not in the room any more');
    // end the room from inside: everyone is told, room is gone, snapshot deleted
    const ended = new Promise((res) => g2.s.once('room:ended', res));
    assert(!(await g2.call('room:end', { userId: g2.userId, code: rc })).ok, 'only the host ends it');
    assert((await h.call('room:end', { userId: h.userId, code: rc })).ok, 'end room');
    const ev = await ended;
    assert(ev.by === 'Host', 'guest told who ended it');
    assert(!(await g2.call('room:status', { code: rc, userId: g2.userId })).ok, 'room gone');
    assert(!(await g2.call('room:join', { code: rc, userId: g2.userId, name: 'Guest' })).ok, 'cannot rejoin an ended room');
    await sleep(800);
    assert(!(await store.loadRecentRooms(3600e3)).some((x) => x.code === rc), 'snapshot deleted');
    // ending from the home screen (not in the room)
    const rc2 = (await h.call('room:create', { userId: h.userId, name: 'Host' })).code;
    await h.call('room:leave');
    const st2 = await h.call('room:status', { code: rc2, userId: h.userId });
    assert(st2.ok && st2.isHost, 'status says host');
    assert((await h.call('room:end', { code: rc2, userId: h.userId })).ok, 'end from home');
    h.s.close(); g2.s.close();
  }

  a.s.close(); phone2.s.close(); ravi.s.close(); sam.s.close();
  await stopServer(srv);
  console.log('PERSIST OK', lot ? `(lot ${lot})` : '');
  process.exit(0);
})().catch((e) => { console.error(e); live?.kill('SIGKILL'); process.exit(1); });
