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

// Sensible default XI: a keeper, five bowling options, then best available, within overseas cap.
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
  const byRating = [...squad].sort((a, b) => b.rating - a.rating);
  const keepers = byRating.filter((p) => p.role === 'WK');
  for (const k of keepers) if (add(k)) break;
  const bowlers = [...squad].filter((p) => p.bowl >= 60).sort((a, b) => b.bowl - a.bowl);
  let nb = picked.filter((p) => p.bowl >= 60).length;
  for (const b of bowlers) {
    if (nb >= 5) break;
    if (add(b)) nb++;
  }
  for (const p of byRating) add(p);

  const xiPlayers = battingOrder(picked);
  const xi = xiPlayers.map((p) => p.id);
  const lead = [...picked].sort((a, b) => b.rating - a.rating);
  const fullOs = os >= max;
  const impact = byRating.filter((p) => !xi.includes(p.id) && (!fullOs || !p.overseas)).slice(0, 5).map((p) => p.id);
  const keeper = picked.find((p) => p.role === 'WK') || [...picked].sort((a, b) => b.bat - a.bat)[0];
  return { xi, impact, captain: lead[0]?.id ?? null, vc: lead[1]?.id ?? null, wk: keeper?.id ?? null };
}

module.exports = { xiSize, validateLineup, autoLineup, LineupError, battingOrder };
