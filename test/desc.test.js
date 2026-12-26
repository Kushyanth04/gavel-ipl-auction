// Every player has a one-line description, and it reaches the judge prompt.
const path = require('node:path');
const os = require('node:os');
process.env.DB_PATH = path.join(os.tmpdir(), `ipl-desc-${Date.now()}.db`);
process.env.AUTO_BOT = '0';
process.env.MISSION_READ_MS = '0';
const { PLAYERS } = require('../src/data/players');
const { Room } = require('../src/game/room');
const { buildPrompt } = require('../src/game/judge');

const assert = (c, m) => { if (!c) { console.error('ASSERT FAILED:', m); process.exit(1); } };
const catalog = new Map(PLAYERS.map((p) => [p.id, p]));
for (const p of PLAYERS) assert(typeof p.desc === 'string' && p.desc.length > 5, 'desc for ' + p.name);
const hardik = PLAYERS.find((p) => p.name === 'Hardik Pandya');
assert(/finisher/.test(hardik.desc) && /fast-medium/.test(hardik.desc), 'all-rounder line has batting and bowling: ' + hardik.desc);

const room = new Room({ code: 'DESC01', hostId: 'h', catalog, emit: () => {} });
room.join('h', 'Kush', 's1', 'CSK');
room.join('g', 'Ravi', 's2', 'MI');
room.pickTeam('h', 'CSK');
room.pickTeam('g', 'MI');
const st = room.stateFor('g');
assert(!('mysteryCards' in st) && !JSON.stringify(st.sets).includes('-1'), 'no mystery players');
room.startAuction('h');
clearTimeout(room._timer); clearTimeout(room._gapTimer); room.clearBotTimers();
const real = catalog.get(room.current.id);
assert(room.stateFor('g').current.id === real.id, 'current lot is a real player');
room.bid('g', real.basePrice);
clearTimeout(room._timer);
room.resolve('timer');
clearTimeout(room._gapTimer);
const prompt = buildPrompt(room.buildJudgeEntries({ lock: false }));
assert(prompt.includes(real.desc.charAt(0).toLowerCase() + real.desc.slice(1)), 'description in judge prompt');
console.log('DESC OK');
process.exit(0);
