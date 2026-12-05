const { POOL_SIZES } = require('./constants');

// Same order the real IPL auction uses: batters, all-rounders, keepers, fast bowlers, spinners
const CATS = [
  { key: 'BAT', label: 'batters', test: (p) => p.role === 'BAT' },
  { key: 'AR', label: 'all-rounders', test: (p) => p.role === 'AR' },
  { key: 'WK', label: 'wicketkeepers', test: (p) => p.role === 'WK' },
  { key: 'PACE', label: 'fast bowlers', test: (p) => p.role === 'BOWL' && p.bowlType === 'P' },
  { key: 'SPIN', label: 'spinners', test: (p) => p.role === 'BOWL' && p.bowlType !== 'P' },
];
const CAPPED_SET = 8;
const UNCAPPED_SET = 10;

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const byRating = (a, b) => b.rating - a.rating || a.name.localeCompare(b.name);

// Picks the pool for the chosen size, keeping a share of uncapped players in every size.
function choosePool(players, poolSize) {
  const size = poolSize in POOL_SIZES ? POOL_SIZES[poolSize] : POOL_SIZES.standard;
  const capped = players.filter((p) => p.capped).sort(byRating);
  const uncapped = players.filter((p) => !p.capped).sort(byRating);
  if (!size) return [...capped, ...uncapped];
  return [...capped.slice(0, size.capped), ...uncapped.slice(0, size.uncapped)];
}

// Fixed, predictable order so everyone knows what's coming: marquee sets, then every capped set
// (rounds of batters -> all-rounders -> keepers -> fast bowlers -> spinners, best first), and the
// uncapped sets last, where the host can skip them. Only the order inside a set is shuffled.
function buildQueue(players, settings) {
  let pool = choosePool(players, settings.poolSize);
  if (settings.uncappedSets === false) pool = pool.filter((p) => p.capped);
  const capped = pool.filter((p) => p.capped).sort(byRating);
  const uncapped = pool.filter((p) => !p.capped).sort(byRating);
  const sets = [];

  const marqueeCount = Math.min(16, Math.floor(capped.length / 6));
  const marquee = capped.splice(0, marqueeCount);
  for (let i = 0; i < marquee.length; i += 8) sets.push({ name: `Marquee ${i / 8 + 1}`, players: marquee.slice(i, i + 8) });

  const bucket = (list) => CATS.map((c) => ({ ...c, list: list.filter(c.test) }));
  const cb = bucket(capped);
  const ub = bucket(uncapped);
  for (const [buckets, label, size] of [[cb, 'Capped', CAPPED_SET], [ub, 'Uncapped', UNCAPPED_SET]]) {
    for (let round = 1; buckets.some((b) => b.list.length); round++) {
      for (const b of buckets) if (b.list.length) sets.push({ name: `${label} ${b.label} ${round}`, players: b.list.splice(0, size) });
    }
  }
  const queue = [];
  for (const s of sets) {
    const ps = settings.shuffleSets ? shuffle(s.players) : s.players;
    for (const p of ps) queue.push({ id: p.id, set: s.name });
  }
  return queue;
}

module.exports = { buildQueue };
