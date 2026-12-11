// Small rooms get a bot automatically; 5-9 human teams vote on one before the first player.
const path = require('node:path');
const os = require('node:os');
process.env.PORT = '4044';
process.env.DB_PATH = path.join(os.tmpdir(), `autobot-${Date.now()}.db`);
process.env.BOT_VOTE_MS = '1500';
process.env.MISSION_READ_MS = '0'; // no countdown before the first player in tests
const { server, rooms } = require('../src/server');
const { io } = require('socket.io-client');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) { console.error('ASSERT FAILED:', m); process.exit(1); } };
const TEAMS = ['CSK', 'MI', 'RCB', 'KKR', 'SRH', 'RR', 'DC', 'PBKS', 'GT', 'LSG'];

function player(i) {
  const s = io(`http://localhost:${process.env.PORT}`, { transports: ['websocket'] });
  const p = { s, state: null, userId: `player_${i}_${Date.now()}` };
  s.on('state', (x) => (p.state = x));
  p.call = (e, d = {}) => new Promise((r) => s.emit(e, d, r));
  return p;
}
async function room(n) {
  const ps = Array.from({ length: n }, (_, i) => player(i));
  const code = (await ps[0].call('room:create', { userId: ps[0].userId, name: 'P0', team: TEAMS[0] })).code;
  for (let i = 1; i < n; i++) {
    await ps[i].call('room:join', { code, userId: ps[i].userId, name: `P${i}` });
    await ps[i].call('team:pick', { team: TEAMS[i] });
  }
  await sleep(150);
  return { ps, code, r: rooms.get(code) };
}
const bots = (r) => [...r.members.values()].filter((m) => m.bot);

(async () => {
  if (!server.listening) await new Promise((r) => server.once('listening', r));

  // 3 humans: a bot joins automatically, then bidding starts
  {
    const { ps, r } = await room(3);
    assert((await ps[0].call('auction:start')).ok, 'start');
    await sleep(200);
    assert(bots(r).length === 1 && r.current, 'small room gets one bot and the first player');
    assert(ps[1].state.chat.some((m) => /keep prices honest/.test(m.text)), 'chat explains the bot');
    console.log('3 humans -> auto bot', bots(r)[0].name, bots(r)[0].team);
    ps.forEach((p) => p.s.close());
  }
  // 3 humans + a lobby bot: nothing extra
  {
    const { ps, r } = await room(3);
    assert((await ps[0].call('host:addBot')).ok, 'lobby bot');
    await ps[0].call('auction:start'); await sleep(200);
    assert(bots(r).length === 1, 'no second bot when the host already added one');
    ps.forEach((p) => p.s.close());
  }
  // 6 humans: vote. 4 yes, 2 no -> bot
  {
    const { ps, r } = await room(6);
    await ps[0].call('auction:start'); await sleep(200);
    assert(ps[3].state.botVote && !r.current && bots(r).length === 0, 'vote before the first player');
    assert(!(await ps[1].call('bid', { amount: 200 })).ok, 'no bidding during the vote');
    for (let i = 0; i < 6; i++) assert((await ps[i].call('botvote', { yes: i < 4 })).ok, 'vote ' + i);
    await sleep(200);
    assert(!r.botVote && bots(r).length === 1 && r.current, 'majority yes adds a bot, then bidding starts');
    assert(Object.keys(r.missions).length === 6 && !r.missions[bots(r)[0].team], 'missions for humans only');
    console.log('6 humans, 4-2 yes -> bot', bots(r)[0].team);
    ps.forEach((p) => p.s.close());
  }
  // 5 humans: 2-2 then timeout -> tie means no bot
  {
    const { ps, r } = await room(5);
    await ps[0].call('auction:start'); await sleep(200);
    await ps[1].call('botvote', { yes: true }); await ps[2].call('botvote', { yes: true });
    await ps[3].call('botvote', { yes: false }); await ps[4].call('botvote', { yes: false });
    assert(r.botVote, 'still open, host has not voted');
    await sleep(1700);
    assert(!r.botVote && bots(r).length === 0 && r.current, 'tie means no bot after the timer');
    console.log('5 humans, 2-2 tie + timeout -> no bot');
    ps.forEach((p) => p.s.close());
  }
  // 7 humans: host closes the vote early with 1 yes
  {
    const { ps, r } = await room(7);
    await ps[0].call('auction:start'); await sleep(200);
    await ps[2].call('botvote', { yes: true });
    assert(!(await ps[2].call('host:closeBotVote')).ok, 'only host closes');
    assert((await ps[0].call('host:closeBotVote')).ok, 'host closes');
    await sleep(200);
    assert(bots(r).length === 1, '1-0 is a majority');
    ps.forEach((p) => p.s.close());
  }
  // 10 humans: no free franchise, no vote
  {
    const { ps, r } = await room(10);
    await ps[0].call('auction:start'); await sleep(200);
    assert(!r.botVote && bots(r).length === 0 && r.current, 'full room: no vote');
    ps.forEach((p) => p.s.close());
  }
  // mission countdown: the first player waits until everyone has read their mission
  {
    process.env.MISSION_READ_MS = '1200';
    const { ps, r } = await room(2);
    await ps[0].call('auction:start'); await sleep(200);
    assert(ps[1].state.startsAt && !r.current && ps[1].state.myMission, 'countdown before the first player');
    await sleep(1300);
    assert(!r.startsAt && r.current, 'first player after the countdown');
    process.env.MISSION_READ_MS = '60000';
    const b = await room(2);
    await b.ps[0].call('auction:start'); await sleep(200);
    assert(!(await b.ps[1].call('host:startNow')).ok, 'only host skips the countdown');
    assert((await b.ps[0].call('host:startNow')).ok && b.r.current, 'host starts now');
    console.log('mission countdown ok');
    [...ps, ...b.ps].forEach((p) => p.s.close());
  }
  // skip-set vote: every human owner has to agree; bots don't count
  {
    process.env.MISSION_READ_MS = '0';
    const { ps, r } = await room(2);
    await ps[0].call('auction:start'); await sleep(250);
    const set = r.current.set;
    const left = r.queue.filter((q) => q.set === set).length;
    assert((await ps[0].call('set:skipvote')).ok, 'vote 1');
    await sleep(100);
    assert(ps[1].state.skipVote.count === 1 && ps[1].state.skipVote.total === 2 && r.current.set === set, 'one of two');
    assert((await ps[0].call('set:skipvote')).ok && r.skipVote.teams && !r.skipVote.teams.CSK, 'toggle off');
    await ps[0].call('set:skipvote');
    assert((await ps[1].call('set:skipvote')).ok, 'vote 2');
    await sleep(200);
    assert(!r.queue.some((q) => q.set === set) && r.unsold.length >= left && ps[0].state.chat.some((m) => /Everyone voted to skip/.test(m.text)), `set skipped (${set}, ${left} to unsold)`);
    console.log('skip-set vote ok:', set);
    ps.forEach((p) => p.s.close());
  }
  console.log('AUTOBOT OK');
  process.exit(0);
})();
