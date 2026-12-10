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
function botMaxPrice({ personality, player, squadPlayers, stats, settings, wantSize, rnd = Math.random }) {
  if (stats.count >= Math.min(wantSize, settings.maxSquad)) return 0;
  if (player.overseas && stats.overseas >= settings.maxOverseas) return 0;
  let v = fairPrice(player.rating);
  const r = player.rating;

  // personality
  if (personality === 'star') v *= r >= 86 ? between(rnd, 1.35, 1.7) : r >= 78 ? 1.05 : 0.55;
  else if (personality === 'moneyball') v *= r >= 88 ? 0.7 : r >= 72 ? 0.95 : 0.8;
  else if (personality === 'wildcard') v *= rnd() < 0.08 ? between(rnd, 1.8, 2.6) : between(rnd, 0.45, 1.25);

  // nobody can read it: +/- 25%
  v *= between(rnd, 0.75, 1.25);

  // squad needs
  const key = roleKey(player);
  const have = squadPlayers.filter((p) => roleKey(p) === key).length;
  const target = TARGETS[key];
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
  v = Math.floor(v);
  return v >= (player.basePrice || 0) ? v : 0;
}

// How many players this bot wants before it says it's done
function botWantSize(personality, settings, rnd = Math.random) {
  const lo = settings.minSquad;
  const extra = personality === 'star' ? 0 : personality === 'moneyball' ? 4 : Math.round(between(rnd, 1, 3));
  return Math.min(settings.maxSquad, lo + extra);
}

// Trade offers to a bot: accept only if it clearly comes out ahead on paper
function botAcceptsTrade({ givePlayers, getPlayers, cashToBot }) {
  const val = (ps) => ps.reduce((a, p) => a + fairPrice(p.rating), 0);
  const gain = val(getPlayers) + Math.max(0, cashToBot);
  const loss = val(givePlayers) + Math.max(0, -cashToBot);
  return gain > loss * 1.15 + 25;
}

module.exports = { MAX_BOTS, BOT_NAMES, PERSONALITIES, PERSONALITY_KEYS, botMaxPrice, botWantSize, botAcceptsTrade, roleKey };
