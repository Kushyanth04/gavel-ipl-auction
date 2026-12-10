// End-to-end simulation: 3 bots create/join a room, bid, pass, wishlist, accelerate, end, build XIs, get judged.
// Usage: node test/sim.js   (starts its own server on a temp DB)
const path = require('node:path');
const os = require('node:os');
process.env.PORT = process.env.PORT || '3999';
process.env.DB_PATH = path.join(os.tmpdir(), `ipl-sim-${Date.now()}.db`);
const { server } = require('../src/server');
const { io } = require('socket.io-client');
const { PLAYERS } = require('../src/data/players');
const { autoLineup } = require('../src/game/lineup');
const PBYID = new Map(PLAYERS.map((p) => [p.id, p]));
const P = PBYID;
// Bots build their own XI the way a player would (the server no longer pre-fills it)
const buildXI = (x) => {
  const squad = x.state.teams.find((t) => t.code === x.state.me.team).players.map((p) => PBYID.get(p.id));
  return autoLineup(squad, x.state.settings);
};

const URL = `http://localhost:${process.env.PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) { console.error('ASSERT FAILED:', m); process.exit(1); } };

function bot(name) {
  const s = io(URL, { transports: ['websocket'] });
  const b = { name, s, userId: `bot_${name}_${Math.random().toString(36).slice(2, 10)}`, state: null };
  s.on('state', (st) => (b.state = st));
  b.reacts = [];
  s.on('react', (r) => b.reacts.push(r));
  b.call = (ev, payload = {}) => new Promise((res) => s.emit(ev, payload, res));
  return b;
}

(async () => {
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  await sleep(300);
  let [a, b, c] = [bot('Kush'), bot('Ravi'), bot('Sam')];
  const created = await a.call('room:create', { userId: a.userId, name: 'Kush', team: 'CSK' });
  assert(created.ok, 'create ' + created.error);
  const code = created.code;
  for (const [x, t] of [[b, 'MI'], [c, 'RCB']]) {
    const j = await x.call('room:join', { code, userId: x.userId, name: x.name });
    assert(j.ok, 'join');
    const p = await x.call('team:pick', { team: t });
    assert(p.ok, 'pick');
  }
  const dup = await c.call('team:pick', { team: 'MI' });
  assert(!dup.ok, 'duplicate team should fail');
  // room-wide broadcasts reach everyone (reactions, fx)
  assert((await a.call('react', { emoji: '🔥' })).ok, 'react');
  await sleep(200);
  assert(b.reacts.length === 1 && c.reacts.length === 1 && b.reacts[0].emoji === '🔥', 'reaction reached the others');
  assert((await a.call('react', { emoji: '😂' })).throttled, 'reactions throttled');
  const notHost = await b.call('auction:start');
  assert(!notHost.ok, 'non-host cannot start');
  await a.call('settings:update', { openTimer: 3, bidTimer: 3, warBonus: 1, gap: 1, poolSize: 'quick' });
  const st = await a.call('auction:start');
  assert(st.ok, 'start ' + st.error);
  await sleep(200);
  console.log('room', code, 'pool', a.state.totalInPool, 'first', a.state.current?.id);

  const bots = [a, b, c];
  let lots = 0;
  let lastId = null;
  const seen = { sold: 0, unsold: 0, early: 0 };
  const t0 = Date.now();
  while (lots < 14 && Date.now() - t0 < 120000) {
    const cur = a.state.current;
    if (!cur || cur.phase !== 'bidding') { await sleep(100); continue; }
    if (cur.id !== lastId) {
      lastId = cur.id;
      lots++;
      const mode = lots % 4;
      const lotStart = Date.now();
      if (mode === 0) {
        // everyone passes -> should end quickly as unsold
        for (const x of bots) await x.call('pass');
        await sleep(1600);
        if (a.state.current?.id === cur.id && a.state.current.phase === 'unsold') seen.early++;
      } else if (mode === 1) {
        // bidding war between a and b, c passes
        await c.call('pass');
        for (let i = 0; i < 4; i++) {
          const bidder = i % 2 ? b : a;
          const r = await bidder.call('bid', { amount: a.state.current.minBid });
          if (!r.ok) console.log('  bid rejected:', r.error);
          await sleep(150);
        }
        // b passes, a holds -> early sell to a
        await b.call('pass');
        await sleep(1600);
        const now = a.state.current;
        if (now?.id === cur.id && now.phase === 'sold') seen.early++;
      } else if (mode === 2) {
        await b.call('bid', { amount: cur.minBid });
        const stale = await c.call('bid', { amount: cur.minBid }); // stale price, should fail
        assert(!stale.ok, 'stale bid must be rejected');
      } else {
        // host skips
        const r = await a.call('host:skip');
        assert(r.ok, 'skip');
      }
      console.log(`  lot ${lots}: mode ${mode} took ${Date.now() - lotStart}ms`);
    }
    await sleep(80);
  }
  await sleep(2500);
  const s1 = a.state;
  seen.sold = Object.values(s1.teams).reduce((n, t) => n + t.count, 0);
  seen.unsold = s1.unsold.length;
  console.log('after main lots:', seen, 'purses', s1.teams.filter((t) => t.owner).map((t) => `${t.code}:${t.purseLeft}/${t.count}`).join(' '));
  assert(seen.sold > 0, 'some players sold');

  // pause/resume
  assert((await a.call('host:pause')).ok, 'pause');
  await sleep(300);
  assert(a.state.paused, 'paused flag');
  const bidPaused = await b.call('bid', { amount: a.state.current?.minBid || 0 });
  assert(!bidPaused.ok, 'cannot bid while paused');
  assert((await a.call('host:resume')).ok, 'resume');

  // wishlist + accelerated round
  const remaining = a.state.remainingIds;
  await a.call('wish:toggle', { playerId: remaining[5] });
  await b.call('wish:toggle', { playerId: remaining[8] });
  await c.call('wish:toggle', { playerId: s1.unsold[0] });
  const acc = await a.call('host:accelerate');
  assert(acc.ok, 'accelerate ' + acc.error);
  await sleep(500);
  console.log('accelerated queue length', a.state.queueLength, 'round', a.state.round);
  assert(a.state.sets?.some((x) => x.name === 'Top-up mix') || a.state.queueLength >= 12, 'top-up set queued');
  assert(a.state.round === 'accelerated', 'round accelerated');

  // buy a few more so everyone has a squad
  const t1 = Date.now();
  let lastAcc = null;
  let turn = 0;
  while (Date.now() - t1 < 70000 && a.state.held !== 'exhausted') {
    const cur = a.state.current;
    if (cur && cur.phase === 'bidding' && cur.id !== lastAcc) {
      lastAcc = cur.id;
      const x = bots[turn++ % 3];
      await x.call('bid', { amount: cur.minBid });
      for (const y of bots) if (y !== x) await y.call('pass');
    }
    await sleep(100);
  }
  console.log('held:', a.state.held);

  // done toggles
  for (const x of bots) assert((await x.call('done:toggle')).ok, 'done toggle');
  await sleep(200);
  assert(a.state.teams.filter((t) => t.owner).every((t) => t.done), 'all done');

  assert((await a.call('host:end')).ok, 'end auction');
  await sleep(300);
  assert(a.state.status === 'building', 'building phase');

  // a stopped AI judge must not leave anyone's XI auto-locked
  {
    const { rooms } = require('../src/server');
    const room = rooms.get(a.state.code);
    const slow = (entries, settings, { signal }) => new Promise((res, rej) => signal.addEventListener('abort', () => rej(new Error('stopped'))));
    room.judge(room.hostId, slow).catch(() => {});
    await sleep(150);
    assert(a.state.status === 'judging' && a.state.judgeStatus, 'judging with status');
    assert(!(await b.call('host:cancelJudge')).ok, 'only host stops the judge');
    assert((await a.call('host:cancelJudge')).ok, 'host stops judge');
    await sleep(150);
    assert(a.state.status === 'building' && !b.state.myLineup.submitted && b.state.myLineup.xi.length === 0, 'lineups restored after stop');
  }
  // seat reclaim: Sam drops, comes back on a "new phone" and taps his team
  {
    const team = c.state.me.team;
    c.s.close();
    await sleep(200);
    const c2 = bot('Sam');
    await sleep(100);
    const rj = await c2.call('room:join', { code: a.state.code, userId: 'sam_newphone_01', name: 'Samuel', claimTeam: team });
    assert(rj.ok && rj.team === team, 'reclaimed seat ' + JSON.stringify(rj));
    const steal = await bot('Mallory').call('room:join', { code: a.state.code, userId: 'mallory_000001', name: 'Mal', claimTeam: 'MI' });
    assert(!steal.ok, 'cannot take an online player seat');
    await sleep(150);
    bots[2] = c2;
    c = c2;
  }

  // lineups: submit auto lineups, try an illegal one first
  for (const x of bots) {
    assert(x.state.myLineup.xi.length === 0 && x.state.myLineup.impact.length === 0, 'XI starts empty');
    const lu = buildXI(x);
    const squadIds = x.state.teams.find((t) => t.code === x.state.me.team).players.map((p) => p.id);
    const bad = await x.call('lineup:save', { lineup: { xi: squadIds.slice(0, 1), impact: [], captain: squadIds[0] }, submit: true });
    if (squadIds.length > 1) assert(!bad.ok, 'short XI must be rejected');
    const ok = await x.call('lineup:save', { lineup: lu, submit: true });
    assert(ok.ok, 'save lineup ' + ok.error + ' squad ' + squadIds.length);
  }
  assert((await a.call('host:judge')).ok, 'judge');
  const t2 = Date.now();
  while (a.state.status !== 'results' && Date.now() - t2 < 100000) await sleep(200);
  assert(a.state.status === 'results', 'results phase ' + a.state.status + ' ' + a.state.judgeError);
  const r = a.state.result;
  console.log('WINNER', r.winner, '|', r.headline);
  for (const t of r.teams) console.log(`  ${t.team} ${t.score}  bat ${t.batting} bowl ${t.bowling} bal ${t.balance} imp ${t.impact} cap ${t.captaincy}`);
  console.log('judge:', r.judge);

  // ---------- trade window vote ----------
  assert((await a.call('vote', { yes: true })).ok, 'vote a');
  assert((await b.call('vote', { yes: true })).ok, 'vote b');
  assert((await c.call('vote', { yes: false })).ok, 'vote c');
  await sleep(200);
  assert(a.state.status === 'trading', 'trading opened ' + a.state.status);
  const squadOf = (x, t) => x.state.teams.find((q) => q.code === t).players;
  const purse = (t) => a.state.teams.find((q) => q.code === t).purseLeft;
  // release
  const aSquad = squadOf(a, 'CSK');
  const relId = aSquad[aSquad.length - 1].id;
  const before = purse('CSK');
  assert((await a.call('trade:release', { playerId: relId })).ok, 'release');
  await sleep(150);
  assert(purse('CSK') === before + aSquad[aSquad.length - 1].price, 'refund on release');
  assert((await a.call('trade:unrelease', { playerId: relId })).ok, 'unrelease');
  assert((await a.call('trade:release', { playerId: relId })).ok, 'release again');
  // trade CSK -> MI: one player each + 1 Cr cash from CSK
  await sleep(150);
  const give = squadOf(a, 'CSK')[0].id;
  const get = squadOf(a, 'MI')[0].id;
  const notMine = await a.call('trade:propose', { to: 'MI', give: [get], get: [], cash: 0 });
  assert(!notMine.ok, 'cannot offer someone else player');
  assert((await a.call('trade:propose', { to: 'MI', give: [give], get: [get], cash: 100 })).ok, 'propose');
  await sleep(150);
  const offer = b.state.offers.find((o) => o.status === 'pending');
  const wrong = await c.call('trade:respond', { id: offer.id, accept: true });
  assert(!wrong.ok, 'only receiver can accept');
  const pCSK = purse('CSK'), pMI = purse('MI');
  assert((await b.call('trade:respond', { id: offer.id, accept: true })).ok, 'accept');
  await sleep(150);
  assert(squadOf(a, 'MI').some((p) => p.id === give) && squadOf(a, 'CSK').some((p) => p.id === get), 'players swapped');
  console.log('trade purses CSK', pCSK, '->', purse('CSK'), ' MI', pMI, '->', purse('MI'));
  // mini auction (starred + released only)
  await c.call('wish:toggle', { playerId: a.state.unsold[0] ?? require('../src/data/players').PLAYERS.map((p) => p.id).find((i) => !a.state.teams.some((t) => t.players.some((p) => p.id === i))) });
  assert((await a.call('host:startMini', { mode: 'starred' })).ok, 'start mini');
  await sleep(300);
  assert(a.state.status === 'auction' && a.state.stage === 'mini', 'mini auction running');
  console.log('mini pool', a.state.totalInPool, 'first set', a.state.current?.set);
  const t3 = Date.now();
  let lastMini = null;
  while (Date.now() - t3 < 20000 && a.state.held !== 'exhausted') {
    const cur = a.state.current;
    if (cur && cur.phase === 'bidding' && cur.id !== lastMini) {
      lastMini = cur.id;
      await c.call('bid', { amount: cur.minBid });
      await a.call('pass'); await b.call('pass');
    }
    await sleep(100);
  }
  assert((await a.call('host:end')).ok, 'end mini');
  await sleep(200);
  for (const x of bots) {
    const kept = x.state.myLineup;
    const ok = await x.call('lineup:save', { lineup: kept.xi.length ? kept : buildXI(x), submit: true });
    assert(ok.ok, 'mini lineup ' + ok.error);
  }
  // mini verdict via the copy/paste flow (host's own Claude/ChatGPT app)
  const notHostPrompt = await b.call('host:judgePrompt');
  assert(!notHostPrompt.ok, 'only host gets the prompt');
  const pr = await a.call('host:judgePrompt');
  assert(pr.ok && pr.prompt.includes('Reply with ONLY a JSON object'), 'prompt returned');
  const bad = await a.call('host:judgeManual', { text: 'sorry I cannot help' });
  assert(!bad.ok, 'garbage reply rejected');
  const owned = a.state.teams.filter((t) => t.owner && t.count).map((t) => t.code);
  const reply = 'Here you go:\n```json\n' + JSON.stringify({ winner: owned[1], headline: 'h', summary: 's',
    teams: owned.map((t, i) => ({ team: t, score: 70 + i * 5, batting: 7, bowling: 7, balance: 7, impact: 7, captaincy: 7, strengths: [], weaknesses: [], keyPlayer: '', verdict: 'v' })),
    awards: [] }) + '\n```';
  assert((await a.call('host:judgeManual', { text: reply })).ok, 'manual judge accepted');
  const t4 = Date.now();
  while (a.state.status !== 'results' && Date.now() - t4 < 60000) await sleep(200);
  assert(a.state.final && a.state.stage === 'mini' && a.state.megaResult, 'final mini results with mega comparison');
  assert(a.state.result.judge === 'manual', 'manual judge label');
  console.log('MINI WINNER (pasted verdict)', a.state.result.winner, 'mega winner was', a.state.megaResult.winner);
  // ---------- campaign: points, awards, season 2 with retention + RTM ----------
  const { rooms } = require('../src/server');
  assert(a.state.pointsLog.length === 2, 'two verdicts scored');
  assert(a.state.clockMarks.some((m) => m.status === 'auction' && m.stage === 'mini'), 'clock marks recorded');
  const totalPts = a.state.standings.reduce((n, r) => n + r.points, 0);
  assert(totalPts === 2 * (10 + 7 + 5), 'points 10/7/5 per verdict, got ' + totalPts);
  console.log('standings', a.state.standings.map((r) => `${r.team} ${r.points}`).join(', '));
  const aw = a.state.result.awards;
  assert(aw.length >= 3 && aw.every((x) => x.title && x.team && x.reason), 'awards ' + JSON.stringify(aw));
  for (const x of aw) console.log(`  ${x.icon} ${x.title}: ${x.owner} (${x.team}) ${x.player} | ${x.reason}`);
  assert(!(await b.call('host:retention')).ok, 'only host starts retention');
  assert((await a.call('host:retention')).ok, 'retention');
  await sleep(150);
  assert(a.state.status === 'retention', 'retention status');
  const sq = (t) => a.state.teams.find((q) => q.code === t).players;
  const cskIds = sq('CSK').map((p) => p.id);
  await a.call('retain:toggle', { playerId: cskIds[0] });
  if (cskIds.length >= 2) {
    assert(!(await a.call('retain:ready')).ok, 'need at least 2 retained');
    await a.call('retain:toggle', { playerId: cskIds[1] });
  }
  assert((await a.call('retain:ready')).ok, 'ready');
  const miIds = sq('MI').map((p) => p.id);
  for (const id of miIds.slice(0, 3)) await b.call('retain:toggle', { playerId: id });
  assert(!(await a.call('retain:toggle', { playerId: miIds[0] })).ok, 'cannot retain other team player');
  const keepN = { CSK: Math.min(2, cskIds.length), MI: 3, RCB: Math.min(2, sq('RCB').length) };
  await sleep(100);
  console.log('retention', JSON.stringify(a.state.retention.teams));
  const rtmTarget = miIds[miIds.length - 1];
  assert((await a.call('host:season2')).ok, 'season 2');
  await sleep(200);
  assert(a.state.season === 2 && a.state.status === 'auction' && a.state.stage === 'mega', 'season 2 auction');
  for (const t of ['CSK', 'MI', 'RCB']) {
    assert(a.state.rtmCards[t] === 6 - keepN[t], 'rtm cards ' + JSON.stringify(a.state.rtmCards));
    assert(sq(t).length === keepN[t], 'retained squad ' + t);
  }
  assert(sq('CSK').every((p) => p.retained), 'retained flag');
  const cskSpent = sq('CSK').reduce((n, p) => n + p.price, 0);
  assert(a.state.teams.find((t) => t.code === 'CSK').purseLeft === a.state.settings.purse - cskSpent, 'retention cost off purse');
  assert(a.state.rtmFrom[rtmTarget] === 'MI', 'released player is RTM eligible for MI');
  // put the MI player up next, CSK buys him, MI uses RTM
  const room = rooms.get(a.state.code);
  if (a.state.current?.id !== rtmTarget) {
    room.queue = room.queue.filter((q) => q.id !== rtmTarget);
    room.queue.unshift({ id: rtmTarget, set: 'Test set' });
    await a.call('host:skip');
  }
  const t5 = Date.now();
  while (!(a.state.current?.id === rtmTarget && a.state.current.phase === 'bidding') && Date.now() - t5 < 8000) await sleep(100);
  assert(a.state.current?.id === rtmTarget, 'RTM target up');
  const bidAmt = a.state.current.minBid;
  const cb = await a.call('bid', { amount: bidAmt });
  assert(cb.ok, 'csk bids ' + cb.error + ' ' + JSON.stringify(a.state.current));
  await b.call('pass'); await c.call('pass');
  const t6 = Date.now();
  while (a.state.current?.phase !== 'rtm' && Date.now() - t6 < 8000) await sleep(100);
  assert(a.state.current.phase === 'rtm' && a.state.current.rtm.team === 'MI' && a.state.current.rtm.winner === 'CSK', 'rtm offered');
  assert(!(await a.call('rtm:decide', { use: true })).ok, 'only MI decides');
  assert((await b.call('rtm:decide', { use: true })).ok, 'MI uses RTM');
  await sleep(150);
  assert(a.state.current.phase === 'sold' && a.state.current.bid.team === 'MI' && a.state.current.bid.amount === bidAmt, 'sold to MI via RTM');
  assert(a.state.rtmCards.MI === 6 - keepN.MI - 1, 'card used');
  console.log('RTM ok:', P.get(rtmTarget).name, 'back to MI at', bidAmt);
  // finish season 2 quickly
  assert((await a.call('host:end')).ok, 'end s2 auction');
  await sleep(200);
  for (const x of bots) assert((await x.call('lineup:save', { lineup: buildXI(x), submit: true })).ok, 's2 lineup');
  assert((await a.call('host:judge', { mode: 'builtin' })).ok, 's2 judge');
  const t7 = Date.now();
  while (a.state.status !== 'results' && Date.now() - t7 < 10000) await sleep(100);
  for (const x of bots) await x.call('vote', { yes: false });
  await sleep(200);
  assert(a.state.final && a.state.campaignOver, 'campaign over after season 2');
  assert(a.state.pointsLog.length === 3, 'three verdicts');
  assert(!(await a.call('host:retention')).ok, 'no season 3');
  console.log('final standings', a.state.standings.map((r) => `${r.team} ${r.points}`).join(', '));
  // restart same room
  assert((await a.call('host:restart')).ok, 'restart');
  await sleep(200);
  assert(a.state.status === 'lobby' && a.state.gameNo === 2 && a.state.teams.every((t) => t.count === 0), 'fresh lobby');
  assert(a.state.season === 1 && a.state.pointsLog.length === 0 && a.state.standings.every((r) => r.points === 0), 'campaign reset');
  assert(a.state.history.length === 2, 'history kept');

  // ---------- voice signalling ----------
  const vj = await a.call('voice:join');
  const vj2 = await b.call('voice:join');
  assert(vj.ok && vj2.ok && vj2.peers.includes(vj.self), 'voice peers');
  const got = new Promise((res) => a.s.once('voice:signal', res));
  b.s.emit('voice:signal', { to: vj.self, data: { sdp: 'fake' } });
  const sig = await got;
  assert(sig.from === vj2.self && sig.data.sdp === 'fake', 'signal relayed');
  await sleep(100);
  assert(a.state.voice.length === 2, 'voice list in state');
  // host hand-over: explicit transfer, then take over when the host is offline
  {
    const { rooms } = require('../src/server');
    const room = rooms.get(a.state.code);
    assert(!(await b.call('host:claim')).ok, 'cannot take over an online host');
    assert((await a.call('host:transfer', { to: b.state.me.userId })).ok, 'make host');
    await sleep(150);
    assert(b.state.me.isHost && !a.state.me.isHost, 'b is host now');
    const bId = b.state.me.userId;
    b.s.close();
    await sleep(200);
    assert(!(await a.call('host:claim')).ok, 'too early to take over');
    room.members.get(bId).offlineSince = Date.now() - 31000;
    assert((await a.call('host:claim')).ok, 'take over after 30s');
    await sleep(150);
    assert(a.state.me.isHost, 'a took over as host');
  }
  console.log('SIM OK');
  for (const x of bots) x.s.close();
  server.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
