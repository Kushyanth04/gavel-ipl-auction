const TEAMS = [
  { code: 'CSK', name: 'Chennai Super Kings', color: '#F9CD05', text: '#1c1c1c' },
  { code: 'MI', name: 'Mumbai Indians', color: '#004BA0', text: '#ffffff' },
  { code: 'RCB', name: 'Royal Challengers Bengaluru', color: '#D1171B', text: '#ffffff' },
  { code: 'KKR', name: 'Kolkata Knight Riders', color: '#3A225D', text: '#F2C14E' },
  { code: 'SRH', name: 'Sunrisers Hyderabad', color: '#F26522', text: '#111111' },
  { code: 'RR', name: 'Rajasthan Royals', color: '#EA1A85', text: '#ffffff' },
  { code: 'DC', name: 'Delhi Capitals', color: '#17449B', text: '#ffffff' },
  { code: 'PBKS', name: 'Punjab Kings', color: '#DD1F2D', text: '#ffffff' },
  { code: 'GT', name: 'Gujarat Titans', color: '#1B2133', text: '#D9B56C' },
  { code: 'LSG', name: 'Lucknow Super Giants', color: '#00A0E3', text: '#ffffff' },
];
const TEAM_CODES = TEAMS.map((t) => t.code);

// Real IPL rules. Fixed for every room so the judge prompt and the game always agree.
const FIXED_RULES = {
  purse: 12000,          // lakhs (120 Cr)
  maxSquad: 25,
  minSquad: 18,          // a target, not a block: short squads lose bench depth with the judge
  maxOverseas: 8,
  maxOverseasXI: 4,
};

const DEFAULT_SETTINGS = {
  ...FIXED_RULES,
  openTimer: 5,          // seconds a player stays up if nobody bids
  bidTimer: 6,           // seconds after a bid when only one team is bidding
  warBonus: 2,           // extra seconds per additional team in a bidding war (max 3 extra teams)
  gap: 3,                // break between players (seconds)
  poolSize: 'full',      // quick | standard | full
  uncappedSets: true,    // uncapped sets come after all capped ones; off leaves them out
  shuffleSets: true,
  mystery: true,         // one hidden player per set (not the marquee)
};

// What the host can still change: the pace of the auction
const SETTING_LIMITS = {
  openTimer: [3, 30],
  bidTimer: [3, 30],
  warBonus: [0, 10],
  gap: [1, 10],
};

// How many capped / uncapped players each pool size uses (full = everyone)
const POOL_SIZES = {
  quick: { capped: 90, uncapped: 30 },
  standard: { capped: 170, uncapped: 80 },
  full: null,
};

// Official-style IPL increments (lakhs)
function increment(current) {
  if (current < 100) return 5;
  if (current < 200) return 10;
  if (current < 300) return 20;
  return 25;
}

function nextBid(current, basePrice) {
  if (current == null) return basePrice;
  return current + increment(current);
}

// Points for one verdict: 10 for the top score, minus 1 per 3 points behind, never below 1.
// Rounded to the nearest half point.
function gapPoints(score, top) {
  const raw = CAMPAIGN.topPoints - (top - score) / CAMPAIGN.gapPerPoint;
  return Math.max(CAMPAIGN.minPoints, Math.round(raw * 2) / 2);
}

function fmtLakhs(l) {
  if (l >= 100) {
    const cr = l / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/0$/, '')} Cr`;
  }
  return `₹${l} L`;
}

// Room table + Right to Match in the mini auction
const CAMPAIGN = {
  // per verdict: the top team gets 10, everyone else loses 1 per 3 judge points behind (min 1)
  topPoints: 10,
  gapPerPoint: 3,
  minPoints: 1,
  missionPoints: 2,               // completed secret mission
  oraclePoints: 1,                // best guesser of a round (ties all get it)
  rtmCards: 2,                    // max RTM cards per team in the mini auction (only if you released someone)
  rtmSecs: 10,
};

module.exports = { TEAMS, TEAM_CODES, FIXED_RULES, DEFAULT_SETTINGS, SETTING_LIMITS, POOL_SIZES, CAMPAIGN, increment, nextBid, fmtLakhs, gapPoints };
