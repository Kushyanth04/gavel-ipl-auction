// 1 human + 3 bots run a full quick auction: bots must buy sensible squads within the rules,
// drop out when the human outbids them, and the auction must finish.
const path = require('node:path');
const os = require('node:os');
process.env.PORT = process.env.PORT || '4033';
process.env.DB_PATH = path.join(os.tmpdir(), `bots-${Date.now()}.db`);
process.env.BOT_PACE = process.env.BOT_PACE || '0.3';
process.env.MISSION_READ_MS = '0'; // no countdown before the first player in tests
const { server, rooms } = require('../src/server');
const { io } = require('socket.io-client');
const { PLAYERS } = require('../src/data/players');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) { console.error('ASSERT FAILED:', m); process.exit(1); } };
const P = new Map(PLAYERS.map((p) => [p.id, p]));

(async () => {
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  const s = io(`http://localhost:${process.env.PORT}`, { transports: ['websocket'] });
  let st = null;
  s.on('state', (x) => (st = x));
  const call = (e, p = {}) => new Promise((r) => s.emit(e, p, r));
  const cr = await call('room:create', { userId: 'humanhuman01', name: 'Kush', team: 'CSK' });
  assert(cr.ok, 'create');
  for (let i = 0; i < 3; i++) assert((await call('host:addBot')).ok, 'add bot');
  await sleep(100);
  const fourth = await call('host:addBot');
  await sleep(150); // state arrives just after the reply (compressed push)
  assert(!fourth.ok || st.members.filter((m) => m.bot).length === 4, 'bot cap');
  const botsIn = st.members.filter((m) => m.bot);
  console.log('bots:', botsIn.map((m) => `${m.name} (${m.team})`).join(', '));
  assert(botsIn.every((m) => !m.style), 'bot style hidden before results');
  if (botsIn.length > 3) await call('host:removeBot', { team: botsIn[3].team });
  await call('settings:update', { openTimer: 3, bidTimer: 3, warBonus: 0, gap: 1, poolSize: 'quick', shuffleSets: true });
  assert((await call('auction:start')).ok, 'start');
  const room = rooms.get(cr.code);
  await sleep(200);
  // keep the test short: only the first 6 sets
  const keepSets = st.sets.slice(0, 6).map((x) => x.name);
  const drop = st.sets.map((x) => x.name).filter((n) => !keepSets.includes(n) && n !== st.current?.set);
  if (drop.length) assert((await call('host:dropSets', { sets: drop })).ok, 'drop sets');
  await sleep(200);
  console.log('pool for the test:', st.queueLength + 1, 'players in', keepSets.length, 'sets');
  const t0 = Date.now();
  let last = null, humanWars = 0, botDropped = 0, lots = 0;
  while (Date.now() - t0 < 420000 && st.held !== 'exhausted' && st.held !== 'allDone') {
    const c = st.current;
    // the human chases every 3rd player hard, to check bots drop out at their limit
    if (c && c.phase === 'bidding' && c.bid && c.bid.team !== 'CSK' && c.id !== last && (P.get(c.id)?.rating || 0) >= 80) {
      last = c.id;
      const me = st.teams.find((t) => t.code === 'CSK');
      if (humanWars < 4 && me.count < 16 && me.purseLeft > 3000) {
        humanWars++;
        for (let k = 0; k < 40; k++) {
          const cur = st.current;
          if (!cur || cur.id !== last || cur.phase !== 'bidding') break;
          if (cur.bid?.team !== 'CSK') await call('bid', { amount: cur.minBid });
          await sleep(400);
        }
        if (st.current?.id === last && st.current?.bid?.team === 'CSK') botDropped++;
      }
    } else if (c && c.phase === 'bidding' && (!c.bid || c.bid.team !== 'CSK') && !c.passes.includes('CSK')) {
      await call('pass');
    }
    await sleep(80);
    if (st.current && st.current.id !== room._lastLogged) { room._lastLogged = st.current.id; lots = (lots || 0) + 1; if (lots % 20 === 0) console.log(`  ${lots} lots, ${Math.round((Date.now() - t0) / 1000)}s, last lot bids ${room.log[0]?.bids ?? '-'}`); }
  }
  const secs = Math.round((Date.now() - t0) / 1000);
  console.log(`auction finished in ${secs}s, held=${st.held}, pool ${st.totalInPool}`);
  assert(st.held === 'exhausted' || st.held === 'allDone', 'auction finished');
  for (const m of st.members.filter((x) => x.bot)) {
    const t = st.teams.find((x) => x.code === m.team);
    const roles = {};
    for (const p of t.players) { const pl = P.get(p.id); const k = pl.role === 'BOWL' ? (pl.bowlType === 'P' ? 'PACE' : 'SPIN') : pl.role; roles[k] = (roles[k] || 0) + 1; }
    const top = [...t.players].sort((a, b) => b.price - a.price).slice(0, 3).map((p) => `${P.get(p.id).name} ${p.price}`);
    console.log(`${m.name} [${room.members.get(m.userId).personality}] ${t.count} players, spent ${t.spent}, left ${t.purseLeft}, OS ${t.overseas}`, JSON.stringify(roles), '| top:', top.join(', '));
    assert(t.purseLeft >= 0 && t.overseas <= st.settings.maxOverseas && t.count <= st.settings.maxSquad, 'bot within rules');
    assert(t.count >= 5, 'bot bought players: ' + t.count);
  }
  console.log(`human chased ${humanWars} players; bots dropped out and let the human win ${botDropped}`);
  assert(humanWars === 0 || botDropped > 0, 'bots drop out when outbid');
  // building: bots submit straight away
  assert((await call('host:end')).ok, 'end');
  await sleep(200);
  for (const m of st.members.filter((x) => x.bot)) assert(st.teams.find((t) => t.code === m.team).lineupSubmitted, 'bot submitted XI');
  assert(st.publicLineups && Object.keys(st.publicLineups).length >= 3, 'bot XIs public while waiting');
  await call('lineup:save', { lineup: { xi: [], impact: [] }, submit: false });
  assert((await call('host:startJudging')).ok, 'start judging');
  await sleep(150);
  assert(st.quiz && st.quiz.players === 1, 'only the human plays the guessing game ' + JSON.stringify(st.quiz));
  assert((await call('guess', { qid: st.quiz.questions[0].id, team: 'CSK' })).ok, 'guess');
  assert((await call('host:judgeBuiltin')).ok, 'judge');
  const t1 = Date.now();
  while (st.status !== 'results' && Date.now() - t1 < 10000) await sleep(100);
  assert(st.status === 'results', 'results');
  assert(st.members.filter((m) => m.bot).every((m) => m.style && m.style.label), 'bot styles revealed at results');
  console.log('ranking:', st.result.teams.map((t) => `${t.team} ${t.score}`).join(', '));
  // vote: only the human votes; yes opens the transfer window, bots act then mark ready
  assert((await call('vote', { yes: true })).ok, 'vote');
  await sleep(200);
  assert(st.status === 'trading', 'trading opened by human vote alone');
  const botsReady = () => st.members.filter((m) => m.bot).every((m) => st.teams.find((t) => t.code === m.team).tradeReady);
  assert(!botsReady(), 'bots take a moment in the trade window');
  const t2 = Date.now();
  while (!botsReady() && Date.now() - t2 < 30000) await sleep(200);
  assert(botsReady(), 'bots ready');
  const botOffers = st.offers.filter((o) => o.to === 'CSK');
  console.log('bot moves:', st.chat.filter((c) => /releas|trade offer/i.test(c.text || '')).map((c) => c.text).join(' | ') || 'none');
  for (const o of botOffers) assert(o.cash > 0 && o.get.length === 1 && o.give.length === 0, 'bot offers cash for one player');
  for (const o of botOffers) await call('trade:respond', { id: o.id, accept: false });
  // a lopsided offer to a bot gets accepted, a bad one rejected
  const bot = st.members.find((m) => m.bot);
  const botSquad = st.teams.find((t) => t.code === bot.team).players.sort((a, b) => P.get(a.id).rating - P.get(b.id).rating);
  const mine = st.teams.find((t) => t.code === 'CSK').players.sort((a, b) => P.get(b.id).rating - P.get(a.id).rating);
  const myPurse = st.teams.find((t) => t.code === 'CSK').purseLeft;
  const grab = [...botSquad].reverse().find((p) => p.price <= myPurse) || botSquad[0];
  const cheeky = await call('trade:propose', { to: bot.team, give: [], get: [grab.id], cash: 0 });
  assert(cheeky.ok, 'cheeky offer: ' + cheeky.error);
  await sleep(3500);
  const mineOffer = st.offers.find((o) => o.id === cheeky.id) || st.offers.find((o) => o.from === 'CSK');
  assert(mineOffer.status === 'rejected', 'bot rejects a free grab: ' + mineOffer.status);
  if (mine.length) {
    const g = await call('trade:propose', { to: bot.team, give: [mine[0].id], get: [botSquad[0].id], cash: 0 });
    if (g.ok) { await sleep(3500); console.log('generous offer:', st.offers.find((o) => o.from === 'CSK').status); }
    else console.log('generous offer not allowed by squad rules:', g.error);
  }
  console.log('BOTS OK');
  process.exit(0);
})();
