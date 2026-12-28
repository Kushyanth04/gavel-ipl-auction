// Group seasons: every 10 games a group plays make a season. Built from the per-player history
// lines (game_history) and the per-game summaries (game_summaries), so it works for games played
// before seasons existed too.
//
// Which games count for a group:
//   - a game with a summary (played after seasons shipped) counts if it was played in the group's room
//   - an older game without one counts if it was in the group's current room, or 2+ members played it

const SEASON_GAMES = 10;
// Season points for a finish: 1st 10, 2nd 9, last 1, and the places in between spread evenly from
// 7 down to 1, so the gaps are wider in smaller games. With 10 teams: 10, 9, 7, 6, 5, 4, 3, 2, 1, 1.
// Tied teams already share the higher rank in the history lines.
function placePoints(rank, teams) {
  const n = Math.max(1, Number(teams) || 1);
  const r = Math.min(Math.max(1, Number(rank) || 1), n);
  if (r === 1) return 10;
  if (r === n) return 1;
  if (r === 2) return 9;
  const step = Math.max(1, 6 / (n - 3));
  return Math.max(1, Math.round(7 - (r - 3) * step));
}
const num = (x) => (x == null ? null : Number(x));

function groupGames({ code, roomCode, members, rows, summaries }) {
  const memberSet = new Set(members.map((m) => m.uid));
  const sumBy = new Map(summaries.map((s) => [`${s.room_code}|${s.game_no}`, s]));
  const games = new Map();
  for (const r of rows) {
    if (!memberSet.has(r.uid)) continue;
    const key = `${r.room_code}|${r.game_no}`;
    let g = games.get(key);
    if (!g) games.set(key, (g = { key, roomCode: r.room_code, ts: Number(r.ts), lines: [] }));
    g.ts = Math.min(g.ts, Number(r.ts));
    g.lines.push(r);
  }
  return [...games.values()]
    .map((g) => ({ ...g, summary: sumBy.get(g.key) || null }))
    .filter((g) => (g.summary
      ? g.summary.group_code === code
      : (roomCode && g.roomCode === roomCode) || new Set(g.lines.map((l) => l.uid)).size >= 2))
    .sort((a, b) => a.ts - b.ts);
}

function highlightsOf(g) {
  if (!g.summary?.highlights_json) return null;
  try { return JSON.parse(g.summary.highlights_json); } catch { return null; }
}

// Standings for a list of games
function table(games, members) {
  const by = new Map();
  const nameOf = new Map(members.map((m) => [m.uid, m]));
  games.forEach((g, gi) => {
    for (const l of g.lines) {
      const m = nameOf.get(l.uid);
      if (!m) continue;
      let r = by.get(l.uid);
      if (!r) {
        by.set(l.uid, (r = {
          uid: l.uid, handle: m.handle, name: m.name, played: 0, wins: 0, top3: 0, points: 0,
          orange: 0, purple: 0, missionsDone: 0, missions: 0, biggest: null, teams: {}, best: null, finishes: [],
        }));
      }
      const rank = Number(l.rank);
      const pts = placePoints(rank, l.of_teams);
      r.played++;
      r.points += pts;
      if (Number(l.champion)) r.wins++;
      if (rank <= 3) r.top3++;
      r.orange += num(l.final_score) ?? num(l.mega_score) ?? 0;
      r.purple += Number(l.oracles) || 0;
      if (l.mission != null) { r.missions++; if (Number(l.mission)) r.missionsDone++; }
      const bp = num(l.best_buy_price);
      if (bp != null && (!r.biggest || bp > r.biggest.price)) r.biggest = { text: l.best_buy, price: bp, game: gi + 1 };
      r.teams[l.team] = (r.teams[l.team] || 0) + 1;
      const gp = Number(l.points) || 0;
      if (!r.best || gp > r.best.points) r.best = { points: gp, game: gi + 1 };
      r.finishes.push(rank);
    }
  });
  return [...by.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || b.top3 - a.top3 || a.name.localeCompare(b.name));
}

const topBy = (rows, key, min = 1) => {
  const best = [...rows].sort((a, b) => b[key] - a[key] || b.points - a.points)[0];
  return best && best[key] >= min ? best : null;
};

function seasonFrom(no, games, members) {
  const rows = table(games, members);
  const complete = games.length === SEASON_GAMES;
  const hl = games.map(highlightsOf);
  const memberName = new Map(members.map((m) => [m.uid, m.name]));
  // steal of the season: the cheapest of the judge's best-buy picks, for a group member
  let steal = null;
  hl.forEach((h, i) => {
    const s = h?.steal;
    if (!s || !memberName.has(s.ownerUid)) return;
    if (!steal || s.price < steal.price) steal = { ...s, owner: memberName.get(s.ownerUid), game: i + 1 };
  });
  const biggestRow = [...rows].filter((r) => r.biggest).sort((a, b) => b.biggest.price - a.biggest.price)[0];
  const awards = {
    champion: rows[0] ? { name: rows[0].name, points: rows[0].points, wins: rows[0].wins, by: rows[1] ? rows[0].points - rows[1].points : null } : null,
    runnerUp: rows[1] ? { name: rows[1].name, points: rows[1].points } : null,
    orangeCap: (() => { const r = topBy(rows, 'orange'); if (!r) return null; const next = rows.filter((x) => x !== r).sort((a, b) => b.orange - a.orange)[0]; return { name: r.name, score: r.orange, by: next ? r.orange - next.orange : null }; })(),
    purpleCap: (() => { const r = topBy(rows, 'purple'); return r ? { name: r.name, points: r.purple } : null; })(),
    missionMaster: (() => { const r = topBy(rows, 'missionsDone'); return r ? { name: r.name, done: r.missionsDone, of: r.missions } : null; })(),
    steal: steal ? { name: steal.owner, player: steal.player, price: steal.price, team: steal.team, game: steal.game } : null,
    biggestBuy: biggestRow ? { name: biggestRow.name, text: biggestRow.biggest.text, price: biggestRow.biggest.price } : null,
    everPresent: complete ? rows.filter((r) => r.played === SEASON_GAMES).map((r) => r.name) : [],
  };
  // season numbers only when every game has a summary (older games don't have them)
  const sums = games.map((g) => g.summary);
  const stats = { games: games.length, friends: rows.length };
  if (sums.length && sums.every(Boolean)) {
    stats.spend = sums.reduce((a, s) => a + (Number(s.spend) || 0), 0);
    stats.sold = sums.reduce((a, s) => a + (Number(s.sold) || 0), 0);
    stats.wars = sums.reduce((a, s) => a + (Number(s.wars) || 0), 0);
    stats.trades = sums.reduce((a, s) => a + (Number(s.trades) || 0), 0);
  }
  return { no, games: games.length, of: SEASON_GAMES, complete, startedAt: games[0]?.ts || null, endedAt: complete ? games[games.length - 1].ts : null, rows, awards, stats };
}

// All seasons of a group, oldest first. The last one is the season in progress (it can have 0 games).
function buildSeasons(input) {
  const games = groupGames(input);
  const seasons = [];
  for (let i = 0; i < games.length; i += SEASON_GAMES) seasons.push(seasonFrom(seasons.length + 1, games.slice(i, i + SEASON_GAMES), input.members));
  if (!seasons.length || seasons[seasons.length - 1].complete) seasons.push(seasonFrom(seasons.length + 1, [], input.members));
  // rank moves in the latest season with games, caused by its latest game
  const latest = seasons.filter((s) => s.games).slice(-1)[0];
  if (latest && latest.games > 1) {
    const start = (latest.no - 1) * SEASON_GAMES;
    const before = table(games.slice(start, start + latest.games - 1), input.members);
    const prev = new Map(before.map((r, i) => [r.uid, i + 1]));
    latest.rows.forEach((r, i) => { r.move = prev.has(r.uid) ? prev.get(r.uid) - (i + 1) : null; });
  }
  return seasons;
}

const publicRow = (r, uid) => ({
  name: r.name, handle: r.handle, played: r.played, wins: r.wins, top3: r.top3, points: r.points,
  missionsDone: r.missionsDone, missions: r.missions, guessing: r.purple, move: r.move ?? null, me: r.uid === uid,
});

// What the Groups screen needs: the season in progress (or the one just finished), past seasons
function seasonView(seasons, uid) {
  const latest = seasons.filter((s) => s.games).slice(-1)[0] || seasons[seasons.length - 1];
  const live = seasons[seasons.length - 1];
  const mine = (s) => { const i = s.rows.findIndex((r) => r.uid === uid); return i < 0 ? null : { rank: i + 1, points: s.rows[i].points }; };
  return {
    current: { no: live.no, games: live.games, of: SEASON_GAMES, rows: live.rows.map((r) => publicRow(r, uid)), me: mine(live) },
    latest: { no: latest.no, games: latest.games, complete: latest.complete, rows: latest.rows.map((r) => publicRow(r, uid)), me: mine(latest), champion: latest.complete ? latest.awards.champion?.name || null : null },
    past: seasons.filter((s) => s.complete).map((s) => ({ no: s.no, champion: s.awards.champion?.name || null, endedAt: s.endedAt, rows: s.rows.map((r) => publicRow(r, uid)) })).reverse(),
    seasonsWon: seasons.filter((s) => s.complete && s.rows[0]).reduce((m, s) => ({ ...m, [s.rows[0].handle]: (m[s.rows[0].handle] || 0) + 1 }), {}),
  };
}

// Everything the season wrapped slides need, personalised for the player watching
function wrappedFor(season, uid, crestByUid = {}) {
  if (!season) return null;
  const i = season.rows.findIndex((r) => r.uid === uid);
  const r = season.rows[i];
  const fav = r ? Object.entries(r.teams).sort((a, b) => b[1] - a[1])[0] : null;
  // crests by display name, for the award slides (names come from the same rows)
  const crestByName = Object.fromEntries(season.rows.filter((x) => crestByUid[x.uid]).map((x) => [x.name, crestByUid[x.uid]]));
  return {
    no: season.no, games: season.games, complete: season.complete, stats: season.stats, awards: season.awards, crests: crestByName,
    table: season.rows.map((x) => ({ ...publicRow(x, uid), crest: crestByUid[x.uid] || null })),
    me: r ? {
      name: r.name, crest: crestByUid[r.uid] || null, rank: i + 1, of: season.rows.length, played: r.played, wins: r.wins, top3: r.top3, points: r.points,
      best: r.best, favTeam: fav ? { team: fav[0], times: fav[1] } : null, biggest: r.biggest,
    } : null,
  };
}

module.exports = { SEASON_GAMES, placePoints, buildSeasons, seasonView, wrappedFor, groupGames };
