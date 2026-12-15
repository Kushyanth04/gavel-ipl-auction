const POS_ORDER = { top: 0, mid: 1, fin: 2, tail: 3 };

class LineupError extends Error {}

function uniqInts(arr, allowed, max) {
  const out = [];
  for (const v of Array.isArray(arr) ? arr : []) {
    const n = Number(v);
    if (allowed.has(n) && !out.includes(n)) out.push(n);
    if (out.length >= max) break;
  }
  return out;
}

// How many players a squad can legally field (overseas cap can make it fewer than 11).
function xiSize(squad, settings) {
  const os = squad.filter((p) => p.overseas).length;
  return Math.min(11, squad.length - os + Math.min(os, settings.maxOverseasXI ?? 4));
}

function validateLineup(input, squad, settings, strict) {
  const byId = new Map(squad.map((p) => [p.id, p]));
  const ids = new Set(byId.keys());
  const xi = uniqInts(input?.xi, ids, 11);
  const impact = uniqInts(input?.impact, new Set([...ids].filter((id) => !xi.includes(id))), 5);
  let captain = xi.includes(Number(input?.captain)) ? Number(input.captain) : null;
  let vc = xi.includes(Number(input?.vc)) ? Number(input.vc) : null;
  if (vc === captain) vc = null;
  const wk = xi.includes(Number(input?.wk)) ? Number(input.wk) : null;

  if (strict) {
    const need = xiSize(squad, settings);
    if (xi.length !== need) throw new LineupError(`Pick ${need} players for your XI (you have ${xi.length}).`);
    const os = xi.filter((id) => byId.get(id).overseas).length;
    if (os > settings.maxOverseasXI) throw new LineupError(`Max ${settings.maxOverseasXI} overseas players in the XI.`);
    if (os >= settings.maxOverseasXI && impact.some((id) => byId.get(id).overseas)) {
      const names = xi.filter((id) => byId.get(id).overseas).map((id) => byId.get(id).name.split(' ').slice(-1)[0]).join(', ');
      const subs = impact.filter((id) => byId.get(id).overseas).map((id) => byId.get(id).name).join(', ');
      throw new LineupError(`Your XI already has ${settings.maxOverseasXI} overseas players (${names}), so impact subs must be Indian. Drop ${subs} from the subs or bench one overseas player in the XI.`);
    }
    if (!captain) throw new LineupError('Choose a captain.');
    if (xi.length > 1 && !vc) throw new LineupError('Choose a vice-captain.');
    if (xi.length && !wk) throw new LineupError('Choose a wicketkeeper (tap WK).');
  }
  return { xi, impact, captain, vc, wk };
}

function battingOrder(players) {
  return [...players].sort((a, b) => POS_ORDER[a.batPos] - POS_ORDER[b.batPos] || b.bat - a.bat);
}

// A balanced XI, the way a captain would pick it: one keeper, at least six genuine batting
// options, five or six bowling options (all-rounders first), within the overseas cap, batting in
// a sensible order. The Impact Player covers whatever the XI is shortest of.
// Used for bots and for anyone whose XI timer runs out.
const BAT_OK = 60;  // counts as a batting option
const BOWL_OK = 60; // counts as a bowling option
function autoLineup(squad, settings) {
  const max = settings.maxOverseasXI ?? 4;
  const picked = [];
  let os = 0;
  const add = (p) => {
    if (!p || picked.includes(p) || picked.length >= 11) return false;
    if (p.overseas && os >= max) return false;
    picked.push(p);
    if (p.overseas) os++;
    return true;
  };
  const batOpts = () => picked.filter((p) => p.bat >= BAT_OK).length;
  const bowlOpts = () => picked.filter((p) => p.bowl >= BOWL_OK).length;
  const byBat = [...squad].filter((p) => p.role !== 'BOWL').sort((a, b) => b.bat - a.bat || b.rating - a.rating);
  const allRounders = [...squad].filter((p) => p.role === 'AR' && p.bowl >= BOWL_OK).sort((a, b) => b.rating - a.rating);
  const bowlers = [...squad].filter((p) => p.bowl >= BOWL_OK).sort((a, b) => b.bowl - a.bowl || b.rating - a.rating);
  // 1. keeper: the best-batting wicketkeeper
  add(byBat.find((p) => p.role === 'WK'));
  // 2. the best all-rounders (they count both ways), up to two
  for (const p of allRounders.slice(0, 2)) add(p);
  // 3. specialist batting until there are six batting options
  for (const p of byBat) { if (batOpts() >= 6) break; if (p.role !== 'AR') add(p); }
  for (const p of byBat) { if (batOpts() >= 6) break; add(p); }
  // 4. bowling until there are five options, leaving room for the rest
  for (const p of bowlers) { if (bowlOpts() >= 5) break; add(p); }
  // 5. fill: a sixth bowler if there's room and one is good, otherwise the best player left
  const rest = [...squad].sort((a, b) => b.rating - a.rating);
  if (bowlOpts() < 6) { const sixth = bowlers.find((p) => !picked.includes(p) && p.rating >= 70); if (picked.length < 11 && sixth) add(sixth); }
  for (const p of rest) add(p);

  const xiPlayers = battingOrder(picked);
  const xi = xiPlayers.map((p) => p.id);
  const lead = [...picked].sort((a, b) => b.rating - a.rating);
  const fullOs = os >= max;
  const spare = [...squad].filter((p) => !xi.includes(p.id) && (!fullOs || !p.overseas));
  // Impact Player: whatever the XI is shortest of
  const needBowl = bowlOpts() < 6;
  spare.sort((a, b) => (needBowl ? b.bowl - a.bowl : b.bat - a.bat) || b.rating - a.rating);
  const first = spare[0];
  const others = spare.slice(1).sort((a, b) => b.rating - a.rating);
  const impact = [first, ...others].filter(Boolean).slice(0, 5).map((p) => p.id);
  const keeper = picked.find((p) => p.role === 'WK') || [...picked].sort((a, b) => b.bat - a.bat)[0];
  return { xi, impact, captain: lead[0]?.id ?? null, vc: lead[1]?.id ?? null, wk: keeper?.id ?? null };
}

// How strong a squad's best XI is (for bots weighing trades): ratings of the XI, minus penalties
// for a missing keeper, too few batting or bowling options, plus a little for the Impact Player
function xiStrength(squad, settings) {
  if (!squad.length) return 0;
  const lu = autoLineup(squad, settings);
  const byId = new Map(squad.map((p) => [p.id, p]));
  const xi = lu.xi.map((id) => byId.get(id));
  let score = xi.reduce((a, p) => a + p.rating, 0);
  score -= (11 - xi.length) * 60;
  if (!xi.some((p) => p.role === 'WK')) score -= 15;
  score -= Math.max(0, 6 - xi.filter((p) => p.bat >= BAT_OK).length) * 12;
  score -= Math.max(0, 5 - xi.filter((p) => p.bowl >= BOWL_OK).length) * 12;
  const imp = byId.get(lu.impact[0]);
  if (imp) score += imp.rating * 0.3;
  return score;
}

module.exports = { xiSize, validateLineup, autoLineup, xiStrength, LineupError, battingOrder };
