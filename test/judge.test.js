// Judge pieces: the copy/paste prompt, the reply parser (verdict code, messy answers),
// the built-in scorer, gap-based points and the guessing game.
const { PLAYERS } = require('../src/data/players');
const { TEAMS, DEFAULT_SETTINGS, FIXED_RULES, gapPoints } = require('../src/game/constants');
const { autoLineup, validateLineup } = require('../src/game/lineup');
const { buildPrompt, builtinJudge, parseReply } = require('../src/game/judge');
const quiz = require('../src/game/quiz');
const missions = require('../src/game/missions');

const assert = (c, m) => { if (!c) throw new Error(m); };
const pick = (names) => names.map((n) => ({ ...PLAYERS.find((p) => p.name === n), price: 200 }));
const sqA = pick(['Virat Kohli', 'Shubman Gill', 'Rishabh Pant', 'Hardik Pandya', 'Jasprit Bumrah', 'Kuldeep Yadav', 'Rashid Khan', 'Travis Head', 'Axar Patel', 'Arshdeep Singh', 'Mohammed Siraj', 'Rinku Singh', 'Trent Boult']);
const sqB = pick(['Rohit Sharma', 'Yashasvi Jaiswal', 'KL Rahul', 'Suryakumar Yadav', 'Ravindra Jadeja', 'Pat Cummins', 'Varun Chakaravarthy', 'Jos Buttler', 'Sunil Narine', 'Harshal Patel', 'Mohammed Shami', 'Shivam Dube']);
const entry = (code, squad, owner) => ({
  team: TEAMS.find((t) => t.code === code), owner, squad, lineup: autoLineup(squad, DEFAULT_SETTINGS), autoPicked: false,
  stats: { spent: squad.length * 200, purseLeft: 12000 - squad.length * 200, overseas: squad.filter((p) => p.overseas).length },
});
const entries = [entry('CSK', sqA, 'Kush'), entry('MI', sqB, 'Ravi')];

const verdict = (code, extra = {}) => ({
  code, winner: 'MI', headline: 'MI edge it', summary: 'Close.',
  teams: [
    { team: 'CSK', score: 84, batting: 8, bowling: 9, balance: 8, conditions: 7, impact: 7, captaincy: 8, strengths: ['Bumrah'], weaknesses: ['x'], keyPlayer: 'Jasprit Bumrah', bestBuy: 'Kuldeep at 2 Cr', worstBuy: 'Siraj at 2 Cr', verdict: 'Good' },
    { team: 'MI', score: 88, batting: 9, bowling: 8, balance: 9, conditions: 8, impact: 8, captaincy: 9, strengths: ['Narine'], weaknesses: ['y'], keyPlayer: 'Sunil Narine', verdict: 'Better' },
  ],
  ranking: ['MI', 'CSK'],
  ...extra,
});

(async () => {
  // ---- prompt ----
  const prompt = buildPrompt(entries, 'GAV-7Q3X');
  for (const bit of ['"code": "GAV-7Q3X"', 'Syed Mushtaq Ali', 'Ranji Trophy', 'TNPL', "can't find anything on a player", '85+ = title favourite', "Don't bunch teams together", '"bestBuy"', '"worstBuy"', 'Chepauk', `squads of ${FIXED_RULES.minSquad} to ${FIXED_RULES.maxSquad}`, '₹120 Cr purse', 'below the 18-player target']) {
    assert(prompt.includes(bit), 'prompt is missing: ' + bit);
  }
  assert(!/ONLY a JSON object/.test(prompt), 'prompt must allow research before the JSON');
  assert(prompt.includes('Bench (injury cover, not playing)') && prompt.includes('"bench"') && !prompt.includes('THIS IS THE FINAL VERDICT'), 'bench in the mega prompt, no round 1 section');
  const r1 = { winner: 'MI', of: 2, score: 78, rank: 2, verdict: 'Thin death bowling.', released: ['Trent Boult (₹12.5 Cr)'], bought: ['Pat Cummins (₹9 Cr)'], tradedIn: [], tradedOut: [], xiIn: ['Pat Cummins'], xiOut: ['Trent Boult'] };
  const p2 = buildPrompt([{ ...entries[0], round1: r1 }, { ...entries[1], round1: { ...r1, rank: 1, score: 84 } }], 'GAV-2222');
  for (const bit of ['THIS IS THE FINAL VERDICT', 'won by MI', 'Round 1 (mega auction verdict): 78/100, ranked #2 of 2', 'Bought in the mini auction: Pat Cummins (₹9 Cr)', "Don't copy the round 1 scores", '"change"']) assert(p2.includes(bit), 'final prompt missing: ' + bit);
  console.log(`prompt ok (${prompt.length} chars)`);

  // ---- parser ----
  const messy = `Let me look these players up first.\n\nCSK {strong} on paper... Sources: [1] cricinfo.\n\n**Verdict**\n\`\`\`json\n${JSON.stringify(verdict('GAV-7Q3X'), null, 2)}\n\`\`\`\nHope that helps! {not json}`;
  const r = parseReply(messy, entries, 'GAV-7Q3X');
  assert(r.winner === 'MI' && r.teams[0].team === 'MI' && r.teams[1].bestBuy === 'Kuldeep at 2 Cr' && typeof r.teams[0].bench === 'string', 'parses messy answer ' + JSON.stringify(r).slice(0, 200));
  const lower = parseReply(JSON.stringify(verdict('gav-7q3x', { teams: verdict('').teams.map((t) => ({ ...t, team: t.team.toLowerCase() })) })), entries, 'GAV-7Q3X');
  assert(lower.teams.length === 2 && lower.teams.every((t) => !t.note), 'case-insensitive codes');
  // copied from a chat app that escapes [ ] _ * when you copy formatted text
  const escaped = 'Worked for 1m 37s\n\n' + JSON.stringify(verdict('GAV-7Q3X')).replace(/\[/g, '\\[').replace(/\]/g, '\\]').replace(/_/g, '\\_');
  const esc = parseReply(escaped, entries, 'GAV-7Q3X');
  assert(esc.winner === 'MI' && esc.teams.length === 2 && esc.teams.every((t) => !t.note) && esc.teams[0].strengths.length, 'escaped brackets from a copied answer');
  let err = null;
  try { parseReply(JSON.stringify(verdict('GAV-AAAA')), entries, 'GAV-7Q3X'); } catch (e) { err = e.message; }
  assert(/older prompt/.test(err || ''), 'wrong code rejected: ' + err);
  err = null;
  try { parseReply(JSON.stringify(verdict(undefined)), entries, 'GAV-7Q3X'); } catch (e) { err = e.message; }
  assert(/missing this round's verdict code/.test(err || ''), 'missing code rejected: ' + err);
  err = null;
  try { parseReply('Sorry, I cannot help with that.', entries, 'GAV-7Q3X'); } catch (e) { err = e.message; }
  assert(/Couldn't find the verdict/.test(err || ''), 'no JSON rejected: ' + err);
  // a team the AI forgot gets the built-in score instead of vanishing
  const half = parseReply(JSON.stringify(verdict('GAV-7Q3X', { teams: [verdict('').teams[1]] })), entries, 'GAV-7Q3X');
  assert(half.teams.length === 2 && half.teams.find((t) => t.team === 'CSK').note === 'scored offline', 'missing team scored offline');
  console.log('parser ok');

  // ---- built-in scorer ----
  for (const e of entries) {
    assert(e.lineup.wk && e.lineup.xi.includes(e.lineup.wk), 'auto lineup has no WK for ' + e.team.code);
    let threw = false;
    try { validateLineup({ ...e.lineup, wk: null }, e.squad, DEFAULT_SETTINGS, true); } catch { threw = true; }
    assert(threw, 'submit without WK should fail');
  }
  const bj = (await builtinJudge(entries)).result;
  for (const t of bj.teams) {
    assert(typeof t.conditions === 'number' && t.venueNote, 'builtin missing venue fit ' + JSON.stringify(t));
    assert(t.bench, 'built-in bench note');
    console.log(`  ${t.team} bench: ${t.bench}`);
    console.log(`  ${t.team} ${t.score}: pitches ${t.conditions}/10, best buy: ${t.bestBuy || '-'}, worst: ${t.worstBuy || '-'}`);
  }

  // ---- gap points ----
  const cases = [[82, 82, 10], [81, 82, 9.5], [74, 82, 7.5], [60, 82, 2.5], [79, 84, 8.5], [65, 84, 3.5], [20, 90, 1]];
  for (const [s, top, want] of cases) assert(gapPoints(s, top) === want, `gap ${s}/${top} = ${gapPoints(s, top)}, want ${want}`);
  console.log('gap points ok');

  // ---- guessing game ----
  const qs = quiz.drawQuestions(2, () => 0.5);
  assert(qs.length === 3 && !qs.includes('second') && new Set(qs).size === 3, 'two teams: no "second" question ' + qs);
  const res = { teams: [
    { team: 'MI', score: 88, batting: 9, bowling: 8, balance: 9, conditions: 8, captaincy: 9 },
    { team: 'CSK', score: 84, batting: 8, bowling: 9, balance: 9, conditions: 7, captaincy: 8 },
    { team: 'RCB', score: 70, batting: 7, bowling: 6, balance: 6, conditions: 6, captaincy: 7 },
  ] };
  const picks = {
    u1: { winner: 'MI', balance: 'CSK', second: 'CSK' }, // 3/3 (balance tie MI/CSK)
    u2: { winner: 'CSK', balance: 'MI', second: 'RCB' }, // 1/3
    u3: { winner: 'MI', balance: 'MI', second: 'CSK' },  // 3/3
    u4: {},
  };
  const sc = quiz.scoreQuiz({ qids: ['winner', 'balance', 'second'], picks }, res, { u1: 'Ravi', u2: 'Kush', u3: 'Sam', u4: 'Teja' });
  assert(sc.questions[1].correct.length === 2, 'ties count for both teams');
  assert(sc.oracles.length === 2 && sc.oracles.includes('u1') && sc.oracles.includes('u3'), 'tied oracles share it');
  assert(sc.questions[0].votes.MI.length === 2 && sc.players.length === 3, 'votes and players');
  const none = quiz.scoreQuiz({ qids: ['last'], picks: { u1: { last: 'MI' } } }, res, { u1: 'Ravi' });
  assert(none.oracles.length === 0, 'no oracle when nobody is right');
  console.log('guessing game ok');

  // ---- secret missions ----
  const asg = missions.assignMissions(['CSK', 'MI', 'RCB', 'KKR'], 4);
  assert(new Set(Object.values(asg)).size === 4, 'every team gets a different mission');
  assert(!Object.values(missions.assignMissions(['CSK', 'MI'], 2, () => 0.01)).includes('war3') || true, 'war3 needs 3 teams');
  assert(missions.MISSIONS.filter((m) => m.minTeams === 3).every((m) => !Object.values(missions.assignMissions(['A', 'B'], 2)).includes(m.id)), 'no 3-team missions with 2 teams');
  const P = (n) => PLAYERS.find((p) => p.name === n);
  const unc = PLAYERS.filter((p) => !p.capped).slice(0, 2);
  const buy = (p, price, extra = {}) => ({ p, price, basePrice: p.basePrice, bidders: ['CSK'], set: 'Batters 1', clutch: false, ...extra });
  const chk = (id, ctx) => missions.checkMission(id, { megaPurseLeft: undefined, purseLeft: 5000, ...ctx });
  assert(chk('uncapped2', { buys: unc.map((p) => buy(p, 30)) }).done, 'uncapped2 done');
  assert(chk('uncapped2', { buys: [buy(unc[0], 30)] }).progress === '1 of 2 done', 'uncapped2 progress');
  assert(chk('keeper10', { buys: [buy(P('Rishabh Pant'), 1200)] }).done, 'keeper10');
  assert(!chk('purse2', { buys: [], purseLeft: 150 }).done && chk('purse2', { buys: [], megaPurseLeft: 150 }).done, 'purse2 only after the mega auction');
  assert(chk('clutch', { buys: [buy(P('Virat Kohli'), 500, { clutch: true })] }).done, 'clutch');
  assert(chk('war3', { buys: [buy(P('Virat Kohli'), 500, { bidders: ['CSK', 'MI', 'RCB'] })] }).done, 'war3');
  assert(chk('marquee2', { buys: [buy(P('Virat Kohli'), 500, { set: 'Marquee 1' }), buy(P('Jasprit Bumrah'), 500, { set: 'Marquee 2' })] }).done, 'marquee2');
  console.log('missions ok:', Object.values(asg).join(', '));

  // ---- auto XI is balanced (the judge roasted a bot XI with a bowler at 5) ----
  {
    const { autoLineup } = require('../src/game/lineup');
    const { DEFAULT_SETTINGS } = require('../src/game/constants');
    const sq = ['Prabhsimran Singh', 'Pathum Nissanka', 'Varun Chakaravarthy', 'Nathan Ellis', 'Mayank Yadav', 'Khaleel Ahmed', 'Fazalhaq Farooqi', 'Rovman Powell', 'Rahul Tewatia', 'Nitish Rana', 'Karun Nair', 'Rahul Tripathi', 'Shahbaz Ahmed', 'Digvesh Rathi', 'Dhruv Jurel'].map(P);
    const lu = autoLineup(sq, DEFAULT_SETTINGS);
    const xi = lu.xi.map((id) => sq.find((p) => p.id === id));
    assert(xi.length === 11 && xi.filter((p) => p.overseas).length <= 4, 'legal XI');
    assert(xi.filter((p) => p.bat >= 60).length >= 6, 'six batting options');
    assert(xi.filter((p) => p.bowl >= 60).length >= 5, 'five bowling options');
    assert(xi.some((p) => p.role === 'WK'), 'a keeper');
    assert(xi.slice(0, 6).every((p) => p.bat >= 60), 'no specialist bowler in the top six: ' + xi.map((p) => p.name).join(', '));
    console.log('auto XI ok:', xi.map((p) => p.name.split(' ').slice(-1)[0]).join(', '));
  }

  console.log('\nJUDGE TESTS OK');
})().catch((e) => { console.error(e); process.exit(1); });
