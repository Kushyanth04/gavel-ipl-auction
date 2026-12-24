const { POOL_SIZES } = require('./constants');

const CATS = [
  { key: 'BAT', label: 'Batters', test: (p) => p.role === 'BAT' },
  { key: 'AR', label: 'All-rounders', test: (p) => p.role === 'AR' },
  { key: 'WK', label: 'Wicketkeepers', test: (p) => p.role === 'WK' },
  { key: 'PACE', label: 'Fast bowlers', test: (p) => p.role === 'BOWL' && p.bowlType === 'P' },
  { key: 'SPIN', label: 'Spinners', test: (p) => p.role === 'BOWL' && p.bowlType !== 'P' },
];
const MARQUEE = 8;
const CAPPED_SET = 8;
const UNCAPPED_SET = 10;
const OPENING_CAPPED = 3; // capped sets that always come before any uncapped set

function shuffle(arr, rnd = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const byRating = (a, b) => b.rating - a.rating || a.name.localeCompare(b.name);

// Uncapped names people actually know: proven IPL performers (Sooryavanshi, Priyansh Arya, Prabhsimran...)
// and auction-list players with a raised base price (Nitish Rana, Ishant Sharma...)
const isKnownUncapped = (p) => !p.capped && (p.rating >= 70 || (!p.iplTeam && (p.basePrice || 0) >= 50 && p.rating >= 60));

// Picks the pool for the chosen size, keeping a share of uncapped players in every size.
function choosePool(players, poolSize) {
  const size = poolSize in POOL_SIZES ? POOL_SIZES[poolSize] : POOL_SIZES.standard;
  const capped = players.filter((p) => p.capped).sort(byRating);
  const uncapped = players.filter((p) => !p.capped).sort(byRating);
  if (!size) return [...capped, ...uncapped];
  return [...capped.slice(0, size.capped), ...uncapped.slice(0, size.uncapped)];
}

// Splits a role's players into sets of similar strength: snake-dealt by rating, so every set
// has a headliner or two instead of all the stars landing in set 1. When mixing, ratings get
// a little noise so the sets aren't identical every game.
function balancedSets(list, size, mix, rnd) {
  if (!list.length) return [];
  const ranked = list.map((p) => ({ p, k: p.rating + (mix ? rnd() * 8 - 4 : 0) })).sort((a, b) => b.k - a.k).map((x) => x.p);
  const n = Math.ceil(ranked.length / size);
  const groups = Array.from({ length: n }, () => []);
  ranked.forEach((p, i) => {
    const row = Math.floor(i / n);
    const col = i % n;
    groups[row % 2 ? n - 1 - col : col].push(p);
  });
  return groups;
}

// Random order that avoids two sets of the same role back to back where it can
function spreadOrder(sets, rnd) {
  const left = shuffle(sets, rnd);
  const out = [];
  while (left.length) {
    const prev = out[out.length - 1]?.cat;
    let i = left.findIndex((s) => s.cat !== prev);
    if (i < 0) i = 0;
    out.push(left.splice(i, 1)[0]);
  }
  return out;
}

// Classic order: round 1 of every role, then round 2, ... (batters, all-rounders, keepers, pace, spin)
function roundOrder(sets) {
  const out = [];
  for (let r = 0; sets.some((s) => s.round === r); r++) for (const c of CATS) out.push(...sets.filter((s) => s.cat === c.key && s.round === r));
  return out;
}

// Auction order:
//   1. One marquee set of the biggest names opens the auction.
//   2. The other capped players come in role sets of similar strength, so stars keep turning up
//      all the way through instead of all being gone in the first hour.
//   3. Sets of well-known uncapped players (already at a franchise, higher base price) are mixed in
//      among the capped sets, but never in the first few.
//   4. The remaining uncapped sets come last, where the host can skip them.
// With "mix" on (default) set order and the order inside each set are shuffled every game;
// with it off you get the classic fixed order with the best players first in each set.
function buildQueue(players, settings, rnd = Math.random) {
  const mix = settings.shuffleSets !== false;
  let pool = choosePool(players, settings.poolSize);
  if (settings.uncappedSets === false) pool = pool.filter((p) => p.capped);
  const capped = pool.filter((p) => p.capped).sort(byRating);
  const knownUncapped = pool.filter(isKnownUncapped).sort(byRating);
  const otherUncapped = pool.filter((p) => !p.capped && !isKnownUncapped(p)).sort(byRating);

  // Marquee: with "mix" on, a random 8 of the top 20 capped players, so the opener changes every game
  const nMarq = Math.min(MARQUEE, Math.floor(capped.length / 6));
  let marquee;
  if (mix && nMarq) {
    const top = capped.slice(0, Math.min(capped.length, Math.max(nMarq, 20)));
    for (let i = top.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [top[i], top[j]] = [top[j], top[i]]; }
    marquee = top.slice(0, nMarq);
    for (const p of marquee) capped.splice(capped.indexOf(p), 1);
  } else {
    marquee = capped.splice(0, nMarq);
  }
  const opening = marquee.length ? [{ base: 'Marquee', cat: 'M', players: marquee }] : [];

  const roleSets = (list, size, prefix) => CATS.flatMap((c) => balancedSets(list.filter(c.test), size, mix, rnd)
    .map((g, i) => ({ base: `${prefix}${prefix ? c.label.toLowerCase() : c.label}`, cat: c.key, round: i, players: g })));

  const cappedSets = roleSets(capped, CAPPED_SET, '');
  const ordered = mix ? spreadOrder(cappedSets, rnd) : roundOrder(cappedSets);

  // well-known uncapped: mixed-role sets, slotted in evenly after the opening capped sets
  const knownSets = shuffle(balancedSets(knownUncapped, CAPPED_SET, mix, rnd), mix ? rnd : () => 0.999)
    .map((g) => ({ base: 'Uncapped stars', cat: 'U', players: g }));
  if (knownSets.length) {
    const start = Math.min(OPENING_CAPPED, ordered.length);
    const span = ordered.length - start;
    const gap = span / knownSets.length;
    // insert from the back so earlier positions don't shift
    for (let k = knownSets.length - 1; k >= 0; k--) {
      const jitter = mix ? Math.floor(rnd() * Math.max(1, Math.floor(gap))) : 0;
      const at = start + Math.min(span, Math.floor(k * gap) + jitter);
      ordered.splice(at, 0, knownSets[k]);
    }
  }

  const restSets = roleSets(otherUncapped, UNCAPPED_SET, 'Uncapped ');
  const tail = mix ? spreadOrder(restSets, rnd) : roundOrder(restSets);

  // number sets in the order they come up: Batters 1, Batters 2, ...
  const all = [...opening, ...ordered, ...tail];
  const total = {};
  for (const s of all) total[s.base] = (total[s.base] || 0) + 1;
  const seen = {};
  for (const s of all) { seen[s.base] = (seen[s.base] || 0) + 1; s.name = total[s.base] > 1 ? `${s.base} ${seen[s.base]}` : s.base; }
  const queue = [];
  for (const s of all) {
    const ps = mix ? shuffle(s.players, rnd) : s.players;
    for (const p of ps) queue.push({ id: p.id, set: s.name });
  }
  return queue;
}

// One hidden "mystery player" per set (never the marquee). Each gets a negative mask id that
// stands in for the real one in everything the clients see until the hammer.
function markMystery(queue, rnd = Math.random) {
  const bySet = new Map();
  for (const q of queue) {
    if (q.set === 'Marquee') continue;
    if (!bySet.has(q.set)) bySet.set(q.set, []);
    bySet.get(q.set).push(q);
  }
  let k = 0;
  for (const list of bySet.values()) {
    if (list.length < 3) continue;
    const q = list[Math.floor(rnd() * list.length)];
    q.mystery = true;
    q.mask = -(++k);
  }
  return queue;
}

module.exports = { buildQueue, markMystery, isKnownUncapped };
