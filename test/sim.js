// End-to-end simulation: 3 bots create/join a room, bid, pass, wishlist, accelerate, end, build XIs, get judged.
// Usage: node test/sim.js   (starts its own server on a temp DB)
const path = require('node:path');
const os = require('node:os');
process.env.PORT = process.env.PORT || '3999';
process.env.DB_PATH = path.join(os.tmpdir(), `ipl-sim-${Date.now()}.db`);
process.env.AUTO_BOT = '0';
process.env.MISSION_READ_MS = '0';
process.env.MINI_COUNTDOWN_MS = '400'; // no countdown before the first player in tests // fixed 3-team room; the auto-bot has its own test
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
  assert(!(await a.call('react', { emoji: '👏' })).ok, 'only the four reactions');
  // banter lines and short chat float up everyone's screen with the sender
  {
    const floats = [];
    b.s.on('float', (f) => floats.push(f));
    await sleep(2100);
    assert((await a.call('banter', { i: 0 })).ok, 'banter');
    assert(!(await a.call('banter', { i: 99 })).ok, 'unknown banter line');
    await a.call('chat', { text: 'Bumrah is mine' });
    await a.call('chat', { text: 'second one too soon' });
    await a.call('chat', { text: 'x'.repeat(60) });
    await sleep(200);
    assert(floats.some((f) => f.kind === 'banter' && f.text.includes('Paisa') && f.name === 'Kush'), 'banter floats with sender');
    assert(floats.filter((f) => f.kind === 'chat').length === 1 && floats.find((f) => f.kind === 'chat').text === 'Bumrah is mine', 'one short chat floats per 5 s');
  }
  const notHost = await b.call('auction:start');
  assert(!notHost.ok, 'non-host cannot start');
  await a.call('settings:update', { openTimer: 3, bidTimer: 3, warBonus: 1, gap: 1, poolSize: 'quick' });
  const st = await a.call('auction:start');
  assert(st.ok, 'start ' + st.error);
  await sleep(200);
  console.log('room', code, 'pool', a.state.totalInPool, 'first', a.state.current?.id);

  const bots = [a, b, c];
  await sleep(150);
  assert(a.state.myMission && a.state.myMission.text && b.state.myMission && c.state.myMission, 'every owner has a secret mission');
  assert(new Set([a, b, c].map((x) => x.state.myMission.id)).size === 3, 'missions differ');
  console.log('missions:', [a, b, c].map((x) => `${x.state.me.team}: ${x.state.myMission.text}`).join(' | '));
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

  // cancelling judging must not leave anyone's XI auto-locked
  {
    assert(!(await b.call('host:startJudging')).ok, 'only host starts judging');
    assert((await a.call('host:startJudging')).ok, 'host starts judging');
    await sleep(150);
    assert(a.state.status === 'judging' && /^GAV-[A-Z0-9]{4}$/.test(a.state.judgeStatus.code), 'judging with a verdict code');
    assert(b.state.quiz && b.state.quiz.questions.length === 3, 'guessing game drawn');
    assert(!(await b.call('lineup:save', { lineup: buildXI(b), submit: true })).ok, 'XIs locked while judging');
    assert(!(await b.call('host:cancelJudge')).ok, 'only host cancels');
    assert((await a.call('host:cancelJudge')).ok, 'host cancels judging');
    await sleep(150);
    assert(a.state.status === 'building' && !a.state.quiz && !b.state.myLineup.submitted && b.state.myLineup.xi.length === 0, 'lineups restored after cancel');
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
  // judging: everyone guesses, the host uses the built-in judge
  assert((await a.call('host:startJudging')).ok, 'start judging');
  await sleep(150);
  const qz = a.state.quiz;
  assert(qz && qz.teams.length === 3, 'quiz teams ' + JSON.stringify(qz));
  for (const qq of qz.questions) {
    assert((await a.call('guess', { qid: qq.id, team: qz.teams[0] })).ok, 'a guesses');
    assert((await b.call('guess', { qid: qq.id, team: qz.teams[1] })).ok, 'b guesses');
  }
  assert(!(await b.call('guess', { qid: 'nope', team: qz.teams[0] })).ok, 'unknown question rejected');
  await sleep(150);
  assert(c.state.quiz.guessed === 2 && Object.keys(c.state.quiz.mine).length === 0, 'picks stay hidden, count shown');
  assert(!(await b.call('host:judgeBuiltin')).ok, 'only host judges');
  assert((await a.call('host:judgeBuiltin')).ok, 'built-in judge');
  await sleep(200);
  assert(a.state.status === 'results', 'results phase ' + a.state.status + ' ' + a.state.judgeError);
  const r = a.state.result;
  assert(r.quiz && r.quiz.questions.length === 3 && r.quiz.players.length === 2, 'quiz scored ' + JSON.stringify(r.quiz));
  for (const uid of r.quiz.oracles) assert(a.state.oracles[uid] === 1, 'oracle badge counted');
  for (const t of r.quiz.bonusTeams) assert(a.state.standings.find((x) => x.team === t).oracle === 1, 'oracle +1 room point');
  assert(!(await b.call('guess', { qid: qz.questions[0].id, team: qz.teams[0] })).ok, 'guesses closed after the verdict');
  console.log('guessing game:', r.quiz.questions.map((q) => `${q.text} ${q.correct.join('/')}`).join(' | '), '| oracles', r.quiz.oracles.length);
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
  // everyone taps ready -> the mini auction starts on its own after a short countdown
  assert((await a.call('trade:ready')).ok && (await b.call('trade:ready')).ok, 'ready');
  await sleep(100);
  assert(!a.state.miniStartsAt, 'no countdown until everyone is ready');
  await c.call('trade:ready');
  await sleep(100);
  assert(a.state.miniStartsAt && a.state.status === 'trading', 'countdown started');
  await c.call('trade:ready'); // un-ready cancels it
  await sleep(100);
  assert(!a.state.miniStartsAt, 'countdown cancelled');
  await c.call('trade:ready');
  await sleep(700);
  assert(a.state.status === 'auction' && a.state.stage === 'mini', 'mini auction running');
  console.log('mini pool', a.state.totalInPool, 'first set', a.state.current?.set);
  assert(a.state.rtmCards.CSK === 1 && a.state.rtmFrom[relId] === 'CSK', 'CSK gets an RTM card for its released player ' + JSON.stringify(a.state.rtmCards));
  const t3 = Date.now();
  let lastMini = null, rtmUsed = false;
  while (Date.now() - t3 < 30000 && a.state.held !== 'exhausted') {
    const cur = a.state.current;
    if (cur && cur.phase === 'rtm' && !rtmUsed) {
      assert(cur.id === relId && cur.rtm.team === 'CSK' && cur.rtm.winner === 'RCB', 'RTM offered to CSK for its released player');
      assert(!(await c.call('rtm:decide', { use: true })).ok, 'only CSK decides');
      assert((await a.call('rtm:decide', { use: true })).ok, 'CSK uses RTM');
      await sleep(150);
      // RCB (the winning bidder) gets one final raise, then CSK must match
      assert(a.state.current.rtm.step === 'raise', 'final raise step ' + JSON.stringify(a.state.current.rtm));
      assert(!(await a.call('rtm:raise', { amount: 5000 })).ok, 'only the winning bidder raises');
      const { nextBid } = require('../src/game/constants');
      const raised = nextBid(a.state.current.rtm.price);
      assert((await c.call('rtm:raise', { amount: raised })).ok, 'RCB raises');
      await sleep(150);
      assert(a.state.current.rtm.step === 'match' && a.state.current.rtm.price === raised, 'CSK must match the raise');
      assert((await a.call('rtm:decide', { use: true })).ok, 'CSK matches');
      rtmUsed = true;
      await sleep(150);
      assert(a.state.current.bid.team === 'CSK' && a.state.current.bid.amount === raised && a.state.rtmCards.CSK === 0, 'won back via RTM at the raised price');
      console.log('RTM final raise ok:', P.get(relId).name, 'for', raised);
    }
    if (cur && cur.phase === 'bidding' && cur.id !== lastMini) {
      lastMini = cur.id;
      await c.call('bid', { amount: cur.minBid });
      await a.call('pass'); await b.call('pass');
    }
    await sleep(100);
  }
  assert(rtmUsed, 'RTM happened in the mini auction');
  assert((await a.call('host:end')).ok, 'end mini');
  await sleep(200);
  for (const x of bots) {
    const kept = x.state.myLineup;
    const ok = await x.call('lineup:save', { lineup: kept.xi.length ? kept : buildXI(x), submit: true });
    assert(ok.ok, 'mini lineup ' + ok.error);
  }
  // mini verdict via the copy/paste flow (host's own ChatGPT / Claude app)
  assert(!(await a.call('host:judgePrompt')).ok, 'prompt needs judging started');
  assert((await a.call('host:startJudging')).ok, 'start judging mini');
  await sleep(100);
  const notHostPrompt = await b.call('host:judgePrompt');
  assert(!notHostPrompt.ok, 'only host gets the prompt');
  assert((await c.call('guess', { qid: a.state.quiz.questions[0].id, team: 'CSK' })).ok, 'guess before the copy');
  const pr = await a.call('host:judgePrompt');
  await sleep(100);
  const vcode = a.state.judgeStatus.code;
  assert(pr.ok && pr.prompt.includes(`"code": "${vcode}"`), 'prompt has the verdict code');
  assert(a.state.quiz.locked && !(await c.call('guess', { qid: a.state.quiz.questions[1].id, team: 'MI' })).ok, 'copying the prompt locks guesses');
  for (const bit of ['THIS IS THE FINAL VERDICT', 'Round 1 (mega auction verdict)', 'Changes since round 1', "Don't copy the round 1 scores", 'Bench (injury cover', '"change"']) assert(pr.prompt.includes(bit), 'final prompt missing: ' + bit);
  console.log('final prompt round 1 context:', pr.prompt.split('\n').filter((l) => l.startsWith('- Bought in the mini') || l.startsWith('- Released')).slice(0, 2).join(' | '));
  const bad = await a.call('host:judgeManual', { text: 'sorry I cannot help' });
  assert(!bad.ok, 'garbage reply rejected');
  const owned = a.state.teams.filter((t) => t.owner && t.count).map((t) => t.code);
  const old = await a.call('host:judgeManual', { text: JSON.stringify({ code: 'GAV-ZZZZ', teams: owned.map((t) => ({ team: t, score: 70 })) }) });
  assert(!old.ok && /older prompt/.test(old.error), 'old verdict rejected: ' + old.error);
  const reply = 'Checked recent form first.\n```json\n' + JSON.stringify({ code: vcode, winner: owned[1], headline: 'h', summary: 's',
    teams: owned.map((t, i) => ({ team: t, score: 70 + i * 5, batting: 7, bowling: 7, balance: 7, impact: 7, captaincy: 7, strengths: [], weaknesses: [], keyPlayer: '', verdict: 'v' })),
    awards: [] }) + '\n```';
  assert((await a.call('host:judgeManual', { text: reply })).ok, 'manual judge accepted');
  const t4 = Date.now();
  while (a.state.status !== 'results' && Date.now() - t4 < 60000) await sleep(200);
  assert(a.state.final && a.state.stage === 'mini' && a.state.megaResult, 'final mini results with mega comparison');
  assert(a.state.result.judge === 'manual' && a.state.result.raw.startsWith('Checked recent form'), 'manual judge label and raw answer kept');
  const mis = a.state.result.missions;
  assert(mis && mis.length === 3 && mis.every((m) => m.text && typeof m.done === 'boolean'), 'missions revealed at the end ' + JSON.stringify(mis));
  assert(!a.state.myMission, 'mission strip gone once revealed');
  assert(Array.isArray(a.state.result.rivalries), 'rivalries listed');
  const misPts = mis.reduce((n, m) => n + m.pts, 0);
  assert(a.state.standings.reduce((n, r) => n + (r.mission || 0), 0) === misPts, 'mission points in the table');
  console.log('missions done:', mis.map((m) => `${m.team} ${m.done ? '✅' : '❌'} ${m.progress}`).join(' | '), '| rivalries', JSON.stringify(a.state.result.rivalries));
  console.log('commentator:', a.state.chat.filter((m) => m.text.startsWith('🎙️')).map((m) => m.text).slice(0, 3).join(' / ') || '(no big moments)');
  console.log('MINI WINNER (pasted verdict)', a.state.result.winner, 'mega winner was', a.state.megaResult.winner);
  // ---------- campaign: points, awards, season 2 with retention + RTM ----------
  const { rooms } = require('../src/server');
  assert(a.state.pointsLog.length === 2, 'two verdicts scored');
  assert(a.state.clockMarks.some((m) => m.status === 'auction' && m.stage === 'mini'), 'clock marks recorded');
  const { gapPoints } = require('../src/game/constants');
  for (const l of a.state.pointsLog) {
    const top = Math.max(...l.rows.map((x) => x.score));
    assert(l.rows[0].pts === 10 && l.rows.every((x) => x.pts === gapPoints(x.score, top)), 'gap points ' + JSON.stringify(l.rows));
  }
  const totalPts = a.state.standings.reduce((n, r) => n + r.points, 0);
  const orcPts = a.state.standings.reduce((n, r) => n + (r.oracle || 0), 0);
  assert(totalPts === misPts + orcPts + a.state.pointsLog.reduce((n, l) => n + l.rows.reduce((m, x) => m + x.pts, 0), 0), 'table sums verdicts + missions + oracle');
  const champ = a.state.gameTotals[0];
  assert(champ && champ.points === Math.max(...a.state.standings.map((r) => r.points)), 'champion by total ' + JSON.stringify(a.state.gameTotals));
  console.log('oracle pts', orcPts, '| champion', champ.team, champ.points);
  const champOwner = [a, b, c].find((x) => x.state.me.team === champ.team);
  assert(a.state.trophies[champOwner.userId] === 1 && Object.values(a.state.trophies).reduce((x, y) => x + y, 0) >= 1, 'champion gets a trophy ' + JSON.stringify(a.state.trophies));
  console.log('standings', a.state.standings.map((r) => `${r.team} ${r.points}`).join(', '));
  const aw = a.state.result.awards;
  assert(aw.length >= 3 && aw.every((x) => x.title && x.team && x.reason), 'awards ' + JSON.stringify(aw));
  for (const x of aw) console.log(`  ${x.icon} ${x.title}: ${x.owner} (${x.team}) ${x.player} | ${x.reason}`);
  // restart same room
  assert((await a.call('host:restart')).ok, 'restart');
  await sleep(200);
  assert(a.state.status === 'lobby' && a.state.gameNo === 2 && a.state.teams.every((t) => t.count === 0), 'fresh lobby');
  assert(a.state.pointsLog.length === 2 && a.state.standings.reduce((n, r) => n + r.points, 0) === totalPts, 'room table carries over');
  assert(!a.state.myMission, 'no mission until the next auction starts');
  assert(a.state.trophies[champOwner.userId] === 1, 'trophies carry over to the next game');
  assert(a.state.history.length === 1, 'history kept');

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
    room.status = 'judging';
    const busy = await a.call('host:claim');
    assert(!busy.ok && /AI verdict/.test(busy.error), 'no takeover while the host fetches the verdict');
    room.status = 'lobby';
    assert((await a.call('host:claim')).ok, 'take over after 30s');
    await sleep(150);
    assert(a.state.me.isHost, 'a took over as host');
    // b comes back: host goes back to b
    const b2 = bot('Ravi');
    await sleep(100);
    assert((await b2.call('room:join', { code: a.state.code, userId: bId, name: 'Ravi' })).ok, 'b rejoins');
    await sleep(150);
    assert(b2.state.me.isHost && !a.state.me.isHost, 'returning host gets it back');
    // a host who hands over on purpose doesn't take it back on return
    assert((await b2.call('host:transfer', { to: a.state.me.userId })).ok, 'hand over on purpose');
    b2.s.close();
    await sleep(150);
    const b3 = bot('Ravi');
    await sleep(100);
    await b3.call('room:join', { code: a.state.code, userId: bId, name: 'Ravi' });
    await sleep(150);
    assert(a.state.me.isHost && !b3.state.me.isHost, 'voluntary hand-over sticks');
    b3.s.close();
  }
  // a finished game lands in each player's profile history
  {
    const store = require('../src/db');
    await store.flush();
    const h = await store.history(a.userId, 5);
    assert(h.length >= 1 && h[0].team === 'CSK' && Number(h[0].of_teams) >= 2, `history line: ${JSON.stringify(h[0])}`);
    assert(h[0].mega_score != null, 'history has the judge score');
  }
  console.log('SIM OK');
  for (const x of bots) x.s.close();
  server.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
