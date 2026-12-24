// Computer owners ("bots"). Each has a hidden personality and decides, per player, a private
// maximum price: a rough value from the ratings, a random swing so nobody can read it, how much
// the squad needs that role, and how much purse is left. It bids up to that number and drops out
// the moment a human goes past it, so it never drags out a pointless war.
const { fairPrice } = require('./awards');

const MAX_BOTS = 4;
const BOT_NAMES = ['Byte Bumrah', 'Algo Ashwin', 'Robo Rohit', 'Chip Chahal', 'Data Dravid', 'Silicon Sehwag'];

const PERSONALITIES = {
  star: { label: 'Star chaser', blurb: 'overpays for big names, thin bench' },
  moneyball: { label: 'Moneyball', blurb: 'hunts value, walks away from bidding wars' },
  balanced: { label: 'Balanced', blurb: 'fills every role at fair prices' },
  wildcard: { label: 'Wildcard', blurb: 'unpredictable, now and then goes all in on one player' },
};
const PERSONALITY_KEYS = Object.keys(PERSONALITIES);

// roughly what an 18-22 player IPL squad looks like
const TARGETS = { BAT: 5, WK: 2, AR: 4, PACE: 5, SPIN: 3 };
const roleKey = (p) => (p.role === 'BOWL' ? (p.bowlType === 'P' ? 'PACE' : 'SPIN') : p.role);

const between = (rnd, a, b) => a + rnd() * (b - a);

// Private maximum (lakhs) this bot would pay for `player` right now. 0 = not interested.
// progress: share of this auction's players already seen (0 at the start, 1 = no pacing, e.g. the
// accelerated round or mini auction). lotsLeft: players still to come. isMarquee/marqueeBuys: the
// opening set of big names and how many of those this bot already owns.
function botMaxPrice({ personality, player, squadPlayers, stats, settings, wantSize, rnd = Math.random, progress = 1, lotsLeft = Infinity, isMarquee = false, marqueeBuys = 0, marqueeCap = null, endgame = false }) {
  if (stats.count >= Math.min(wantSize, settings.maxSquad)) return 0;
  if (player.overseas && stats.overseas >= settings.maxOverseas) return 0;
  const r = player.rating;
  const key = roleKey(player);
  const have = squadPlayers.filter((p) => roleKey(p) === key).length;
  const target = TARGETS[key];
  const short = Math.max(0, settings.minSquad - stats.count);
  const urgent = short > 0 && lotsLeft <= short * 3; // running out of players: take what comes

  // 1. Interested at all? Bots skip plenty of players, so they don't chase everyone in the first set.
  if (!urgent) {
    if (isMarquee && marqueeBuys >= (marqueeCap ?? (personality === 'star' ? 2 : 1))) return 0;
    // squad slots are paced too, so there's room left for good players in later sets
    if (progress < 1 && stats.count >= Math.ceil(wantSize * Math.min(1, 0.3 + progress))) return 0;
    let chance = personality === 'star' ? (r >= 86 ? 0.85 : r >= 78 ? 0.55 : 0.35)
      : personality === 'moneyball' ? (r >= 88 ? 0.3 : 0.5)
        : personality === 'wildcard' ? 0.5 : 0.6;
    if (r < 74 && progress < 0.6) chance *= 0.45; // early on, save squad slots for better players
    if (progress < 1 && progress > 0.3 && stats.purseLeft > settings.purse * (1 - progress) * 1.2) chance += 0.2; // money to spend
    if (have === 0) chance += 0.25;
    if (endgame && stats.purseLeft > 1500) chance += 0.25;
    else if (have >= target) chance *= 0.5;
    if (rnd() > Math.min(0.95, chance)) return 0;
  }
  let v = fairPrice(r);
  // mini auction is the last chance to use the purse: the more is left per open slot, the more it pays
  if (endgame) {
    const open = Math.max(1, Math.min(wantSize, settings.maxSquad) - stats.count);
    const perSlot = stats.purseLeft / open;
    if (perSlot > 300) v *= Math.min(2.5, 1 + (perSlot - 300) / 900);
  }
  // sitting on more purse than the auction's pace needs (later sets): spend up
  if (progress < 1) {
    const rich = stats.purseLeft / Math.max(1, settings.purse * (1 - progress));
    if (rich > 1) v *= Math.min(2.2, rich ** 2);
  }

  // personality
  if (personality === 'star') v *= r >= 86 ? between(rnd, 1.35, 1.7) : r >= 78 ? 1.05 : 0.55;
  else if (personality === 'moneyball') v *= r >= 88 ? 0.7 : r >= 72 ? 0.95 : 0.8;
  else if (personality === 'wildcard') v *= rnd() < 0.08 ? between(rnd, 1.8, 2.6) : between(rnd, 0.45, 1.25);

  // nobody can read where it stops
  v *= between(rnd, 0.6, 1.25);

  // squad needs
  if (have >= target + 1) v *= 0.2;
  else if (have >= target) v *= 0.45;
  else if (have === 0 && (key === 'WK' || key === 'SPIN')) v *= 1.25;
  if (player.overseas && stats.overseas >= settings.maxOverseas - 2) v *= 0.6;

  // budget: keep enough to finish the squad, and never blow too much of what's left on one player
  const slotsLeft = Math.max(1, Math.min(wantSize, settings.minSquad) - stats.count);
  const perSlot = stats.purseLeft / slotsLeft;
  const capShare = personality === 'star' ? 0.55 : personality === 'moneyball' ? 0.3 : 0.4;
  const hardCap = Math.max(perSlot * (personality === 'star' ? 4 : 2.6), 0);
  v = Math.min(v, stats.purseLeft * capShare, hardCap || v);
  // 2. Pace: can't have spent much more of the purse than the share of the auction that's gone by
  if (progress < 1 && !urgent) {
    const envelope = settings.purse * Math.min(1, (personality === 'star' ? 0.3 : 0.2) + progress);
    v = Math.min(v, envelope - (settings.purse - stats.purseLeft));
  }
  v = Math.floor(v);
  return v >= (player.basePrice || 0) ? v : 0;
}

// How many marquee names this bot will buy: its own secret 1-3 (stars lean high, Moneyball low)
function botMarqueeCap(personality, rnd = Math.random) {
  const x = rnd();
  if (personality === 'star') return x < 0.4 ? 2 : 3;
  if (personality === 'moneyball') return x < 0.6 ? 1 : 2;
  return x < 0.4 ? 1 : x < 0.8 ? 2 : 3;
}

// How many players this bot wants before it says it's done
function botWantSize(personality, settings, rnd = Math.random) {
  const lo = settings.minSquad;
  const extra = personality === 'star' ? 0 : personality === 'moneyball' ? 4 : Math.round(between(rnd, 1, 3));
  return Math.min(settings.maxSquad, lo + extra);
}

// Trade offers to a bot. It looks at what the deal does to its best XI, not just ratings on paper:
// - never weakens its XI for value alone, and needs a clearly better deal for its best two players
//   or its only keeper
// - says yes when the XI clearly improves at a fair price, or the XI holds up and it gets real value
function botAcceptsTrade({ givePlayers, getPlayers, cashToBot, squad = null, settings = null }) {
  const val = (ps) => ps.reduce((a, p) => a + fairPrice(p.rating), 0);
  const gain = val(getPlayers) + Math.max(0, cashToBot);
  const loss = val(givePlayers) + Math.max(0, -cashToBot);
  if (!squad || !settings) return gain > loss * 1.15 + 25;
  const { xiStrength } = require('./lineup');
  const giveIds = new Set(givePlayers.map((p) => p.id));
  const after = [...squad.filter((p) => !giveIds.has(p.id)), ...getPlayers];
  if (after.length < Math.min(settings.minSquad, squad.length)) return false; // would leave it short
  const before = xiStrength(squad, settings);
  const nowXi = xiStrength(after, settings);
  const top2 = [...squad].sort((a, b) => b.rating - a.rating).slice(0, 2).map((p) => p.id);
  const keepers = squad.filter((p) => p.role === 'WK');
  const losesStar = givePlayers.some((p) => top2.includes(p.id));
  const losesOnlyKeeper = keepers.length === 1 && giveIds.has(keepers[0].id) && !getPlayers.some((p) => p.role === 'WK');
  if (losesOnlyKeeper) return false;
  if (losesStar) return nowXi >= before + 2 && gain >= loss * 1.4 + 50;
  if (nowXi >= before + 3) return gain >= loss * 0.85;
  if (gain >= loss * 2.5 + 300 && nowXi >= before - 8) return true; // a huge overpay is worth a small dip
  return nowXi >= before - 1 && gain >= loss * 1.15 + 25;
}

// What a bot does when the trade window opens.
// - Bottom half of the table (or a weak XI): release up to two players it overpaid for who don't make
//   its XI, to free purse for the mini auction.
// - Sometimes (when its XI has a hole: no keeper, too few batters or bowlers, no spinner) it offers
//   cash for a bench player of a human team who fills the hole.
// squad: [{...player, price}]; humans: [{ team, bench: [{...player, price}] }]
function botTradePlan({ squad, settings, rank, teams, purseLeft, humans, rnd = Math.random }) {
  const { autoLineup } = require('./lineup');
  const lu = autoLineup(squad, settings);
  const inXi = new Set([...lu.xi, ...lu.impact.slice(0, 1)]);
  const xi = squad.filter((p) => lu.xi.includes(p.id));
  const bottomHalf = rank > Math.ceil(teams / 2);
  const holes = {
    keeper: !xi.some((p) => p.role === 'WK'),
    batting: xi.filter((p) => p.bat >= 60).length < 6,
    bowling: xi.filter((p) => p.bowl >= 60).length < 5,
    spin: !xi.some((p) => p.bowl >= 60 && p.bowlType === 'S'),
  };
  const weak = Object.values(holes).filter(Boolean).length >= 1;
  const release = [];
  if (bottomHalf || weak) {
    const spare = squad.filter((p) => !inXi.has(p.id) && p.price >= 100 && p.price > fairPrice(p.rating) * 1.3)
      .sort((a, b) => (b.price - fairPrice(b.rating)) - (a.price - fairPrice(a.rating)));
    const room = Math.max(0, squad.length - (settings.minSquad - 3));
    release.push(...spare.slice(0, Math.min(2, room)).map((p) => p.id));
  }
  let offer = null;
  const need = holes.keeper ? (p) => p.role === 'WK' : holes.spin ? (p) => p.bowl >= 65 && p.bowlType === 'S'
    : holes.bowling ? (p) => p.bowl >= 68 : holes.batting ? (p) => p.bat >= 68 && p.role !== 'BOWL' : null;
  if (need && rnd() < 0.7) {
    const freed = release.reduce((a, id) => a + (squad.find((p) => p.id === id)?.price || 0), 0);
    const budget = purseLeft + freed;
    const cands = humans.flatMap((h) => h.bench.filter(need).map((p) => ({ p, team: h.team })))
      .filter(({ p }) => !p.overseas || squad.filter((x) => x.overseas).length < settings.maxOverseas)
      .sort((a, b) => b.p.rating - a.p.rating);
    const pick = cands[0];
    if (pick) {
      // their salary comes with them; on top the bot pays a sweetener of about a third of his value
      const sweetener = Math.max(25, Math.round((fairPrice(pick.p.rating) * 0.35) / 25) * 25);
      if (budget >= pick.p.price + sweetener) offer = { to: pick.team, get: [pick.p.id], give: [], cash: sweetener };
    }
  }
  return { release, offer, holes };
}

module.exports = {
  botTradePlan, MAX_BOTS, BOT_NAMES, PERSONALITIES, PERSONALITY_KEYS, botMaxPrice, botMarqueeCap, botWantSize, botAcceptsTrade, roleKey };
