// Seasons: 10 games each, every game counts, 10/6/4/3/2/1 points, awards, old games included.
// Also checks the three highlight cards a finished game gets.
const path = require('node:path');
const os = require('node:os');
process.env.DB_PATH = path.join(os.tmpdir(), `ipl-seasons-${Date.now()}.db`);
process.env.AUTO_BOT = '0';
const S = require('../src/game/seasons');
const { PLAYERS } = require('../src/data/players');
const { Room } = require('../src/game/room');

const assert = (c, m) => { if (!c) { console.error('ASSERT FAILED:', m); process.exit(1); } };
const members = [
  { uid: 'u1', handle: 'kush', name: 'Kush' }, { uid: 'u2', handle: 'ravi', name: 'Ravi' },
  { uid: 'u3', handle: 'krish', name: 'Krishna' }, { uid: 'u4', handle: 'sai', name: 'Sai' },
];
const rows = [];
const summaries = [];
let ts = 1_700_000_000_000;
// 23 games in room GRP001. Ravi wins most; Sai only plays odd games; game 15 has only Kush (solo, should not count)
for (let g = 1; g <= 23; g++) {
  ts += 3600_000;
  const order = g % 3 === 0 ? ['u1', 'u2', 'u3', 'u4'] : ['u2', 'u1', 'u3', 'u4'];
  const players = g === 15 ? ['u1'] : order.filter((u) => u !== 'u4' || g % 2);
  players.forEach((uid, i) => rows.push({
    uid, room_code: g === 15 ? 'SOLO01' : 'GRP001', game_no: g, ts, team: ['MI', 'RCB', 'CSK', 'KKR'][i], rank: i + 1, of_teams: 5,
    points: 90 - i * 5, champion: i === 0 ? 1 : 0, oracles: uid === 'u1' ? 2 : 1, mission: uid === 'u3' ? 1 : 0,
    mega_score: 80 - i, final_score: uid === 'u3' ? 99 : 80 - i, best_buy: `Player ${g}${uid} (₹${g} Cr)`, best_buy_price: uid === 'u1' && g === 7 ? 2100 : 500 + g,
  }));
  // games 18+ were played after seasons shipped: they carry a summary
  if (g >= 18) summaries.push({ room_code: 'GRP001', game_no: g, group_code: 'WKND01', spend: 40000, sold: 180, wars: 3, trades: 2,
    highlights_json: JSON.stringify({ steal: { player: 'Abishek Porel', team: 'CSK', price: 30 + g, ownerUid: 'u3' } }) });
}
// a game after seasons shipped but outside the group room: has a summary without the group code
ts += 3600_000;
for (const uid of ['u1', 'u2']) rows.push({ uid, room_code: 'OTHER1', game_no: 1, ts, team: 'MI', rank: uid === 'u1' ? 1 : 2, of_teams: 2, points: 50, champion: uid === 'u1' ? 1 : 0, oracles: 0, mission: null, mega_score: 50, final_score: null, best_buy: null, best_buy_price: null });
summaries.push({ room_code: 'OTHER1', game_no: 1, group_code: null, spend: 1, sold: 1, wars: 0, trades: 0, highlights_json: null });

const seasons = S.buildSeasons({ code: 'WKND01', roomCode: 'GRP001', members, rows, summaries });
assert(seasons.length === 3, 'three seasons: ' + seasons.map((s) => s.games));
assert(seasons[0].games === 10 && seasons[0].complete && seasons[1].games === 10 && seasons[2].games === 2 && !seasons[2].complete, '10 + 10 + 2 (solo and outside games left out)');
const s1 = seasons[0];
const ravi = s1.rows.find((r) => r.name === 'Ravi');
// 5-team games: 1st 10, 2nd 9, 3rd 7, 4th 4, last 1. Ravi: 1st in 7 games, 2nd in 3 = 97
assert(ravi.points === 97 && s1.rows[0].name === 'Ravi', 'Ravi tops season 1 with 97: ' + ravi.points);
assert(s1.rows.find((r) => r.name === 'Kush').points === 3 * 10 + 7 * 9, 'Kush 93');
assert(s1.rows.find((r) => r.name === 'Krishna').points === 70 && s1.rows.find((r) => r.name === 'Sai').points === 20, 'Krishna 70, Sai 20');
const sv1 = S.seasonView(seasons, 'u3').past.find((p) => p.no === 1).rows.find((r) => r.name === 'Krishna');
assert(sv1.missionsDone === 10 && sv1.missions === 10 && sv1.guessing === 10, 'missions and guessing columns: ' + JSON.stringify(sv1));
assert(S.placePoints(1, 10) === 10 && S.placePoints(2, 10) === 9 && S.placePoints(3, 10) === 7 && S.placePoints(10, 10) === 1 && S.placePoints(4, 4) === 1 && S.placePoints(3, 6) === 7 && S.placePoints(5, 6) === 3, 'scale');
assert(s1.rows.find((r) => r.name === 'Sai').played === 5, 'Sai played 5');
assert(s1.awards.champion.name === 'Ravi' && s1.awards.runnerUp.name === 'Kush', 'champion and runner-up');
assert(s1.awards.orangeCap.name === 'Krishna', 'orange cap: best judge scores');
assert(s1.awards.purpleCap.name === 'Kush', 'purple cap: most guessing points');
assert(s1.awards.missionMaster.name === 'Krishna' && s1.awards.missionMaster.done === 10, 'mission master');
assert(s1.awards.biggestBuy.name === 'Kush' && s1.awards.biggestBuy.price === 2100, 'biggest buy');
assert(s1.awards.everPresent.join() === 'Ravi,Kush,Krishna', 'ever-present: ' + s1.awards.everPresent);
assert(s1.awards.steal === null, 'no steal for games without highlights');
assert(s1.stats.spend === undefined, 'no spend totals when older games have no summary');
const s3 = seasons[2];
assert(s3.awards.steal.name === 'Krishna' && s3.awards.steal.price === 52, 'steal from the summaries: ' + JSON.stringify(s3.awards.steal));
assert(s3.stats.spend === 80000 && s3.stats.trades === 4, 'season totals when every game has a summary');
assert(s3.rows.every((r) => r.move !== undefined), 'rank moves in the latest season');

const view = S.seasonView(seasons, 'u1');
assert(view.current.no === 3 && view.current.games === 2 && view.past.length === 2 && view.past[0].no === 2, 'view: season 3 in progress, 2 past');
assert(view.seasonsWon.ravi === 2 && !view.seasonsWon.kush, 'seasons won: ' + JSON.stringify(view.seasonsWon));
assert(view.current.rows.find((r) => r.me).name === 'Kush', 'me flag');
const w = S.wrappedFor(s1, 'u1');
assert(w.me.rank === 2 && w.me.played === 10 && w.me.favTeam.team === 'RCB' && w.me.biggest.price === 2100, 'personal slide data: ' + JSON.stringify(w.me));

// a group that just finished a season: the next game starts season 2 at 0
const ten = S.buildSeasons({ code: 'WKND01', roomCode: 'GRP001', members, rows: rows.filter((r) => r.game_no <= 10 && r.room_code === 'GRP001'), summaries: [] });
assert(ten.length === 2 && ten[0].complete && ten[1].games === 0, 'exactly 10 games: season 2 starts empty');

// highlights on a finished game
const catalog = new Map(PLAYERS.map((p) => [p.id, p]));
const room = new Room({ code: 'HL0001', hostId: 'h', catalog, emit: () => {} });
room.join('h', 'Kush', 's1', 'CSK');
room.pickTeam('h', 'CSK');
const by = (n) => PLAYERS.find((p) => p.name === n);
const buy = (name, team, price, bidders, bids) => {
  const p = by(name);
  room.sold[p.id] = { team, price };
  (room.buys[team] = room.buys[team] || []).push({ id: p.id, price, stage: 'mega', set: 'X', bidders, bids });
};
buy('Jasprit Bumrah', 'MI', 1850, ['MI', 'CSK', 'RCB', 'KKR', 'SRH'], 23);
buy('Abishek Porel', 'CSK', 30, ['CSK'], 1);
buy('Venkatesh Iyer', 'KKR', 1600, ['KKR', 'RCB'], 8);
buy('Kuldeep Yadav', 'CSK', 900, ['CSK', 'MI', 'DC'], 9);
room.result = { teams: [
  { team: 'CSK', bestBuy: 'Abishek Porel at ₹30 L is a steal', worstBuy: 'Kuldeep at 9 Cr' },
  { team: 'KKR', bestBuy: '', worstBuy: 'Venkatesh Iyer for 16 Cr was too much' },
] };
const h = room.highlights();
assert(h.war.player === 'Jasprit Bumrah' && h.war.teams === 5 && h.war.bids === 23, 'bidding war');
assert(h.steal.player === 'Abishek Porel' && h.steal.price === 30 && h.steal.ownerUid === 'h', 'steal of the night');
assert(h.overpay.player === 'Venkatesh Iyer' && h.overpay.price === 1600, 'worst overpay (surname match works too)');
const sum = room.gameSummary();
assert(sum.spend === 1850 + 30 + 1600 + 900 && sum.sold === 4 && sum.wars === 2, 'game summary totals');
// crests: unique while any are free, locked until the season they were picked in ends
const C = require('../src/game/crests');
const picks = [{ uid: 'a', crest: 'yorker', season: 1 }, { uid: 'b', crest: 'seam', season: 1 }];
assert(C.checkPick({ picks, uid: 'c', crest: 'yorker', liveSeason: 1 }).error.includes('taken'), 'taken crest refused');
assert(C.checkPick({ picks, uid: 'c', crest: 'duck', liveSeason: 1 }).ok, 'free crest ok');
assert(C.checkPick({ picks, uid: 'a', crest: 'duck', liveSeason: 1 }).error.includes('locked until season 1'), 'locked during its season');
assert(C.checkPick({ picks, uid: 'a', crest: 'duck', liveSeason: 2 }).ok, 'free to change once the season ends');
assert(C.checkPick({ picks, uid: 'a', crest: 'nope', liveSeason: 2 }).error, 'unknown crest refused');
const full = C.CRESTS.map((c, i) => ({ uid: 'm' + i, crest: c, season: 1 }));
assert(C.checkPick({ picks: full, uid: 'new', crest: 'yorker', liveSeason: 1 }).ok, 'all 10 taken: sharing allowed');
assert(C.crestState({ crest: 'seam', season: 1 }, 1).locked && !C.crestState({ crest: 'seam', season: 1 }, 2).locked, 'crest state');
const wr = S.wrappedFor(s1, 'u1', { u1: 'duck', u2: 'seam' });
assert(wr.me.crest === 'duck' && wr.crests.Ravi === 'seam' && wr.table.find((r) => r.name === 'Ravi').crest === 'seam', 'crests in wrapped');
console.log('SEASONS OK');
process.exit(0);
