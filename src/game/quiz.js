// Guessing game played while the host fetches the AI verdict. Every answer is a team, and every
// question is checked straight against the verdict, so the app scores it with no extra input.
// Ties count: if the judge gives two teams the same top (or bottom) mark, either pick is right.

const best = (field) => (teams) => extreme(teams, field, Math.max);
const worst = (field) => (teams) => extreme(teams, field, Math.min);

function extreme(teams, field, pick) {
  const vals = teams.map((t) => t[field]).filter((v) => typeof v === 'number');
  if (!vals.length) return [];
  const target = pick(...vals);
  return teams.filter((t) => t[field] === target).map((t) => t.team);
}

const QUESTIONS = [
  { id: 'winner', text: 'Who wins?', answer: best('score') },
  { id: 'last', text: 'Who finishes last?', answer: worst('score') },
  {
    id: 'second', text: 'Who finishes second?', minTeams: 3,
    answer: (teams) => {
      const sorted = [...teams].sort((a, b) => b.score - a.score);
      const top = sorted[0].score;
      const rest = sorted.filter((t) => t.score < top);
      if (!rest.length) return sorted.map((t) => t.team); // everyone tied
      return rest.filter((t) => t.score === rest[0].score).map((t) => t.team);
    },
  },
  { id: 'bestBat', text: 'Best batting lineup?', answer: best('batting') },
  { id: 'worstBat', text: 'Weakest batting lineup?', answer: worst('batting') },
  { id: 'bestBowl', text: 'Best bowling attack?', answer: best('bowling') },
  { id: 'worstBowl', text: 'Weakest bowling attack?', answer: worst('bowling') },
  { id: 'balance', text: 'Best balanced XI?', answer: best('balance') },
  { id: 'venues', text: 'Which XI travels best across venues?', answer: best('conditions') },
  { id: 'captain', text: 'Best captain pick?', answer: best('captaincy') },
];
const BY_ID = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]));

// Three random questions that make sense for this many teams
function drawQuestions(teamCount, rnd = Math.random, n = 3) {
  const pool = QUESTIONS.filter((q) => teamCount >= (q.minTeams || 2));
  const out = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0].id);
  return out;
}

// picks: { userId: { questionId: teamCode } }, names: userId -> display name
function scoreQuiz({ qids, picks }, result, names) {
  const teams = result.teams || [];
  const questions = qids.map((id) => {
    const q = BY_ID[id];
    const correct = q ? q.answer(teams) : [];
    const votes = {};
    for (const [uid, p] of Object.entries(picks)) {
      const t = p?.[id];
      if (!t) continue;
      (votes[t] = votes[t] || []).push(names[uid] || 'Someone');
    }
    return { id, text: q?.text || id, correct, votes };
  });
  const players = Object.entries(picks)
    .filter(([, p]) => p && Object.keys(p).length)
    .map(([uid, p]) => ({
      userId: uid,
      name: names[uid] || 'Someone',
      right: questions.filter((q) => p[q.id] && q.correct.includes(p[q.id])).length,
    }))
    .sort((a, b) => b.right - a.right);
  const top = players[0]?.right || 0;
  const oracles = top > 0 ? players.filter((x) => x.right === top).map((x) => x.userId) : [];
  return { questions, players, oracles, outOf: questions.length };
}

module.exports = { QUESTIONS, drawQuestions, scoreQuiz };
