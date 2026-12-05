// Holistic team judge: Claude via the Anthropic API when ANTHROPIC_API_KEY is set,
// otherwise (or if the call fails) a rule-based scorer so the game always finishes.
const { fmtLakhs } = require('./constants');

const API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

const ROLE_NAMES = { BAT: 'Batter', WK: 'Wicketkeeper-batter', AR: 'All-rounder', BOWL: 'Bowler' };
const BOWL_NAMES = { P: 'pace', S: 'spin' };

function describePlayer(p, lineup) {
  const tags = [];
  if (p.id === lineup.captain) tags.push('C');
  if (p.id === lineup.vc) tags.push('VC');
  if (p.id === lineup.wk) tags.push('WK');
  const bowl = p.bowlType && p.bowl >= 40 ? `, bowls ${BOWL_NAMES[p.bowlType]}` : '';
  return `${p.name}${tags.length ? ` (${tags.join(', ')})` : ''} - ${ROLE_NAMES[p.role]}${bowl}, ${p.countryName}${p.overseas ? ' [OS]' : ''}${p.capped ? '' : ', uncapped'}, bought for ${fmtLakhs(p.price)}`;
}

function teamBlock(e) {
  const byId = new Map(e.squad.map((p) => [p.id, p]));
  const xi = e.lineup.xi.map((id) => byId.get(id));
  const impact = e.lineup.impact.map((id) => byId.get(id));
  const bench = e.squad.filter((p) => !e.lineup.xi.includes(p.id) && !e.lineup.impact.includes(p.id));
  return [
    `### ${e.team.code} (${e.team.name}) - owner: ${e.owner || 'unknown'}${e.autoPicked ? ' [XI auto-picked, owner did not submit]' : ''}`,
    `Spent ${fmtLakhs(e.stats.spent)}, purse left ${fmtLakhs(e.stats.purseLeft)}, squad of ${e.squad.length} (${e.stats.overseas} overseas)`,
    'Playing XI in batting order:',
    ...xi.map((p, i) => `${i + 1}. ${describePlayer(p, e.lineup)}`),
    `Impact player substitutes (first = preferred): ${impact.length ? impact.map((p) => describePlayer(p, e.lineup)).join('; ') : 'none'}`,
    `Rest of squad: ${bench.length ? bench.map((p) => p.name).join(', ') : 'none'}`,
  ].join('\n');
}

function buildPrompt(entries, settings) {
  return `You are the head judge of a fantasy IPL auction played by a group of friends. Each friend bought a squad in a live auction (purse ${fmtLakhs(settings.purse)}, max ${settings.maxOverseasXI} overseas in an XI) and picked a Playing XI plus Impact Player substitutes.

Judge which team would most likely win an IPL season. Use your real knowledge of these cricketers' T20 ability, roles and recent form. Weigh:
- Batting: powerplay intent, middle-overs control, finishing, depth, left/right mix.
- Bowling: powerplay, middle overs and death options, pace/spin balance, at least five or six genuine overs-bowlers.
- Balance and structure: the player marked WK keeps wicket (is he a real keeper?), sensible batting order, roles not duplicated, overseas slots used on match-winners.
- Conditions: an IPL season is played across very different venues. Rate how well this XI travels: flat decks with short boundaries (Chinnaswamy, Wankhede, Hyderabad), slow and turning pitches (Chepauk, Ekana, Kotla late in the season), pace and bounce (Mullanpur, Dharamsala, Guwahati), big grounds (Eden at night, Ahmedabad, Jaipur), and heavy dew in night games. A side that only works on one kind of pitch should score lower here than an XI with answers everywhere.
- Impact Player: does the preferred substitute cover a real gap (extra bowler or batter) and is it legal under the overseas cap?
- Captaincy and leadership choice.
- Minor: bench depth for injuries, value for money.
Penalise clear structural problems (no real keeper, fewer than five bowlers, too few players). Be fair, specific and a little playful; friends will read this together.

TEAMS:
${entries.map(teamBlock).join('\n\n')}

Reply with ONLY a JSON object, no prose, in exactly this shape:
{
  "winner": "<team code>",
  "headline": "<one punchy sentence announcing the winner>",
  "summary": "<2-4 sentences on how the title race was decided>",
  "teams": [
    {
      "team": "<team code>",
      "score": <0-100 overall>,
      "batting": <0-10>, "bowling": <0-10>, "balance": <0-10>, "conditions": <0-10>, "impact": <0-10>, "captaincy": <0-10>,
      "venueNote": "<one sentence: where this XI thrives and where it struggles>",
      "strengths": ["<short>", "<short>"],
      "weaknesses": ["<short>", "<short>"],
      "keyPlayer": "<player name>",
      "verdict": "<2-3 sentences>"
    }
  ],
  "ranking": ["<team code best to worst>"]
}`;
}

function extractJson(text) {
  const cleaned = text.replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Judge did not return JSON');
  return JSON.parse(cleaned.slice(start, end + 1));
}

function normalise(result, entries) {
  const codes = entries.map((e) => e.team.code);
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
  const teams = (result.teams || [])
    .filter((t) => codes.includes(t.team))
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
      verdict: String(t.verdict || ''),
    }));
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

// Aborts on our own timeout or when the host stops the judge
function linkedAbort(outer, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const stop = () => controller.abort();
  outer?.addEventListener('abort', stop);
  return { signal: controller.signal, done: () => { clearTimeout(timer); outer?.removeEventListener('abort', stop); } };
}

async function claudeJudge(entries, settings, opts = {}) {
  const key = process.env.ANTHROPIC_API_KEY;
  const { signal, done } = linkedAbort(opts.signal, 90000);
  opts.onProgress?.({ phase: 'sending', attempt: 1, of: 1, model: MODEL, msg: `Sent every XI to Claude (${MODEL}). Waiting for the verdict…` });
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 4000,
        messages: [{ role: 'user', content: buildPrompt(entries, settings) }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    opts.onProgress?.({ phase: 'reading', msg: 'Verdict received. Reading it…' });
    return normalise(extractJson(text), entries);
  } finally {
    done();
  }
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
    summary: 'Scored by the built-in judge from player ratings for batting, bowling, balance, fit across IPL pitch types, Impact Player and captaincy. For a full written verdict, the host can use "Judge with my Claude / ChatGPT".',
    teams,
    ranking: teams.map((t) => t.team),
    awards: [
      value && { title: 'Steal of the auction', detail: `${value.name} to ${value.team} for ${fmtLakhs(value.price)}` },
      priciest && { title: 'Biggest buy', detail: `${priciest.name} to ${priciest.team} for ${fmtLakhs(priciest.price)}` },
    ].filter(Boolean),
  };
}

// ---------- Gemini (Google AI Studio free tier works) ----------
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
// Lighter model to try when the main one is busy (free tier often returns 503 "overloaded")
const GEMINI_FALLBACK = process.env.GEMINI_FALLBACK_MODEL || 'gemini-flash-lite-latest';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class BusyError extends Error {}

async function geminiCall(model, prompt, outerSignal) {
  const { signal, done } = linkedAbort(outerSignal, 75000);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 16000 },
      }),
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      const err = new (res.status === 503 || res.status === 429 || res.status >= 500 ? BusyError : Error)(`Gemini ${model} ${res.status}: ${body}`);
      throw err;
    }
    const data = await res.json();
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    if (!text) throw new Error(`Gemini returned no text (${data.candidates?.[0]?.finishReason || data.promptFeedback?.blockReason || 'unknown'})`);
    return text;
  } finally {
    done();
  }
}

// Busy/overloaded errors are on Google's side, so wait and retry, then try the lighter model.
// Kept to 4 calls max because failed calls can still count against free-tier limits.
async function geminiJudge(entries, settings, opts = {}) {
  const prompt = buildPrompt(entries, settings);
  const plan = [[GEMINI_MODEL, 0], [GEMINI_MODEL, 3000], [GEMINI_FALLBACK, 2000], [GEMINI_FALLBACK, 6000]];
  const say = (p) => opts.onProgress?.(p);
  let last;
  for (const [i, [model, wait]] of plan.entries()) {
    if (opts.signal?.aborted) throw new Error('stopped');
    if (wait) {
      say({ phase: 'retrying', attempt: i + 1, of: plan.length, model, msg: `${last instanceof BusyError ? 'Gemini is busy' : 'That reply was unreadable'}. Trying again in ${Math.round(wait / 1000)}s${model !== plan[0][0] ? ' with a lighter model' : ''}…` });
      await sleep(wait);
      if (opts.signal?.aborted) throw new Error('stopped');
    }
    say({ phase: 'sending', attempt: i + 1, of: plan.length, model, msg: `Sent every XI to Gemini (${model}). Waiting for the verdict…` });
    try {
      const text = await geminiCall(model, prompt, opts.signal);
      say({ phase: 'reading', msg: 'Verdict received. Reading it…' });
      const result = normalise(extractJson(text), entries);
      result.model = model;
      return result;
    } catch (e) {
      last = e;
      if (opts.signal?.aborted) throw e;
      console.error('Gemini attempt failed:', e.message.slice(0, 160));
      if (!(e instanceof BusyError) && !/JSON/.test(e.message)) break; // bad key etc: retrying won't help
    }
  }
  throw last;
}

// Real Anthropic keys start with "sk-"; anything else (blank, "none") means no Claude judge
function hasApiKey() {
  return /^sk-/.test(process.env.ANTHROPIC_API_KEY || '');
}
function hasGeminiKey() {
  return (process.env.GEMINI_API_KEY || '').trim().length > 20;
}
// Which automatic judge runs: Claude if its key is set, else Gemini, else none
function aiJudgeName() {
  if (hasApiKey()) return `claude:${MODEL}`;
  if (hasGeminiKey()) return `gemini:${GEMINI_MODEL}`;
  return null;
}

// For the copy/paste flow: the host's own Claude or ChatGPT app writes the reply
function parseReply(text, entries) {
  return normalise(extractJson(text), entries);
}

async function judgeTeams(entries, settings, opts = {}) {
  const name = aiJudgeName();
  if (!name) return builtinJudge(entries);
  try {
    const result = name.startsWith('claude') ? await claudeJudge(entries, settings, opts) : await geminiJudge(entries, settings, opts);
    // report the Gemini model that actually answered (main or the lighter fallback)
    return { result, judge: result.model ? `gemini:${result.model}` : name };
  } catch (e) {
    console.error('AI judge failed:', e.message);
    // Go back to team building so the host can retry, paste a verdict, or use the built-in judge
    const busy = /\b(503|429)\b|overloaded|high demand|UNAVAILABLE/i.test(e.message);
    const who = name.startsWith('claude') ? 'Claude' : 'Gemini';
    throw new Error(busy
      ? `${who} is busy right now (this happens on free tiers, it's Google's servers, not your usage). Try again in a minute, or use "Judge with my Claude / ChatGPT" or the quick built-in judge.`
      : `${who} judge failed: ${e.message.slice(0, 160)}`);
  }
}

async function builtinJudge(entries) {
  return { result: heuristicJudge(entries), judge: 'offline' };
}

module.exports = { judgeTeams, builtinJudge, buildPrompt, heuristicJudge, parseReply, hasApiKey, aiJudgeName };
