// Group crests: each member of a group picks one of 10 crests. A pick is locked until the group's
// season it was made in ends. Crests are unique within a group while any are free; once all 10 are
// taken, later members can share one.

const CRESTS = ['yorker', 'stumps', 'seam', 'googly', 'helmet', 'gloves', 'willow', 'sixer', 'century', 'duck'];
const CREST_NAMES = {
  yorker: 'Yorker', stumps: 'Stumps', seam: 'Seam', googly: 'Googly', helmet: 'Helmet',
  gloves: 'Gloves', willow: 'Willow', sixer: 'Sixer', century: 'Century', duck: 'Duck',
};

// picks: [{ uid, crest, season }] for the group's current members; liveSeason: the season being played now
function checkPick({ picks, uid, crest, liveSeason }) {
  if (!CRESTS.includes(crest)) return { error: 'Pick one of the 10 crests.' };
  const mine = picks.find((p) => p.uid === uid);
  if (mine && Number(mine.season) >= liveSeason) return { error: `Your crest is locked until season ${mine.season} ends.` };
  if (mine && mine.crest === crest) return { error: 'That is already your crest.' };
  const others = picks.filter((p) => p.uid !== uid);
  const taken = new Set(others.map((p) => p.crest));
  const allTaken = CRESTS.every((c) => taken.has(c));
  if (taken.has(crest) && !allTaken) return { error: `${CREST_NAMES[crest]} is taken in this group. Pick another.` };
  return { ok: true };
}

// What a member sees about their own crest
function crestState(pick, liveSeason) {
  if (!pick) return { crest: null, locked: false, until: null };
  const locked = Number(pick.season) >= liveSeason;
  return { crest: pick.crest, locked, until: locked ? Number(pick.season) : null };
}

module.exports = { CRESTS, CREST_NAMES, checkPick, crestState };
