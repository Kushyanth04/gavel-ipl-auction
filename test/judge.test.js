// Checks the Claude judge path with a mocked API response, plus the prompt text.
process.env.ANTHROPIC_API_KEY = 'sk-ant-test';
const { PLAYERS } = require('../src/data/players');
const { TEAMS, DEFAULT_SETTINGS } = require('../src/game/constants');
const { autoLineup, validateLineup } = require('../src/game/lineup');
const { judgeTeams, buildPrompt, builtinJudge } = require('../src/game/judge');

const pick = (names) => names.map((n) => ({ ...PLAYERS.find((p) => p.name === n), price: 200 }));
const sqA = pick(['Virat Kohli', 'Shubman Gill', 'Rishabh Pant', 'Hardik Pandya', 'Jasprit Bumrah', 'Kuldeep Yadav', 'Rashid Khan', 'Travis Head', 'Axar Patel', 'Arshdeep Singh', 'Mohammed Siraj', 'Rinku Singh', 'Trent Boult']);
const sqB = pick(['Rohit Sharma', 'Yashasvi Jaiswal', 'KL Rahul', 'Suryakumar Yadav', 'Ravindra Jadeja', 'Pat Cummins', 'Varun Chakaravarthy', 'Jos Buttler', 'Sunil Narine', 'Harshal Patel', 'Mohammed Shami', 'Shivam Dube']);
const entry = (code, squad, owner) => ({
  team: TEAMS.find((t) => t.code === code), owner, squad, lineup: autoLineup(squad, DEFAULT_SETTINGS), autoPicked: false,
  stats: { spent: squad.length * 200, purseLeft: 12000 - squad.length * 200, overseas: squad.filter((p) => p.overseas).length },
});
const entries = [entry('CSK', sqA, 'Kush'), entry('MI', sqB, 'Ravi')];

let captured = null;
global.fetch = async (url, opts) => {
  captured = JSON.parse(opts.body);
  const text = '```json\n' + JSON.stringify({
    winner: 'MI', headline: 'MI edge it', summary: 'Close.',
    teams: [
      { team: 'CSK', score: 84, batting: 8, bowling: 9, balance: 8, impact: 7, captaincy: 8, strengths: ['Bumrah'], weaknesses: ['x'], keyPlayer: 'Jasprit Bumrah', verdict: 'Good' },
      { team: 'MI', score: 88, batting: 9, bowling: 8, balance: 9, impact: 8, captaincy: 9, strengths: ['Narine'], weaknesses: ['y'], keyPlayer: 'Sunil Narine', verdict: 'Better' },
    ],
    ranking: ['MI', 'CSK'], awards: [{ title: 'Steal', detail: 'Varun' }],
  }) + '\n```';
  return { ok: true, json: async () => ({ content: [{ type: 'text', text }] }) };
};

(async () => {
  const { result, judge } = await judgeTeams(entries, DEFAULT_SETTINGS);
  if (result.winner !== 'MI' || result.teams[0].team !== 'MI' || !judge.startsWith('claude')) throw new Error('bad parse ' + JSON.stringify(result));
  if (!captured.model || captured.messages[0].content.length < 500) throw new Error('bad request');
  // failure path falls back to offline judge
  // a hard failure sends the host back to team building with a clear message
  global.fetch = async () => ({ ok: false, status: 401, text: async () => 'bad key' });
  let threw = null;
  try { await judgeTeams(entries, DEFAULT_SETTINGS); } catch (e) { threw = e.message; }
  if (!threw || !/Claude judge failed/.test(threw)) throw new Error('expected a judge error, got ' + threw);
  // Gemini path (free tier key), used when no Claude key is set
  process.env.ANTHROPIC_API_KEY = '';
  process.env.GEMINI_API_KEY = 'AIzaSyTESTKEY-0123456789abcdef';
  let gUrl = null;
  let gHeaders = null;
  global.fetch = async (url, opts) => {
    gUrl = url;
    gHeaders = opts.headers;
    const body = JSON.stringify({ winner: 'CSK', headline: 'CSK win', summary: 'ok', teams: [
      { team: 'CSK', score: 90, batting: 9, bowling: 9, balance: 9, impact: 8, captaincy: 8, strengths: [], weaknesses: [], keyPlayer: 'Jasprit Bumrah', verdict: 'v' },
      { team: 'MI', score: 80, batting: 8, bowling: 8, balance: 8, impact: 7, captaincy: 8, strengths: [], weaknesses: [], keyPlayer: 'Sunil Narine', verdict: 'v' }], awards: [] });
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: body }] } }] }) };
  };
  // first call is "busy" (503), the retry succeeds
  const okFetch = global.fetch;
  let calls = 0;
  global.fetch = async (url, opts) => {
    calls++;
    if (calls === 1) return { ok: false, status: 503, text: async () => '{"error":{"code":503,"message":"The model is overloaded."}}' };
    return okFetch(url, opts);
  };
  const g = await judgeTeams(entries, DEFAULT_SETTINGS);
  if (calls !== 2) throw new Error('expected one retry, got calls=' + calls);
  if (!g.judge.startsWith('gemini:') || g.result.winner !== 'CSK' || !gUrl.includes(':generateContent') || !gHeaders['x-goog-api-key']) throw new Error('gemini path failed ' + g.judge);
  console.log('gemini judge ok:', g.judge);
  // always busy: tries main model twice, lighter model twice, then gives a friendly error
  calls = 0;
  const models = [];
  global.fetch = async (url) => { calls++; models.push(url.match(/models\/([^:]+)/)[1]); return { ok: false, status: 503, text: async () => 'overloaded' }; };
  let busyMsg = null;
  try { await judgeTeams(entries, DEFAULT_SETTINGS); } catch (e) { busyMsg = e.message; }
  if (calls !== 4 || !/busy/.test(busyMsg) || !models.includes('gemini-flash-lite-latest')) throw new Error(`busy path wrong: ${calls} ${busyMsg} ${models}`);
  console.log('gemini busy path ok:', models.join(' -> '));
  process.env.GEMINI_API_KEY = '';
  const none = await judgeTeams(entries, DEFAULT_SETTINGS);
  if (none.judge !== 'offline') throw new Error('no key should be offline');
  // wicketkeeper + venue fit
  for (const e of entries) {
    if (!e.lineup.wk || !e.lineup.xi.includes(e.lineup.wk)) throw new Error('auto lineup has no WK for ' + e.team.code);
    let threw = false;
    try { validateLineup({ ...e.lineup, wk: null }, e.squad, DEFAULT_SETTINGS, true); } catch { threw = true; }
    if (!threw) throw new Error('submit without WK should fail');
  }
  const bj = (await builtinJudge(entries)).result;
  for (const t of bj.teams) {
    if (typeof t.conditions !== 'number' || !t.venueNote) throw new Error('builtin missing venue fit ' + JSON.stringify(t));
    console.log(`  ${t.team} pitches ${t.conditions}/10: ${t.venueNote}`);
  }
  if (!/Chepauk/.test(buildPrompt(entries, DEFAULT_SETTINGS)) || !/"conditions"/.test(buildPrompt(entries, DEFAULT_SETTINGS))) throw new Error('prompt lacks venues');
  console.log(buildPrompt(entries, DEFAULT_SETTINGS).split('\n').slice(14, 34).join('\n'));
  console.log('\nJUDGE TESTS OK  (model:', captured.model + ')');
})().catch((e) => { console.error(e); process.exit(1); });
