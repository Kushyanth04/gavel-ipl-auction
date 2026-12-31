// Changes-only state updates: a phone that gets patches (plain or compressed) must always end up with
// exactly the state an old-style full push would give it, and use far fewer bytes.
const path = require('node:path');
const os = require('node:os');
process.env.PORT = process.env.PORT || '3996';
process.env.DB_PATH = path.join(os.tmpdir(), `ipl-delta-${Date.now()}.db`);
process.env.AUTO_BOT = '0';
process.env.MISSION_READ_MS = '0';
process.env.MINI_COUNTDOWN_MS = '400';
const { server } = require('../src/server');
const { io } = require('socket.io-client');

const URL = `http://localhost:${process.env.PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) { console.error('ASSERT FAILED:', m); process.exit(1); } };

// same rebuild logic as public/app.js
function client(name, userId, auth) {
  const s = io(URL, { transports: ['websocket'], auth, perMessageDeflate: false });
  const c = { name, userId, s, state: null, bytes: 0, q: Promise.resolve() };
  const inflate = async (buf) => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  const apply = (msg) => {
    if (!msg.f && !c.state) { s.emit('state:resync'); return; }
    const st = msg.f ? {} : { ...c.state };
    Object.assign(st, msg.p);
    if (msg.d) for (const k of msg.d) delete st[k];
    c.state = st;
  };
  s.on('state', (st) => { c.bytes += JSON.stringify(st).length; c.q = c.q.then(() => { c.state = st; }); });
  s.on('sd', (txt) => { c.bytes += txt.length; c.q = c.q.then(() => apply(JSON.parse(txt))); });
  s.on('sz', (buf) => { c.bytes += buf.length; c.q = c.q.then(async () => apply(JSON.parse(await inflate(buf)))); });
  c.call = (ev, payload = {}) => new Promise((res) => s.emit(ev, payload, res));
  return c;
}

(async () => {
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  await sleep(200);
  const uid = 'u_delta_kush';
  const full = client('Kush (full)', uid, {});
  const patch = client('Kush (changes)', uid, { delta: 1 });
  const zip = client('Kush (compressed)', uid, { delta: 1, z: 1 });
  const ravi = client('Ravi', 'u_delta_ravi', { delta: 1, z: 1 });
  const made = await full.call('room:create', { userId: uid, name: 'Kush', team: 'CSK' });
  assert(made.ok, 'create');
  for (const c of [patch, zip]) assert((await c.call('room:join', { code: made.code, userId: uid, name: 'Kush' })).ok, 'same player, second phone');
  assert((await ravi.call('room:join', { code: made.code, userId: ravi.userId, name: 'Ravi' })).ok, 'join');
  assert((await ravi.call('team:pick', { team: 'MI' })).ok, 'pick');
  await full.call('settings:update', { openTimer: 3, bidTimer: 3, gap: 1, poolSize: 'quick' });

  let checks = 0;
  const same = async (what) => {
    await sleep(250);
    for (const c of [full, patch, zip]) await c.q;
    const a = JSON.stringify(full.state);
    assert(a === JSON.stringify(patch.state), `changes-only state matches the full state (${what})`);
    assert(a === JSON.stringify(zip.state), `compressed state matches the full state (${what})`);
    checks++;
  };
  await same('lobby');
  assert((await full.call('auction:start')).ok, 'start');
  await same('auction started');
  for (let i = 0; i < 40; i++) {
    const cur = full.state?.current;
    if (full.state?.status !== 'auction') break;
    if (cur && cur.minBid) {
      const who = i % 3 === 0 ? ravi : full;
      await who.call('bid', { amount: (who === ravi ? ravi : full).state.current.minBid });
    }
    if (i % 7 === 0) await full.call('chat', { text: `bid number ${i}` });
    if (i % 5 === 4) { await full.call('pass'); await ravi.call('pass'); }
    await same(`step ${i}`);
  }
  // a phone that dropped its state asks for a fresh one
  patch.state = null;
  patch.s.emit('state:resync');
  await same('after resync');
  // reconnecting starts from a full state again
  zip.s.disconnect(); await sleep(150); zip.s.connect();
  await sleep(300);
  assert((await zip.call('room:join', { code: made.code, userId: uid, name: 'Kush' })).ok, 'rejoin');
  await full.call('chat', { text: 'back again' });
  await same('after reconnect');
  console.log(`bytes for the same updates: full ${(full.bytes / 1024).toFixed(0)} KB, changes-only ${(patch.bytes / 1024).toFixed(0)} KB, compressed ${(zip.bytes / 1024).toFixed(0)} KB (${checks} checks)`);
  assert(patch.bytes < full.bytes / 3, 'changes-only is much smaller');
  assert(zip.bytes < patch.bytes, 'compressed is smaller still');
  console.log('DELTA OK');
  process.exit(0);
})();
