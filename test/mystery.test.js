// Mystery player: one per non-marquee set, hidden from every client until the hammer.
const path = require('node:path');
const os = require('node:os');
process.env.DB_PATH = path.join(os.tmpdir(), `ipl-mystery-${Date.now()}.db`);
process.env.AUTO_BOT = '0';
process.env.MISSION_READ_MS = '0';
const { PLAYERS } = require('../src/data/players');
const { Room } = require('../src/game/room');
const { buildPrompt } = require('../src/game/judge');

const assert = (c, m) => { if (!c) { console.error('ASSERT FAILED:', m); process.exit(1); } };
const catalog = new Map(PLAYERS.map((p) => [p.id, p]));

// every player has a description line
for (const p of PLAYERS) assert(typeof p.desc === 'string' && p.desc.length > 5, 'desc for ' + p.name);

const room = new Room({ code: 'MYST01', hostId: 'h', catalog, emit: () => {} });
room.join('h', 'Kush', 's1', 'CSK');
room.join('g', 'Ravi', 's2', 'MI');
room.pickTeam('h', 'CSK');
room.pickTeam('g', 'MI');

// lobby: the sets preview already hides them
let st = room.stateFor('g');
const mysteries = room.plannedQueue().filter((q) => q.mystery);
const setNames = [...new Set(room.plannedQueue().map((q) => q.set))].filter((n) => n !== 'Marquee');
assert(mysteries.length >= setNames.length - 2 && mysteries.length <= setNames.length, `about one mystery per set (${mysteries.length} of ${setNames.length} sets)`);
assert(!mysteries.some((q) => q.set === 'Marquee'), 'never in the marquee set');
const json = JSON.stringify(st.sets);
for (const q of mysteries) assert(!json.includes(String(q.id)), 'real id hidden in lobby sets');
assert(Object.keys(st.mysteryCards).length === mysteries.length, 'mystery cards in lobby');
const card = Object.values(st.mysteryCards)[0];
assert(!('name' in card) && !('country' in card) && !('rating' in card) && !('bat' in card), 'card has no name, country or rating');

// host can switch it off and back on
room.updateSettings('h', { mystery: false });
assert(!room.plannedQueue().some((q) => q.mystery), 'off removes mystery players');
room.updateSettings('h', { mystery: true });
assert(room.plannedQueue().some((q) => q.mystery), 'on brings them back');

// auction: jump straight to the first mystery lot
room.startAuction('h');
const first = room.queue.findIndex((q) => q.mystery);
room.queue.splice(0, first);
room.clearBotTimers();
clearTimeout(room._timer); clearTimeout(room._gapTimer);
room.current = null;
room.nextPlayer();
const real = catalog.get(room.current.id);
assert(room.current.mystery, 'current lot is the mystery player');
for (const who of ['h', 'g']) {
  st = room.stateFor(who);
  const s = JSON.stringify(st);
  assert(st.current.id < 0 && st.current.mystery, 'masked id for ' + who);
  assert(!s.includes(real.name), `name ${real.name} not in state`);
  assert(!s.includes(`"id":${real.id}`) && !st.remainingIds.includes(real.id), 'real id not in state');
  assert(st.mysteryCards[st.current.id]?.desc === real.desc, 'current card has the description');
}
// starring the mask does nothing
let threw = false;
try { room.toggleWish('g', st.current.id); } catch { threw = true; }
assert(threw, 'mask id cannot be starred');

// hammer: revealed
room.bid('g', room.current.bid ? room.current.bid.amount + 5 : real.basePrice);
clearTimeout(room._timer);
room.resolve('timer');
clearTimeout(room._gapTimer);
st = room.stateFor('g');
assert(st.current.id === real.id && st.current.mystery, 'revealed at the hammer');
assert(st.teams.find((t) => t.code === 'MI').players.some((p) => p.id === real.id), 'sold to MI');

// the judge prompt carries the description line
const prompt = buildPrompt(room.buildJudgeEntries({ lock: false }));
assert(prompt.includes(real.desc.charAt(0).toLowerCase() + real.desc.slice(1)), 'description in judge prompt');
console.log('mystery lot:', real.name, '|', real.desc);
console.log('MYSTERY OK');
process.exit(0);
