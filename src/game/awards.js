const { fmtLakhs } = require('./constants');

// Rough "what a player of this class usually goes for", in lakhs. Only used to compare
// against what was paid, never shown as a number on its own.
const fairPrice = (rating) => Math.max(30, Math.round(2000 * Math.max(0, (rating - 55) / 40) ** 2));
const roleWord = (p) => ({ BAT: 'batter', WK: 'keeper-batter', AR: 'all-rounder', BOWL: p.bowlType === 'S' ? 'spinner' : 'quick' })[p.role];

// Five awards from the auction and the verdict. Each: { key, icon, title, team, owner, player, reason }.
// Built from the data, so every judge (AI, copy/paste or built-in) gets the same awards.
function computeAwards({ catalog, sold, log, lineups, result, ownerOf }) {
  const awards = [];
  const teamsInResult = new Set((result.teams || []).map((t) => t.team));
  const owned = Object.entries(sold)
    .map(([id, s]) => ({ p: catalog.get(Number(id)), team: s.team, price: s.price, retained: !!s.retained }))
    .filter((x) => x.p && teamsInResult.has(x.team) && !x.retained);
  const inXi = (x) => {
    const l = lineups[x.team];
    return !!l && (l.xi.includes(x.p.id) || l.impact.includes(x.p.id));
  };
  const make = (key, icon, title, team, player, reason) => ({ key, icon, title, team, owner: ownerOf(team) || team, player, reason });

  // 1. Best pick: most value for money among players who made an XI or the Impact subs
  const steal = owned.filter(inXi).map((x) => ({ ...x, gain: fairPrice(x.p.rating) - x.price })).sort((a, b) => b.gain - a.gain)[0];
  if (steal && steal.gain > 0) {
    awards.push(make('steal', '💎', 'Best pick of the auction', steal.team, steal.p.name,
      `A ${roleWord(steal.p)} who usually goes for ${fmtLakhs(Math.round(fairPrice(steal.p.rating) / 25) * 25)}, picked up for ${fmtLakhs(steal.price)}.`));
  }

  // 2. Most overpaid
  const over = owned.filter((x) => x.price >= 300 && x.p.id !== steal?.p.id)
    .map((x) => ({ ...x, loss: x.price - fairPrice(x.p.rating) })).sort((a, b) => b.loss - a.loss)[0];
  if (over && over.loss > 100) {
    awards.push(make('overpaid', '💸', 'Most overpaid', over.team, over.p.name,
      `Went for ${fmtLakhs(over.price)}, about ${fmtLakhs(Math.round(over.loss / 25) * 25)} more than his going rate.`));
  }

  // 3. Biggest bidding war (from the sold log)
  const war = log.filter((e) => e.type === 'sold' && e.bids > 1 && sold[e.id]?.team === e.team && teamsInResult.has(e.team))
    .sort((a, b) => b.bids - a.bids || b.price - a.price)[0];
  if (war) {
    const p = catalog.get(war.id);
    awards.push(make('war', '⚔️', 'Biggest bidding war', war.team, p.name,
      `${war.bids} bids between ${war.rivals} teams, from ${fmtLakhs(p.basePrice)} up to ${fmtLakhs(war.price)}${war.rtm ? ', then taken back with an RTM card' : ''}.`));
  }

  // 4. Moneyball: best verdict score per crore spent
  const spentBy = {};
  for (const [, s] of Object.entries(sold)) spentBy[s.team] = (spentBy[s.team] || 0) + s.price;
  const money = (result.teams || []).filter((t) => spentBy[t.team] > 0)
    .map((t) => ({ t, per: t.score / (spentBy[t.team] / 100) })).sort((a, b) => b.per - a.per)[0];
  if (money) {
    const cap = catalog.get(lineups[money.t.team]?.captain);
    const key = money.t.keyPlayer || cap?.name || '';
    awards.push(make('moneyball', '🧮', 'Moneyball award', money.t.team, key,
      `${money.t.score}/100 from just ${fmtLakhs(spentBy[money.t.team])} spent, the best return on purse in the room.`));
  }

  // 5. Best Impact Player call: highest impact score, with the preferred sub named
  const imp = (result.teams || []).filter((t) => lineups[t.team]?.impact?.length)
    .sort((a, b) => (b.impact || 0) - (a.impact || 0) || b.score - a.score)[0];
  if (imp) {
    const sub = catalog.get(lineups[imp.team].impact[0]);
    awards.push(make('impact', '🔄', 'Best Impact Player call', imp.team, sub?.name || '',
      `${sub ? `${sub.name} first off the bench gives them a spare ${roleWord(sub)}` : 'Smart subs'}; impact rated ${imp.impact}/10.`));
  }
  return awards;
}

module.exports = { computeAwards, fairPrice };
