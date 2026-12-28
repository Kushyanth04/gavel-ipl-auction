// Team judge. The AI verdict comes from the host's own ChatGPT / Claude app (copy the prompt,
// paste the answer back), which can browse for current form. The built-in scorer is the instant
// backup that never fails.
const { fmtLakhs, FIXED_RULES } = require('./constants');
const { fairPrice } = require('./awards');

const ROLE_NAMES = { BAT: 'Batter', WK: 'Wicketkeeper-batter', AR: 'All-rounder', BOWL: 'Bowler' };
const BOWL_NAMES = { P: 'pace', S: 'spin' };

function describePlayer(p, lineup) {
  const tags = [];
  if (p.id === lineup.captain) tags.push('C');
  if (p.id === lineup.vc) tags.push('VC');
  if (p.id === lineup.wk) tags.push('WK');
  const bowl = p.bowlType && p.bowl >= 40 ? `, bowls ${BOWL_NAMES[p.bowlType]}` : '';
  const d = p.judgeDesc || p.desc;
  const what = d ? d.charAt(0).toLowerCase() + d.slice(1) : `${ROLE_NAMES[p.role]}${bowl}`;
  return `${p.name}${tags.length ? ` (${tags.join(', ')})` : ''} - ${what}, ${p.countryName}${p.overseas ? ' [OS]' : ''}${p.capped ? '' : ', uncapped'}, bought for ${fmtLakhs(p.price)}`;
}

function teamBlock(e) {
  const byId = new Map(e.squad.map((p) => [p.id, p]));
  const xi = e.lineup.xi.map((id) => byId.get(id));
  const impact = e.lineup.impact.map((id) => byId.get(id));
  const bench = e.squad.filter((p) => !e.lineup.xi.includes(p.id) && !e.lineup.impact.includes(p.id));
  const short = e.squad.length < FIXED_RULES.minSquad ? ` (below the ${FIXED_RULES.minSquad}-player target)` : '';
  return [
    `### ${e.team.code} (${e.team.name}) - owner: ${e.owner || 'unknown'}${e.autoPicked ? ' [XI auto-picked, owner did not submit]' : ''}`,
    `Spent ${fmtLakhs(e.stats.spent)}, purse left ${fmtLakhs(e.stats.purseLeft)}, squad of ${e.squad.length}${short} (${e.stats.overseas} overseas)`,
    'Playing XI in batting order:',
    ...xi.map((p, i) => `${i + 1}. ${describePlayer(p, e.lineup)}`),
    `Impact player substitutes (first = preferred): ${impact.length ? impact.map((p) => describePlayer(p, e.lineup)).join('; ') : 'none'}`,
    `Bench (injury cover, not playing): ${bench.length ? '' : 'none'}`,
    ...bench.map((p) => `- ${describePlayer(p, e.lineup)}`),
    ...(e.round1 ? round1Lines(e.round1) : []),
  ].join('\n');
}

// What a team looked like in the mega auction verdict, and what changed since
function round1Lines(r) {
  const list = (a) => (a.length ? a.join(', ') : 'none');
  return [
    `Round 1 (mega auction verdict): ${r.score}/100, ranked #${r.rank} of ${r.of}.${r.verdict ? ` Judge said: "${r.verdict}"` : ''}`,
    'Changes since round 1:',
    `- Released: ${list(r.released)}`,
    `- Bought in the mini auction: ${list(r.bought)}`,
    `- Traded in: ${list(r.tradedIn)}; traded out: ${list(r.tradedOut)}`,
    `- Playing XI changes: in ${list(r.xiIn)}; out ${list(r.xiOut)}`,
  ];
}

function buildPrompt(entries, code = 'GAV-0000') {
  const R = FIXED_RULES;
  const final = entries.some((e) => e.round1);
  const r1 = entries.find((e) => e.round1)?.round1;
  return `You are the head judge of a fantasy IPL auction played by a group of friends. Each friend bought a squad in a live auction and picked a Playing XI plus Impact Player substitutes.

Game rules: ${fmtLakhs(R.purse)} purse, squads of ${R.minSquad} to ${R.maxSquad} players, max ${R.maxOverseas} overseas in a squad and max ${R.maxOverseasXI} in a Playing XI (fewer is allowed). If the XI already has ${R.maxOverseasXI} overseas players, the Impact Player must be Indian.

Judge which team would most likely win an IPL season.
${final ? `
THIS IS THE FINAL VERDICT (round 2). After the mega auction (round 1, won by ${r1.winner}), owners released players, traded and bought in a mini auction. Each team below lists its round 1 score and what changed.
Score the new squads fresh on the same scale. Use round 1 only to explain what changed and whether it helped (say so in "change"). Don't copy the round 1 scores: a team that got better should score higher, one that got worse should drop.
` : ''}
FIRST, CHECK FORM (if you can browse):
- Look up each player's latest IPL and T20 form (last 1-2 seasons).
- Uncapped players often have no IPL or international record. For them, check the Syed Mushtaq Ali Trophy, Vijay Hazare Trophy, Ranji Trophy and state T20 leagues (TNPL, Maharaja Trophy, MPL, UP T20, DPL), plus SA20 or ILT20 if they played there.
- If you can't find anything on a player, don't punish or reward the team for him. Treat him as an average squad player and use his auction price as a hint of how highly he's rated.

WEIGH:
- Batting: powerplay intent, middle-overs control, finishing, depth, left/right mix.
- Bowling: powerplay, middle overs and death options, pace/spin balance, at least five or six genuine bowlers.
- Balance: is the WK a real keeper, sensible batting order, roles not duplicated, and are the overseas picks genuine match-winners?
- Overseas and experience: overseas stars often bring express pace, power hitting and big-game experience. If an XI has few or no overseas players, or little IPL and pressure-game experience, say whether that will cost it in tight games and knockouts, and score it in. If Indian players already cover those roles, fewer overseas is not a weakness: judge the XI on quality, not on the count.
- Conditions: flat decks with short boundaries (Chinnaswamy, Wankhede, Hyderabad), slow turners (Chepauk, Ekana), pace and bounce (Mullanpur, Dharamsala, Guwahati), big grounds (Eden at night, Ahmedabad, Jaipur), and heavy dew at night. A side that only works on one kind of pitch scores lower.
- Impact Player: does the first sub cover a real gap, and is it legal under the overseas rule?
- Captaincy choice.
- Bench: are the Impact subs and bench real cover (a backup keeper, backup pace and spin, an overseas swap)? Was money parked on players who won't play? Squads under ${R.minSquad} lose points here.
- Minor: value for money.
Penalise clear structural problems (no real keeper, fewer than five bowlers, too few players).

SCORING SCALE (stick to it):
- 85+ = title favourite
- 75-84 = strong playoff side
- 65-74 = average, mid-table
- 50-64 = weak, likely bottom half
- below 50 = broken XI
Don't bunch teams together. If one team is clearly better, its score should be clearly higher. Teams that are genuinely close can be within a point or two. Judge only what's written here, not who the owner is.

TEAMS:
Each team's players are listed under it. When you write about a team, only name players from that team's own list. Never give a team credit or blame for a player who is in another team's list. If you mention someone a team released or traded away, say so ("traded away X").

${entries.map(teamBlock).join('\n\n')}

REPLY FORMAT:
After any research, end your reply with ONE JSON object in exactly this shape. Put nothing after it. The game reads it automatically, so keep the "code" value exactly as written.
{
  "code": "${code}",
  "winner": "<team code>",
  "headline": "<one punchy sentence announcing the winner>",
  "summary": "<2-4 sentences on how the title race was decided>",
  "teams": [
    {
      "team": "<team code>",
      "score": <0-100 on the scale above>,
      "batting": <0-10>, "bowling": <0-10>, "balance": <0-10>,
      "conditions": <0-10>, "impact": <0-10>, "captaincy": <0-10>,
      "venueNote": "<where this XI thrives and where it struggles>",
      "strengths": ["<short>", "<short>"],
      "weaknesses": ["<short>", "<short>"],
      "keyPlayer": "<player name>",
      "bestBuy": "<player and why, one line>",
      "worstBuy": "<player and why, one line>",
      "bench": "<are the Impact subs and bench real cover, and was bench money well spent? one line>",${final ? `
      "change": "<what changed since round 1 and whether it helped, one line>",` : ''}
      "verdict": "<2-3 sentences, fair, specific and a little playful; friends will read this together>"
    }
  ],
  "ranking": ["<team codes, best to worst>"]
}`;
}

// Finds the verdict JSON in a chatbot reply, even with research notes, code fences or
// citations around it
function extractJson(text) {
  const base = String(text || '').replace(/```(?:json)?/gi, '').replace(/[“”]/g, '"').replace(/ /g, ' ');
  // Chat apps that show the reply as formatted text escape characters when it is copied
  // ("\[", "\]", "\_", "\*"). Those aren't valid JSON escapes, so try with them undone first.
  const unescaped = base.replace(/\\([\[\]_*#>~|+!(){}`.-])/g, '$1');
  for (const cleaned of unescaped === base ? [base] : [unescaped, base]) {
    const obj = findJson(cleaned);
    if (obj) return obj;
  }
  throw new Error('No verdict JSON found');
}
function findJson(cleaned) {
  const starts = [];
  for (let i = 0; i < cleaned.length; i++) if (cleaned[i] === '{' && /^\{\s*"/.test(cleaned.slice(i, i + 40))) starts.push(i);
  const ends = [];
  for (let i = cleaned.length - 1; i >= 0; i--) if (cleaned[i] === '}') ends.push(i);
  let tries = 0;
  for (const s of starts) {
    for (const e of ends) {
      if (e <= s || ++tries > 4000) break;
      try {
        const obj = JSON.parse(cleaned.slice(s, e + 1));
        if (obj && Array.isArray(obj.teams)) return obj;
      } catch { /* keep looking */ }
    }
  }
  return null;
}

// Players the judge names under a team they aren't in (free AI models sometimes mix squads up).
// keyPlayer / bestBuy / worstBuy must be the team's own; elsewhere a mention is fine when it's about
// a trade or release ("traded away Buttler").
function misplacedNames(t, entries) {
  const named = (e) => (e.squad || []).filter((p) => p && typeof p.name === 'string' && p.name);
  const own = new Set(named(entries.find((e) => e.team.code === t.team) || {}).map((p) => p.id));
  const others = [];
  for (const e of entries) for (const p of named(e)) if (!own.has(p.id)) others.push({ p, team: e.team.code });
  const surnameCount = new Map();
  for (const e of entries) for (const p of named(e)) {
    const sur = p.name.split(' ').slice(-1)[0].toLowerCase();
    surnameCount.set(sur, (surnameCount.get(sur) || 0) + 1);
  }
  const mentions = (text, p) => {
    const low = ` ${String(text || '').toLowerCase()} `;
    if (low.includes(p.name.toLowerCase())) return true;
    const sur = p.name.split(' ').slice(-1)[0].toLowerCase();
    return sur.length >= 4 && surnameCount.get(sur) === 1 && new RegExp(`[^a-z]${sur.replace(/[^a-z]/g, '')}[^a-z]`).test(low);
  };
  const tradeWords = /\b(trad|releas|lost|losing|lose|without|sold|swap|gave|gone|left|departure|instead of)/i;
  const strict = [t.keyPlayer, t.bestBuy, t.worstBuy];
  const loose = [...t.strengths, ...t.weaknesses, t.bench, t.verdict];
  const flags = [];
  for (const { p, team } of others) {
    const bad = strict.some((x) => mentions(x, p)) || loose.some((x) => mentions(x, p) && !tradeWords.test(x));
    if (bad && !flags.some((f) => f.name === p.name)) flags.push({ name: p.name, team });
  }
  return flags.slice(0, 4);
}

function normalise(result, entries) {
  const codes = entries.map((e) => e.team.code);
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
  const teams = (result.teams || [])
    .map((t) => ({ ...t, team: String(t.team || '').toUpperCase().trim() }))
    .filter((t, i, all) => codes.includes(t.team) && all.findIndex((x) => x.team === t.team) === i)
    .map((t) => ({
      team: t.team,
      score: clamp(t.score, 0, 100),
      batting: clamp(t.batting, 0, 10),
      bowling: clamp(t.bowling, 0, 10),
      balance: clamp(t.balance, 0, 10),
      conditions: t.conditions == null ? null : clamp(t.conditions, 0, 10),
      venueNote: String(t.venueNote || ''),
      impact: clamp(t.impact, 0, 10),
      captaincy: clamp(t.captaincy, 0, 10),
      strengths: (t.strengths || []).slice(0, 4).map(String),
      weaknesses: (t.weaknesses || []).slice(0, 4).map(String),
      keyPlayer: String(t.keyPlayer || ''),
      bestBuy: String(t.bestBuy || ''),
      worstBuy: String(t.worstBuy || ''),
      bench: String(t.bench || ''),
      change: String(t.change || ''),
      verdict: String(t.verdict || ''),
    }))
    .map((t) => ({ ...t, flags: misplacedNames(t, entries) }));
  for (const c of codes) if (!teams.find((t) => t.team === c)) teams.push({ ...heuristicTeam(entries.find((e) => e.team.code === c)), note: 'scored offline' });
  teams.sort((a, b) => b.score - a.score);
  const ranking = teams.map((t) => t.team);
  return {
    winner: ranking[0],
    headline: String(result.headline || ''),
    summary: String(result.summary || ''),
    teams,
    ranking,
    awards: (result.awards || []).slice(0, 5).map((a) => ({ title: String(a.title || ''), detail: String(a.detail || '') })),
  };
}

// ---------- offline scorer ----------
// How the XI copes across IPL venue types. Rewards answers everywhere over one-pitch sides.
const VENUES = {
  flat: { name: 'flat', eg: 'Chinnaswamy or Wankhede' },
  slow: { name: 'slow, turning', eg: 'Chepauk or Ekana' },
  pace: { name: 'pace-and-bounce', eg: 'Mullanpur or Dharamsala' },
  big: { name: 'big-ground', eg: 'Ahmedabad or Eden at night' },
};
function venueFit(xi) {
  const c = (n) => Math.max(0, Math.min(10, n));
  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const spin = xi.filter((p) => p.bowlType === 'S' && p.bowl >= 65).length;
  const pace = xi.filter((p) => p.bowlType === 'P' && p.bowl >= 65).length;
  const topPace = xi.filter((p) => p.bowlType === 'P').map((p) => p.bowl).sort((a, b) => b - a)[0] || 0;
  const top = avg(xi.slice(0, 3).map((p) => p.bat));
  const middle = avg(xi.slice(3, 6).map((p) => p.bat));
  const lower = avg(xi.slice(5, 8).map((p) => p.bat));
  const short = Math.max(0, 11 - xi.length);
  const fit = {
    flat: c(lower / 10 + (topPace >= 82 ? 1.5 : topPace >= 72 ? 0.5 : -1) - short),
    slow: c(2.5 + Math.min(spin, 2) * 2.5 + (middle >= 72 ? 2.5 : middle >= 62 ? 1 : 0) - short),
    pace: c(2.5 + Math.min(pace, 3) * 1.8 + (top >= 75 ? 2 : top >= 65 ? 1 : 0) - short),
    big: c(3 + Math.min(spin, 2) * 1.5 + Math.min(pace, 2) * 1 + (top >= 72 ? 1 : 0) - short),
  };
  const vals = Object.values(fit);
  const score = c(0.6 * avg(vals) + 0.4 * Math.min(...vals));
  const sorted = Object.entries(fit).sort((a, b) => b[1] - a[1]);
  const best = VENUES[sorted[0][0]];
  const worst = VENUES[sorted[sorted.length - 1][0]];
  const even = sorted[0][1] - sorted[sorted.length - 1][1] < 1.5;
  const note = even && score >= 6.5 ? 'Travels well: has answers on flat decks, turners and seaming pitches alike.'
    : even ? 'Short of answers everywhere: no venue type really suits this XI.'
    : `Most at home on ${best.name} pitches like ${best.eg}; most exposed on ${worst.name} tracks like ${worst.eg}.`;
  return { score, fit, note, worst: worst.name };
}

// Does the bench (Impact subs included) cover a keeper, a pacer, a spinner and an overseas slot?
function benchNote(e) {
  const playing = new Set(e.lineup.xi);
  const cover = e.squad.filter((p) => !playing.has(p.id));
  if (!cover.length) return 'No bench at all: one injury and the XI is short.';
  const has = (f) => cover.some(f);
  const gaps = [];
  if (!has((p) => p.role === 'WK')) gaps.push('keeper');
  if (!has((p) => p.bowlType === 'P' && p.bowl >= 55)) gaps.push('pacer');
  if (!has((p) => p.bowlType === 'S' && p.bowl >= 55)) gaps.push('spinner');
  const parked = cover.reduce((a, p) => a + (p.price || 0), 0);
  const money = parked >= 1500 ? ` ${fmtLakhs(parked)} is sitting on the bench.` : '';
  return (gaps.length ? `No backup ${gaps.join(', ')} on the bench.` : 'Bench covers keeper, pace and spin.') + money;
}

function heuristicTeam(e) {
  const byId = new Map(e.squad.map((p) => [p.id, p]));
  const xi = e.lineup.xi.map((id) => byId.get(id)).filter(Boolean);
  const impact = e.lineup.impact.map((id) => byId.get(id)).filter(Boolean);
  const weights = [1.2, 1.2, 1.1, 1.0, 1.0, 0.9, 0.8];
  const batters = xi.slice(0, 7);
  let batScore = batters.reduce((a, p, i) => a + p.bat * weights[i], 0) / weights.reduce((a, b) => a + b, 0);
  if (xi.length < 11) batScore *= xi.length / 11;
  const bowlRatings = xi.map((p) => p.bowl).sort((a, b) => b - a);
  const top5 = bowlRatings.slice(0, 5);
  while (top5.length < 5) top5.push(0);
  let bowlScore = top5.reduce((a, b) => a + b, 0) / 5;
  if ((bowlRatings[5] || 0) >= 60) bowlScore += 3;
  const bowlingOptions = xi.filter((p) => p.bowl >= 60).length;

  const strengths = [];
  const weaknesses = [];
  let balance = 10;
  const keeper = byId.get(e.lineup.wk);
  if (!keeper || !xi.includes(keeper)) { balance -= 2; weaknesses.push('Nobody named as wicketkeeper'); }
  else if (keeper.role !== 'WK') { balance -= 1.5; weaknesses.push(`${keeper.name} keeping is a gamble`); }
  if (bowlingOptions < 5) { balance -= 2 * (5 - bowlingOptions); weaknesses.push(`Only ${bowlingOptions} real bowling options`); }
  if (!xi.some((p) => p.bowlType === 'S' && p.bowl >= 65)) { balance -= 1; weaknesses.push('No quality spinner'); }
  if (!xi.some((p) => p.bowlType === 'P' && p.bowl >= 65)) { balance -= 1; weaknesses.push('No quality pacer'); }
  if (!xi.some((p) => p.batPos === 'fin' && p.bat >= 70)) { balance -= 1; weaknesses.push('No proven finisher'); }
  if (xi.filter((p) => p.batPos === 'top' && p.bat >= 75).length >= 2) strengths.push('Strong top order');
  if (bowlingOptions >= 6) strengths.push('Deep bowling attack');
  balance = Math.max(0, balance);

  const bestImpact = impact[0];
  const impactScore = bestImpact ? bestImpact.rating / 10 : 0;
  if (bestImpact && bestImpact.rating >= 78) strengths.push(`${bestImpact.name} is a strong Impact Player`);
  const cap = byId.get(e.lineup.captain);
  const captaincy = cap ? Math.min(10, cap.rating / 10 + (cap.rating >= 85 ? 0.5 : 0)) : 0;
  const batting = Math.min(10, batScore / 10);
  const bowling = Math.min(10, bowlScore / 10);
  const venues = venueFit(xi);
  const conditions = venues.score;
  const score = Math.round(batting * 3.2 + bowling * 3.2 + balance * 1.4 + conditions * 1.0 + impactScore * 0.6 + captaincy * 0.6);
  if (conditions >= 8) strengths.push('Suits every kind of pitch');
  if (conditions < 5.5) weaknesses.push(`Struggles on ${venues.worst} pitches`);
  const star = [...xi].sort((a, b) => b.rating - a.rating)[0];
  const buys = e.squad.filter((p) => p.price > 0).map((p) => ({ p, gain: fairPrice(p.rating) - p.price }));
  const best = [...buys].sort((a, b) => b.gain - a.gain)[0];
  const worst = [...buys].sort((a, b) => a.gain - b.gain)[0];
  if (batting >= 8.3) strengths.push('Elite batting firepower');
  if (bowling >= 8.3) strengths.push('Elite bowling unit');
  if (batting < 7.3) weaknesses.push('Batting looks thin');
  if (bowling < 7) weaknesses.push('Bowling could leak runs');
  return {
    team: e.team.code,
    score: Math.min(100, score),
    batting: Math.round(batting),
    bowling: Math.round(bowling),
    balance: Math.round(balance),
    conditions: Math.round(conditions),
    venueNote: venues.note,
    impact: Math.round(impactScore),
    captaincy: Math.round(captaincy),
    strengths: strengths.slice(0, 3),
    weaknesses: weaknesses.slice(0, 3),
    keyPlayer: star?.name || '',
    bestBuy: best && best.gain > 0 ? `${best.p.name} for ${fmtLakhs(best.p.price)}: plays above his price` : '',
    worstBuy: worst && worst.gain < 0 ? `${worst.p.name} for ${fmtLakhs(worst.p.price)}: a lot of money for what he adds` : '',
    bench: benchNote(e),
    verdict: `Batting ${batting.toFixed(1)}/10, bowling ${bowling.toFixed(1)}/10 with ${bowlingOptions} bowling options.`,
  };
}

function heuristicJudge(entries) {
  const teams = entries.map(heuristicTeam).sort((a, b) => b.score - a.score);
  const all = entries.flatMap((e) => e.squad.map((p) => ({ ...p, team: e.team.code })));
  const value = [...all].filter((p) => p.price > 0).sort((a, b) => b.rating / b.price - a.rating / a.price)[0];
  const priciest = [...all].sort((a, b) => b.price - a.price)[0];
  const w = teams[0];
  return {
    winner: w.team,
    headline: `${w.team} take the title on paper with ${w.score} points.`,
    summary: 'Scored by the built-in judge from player ratings for batting, bowling, balance, fit across IPL pitch types, Impact Player and captaincy. For a full written verdict with current form, use the ChatGPT / Claude judge next time.',
    teams,
    ranking: teams.map((t) => t.team),
    awards: [
      value && { title: 'Steal of the auction', detail: `${value.name} to ${value.team} for ${fmtLakhs(value.price)}` },
      priciest && { title: 'Biggest buy', detail: `${priciest.name} to ${priciest.team} for ${fmtLakhs(priciest.price)}` },
    ].filter(Boolean),
  };
}

// The host pastes the chatbot's whole answer back. The verdict code ties it to this judging
// round, so an old verdict or one from another game can't be pasted by mistake.
class ReplyError extends Error {}
function parseReply(text, entries, code) {
  let obj;
  try {
    obj = extractJson(text);
  } catch {
    throw new ReplyError("Couldn't find the verdict in that answer. Copy the AI's whole answer (it ends with a block that starts with { and ends with }) and paste it again, without editing.");
  }
  const got = String(obj.code || '').trim().toUpperCase();
  if (code && got !== code) {
    throw new ReplyError(got
      ? `That verdict has code ${got}, but this round's code is ${code}. It's from an older prompt. Copy the prompt again and paste the new answer.`
      : `The answer is missing this round's verdict code (${code}). Ask the AI to "add the code field exactly as in the prompt", then paste its whole answer again.`);
  }
  const known = (obj.teams || []).filter((t) => entries.some((e) => e.team.code === String(t.team || '').toUpperCase().trim()));
  if (!known.length) throw new ReplyError("That answer doesn't score any of the teams in this game. Copy the prompt again and paste the new answer.");
  return normalise(obj, entries);
}

async function builtinJudge(entries) {
  return { result: heuristicJudge(entries), judge: 'offline' };
}

module.exports = { builtinJudge, buildPrompt, heuristicJudge, parseReply, extractJson, ReplyError };
