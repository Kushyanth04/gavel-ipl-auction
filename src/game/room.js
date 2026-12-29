const { TEAMS, TEAM_CODES, FIXED_RULES, DEFAULT_SETTINGS, SETTING_LIMITS, POOL_SIZES, CAMPAIGN, nextBid, fmtLakhs, gapPoints } = require('./constants');
const quiz = require('./quiz');
const { computeAwards, fairPrice } = require('./awards');
const missions = require('./missions');
const bots = require('./bots');
const { buildQueue } = require('./sets');
const { validateLineup, autoLineup } = require('./lineup');
const store = require('../db');
const BOT_PACE = Number(process.env.BOT_PACE || 1); // <1 makes bots act faster (tests)
const AUTO_BOT = process.env.AUTO_BOT !== '0'; // small rooms get a bot, mid-size rooms vote on one
const BOT_VOTE_MS = Number(process.env.BOT_VOTE_MS || 15000);
const MINI_COUNTDOWN_MS = Number(process.env.MINI_COUNTDOWN_MS || 3000);
const HOST_CLAIM_MS = 30000; // host offline this long -> anyone can take over
const HOST_AUTO_MS = 60000; // ...and after this long it hands over by itself
const HOST_CLAIM_JUDGING_MS = 10 * 60000; // ...but while the host is away fetching the AI verdict, wait much longer

const MAX_CHAT = 80;
const MAX_LOG = 400;
const XI_RESERVE_PRICE = 30; // lakhs reserved per empty XI slot so nobody ends up unable to field 11

class GameError extends Error {}

// The squad player a judge line is about: full name first, else a surname only one player has
function findNamed(text, squad) {
  const low = ` ${String(text || '').toLowerCase()} `;
  if (!low.trim()) return null;
  const full = squad.filter((p) => low.includes(p.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
  if (full) return full;
  const sur = (p) => p.name.split(' ').slice(-1)[0].toLowerCase().replace(/[^a-z]/g, '');
  const counts = new Map();
  for (const p of squad) counts.set(sur(p), (counts.get(sur(p)) || 0) + 1);
  return squad.find((p) => sur(p).length >= 4 && counts.get(sur(p)) === 1 && new RegExp(`[^a-z]${sur(p)}[^a-z]`).test(low)) || null;
}

class Room {
  constructor({ code, hostId, catalog, emit }) {
    this.code = code;
    this.hostId = hostId;
    this.catalog = catalog; // Map id -> player
    this.emit = emit;       // (room) => void, pushes state to clients
    this.takeovers = [];    // late joiners asking the host to take over a bot's team
    this.fx = () => {};     // (room, event) => void, sound/animation events
    this.createdAt = Date.now();
    this.status = 'lobby'; // lobby | auction | building | judging | results
    this.settings = { ...DEFAULT_SETTINGS };
    this.members = new Map(); // userId -> { userId, name, team, isHost, joinedAt, sockets:Set }
    this.queue = [];          // [{ id, set }]
    this.totalInPool = 0;
    this.current = null;      // see startPlayer()
    this.sold = {};           // playerId -> { team, price, ts }
    this.unsold = [];         // playerIds
    this.wishlists = {};      // team -> [playerId]
    this.done = {};           // team -> true when satisfied
    this.paused = false;
    this.held = null;         // 'exhausted' | 'allDone' | null
    this.round = 'main';
    this.log = [];            // [{ type, id, team, price, ts }]
    this.chat = [];
    this.lineups = {};        // team -> { xi, impact, captain, vc, wk, submitted }
    this.result = null;
    this.judgeError = null;
    // post-mega flow
    this.gameNo = 1;
    this.stage = 'mega';      // mega | mini
    this.megaResult = null;
    this.votes = {};          // team -> true/false (trade window vote)
    this.cash = {};           // team -> lakhs adjustment from cash in trades
    this.released = [];       // playerIds released in the trade window
    this.releasedFrom = {};   // playerId -> { team, price }
    this.offers = [];         // trade offers
    this.tradeReady = {};     // team -> true
    this.final = false;       // no more rounds; host can restart or end
    this.ended = false;
    this.history = [];        // past games [{ gameNo, winner, ts }]
    this.clockMarks = [];     // [{ status, stage, at }] when each stage of this game began
    // room table: points from every verdict, carried across games in this room
    this.points = {};         // team -> points
    this.pointsLog = [];      // [{ label, rows: [{ team, rank, pts, score }] }]
    this.rtmCards = {};       // team -> RTM cards left for the mini auction
    this.quiz = null;         // guessing game while the verdict is fetched: { qids, picks: { userId: { qid: team } } }
    this.oracles = {};        // userId -> Oracle badges won in this room
    this.trophies = {};       // userId -> games won (game champion) in this room
    // secret missions (one per human team per game) and what each team bought this game
    this.missions = {};       // team -> mission id
    this.buys = {};           // team -> [{ id, price, set, bidders, clutch }]
    this.megaPurseLeft = {};  // team -> purse left when the mega auction ended
    this.missionsScored = false;
    this.missionPts = {};     // team -> mission points, carried across games like the room table
    this.oraclePts = {};      // team -> Oracle points, carried across games
    this.gameBonus = { mission: {}, oracle: {} }; // this game's bonus points, for the game champion
    this.maxSale = 0;         // for the commentator's "record buy"
    this.commentFlags = {};
    this._rtmTimer = null;
    this._offerSeq = 1;
    this._timer = null;
    this._gapTimer = null;
    this._saveTimer = null;
    this._token = 0;
    this._hostTimer = null;
  }

  // ---------- helpers ----------
  get claimedTeams() {
    return [...this.members.values()].filter((m) => m.team).map((m) => m.team);
  }
  memberOf(userId) {
    const m = this.members.get(userId);
    if (!m) throw new GameError('You are not in this room.');
    return m;
  }
  teamOf(userId) {
    const m = this.memberOf(userId);
    if (!m.team) throw new GameError('Pick a team first.');
    return m.team;
  }
  requireHost(userId) {
    if (userId !== this.hostId) throw new GameError('Only the host can do that.');
  }
  squad(team) {
    return Object.entries(this.sold)
      .filter(([, s]) => s.team === team)
      .map(([id, s]) => ({ id: Number(id), price: s.price, ...(s.retained ? { retained: true } : {}) }));
  }
  teamStats(team) {
    const sq = this.squad(team);
    const spent = sq.reduce((a, s) => a + s.price, 0);
    const overseas = sq.filter((s) => this.catalog.get(s.id).overseas).length;
    const cash = this.cash[team] || 0;
    return { count: sq.length, spent, cash, purseLeft: this.settings.purse - spent + cash, overseas };
  }
  canAfford(team, amount, player) {
    const st = this.teamStats(team);
    if (st.count >= this.settings.maxSquad) return 'Squad is full.';
    if (player.overseas && st.overseas >= this.settings.maxOverseas) return 'Overseas limit reached.';
    if (amount > st.purseLeft) return 'Not enough purse.';
    const slotsToFill = Math.max(0, 11 - (st.count + 1));
    if (st.purseLeft - amount < slotsToFill * XI_RESERVE_PRICE) {
      return `Keep ${fmtLakhs(slotsToFill * XI_RESERVE_PRICE)} to fill your XI.`;
    }
    return null;
  }
  minNextBid() {
    const c = this.current;
    return nextBid(c.bid ? c.bid.amount : null, this.catalog.get(c.id).basePrice);
  }
  eligibleTeams() {
    if (!this.current) return [];
    const p = this.catalog.get(this.current.id);
    const min = this.minNextBid();
    return this.claimedTeams.filter((t) => !this.done[t] && (this.current.bid?.team === t || !this.canAfford(t, min, p)));
  }

  // ---------- computer owners (bots) ----------
  get humanTeams() {
    return this.claimedTeams.filter((t) => !this.botOf(t));
  }
  botOf(team) {
    for (const m of this.members.values()) if (m.bot && m.team === team) return m;
    return null;
  }
  // In the lobby, or during the auction as a seat a late friend can take over (it starts with a full purse)
  addBot(userId) {
    this.requireHost(userId);
    if (!['lobby', 'auction'].includes(this.status)) throw new GameError('Bots can join in the lobby or during the auction.');
    const m = this.spawnBot(this.status === 'auction' ? 'mid-auction, a seat a late friend can take over' : null);
    if (this.status === 'auction') this.wishlists[m.team] = this.wishlists[m.team] || [];
    this.touch();
  }

  // ---------- late joiners take over a bot's team (host approves) ----------
  requestTakeover(userId, team) {
    const me = this.memberOf(userId);
    if (me.bot) throw new GameError('Bots cannot do that.');
    if (me.team) throw new GameError('You already have a team.');
    if (!['auction', 'trading', 'building'].includes(this.status)) {
      throw new GameError(this.status === 'lobby' ? 'Just pick a free team in the lobby.' : 'Too late in this game. You can play the next one.');
    }
    const bot = this.botOf(team);
    if (!bot) throw new GameError('That team isn\'t a bot.');
    this.takeovers = this.takeovers.filter((r) => r.userId !== userId);
    this.takeovers.push({ userId, name: me.name, team, at: Date.now() });
    this.addChat(null, `${me.name} asked to take over ${team} from ${bot.name}. Host decides.`);
    this.touch();
  }
  cancelTakeover(userId) {
    this.takeovers = this.takeovers.filter((r) => r.userId !== userId);
    this.touch();
  }
  answerTakeover(hostId, requesterId, allow) {
    this.requireHost(hostId);
    const req = this.takeovers.find((r) => r.userId === requesterId);
    if (!req) throw new GameError('That request is gone.');
    this.takeovers = this.takeovers.filter((r) => r !== req);
    const who = this.members.get(req.userId);
    const bot = this.botOf(req.team);
    if (!allow || !who || who.team || !bot || !['auction', 'trading', 'building'].includes(this.status)) {
      if (who && !allow) this.addChat(null, `Host kept ${bot?.name || 'the bot'} on ${req.team}. ${who.name} is watching this game.`);
      this.touch();
      return;
    }
    // the person steps into the bot's seat: same squad, same purse, same lineup
    this.members.delete(bot.userId);
    who.team = req.team;
    this.takeovers = this.takeovers.filter((r) => r.team !== req.team);
    if (this.current?.botMax) delete this.current.botMax[req.team];
    this.done[req.team] = false;
    if (this.status === 'auction' && !this.final && !this.missions[req.team] && Object.keys(this.missions).length) {
      Object.assign(this.missions, missions.assignMissions([req.team], this.claimedTeams.length));
    }
    this.addChat(null, `🎉 ${who.name} took over ${req.team} from ${bot.name}, with its squad and purse.`);
    store.saveMember(this.code, who);
    if (this.status === 'auction') setTimeout(() => this.botsThink(), 0);
    this.touch();
  }
  spawnBot(why = null) {
    const existing = [...this.members.values()].filter((m) => m.bot);
    if (existing.length >= bots.MAX_BOTS) throw new GameError(`Max ${bots.MAX_BOTS} bots per room.`);
    const free = TEAM_CODES.filter((t) => ![...this.members.values()].some((m) => m.team === t));
    if (!free.length) throw new GameError('No franchises left for a bot.');
    const usedNames = new Set(existing.map((m) => m.name));
    const name = `🤖 ${bots.BOT_NAMES.find((n) => !usedNames.has(`🤖 ${n}`)) || `Bot ${existing.length + 1}`}`;
    const team = free[Math.floor(Math.random() * free.length)];
    const personality = bots.PERSONALITY_KEYS[Math.floor(Math.random() * bots.PERSONALITY_KEYS.length)];
    const m = { userId: `bot_${team.toLowerCase()}_${Date.now().toString(36)}`, name, team, bot: true, personality, isHost: false, sockets: new Set(), joinedAt: Date.now() };
    this.members.set(m.userId, m);
    store.saveMember(this.code, m);
    this.addChat(null, why ? `${name} joined as ${team} ${why}. Its bidding style stays secret until the results.` : `${name} joined as ${team}. Its bidding style stays secret until the results.`);
    return m;
  }
  removeBot(userId, team) {
    this.requireHost(userId);
    if (this.status !== 'lobby') throw new GameError('Bots can only be removed in the lobby.');
    const m = this.botOf(team);
    if (!m) throw new GameError('No bot on that team.');
    this.members.delete(m.userId);
    this.addChat(null, `${m.name} left the room.`);
    this.touch();
  }
  clearBotTimers() {
    for (const t of this._botTimers?.values() || []) clearTimeout(t);
    this._botTimers = new Map();
  }
  // Each bot looks at the current lot after every new player or bid: bid (after a human-like
  // pause) if the next price is under its private max, otherwise pass quickly.
  botsThink() {
    const c = this.current;
    if (this.status !== 'auction' || this.paused || !c || c.phase !== 'bidding') return;
    this.clearBotTimers();
    const player = this.catalog.get(c.id);
    const min = this.minNextBid();
    c.botMax = c.botMax || {};
    for (const m of this.members.values()) {
      if (!m.bot || !m.team) continue;
      const t = m.team;
      if (this.done[t] || c.bid?.team === t || c.passes.includes(t)) continue;
      const stats = this.teamStats(t);
      m.wantSize = m.wantSize || bots.botWantSize(m.personality, this.settings);
      m.marqueeCap = m.marqueeCap || bots.botMarqueeCap(m.personality);
      if (stats.count >= m.wantSize || stats.purseLeft < 60) {
        this.done[t] = true;
        this.addChat(null, `${m.name} is done buying.`);
        this.checkEarlyEnd();
        this.touch();
        continue;
      }
      if (!(t in c.botMax)) {
        const pace = this.stage === 'mega' && this.round === 'main' && this.totalInPool > 0;
        c.botMax[t] = bots.botMaxPrice({
          personality: m.personality, player, squadPlayers: this.squadPlayers(t), stats, settings: this.settings, wantSize: m.wantSize,
          progress: pace ? (this.totalInPool - this.queue.length - 1) / this.totalInPool : 1,
          lotsLeft: this.queue.length + 1,
          isMarquee: c.set === 'Marquee',
          marqueeBuys: (this.buys[t] || []).filter((b) => b.set === 'Marquee' && b.stage === this.stage).length,
          marqueeCap: m.marqueeCap,
          endgame: this.stage === 'mini',
        });
      }
      const wants = c.botMax[t] >= min && !this.canAfford(t, min, player);
      const token = c.token;
      const bids = c.bidCount || 0;
      // against another bot, bid faster and in bigger jumps so bot-vs-bot wars don't drag on;
      // against a human, normal steps with a human-like pause
      const vsBot = !!(c.bid && this.botOf(c.bid.team));
      const delay = BOT_PACE * (wants ? (vsBot ? 450 + Math.random() * 600 : 600 + Math.random() * 1200) : 350 + Math.random() * 700);
      this._botTimers.set(t, setTimeout(() => {
        const cur = this.current;
        if (!cur || cur.token !== token || cur.phase !== 'bidding' || this.paused || (cur.bidCount || 0) !== bids) return;
        try {
          if (wants) {
            const next = this.minNextBid();
            // now and then a jump bid against a human, to rattle them
            const scare = !vsBot && Math.random() < 0.12 && cur.botMax[t] >= next * 1.3;
            const jump = vsBot || scare ? Math.round((next * (scare ? 1.2 : 1.15)) / 5) * 5 : next;
            this.bid(m.userId, Math.max(next, Math.min(cur.botMax[t], jump, next + 100)));
          } else this.pass(m.userId);
        } catch { /* lot moved on */ }
      }, delay));
    }
  }
  // Trade window: each bot looks at its squad for a few seconds, may release overpaid spares and
  // may send one cash offer for a human team's bench player who fills a hole in its XI, then is ready
  botsTradeWindow() {
    const ranking = this.result?.ranking || [];
    const humans = this.humanTeams.map((t) => {
      const lu = this.lineups[t];
      const playing = new Set([...(lu?.xi || []), ...((lu?.impact || []).slice(0, 1))]);
      return { team: t, bench: lu?.xi?.length ? this.squadPlayers(t).filter((p) => !playing.has(p.id)) : [] };
    });
    let delay = 2500;
    for (const t of this.claimedTeams) {
      const m = this.botOf(t);
      if (!m) continue;
      delay += 1500 + Math.random() * 2500;
      setTimeout(() => {
        if (this.status !== 'trading' || this.botOf(t) !== m) return;
        try {
          const plan = bots.botTradePlan({
            squad: this.squadPlayers(t), settings: this.settings, rank: (ranking.indexOf(t) + 1) || ranking.length,
            teams: this.claimedTeams.length, purseLeft: this.teamStats(t).purseLeft, humans,
          });
          for (const id of plan.release) { try { this.releasePlayer(m.userId, id); } catch { /* gone */ } }
          if (plan.offer) { try { this.proposeTrade(m.userId, plan.offer); } catch { /* not legal any more */ } }
        } catch (e) { console.error('bot trade plan failed', e.message); }
        this.tradeReady[t] = true;
        this.checkMiniCountdown();
        this.touch();
      }, delay);
    }
  }
  // A trade offer to a bot gets an answer after a short think
  botAnswerTrade(offer) {
    const m = this.botOf(offer.to);
    if (!m) return;
    setTimeout(() => {
      const o = this.offers.find((x) => x.id === offer.id);
      if (!o || o.status !== 'pending' || this.status !== 'trading') return;
      const accept = bots.botAcceptsTrade({
        givePlayers: o.get.map((id) => this.catalog.get(id)),
        getPlayers: o.give.map((id) => this.catalog.get(id)),
        cashToBot: o.cash || 0,
        squad: this.squadPlayers(offer.to),
        settings: this.settings,
      });
      try { this.respondTrade(m.userId, o.id, accept); } catch { /* offer changed */ }
    }, 1500 + Math.random() * 1500);
  }

  // ---------- membership ----------
  // A player who comes back on another browser or phone gets their old seat (team, host role)
  // back: by tapping it on the join screen (claimTeam), or automatically when they use the same
  // name. Only seats whose owner is offline can be taken, so nobody steals a connected player's team.
  reclaimSeat(userId, name, claimTeam) {
    const lower = name.toLowerCase();
    const seat = [...this.members.values()].find((x) => x.team && !x.bot && (claimTeam ? x.team === claimTeam : x.name.toLowerCase() === lower));
    if (!seat || seat.userId === userId) return null;
    if (seat.sockets.size > 0) {
      if (claimTeam) throw new GameError(`${seat.name} is still connected on another device. Close Gavel there, then try again.`);
      return null;
    }
    this.members.delete(seat.userId);
    if (this.hostId === seat.userId) this.hostId = userId;
    seat.userId = userId;
    seat.isHost = userId === this.hostId;
    this.members.set(userId, seat);
    seat.reclaimed = true;
    return seat;
  }
  join(userId, name, socketId, claimTeam = null) {
    name = String(name || '').trim().slice(0, 20) || 'Player';
    let m = this.members.get(userId);
    if (!m || (!m.team && claimTeam)) {
      // a spectator on this device can also claim their old seat
      const prev = m;
      const seat = this.reclaimSeat(userId, name, claimTeam);
      if (seat) {
        if (prev) for (const sid of prev.sockets) seat.sockets.add(sid);
        m = seat;
      }
    }
    if (!m) {
      if (this.members.size >= 16) throw new GameError('Room is full.');
      m = { userId, name, team: null, isHost: userId === this.hostId, joinedAt: Date.now(), sockets: new Set() };
      this.members.set(userId, m);
    } else {
      m.name = name;
    }
    m.sockets.add(socketId);
    if (userId === this.hostId && this._hostTimer) {
      clearTimeout(this._hostTimer);
      this._hostTimer = null;
    }
    // the original host is back: hand it back (not mid-verdict, when the stand-in may be pasting the answer)
    if (userId === this.homeHost && userId !== this.hostId && !m.bot && this.status !== 'judging') {
      this.transferHost(userId, false, `${m.name} is back and is the host again.`);
    }
    store.saveMember(this.code, m);
    this.touch();
    return m;
  }
  // ---------- voice (ephemeral, not persisted) ----------
  voiceJoin(userId, socketId) {
    this.memberOf(userId);
    if (!this.voice) this.voice = new Map();
    if (this.voice.size >= 12 && !this.voice.has(socketId)) throw new GameError('Voice room is full (12 max).');
    // one voice seat per user: drop stale sockets of the same user
    const stale = [...this.voice.entries()].filter(([sid, v]) => v.userId === userId && sid !== socketId).map(([sid]) => sid);
    for (const sid of stale) this.voice.delete(sid);
    const peers = [...this.voice.keys()].filter((sid) => sid !== socketId);
    this.voice.set(socketId, { userId, muted: false });
    this.touch(false);
    return { peers, stale };
  }
  voiceLeave(socketId) {
    if (this.voice?.delete(socketId)) this.touch(false);
  }
  voiceMute(socketId, muted) {
    const v = this.voice?.get(socketId);
    if (v) { v.muted = !!muted; this.touch(false); }
  }
  voiceList() {
    return this.voice ? [...this.voice.entries()].map(([socketId, v]) => ({ socketId, userId: v.userId, muted: v.muted })) : [];
  }

  leaveSocket(userId, socketId, keepVoice = false) {
    if (!keepVoice) this.voiceLeave(socketId);
    const m = this.members.get(userId);
    if (!m) return;
    m.sockets.delete(socketId);
    if (m.sockets.size === 0) m.offlineSince = Date.now();
    if (userId === this.hostId && m.sockets.size === 0 && !this._hostTimer) {
      // Hand host over if the host stays offline for a minute (not while they're fetching the verdict)
      const check = () => {
        this._hostTimer = null;
        const host = this.members.get(this.hostId);
        if (host && host.sockets.size > 0) return;
        if (this.status === 'judging' && host && Date.now() - (host.offlineSince || 0) < HOST_CLAIM_JUDGING_MS) {
          this._hostTimer = setTimeout(check, 30000);
          return;
        }
        const next = [...this.members.values()].find((x) => x.sockets.size > 0);
        if (next) this.transferHost(next.userId, true, null, true);
      };
      this._hostTimer = setTimeout(check, HOST_AUTO_MS);
    }
    this.touch(false);
  }
  // Anyone in the room can take over once the host has been offline for 30 seconds
  claimHost(userId) {
    const me = this.memberOf(userId);
    if (userId === this.hostId) throw new GameError('You are already the host.');
    const host = this.members.get(this.hostId);
    const away = host && host.sockets.size === 0 ? Date.now() - (host.offlineSince || 0) : 0;
    if (host && this.status === 'judging' && host.sockets.size === 0 && away < HOST_CLAIM_JUDGING_MS) {
      throw new GameError(`${host.name} is getting the AI verdict in another app, so they show as offline. Give them a few minutes.`);
    }
    if (host && (host.sockets.size > 0 || away < HOST_CLAIM_MS)) throw new GameError(`${host.name} is still the host. You can take over if they're offline for ${HOST_CLAIM_MS / 1000}s.`);
    this.transferHost(me.userId, false, `${me.name} took over as host (${host?.name || 'the host'} went offline). ${host?.name || 'They'} get${host ? 's' : ''} it back on return.`, true);
  }
  // away: the host dropped off, so they get it back when they return. A handed-over host doesn't.
  transferHost(toUserId, auto = false, message = null, away = false) {
    const to = this.members.get(toUserId);
    if (!to) throw new GameError('That player is not in the room.');
    if (to.bot) throw new GameError('Bots cannot be the host.');
    const old = this.members.get(this.hostId);
    this.homeHost = away ? this.homeHost || old?.userId || null : null;
    if (this.homeHost === toUserId) this.homeHost = null;
    if (old) old.isHost = false;
    to.isHost = true;
    this.hostId = toUserId;
    for (const m of this.members.values()) store.saveMember(this.code, m);
    this.addChat(null, message || `${to.name} is now the host${auto ? ` (${old?.name || 'the previous host'} went offline, and gets it back on return)` : ''}.`);
    this.touch();
  }
  pickTeam(userId, team) {
    const m = this.memberOf(userId);
    if (this.status !== 'lobby') throw new GameError('Teams are locked once the auction starts.');
    if (team !== null && !TEAM_CODES.includes(team)) throw new GameError('Unknown team.');
    if (team && [...this.members.values()].some((x) => x.team === team && x.userId !== userId)) {
      throw new GameError('That team is taken.');
    }
    m.team = team;
    store.saveMember(this.code, m);
    this.touch();
  }
  updateSettings(userId, patch) {
    this.requireHost(userId);
    if (this.status !== 'lobby') throw new GameError('Settings are locked once the auction starts.');
    for (const [k, v] of Object.entries(patch || {})) {
      if (k === 'poolSize') {
        if (POOL_SIZES[v] !== undefined) this.settings.poolSize = v;
      } else if (k === 'shuffleSets') {
        this.settings.shuffleSets = !!v;
      } else if (k === 'uncappedSets') {
        this.settings.uncappedSets = !!v;
      } else if (SETTING_LIMITS[k]) {
        const n = Math.round(Number(v));
        if (Number.isFinite(n)) {
          const [lo, hi] = SETTING_LIMITS[k];
          this.settings[k] = Math.min(hi, Math.max(lo, n));
        }
      }
    }
    if (this.settings.minSquad > this.settings.maxSquad) this.settings.minSquad = this.settings.maxSquad;
    this.touch();
  }
  addChat(userId, text) {
    text = String(text || '').trim().slice(0, 240);
    if (!text) return;
    const m = userId ? this.members.get(userId) : null;
    this.chat.push({ name: m ? m.name : 'System', team: m?.team || null, text, ts: Date.now(), system: !m });
    if (this.chat.length > MAX_CHAT) this.chat.splice(0, this.chat.length - MAX_CHAT);
    this.touch(false);
  }

  // ---------- auction flow ----------
  startAuction(userId) {
    this.requireHost(userId);
    if (this.status !== 'lobby') throw new GameError('Auction already started.');
    if (this.claimedTeams.length < 1) throw new GameError('At least one team needs an owner.');
    // the order everyone saw in the lobby is the order they get
    this.queue = [...this.plannedQueue()];
    this._previewKey = null;
    this.totalInPool = this.queue.length;
    this.status = 'auction';
    // Bots: 4 or fewer human teams get one automatically; 5-9 vote on one before the first player
    const humans = this.humanTeams.length;
    const hasBot = [...this.members.values()].some((m) => m.bot);
    const freeTeam = this.claimedTeams.length < TEAM_CODES.length;
    if (AUTO_BOT && !hasBot && freeTeam && this.stage === 'mega') {
      if (humans <= 4) {
        this.spawnBot('to keep prices honest (small room)');
      } else {
        this.botVote = { endsAt: Date.now() + BOT_VOTE_MS, votes: {} };
        this._botVoteTimer = setTimeout(() => this.finishBotVote(), BOT_VOTE_MS);
        this.addChat(null, 'Quick vote before the first player: add a computer owner? A bot keeps the bidding competitive and its secret style makes every auction different. Majority wins.');
        this.fx(this, { type: 'player' });
        this.touch();
        return;
      }
    }
    this.beginBidding();
  }
  beginBidding() {
    for (const t of this.claimedTeams) this.wishlists[t] = this.wishlists[t] || [];
    this.missions = missions.assignMissions(this.humanTeams, this.claimedTeams.length);
    this.addChat(null, `Auction started with ${this.queue.length} players. Good luck!${Object.keys(this.missions).length ? ' Everyone has a secret mission 🤫' : ''}`);
    // a short countdown so nobody misses the first player while reading their mission
    const readMs = Number(process.env.MISSION_READ_MS ?? 10000); // time to read your secret mission
    if (Object.keys(this.missions).length && readMs > 0) {
      this.startsAt = Date.now() + readMs;
      this._startTimer = setTimeout(() => this.firstPlayer(), readMs);
      this.touch();
      return;
    }
    this.nextPlayer();
  }
  firstPlayer() {
    if (!this.startsAt) return;
    clearTimeout(this._startTimer);
    this.startsAt = null;
    this.nextPlayer();
  }
  startNow(userId) {
    this.requireHost(userId);
    if (!this.startsAt) throw new GameError('The auction is already running.');
    this.firstPlayer();
  }
  // ---------- bot vote (5-9 human teams, before the first player) ----------
  voteBot(userId, yes) {
    const v = this.botVote;
    if (!v) throw new GameError('There is no bot vote right now.');
    const m = this.memberOf(userId);
    if (!m.team || m.bot) throw new GameError('Only team owners vote.');
    v.votes[m.team] = !!yes;
    if (this.humanTeams.every((t) => t in v.votes)) return this.finishBotVote();
    this.touch();
  }
  closeBotVote(userId) {
    this.requireHost(userId);
    if (!this.botVote) throw new GameError('There is no bot vote right now.');
    this.finishBotVote();
  }
  finishBotVote() {
    const v = this.botVote;
    if (!v) return;
    clearTimeout(this._botVoteTimer);
    this.botVote = null;
    const yes = Object.values(v.votes).filter(Boolean).length;
    const no = Object.values(v.votes).filter((x) => !x).length;
    if (yes > no) this.spawnBot(`(the room voted ${yes}-${no} for a bot)`);
    else this.addChat(null, `No bot this game (${yes} yes, ${no} no).`);
    this.beginBidding();
  }

  nextPlayer() {
    clearTimeout(this._gapTimer);
    this._gapTimer = null;
    if (this.status !== 'auction') return;
    if (this.paused) {
      this.current = this.current ? { ...this.current, pendingNext: true } : null;
      this.touch();
      return;
    }
    const teams = this.claimedTeams;
    const humans = this.humanTeams;
    if (humans.length && humans.every((t) => this.done[t])) {
      this.current = null;
      this.held = 'allDone';
      this.touch();
      return;
    }
    let item;
    while ((item = this.queue.shift())) {
      if (!this.sold[item.id]) break;
    }
    if (!item) {
      this.current = null;
      this.held = 'exhausted';
      this.addChat(null, this.round === 'main'
        ? 'All sets done. Host can run an accelerated round from everyone\'s wishlists, or end the auction.'
        : 'Accelerated round finished.');
      this.touch();
      return;
    }
    this.held = null;
    this.unsold = this.unsold.filter((id) => id !== item.id);
    const token = ++this._token;
    this.current = {
      id: item.id,
      set: item.set,
      token,
      phase: 'bidding',
      bid: null,
      history: [],
      bidders: [],
      passes: [],
      endsAt: Date.now() + this.settings.openTimer * 1000,
      duration: this.settings.openTimer * 1000,
    };
    this.armTimer();
    this.fx(this, { type: 'player', id: item.id });
    this.checkEarlyEnd();
    this.touch();
    this.botsThink();
  }

  armTimer() {
    clearTimeout(this._timer);
    const c = this.current;
    if (!c || c.phase !== 'bidding' || this.paused) return;
    const token = c.token;
    this._timer = setTimeout(() => {
      if (this.current && this.current.token === token && this.current.phase === 'bidding' && !this.paused) {
        this.resolve('timer');
      }
    }, Math.max(0, c.endsAt - Date.now()));
  }

  bid(userId, amount) {
    const team = this.teamOf(userId);
    const c = this.current;
    if (this.status !== 'auction' || !c || c.phase !== 'bidding') throw new GameError('No player is up right now.');
    if (this.paused) throw new GameError('Auction is paused.');
    if (this.done[team]) throw new GameError('You marked yourself done. Tap "I\'m done" again to rejoin bidding.');
    if (c.bid && c.bid.team === team) throw new GameError('You already hold the highest bid.');
    const min = this.minNextBid();
    amount = Math.round(Number(amount));
    if (!Number.isFinite(amount) || amount < min) throw new GameError(`Price moved. Next bid is ${fmtLakhs(min)}.`);
    if (amount % 5 !== 0) throw new GameError('Bids go in steps of ₹5 L.');
    if (amount > min + 100) throw new GameError('The biggest jump is ₹1 Cr above the next bid.');
    const p = this.catalog.get(c.id);
    const why = this.canAfford(team, amount, p);
    if (why) throw new GameError(why);

    // a bid in the last 2 seconds of the clock (counts for the "clutch" mission)
    const clutch = c.endsAt - Date.now() <= 2000;
    c.bid = { team, amount, ts: Date.now(), clutch };
    c.bidCount = (c.bidCount || 0) + 1;
    c.history.unshift({ team, amount, ts: Date.now() });
    if (c.history.length > 30) c.history.length = 30;
    if (!c.bidders.includes(team)) c.bidders.push(team);
    c.passes = c.passes.filter((t) => t !== team);
    // Timer resets after every bid, and grows with the number of teams in the fight.
    const extra = Math.min(Math.max(c.bidders.length - 1, 0), 3) * this.settings.warBonus;
    const secs = this.settings.bidTimer + extra;
    c.duration = secs * 1000;
    c.endsAt = Date.now() + c.duration;
    this.armTimer();
    this.fx(this, { type: 'bid', team, amount });
    this.checkEarlyEnd();
    this.touch();
    this.botsThink();
  }

  pass(userId) {
    const team = this.teamOf(userId);
    const c = this.current;
    if (this.status !== 'auction' || !c || c.phase !== 'bidding') throw new GameError('No player is up right now.');
    if (c.bid && c.bid.team === team) throw new GameError('You hold the highest bid.');
    if (!c.passes.includes(team)) c.passes.push(team);
    this.checkEarlyEnd();
    this.touch();
  }

  // Ends the lot early when nobody else can or wants to bid.
  checkEarlyEnd() {
    const c = this.current;
    if (!c || c.phase !== 'bidding' || this.paused) return;
    const eligible = this.eligibleTeams();
    const leader = c.bid?.team;
    const others = eligible.filter((t) => t !== leader);
    if (others.every((t) => c.passes.includes(t))) {
      // small grace so people see the last action land
      const token = c.token;
      c.endsAt = Math.min(c.endsAt, Date.now() + 1200);
      clearTimeout(this._timer);
      this._timer = setTimeout(() => {
        if (this.current && this.current.token === token && this.current.phase === 'bidding' && !this.paused) {
          this.resolve(leader ? 'allPassed' : 'noInterest');
        }
      }, 1200);
    }
  }

  resolve(reason) {
    const c = this.current;
    if (!c || c.phase !== 'bidding') return;
    clearTimeout(this._timer);
    this.clearBotTimers();
    if (c.bid && reason !== 'skip') {
      if (this.offerRtm(c)) return;
      this.recordSale(c, c.bid.team, c.bid.amount);
    } else {
      c.phase = 'unsold';
      c.reason = reason;
      if (!this.unsold.includes(c.id)) this.unsold.push(c.id);
      this.log.unshift({ type: reason === 'skip' ? 'skipped' : 'unsold', id: c.id, ts: Date.now() });
      this.fx(this, { type: 'unsold', id: c.id });
    }
    this.afterLot(c);
  }
  afterLot(c) {
    if (this.log.length > MAX_LOG) this.log.length = MAX_LOG;
    c.resultUntil = Date.now() + this.settings.gap * 1000;
    this._gapTimer = setTimeout(() => this.nextPlayer(), this.settings.gap * 1000);
    this.touch();
  }
  recordSale(c, team, price, rtm = false) {
    c.phase = 'sold';
    c.bid = { ...(c.bid || {}), team, amount: price, rtm };
    this.sold[c.id] = { team, price, ts: Date.now() };
    store.savePurchase(this.code, c.id, team, price);
    this.log.unshift({ type: 'sold', id: c.id, team, price, ts: Date.now(), bids: c.bidCount || 0, rivals: (c.bidders || []).length, rtm });
    (this.buys[team] = this.buys[team] || []).push({ id: c.id, price, stage: this.stage, set: c.set, bidders: [...(c.bidders || [])], bids: c.bidCount || 0, clutch: !rtm && c.bid?.team === team && !!c.bid?.clutch });
    this.commentate(c, team, price);
    this.fx(this, { type: 'sold', id: c.id, team, price });
  }

  // ---------- Right to Match (mini auction) ----------
  // IPL-style RTM with a final raise. When a player released by team T is about to be sold to
  // team W, T gets a few seconds to use an RTM card. If T does, W gets one final raise. If W
  // raises, T must match the new price or let him go. The card is only spent when T gets him.
  //   c.rtm = { team: T, winner: W, price, step: 'offer' | 'raise' | 'match', endsAt }
  offerRtm(c) {
    if (this.stage !== 'mini') return false;
    const t = this.releasedFrom[c.id]?.team;
    if (!t || t === c.bid.team || !(this.rtmCards[t] > 0) || !this.claimedTeams.includes(t) || this.botOf(t)) return false;
    if (this.canAfford(t, c.bid.amount, this.catalog.get(c.id))) return false;
    c.phase = 'rtm';
    c.rtm = { team: t, winner: c.bid.team, price: c.bid.amount, step: 'offer' };
    this.rtmStep('offer');
    this.addChat(null, `${t} can use an RTM card to match ${fmtLakhs(c.bid.amount)} for ${this.catalog.get(c.id).name}.`);
    this.fx(this, { type: 'rtm', id: c.id, team: t });
    this.touch();
    return true;
  }
  rtmStep(step) {
    const c = this.current;
    c.rtm.step = step;
    c.rtm.endsAt = Date.now() + CAMPAIGN.rtmSecs * 1000;
    this.armRtm(CAMPAIGN.rtmSecs * 1000);
    if (step === 'raise') this.botRaise();
  }
  armRtm(ms) {
    clearTimeout(this._rtmTimer);
    const token = this.current?.token;
    const step = this.current?.rtm?.step;
    this._rtmTimer = setTimeout(() => {
      const c = this.current;
      if (c && c.token === token && c.phase === 'rtm' && c.rtm.step === step) this.settleRtm(false);
    }, ms);
  }
  // Out of time (or the host ended the auction): offer -> let go, raise -> no raise, match -> let go
  settleRtm(quiet) {
    const c = this.current;
    if (!c || c.phase !== 'rtm') return;
    const { step } = c.rtm;
    if (step === 'raise') this.rtmAward(c.rtm.team, quiet);
    else this.rtmAward(c.rtm.winner, quiet);
  }
  rtmAward(team, quiet = false) {
    const c = this.current;
    clearTimeout(this._rtmTimer);
    this._rtmTimer = null;
    const r = c.rtm;
    const name = this.catalog.get(c.id).name;
    const back = team === r.team;
    if (back) {
      this.rtmCards[r.team] = Math.max(0, (this.rtmCards[r.team] || 0) - 1);
      if (!quiet) this.addChat(null, `RTM! ${r.team} take ${name} back from ${r.winner} for ${fmtLakhs(r.price)}.`);
    } else if (!quiet) {
      this.addChat(null, `${r.team} let ${name} go. Sold to ${r.winner} for ${fmtLakhs(r.price)}.`);
    }
    c.rtmUsed = back;
    this.recordSale(c, team, r.price, back);
    if (!quiet) this.afterLot(c);
  }
  // The old team decides: use the card (step offer) or match the final raise (step match)
  rtmDecide(userId, use) {
    const team = this.teamOf(userId);
    const c = this.current;
    if (!c || c.phase !== 'rtm' || c.rtm.team !== team || !['offer', 'match'].includes(c.rtm.step)) throw new GameError('No RTM decision for you right now.');
    if (!use) return this.rtmAward(c.rtm.winner);
    if (c.rtm.step === 'match') return this.rtmAward(team);
    // card used: the winning bidder gets one final raise, if they can afford one
    const min = nextBid(c.rtm.price);
    if (this.canAfford(c.rtm.winner, min, this.catalog.get(c.id))) return this.rtmAward(team);
    this.addChat(null, `${team} use RTM on ${this.catalog.get(c.id).name}. ${c.rtm.winner} get one final raise.`);
    this.rtmStep('raise');
    this.touch();
  }
  // The winning bidder's final raise (amount) or no raise (null)
  rtmRaise(userId, amount) {
    const team = this.teamOf(userId);
    const c = this.current;
    if (!c || c.phase !== 'rtm' || c.rtm.winner !== team || c.rtm.step !== 'raise') throw new GameError('No final raise for you right now.');
    if (amount == null) {
      this.addChat(null, `${team} don't raise.`);
      return this.rtmAward(c.rtm.team);
    }
    amount = Math.round(Number(amount));
    const min = nextBid(c.rtm.price);
    if (!Number.isFinite(amount) || amount < min) throw new GameError(`The final raise has to be at least ${fmtLakhs(min)}.`);
    if (amount % 5 !== 0) throw new GameError('Raises go in steps of ₹5 L.');
    if (amount > c.rtm.price + 1000) throw new GameError('That raise is too big (max +₹10 Cr).');
    const why = this.canAfford(team, amount, this.catalog.get(c.id));
    if (why) throw new GameError(why);
    c.rtm.price = amount;
    c.rtm.raised = true;
    this.fx(this, { type: 'bid', team, amount });
    if (this.canAfford(c.rtm.team, amount, this.catalog.get(c.id))) {
      this.addChat(null, `${team} raise to ${fmtLakhs(amount)}. ${c.rtm.team} can't afford to match.`);
      return this.rtmAward(team);
    }
    this.addChat(null, `${team} raise to ${fmtLakhs(amount)}. ${c.rtm.team}: match it or let him go.`);
    this.rtmStep('match');
    this.touch();
  }
  // A bot holding the winning bid raises if the player is still worth more to it
  botRaise() {
    const c = this.current;
    const m = this.botOf(c.rtm.winner);
    if (!m) return;
    const token = c.token;
    setTimeout(() => {
      const cur = this.current;
      if (!cur || cur.token !== token || cur.phase !== 'rtm' || cur.rtm.step !== 'raise') return;
      const max = cur.botMax?.[m.team] || 0;
      const min = nextBid(cur.rtm.price);
      const target = Math.min(max, Math.round((cur.rtm.price * 1.12) / 5) * 5, cur.rtm.price + 1000);
      try {
        this.rtmRaise(m.userId, max >= min && !this.canAfford(m.team, Math.max(min, target), this.catalog.get(cur.id)) ? Math.max(min, target) : null);
      } catch { /* moved on */ }
    }, BOT_PACE * (1200 + Math.random() * 1500));
  }

  toggleWish(userId, playerId) {
    const team = this.teamOf(userId);
    playerId = Number(playerId);
    if (!this.catalog.has(playerId)) throw new GameError('Unknown player.');
    const list = (this.wishlists[team] = this.wishlists[team] || []);
    const i = list.indexOf(playerId);
    if (i >= 0) list.splice(i, 1);
    else list.push(playerId);
    this.touch(false);
  }

  toggleDone(userId) {
    const team = this.teamOf(userId);
    if (this.status !== 'auction') throw new GameError('Auction is not running.');
    if (this.done[team]) delete this.done[team];
    else {
      if (this.current?.bid?.team === team && this.current.phase === 'bidding') {
        throw new GameError('You hold the top bid on this player. Wait for it to close.');
      }
      this.done[team] = true;
    }
    const teams = this.claimedTeams;
    if (this.humanTeams.every((t) => this.done[t])) this.addChat(null, 'Every team is done. Host can end the auction.');
    else if (this.held === 'allDone') this.nextPlayer();
    this.checkEarlyEnd();
    this.touch();
  }

  // ---------- host controls ----------
  pause(userId) {
    this.requireHost(userId);
    if (this.status !== 'auction' || this.paused) return;
    this.paused = true;
    this.clearBotTimers();
    const c = this.current;
    if (c && c.phase === 'bidding') {
      clearTimeout(this._timer);
      c.remaining = Math.max(0, c.endsAt - Date.now());
    }
    this.addChat(null, 'Host paused the auction.');
    this.touch();
  }
  resume(userId) {
    this.requireHost(userId);
    if (this.status !== 'auction') return;
    const wasPaused = this.paused;
    this.paused = false;
    if (this.botVote) return this.finishBotVote(); // vote interrupted by a server restart
    if (this.startsAt) return this.firstPlayer();
    if (this.held === 'allDone') {
      // "Keep going": everyone is back in the bidding until they tap I'm done again
      this.done = {};
      this.held = null;
      this.addChat(null, 'Host kept the auction going. Everyone is back in; tap I\'m done again when you\'re finished.');
      this.nextPlayer();
      return;
    }
    const c = this.current;
    if (c && c.phase === 'rtm') {
      // RTM clock keeps running through a pause; re-arm it after a server restart
      if (!this._rtmTimer) this.rtmStep(c.rtm.step || 'offer');
      if (wasPaused) this.addChat(null, 'Auction resumed.');
      this.touch();
      return;
    }
    if (c && c.phase === 'bidding') {
      c.endsAt = Date.now() + Math.max(c.remaining ?? c.duration, 3000);
      delete c.remaining;
      this.armTimer();
      this.checkEarlyEnd();
      setTimeout(() => this.botsThink(), 0);
    } else if (c && this._gapTimer) {
      // still showing SOLD/UNSOLD; the gap timer will move on
    } else if (this.held !== 'exhausted' || this.queue.length) {
      if (wasPaused) this.addChat(null, 'Auction resumed.');
      this.nextPlayer();
      return;
    }
    if (wasPaused) this.addChat(null, 'Auction resumed.');
    this.touch();
  }
  skip(userId) {
    this.requireHost(userId);
    if (!this.current || this.current.phase !== 'bidding') throw new GameError('Nothing to skip.');
    this.resolve('skip');
  }

  skipSet(userId) {
    this.requireHost(userId);
    this.dropCurrentSet('Host skipped');
  }
  // Owners ask to skip the rest of the set; when every human owner has asked, it's skipped
  voteSkipSet(userId) {
    const team = this.teamOf(userId);
    const c = this.current;
    if (this.status !== 'auction' || !c) throw new GameError('No set is running.');
    if (this.skipVote?.set !== c.set) this.skipVote = { set: c.set, teams: {} };
    if (this.skipVote.teams[team]) delete this.skipVote.teams[team];
    else this.skipVote.teams[team] = true;
    if (this.humanTeams.every((t) => this.skipVote.teams[t])) {
      this.skipVote = null;
      return this.dropCurrentSet('Everyone voted to skip');
    }
    this.touch();
  }
  dropCurrentSet(who) {
    const c = this.current;
    if (!c) throw new GameError('No set is running.');
    const set = c.set;
    const before = this.queue.length;
    const dropped = this.queue.filter((q) => q.set === set).map((q) => q.id);
    this.queue = this.queue.filter((q) => q.set !== set);
    for (const id of dropped) if (!this.unsold.includes(id)) this.unsold.push(id);
    this.addChat(null, `${who}: the rest of "${set}" (${before - this.queue.length} players moved to unsold).`);
    if (c.phase === 'bidding') this.resolve('skip');
    else this.touch();
  }
  // Host drops whole upcoming sets (not the one being auctioned). Players go to the unsold list,
  // so anyone starred can still come back in an accelerated round.
  dropSets(userId, names) {
    this.requireHost(userId);
    if (this.status !== 'auction') throw new GameError('Auction is not running.');
    const cur = this.current?.set;
    const wanted = new Set((Array.isArray(names) ? names : []).map(String).filter((n) => n !== cur));
    if (!wanted.size) throw new GameError('Pick a set that has not started yet.');
    const dropped = this.queue.filter((q) => wanted.has(q.set)).map((q) => q.id);
    if (!dropped.length) throw new GameError('Those sets are already done.');
    this.queue = this.queue.filter((q) => !wanted.has(q.set));
    for (const id of dropped) if (!this.unsold.includes(id) && !this.sold[id]) this.unsold.push(id);
    const label = wanted.size === 1 ? `"${[...wanted][0]}"` : `${wanted.size} sets`;
    this.addChat(null, `Host skipped ${label} (${dropped.length} players moved to unsold).`);
    this.touch();
  }
  accelerate(userId) {
    this.requireHost(userId);
    if (this.status !== 'auction') throw new GameError('Auction is not running.');
    const wanted = new Set();
    for (const t of this.claimedTeams) for (const id of this.wishlists[t] || []) wanted.add(id);
    const currentId = this.current?.phase === 'bidding' ? this.current.id : null;
    const candidates = new Set([...this.unsold, ...this.queue.map((q) => q.id)]);
    const picks = [...wanted]
      .filter((id) => candidates.has(id) && !this.sold[id] && id !== currentId)
      .sort((a, b) => this.catalog.get(b).rating - this.catalog.get(a).rating);
    // Like the IPL: starred names first. Then a top-up set so nobody is stuck short of an XI even if
    // the unsold list is all overseas or thin: the best unsold Indians across every role, plus a
    // couple of overseas, drawn from every player not yet sold.
    const taken = new Set([...picks, currentId]);
    const avail = [...this.catalog.values()].filter((p) => !this.sold[p.id] && !taken.has(p.id)).sort((a, b) => b.rating - a.rating);
    const roles = [(p) => p.role === 'BAT', (p) => p.role === 'AR', (p) => p.role === 'WK', (p) => p.role === 'BOWL' && p.bowlType === 'P', (p) => p.role === 'BOWL' && p.bowlType !== 'P'];
    const topup = [];
    for (const test of roles) topup.push(...avail.filter((p) => !p.overseas && test(p)).slice(0, 2));
    topup.push(...avail.filter((p) => p.overseas).slice(0, 2));
    if (!picks.length && !topup.length) throw new GameError('Every player has been sold.');
    const queued = new Set([...picks, ...topup.map((p) => p.id)]);
    const dropped = this.queue.map((q) => q.id).filter((id) => !queued.has(id));
    for (const id of dropped) if (!this.unsold.includes(id)) this.unsold.push(id);
    this.queue = [...picks.map((id) => ({ id, set: 'Accelerated' })), ...topup.map((p) => ({ id: p.id, set: 'Top-up mix' }))];
    this.round = 'accelerated';
    for (const t of this.claimedTeams) this.wishlists[t] = [];
    this.addChat(null, `Accelerated round: ${picks.length ? `${picks.length} starred player${picks.length === 1 ? '' : 's'}, then ` : ''}a top-up set of ${topup.length} (the best unsold Indians in every role plus ${Math.min(2, topup.filter((p) => p.overseas).length)} overseas). Everything else is skipped.`);
    if (!this.current || this.current.phase !== 'bidding') {
      if (!this._gapTimer) this.nextPlayer();
      else this.touch();
    } else this.touch();
  }
  endAuction(userId) {
    this.requireHost(userId);
    if (this.status !== 'auction') throw new GameError('Auction is not running.');
    clearTimeout(this._timer);
    clearTimeout(this._gapTimer);
    const c = this.current;
    if (c && c.phase === 'bidding' && c.bid) this.recordSale(c, c.bid.team, c.bid.amount);
    else if (c && c.phase === 'rtm') this.settleRtm(true);
    this.current = null;
    this.paused = false;
    this.held = null;
    this.queue = [];
    if (this.stage === 'mega') for (const t of this.claimedTeams) this.megaPurseLeft[t] = this.teamStats(t).purseLeft;
    this.status = 'building';
    for (const t of this.claimedTeams) {
      const squad = this.squadPlayers(t);
      // XI starts empty so everyone builds it themselves. After a mini auction we keep a lineup the
      // player built earlier (if it is still valid), but never one the judge auto-picked for them.
      const prev = this.lineups[t];
      let keep = null;
      if (prev && !prev.auto) {
        try { keep = validateLineup(prev, squad, this.settings, true); } catch { keep = null; }
      }
      this.lineups[t] = { ...(keep || { xi: [], impact: [], captain: null, vc: null, wk: null }), submitted: false };
      if (this.botOf(t) && squad.length) this.lineups[t] = { ...autoLineup(squad, this.settings), submitted: true };
    }
    this.addChat(null, this.stage === 'mini'
      ? 'Mini auction over! Update your XI and Impact Players, then submit for the final verdict.'
      : 'Auction over! Build your Playing XI and Impact Players, then submit.');
    this.fx(this, { type: 'ended' });
    this.touch();
  }

  // ---------- trade window vote ----------
  vote(userId, yes) {
    const team = this.teamOf(userId);
    if (this.status !== 'results' || this.stage !== 'mega' || this.final) throw new GameError('No vote is open.');
    if (this.botOf(team)) throw new GameError('Bots do not vote.');
    this.votes[team] = !!yes;
    const owners = this.humanTeams;
    if (owners.every((t) => t in this.votes)) this.closeVote();
    else this.touch();
  }
  closeVote(userId) {
    if (userId) this.requireHost(userId);
    if (this.status !== 'results' || this.stage !== 'mega' || this.final) throw new GameError('No vote is open.');
    const vals = Object.values(this.votes);
    const yes = vals.filter(Boolean).length;
    const no = vals.length - yes;
    if (yes > no) {
      this.status = 'trading';
      this.offers = [];
      this.tradeReady = {};
      this.botsTradeWindow();
      this.addChat(null, `Trade window is open (${yes} yes, ${no} no). Release players, make trades, then the mini auction starts.`);
      this.fx(this, { type: 'player' });
    } else {
      this.final = true;
      this.history.unshift({ gameNo: this.gameNo, winner: this.result?.winner, ts: Date.now() });
      this.addChat(null, `No trade window (${yes} yes, ${no} no). Mega auction result is final.`);
      this.scoreMissions();
    }
    this.touch();
  }

  // ---------- trade window ----------
  requireTrading() {
    if (this.status !== 'trading') throw new GameError('The trade window is closed.');
  }
  releasePlayer(userId, playerId) {
    const team = this.teamOf(userId);
    this.requireTrading();
    playerId = Number(playerId);
    const s = this.sold[playerId];
    if (!s || s.team !== team) throw new GameError('That player is not in your squad.');
    delete this.sold[playerId];
    this.releasedFrom[playerId] = { team, price: s.price };
    this.released.push(playerId);
    delete this.tradeReady[team];
    this.checkMiniCountdown();
    store.deletePurchase(this.code, playerId);
    this.log.unshift({ type: 'released', id: playerId, team, price: s.price, ts: Date.now() });
    this.cancelOffersWith([playerId], 'A player in this offer was released.');
    this.addChat(null, `${team} released ${this.catalog.get(playerId).name} (+${fmtLakhs(s.price)} back in the purse).`);
    this.touch();
  }
  unrelease(userId, playerId) {
    const team = this.teamOf(userId);
    this.requireTrading();
    playerId = Number(playerId);
    const r = this.releasedFrom[playerId];
    if (!r || r.team !== team || this.sold[playerId]) throw new GameError('You can only take back your own released players.');
    const p = this.catalog.get(playerId);
    const st = this.teamStats(team);
    if (st.count >= this.settings.maxSquad) throw new GameError('Squad is full.');
    if (p.overseas && st.overseas >= this.settings.maxOverseas) throw new GameError('Overseas limit reached.');
    if (st.purseLeft < r.price) throw new GameError('Not enough purse to take him back.');
    this.sold[playerId] = { team, price: r.price, ts: Date.now() };
    store.savePurchase(this.code, playerId, team, r.price);
    delete this.releasedFrom[playerId];
    this.released = this.released.filter((id) => id !== playerId);
    this.log.unshift({ type: 'retained', id: playerId, team, price: r.price, ts: Date.now() });
    this.touch();
  }
  proposeTrade(userId, { to, give, get, cash }) {
    const from = this.teamOf(userId);
    this.requireTrading();
    if (!this.claimedTeams.includes(to) || to === from) throw new GameError('Pick another team to trade with.');
    give = [...new Set((give || []).map(Number))];
    get = [...new Set((get || []).map(Number))];
    cash = Math.round(Number(cash) || 0);
    if (!give.length && !get.length) throw new GameError('A trade needs at least one player.');
    if (give.some((id) => this.sold[id]?.team !== from)) throw new GameError('You can only offer your own players.');
    if (get.some((id) => this.sold[id]?.team !== to)) throw new GameError(`Those players are not in ${to}'s squad.`);
    if (cash % 5 !== 0 || Math.abs(cash) > 5000) throw new GameError('Cash must be in ₹5 L steps, max ₹50 Cr.');
    if (this.offers.filter((o) => o.from === from && o.status === 'pending').length >= 8) throw new GameError('Too many pending offers. Cancel some first.');
    const offer = { id: this._offerSeq++, from, to, give, get, cash, status: 'pending', ts: Date.now() };
    const why = this.tradeProblem(offer);
    if (why) throw new GameError(why);
    this.offers.unshift(offer);
    this.addChat(null, `${from} sent a trade offer to ${to}.`);
    this.fx(this, { type: 'offer', to, from });
    this.touch();
    this.botAnswerTrade(offer);
  }
  // Checks both squads would still be legal after the trade
  tradeProblem(o) {
    const after = (team, outIds, inIds, cashDelta) => {
      const st = this.teamStats(team);
      const priceOf = (id) => this.sold[id]?.price || 0;
      const os = (ids) => ids.filter((id) => this.catalog.get(id).overseas).length;
      return {
        count: st.count - outIds.length + inIds.length,
        overseas: st.overseas - os(outIds) + os(inIds),
        purse: st.purseLeft + outIds.reduce((a, id) => a + priceOf(id), 0) - inIds.reduce((a, id) => a + priceOf(id), 0) + cashDelta,
      };
    };
    const a = after(o.from, o.give, o.get, -o.cash);
    const b = after(o.to, o.get, o.give, o.cash);
    for (const [t, x] of [[o.from, a], [o.to, b]]) {
      if (x.count > this.settings.maxSquad) return `${t} would go over ${this.settings.maxSquad} players.`;
      if (x.overseas > this.settings.maxOverseas) return `${t} would go over ${this.settings.maxOverseas} overseas players.`;
      if (x.purse < 0) return `${t} can't afford this (salaries move with players).`;
    }
    return null;
  }
  respondTrade(userId, offerId, accept) {
    const team = this.teamOf(userId);
    this.requireTrading();
    const o = this.offers.find((x) => x.id === Number(offerId));
    if (!o || o.status !== 'pending') throw new GameError('That offer is no longer open.');
    if (o.to !== team) throw new GameError('This offer is not for you.');
    if (!accept) {
      o.status = 'rejected';
      this.addChat(null, `${o.to} rejected ${o.from}'s offer.`);
      this.touch();
      return;
    }
    if (o.give.some((id) => this.sold[id]?.team !== o.from) || o.get.some((id) => this.sold[id]?.team !== o.to)) {
      o.status = 'void';
      throw new GameError('Squads changed since this offer was made.');
    }
    const why = this.tradeProblem(o);
    if (why) throw new GameError(why);
    for (const id of o.give) { this.sold[id].team = o.to; store.savePurchase(this.code, id, o.to, this.sold[id].price); }
    for (const id of o.get) { this.sold[id].team = o.from; store.savePurchase(this.code, id, o.from, this.sold[id].price); }
    this.cash[o.from] = (this.cash[o.from] || 0) - o.cash;
    this.cash[o.to] = (this.cash[o.to] || 0) + o.cash;
    o.status = 'accepted';
    delete this.tradeReady[o.from];
    delete this.tradeReady[o.to];
    this.checkMiniCountdown();
    this.log.unshift({ type: 'trade', from: o.from, to: o.to, give: o.give, get: o.get, cash: o.cash, ts: Date.now() });
    this.cancelOffersWith([...o.give, ...o.get], 'Players in this offer were traded.', o.id);
    const names = (ids) => ids.map((id) => this.catalog.get(id).name).join(', ') || 'nothing';
    this.addChat(null, `TRADE: ${o.from} gets ${names(o.get)}${o.cash < 0 ? ` + ${fmtLakhs(-o.cash)}` : ''}; ${o.to} gets ${names(o.give)}${o.cash > 0 ? ` + ${fmtLakhs(o.cash)}` : ''}.`);
    this.fx(this, { type: 'sold' });
    this.touch();
  }
  cancelTrade(userId, offerId) {
    const team = this.teamOf(userId);
    const o = this.offers.find((x) => x.id === Number(offerId));
    if (!o || o.status !== 'pending' || o.from !== team) throw new GameError('Nothing to cancel.');
    o.status = 'cancelled';
    this.touch();
  }
  cancelOffersWith(ids, reason, exceptId) {
    for (const o of this.offers) {
      if (o.status === 'pending' && o.id !== exceptId && [...o.give, ...o.get].some((id) => ids.includes(id))) {
        o.status = 'void';
        o.reason = reason;
      }
    }
  }
  toggleTradeReady(userId) {
    const team = this.teamOf(userId);
    this.requireTrading();
    if (this.tradeReady[team]) delete this.tradeReady[team];
    else this.tradeReady[team] = true;
    this.checkMiniCountdown();
    this.touch();
  }
  // Everyone ready -> the mini auction starts on its own after 3 seconds (cancelled if someone un-readies)
  checkMiniCountdown() {
    const all = this.claimedTeams.length && this.claimedTeams.every((t) => this.tradeReady[t]);
    if (all && !this.miniStartsAt) {
      this.miniStartsAt = Date.now() + MINI_COUNTDOWN_MS;
      this.addChat(null, 'Everyone is ready. Mini auction starts in 3 seconds.');
      this._miniTimer = setTimeout(() => {
        this.miniStartsAt = null;
        if (this.status !== 'trading') return;
        try { this.launchMini(this.defaultMiniMode()); } catch (e) { this.addChat(null, e.message); this.touch(); }
      }, MINI_COUNTDOWN_MS);
    } else if (!all && this.miniStartsAt) {
      clearTimeout(this._miniTimer);
      this.miniStartsAt = null;
      this.addChat(null, 'Mini auction countdown cancelled: someone is not ready.');
    }
  }
  // released + starred players if there are any, otherwise the full unsold pool
  defaultMiniMode() {
    const any = this.released.length || this.claimedTeams.some((t) => (this.wishlists[t] || []).some((id) => !this.sold[id]));
    return any ? 'starred' : 'full';
  }
  startMini(userId, mode) {
    this.requireHost(userId);
    this.requireTrading();
    this.launchMini(mode);
  }
  launchMini(mode) {
    clearTimeout(this._miniTimer);
    this.miniStartsAt = null;
    const unsoldIds = [...this.catalog.keys()].filter((id) => !this.sold[id]);
    let ids = unsoldIds;
    if (mode === 'starred') {
      const want = new Set(this.released);
      for (const t of this.claimedTeams) for (const id of this.wishlists[t] || []) want.add(id);
      ids = unsoldIds.filter((id) => want.has(id));
      if (!ids.length) throw new GameError('Nothing released or starred. Use the full pool or star some players.');
    }
    const players = ids.map((id) => this.catalog.get(id));
    const queue = buildQueue(players, { ...this.settings, poolSize: 'full' });
    // released players open the mini auction, like the real thing's headline names
    const rel = new Set(this.released);
    this.queue = [
      ...queue.filter((q) => rel.has(q.id)).map((q) => ({ id: q.id, set: 'Released players' })),
      ...queue.filter((q) => !rel.has(q.id)).map((q) => ({ id: q.id, set: `Mini · ${q.set}` })),
    ];
    for (const o of this.offers) if (o.status === 'pending') o.status = 'void';
    // RTM cards: up to 2 per team, only for teams that released someone
    this.rtmCards = {};
    for (const t of this.claimedTeams) {
      const rel = Object.values(this.releasedFrom).filter((r) => r.team === t).length;
      this.rtmCards[t] = Math.min(CAMPAIGN.rtmCards, rel);
    }
    this.totalInPool = this.queue.length;
    this.stage = 'mini';
    this.status = 'auction';
    this.round = 'main';
    this.unsold = [];
    this.done = {};
    this.held = null;
    this.paused = false;
    for (const t of this.claimedTeams) this.wishlists[t] = [];
    const cards = this.claimedTeams.filter((t) => this.rtmCards[t]).map((t) => `${t} ${this.rtmCards[t]}`).join(', ');
    this.addChat(null, `Mini auction started with ${this.queue.length} players. Purses carry over from the mega auction and trades.${cards ? ` RTM cards for released players: ${cards}.` : ''}`);
    this.nextPlayer();
  }

  // ---------- after the final verdict ----------
  restartGame(userId) {
    this.requireHost(userId);
    if (this.status !== 'results' || !this.final) throw new GameError('Finish the current game first.');
    clearTimeout(this._rtmTimer);
    Object.assign(this, {
      takeovers: [],
      rtmCards: {}, clockMarks: [], status: 'lobby', stage: 'mega', gameNo: this.gameNo + 1, queue: [], totalInPool: 0, current: null, sold: {}, unsold: [],
      wishlists: {}, done: {}, paused: false, held: null, round: 'main', log: [], lineups: {}, result: null, megaResult: null,
      judgeError: null, votes: {}, cash: {}, released: [], releasedFrom: {}, offers: [], tradeReady: {}, final: false, ended: false,
      quiz: null, judgeStatus: null, _lineupsBefore: null,
      missions: {}, buys: {}, megaPurseLeft: {}, missionsScored: false, maxSale: 0, commentFlags: {}, botVote: null, startsAt: null, gameBonus: { mission: {}, oracle: {} }, skipVote: null, miniStartsAt: null,
    });
    store.clearPurchases(this.code);
    this.addChat(null, `New game #${this.gameNo}! Same room, fresh mega auction. The points table carries on. Teams can be changed in the lobby.`);
    this.touch();
  }
  // Host's escape hatch for a glitchy or false-started game: back to the lobby, same people and teams,
  // and this game counts for nothing (no points, no history)
  scrapGame(userId) {
    this.requireHost(userId);
    if (this.status === 'lobby') throw new GameError('The game hasn\'t started yet.');
    if (this.final && this.status === 'results') return this.restartGame(userId);
    for (const k of ['_timer', '_gapTimer', '_rtmTimer', '_botVoteTimer', '_startTimer', '_miniTimer']) clearTimeout(this[k]);
    this.clearBotTimers();
    this.pointsLog = this.pointsLog.filter((l) => l.gameNo !== this.gameNo);
    Object.assign(this, {
      takeovers: [],
      rtmCards: {}, clockMarks: [], status: 'lobby', stage: 'mega', queue: [], totalInPool: 0, current: null, sold: {}, unsold: [],
      wishlists: {}, done: {}, paused: false, held: null, round: 'main', log: [], lineups: {}, result: null, megaResult: null,
      judgeError: null, votes: {}, cash: {}, released: [], releasedFrom: {}, offers: [], tradeReady: {}, final: false, ended: false,
      quiz: null, judgeStatus: null, _lineupsBefore: null,
      missions: {}, buys: {}, megaPurseLeft: {}, missionsScored: false, maxSale: 0, commentFlags: {}, botVote: null, startsAt: null, gameBonus: { mission: {}, oracle: {} }, skipVote: null, miniStartsAt: null,
    });
    for (const m of this.members.values()) if (m.bot) m.marqueeCap = null;
    this.addChat(null, `🔁 Host restarted game #${this.gameNo}. Back to the lobby with full purses; that attempt doesn't count.`);
    this.touch();
  }
  endGame(userId) {
    this.requireHost(userId);
    if (this.status !== 'results' || !this.final) throw new GameError('Finish the current game first.');
    this.ended = true;
    this.addChat(null, 'Host ended the game. GG!');
    this.touch();
  }

  // ---------- team building ----------
  squadPlayers(team) {
    return this.squad(team).map((s) => ({ ...this.catalog.get(s.id), price: s.price }));
  }
  saveLineup(userId, lineup, submit) {
    const team = this.teamOf(userId);
    if (this.status !== 'building') throw new GameError('Team building is not open.');
    const squad = this.squadPlayers(team);
    const clean = validateLineup(lineup, squad, this.settings, !!submit);
    this.lineups[team] = { ...clean, submitted: !!submit };
    store.saveLineup(this.code, team, clean, !!submit);
    this.touch();
  }
  unsubmit(userId) {
    const team = this.teamOf(userId);
    if (this.status !== 'building') throw new GameError('Team building is not open.');
    if (this.lineups[team]) this.lineups[team].submitted = false;
    this.touch();
  }
  backToAuction(userId) {
    this.requireHost(userId);
    if (this.status !== 'building') throw new GameError('Can only reopen from team building.');
    this.status = 'auction';
    this.round = 'accelerated';
    this.held = 'exhausted';
    this.addChat(null, 'Host reopened the auction. Star players for an accelerated round.');
    this.touch();
  }
  // Locks every team's lineup (auto-picking for anyone who didn't submit) and returns judge input
  buildJudgeEntries({ lock = true } = {}) {
    const teams = this.claimedTeams.filter((t) => this.squad(t).length > 0);
    if (!teams.length) throw new GameError('Nobody bought anyone!');
    return teams.map((t) => {
      const squad = this.squadPlayers(t);
      let lu = this.lineups[t];
      let auto = false;
      if (!lu || !lu.submitted) {
        try {
          lu = validateLineup(lu || {}, squad, this.settings, true);
        } catch {
          lu = autoLineup(squad, this.settings);
          auto = true;
        }
      }
      if (lock) this.lineups[t] = { ...lu, submitted: true, auto };
      const owner = [...this.members.values()].find((m) => m.team === t);
      return { team: TEAMS.find((x) => x.code === t), owner: owner?.name, squad, lineup: lu, autoPicked: auto, stats: this.teamStats(t), round1: this.round1For(t, lu) };
    });
  }
  // For the final verdict: the team's mega auction verdict and what changed since
  round1For(t, lu) {
    const mr = this.megaResult;
    if (this.stage !== 'mini' || !mr) return null;
    const i = mr.teams.findIndex((x) => x.team === t);
    const name = (id) => (this.catalog.get(id) || this.catalog.get(Number(id)) || this.catalog.get(String(id)))?.name || id;
    const priced = (id, price) => `${name(id)} (${fmtLakhs(price)})`;
    const tradedIn = [];
    const tradedOut = [];
    for (const l of this.log) {
      if (l.type !== 'trade') continue;
      if (l.from === t) { tradedIn.push(...l.get.map(name)); tradedOut.push(...l.give.map(name)); }
      if (l.to === t) { tradedIn.push(...l.give.map(name)); tradedOut.push(...l.get.map(name)); }
    }
    const oldXi = mr.lineups?.[t]?.xi || [];
    return {
      winner: mr.winner,
      of: mr.teams.length,
      score: i >= 0 ? mr.teams[i].score : null,
      rank: i >= 0 ? i + 1 : null,
      verdict: i >= 0 ? mr.teams[i].verdict : '',
      released: Object.entries(this.releasedFrom).filter(([, r]) => r.team === t).map(([id, r]) => priced(id, r.price)),
      bought: (this.buys[t] || []).filter((b) => b.stage === 'mini').map((b) => priced(b.id, b.price)),
      tradedIn,
      tradedOut,
      xiIn: lu.xi.filter((id) => !oldXi.includes(id)).map(name),
      xiOut: oldXi.filter((id) => !lu.xi.includes(id)).map(name),
    };
  }
  // ---------- judging ----------
  // The host opens judging: every XI locks, the room gets a verdict code and a guessing game,
  // and the host fetches the verdict from their own ChatGPT / Claude (or uses the built-in scorer).
  startJudging(userId) {
    this.requireHost(userId);
    if (this.status !== 'building') throw new GameError('Judging starts after team building.');
    this._lineupsBefore = JSON.parse(JSON.stringify(this.lineups)); // put back if judging is cancelled
    const entries = this.buildJudgeEntries();
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = `GAV-${Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('')}`;
    this.status = 'judging';
    this.judgeError = null;
    this.judgeStatus = { kind: 'paste', code, startedAt: Date.now() };
    this.quiz = entries.length >= 2 ? { qids: quiz.drawQuestions(entries.length), picks: {} } : null;
    this.addChat(null, `${this.members.get(this.hostId)?.name || 'The host'} is getting the verdict. XIs are locked. Make your guesses!`);
    this.fx(this, { type: 'judging' });
    this.touch();
  }
  // The prompt the host copies into their AI app
  judgePrompt(userId, buildPrompt) {
    this.requireHost(userId);
    if (this.status !== 'judging') throw new GameError('Start judging first.');
    // The host is about to see the AI's answer, so every guess locks now
    if (this.quiz && !this.quiz.locked) {
      this.quiz.locked = true;
      this.addChat(null, 'Guesses are locked. The host is asking the AI judge now.');
      this.touch();
    }
    return buildPrompt(this.buildJudgeEntries({ lock: false }), this.judgeStatus?.code);
  }
  // Host pastes the AI's whole answer back
  judgeManual(userId, text, parseReply) {
    this.requireHost(userId);
    if (this.status !== 'judging') throw new GameError('Start judging first.');
    text = String(text || '');
    const entries = this.buildJudgeEntries({ lock: false });
    let result;
    try {
      result = parseReply(text, entries, this.judgeStatus?.code);
    } catch (e) {
      throw new GameError(e.message);
    }
    result.raw = text.slice(0, 40000);
    this.applyResult(result, 'manual');
  }
  // Instant backup: the built-in scorer
  judgeBuiltin(userId, heuristicJudge) {
    this.requireHost(userId);
    if (this.status === 'building') this.startJudging(userId);
    if (this.status !== 'judging') throw new GameError('Judging starts after team building.');
    this.applyResult(heuristicJudge(this.buildJudgeEntries({ lock: false })), 'offline');
  }
  guess(userId, qid, team) {
    if (this.status !== 'judging' || !this.quiz) throw new GameError('Guesses are closed.');
    if (this.quiz.locked) throw new GameError('Guesses locked when the host copied the prompt.');
    const m = this.memberOf(userId);
    if (m.bot) throw new GameError('Bots do not guess.');
    if (!this.quiz.qids.includes(qid)) throw new GameError('Unknown question.');
    if (team !== null && !this.lineups[team]) throw new GameError('That team is not in the verdict.');
    const mine = (this.quiz.picks[userId] = this.quiz.picks[userId] || {});
    if (team === null) delete mine[qid];
    else mine[qid] = team;
    this.touch();
  }
  stopJudging(reason) {
    this.judgeStatus = null;
    this.quiz = null;
    this.restoreLineups();
    this.status = 'building';
    this.judgeError = reason || null;
    this.touch();
  }
  restoreLineups() {
    if (this._lineupsBefore) this.lineups = this._lineupsBefore;
    this._lineupsBefore = null;
  }
  cancelJudge(userId) {
    this.requireHost(userId);
    if (this.status !== 'judging') throw new GameError('Judging is not open.');
    this.stopJudging(null);
    this.addChat(null, 'Host cancelled judging. XIs are open again.');
  }
  applyResult(result, judge) {
    this.judgeError = null;
    const ownerOf = (t) => [...this.members.values()].find((m) => m.team === t)?.name;
    const awards = computeAwards({ catalog: this.catalog, sold: this.sold, log: this.log, lineups: this.lineups, result, ownerOf });
    this.result = { ...result, awards, judge, ts: Date.now(), stage: this.stage, gameNo: this.gameNo, lineups: JSON.parse(JSON.stringify(this.lineups)) };
    if (this.quiz) {
      const names = Object.fromEntries([...this.members.values()].map((m) => [m.userId, m.name]));
      this.result.quiz = quiz.scoreQuiz(this.quiz, this.result, names);
      // Oracle: a badge, plus 1 room point for the Oracle's team (once per round, ties all get it)
      const bonus = [];
      for (const uid of this.result.quiz.oracles) {
        this.oracles[uid] = (this.oracles[uid] || 0) + 1;
        const m = this.members.get(uid);
        if (m?.team && !m.bot && !bonus.includes(m.team)) {
          bonus.push(m.team);
          this.points[m.team] = (this.points[m.team] || 0) + CAMPAIGN.oraclePoints;
          this.oraclePts[m.team] = (this.oraclePts[m.team] || 0) + CAMPAIGN.oraclePoints;
          this.gameBonus.oracle[m.team] = (this.gameBonus.oracle[m.team] || 0) + CAMPAIGN.oraclePoints;
        }
      }
      this.result.quiz.bonusTeams = bonus;
    }
    this.quiz = null;
    this.judgeStatus = null;
    this._lineupsBefore = null;
    this.result.rivalries = this.rivalries();
    this.addPoints(this.result);
    store.saveResult(this.code, this.gameNo, this.stage, judge, this.result);
    this.status = 'results';
    this.votes = {};
    if (this.stage === 'mega') this.megaResult = this.result;
    else this.final = true;
    if (this.final) this.scoreMissions();
    if (this.final) this.history.unshift({ gameNo: this.gameNo, winner: this.result.winner, ts: Date.now() });
    this.fx(this, { type: 'results' });
    this.touch();
  }
  // Room points: the top team in each verdict gets 10, everyone else loses 1 per 3 judge
  // points behind (never below 1), so close finishes stay close and blowouts show
  addPoints(result) {
    const teams = [...(result.teams || [])].sort((a, b) => b.score - a.score);
    const top = teams[0]?.score ?? 0;
    const rows = teams.map((t, i) => {
      const pts = gapPoints(t.score, top);
      this.points[t.team] = (this.points[t.team] || 0) + pts;
      return { team: t.team, rank: i + 1, pts, score: t.score };
    });
    this.pointsLog.push({ label: `G${this.gameNo} ${this.stage === 'mini' ? 'final' : 'mega'}`, gameNo: this.gameNo, stage: this.stage, rows });
  }
  // ---------- secret missions, rivalries, commentator ----------
  missionCtx(team) {
    const buys = (this.buys[team] || []).map((b) => ({ ...b, p: this.catalog.get(b.id), basePrice: this.catalog.get(b.id)?.basePrice }));
    return { team, buys, megaPurseLeft: this.megaPurseLeft[team], purseLeft: this.teamStats(team).purseLeft };
  }
  missionFor(team) {
    const id = this.missions[team];
    return id ? missions.checkMission(id, this.missionCtx(team)) : null;
  }
  // Once the game is final: completed missions add their points to the room table
  scoreMissions() {
    if (this.missionsScored || !this.result) return;
    this.missionsScored = true;
    const ownerOf = (t) => [...this.members.values()].find((m) => m.team === t && !m.bot)?.name || t;
    const list = Object.keys(this.missions).map((team) => {
      const m = this.missionFor(team);
      if (m.done) {
        this.points[team] = (this.points[team] || 0) + CAMPAIGN.missionPoints;
        this.missionPts[team] = (this.missionPts[team] || 0) + CAMPAIGN.missionPoints;
        this.gameBonus.mission[team] = CAMPAIGN.missionPoints;
      }
      return { team, owner: ownerOf(team), text: m.text, done: m.done, progress: m.progress, pts: m.done ? CAMPAIGN.missionPoints : 0 };
    });
    this.result.missions = list;
    if (list.length) this.addChat(null, `Secret missions revealed: ${list.filter((x) => x.done).length} of ${list.length} completed.`);
    // game champion(s): most points this game. A trophy for the owner (ties share it).
    const tot = this.gameTotals();
    const top = tot[0]?.points;
    const champs = tot.filter((x) => x.points === top);
    const names = [];
    for (const c of champs) {
      const m = [...this.members.values()].find((x) => x.team === c.team);
      if (!m) continue;
      this.trophies[m.userId] = (this.trophies[m.userId] || 0) + 1;
      names.push(`${m.name} (${c.team})`);
    }
    if (names.length) this.addChat(null, `👑 Game ${this.gameNo} champion${names.length > 1 ? 's' : ''}: ${names.join(', ')} with ${top} points.`);
    try {
      this.result.highlights = this.highlights();
    } catch (e) {
      console.error('could not work out highlights', this.code, e.message);
    }
    try {
      this.onGameFinal?.(this.gameLines(tot), this.gameSummary());
    } catch (e) {
      console.error('could not record game history', this.code, e.message);
    }
  }
  // The group season as this player sees it (set by the server for group rooms)
  seasonFor(uid) {
    const s = this.season;
    if (!s) return null;
    const rows = s.rows.map((r, i) => ({ name: r.name, points: r.points, move: r.move ?? null, me: r.uid === uid, rank: i + 1, crest: this.crests?.[r.uid] || null }));
    const me = rows.find((r) => r.me);
    return { code: s.code, name: s.name, no: s.no, games: s.games, of: s.of, complete: s.complete, champion: s.champion, rows, me: me ? { rank: me.rank, points: me.points } : null };
  }
  // Who owns a team right now (human or bot)
  ownerOf(team) {
    return [...this.members.values()].find((m) => m.team === team) || null;
  }
  // The final squad of a team, with what was paid
  squadOf(team) {
    return Object.entries(this.sold).filter(([, s]) => s.team === team)
      .map(([id, s]) => ({ ...(this.catalog.get(Number(id)) || this.catalog.get(id)), price: s.price })).filter((p) => p.name);
  }
  // Three highlight cards for the final results: the biggest bidding war, and the cheapest of the
  // judge's best buys and the priciest of its worst buys (so no player rating is ever shown)
  highlights() {
    const all = Object.entries(this.buys).flatMap(([team, list]) => list.map((b) => ({ ...b, team })));
    const warBuy = all.filter((b) => (b.bidders || []).length >= 2)
      .sort((a, b) => b.bidders.length - a.bidders.length || (b.bids || 0) - (a.bids || 0) || b.price - a.price)[0];
    const war = warBuy ? {
      player: this.catalog.get(warBuy.id)?.name || warBuy.id, team: warBuy.team, price: warBuy.price,
      teams: warBuy.bidders.length, bids: warBuy.bids || null, owner: this.ownerOf(warBuy.team)?.name || null,
    } : null;
    const picks = (field) => {
      const out = [];
      for (const t of this.result?.teams || []) {
        const p = findNamed(t[field], this.squadOf(t.team));
        if (p) out.push({ player: p.name, team: t.team, price: p.price, owner: this.ownerOf(t.team)?.name || null, ownerUid: this.ownerOf(t.team)?.bot ? null : this.ownerOf(t.team)?.userId || null });
      }
      return out;
    };
    const steal = picks('bestBuy').sort((a, b) => a.price - b.price)[0] || null;
    const overpay = picks('worstBuy').sort((a, b) => b.price - a.price)[0] || null;
    return { war, steal, overpay };
  }
  // Totals for this game, saved for the group's season wrapped
  gameSummary() {
    const all = Object.values(this.buys).flat();
    return {
      roomCode: this.code, gameNo: this.gameNo, ts: Date.now(), groupCode: this.groupCode || null,
      spend: all.reduce((a, b) => a + (b.price || 0), 0), sold: all.length,
      wars: all.filter((b) => (b.bidders || []).length >= 3).length,
      trades: (this.offers || []).filter((o) => o.status === 'accepted').length,
      highlights: this.result?.highlights || null,
    };
  }
  // One history line per human owner for this finished game (goes to their profile)
  gameLines(tot = this.gameTotals()) {
    const top = tot[0]?.points;
    const logs = this.pointsLog.filter((l) => l.gameNo === this.gameNo);
    const score = (stage, team) => logs.find((l) => l.stage === stage)?.rows.find((r) => r.team === team)?.score ?? null;
    const pts1 = (stage, team) => logs.find((l) => l.stage === stage)?.rows.find((r) => r.team === team)?.pts ?? null;
    const lines = [];
    for (const m of this.members.values()) {
      if (m.bot || !m.team) continue;
      const i = tot.findIndex((x) => x.team === m.team);
      if (i < 0) continue;
      const pts = tot[i].points;
      const best = (this.buys[m.team] || []).reduce((a, b) => (!a || b.price > a.price ? b : a), null);
      lines.push({
        uid: m.userId, roomCode: this.code, gameNo: this.gameNo, ts: Date.now(), name: m.name, team: m.team,
        rank: 1 + tot.filter((x) => x.points > pts).length, of: tot.length, points: pts, champion: pts === top,
        oracles: this.gameBonus.oracle?.[m.team] || 0,
        mission: this.missions[m.team] ? !!this.gameBonus.mission?.[m.team] : null,
        megaScore: score('mega', m.team), finalScore: score('mini', m.team),
        bestBuy: best ? `${this.catalog.get(best.id)?.name || best.id} (${fmtLakhs(best.price)})` : null,
        bestBuyPrice: best?.price ?? null,
        megaPoints: pts1('mega', m.team), finalPoints: pts1('mini', m.team),
        missionText: this.missions[m.team] ? this.missionFor(m.team)?.text || null : null,
      });
    }
    return lines;
  }
  // Who beat whom in bidding wars this game: [{ a, b, aWins, bWins }] for the hottest pairs
  rivalries() {
    const wins = {};
    for (const [team, list] of Object.entries(this.buys)) {
      for (const b of list) {
        if (!b.bidders.includes(team) || b.bidders.length < 2) continue;
        for (const other of b.bidders) if (other !== team) wins[`${team}>${other}`] = (wins[`${team}>${other}`] || 0) + 1;
      }
    }
    const pairs = {};
    for (const [k, n] of Object.entries(wins)) {
      const [w, l] = k.split('>');
      const key = [w, l].sort().join('|');
      const p = (pairs[key] = pairs[key] || { a: [w, l].sort()[0], b: [w, l].sort()[1], aWins: 0, bWins: 0 });
      if (w === p.a) p.aWins += n; else p.bWins += n;
    }
    return Object.values(pairs).filter((p) => p.aWins + p.bWins >= 2)
      .map((p) => (p.bWins > p.aWins ? { a: p.b, b: p.a, aWins: p.bWins, bWins: p.aWins } : p))
      .sort((x, y) => y.aWins + y.bWins - (x.aWins + x.bWins)).slice(0, 3);
  }
  // One line in chat for a big moment: record buy, bidding war, steal, or a team running dry
  commentate(c, team, price) {
    const p = this.catalog.get(c.id);
    const say = (t) => this.addChat(null, `🎙️ ${t}`);
    const record = price >= 1000 && price > this.maxSale;
    this.maxSale = Math.max(this.maxSale, price);
    const f = this.commentFlags;
    f.sales = (f.sales || 0) + 1;
    if (record) return say(`Record buy of the night: ${fmtLakhs(price)} for ${p.name} (${team}).`);
    // wars and steals: at most one line every 4 sales so chat doesn't fill up
    const quiet = f.sales - (f.lastLine || -99) < 4;
    if (!quiet && (c.bidders || []).length >= 3 && (c.bidCount || 0) >= 8) {
      f.lastLine = f.sales;
      return say(`What a fight: ${c.bidders.length} teams, ${c.bidCount} bids. ${team} win ${p.name} at ${fmtLakhs(price)}.`);
    }
    if (!quiet && p.rating >= 82 && price <= fairPrice(p.rating) * 0.25) {
      f.lastLine = f.sales;
      return say(`Steal! ${p.name} to ${team} for just ${fmtLakhs(price)}.`);
    }
    const st = this.teamStats(team);
    const slots = this.settings.minSquad - st.count;
    if (st.purseLeft < 300 && slots >= 4 && !this.commentFlags[`dry:${team}`]) {
      this.commentFlags[`dry:${team}`] = true;
      return say(`${team} down to ${fmtLakhs(st.purseLeft)} with ${slots} slots left to fill 😬`);
    }
  }
  // This game's total per team: verdict points + mission + Oracle. Decides the game champion.
  gameTotals() {
    const tot = {};
    for (const l of this.pointsLog.filter((x) => x.gameNo === this.gameNo)) for (const r of l.rows) tot[r.team] = (tot[r.team] || 0) + r.pts;
    for (const k of ['mission', 'oracle']) for (const [t, v] of Object.entries(this.gameBonus[k] || {})) tot[t] = (tot[t] || 0) + v;
    return Object.entries(tot).map(([team, points]) => ({ team, points })).sort((a, b) => b.points - a.points);
  }
  standings() {
    const teams = new Set([...Object.keys(this.points), ...this.claimedTeams]);
    const last = this.pointsLog[this.pointsLog.length - 1];
    const lastRank = (t) => last?.rows.find((r) => r.team === t)?.rank ?? 99;
    return [...teams].map((team) => ({ team, points: this.points[team] || 0, mission: this.missionPts[team] ?? null, oracle: this.oraclePts[team] ?? null }))
      .sort((a, b) => b.points - a.points || lastRank(a.team) - lastRank(b.team));
  }


  // ---------- state & persistence ----------
  touch(save = true) {
    // game clock: remember when each stage started (mega auction, XIs, judging, trades, mini...)
    if (this.status !== this._lastStatus || this.stage !== this._lastStage) {
      if (this.status !== 'lobby' && this.status !== 'ended') this.clockMarks.push({ status: this.status, stage: this.stage, at: Date.now() });
      this._lastStatus = this.status;
      this._lastStage = this.stage;
    }
    this.emit(this);
    if (save) this.scheduleSave();
  }
  // save right away (shutdown)
  saveNow() {
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    try {
      store.saveRoom(this.code, this.hostId, this.status, this.settings, this.toJSON(), this.createdAt);
    } catch (e) {
      console.error('save failed', this.code, e.message);
    }
  }
  scheduleSave() {
    if (this._saveTimer || this.closed) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      try {
        store.saveRoom(this.code, this.hostId, this.status, this.settings, this.toJSON(), this.createdAt);
      } catch (e) {
        console.error('save failed', this.code, e.message);
      }
    }, 400);
  }
  toJSON() {
    return {
      status: this.status, settings: this.settings, queue: this.queue, totalInPool: this.totalInPool,
      current: this.current, sold: this.sold, unsold: this.unsold, wishlists: this.wishlists, done: this.done,
      paused: this.paused, held: this.held, round: this.round, log: this.log, chat: this.chat,
      lineups: this.lineups, result: this.result, createdAt: this.createdAt, clockMarks: this.clockMarks,
      gameNo: this.gameNo, stage: this.stage, megaResult: this.megaResult, votes: this.votes, cash: this.cash,
      released: this.released, releasedFrom: this.releasedFrom, offers: this.offers, tradeReady: this.tradeReady,
      final: this.final, ended: this.ended, history: this.history, offerSeq: this._offerSeq,
      points: this.points, pointsLog: this.pointsLog, rtmCards: this.rtmCards,
      botVote: this.botVote || null, startsAt: this.startsAt || null, quiz: this.quiz, oracles: this.oracles, trophies: this.trophies, homeHost: this.homeHost || null, missions: this.missions, buys: this.buys, megaPurseLeft: this.megaPurseLeft,
      missionsScored: this.missionsScored, missionPts: this.missionPts, oraclePts: this.oraclePts, gameBonus: this.gameBonus, skipVote: this.skipVote || null, maxSale: this.maxSale, commentFlags: this.commentFlags, judgeStatus: this.judgeStatus || null, lineupsBefore: this._lineupsBefore || null,
      groupCode: this.groupCode || null, groupName: this.groupName || null,
      members: [...this.members.values()].map(({ sockets, ...m }) => m),
    };
  }
  static fromJSON(code, hostId, data, catalog, emit) {
    const r = new Room({ code, hostId, catalog, emit });
    Object.assign(r, {
      status: data.status, settings: { ...DEFAULT_SETTINGS, ...data.settings, ...FIXED_RULES }, queue: data.queue || [],
      groupCode: data.groupCode || null, groupName: data.groupName || null,
      totalInPool: data.totalInPool || 0, current: data.current, sold: data.sold || {}, unsold: data.unsold || [],
      wishlists: data.wishlists || {}, done: data.done || {}, held: data.held || null, round: data.round || 'main',
      log: data.log || [], chat: data.chat || [], lineups: data.lineups || {}, result: data.result || null,
      createdAt: data.createdAt || Date.now(),
      gameNo: data.gameNo || 1, stage: data.stage || 'mega', megaResult: data.megaResult || null, votes: data.votes || {},
      cash: data.cash || {}, released: data.released || [], releasedFrom: data.releasedFrom || {}, offers: data.offers || [],
      tradeReady: data.tradeReady || {}, final: !!data.final, ended: !!data.ended, history: data.history || [],
      _offerSeq: data.offerSeq || 1, clockMarks: data.clockMarks || [], _lastStatus: data.status, _lastStage: data.stage,
      points: data.points || {}, pointsLog: data.pointsLog || [], rtmCards: data.rtmCards || {},
      botVote: data.botVote || null, startsAt: data.startsAt || null, quiz: data.quiz || null, oracles: data.oracles || {}, trophies: data.trophies || {}, homeHost: data.homeHost || null, missions: data.missions || {}, buys: data.buys || {},
      megaPurseLeft: data.megaPurseLeft || {}, missionsScored: !!data.missionsScored, missionPts: data.missionPts || {}, oraclePts: data.oraclePts || {},
      gameBonus: data.gameBonus || { mission: {}, oracle: {} }, skipVote: data.skipVote || null,
      maxSale: data.maxSale || 0, commentFlags: data.commentFlags || {}, judgeStatus: data.judgeStatus || null, _lineupsBefore: data.lineupsBefore || null,
    });
    for (const m of data.members || []) r.members.set(m.userId, { ...m, sockets: new Set() });
    // judging survives a restart (the host is pasting an answer, nothing runs on the server)
    if (r.status === 'judging' && !r.judgeStatus) r.status = 'building';
    if (r.status === 'auction') {
      // Come back paused after a server restart; the host resumes.
      r.paused = true;
      if (r.current && r.current.phase === 'bidding') r.current.remaining = Math.max(r.current.duration || 5000, 5000);
      else if (r.current) r.current.pendingNext = true;
    }
    // players removed from the pool since this room was saved (pulled out of the IPL) don't come up
    r.queue = r.queue.filter((q) => catalog.has(q.id));
    r.unsold = r.unsold.filter((id) => catalog.has(id));
    for (const t of Object.keys(r.wishlists)) r.wishlists[t] = r.wishlists[t].filter((id) => catalog.has(id));
    if (r.current && !catalog.has(r.current.id) && r.status === 'auction') { r.current = null; r.held = null; }
    return r;
  }

  stateFor(userId) {
    const me = this.members.get(userId);
    const myTeam = me?.team || null;
    const c = this.current;
    const teams = TEAMS.map((t) => {
      const owner = [...this.members.values()].find((m) => m.team === t.code);
      const st = this.teamStats(t.code);
      return {
        ...t,
        owner: owner ? { userId: owner.userId, name: owner.name, online: owner.bot ? true : owner.sockets.size > 0, ...(owner.bot ? { bot: true } : {}) } : null,
        ...st,
        players: this.squad(t.code),
        done: !!this.done[t.code],
        lineupSubmitted: !!this.lineups[t.code]?.submitted,
        voted: t.code in this.votes ? this.votes[t.code] : null,
        tradeReady: !!this.tradeReady[t.code],
      };
    });
    let current = null;
    if (c) {
      const min = c.phase === 'bidding' ? this.minNextBid() : null;
      current = {
        id: c.id, set: c.set, phase: c.phase, bid: c.bid, history: c.history, bidders: c.bidders, passes: c.passes, rtm: c.rtm || null,
        endsAt: c.endsAt, duration: c.duration, remaining: c.remaining ?? null, resultUntil: c.resultUntil || null,
        minBid: min, reason: c.reason || null,
        myBlock: myTeam && c.phase === 'bidding' ? this.canAfford(myTeam, min, this.catalog.get(c.id)) : null,
      };
    }
    return {
      code: this.code,
      serverNow: Date.now(),
      status: this.status,
      settings: this.settings,
      hostId: this.hostId,
      me: me ? { userId, name: me.name, team: myTeam, isHost: userId === this.hostId } : null,
      members: [...this.members.values()].map((m) => ({
        userId: m.userId, name: m.name, team: m.team, online: m.bot ? true : m.sockets.size > 0, isHost: m.userId === this.hostId,
        ...(m.bot ? { bot: true, style: this.status === 'results' ? bots.PERSONALITIES[m.personality] : null } : {}),
      })),
      maxBots: bots.MAX_BOTS,
      teams,
      current,
      paused: this.paused,
      held: this.held,
      round: this.round,
      upcoming: this.queue.slice(0, 12),
      sets: this.status === 'auction' ? this.groupSets(this.queue) : this.status === 'lobby' ? this.setsPreview() : [],
      queueLength: this.queue.length,
      remainingIds: this.queue.map((q) => q.id),
      totalInPool: this.totalInPool,
      unsold: this.unsold,
      log: this.log.slice(0, 60),
      chat: this.chat.slice(-50),
      myWishlist: myTeam ? this.wishlists[myTeam] || [] : [],
      // who-wants-whom stays secret in the live auction; counts only show once stars decide what comes back
      wishCounts: this.status === 'trading' || (this.status === 'auction' && this.round === 'accelerated') ? this.wishCounts() : {},
      starredTotal: ['auction', 'trading'].includes(this.status) ? Object.keys(this.wishCounts()).length : 0,
      myLineup: myTeam ? this.lineups[myTeam] || null : null,
      result: this.status === 'results' ? this.result : null,
      season: this.seasonFor(userId),
      groupName: this.groupName || null,
      crests: this.groupCode ? this.crests || {} : {},
      judgeError: this.judgeError,
      judgeStatus: this.status === 'judging' ? this.judgeStatus || null : null,
      quiz: this.status === 'judging' && this.quiz ? {
        questions: this.quiz.qids.map((id) => ({ id, text: quiz.QUESTIONS.find((q) => q.id === id)?.text || id })),
        teams: Object.keys(this.lineups).filter((t) => this.lineups[t]?.submitted),
        mine: this.quiz.picks[userId] || {},
        locked: !!this.quiz.locked,
        guessed: Object.values(this.quiz.picks).filter((p) => Object.keys(p).length >= this.quiz.qids.length).length,
        players: [...this.members.values()].filter((m) => !m.bot && (m.sockets.size > 0 || m.team)).length,
      } : null,
      oracles: this.oracles,
      trophies: this.trophies,
      takeovers: (this.takeovers || []).filter((r) => this.members.has(r.userId)).map((r) => ({ userId: r.userId, name: r.name, team: r.team })),
      gameTotals: this.status === 'results' ? this.gameTotals() : null,
      miniStartsAt: this.status === 'trading' ? this.miniStartsAt || null : null,
      skipVote: this.status === 'auction' && this.current ? {
        set: this.current.set,
        count: this.skipVote?.set === this.current.set ? this.humanTeams.filter((t) => this.skipVote.teams[t]).length : 0,
        total: this.humanTeams.length,
        mine: !!(myTeam && this.skipVote?.set === this.current.set && this.skipVote.teams[myTeam]),
      } : null,
      startsAt: this.status === 'auction' ? this.startsAt || null : null,
      botVote: this.botVote ? {
        endsAt: this.botVote.endsAt,
        yes: Object.values(this.botVote.votes).filter(Boolean).length,
        no: Object.values(this.botVote.votes).filter((x) => !x).length,
        total: this.humanTeams.length,
        mine: myTeam && myTeam in this.botVote.votes ? this.botVote.votes[myTeam] : null,
      } : null,
      myMission: myTeam && this.missions[myTeam] && !this.missionsScored ? this.missionFor(myTeam) : null,
      missionPoints: CAMPAIGN.missionPoints,
      clockMarks: this.clockMarks,
      hostOfflineSince: (() => { const h = this.members.get(this.hostId); return h && h.sockets.size === 0 ? h.offlineSince || null : null; })(),
      // XIs everyone can see once submitted (while others build, and while the judge works)
      publicLineups: ['building', 'judging'].includes(this.status) ? Object.fromEntries(Object.entries(this.lineups)
        .filter(([, l]) => l?.submitted).map(([t, l]) => [t, { xi: l.xi, impact: l.impact, captain: l.captain, vc: l.vc, wk: l.wk, auto: !!l.auto }])) : {},
      gameNo: this.gameNo,
      stage: this.stage,
      final: this.final,
      ended: this.ended,
      history: this.history.slice(0, 10),
      megaResult: this.status === 'results' && this.stage === 'mini' ? this.megaResult : null,
      released: this.released,
      offers: this.offers.slice(0, 60),
      voice: this.voiceList ? this.voiceList() : [],
      standings: this.standings(),
      pointsLog: this.pointsLog,
      rtmCards: this.rtmCards,
      rtmPerTeam: CAMPAIGN.rtmCards,
      // released players their old team can still win back with an RTM card in the mini auction
      rtmFrom: this.stage === 'mini' && this.status === 'auction'
        ? Object.fromEntries(Object.entries(this.releasedFrom).filter(([id, r]) => !this.sold[id] && (this.rtmCards[r.team] || 0) > 0).map(([id, r]) => [id, r.team]))
        : {},
    };
  }
  // Consecutive queue entries grouped into sets: [{ name, ids }]
  groupSets(queue) {
    const out = [];
    for (const q of queue) {
      const last = out[out.length - 1];
      if (last && last.name === q.set) last.ids.push(q.id);
      else out.push({ name: q.set, ids: [q.id] });
    }
    return out;
  }
  // The auction order is drawn in the lobby (and redrawn when pool settings change or the host
  // reshuffles), so the Sets tab shows exactly what's coming
  plannedQueue() {
    const key = `${this.settings.poolSize}:${this.settings.uncappedSets !== false}:${this.settings.shuffleSets !== false}`;
    if (this._previewKey !== key) {
      this._previewKey = key;
      this._planned = buildQueue([...this.catalog.values()], this.settings);
      this._preview = this.groupSets(this._planned);
    }
    return this._planned;
  }
  setsPreview() {
    this.plannedQueue();
    return this._preview;
  }
  reshuffle(userId) {
    this.requireHost(userId);
    if (this.status !== 'lobby') throw new GameError('The order is locked once the auction starts.');
    this._previewKey = null;
    this.addChat(null, 'Host reshuffled the auction order.');
    this.touch();
  }
  wishCounts() {
    const counts = {};
    for (const t of this.claimedTeams) for (const id of this.wishlists[t] || []) counts[id] = (counts[id] || 0) + 1;
    return counts;
  }
  dispose() {
    clearTimeout(this._timer);
    clearTimeout(this._gapTimer);
    clearTimeout(this._saveTimer);
    clearTimeout(this._hostTimer);
    clearTimeout(this._rtmTimer);
    clearTimeout(this._botVoteTimer);
    clearTimeout(this._startTimer);
    clearTimeout(this._miniTimer);
    this.clearBotTimers();
  }
}

module.exports = { Room, GameError };
