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
    { uid: 'persist_host_000001', roomCode: code, gameNo: 1, ts: Date.now(), name: 'Kush', team: 'CSK', rank: 1, of: 2, points: 10, champion: true, oracles: 2, mission: true, megaScore: 81, finalScore: 84, bestBuy: 'Jasprit Bumrah (₹18 Cr)', bestBuyPrice: 1800 },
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

  a.s.close(); phone2.s.close();
  await stopServer(srv);
  console.log('PERSIST OK', lot ? `(lot ${lot})` : '');
  process.exit(0);
})().catch((e) => { console.error(e); live?.kill('SIGKILL'); process.exit(1); });
