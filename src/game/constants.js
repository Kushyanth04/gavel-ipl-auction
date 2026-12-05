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

const DEFAULT_SETTINGS = {
  purse: 12000,          // lakhs (120 Cr)
  maxSquad: 25,
  minSquad: 18,          // advisory, shown in UI and given to the judge
  maxOverseas: 8,
  openTimer: 5,          // seconds a player stays up if nobody bids
  bidTimer: 6,           // seconds after a bid when only one team is bidding
  warBonus: 2,           // extra seconds per additional team in a bidding war (max 3 extra teams)
  gap: 3,                // break between players (seconds)
  poolSize: 'full',      // quick | standard | full
  uncappedSets: true,    // uncapped sets come after all capped ones; off leaves them out
  shuffleSets: true,
  maxOverseasXI: 4,
};

const SETTING_LIMITS = {
  purse: [2000, 20000],
  maxSquad: [11, 30],
  minSquad: [11, 25],
  maxOverseas: [0, 11],
  openTimer: [3, 30],
  bidTimer: [3, 30],
  warBonus: [0, 10],
  gap: [1, 10],
  maxOverseasXI: [0, 11],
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

function fmtLakhs(l) {
  if (l >= 100) {
    const cr = l / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/0$/, '')} Cr`;
  }
  return `₹${l} L`;
}

// Two-season campaign in one room: points per verdict by rank, then retention + RTM before season 2
const CAMPAIGN = {
  seasons: 2,
  points: [10, 7, 5, 4, 3, 2, 1],
  retainMin: 2,
  retainMax: 4,
  slabs: [1800, 1400, 1100, 800], // lakhs, 1st..4th capped retention
  uncappedRetain: 400,
  rtmTotal: 6,                    // RTM cards = 6 - players retained
  rtmSecs: 10,
};

module.exports = { TEAMS, TEAM_CODES, DEFAULT_SETTINGS, SETTING_LIMITS, POOL_SIZES, CAMPAIGN, increment, nextBid, fmtLakhs };
