// Secret missions: one per human owner per game, all checked automatically from the auction log.
// They count what you BOUGHT (mega + mini auction), so trading a player away later doesn't undo
// a mission. None of them force a bad buy. A completed mission is worth CAMPAIGN.missionPoints.

const { fmtLakhs } = require('./constants');

// ctx: { team, buys: [{ p, price, set, bidders, clutch, basePrice }], megaPurseLeft, teamCount }
const MISSIONS = [
  {
    id: 'uncapped2', text: 'Buy 2 uncapped players for under ₹50 L each.',
    check: ({ buys }) => count(buys.filter((b) => !b.p.capped && b.price < 50).length, 2),
  },
  {
    id: 'war3', text: 'Win a player that 3 or more teams bid on.', minTeams: 3,
    check: ({ buys }) => count(buys.filter((b) => (b.bidders || []).length >= 3).length, 1),
  },
  {
    id: 'keeper10', text: 'Sign a wicketkeeper for ₹10 Cr or more.',
    check: ({ buys }) => count(buys.filter((b) => b.p.role === 'WK' && b.price >= 1000).length, 1),
  },
  {
    id: 'purse2', text: 'Finish the mega auction with under ₹2 Cr left in your purse.',
    check: ({ megaPurseLeft, purseLeft }) => {
      const left = megaPurseLeft ?? purseLeft;
      return { done: megaPurseLeft != null && left < 200, progress: `${fmtLakhs(left)} left${megaPurseLeft == null ? ' so far' : ''}` };
    },
  },
  {
    id: 'country3', text: 'Buy 3 overseas players from the same country.',
    check: ({ buys }) => {
      const by = {};
      for (const b of buys) if (b.p.overseas) by[b.p.country] = (by[b.p.country] || 0) + 1;
      return count(Math.max(0, ...Object.values(by)), 3);
    },
  },
  {
    id: 'clutch', text: 'Win a player with a bid in the last 2 seconds of the clock.',
    check: ({ buys }) => count(buys.filter((b) => b.clutch).length, 1),
  },
  {
    id: 'spin5x2', text: 'Buy 2 spinners for ₹5 Cr or more each.',
    check: ({ buys }) => count(buys.filter((b) => b.p.role === 'BOWL' && b.p.bowlType === 'S' && b.price >= 500).length, 2),
  },
  {
    id: 'base5', text: 'Buy 5 players at their base price.',
    check: ({ buys }) => count(buys.filter((b) => b.price === b.basePrice).length, 5),
  },
  {
    id: 'marquee2', text: 'Buy 2 players from a Marquee set.',
    check: ({ buys }) => count(buys.filter((b) => /marquee/i.test(b.set || '')).length, 2),
  },
  {
    id: 'ar4', text: 'Buy 4 all-rounders.',
    check: ({ buys }) => count(buys.filter((b) => b.p.role === 'AR').length, 4),
  },
  {
    id: 'big20', text: 'Spend ₹20 Cr or more on one player.',
    check: ({ buys }) => count(buys.filter((b) => b.price >= 2000).length, 1),
  },
  {
    id: 'ospace3', text: 'Buy 3 overseas fast bowlers.',
    check: ({ buys }) => count(buys.filter((b) => b.p.overseas && b.p.role === 'BOWL' && b.p.bowlType === 'P').length, 3),
  },
];
const BY_ID = Object.fromEntries(MISSIONS.map((m) => [m.id, m]));

function count(have, need) {
  return { done: have >= need, progress: `${Math.min(have, need)} of ${need} done` };
}

// A different mission for every team (as long as the bank lasts)
function assignMissions(teams, teamCount, rnd = Math.random) {
  const pool = MISSIONS.filter((m) => teamCount >= (m.minTeams || 1)).map((m) => m.id);
  const out = {};
  for (const t of teams) {
    if (!pool.length) pool.push(...MISSIONS.map((m) => m.id));
    out[t] = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
  }
  return out;
}

function checkMission(id, ctx) {
  const m = BY_ID[id];
  if (!m) return null;
  return { id, text: m.text, ...m.check(ctx) };
}

module.exports = { MISSIONS, assignMissions, checkMission };
