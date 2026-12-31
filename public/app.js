/* Gavel - IPL auction with friends. Vanilla JS client. */
(() => {
  'use strict';

  // ---------- utils ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmt = (l) => {
    if (l == null) return '-';
    if (l >= 100) {
      const cr = l / 100;
      return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/0$/, '')} Cr`;
    }
    return `₹${l} L`;
  };
  // same increments as the server (lakhs)
  const nextBidFrom = (cur) => cur + (cur < 100 ? 5 : cur < 200 ? 10 : cur < 300 ? 20 : 25);
  const pts = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  const FLAGS = { IND: '🇮🇳', AUS: '🇦🇺', ENG: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', SA: '🇿🇦', NZ: '🇳🇿', WI: '🌴', AFG: '🇦🇫', SL: '🇱🇰', BAN: '🇧🇩', IRE: '🇮🇪', ZIM: '🇿🇼' };
  const roleLabel = (p) => (p.role === 'BOWL' ? (p.bowlType === 'S' ? 'Spinner' : 'Pacer') : { BAT: 'Batter', WK: 'Keeper', AR: 'All-rounder' }[p.role]);
  // Gavel icon set + flatter cards (the old emoji look is gone)
  try { localStorage.removeItem('ipl_look'); } catch {}
  const NEW_LOOK = !!window.GavelIcons;
  if (NEW_LOOK) document.documentElement.classList.add('look-new');
  const roleIcon = (p) => (NEW_LOOK
    ? GavelIcons.svg(p.role === 'BOWL' ? (p.bowlType === 'S' ? 'spin' : 'pace') : { BAT: 'bat', WK: 'gloves', AR: 'allround' }[p.role] || 'bat')
    : p.role === 'BOWL' ? (p.bowlType === 'S' ? '🌀' : '🔥') : { BAT: '🏏', WK: '🧤', AR: '⚡' }[p.role]);
  const catOf = (p) => (p.role === 'BOWL' ? (p.bowlType === 'S' ? 'SPIN' : 'PACE') : p.role);

  // Patch DOM in place so buttons under a finger aren't replaced mid-click.
  function morph(el, html) {
    const tpl = document.createElement(el.tagName === 'TBODY' ? 'tbody' : 'div');
    tpl.innerHTML = html;
    if (NEW_LOOK) GavelIcons.iconize(tpl);
    patch(el, tpl);
  }
  function patch(a, b) {
    const an = [...a.childNodes];
    const bn = [...b.childNodes];
    for (let i = 0; i < bn.length; i++) {
      const x = an[i];
      const y = bn[i];
      if (!x) { a.appendChild(y); continue; }
      if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName || (x.nodeType === 1 && (x.id !== y.id || x.dataset.key !== y.dataset.key))) {
        a.replaceChild(y, x);
        continue;
      }
      if (x.nodeType !== 1) {
        if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue;
        continue;
      }
      if (x.hasAttribute('data-live')) continue;
      for (const at of [...x.attributes]) if (!y.hasAttribute(at.name)) x.removeAttribute(at.name);
      for (const at of [...y.attributes]) if (x.getAttribute(at.name) !== at.value) x.setAttribute(at.name, at.value);
      if (x.tagName === 'INPUT' && x !== document.activeElement && x.value !== y.value) x.value = y.value;
      patch(x, y);
    }
    for (let i = an.length - 1; i >= bn.length; i--) a.removeChild(an[i]);
  }

  if (NEW_LOOK) {
    const swap = () => GavelIcons.iconize(document.body);
    // only look at what changed, so ticking timers stay cheap
    new MutationObserver((list) => {
      const roots = new Set();
      for (const m of list) {
        if (m.type === 'characterData') { if (m.target.parentNode) roots.add(m.target.parentNode); continue; }
        for (const n of m.addedNodes) {
          if (n.nodeType === 3 && n.parentNode) roots.add(n.parentNode);
          else if (n.nodeType === 1 && n.isConnected) roots.add(n);
        }
      }
      for (const r of roots) if (r.isConnected) GavelIcons.iconize(r);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    document.addEventListener('DOMContentLoaded', swap);
  }
  // ---------- globals ----------
  let META = null;
  // Line icons in the game's own style (one stroke weight, rounded ends). The reaction bar keeps emojis.
  const ICON_PATHS = {
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    micOff: '<path d="M9 9V6a3 3 0 0 1 5.6-1.5M15 10v1a3 3 0 0 1-4.5 2.6M5 11a7 7 0 0 0 11.2 5.6M19 11a7 7 0 0 1-.6 2.8M12 18v3M3 3l18 18"/>',
    leave: '<path d="M14 7l5 5-5 5M19 12H9M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/>',
    people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19a6 6 0 0 1 12 0"/><path d="M16 5.3a3 3 0 0 1 0 5.4M18 19a6 6 0 0 0-2.6-5"/>',
    sound: '<path d="M4 10v4h3l5 4V6L7 10H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
    soundOff: '<path d="M4 10v4h3l5 4V6L7 10H4z"/><path d="M16 9l5 6M21 9l-5 6"/>',
    stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"/>',
  };
  const icon = (name, size = 18) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`;
  const P = new Map();
  // a player removed from the pool after a room was saved still shows up in old squads
  const pGet = P.get.bind(P);
  P.get = (id) => pGet(id) || { id, name: 'Withdrawn player', role: 'BAT', country: '', countryName: '', flag: '', rating: 50, bat: 50, bowl: 0, basePrice: 0, capped: true, overseas: false };
  const T = new Map();
  let S = null;
  let prevS = null;
  let clockOffset = 0;
  let view = null;
  const ui = {
    tab: 'sets',
    squadTeam: null,
    search: '',
    filter: 'ALL',
    homeTeam: null,
    draft: null,
    draftSig: null,
    muted: localStorage.getItem('ipl_muted') === '1',
    alerted: new Set(),
    joining: false,
  };
  const userId = localStorage.getItem('ipl_uid') || (() => {
    const id = 'u_' + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : Math.random().toString(36).slice(2) + Date.now().toString(36));
    localStorage.setItem('ipl_uid', id);
    return id;
  })();
  const routeCode = () => (location.pathname.match(/^\/room\/([A-Za-z0-9]{4,8})/) || [])[1]?.toUpperCase() || null;

  // Bandwidth: ask for changes-only updates, compressed when this browser can unpack deflate
  const canInflate = (() => {
    try { return typeof DecompressionStream === 'function' && !!new DecompressionStream('deflate-raw'); } catch { return false; }
  })();
  const socket = io({ transports: ['websocket', 'polling'], auth: { delta: 1, z: canInflate ? 1 : 0 } });
  const call = (ev, payload = {}, quiet = false) => new Promise((resolve) => {
    socket.timeout(8000).emit(ev, payload, (err, res) => {
      if (err) res = { ok: false, error: 'Connection hiccup. Try again.' };
      if (!res.ok && !quiet) toast(res.error);
      resolve(res);
    });
  });

  // key: a toast with the same key replaces the one on screen (e.g. one 'outbid' card, not a stack)
  function toast(text, ok = false, key = null, ms = 3200) {
    const box = $('#toasts');
    const same = [...box.children].find((x) => (key ? x.dataset.key === key : x.textContent === text));
    if (same) {
      same.textContent = text;
      same.className = 'toast' + (ok ? ' ok' : '');
      clearTimeout(same._t);
      same._t = setTimeout(() => same.remove(), ms);
      return;
    }
    while (box.children.length >= 3) box.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = 'toast' + (ok ? ' ok' : '');
    if (key) el.dataset.key = key;
    el.textContent = text;
    box.appendChild(el);
    el._t = setTimeout(() => el.remove(), ms);
  }
  function confirmBox(title, body, okLabel = 'Confirm', danger = false) {
    return new Promise((resolve) => {
      const root = $('#modal-root');
      root.innerHTML = `<div class="modal-back"><div class="modal card"><h3>${esc(title)}</h3><p class="muted">${body}</p>
        <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-x="0">Cancel</button>
        <button class="btn ${danger ? 'red' : 'gold'}" data-x="1">${esc(okLabel)}</button></div></div></div>`;
      root.onclick = (e) => {
        const x = e.target.closest('[data-x]')?.dataset.x;
        if (x == null && !e.target.classList.contains('modal-back')) return;
        root.innerHTML = '';
        root.onclick = null;
        resolve(x === '1');
      };
    });
  }

  // ---------- sound ----------
  let actx = null;
  const audio = () => {
    if (ui.muted) return null;
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
    }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  };
  function tone(freq, dur, type = 'sine', vol = 0.15, delay = 0, slideTo = null) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + delay;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  const sfx = {
    bid: () => tone(880, 0.08, 'triangle', 0.12),
    player: () => { tone(660, 0.12, 'sine', 0.1); tone(990, 0.18, 'sine', 0.1, 0.1); },
    sold: () => { tone(160, 0.25, 'square', 0.18, 0, 60); tone(160, 0.3, 'square', 0.2, 0.22, 50); tone(1320, 0.4, 'triangle', 0.08, 0.45); },
    unsold: () => tone(300, 0.35, 'sine', 0.1, 0, 180),
    tick: () => tone(1500, 0.03, 'square', 0.04),
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.12, i * 0.12)),
  };
  document.addEventListener('pointerdown', () => audio(), { once: true });

  // ---------- socket events ----------
  socket.on('connect', () => {
    const conn = $('#conn');
    if (conn) conn.innerHTML = '';
    const code = S?.code || routeCode();
    const name = localStorage.getItem('ipl_name');
    if (code && name && (S || localStorage.getItem('ipl_last') === code)) joinRoom(code, name, true);
  });
  socket.on('room:ended', ({ by }) => {
    localStorage.removeItem('ipl_last');
    leaveLocal();
    toast(`${by || 'The host'} ended the room. Start a new one any time.`);
  });
  socket.on('disconnect', () => {
    const el = $('#conn');
    if (el) el.innerHTML = '<span class="chip red">Reconnecting…</span>';
  });
  // changes-only updates: rebuild the full state, one message at a time and in order
  let stateQ = Promise.resolve();
  const inflate = async (buf) => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  const applyPatch = (msg) => {
    if (!msg.f && !S) { socket.emit('state:resync'); return; }
    const st = msg.f ? {} : { ...S };
    Object.assign(st, msg.p);
    if (msg.d) for (const k of msg.d) delete st[k];
    onState(st);
  };
  socket.on('sd', (txt) => { stateQ = stateQ.then(() => applyPatch(JSON.parse(txt))).catch((e) => console.error(e)); });
  socket.on('sz', (buf) => { stateQ = stateQ.then(async () => applyPatch(JSON.parse(await inflate(buf)))).catch((e) => console.error(e)); });
  socket.on('state', (st) => { stateQ = stateQ.then(() => onState(st)); });
  function onState(st) {
    clockOffset = st.serverNow - Date.now();
    prevS = S;
    S = st;
    onStateChange();
    render();
    if (S.status !== 'auction') ui.misShown = false;
    else if (S.myMission && !ui.misShown) { ui.misShown = true; setTimeout(missionIntro, 400); }
    // never let the mission pop-up cover a live player
    if (S.current && $('.mission-modal')) $('#modal-root').innerHTML = '';
    starAlertCheck();
    renderVoice();
    renderReactBar();
    renderSeatBanner();
    renderTakeover();
    renderMiniBid();
    syncWakeLock();
  }
  socket.on('fx', (fx) => {
    if (fx.type === 'bid') sfx.bid();
    else if (fx.type === 'sold') sfx.sold();
    else if (fx.type === 'unsold') sfx.unsold();
    else if (fx.type === 'player') sfx.player();
    if (fx.type === 'rtm') {
      sfx.player();
      if (S?.me?.team === fx.team) { navigator.vibrate?.([60, 40, 60]); toast(`RTM card? Decide now`, true); }
    }
    if (fx.type === 'offer' && S?.me?.team === fx.to) {
      navigator.vibrate?.([40, 60, 40]);
      toast(`${fx.from} sent you a trade offer`, true);
    }
    if (fx.type === 'bid') {
      $('.bidline')?.animate([{ background: '#3b2f0c' }, { background: 'var(--bg2)' }], { duration: 500, easing: 'ease-out' });
    }
  });

  function onStateChange() {
    if (!prevS || !S.me) return;
    const pc = prevS.current;
    const c = S.current;
    // outbid alert
    if (pc && c && pc.id === c.id && pc.bid?.team === S.me.team && c.bid && c.bid.team !== S.me.team) {
      navigator.vibrate?.(60);
      toast(`Outbid by ${c.bid.team} at ${fmt(c.bid.amount)}`, false, 'outbid', 1800);
    }
    if (c && c.phase === 'sold' && (!pc || pc.phase !== 'sold') && c.bid?.team === S.me.team) {
      toast(`${P.get(c.id).name} is yours for ${fmt(c.bid.amount)}!`, true);
    }
    if (S.myMission?.done && prevS.myMission && !prevS.myMission.done) {
      toast(`✅ Mission complete! +${S.missionPoints || 2} room points at the end. Keep it quiet 🤫`, true);
      navigator.vibrate?.([40, 40, 40]);
    }
    if (prevS.status !== S.status) {
      if (S.status === 'building') ui.draft = null;
      if (S.status === 'results') setTimeout(() => { if (!ui.reveal) confetti(); }, 200); // the reveal fires its own at the winner
      window.scrollTo({ top: 0 });
    }
  }

  async function joinRoom(code, name, silent = false, claimTeam = null) {
    if (ui.joining) return;
    ui.joining = true;
    const res = await call('room:join', { code, userId, name, claimTeam }, silent);
    ui.joining = false;
    if (res.ok) {
      localStorage.setItem('ipl_name', name);
      localStorage.setItem('ipl_last', res.code);
      if (routeCode() !== res.code) history.replaceState(null, '', `/room/${res.code}`);
      if (voice.rejoin) { voice.rejoin = false; voiceJoin(); }
    } else if (silent) {
      if (/room not found/i.test(res.error || '')) {
        // the room is gone for good: say so once and go home instead of retrying
        localStorage.removeItem('ipl_last');
        S = null;
        history.replaceState(null, '', '/');
        toast('That room has ended. Start a new room or join with a fresh code.');
      }
      render();
    }
    return res;
  }

  // ---------- rendering ----------
  function setView(name, html) {
    if (view !== name) {
      const fromHome = view === 'home' || name === 'home';
      view = name;
      $('#app').innerHTML = html;
      if (fromHome) window.scrollTo({ top: 0 });
      return true;
    }
    return false;
  }
  function teamBadge(code, extra = '') {
    const t = T.get(code);
    if (!t) return '';
    return `<span class="badge" style="background:${t.color};color:${t.text}${extra}">${t.code}</span>`;
  }
  function topbar(right = '') {
    return `<div class="topbar"><div class="wordmark">Gavel</div>
      ${S ? `<button class="code-pill" id="copyCode" title="Copy invite link">${S.code}</button>` : ''}
      <span id="conn"></span><div class="spacer"></div>
      <div class="tb-extra"><span class="game-clock" id="gameClock" data-live title="Time since the auction started"></span>${right}</div>
      ${S ? `<div class="tb-icons"><button class="tbtn" id="soundBtn" aria-label="${ui.muted ? 'Sound off' : 'Sound on'}" title="Game sounds ${ui.muted ? 'off' : 'on'}">${icon(ui.muted ? 'soundOff' : 'sound')}</button><button class="tbtn" id="statsBtn" aria-label="Stats" title="Stats">${icon('stats')}</button><button class="tbtn" id="peopleBtn" aria-label="Menu" title="Players, invite, exit">${icon('menu')}</button></div>` : ''}</div>`;
  }
  function bindTopbar() {
    $('#copyCode')?.addEventListener('click', share);
    $('#peopleBtn')?.addEventListener('click', openPeople);
    $('#statsBtn')?.addEventListener('click', openStats);
    $('#soundBtn')?.addEventListener('click', (e) => {
      ui.muted = !ui.muted;
      localStorage.setItem('ipl_muted', ui.muted ? '1' : '0');
      e.currentTarget.innerHTML = icon(ui.muted ? 'soundOff' : 'sound');
      e.currentTarget.title = `Game sounds ${ui.muted ? 'off' : 'on'}`;
      toast(ui.muted ? 'Game sounds off' : 'Game sounds on', !ui.muted, 'sound', 1400);
    });
    tickClock();
  }
  // ---------- your starred player is up: a quiet nudge (no sound, no warning before it comes up) ----------
  function starAlertCheck() {
    if (S?.status !== 'auction' || !S.me?.team || !S.current) return;
    const key = `${S.gameNo}:${S.stage}:${S.round}`; // a star coming back in a later round nudges again
    if (ui.alertKey !== key) { ui.alertKey = key; ui.alerted = new Set(); }
    const id = S.current.id;
    if (ui.alerted.has(id) || !(S.myWishlist || []).includes(id)) return;
    ui.alerted.add(id);
    navigator.vibrate?.([200, 100, 200]); // Android; iPhones can't vibrate from a website
    // everyone (iPhone included) gets a gold glow around the screen that pulses twice
    const glow = document.createElement('div');
    glow.className = 'star-flash';
    document.body.appendChild(glow);
    setTimeout(() => glow.remove(), 1700);
  }
  // ---------- game clock ----------
  const STAGE_NAMES = { 'auction:mega': 'Mega auction', 'building:mega': 'Building XIs', 'judging:mega': 'Judging', 'results:mega': 'Results + vote',
    'trading:mega': 'Trade window', 'trading:mini': 'Trade window', 'auction:mini': 'Mini auction', 'building:mini': 'Final XIs', 'judging:mini': 'Final judging', 'results:mini': 'Final results' };
  const fmtDur = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
  };
  const fmtLong = (ms) => {
    const m = Math.round(ms / 60000);
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  };
  function gameStart() {
    return (S?.clockMarks || []).find((x) => x.status === 'auction')?.at || null;
  }
  function tickClock() {
    const el = $('#gameClock');
    if (!el) return;
    const start = gameStart();
    const ended = S && ['results', 'ended'].includes(S.status) && S.final;
    const now = Date.now() + clockOffset;
    const last = (S?.clockMarks || []).slice(-1)[0];
    el.textContent = start ? `⏱ ${fmtDur((ended && last ? last.at : now) - start)}` : '';
    renderHostBanner();
  }
  setInterval(tickClock, 1000);
  // time spent per stage, for the results page
  function stageTimes() {
    const marks = S?.clockMarks || [];
    const start = gameStart();
    if (!start) return '';
    const parts = {};
    marks.forEach((m, i) => {
      const end = marks[i + 1]?.at ?? (S.final ? m.at : Date.now() + clockOffset);
      const name = STAGE_NAMES[`${m.status}:${m.stage}`] || m.status;
      parts[name] = (parts[name] || 0) + (end - m.at);
    });
    const total = (S.final ? marks[marks.length - 1].at : Date.now() + clockOffset) - start;
    return Object.entries(parts).filter(([, ms]) => ms >= 30000).map(([n, ms]) => `${n} ${fmtLong(ms)}`).join(' · ') + ` · <b>total ${fmtLong(total)}</b>`;
  }

  // ---------- players + host controls ----------
  const hostAway = () => (S?.hostOfflineSince ? Date.now() + clockOffset - S.hostOfflineSince : 0);
  function openPeople() {
    const root = $('#modal-root');
    const draw = () => {
      const canClaim = !S.me.isHost && hostAway() >= 30000;
      root.innerHTML = `<div class="modal-back"><div class="modal card"><div class="row"><h3 style="margin:0">Room ${S.code}</h3><div class="spacer"></div><button class="btn sm ghost" data-x="0" aria-label="Close">✕</button></div>
        <div class="menu-row"><button class="btn sm" id="pplInvite">🔗 Invite link</button><button class="btn sm" id="pplFloat">${react.hidden ? '🙈 Floating off' : '💬 Floating on'}</button><button class="btn sm red" id="pplExit">⟵ Exit room</button></div>
        ${S.me.isHost ? `<div class="menu-row">${S.status === 'auction' ? '<button class="btn sm" id="pplBotSeat">🤖 Add a bot seat</button>' : ''}${S.status !== 'lobby' ? '<button class="btn sm" id="pplRestart">🔁 Restart game</button>' : ''}<button class="btn sm red" id="pplEnd">⛔ End room</button></div>` : ''}
        <h4 class="menu-sub">Players</h4>
        <div style="margin:12px 0">${S.members.map((m) => `<div class="member"><span class="dot ${m.online ? 'on' : ''}"></span>
          ${m.team ? teamBadge(m.team) : '<span class="chip">Watching</span>'}<div class="grow"><b>${withCrest(S.crests?.[m.userId], esc(m.name))}</b>${m.isHost ? ' <span class="host-chip">🔨 Host</span>' : ''}${m.userId === S.me.userId ? ' <span class="muted small">(you)</span>' : ''}</div>
          ${m.bot ? '' : `<button class="btn sm ghost" data-peek="${esc(m.userId)}" title="Stats">📊</button>`}
          ${S.me.isHost && !m.isHost && m.online && !m.bot ? `<button class="btn sm" data-mkhost="${esc(m.userId)}">Make host</button>` : ''}</div>`).join('')}</div>
        ${canClaim ? `<p class="small muted">The host has been offline for a while.</p><button class="btn gold block" id="pplClaim">🔨 Take over as host</button>` : ''}
        <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-x="0">Close</button></div></div></div>`;
    };
    draw();
    root.onclick = async (e) => {
      if (e.target.closest('[data-x]') || e.target.classList.contains('modal-back')) { root.innerHTML = ''; root.onclick = null; return; }
      if (e.target.closest('#pplInvite')) return share();
      if (e.target.closest('#pplFloat')) {
        react.hidden = !react.hidden;
        localStorage.setItem('ipl_float_off', react.hidden ? '1' : '0');
        if (react.hidden) { $('#reactFloat')?.replaceChildren(); $('#commentFloat')?.replaceChildren(); }
        return draw();
      }
      if (e.target.closest('#pplBotSeat')) {
        root.innerHTML = ''; root.onclick = null;
        if (await confirmBox('Add a bot seat?', 'A bot joins on a free franchise with a full ₹120 Cr purse and starts bidding. A friend who joins late can ask to take it over.', 'Add bot')) call('host:addBot');
        return;
      }
      if (e.target.closest('#pplRestart')) {
        root.innerHTML = ''; root.onclick = null;
        if (await confirmBox('Restart this game?', 'Everyone goes back to the lobby with the same teams, full purses and empty squads. This game won\'t count for points or history.', 'Restart game', true)) call('host:restartGame');
        return;
      }
      if (e.target.closest('#pplEnd')) {
        root.innerHTML = ''; root.onclick = null;
        if (await confirmBox('End this room for everyone?', 'Everyone goes back to the home screen and the room is closed. Finished games stay in everyone\'s history.', 'End room', true)) call('room:end', { userId, code: S.code });
        return;
      }
      if (e.target.closest('#pplExit')) {
        root.innerHTML = ''; root.onclick = null;
        if (await confirmBox('Exit this room?', `Your seat${S.me?.team ? ` and ${S.me.team}` : ''} stay yours. Rejoin any time from the home screen or with code <b>${S.code}</b>.`, 'Exit room')) exitRoom();
        return;
      }
      if (e.target.closest('#pplBack')) return draw();
      const pk = e.target.closest('[data-peek]');
      if (pk) {
        const res = await call('profile:peek', { targetUserId: pk.dataset.peek });
        if (!res.ok) return;
        root.innerHTML = `<div class="modal-back"><div class="modal card"><div class="row"><button class="btn sm ghost" id="pplBack">← Players</button></div>
          <h3 style="margin:10px 0 2px">${esc(res.name)}</h3>
          <p class="small muted" style="margin:0">${res.profile ? `Player ID ${esc(res.profile.handle)}` : 'Guest, no player ID yet'}</p>
          ${profileStats(res.stats)}${profileHistory(res.history)}
          <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-x="0">Close</button></div></div></div>`;
        return;
      }
      if (e.target.closest('#pplClaim')) { const r = await call('host:claim'); if (r.ok) { root.innerHTML = ''; root.onclick = null; } return; }
      const mk = e.target.closest('[data-mkhost]');
      if (mk) {
        const m = S.members.find((x) => x.userId === mk.dataset.mkhost);
        root.innerHTML = ''; root.onclick = null;
        if (await confirmBox(`Make ${m?.name || 'them'} the host?`, 'They get the host controls (pause, skip, end auction, judge). You become a regular player.', 'Make host')) call('host:transfer', { to: mk.dataset.mkhost });
      }
    };
  }
  async function exitRoom() {
    const keepVoice = voice.on;
    await call('room:leave', { keepVoice }, true);
    leaveLocal(keepVoice);
    if (keepVoice) toast('Still on voice. Tap ✕ on the voice bar to hang up.', true);
  }
  function leaveLocal(keepVoice = false) {
    if (voice.on && !keepVoice) voiceLeave(true);
    S = null;
    prevS = null;
    view = null;
    $('#modal-root').innerHTML = '';
    for (const id of ['hostBanner', 'seatBanner']) $(`#${id}`)?.remove();
    history.replaceState(null, '', '/');
    render();
    renderVoice();
    renderReactBar();
  }
  // 📊 in a room: you, everyone here, your groups
  async function openStats() {
    const root = $('#modal-root');
    const res = await call('profile:get', { userId }, true);
    if (!res.ok) return;
    const people = S.members.filter((m) => !m.bot && m.userId !== S.me?.userId);
    const draw = () => {
      root.innerHTML = `<div class="modal-back"><div class="modal card stats-modal"><div class="row"><h3 style="margin:0">Stats</h3><div class="spacer"></div><button class="btn sm ghost" data-x="0" aria-label="Close">✕</button></div>
        <h4 class="menu-sub">You${res.profile ? ` · ${esc(res.profile.handle)}` : ''}</h4>${profileStats(res.stats)}
        ${people.length ? `<h4 class="menu-sub">In this room</h4><div class="peek-list">${people.map((m) => `<button class="btn sm" data-peek="${esc(m.userId)}">${m.team ? teamBadge(m.team) : ''} ${esc(m.name)}</button>`).join('')}</div>` : ''}
        ${res.groups?.length ? renderBoards(res.groups) : ''}
        ${res.profile ? '' : '<p class="small muted">Make a player ID on the home screen to keep your stats and join groups.</p>'}
        <p class="small muted">Tap anyone for their full stats.</p></div></div>`;
    };
    draw();
    root.onclick = async (e) => {
      if (e.target.closest('[data-x]') || e.target.classList.contains('modal-back')) { root.innerHTML = ''; root.onclick = null; return; }
      const pk = e.target.closest('[data-peek]');
      if (pk) {
        const r = await call('profile:peek', { targetUserId: pk.dataset.peek });
        if (r.ok) showCardModal(r, () => { draw(); root.onclick = handler; });
        return;
      }
      const who = e.target.closest('[data-who]');
      if (who) lookupCard(who.dataset.who, () => { draw(); root.onclick = handler; });
    };
    const handler = root.onclick;
  }
  function renderHostBanner() {
    let el = $('#hostBanner');
    const host = S?.members?.find((m) => m.isHost);
    const show = S && S.me && !S.me.isHost && host && hostAway() >= 30000 && !ui.hostBannerHidden;
    if (!show) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'hostBanner';
      document.body.appendChild(el);
      el.onclick = (e) => {
        if (e.target.closest('[data-x]')) { ui.hostBannerHidden = true; return el.remove(); }
        if (e.target.closest('#hbClaim')) call('host:claim');
      };
    }
    const txt = `<span class="small">${esc(host.name)} (host) is offline.</span><button class="btn sm gold" id="hbClaim">🔨 Take over as host</button><button class="btn sm ghost" data-x aria-label="Dismiss">✕</button>`;
    if (el.dataset.t !== txt) { el.innerHTML = txt; el.dataset.t = txt; }
  }

  // ---------- submitted XIs, visible to everyone while waiting for the verdict ----------
  function xiWallHtml() {
    const owners = S.teams.filter((t) => t.owner);
    const pub = S.publicLineups || {};
    const done = owners.filter((t) => pub[t.code]).length;
    return `<div class="row"><h2 style="font-size:24px">Everyone's XI</h2><div class="spacer"></div><span class="chip">${done}/${owners.length} submitted</span></div>
      <p class="small muted" style="margin:2px 0 12px">Each XI shows up here once it's submitted, so you can roast it while the judge works.</p>
      <div class="xi-wall">${owners.map((t) => {
        const l = pub[t.code];
        const tag = (id) => [id === l.captain && 'C', id === l.vc && 'VC', id === l.wk && 'WK'].filter(Boolean).join(' ');
        return `<div class="xi-card"><div class="row" style="gap:8px;flex-wrap:nowrap">${teamBadge(t.code)}<b class="nm">${esc(t.owner.name)}</b><span class="spacer"></span>
          ${l ? `<span class="chip ${l.auto ? '' : 'green'}">${l.auto ? 'Auto-picked' : 'Submitted'}</span>` : '<span class="chip">Building…</span>'}</div>
          ${l ? `<ol>${l.xi.map((id) => { const p = P.get(id); return `<li><span>${esc(p.name)}</span>${p.overseas ? ' <span class="chip os xs">OS</span>' : ''}${tag(id) ? ` <span class="xi-tag">${tag(id)}</span>` : ''}</li>`; }).join('')}</ol>
          ${l.impact?.length ? `<div class="small muted">Impact: ${l.impact.map((id) => esc(P.get(id).name)).join(', ')}</div>` : ''}` : ''}</div>`;
      }).join('')}</div>`;
  }

  async function share() {
    const url = `${location.origin}/room/${S.code}`;
    if (navigator.share && matchMedia('(max-width: 820px)').matches) {
      try { await navigator.share({ title: 'Join my IPL auction', text: `Room ${S.code}`, url }); return; } catch { /* fall through */ }
    }
    try { await navigator.clipboard.writeText(url); toast('Invite link copied', true); } catch { toast(url, true); }
  }

  function render() {
    if (!META) return;
    if (!S) return renderHome();
    if (S.status === 'lobby') return renderLobby();
    if (S.status === 'auction') return renderAuction();
    if (S.status === 'judging') return renderJudging();
    if (S.status === 'building') return renderBuilding();
    if (S.status === 'results') return renderResults();
    if (S.status === 'trading') return renderTrading();
  }

  // ---------- home ----------
  const DEMO = [
    ['Jasprit Bumrah', 'MI', 1850], ['Rishabh Pant', 'LSG', 2700], ['Vaibhav Sooryavanshi', 'RR', 1325],
    ['Cameron Green', 'KKR', 2520], ['Virat Kohli', 'RCB', 2100], ['Rashid Khan', 'GT', 1800],
  ];
  let demoTimer = null;
  function runDemo() {
    clearInterval(demoTimer);
    let i = 0;
    let amt = 200;
    const tick = () => {
      const el = $('#demo');
      if (!el) return clearInterval(demoTimer);
      const [name, team, final] = DEMO[i % DEMO.length];
      const t = T.get(team);
      if (amt < final) amt = Math.min(final, amt + (amt < 1000 ? 75 : 125));
      const sold = amt >= final;
      el.querySelector('.demo-name').textContent = name;
      el.querySelector('.demo-amt').textContent = fmt(amt);
      const tag = el.querySelector('.demo-team');
      tag.textContent = sold ? `Sold to ${team}` : `${team} leads`;
      tag.style.background = t.color;
      tag.style.color = t.text;
      if (sold) {
        clearInterval(demoTimer);
        setTimeout(() => { i++; amt = 200; demoTimer = setInterval(tick, 260); }, 1600);
      }
    };
    demoTimer = setInterval(tick, 260);
    tick();
  }

  // The name you play under: your profile's name, or what a guest typed
  const myName = () => (ui.profile?.profile?.name || $('#guestName')?.value.trim() || localStorage.getItem('ipl_name') || '').slice(0, 20);
  function renderHome() {
    const code = routeCode();
    const name = localStorage.getItem('ipl_name') || '';
    const fresh = setView('home', `<div class="home">
      <header class="home-top"><span class="wordmark">Gavel</span><span class="muted small">IPL auction night with your friends</span></header>
      <div class="demo demo-mini" id="demo" aria-hidden="true">
        <div class="dm-left"><div class="demo-head"><span class="live-dot"></span>Live auction</div><div class="demo-name">Jasprit Bumrah</div></div>
        <div class="dm-right"><div class="led demo-amt">₹2 Cr</div><span class="demo-team">MI leads</span></div>
      </div>
      <section class="card pad acct" id="account"><p class="muted small">Loading…</p></section>
      <div id="liveRooms"></div>
      <label class="field guest-name" id="guestNameBox">Your name<input id="guestName" maxlength="20" placeholder="What your friends call you" value="${esc(name)}" /></label>
      ${code ? `<div class="card pad entry-join first">
          <h2>Join room ${esc(code)}</h2>
          <button class="btn gold block big" id="joinInvite">Join the room</button>
          <p class="hint">You'll pick a free franchise inside the room.</p><div id="seatList"></div></div>` : ''}
      <section class="entry2">
        <div class="card pad">
          <h2>Create a room</h2>
          <p class="hint">You'll pick your franchise inside, then share the code.</p>
          <button class="btn gold block big" id="createBtn">Create</button>
        </div>
        <div class="card pad">
          <h2>Join a room</h2>
          <input id="codeJ" class="code-input" maxlength="8" placeholder="Code" autocapitalize="characters" aria-label="Room code" />
          <button class="btn block big" id="joinBtn">Join</button>
        </div>
      </section>
      <section class="card pad groups-box" id="groupsBox"></section>
      <section class="card pad stats-box" id="statsBox"></section>
      <section class="hero hero-text">
        <h1>Bid for your XI.</h1>
        <p class="lede">Everyone joins one room from their phone, claims a franchise and fights over players live. Then you trade, pick your Playing XI and let the AI judge crown the champion.</p>
      </section>
      <section class="steps">
        <h2>How a game night goes</h2>
        <ol>
          <li><span><b>Mega auction.</b> Players come up set by set. Every bid resets the clock, and it runs longer when more teams fight. Pass on players you don't want.</span></li>
          <li><span><b>Trade window.</b> If most of you vote for it, release players for purse, swap players and cash, then run a mini auction.</span></li>
          <li><span><b>Playing XI.</b> Pick 11 in batting order, a captain and your Impact Player subs.</span></li>
          <li><span><b>Verdict.</b> The judge scores every team and names the winner. Run it back in the same room.</span></li>
        </ol>
      </section></div>`);
    if (!fresh) return;
    runDemo();
    const needName = () => {
      const n = myName();
      if (!n) { toast('Enter your name first'); $('#guestName')?.focus(); }
      return n;
    };
    $('#createBtn').onclick = async () => {
      const n = needName();
      if (!n) return;
      const res = await call('room:create', { userId, name: n });
      if (res.ok) {
        localStorage.setItem('ipl_name', n);
        localStorage.setItem('ipl_last', res.code);
        history.replaceState(null, '', `/room/${res.code}`);
      }
    };
    $('#joinBtn').onclick = () => {
      const c = $('#codeJ').value.trim().toUpperCase();
      if (!c) return toast('Enter the room code your friend sent');
      const n = needName();
      if (n) joinRoom(c, n);
    };
    $('#codeJ').onkeydown = (e) => { if (e.key === 'Enter') $('#joinBtn').click(); };
    $('#joinInvite')?.addEventListener('click', () => { const n = needName(); if (n) joinRoom(code, n); });
    if (code) loadSeats(code);
    loadProfile();
  }

  // ---------- player profile: an ID + 4-digit PIN, history follows you across phones ----------
  const SYNC_NOTE = 'Use this ID and PIN on any phone to keep your history synced across devices.';
  async function loadProfile() {
    const res = await call('profile:get', { userId }, true);
    if (!$('#account')) return;
    if (!res.ok) { $('#account').remove(); $('#statsBox')?.remove(); $('#groupsBox')?.remove(); return; }
    ui.profile = res;
    if (res.profile?.name && !localStorage.getItem('ipl_name')) localStorage.setItem('ipl_name', res.profile.name);
    renderAccount();
    renderLiveRooms();
    renderGroupsBox();
    renderStatsBox();
  }
  function profileStats(st) {
    if (!st || !st.games) return '<p class="muted small">No finished games yet. Your results land here after each verdict.</p>';
    const cells = [
      ['Games', st.games], ['Titles 👑', st.wins], ['Guessing pts', st.oracles], ['Missions', `${st.missions_done}/${st.missions}`],
    ];
    return `<div class="pf-stats">${cells.map(([k, v]) => `<div><b>${esc(String(v))}</b><span>${k}</span></div>`).join('')}</div>
      ${st.favTeam || st.biggestBuy ? `<p class="small muted">${st.favTeam ? `Usually ${esc(st.favTeam)}.` : ''} ${st.biggestBuy ? `Biggest buy: ${esc(st.biggestBuy)}.` : ''}</p>` : ''}`;
  }
  function profileHistory(h) {
    if (!h?.length) return '';
    const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10] || 'th');
    const pts = (x) => (x == null ? null : String(Math.round(Number(x) * 2) / 2));
    const days = [];
    for (const g of h) {
      const d = new Date(Number(g.ts)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      if (days[days.length - 1]?.d !== d) days.push({ d, games: [] });
      days[days.length - 1].games.push(g);
    }
    return days.map(({ d, games }) => {
      const total = games.reduce((a, g) => a + Number(g.points || 0), 0);
      return `<div class="pf-day"><div class="pf-day-head"><b>${d}</b><span>${pts(total)} pts · ${games.length} game${games.length > 1 ? 's' : ''}</span></div>
      <ul class="pf-hist">${games.map((g) => {
        const r1 = pts(g.mega_points); const r2 = pts(g.final_points);
        const badges = [
          g.mission === 1 || g.mission === 0 ? `<span class="pf-badge ${g.mission ? 'ok' : 'no'}" title="${esc(g.mission_text || 'Secret mission')}">🎯 ${g.mission ? 'Mission done' : 'Mission missed'}</span>` : '',
          Number(g.oracles) > 0 ? `<span class="pf-badge ok">🔮 +${g.oracles} guessing</span>` : '',
        ].join('');
        return `<li><span class="pf-rank${g.champion ? ' win' : ''}">${g.champion ? '👑' : ord(Number(g.rank))}</span>
        <span><b>${esc(g.team)}</b> · room ${esc(g.room_code)}${Number(g.game_no) > 1 ? ` game ${g.game_no}` : ''}
        <small class="muted">${r1 != null ? `R1 ${r1}${r2 != null ? ` + final ${r2}` : ''} → ` : ''}<b>${pts(g.points)} pts</b> of ${g.of_teams} teams${g.best_buy ? ` · top buy ${esc(g.best_buy)}` : ''}</small>
        ${g.mission_text ? `<small class="muted">Mission: ${esc(g.mission_text)}</small>` : ''}
        ${badges ? `<span class="pf-badges">${badges}</span>` : ''}</span></li>`;
      }).join('')}</ul></div>`;
    }).join('');
  }

  // ---------- account (top of the home screen) ----------
  function renderAccount() {
    const box = $('#account');
    if (!box || !ui.profile) return;
    const { profile } = ui.profile;
    $('#guestNameBox')?.classList.toggle('hidden', !!profile);
    if (profile) {
      box.innerHTML = `<div class="acct-row"><div><div class="small muted">Signed in</div><h2 class="acct-name">${esc(profile.name)}</h2><div class="small muted">Player ID ${esc(profile.handle)}</div></div>
        <div class="acct-btns"><button class="btn sm" id="pfRename">Edit name</button><button class="btn sm ghost" id="pfSwitch">Switch</button></div></div>
        <p class="hint">${SYNC_NOTE}</p>`;
      $('#pfSwitch').onclick = () => { ui.pfMode = 'login'; ui.profile.profile = null; renderAccount(); renderGroupsBox(); renderStatsBox(); };
      $('#pfRename').onclick = async () => {
        const n = (prompt('Your name in rooms', profile.name) || '').trim().slice(0, 20);
        if (!n || n === profile.name) return;
        const r = await call('profile:rename', { userId, name: n });
        if (r.ok) { localStorage.setItem('ipl_name', n); profile.name = n; renderAccount(); }
      };
      return;
    }
    const login = ui.pfMode === 'login';
    box.innerHTML = `<h2>${login ? 'Sign in' : 'Create your player ID'}</h2>
      <p class="hint">${login ? 'Brings your titles, history and groups to this phone.' : `Keep your stats and join groups. ${SYNC_NOTE} Or skip this and play as a guest.`}</p>
      <div class="pf-form">
        <label class="field">Player ID<input id="pfHandle" maxlength="16" placeholder="kush07" autocapitalize="none" autocomplete="username" /></label>
        <label class="field">PIN<input id="pfPin" maxlength="4" inputmode="numeric" pattern="[0-9]*" type="password" placeholder="4 digits" autocomplete="current-password" /></label>
        <button class="btn gold" id="pfGo">${login ? 'Sign in' : 'Create ID'}</button>
      </div>
      <p class="small muted">${login ? 'New here? <a href="#" id="pfToggle">Create an ID</a>. Forgot your PIN? Ask the person who runs Gavel to reset it.' : 'Already have an ID? <a href="#" id="pfToggle">Sign in</a>.'}</p>`;
    $('#pfToggle').onclick = (e) => { e.preventDefault(); ui.pfMode = login ? 'create' : 'login'; renderAccount(); };
    const go = async () => {
      const handle = $('#pfHandle').value.trim().toLowerCase();
      const pin = $('#pfPin').value.trim();
      if (!/^[a-z0-9_]{3,16}$/.test(handle)) return toast('Player IDs are 3 to 16 letters, numbers or _');
      if (!/^[0-9]{4}$/.test(pin)) return toast('The PIN is 4 digits');
      if (login) {
        const res = await call('profile:login', { handle, pin, userId });
        if (!res.ok) return;
        localStorage.setItem('ipl_uid', res.uid);
        localStorage.setItem('ipl_name', res.name);
        location.reload();
      } else {
        const n = $('#guestName')?.value.trim() || localStorage.getItem('ipl_name') || handle;
        const res = await call('profile:claim', { userId, handle, pin, name: n });
        if (!res.ok) return;
        localStorage.setItem('ipl_name', n);
        toast(`Saved. You're ${res.handle} now.`, true);
        loadProfile();
      }
    };
    $('#pfGo').onclick = go;
    $('#pfPin').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }

  // ---------- "your group is playing" / "rejoin your room" ----------
  async function renderLiveRooms() {
    const box = $('#liveRooms');
    if (!box) return;
    const STATUS = { lobby: 'in the lobby', auction: 'auction on', trading: 'trade window', building: 'picking XIs', judging: 'judging', results: 'results' };
    const items = (ui.profile?.groups || []).filter((g) => g.live).map((g) => ({ code: g.live.code, text: `<b>${esc(g.name)}</b> is playing in room ${g.live.code}`, sub: `${STATUS[g.live.status] || g.live.status} · ${g.live.online} online` }));
    const last = localStorage.getItem('ipl_last');
    if (last && !items.some((x) => x.code === last) && last !== routeCode()) {
      try {
        const r = await fetch(`/api/rooms/${encodeURIComponent(last)}`);
        if (r.ok) {
          const info = await r.json();
          items.push({ code: info.code, text: `You were in room <b>${info.code}</b>`, sub: STATUS[info.status] || info.status });
        }
      } catch { /* offline */ }
    }
    await Promise.all(items.map(async (x) => { const r = await call('room:status', { code: x.code, userId }, true); x.host = r.ok && r.isHost; }));
    box.innerHTML = items.map((x) => `<div class="live-banner"><span class="live-dot"></span><div class="grow">${x.text}<div class="small muted">${x.sub}${x.host ? ' · you\'re the host' : ''}</div></div>
      ${x.host ? `<button class="btn sm ghost" data-endroom="${x.code}">End</button>` : ''}<button class="btn gold sm" data-live="${x.code}">Join</button></div>`).join('');
    box.onclick = async (e) => {
      const end = e.target.closest('[data-endroom]');
      if (end) {
        if (!(await confirmBox(`End room ${end.dataset.endroom}?`, 'It closes for everyone. Finished games stay in everyone\'s history.', 'End room', true))) return;
        const r = await call('room:end', { code: end.dataset.endroom, userId });
        if (r.ok) { if (localStorage.getItem('ipl_last') === end.dataset.endroom) localStorage.removeItem('ipl_last'); toast('Room ended.', true); loadProfile(); }
        return;
      }
      const b = e.target.closest('[data-live]');
      if (!b) return;
      const n = myName();
      if (!n) { toast('Enter your name first'); return $('#guestName')?.focus(); }
      joinRoom(b.dataset.live, n);
    };
  }

  // ---------- stats: you, your groups, find a player ----------
  function renderStatsBox() {
    const box = $('#statsBox');
    if (!box || !ui.profile) return;
    const { profile, stats, history: hist } = ui.profile;
    const tab = profile ? ui.statsTab || 'me' : 'me';
    const tabs = profile ? `<div class="seg">${[['me', 'You'], ['groups', `Groups${ui.profile.groups?.length ? ` (${ui.profile.groups.length})` : ''}`], ['find', 'Find']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-stab="${k}">${l}</button>`).join('')}</div>` : '';
    let body = '';
    if (tab === 'me') {
      body = profile ? `${profileStats(stats)}${profileHistory(hist)}`
        : `${stats?.games ? profileStats(stats) + profileHistory(hist) : ''}<p class="small muted">Create a player ID above to keep your stats on any phone, see friends' stats and make groups.</p>`;
    } else if (tab === 'groups') {
      body = renderBoards(ui.profile.groups || []);
    } else {
      body = `<div class="pf-form gform"><label class="field">Player ID<input id="findId" maxlength="16" placeholder="their ID" autocapitalize="none" /></label><button class="btn" id="findBtn">Look up</button></div><div id="findOut"></div>`;
    }
    box.innerHTML = `<div class="stats-head"><h2>Stats</h2></div>${tabs}<div class="stats-body">${body}</div>`;
    box.onclick = onStatsClick;
    if (tab === 'find') {
      const find = async () => {
        const r = await call('profile:lookup', { handle: $('#findId').value });
        if (r.ok) $('#findOut').innerHTML = playerCard(r);
      };
      $('#findBtn').onclick = find;
      $('#findId').onkeydown = (e) => { if (e.key === 'Enter') find(); };
    }
  }
  // A stats card for anyone
  function playerCard(r) {
    return `<div class="pcard"><h3 style="margin:0">${esc(r.name)}</h3><p class="small muted" style="margin:2px 0 0">${r.profile ? `Player ID ${esc(r.profile.handle)}` : 'Guest, no player ID yet'}</p>
      ${profileStats(r.stats)}${profileHistory(r.history)}</div>`;
  }
  function showCardModal(r, back = null) {
    const root = $('#modal-root');
    root.innerHTML = `<div class="modal-back"><div class="modal card">${back ? `<div class="row"><button class="btn sm ghost" id="cardBack">← Back</button></div>` : ''}
      ${playerCard(r)}<div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-x="0">Close</button></div></div></div>`;
    root.onclick = (e) => {
      if (e.target.closest('#cardBack')) return back();
      if (e.target.closest('[data-x]') || e.target.classList.contains('modal-back')) { root.innerHTML = ''; root.onclick = null; }
    };
  }
  async function lookupCard(handle, back) {
    const r = await call('profile:lookup', { handle });
    if (r.ok) showCardModal(r, back);
  }
  // ---------- friend groups (their own card on the home screen) ----------
  // Leaderboards only (Stats → Groups): tap a row for that player's stats
  function renderBoards(groups) {
    if (!groups.length) return '<p class="small muted">Join or make a group in the Groups card above to see leaderboards here.</p>';
    return groups.map(groupBoardHtml).join('') + '<p class="small muted" style="margin-top:12px">Tap a player for their full stats.</p>';
  }
  function renderGroupsBox() {
    const box = $('#groupsBox');
    if (!box || !ui.profile) return;
    const groups = ui.profile.groups || [];
    if (!ui.profile.profile) {
      box.innerHTML = '<h2>Groups</h2><p class="small muted">Create a player ID above to make a group for your crew and start rooms for everyone with one tap.</p>';
      box.onclick = null;
      return;
    }
    const card = (g) => `<div class="grp">
      <div class="grp-head"><b>${esc(g.name)}</b><span class="small muted">${g.live ? '<span class="live-dot"></span> playing · ' : ''}${g.members.length} member${g.members.length > 1 ? 's' : ''}</span></div>
      ${groupSeasonLine(g)}
      ${crestLine(g)}
      <button class="btn ${g.live ? 'gold' : 'green'} block big" data-groom="${g.code}">${g.live ? `Join the group's room ${g.live.code}` : 'Start a room for the group'}</button>
      <div class="grp-members">${g.members.map((m) => g.owner && !m.me
        ? `<span class="mchip"><button class="chip" data-who="${esc(m.handle)}">${withCrest(g.crests?.[m.handle], esc(m.handle), 16)}</button><button class="chip-x" data-gremove="${g.code}:${esc(m.handle)}" aria-label="Remove ${esc(m.handle)} from the group">✕</button></span>`
        : `<button class="chip ${m.me ? 'gold' : ''}" data-who="${esc(m.handle)}">${withCrest(g.crests?.[m.handle], esc(m.handle), 16)}</button>`).join('')}</div>
      ${g.owner && g.members.length > 1 ? '<p class="small muted" style="margin:-4px 0 10px">You made this group, so you can remove members with ✕.</p>' : ''}
      <div class="pf-form gform"><input data-addid maxlength="16" placeholder="Add a friend by player ID" autocapitalize="none" aria-label="Friend's player ID" /><button class="btn" data-add="${g.code}">Add</button></div>
      <div class="grp-foot"><span class="small muted">Join code <b class="gcode">${g.code}</b></span><button class="btn sm ghost" data-gcopy="${g.code}">Copy</button><span class="spacer"></span><button class="btn sm ghost" data-gleave="${g.code}">Leave</button></div>
    </div>`;
    box.innerHTML = `<h2>Groups</h2>${groups.length ? groups.map(card).join('') : '<p class="small muted">Make a group for your crew. Then anyone in it can start a room for everyone with one tap, and it shows up on their home screens.</p>'}
      <div class="grp-new">
        <div class="pf-form gform"><input id="gName" maxlength="30" placeholder="New group name" aria-label="New group name" /><button class="btn gold" id="gCreate">Create</button></div>
        <div class="pf-form gform"><input id="gJoin" maxlength="6" placeholder="Group code" autocapitalize="characters" aria-label="Group code" /><button class="btn" id="gJoinBtn">Join</button></div>
      </div>`;
    box.onclick = onStatsClick;
    $('#gCreate').onclick = async () => {
      const name = $('#gName').value.trim();
      if (name.length < 2) return toast('Give the group a name');
      const r = await call('group:create', { userId, name });
      if (r.ok) { toast(`Group made. Share the code ${r.code} or add friends by their ID.`, true); loadProfile(); }
    };
    $('#gJoinBtn').onclick = async () => {
      const r = await call('group:join', { userId, code: $('#gJoin').value });
      if (r.ok) { toast(`You're in ${r.name}.`, true); loadProfile(); }
    };
  }
  async function onStatsClick(e) {
    const st = e.target.closest('[data-stab]');
    if (st) { ui.statsTab = st.dataset.stab; return renderStatsBox(); }
    if (e.target.closest('select[data-bpick]')) return;
    const bm = e.target.closest('[data-bmode]');
    if (bm) {
      const [c, mode] = bm.dataset.bmode.split(':');
      const cur = (ui.boardTab || {})[c] || {};
      if ((cur.mode || 'season') === mode) return;
      ui.boardTab = { ...(ui.boardTab || {}), [c]: { ...cur, mode } };
      return renderStatsBox();
    }
    if (e.target.closest('[data-wrap]')) return;
    const who = e.target.closest('[data-who]');
    if (who) return lookupCard(who.dataset.who);
    const gr = e.target.closest('[data-groom]');
    if (gr) {
      const r = await call('group:room', { userId, code: gr.dataset.groom });
      if (!r.ok) return;
      localStorage.setItem('ipl_last', r.code);
      joinRoom(r.code, myName() || ui.profile?.profile?.handle || 'Player');
      return;
    }
    const add = e.target.closest('[data-add]');
    if (add) {
      const input = add.closest('.gform').querySelector('[data-addid]');
      const r = await call('group:add', { userId, code: add.dataset.add, handle: input.value });
      if (r.ok) { toast(`Added ${r.handle}.`, true); loadProfile(); }
      return;
    }
    const cp = e.target.closest('[data-gcopy]');
    if (cp) { try { await navigator.clipboard.writeText(cp.dataset.gcopy); toast('Code copied', true); } catch { toast(cp.dataset.gcopy); } return; }
    const cpk = e.target.closest('[data-crestpick]');
    if (cpk) return openCrestPicker(cpk.dataset.crestpick);
    const rm = e.target.closest('[data-gremove]');
    if (rm) {
      const [code, handle] = rm.dataset.gremove.split(':');
      if (await confirmBox(`Remove ${handle}?`, `${esc(handle)} leaves the group. Their games stay in their own history, and the group's tables and seasons are worked out again without them. They can rejoin with the group code.`, 'Remove', true)) {
        const r = await call('group:remove', { userId, code, handle });
        if (r.ok) { toast(`Removed ${r.handle}.`, true); loadProfile(); }
      }
      return;
    }
    const lv = e.target.closest('[data-gleave]');
    if (lv && await confirmBox('Leave this group?', 'Your games stay in your own history. You can rejoin with the code.', 'Leave', true)) {
      const r = await call('group:leave', { userId, code: lv.dataset.gleave });
      if (r.ok) loadProfile();
    }
  }
  // "Were you playing?" Offline team owners can be reclaimed from any phone or browser
  async function loadSeats(code) {
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
      if (!res.ok) return;
      const info = await res.json();
      const free = (info.seats || []).filter((x) => !x.online);
      const box = $('#seatList');
      if (!box || !free.length) return;
      box.innerHTML = `<div class="seat-box"><div class="small" style="font-weight:700">Already playing in this room?</div>
        <div class="small muted" style="margin-bottom:8px">Tap your team to get your seat back on this device.</div>
        <div class="row wrap" style="gap:6px">${free.map((x) => `<button class="btn sm" data-seat="${esc(x.team)}" data-name="${esc(x.name)}">${teamBadge(x.team)} ${esc(x.name)}</button>`).join('')}</div></div>`;
      box.onclick = (e) => {
        const b = e.target.closest('[data-seat]');
        if (b) joinRoom(code, b.dataset.name, false, b.dataset.seat);
      };
    } catch { /* fine */ }
  }
  // In the room as a spectator while a team's owner is offline: offer to take that seat back
  function renderSeatBanner() {
    let el = $('#seatBanner');
    const offline = S && S.me && !S.me.team ? S.members.filter((m) => m.team && !m.online) : [];
    if (!offline.length || ui.seatBannerHidden) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'seatBanner';
      document.body.appendChild(el);
      el.onclick = (e) => {
        if (e.target.closest('[data-x]')) { ui.seatBannerHidden = true; return el.remove(); }
        const b = e.target.closest('[data-seat]');
        if (b) joinRoom(S.code, b.dataset.name, false, b.dataset.seat);
      };
    }
    el.innerHTML = `<span class="small">Were you playing? Get your seat back:</span>${offline.map((m) => `<button class="btn sm" data-seat="${esc(m.team)}" data-name="${esc(m.name)}">${teamBadge(m.team)} ${esc(m.name)}</button>`).join('')}<button class="btn sm ghost" data-x aria-label="Dismiss">✕</button>`;
  }

  // ---------- late joiners: take over a bot's team (host approves) ----------
  function renderTakeover() {
    let el = $('#takeoverBox');
    const live = S && S.me && ['auction', 'trading', 'building'].includes(S.status);
    const asks = live && S.me.isHost ? S.takeovers || [] : [];
    const spectator = live && !S.me.team && !S.me.bot;
    if (!asks.length && !spectator) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'takeoverBox';
      document.body.appendChild(el);
      el.onclick = async (e) => {
        if (e.target.closest('[data-x]')) { ui.takeoverHidden = true; return renderTakeover(); }
        if (e.target.closest('#toOpen')) { ui.takeoverHidden = false; return renderTakeover(); }
        const ask = e.target.closest('[data-ask]');
        if (ask) return call('takeover:ask', { team: ask.dataset.ask });
        if (e.target.closest('#toCancel')) return call('takeover:cancel');
        const ans = e.target.closest('[data-allow]');
        if (ans) return call('takeover:answer', { userId: ans.dataset.who, allow: ans.dataset.allow === '1' });
      };
    }
    const botName = (team) => S.teams.find((t) => t.code === team)?.owner?.name || 'the bot';
    if (asks.length) {
      el.innerHTML = asks.map((r) => `<div class="to-row"><span class="small"><b>${esc(r.name)}</b> wants to take over ${teamBadge(r.team)} from ${esc(botName(r.team))}</span>
        <span class="to-btns"><button class="btn sm green" data-allow="1" data-who="${esc(r.userId)}">Allow</button><button class="btn sm" data-allow="0" data-who="${esc(r.userId)}">Keep bot</button></span></div>`).join('');
      return;
    }
    const mine = (S.takeovers || []).find((r) => r.userId === S.me.userId);
    const bots = S.teams.filter((t) => t.owner?.bot);
    el.classList.toggle('mini', !mine && !!ui.takeoverHidden);
    if (mine) {
      el.innerHTML = `<span class="small">Asked the host to take over ${teamBadge(mine.team)}. Waiting…</span><button class="btn sm ghost" id="toCancel">Cancel</button>`;
    } else if (ui.takeoverHidden) {
      el.innerHTML = `<button class="btn sm" id="toOpen">🎮 Play: ${bots.length ? 'take over a bot' : 'how to join'}</button>`;
    } else if (bots.length) {
      el.innerHTML = `<span class="small">You joined mid-game. Take over a bot's team to play:</span>
        ${bots.map((t) => `<button class="btn sm" data-ask="${t.code}">${teamBadge(t.code)} ${esc(t.owner.name)} <span class="muted">· ${fmt(t.purseLeft)} · ${t.count} players</span></button>`).join('')}
        <button class="btn sm ghost" data-x aria-label="Just watch">Just watch</button>`;
    } else {
      el.innerHTML = `<span class="small">You're watching this game. To play now, ask the host to add a bot seat (☰ → Add a bot seat), then take it over.</span><button class="btn sm ghost" data-x aria-label="Dismiss">✕</button>`;
    }
  }

  // ---------- lobby ----------
  function renderLobby() {
    const fresh = setView('lobby', `${topbar('<span id="hostStart"></span>')}<div class="page"><div class="lobby">
      <div>
        <div class="card pad">
          <div id="seasonChip"></div>
          <div class="row"><h2 style="font-size:28px">Pick your franchise</h2><div class="spacer"></div><button class="btn sm" id="shareBtn">Invite friends</button></div>
          <p class="small muted" style="margin:4px 0 12px">One owner per team. Tap your team again to give it up.</p>
          <div class="team-grid" id="lobbyTeams"></div>
        </div>
        <div class="card pad" style="margin-top:14px"><h2 style="font-size:24px;margin-bottom:10px">Auction rules</h2><div id="settings"></div></div>
      </div>
      <div>
        <div class="card pad"><h2 style="font-size:24px">In the room</h2><div id="members"></div><div id="botArea"></div></div>
        <div class="card" style="margin-top:14px"><div class="tabs" id="tabsHead"></div><div id="tabBody"></div></div>
      </div></div></div>`);
    if (fresh) {
      bindTopbar();
      $('#shareBtn').onclick = share;
      $('#lobbyTeams').onclick = (e) => {
        const b = e.target.closest('[data-team]');
        if (!b || b.disabled) return;
        call('team:pick', { team: S.me.team === b.dataset.team ? null : b.dataset.team });
      };
      if (!['sets', 'pool', 'chat'].includes(ui.tab)) ui.tab = 'sets';
    }
    { const c = seasonChipHtml(); const el = $('#seasonChip'); if (el && el.dataset.html !== c) { el.innerHTML = c; el.dataset.html = c; } }
    $('#hostStart').innerHTML = S.me.isHost
      ? `<button class="btn gold" id="startBtn">Start auction</button>`
      : `<span class="muted small">Waiting for host to start…</span>`;
    $('#startBtn') && ($('#startBtn').onclick = async () => {
      const owners = S.teams.filter((t) => t.owner).length;
      if (owners < 2 && !(await confirmBox('Start with one team?', 'Only one franchise has an owner. You can still test the flow.', 'Start'))) return;
      call('auction:start');
    });
    $('#lobbyTeams').innerHTML = S.teams.map((t) => {
      const mine = S.me.team === t.code;
      const taken = t.owner && !mine;
      return `<button class="team-tile ${mine ? 'sel' : ''} ${taken ? 'taken' : ''}" data-team="${t.code}" ${taken ? 'disabled' : ''} style="--tc:${t.color};--tt:${t.text}">${t.code}<small>${t.owner ? esc(t.owner.name) : 'Open'}</small></button>`;
    }).join('');
    const hist = S.history?.length ? `<div class="small muted" style="margin-top:10px">Game #${S.gameNo} · Past winners: ${S.history.map((h) => `#${h.gameNo} ${h.winner}`).join(', ')}</div>` : '';
    $('#members').innerHTML = hist + S.members.map((m) => `<div class="member"><span class="dot ${m.online ? 'on' : ''}"></span>
      <b class="grow">${withCrest(S.crests?.[m.userId], esc(m.name))}${m.userId === userId ? ' <span class="muted small">(you)</span>' : ''}</b>
      ${m.isHost ? '<span class="host-chip">🔨 Host</span>' : ''}${m.team ? teamBadge(m.team) : '<span class="chip">Spectator</span>'}
      ${m.bot && S.me.isHost ? `<button class="btn sm ghost" data-rmbot="${m.team}" aria-label="Remove bot">✕</button>` : ''}</div>`).join('');
    const nBots = S.members.filter((m) => m.bot).length;
    const freeTeams = S.teams.filter((t) => !t.owner).length;
    morph($('#botArea'), S.me.isHost ? `<div class="bot-box"><div class="row"><b>Computer owners</b><span class="spacer"></span>
        <button class="btn sm" id="addBot" ${nBots >= (S.maxBots || 4) || !freeTeams ? 'disabled' : ''}>🤖 Add a bot</button></div>
        <p class="small muted" style="margin:6px 0 0">Bots bid on their own with a secret style (revealed at the results), drop out when you outbid their limit, and pass fast on players they don't want. Up to ${S.maxBots || 4}. ${S.teams.filter((t) => t.owner && !t.owner.bot).length <= 4 ? 'With 4 or fewer people, one joins automatically at the start if you don\'t add any.' : 'With 5 or more people, the room votes on one at the start if you don\'t add any.'}</p></div>`
      : nBots ? `<p class="small muted" style="margin-top:10px">🤖 ${nBots} bot${nBots === 1 ? '' : 's'} playing. Their bidding styles stay secret until the results.</p>` : '');
    $('#addBot') && ($('#addBot').onclick = () => call('host:addBot'));
    $('#members').onclick = (e) => {
      const b = e.target.closest('[data-rmbot]');
      if (b) call('host:removeBot', { team: b.dataset.rmbot });
    };
    renderSettings();
    renderTabs(['sets', 'pool', 'chat']);
  }

  function renderSettings() {
    const box = $('#settings');
    if (box.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON') return;
    const s = S.settings;
    const rules = `<div class="rules-card"><b>IPL rules</b><span>${fmt(s.purse)} purse</span><span>Squad ${s.minSquad}-${s.maxSquad}</span><span>Max ${s.maxOverseas} overseas</span><span>Max ${s.maxOverseasXI} overseas in the XI</span></div>`;
    if (!S.me.isHost) {
      box.innerHTML = `${rules}<div class="settings-grid small">
        <div>No-bid timer: <b>${s.openTimer}s</b></div><div>After a bid: <b>${s.bidTimer}s +${s.warBonus}s per extra rival</b></div>
        <div>Break between players: <b>${s.gap}s</b></div><div>Pool: <b>${s.poolSize === 'full' ? 'Full IPL 2027 list' : s.poolSize === 'quick' ? 'Top 120' : 'Top 250'}</b></div>
        <div>Uncapped sets: <b>${s.uncappedSets === false ? 'left out' : 'at the end'}</b></div></div>`;
      return;
    }
    const num = (k, label, step = 1) => `<label>${label}<input type="number" data-k="${k}" step="${step}" min="${META.limits[k][0]}" max="${META.limits[k][1]}" value="${s[k]}" /></label>`;
    box.innerHTML = `${rules}<div class="settings-grid">
      <label style="grid-column:1/-1">Player pool<select data-k="poolSize">${[['full', `Full IPL 2027 list (${META.players.length} players)`], ['standard', 'Top 250 players'], ['quick', 'Top 120 players (best for up to 5 teams)']].map(([v, l]) => `<option value="${v}" ${s.poolSize === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${num('openTimer', 'No-bid timer (s)')}${num('bidTimer', 'Timer after a bid (s)')}
      ${num('warBonus', 'Extra secs per rival bidder')}${num('gap', 'Break between players (s)')}
      <label style="grid-column:1/-1;display:flex;gap:8px;align-items:center;color:var(--text)"><input type="checkbox" data-k="shuffleSets" ${s.shuffleSets !== false ? 'checked' : ''} style="width:auto" /> Mix it up: shuffle the set order and the players in each set (off = classic fixed order)</label>
      <label style="grid-column:1/-1;display:flex;gap:8px;align-items:center;color:var(--text)"><input type="checkbox" data-k="uncappedSets" ${s.uncappedSets !== false ? 'checked' : ''} style="width:auto" /> Include uncapped sets (they come after every capped set)</label>
      </div><p class="small muted" style="margin:10px 0 0">If nobody bids, a player goes unsold after the no-bid timer. Each bid resets the clock; with 2+ teams fighting, it gets longer.</p>`;
    box.onchange = (e) => {
      const el = e.target.closest('[data-k]');
      if (!el) return;
      const v = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' && el.dataset.k === 'poolSize' ? el.value : Number(el.value);
      call('settings:update', { [el.dataset.k]: v }).then(() => el.blur());
    };
  }

  // ---------- tabs (pool / squads / log / chat) ----------
  function renderTabs(list) {
    if (!list.includes(ui.tab)) ui.tab = list[0];
    const labels = { sets: 'Sets', pool: S.status === 'lobby' ? 'Player pool' : S.status === 'trading' ? 'Mini pool' : 'Pool', squads: 'Squads', log: 'Sold log', chat: `Chat` };
    const head = $('#tabsHead');
    head.innerHTML = list.map((k) => `<button class="tab ${ui.tab === k ? 'on' : ''}" data-tab="${k}">${labels[k]}</button>`).join('');
    head.onclick = (e) => {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      ui.tab = b.dataset.tab;
      $('#tabBody').dataset.kind = '';
      renderTabs(list);
    };
    const body = $('#tabBody');
    if (ui.tab === 'chat') return renderChat(body);
    if (ui.tab === 'pool') return renderPool(body);
    if (ui.tab === 'sets') return renderSets(body);
    const html = `<div class="tab-body" data-key="${ui.tab}">${ui.tab === 'squads' ? squadsHtml() : logHtml()}</div>`;
    if (body.dataset.kind === ui.tab) morph(body, html);
    else body.innerHTML = html;
    body.dataset.kind = ui.tab;
    body.onclick = (e) => {
      const b = e.target.closest('[data-sq]');
      if (b) { ui.squadTeam = b.dataset.sq; renderTabs(list); }
    };
  }

  function renderChat(body) {
    if (body.dataset.kind !== 'chat') {
      body.dataset.kind = 'chat';
      body.innerHTML = `<div class="chat-box"><div class="chat-msgs" id="msgs"></div>
        <form class="chat-form" id="chatForm"><input id="chatIn" maxlength="240" placeholder="Trash talk here…" autocomplete="off" /><button class="btn sm gold">Send</button></form></div>`;
      $('#chatForm').onsubmit = (e) => {
        e.preventDefault();
        const v = $('#chatIn').value.trim();
        if (!v) return;
        $('#chatIn').value = '';
        call('chat', { text: v });
      };
    }
    const box = $('#msgs');
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.innerHTML = S.chat.map((m) => m.system
      ? `<div class="msg sys">${esc(m.text)}</div>`
      : `<div class="msg">${m.team ? teamBadge(m.team, ';height:18px;min-width:30px;font-size:11px') : ''} <b>${esc(m.name)}</b> ${esc(m.text)}</div>`).join('');
    if (atBottom || !box.dataset.init) { box.scrollTop = box.scrollHeight; box.dataset.init = '1'; }
  }

  // ---------- sets view ----------
  if (!ui.setOpen) ui.setOpen = {};
  function renderSets(body) {
    const html = setsHtml();
    if (body.dataset.kind === 'sets') morph(body, html);
    else body.innerHTML = html;
    body.dataset.kind = 'sets';
    body.onclick = async (e) => {
      if (e.target.closest('#reshuffleBtn')) { call('host:reshuffle'); return; }
      const sk = e.target.closest('[data-skipsets]');
      if (sk) {
        e.preventDefault();
        e.stopPropagation();
        const names = JSON.parse(sk.dataset.skipsets);
        const n = (S.sets || []).filter((x) => names.includes(x.name)).reduce((a, x) => a + x.ids.length, 0);
        const what = names.length === 1 ? `<b>${esc(names[0])}</b>` : `the other ${names.length} uncapped sets`;
        const ok = await confirmBox('Skip ahead?', `${what} (${n} players) will be skipped and moved to the unsold list. Starred players can still come back in an accelerated round.`, 'Skip');
        if (ok) call('host:dropSets', { sets: names });
        return;
      }
      const b = e.target.closest('[data-wish]');
      if (b && !b.disabled) call('wish:toggle', { playerId: Number(b.dataset.wish) });
    };
    if (!body._setToggle) {
      body.addEventListener('toggle', onSetToggle, true);
      body._setToggle = true;
    }
  }
  function onSetToggle(e) {
    const d = e.target;
    if (d.tagName !== 'DETAILS' || !d.dataset.set || ui.setOpen[d.dataset.set] === d.open) return;
    ui.setOpen[d.dataset.set] = d.open;
    // closed sets are rendered without their players, so fill this one in
    const body = $('#tabBody');
    if (d.open && body?.dataset.kind === 'sets') renderSets(body);
  }
  function setsHtml() {
    const sets = S.sets || [];
    const c = S.current;
    let html = '<div class="tab-body" data-key="sets">';
    if (!sets.length) {
      html += `<p class="muted">${S.status === 'auction' ? 'No more players queued. The host can run an accelerated round from starred players.' : 'Sets appear here once the auction starts.'}</p>`;
      return html + '</div>';
    }
    const total = sets.reduce((a, x) => a + x.ids.length, 0);
    html += `<p class="hint">${S.status === 'lobby'
      ? (S.settings.shuffleSets !== false
        ? `This game's order for ${total} players. A marquee set opens, every capped set has a star or two, a few well-known uncapped sets are mixed in after the first 3 capped sets, and the rest of the uncapped come last.`
        : `The classic order for ${total} players: marquee, then rounds of batters, all-rounders, keepers, pacers and spinners, with well-known uncapped sets in between and the rest of the uncapped last.`)
      : `${sets.length} set${sets.length === 1 ? '' : 's'} and ${total} players still to come.`}${S.me.team ? ' Tap a player to star him for later.' : ''}</p>`;
    const curSet = S.status === 'auction' && c ? c.set : null;
    const canSkip = S.me.isHost && S.status === 'auction';
    const uncappedLeft = sets.filter((x) => /Uncapped/.test(x.name) && !/Uncapped stars/.test(x.name) && x.name !== curSet).map((x) => x.name);
    if (canSkip && uncappedLeft.length > 1) {
      html += `<div class="row" style="margin:-2px 0 10px"><button class="btn sm" data-skipsets='${esc(JSON.stringify(uncappedLeft))}'>Skip the other ${uncappedLeft.length} uncapped sets</button></div>`;
    }
    if (S.me.isHost && S.status === 'lobby' && S.settings.shuffleSets !== false) {
      html += `<div class="row" style="margin:-2px 0 10px"><button class="btn sm" id="reshuffleBtn">🔀 Reshuffle the order</button></div>`;
    }
    sets.forEach((st, i) => {
      const isRest = i === 0 && st.name === curSet;
      const isNext = (i === 0 && !isRest) || (i === 1 && sets[0].name === curSet);
      const open = ui.setOpen[st.name] ?? (i < 2);
      const tag = isRest ? '<span class="chip gold">Now</span>' : isNext ? '<span class="chip">Next</span>' : '';
      html += `<details class="set" data-set="${esc(st.name)}" data-key="set-${esc(st.name)}" ${open ? 'open' : ''}>
        <summary><span class="set-name">${esc(st.name)}</span>${tag}<span class="spacer"></span><span class="set-count">${isRest ? `${st.ids.length} left` : `${st.ids.length} player${st.ids.length === 1 ? '' : 's'}`}</span>${canSkip && !isRest ? `<button class="set-skip" data-skipsets='${esc(JSON.stringify([st.name]))}'>Skip</button>` : ''}</summary>
        ${open ? `<div class="set-grid">${st.ids.map(setChip).join('')}</div>` : ''}</details>`;
    });
    return html + '</div>';
  }
  function setChip(id) {
    const p = P.get(id);
    const wished = S.myWishlist.includes(id);
    return `<button class="set-chip ${wished ? 'wished' : ''}" data-wish="${id}" ${S.me.team ? '' : 'disabled'} title="${esc(p.desc || (wished ? 'Starred' : 'Star this player'))}">
      <span class="set-ico">${roleIcon(p)}</span><span class="set-txt"><span class="nm">${esc(p.name)}</span>
      <span class="sub">${fmt(p.basePrice)} ${roleLabel(p).toLowerCase()}${p.overseas ? ' <span class="os-mark">OS</span>' : ''}</span></span>
      <span class="set-star">${wished ? '★' : ''}</span></button>`;
  }

  function poolSource() {
    if (S.status === 'trading') {
      const owned = new Set(S.teams.flatMap((t) => t.players.map((p) => p.id)));
      const rel = S.released.filter((id) => !owned.has(id));
      return { upcoming: [], rest: [...META.players].filter((p) => !owned.has(p.id) && !rel.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name)).map((p) => p.id), unsold: rel, unsoldLabel: 'Released in trade window' };
    }
    if (S.status === 'lobby') return { upcoming: [], rest: [...META.players].sort((a, b) => a.name.localeCompare(b.name)).map((p) => p.id), unsold: [] };
    const up = S.upcoming.map((u) => u.id);
    return { upcoming: S.upcoming, rest: S.remainingIds.filter((id) => !up.includes(id)), unsold: S.unsold };
  }
  function prow(id, extra = '') {
    const p = P.get(id);
    const wished = S.myWishlist.includes(id);
    const n = S.wishCounts?.[id];
    return `<div class="prow">
      <button class="star ${wished ? 'on' : ''}" data-wish="${id}" title="Wishlist for accelerated round" ${S.me.team ? '' : 'disabled'}>${wished ? '★' : '☆'}</button>
      <div style="min-width:0"><div class="nm">${roleIcon(p)} ${esc(p.name)}</div><div class="sub">${p.desc ? esc(p.desc) : `${FLAGS[p.country] || ''} ${roleLabel(p)}`}${p.capped ? '' : ', uncapped'}${extra}</div></div>
      ${p.overseas ? '<span class="chip os">OS</span>' : '<span></span>'}
      <span class="small muted" style="text-align:right">${fmt(p.basePrice)}${n ? `<br><span style="color:var(--gold)">★${n}</span>` : ''}</span></div>`;
  }
  function renderPool(body) {
    if (body.dataset.kind !== 'pool') {
      body.dataset.kind = 'pool';
      body.innerHTML = `<div class="tab-body"><input class="search" id="poolSearch" placeholder="Search players" value="${esc(ui.search)}" />
        <div class="row wrap" id="poolFilters" style="gap:4px;margin-bottom:8px"></div><div id="poolList"></div></div>`;
      $('#poolSearch').oninput = (e) => { ui.search = e.target.value; renderPoolList(); };
      $('#poolFilters').onclick = (e) => {
        const b = e.target.closest('[data-f]');
        if (b) { ui.filter = b.dataset.f; renderPoolList(); }
      };
    }
    body.onclick = (e) => {
      if (e.target.closest('[data-more]')) { ui.poolLimit = (ui.poolLimit || 120) + 150; return renderPoolList(); }
      const b = e.target.closest('[data-wish]');
      if (b && !b.disabled) call('wish:toggle', { playerId: Number(b.dataset.wish) });
    };
    renderPoolList();
  }
  function renderPoolList() {
    const fl = [['ALL', 'All'], ['BAT', '🏏'], ['WK', '🧤'], ['AR', '⚡'], ['PACE', '🔥'], ['SPIN', '🌀'], ['UNCAP', 'Uncapped'], ['WISH', '★ Mine']];
    $('#poolFilters').innerHTML = fl.map(([k, l]) => `<button class="btn sm ${ui.filter === k ? 'gold' : ''}" data-f="${k}">${l}</button>`).join('');
    const q = ui.search.trim().toLowerCase();
    const ok = (id) => {
      const p = P.get(id);
      if (q && !p.name.toLowerCase().includes(q) && !p.countryName.toLowerCase().includes(q)) return false;
      if (ui.filter === 'WISH') return S.myWishlist.includes(id);
      if (ui.filter === 'UNCAP') return !p.capped;
      if (ui.filter !== 'ALL') return catOf(p) === ui.filter;
      return true;
    };
    const src = poolSource();
    let html = '';
    if (S.status === 'auction' && S.held === 'exhausted') {
      html += `<p class="small muted">Star the players you still want. The host can bring them back in an accelerated round.</p>`;
    } else if (S.status === 'trading') {
      html += `<p class="small muted">Star players you want in the mini auction. If the host picks "released + starred", only those come up.</p>`;
    } else if (S.status === 'auction') {
      html += `<p class="small muted">★ = you want this player. Only you see your stars. An accelerated round brings back starred players first, then a top-up set of unsold Indians in every role.</p>`;
    }

    const up = src.upcoming.filter((u) => ok(u.id));
    if (up.length) html += `<div class="section-title">Up next</div><div class="plist">${up.map((u) => prow(u.id, ` · ${esc(u.set)}`)).join('')}</div>`;
    const rest = src.rest.filter(ok);
    const lim = ui.poolLimit || 120;
    if (rest.length) html += `<div class="section-title">${S.status === 'lobby' ? 'All players' : 'Later in the auction'} (${rest.length})</div><div class="plist">${rest.slice(0, lim).map((id) => prow(id)).join('')}</div>${rest.length > lim ? `<button class="btn sm block" data-more="1" style="margin-top:8px">Show ${Math.min(150, rest.length - lim)} more</button>` : ''}`;
    const uns = src.unsold.filter(ok);
    if (uns.length) html += `<div class="section-title">${src.unsoldLabel || 'Unsold'} (${uns.length})</div><div class="plist">${uns.map((id) => prow(id)).join('')}</div>`;
    if (!up.length && !rest.length && !uns.length) html += `<p class="muted">No players match.</p>`;
    morph($('#poolList'), html);
  }

  function squadsHtml() {
    const owned = S.teams.filter((t) => t.owner);
    if (!ui.squadTeam || !owned.find((t) => t.code === ui.squadTeam)) ui.squadTeam = S.me.team || owned[0]?.code;
    const t = S.teams.find((x) => x.code === ui.squadTeam);
    if (!t) return '<p class="muted">No teams yet.</p>';
    // once an XI is submitted (team building, judging, results) show it the way it will play
    const lu = S.status === 'results' ? S.result?.lineups?.[t.code] : S.publicLineups?.[t.code];
    const byId = new Map(t.players.map((x) => [x.id, x]));
    let groups;
    let gl;
    if (lu?.xi?.length) {
      const used = new Set([...lu.xi, ...lu.impact]);
      groups = { xi: lu.xi.map((id) => byId.get(id)).filter(Boolean), ip: lu.impact.map((id) => byId.get(id)).filter(Boolean), bench: t.players.filter((x) => !used.has(x.id)) };
      gl = { xi: 'Playing XI', ip: 'Impact subs', bench: 'Bench' };
    } else {
      groups = { BAT: [], WK: [], AR: [], BOWL: [] };
      for (const x of t.players) groups[P.get(x.id).role].push(x);
      gl = { BAT: 'Batters', WK: 'Keepers', AR: 'All-rounders', BOWL: 'Bowlers' };
    }
    const tag = (id) => (lu ? `${id === lu.captain ? ' <span class="chip gold xs">C</span>' : ''}${id === lu.vc ? ' <span class="chip xs">VC</span>' : ''}${id === lu.wk ? ' <span class="chip xs">WK</span>' : ''}` : '');
    return `<div class="row wrap" style="gap:4px;margin-bottom:10px">${owned.map((x) => `<button data-sq="${x.code}" style="opacity:${x.code === t.code ? 1 : 0.5}">${teamBadge(x.code)}</button>`).join('')}</div>
      <div class="row" style="margin-bottom:6px"><b>${esc(t.owner?.name || '')}</b><div class="spacer"></div><span class="small muted">${t.count}/${S.settings.maxSquad} · OS ${t.overseas}/${S.settings.maxOverseas} · left ${fmt(t.purseLeft)}</span></div>
      ${Object.entries(groups).map(([k, arr]) => arr.length ? `<div class="section-title">${gl[k]} (${arr.length})</div>${arr.map((s) => {
        const p = P.get(s.id);
        return `<div class="log-row"><span>${roleIcon(p)}</span><span class="grow">${k === 'xi' ? `${arr.indexOf(s) + 1}. ` : ''}${esc(p.name)}${tag(s.id)} ${p.overseas ? '<span class="chip os">OS</span>' : ''}</span><b>${fmt(s.price)}</b></div>`;
      }).join('')}` : '').join('') || '<p class="muted">No players yet.</p>'}`;
  }
  function logHtml() {
    if (!S.log.length) return '<p class="muted">Nothing sold yet.</p>';
    return S.log.map((l) => {
      if (l.type === 'trade') {
        const names = (ids) => ids.map((id) => esc(P.get(id).name)).join(', ') || '-';
        return `<div class="log-row"><span class="chip gold">Trade</span><span class="grow small">${teamBadge(l.from)} gets ${names(l.get)} · ${teamBadge(l.to)} gets ${names(l.give)}${l.cash ? ` · ${fmt(Math.abs(l.cash))} to ${l.cash > 0 ? l.to : l.from}` : ''}</span></div>`;
      }
      const p = P.get(l.id);
      if (l.type === 'released' || l.type === 'retained' || l.type === 'kept') {
        return `<div class="log-row">${teamBadge(l.team)}<span class="grow muted">${l.type === 'released' ? 'Released' : l.type === 'kept' ? 'Retained' : 'Took back'} ${esc(p.name)}</span><b>${fmt(l.price)}</b></div>`;
      }
      return l.type === 'sold'
        ? `<div class="log-row">${teamBadge(l.team)}<span class="grow">${esc(p.name)}${l.rtm ? ' <span class="chip rtm xs">RTM</span>' : ''}</span><b>${fmt(l.price)}</b></div>`
        : `<div class="log-row"><span class="chip">${l.type === 'skipped' ? 'Skipped' : 'Unsold'}</span><span class="grow muted">${esc(p.name)}</span></div>`;
    }).join('');
  }

  // ---------- auction ----------
  function renderAuction() {
    const fresh = setView('auction', `${topbar('<span id="progressTxt" class="small muted"></span>')}
      <div class="progress"><b id="progressBar" style="width:0"></b></div>
      <div class="page"><div class="auction">
        <div class="col-teams"><div class="teams-list" id="teams"></div></div>
        <div class="card stage" id="stage"></div>
        <div class="card col-tabs"><div class="tabs" id="tabsHead"></div><div id="tabBody"></div></div>
      </div></div>`);
    if (fresh) {
      bindTopbar();
      ui.tab = 'sets';
      $('#teams').onclick = (e) => {
        const r = e.target.closest('[data-team]');
        if (r) { ui.squadTeam = r.dataset.team; ui.tab = 'squads'; renderTabs(['sets', 'pool', 'squads', 'log', 'chat']); }
      };
    }
    const soldCount = S.teams.reduce((a, t) => a + t.count, 0);
    const done = S.totalInPool - S.queueLength;
    $('#progressTxt').textContent = `${S.stage === 'mini' ? 'Mini auction · ' : ''}${S.round === 'accelerated' ? 'Accelerated · ' : ''}${soldCount} sold · ${S.queueLength} left`;
    $('#progressBar').style.width = `${S.totalInPool ? Math.min(100, (done / S.totalInPool) * 100) : 0}%`;
    $('#conn').innerHTML = S.paused ? '<span class="chip gold">Paused</span>' : '';
    renderTeams();
    renderStage();
    renderTabs(['sets', 'pool', 'squads', 'log', 'chat']);
  }

  function renderTeams() {
    const c = S.current;
    morph($('#teams'), S.teams.filter((t) => t.owner).map((t) => {
      const lead = c?.bid?.team === t.code && c.phase === 'bidding';
      const passed = c?.phase === 'bidding' && c.passes.includes(t.code);
      return `<div class="team-row ${lead ? 'lead' : ''} ${t.code === S.me.team ? 'me' : ''}" data-team="${t.code}" style="--tc:${t.color}">
        <span class="stripe"></span>
        <div style="min-width:0"><div class="owner">${teamBadge(t.code)}<span class="grow" style="overflow:hidden;text-overflow:ellipsis">${esc(t.owner.name)}</span><span class="dot ${t.owner.online ? 'on' : ''}"></span></div>
        <div class="tags"><span class="chip">${t.count}/${S.settings.maxSquad}</span><span class="chip os">OS ${t.overseas}</span>
        ${t.done ? '<span class="chip green">Done</span>' : ''}${passed ? '<span class="chip red">Pass</span>' : ''}${lead ? '<span class="chip gold">Leading</span>' : ''}</div></div>
        <div class="purse">${fmt(t.purseLeft)}<div class="small muted" style="font:500 11px Inter">left</div></div></div>`;
    }).join(''));
  }

  function hostBar() {
    if (!S.me.isHost) return '';
    const c = S.current;
    const bidding = c?.phase === 'bidding';
    return `<div class="hostbar"><span class="lbl">HOST</span>
      ${S.paused ? '<button class="btn sm gold" data-h="resume">▶ Resume</button>' : '<button class="btn sm" data-h="pause">⏸ Pause</button>'}
      <button class="btn sm" data-h="skip" ${bidding ? '' : 'disabled'}>⏭ Skip player</button>
      <button class="btn sm" data-h="skipSet" ${c ? '' : 'disabled'}>Skip set</button>
      <button class="btn sm" data-h="accelerate">⚡ Accelerated round</button>
      <div class="spacer"></div><button class="btn sm red" data-h="end">End auction</button></div>`;
  }

  // ---------- secret mission ----------
  // Hidden by default so friends glancing at your phone can't read it; tap to peek for a few seconds
  function missionStrip() {
    const m = S.myMission;
    if (!m) return '';
    const peek = ui.peekUntil > Date.now();
    return `<div class="mission-strip ${peek ? 'open' : ''} ${m.done ? 'done' : ''}" data-mission>${peek
      ? `<span>🤫 <b>${esc(m.text)}</b> <span class="small">${m.done ? '✅ Done!' : esc(m.progress || '')}</span></span>`
      : `<span>🤫 Mission${m.done ? ' ✅' : ''} · tap to peek</span>`}</div>`;
  }
  function bindMission(root) {
    const el = root.querySelector('[data-mission]');
    if (!el) return;
    el.onclick = () => {
      ui.peekUntil = ui.peekUntil > Date.now() ? 0 : Date.now() + 4000;
      render();
      clearTimeout(ui.peekTimer);
      ui.peekTimer = setTimeout(() => { ui.peekUntil = 0; if (S?.status === 'auction') render(); }, 4100);
    };
  }
  function missionIntro() {
    const m = S.myMission;
    if (!m || S.status !== 'auction' || S.current || S.startsAt) { ui.misShown = false; return; } // the countdown card shows it; once bidding starts it lives in the 🤫 strip
    const key = `gavel_mis_${S.code}_${S.gameNo}`;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { /* private mode */ }
    if ($('#modal-root').innerHTML) { ui.misShown = false; try { localStorage.removeItem(key); } catch { /* */ } return; } // another dialog is open, try on the next update
    const root = $('#modal-root');
    root.innerHTML = `<div class="modal-back"><div class="modal card mission-modal"><div style="font-size:44px">🤫</div><h3>Your secret mission</h3>
      <p class="mission-text">${esc(m.text)}</p><p class="small muted">Complete it for +${S.missionPoints || 2} room points. Nobody else can see this. Tap the 🤫 strip above the bid bar to peek at it any time.</p>
      <button class="btn gold block" id="misOk">Got it</button></div></div>`;
    $('#misOk').onclick = () => { root.innerHTML = ''; };
  }

  function tickMiniIn() {
    const el = $('#miniIn');
    if (!el || !S?.miniStartsAt) return;
    el.textContent = `${Math.max(0, Math.ceil((S.miniStartsAt - (Date.now() + clockOffset)) / 1000))}s`;
  }
  setInterval(tickMiniIn, 200);
  function tickStartIn() {
    const el = $('#startIn');
    if (!el || !S?.startsAt) return;
    el.textContent = `${Math.max(0, Math.ceil((S.startsAt - (Date.now() + clockOffset)) / 1000))}s`;
  }
  setInterval(tickStartIn, 250);
  function tickBotVote() {
    const el = $('#bvTime');
    if (!el || !S?.botVote) return;
    el.textContent = `${Math.max(0, Math.ceil((S.botVote.endsAt - (Date.now() + clockOffset)) / 1000))}s left`;
  }
  setInterval(tickBotVote, 250);

  function renderStage() {
    const st = $('#stage');
    const c = S.current;
    const me = S.teams.find((t) => t.code === S.me.team);
    let html = '';
    if (!c) {
      const wished = S.starredTotal || 0;
      const bv = S.botVote;
      if (bv) {
        const canVote = S.me.team && S.teams.find((t) => t.code === S.me.team)?.owner && !S.teams.find((t) => t.code === S.me.team)?.owner?.bot;
        html = `<div class="held bot-vote"><div style="font-size:44px">🤖</div><h2>Add a computer owner?</h2>
          <p class="bv-pitch">Whatever the number of teams, a bot keeps the bidding competitive, and its secret style makes every auction play out differently.</p>
          <p class="muted">It takes a free franchise and bids on its own. Its style is revealed at the results. Majority wins, a tie means no bot.</p>
          ${canVote ? `<div class="row" style="justify-content:center;margin-top:14px"><button class="btn ${bv.mine === true ? 'green' : ''}" data-bv="1">👍 Yes, add a bot</button><button class="btn ${bv.mine === false ? 'red' : ''}" data-bv="0">👎 No bot</button></div>` : ''}
          <p class="small muted" style="margin-top:12px">${bv.yes} yes · ${bv.no} no · ${bv.total - bv.yes - bv.no} still voting · <span id="bvTime" data-live></span></p>
          ${S.me.isHost ? '<button class="btn sm" id="bvClose" style="margin-top:6px">Close vote now</button>' : ''}</div>`;
        morph(st, html);
        st.querySelectorAll('[data-bv]').forEach((b) => (b.onclick = () => call('botvote', { yes: b.dataset.bv === '1' })));
        $('#bvClose') && ($('#bvClose').onclick = () => call('host:closeBotVote'));
        tickBotVote();
        return;
      }
      if (S.startsAt) {
        html = `<div class="held start-count"><div style="font-size:44px">🤫</div><h2>First player in <span id="startIn" data-live></span></h2>
          <p class="muted">${S.myMission ? 'Read your secret mission now so you don\'t miss a bid.' : 'Owners are reading their secret missions.'}</p>
          ${S.myMission ? `<div class="mission-preview"><b>${esc(S.myMission.text)}</b><div class="small muted">+${S.missionPoints || 2} room points if you pull it off. Nobody else can see this.</div></div>` : ''}
          ${S.me.isHost ? '<button class="btn gold" id="startNow" style="margin-top:12px">Start now</button>' : ''}</div>`;
        morph(st, html);
        $('#startNow') && ($('#startNow').onclick = () => call('host:startNow'));
        tickStartIn();
        return;
      }
      if (S.held === 'allDone') {
        html = `<div class="held"><div style="font-size:44px">🤝</div><h2>Everyone's done</h2><p class="muted">All teams are satisfied. ${S.me.isHost ? 'End the auction to start team building, or resume if someone changes their mind.' : 'Waiting for the host to end the auction.'}</p>
          ${S.me.isHost ? '<div class="row" style="justify-content:center;margin-top:14px"><button class="btn gold" data-h="end">End auction & build XIs</button><button class="btn" data-h="resume">Keep going</button></div>' : ''}</div>`;
      } else if (S.held === 'exhausted') {
        html = `<div class="held"><div style="font-size:44px">📋</div><h2>${S.round === 'accelerated' ? 'Accelerated round done' : 'All sets are done'}</h2>
          <p class="muted">${wished} player${wished === 1 ? '' : 's'} starred for an accelerated round. Star more in the Pool tab.</p>
          <p class="small muted">An accelerated round brings back the starred players, then a top-up set of the best unsold Indians in every role (plus 2 overseas), so short squads can still fill an XI.</p>
          ${S.me.isHost ? `<div class="row" style="justify-content:center;margin-top:14px"><button class="btn gold" data-h="accelerate">⚡ Run accelerated round</button><button class="btn red" data-h="end">End auction</button></div>` : '<p class="small muted">Waiting for the host.</p>'}</div>`;
      } else {
        html = `<div class="held"><h2>Getting the next player…</h2></div>`;
      }
      morph(st, missionStrip() + html + hostBar());
      bindHost(st);
      bindMission(st);
      return;
    }
    const p = P.get(c.id);
    const lead = c.bid ? S.teams.find((t) => t.code === c.bid.team) : null;
    html += `<div class="stage-head"><span class="chip">${esc(c.set)}</span>${S.paused ? '<span class="chip gold">PAUSED</span>' : ''}<div class="spacer"></div>
      ${me ? `<span>You: <b style="color:var(--text)">${fmt(me.purseLeft)}</b> · ${me.count}/${S.settings.maxSquad} · OS ${me.overseas}/${S.settings.maxOverseas}${S.stage === 'mini' && S.rtmCards?.[me.code] ? ` · RTM ${S.rtmCards[me.code]}` : ''}</span>` : '<span>Spectating</span>'}</div>
      <div class="player-hero" data-key="p${c.id}"><div>
        <div class="player-name${p.name.length > 17 ? ' long' : ''}">${esc(p.name)}</div>
        ${p.desc ? `<div class="player-desc">${esc(p.desc)}</div>` : ''}
        <div class="player-meta"><span class="chip">${FLAGS[p.country] || ''} ${esc(p.countryName)}</span><span class="chip">${roleIcon(p)} ${roleLabel(p)}</span>
          ${p.overseas ? '<span class="chip os">Overseas</span>' : ''}${p.capped ? '' : '<span class="chip">Uncapped</span>'}${p.iplTeam ? `<span class="chip">IPL 2027: ${p.iplTeam}</span>` : ''}${S.rtmFrom?.[p.id] ? `<span class="chip rtm">RTM: ${S.rtmFrom[p.id]}</span>` : ''}<span class="chip gold">Base ${fmt(p.basePrice)}</span>${S.wishCounts?.[p.id] ? `<span class="chip">★ ${S.wishCounts[p.id]}</span>` : ''}${S.myWishlist?.includes(p.id) ? '<span class="chip mystar">★ Your star is up</span>' : ''}</div>
      </div>
      <div class="timer" id="timer"><svg width="132" height="132" viewBox="0 0 132 132"><circle cx="66" cy="66" r="58" stroke="rgba(238,240,230,.10)" stroke-width="9" fill="none"/>
        <circle id="ring" data-live cx="66" cy="66" r="58" stroke="#FFB627" stroke-width="9" fill="none" stroke-linecap="round" stroke-dasharray="364.4" stroke-dashoffset="0"/></svg>
        <div class="num led" id="tnum" data-live>-</div><div class="lbl">${c.phase === 'rtm' ? 'RTM' : c.phase !== 'bidding' ? '' : c.bid ? 'to sell' : 'no bids'}</div></div></div>`;
    html += missionStrip();

    if (c.phase === 'bidding') {
      html += `<div class="bidline">${lead ? teamBadge(lead.code, ';height:34px;min-width:58px;font-size:18px') : ''}
        <div class="grow"><div class="amt led">${c.bid ? fmt(c.bid.amount) : fmt(p.basePrice)}</div>
        <div class="who">${lead ? `${esc(lead.owner?.name || lead.code)} leads${c.bidders.length > 1 ? ` · ${c.bidders.length} teams in the war` : ''}` : 'Opening price · nobody has bid yet'}</div></div>
        <div class="going" id="going" data-live></div></div>
        ${S.stage === 'mini' && p.overseas && c.bid && c.bid.amount > 1800 ? `<div class="small muted" style="margin:6px 22px 0">Mini auction rule: ${esc(p.name)} only takes home ₹18 Cr, the extra ${fmt(c.bid.amount - 1800)} goes to the BCCI. Your purse still pays the full bid.</div>` : ''}`;
      if (me) {
        const isLead = c.bid?.team === me.code;
        const passed = c.passes.includes(me.code);
        const blocked = c.myBlock || S.paused || me.done || isLead;
        const curAmt = c.bid ? c.bid.amount : p.basePrice;
        const jump = (x) => Math.max(c.minBid, Math.ceil((curAmt + x) / 5) * 5);
        html += `<div class="bid-actions">
          <button class="btn green bid-main" data-bid="${c.minBid}" ${blocked ? 'disabled' : ''}>${isLead ? 'You hold the bid' : `BID ${fmt(c.minBid)}`}</button>
          <div class="bid-jumps">
            ${[50, 100].map((x) => `<button class="btn" data-bid="${jump(x)}" ${blocked ? 'disabled' : ''}>+${fmt(x).replace('₹', '')}</button>`).join('')}
            <button class="btn red" id="passBtn" ${passed || isLead || S.paused ? 'disabled' : ''}>${passed ? 'Passed' : 'Pass'}</button>
          </div>
          ${c.myBlock && !isLead ? `<div class="block-msg">${esc(c.myBlock)}</div>` : ''}
          ${me.done ? `<div class="block-msg" style="color:var(--muted)">You're marked done, so you auto-pass every player.</div>` : ''}
          <div class="row" style="justify-content:space-between"><span class="small muted">Tip: press <b>B</b> to bid</span>
            <button class="btn sm ${me.done ? 'green' : ''}" id="doneBtn">${me.done ? '✓ I\'m done (undo)' : 'I\'m done with my squad'}</button></div>
        </div>`;
      }
      if (c.history.length) {
        html += `<div class="history">${c.history.slice(0, 10).map((h) => `<span class="chip">${h.team} ${fmt(h.amount)}</span>`).join('')}</div>`;
      }
    } else if (c.phase === 'rtm') {
      const r = c.rtm;
      const step = r.step || 'offer';
      const holder = S.teams.find((x) => x.code === r.team);
      const winner = S.teams.find((x) => x.code === r.winner);
      const mine = S.me.team === r.team;
      const iWon = S.me.team === r.winner;
      const cards = S.rtmCards?.[r.team] ?? 0;
      const hn = esc(holder.owner?.name || r.team);
      const wn = esc(winner.owner?.name || r.winner);
      const minRaise = nextBidFrom(r.price);
      const text = step === 'offer'
        ? `${esc(winner.name)} won the bid at <b>${fmt(r.price)}</b>. ${mine ? `You released him in the trade window. Use RTM and ${wn} gets one final raise, then you decide again.` : `${hn} can use an RTM card. If they do, ${wn} gets one final raise.`}`
        : step === 'raise'
          ? `${hn} used RTM at <b>${fmt(r.price)}</b>. ${iWon ? 'You get one final raise. Raise, and they must match it or lose him. No raise, and he goes back to them.' : `${wn} gets one final raise.`}`
          : `${wn} raised to <b>${fmt(r.price)}</b>. ${mine ? 'Match it and he is yours. Let him go and you keep your RTM card.' : `${hn} must match it or let him go.`}`;
      html += `<div class="rtm-box">${teamBadge(r.team, ';height:34px;min-width:58px;font-size:18px')}
        <div class="grow"><div class="rtm-title">Right to Match${step === 'raise' ? ' · final raise' : step === 'match' ? ' · match?' : ''}</div>
        <div class="small">${text}</div></div></div>`;
      if (mine && step !== 'raise') {
        html += `<div class="bid-actions"><button class="btn gold bid-main" id="rtmUse">${step === 'offer' ? `Use RTM · ${fmt(r.price)}` : `Match · ${fmt(r.price)}`}</button>
          <div class="row" style="justify-content:space-between"><span class="small muted">${cards} card${cards === 1 ? '' : 's'} left</span><button class="btn sm" id="rtmSkip">Let him go</button></div></div>`;
      } else if (iWon && step === 'raise') {
        html += `<div class="bid-actions"><div class="row wrap" style="gap:8px">${[0, 50, 100, 200].map((x) => `<button class="btn ${x === 0 ? 'gold bid-main' : ''}" data-raise="${minRaise + x}">${x === 0 ? `Raise to ${fmt(minRaise)}` : fmt(minRaise + x)}</button>`).join('')}</div>
          <div class="row" style="justify-content:flex-end"><button class="btn sm" id="rtmNoRaise">No raise, let him go back</button></div></div>`;
      } else {
        html += `<p class="small muted" style="margin:10px 22px 0">Waiting for ${step === 'raise' ? wn : hn}…</p>`;
      }
    } else {
      const sold = c.phase === 'sold';
      const t = sold ? S.teams.find((x) => x.code === c.bid.team) : null;
      html += sold
        ? `<div class="result-banner" style="background:${t.color};color:${t.text}">${c.bid.rtm ? 'RTM ' : 'SOLD '}${fmt(c.bid.amount)}<small>to ${esc(t.name)} (${esc(t.owner?.name || '')})${c.bid.rtm ? ' with a Right to Match card' : ''}</small></div>`
        : `<div class="result-banner unsold">${c.reason === 'skip' ? 'SKIPPED' : 'UNSOLD'}<small>${c.reason === 'skip' ? 'Host skipped this player' : 'No takers'}</small></div>`;
    }
    const sv = S.skipVote;
    const myOwner = S.me.team && !S.teams.find((t) => t.code === S.me.team)?.owner?.bot;
    if (sv && myOwner && c.phase === 'bidding') {
      html += `<div class="skipvote"><button class="btn sm ${sv.mine ? 'gold' : 'ghost'}" id="skipVoteBtn">⏭ ${sv.mine ? 'You want to skip this set (undo)' : 'Skip this set'}</button>
        <span class="small muted">${sv.count}/${sv.total} want to skip "${esc(sv.set)}". Everyone has to agree.</span></div>`;
    }
    morph(st, html + hostBar());
    renderMiniBid();
    bindHost(st);
    bindMission(st);
    $('#skipVoteBtn') && ($('#skipVoteBtn').onclick = () => call('set:skipvote'));
    st.querySelectorAll('[data-bid]').forEach((b) => (b.onclick = () => call('bid', { amount: Number(b.dataset.bid) })));
    $('#passBtn') && ($('#passBtn').onclick = () => call('pass'));
    $('#rtmUse') && ($('#rtmUse').onclick = () => call('rtm:decide', { use: true }));
    $('#rtmSkip') && ($('#rtmSkip').onclick = () => call('rtm:decide', { use: false }));
    st.querySelectorAll('[data-raise]').forEach((b) => (b.onclick = () => call('rtm:raise', { amount: Number(b.dataset.raise) })));
    $('#rtmNoRaise') && ($('#rtmNoRaise').onclick = () => call('rtm:raise', { amount: null }));
    $('#doneBtn') && ($('#doneBtn').onclick = async () => {
      const mine = S.teams.find((t) => t.code === S.me.team);
      const have = mine?.players?.length ?? 0;
      const min = S.settings.minSquad;
      if (mine && !mine.done && have < min) {
        const short = have < 11
          ? `You can't field a full XI yet, so you'll play short and get marked down hard.`
          : `The judge will notice the thin bench, and you'll have fewer players to trade later.`;
        const ok = await confirmBox(`Done with ${have} players?`, `The suggested minimum is ${min}. ${short} You'll auto-pass every player from here.`, 'Done anyway');
        if (!ok) return;
      }
      call('done:toggle');
    });
    tickTimer();
  }

  function bindHost(root) {
    root.querySelectorAll('[data-h]').forEach((b) => (b.onclick = async () => {
      const h = b.dataset.h;
      if (h === 'end') {
        const ok = await confirmBox('End the auction?', 'Everyone moves to building their Playing XI. If a player is up with a bid, they go to the highest bidder.', 'End auction', true);
        if (!ok) return;
      }
      if (h === 'skipSet') {
        const ok = await confirmBox('Skip this set?', `Everyone left in <b>${esc(S.current?.set || '')}</b> goes to the unsold list. They can come back in an accelerated round if starred.`, 'Skip set');
        if (!ok) return;
      }
      if (h === 'accelerate') {
        const n = S.starredTotal || 0;
        const ok = await confirmBox('Start accelerated round?', `Only the ${n} starred player${n === 1 ? '' : 's'} (from the remaining pool and unsold list) will come up. Everyone else is skipped.`, 'Start');
        if (!ok) return;
      }
      call(`host:${h}`);
    }));
  }

  // timer loop
  let lastTickSec = null;
  // ---------- mini bid bar: when the big bid panel scrolls off screen ----------
  function mainBidOffscreen() {
    const r = $('.bidline')?.getBoundingClientRect();
    if (!r) return false;
    const top = Math.max(0, $('.topbar')?.getBoundingClientRect().bottom || 0) + 4;
    return r.bottom < top || r.top > innerHeight - 60;
  }
  function renderMiniBid() {
    let el = $('#miniBid');
    const c = S?.current;
    const show = S && S.status === 'auction' && c && c.phase === 'bidding' && view === 'auction' && mainBidOffscreen();
    if (!show) { el?.classList.remove('on'); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'miniBid';
      document.body.appendChild(el);
      el.onclick = (e) => {
        const b = e.target.closest('[data-bid]');
        if (b) return call('bid', { amount: Number(b.dataset.bid) });
        if (e.target.closest('.mb-info')) $('#stage')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    }
    const p = P.get(c.id);
    const me = S.me.team ? S.teams.find((t) => t.code === S.me.team) : null;
    const isLead = c.bid?.team === me?.code;
    const blocked = !me || c.myBlock || S.paused || me.done || isLead;
    const html = `<div class="mb-info" title="Back to the auction">
        ${c.bid ? teamBadge(c.bid.team, ';height:22px;min-width:38px;font-size:12px') : ''}
        <span class="mb-name">${esc(p.name)}</span><span class="mb-amt led">${fmt(c.bid ? c.bid.amount : p.basePrice)}</span><span class="mb-secs led" id="mbSecs"></span></div>
      ${me ? `<button class="btn green mb-bid" data-bid="${c.minBid}" ${blocked ? 'disabled' : ''}>${isLead ? 'Yours' : `BID ${fmt(c.minBid)}`}</button>` : ''}`;
    // only touch the bar when something changed, so it doesn't jump while you scroll
    if (el._html !== html) { el.innerHTML = html; el._html = html; tickTimer(); }
    if (!el.classList.contains('on')) el.classList.add('on');
  }
  let mbRaf = 0;
  addEventListener('scroll', () => { if (mbRaf) return; mbRaf = setTimeout(() => { mbRaf = 0; renderMiniBid(); }, 60); }, { passive: true, capture: true });

  function tickTimer() {
    const c = S?.current;
    const num = $('#tnum');
    if (!num || !c) return;
    const ring = $('#ring');
    let remaining;
    let duration = c.duration;
    if (c.phase === 'rtm') { remaining = Math.max(0, c.rtm.endsAt - (Date.now() + clockOffset)); duration = 10000; }
    else if (c.phase !== 'bidding') remaining = 0;
    else if (S.paused) remaining = c.remaining ?? 0;
    else remaining = Math.max(0, c.endsAt - (Date.now() + clockOffset));
    const secs = Math.ceil(remaining / 1000);
    num.textContent = c.phase === 'bidding' || c.phase === 'rtm' ? secs : c.phase === 'sold' ? '🔨' : '–';
    const frac = duration ? Math.min(1, remaining / duration) : 0;
    ring.setAttribute('stroke-dashoffset', String(364.4 * (1 - frac)));
    ring.setAttribute('stroke', secs <= 2 ? '#E2483D' : secs <= 4 ? '#FF8A1F' : '#FFB627');
    const going = $('#going');
    if (going) going.textContent = c.phase === 'bidding' && c.bid && !S.paused ? (secs === 2 ? 'Going once' : secs === 1 ? 'Going twice' : '') : '';
    const mbs = $('#mbSecs');
    if (mbs) { mbs.textContent = c.phase === 'bidding' ? secs : ''; mbs.classList.toggle('hot', secs <= 2); }
    if (c.phase === 'bidding' && !S.paused && secs <= 3 && secs > 0 && secs !== lastTickSec) sfx.tick();
    lastTickSec = secs;
  }
  setInterval(tickTimer, 100);

  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'b' || e.metaKey || e.ctrlKey) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    const b = $('.bid-main');
    if (b && !b.disabled) b.click();
  });

  // ---------- building ----------
  function squadOf(code) {
    const t = S.teams.find((x) => x.code === code);
    return t ? t.players.map((s) => ({ ...P.get(s.id), price: s.price })) : [];
  }
  // No ratings on this screen: auto-pick goes by roles and by what you paid in the auction
  const isBowler = (p) => p.role === 'BOWL' || p.role === 'AR';
  function autoPick(squad) {
    const max = S.settings.maxOverseasXI;
    const picked = [];
    let os = 0;
    const add = (p) => {
      if (!p || picked.includes(p) || picked.length >= 11) return false;
      if (p.overseas && os >= max) return false;
      picked.push(p);
      if (p.overseas) os++;
      return true;
    };
    const byPrice = [...squad].sort((a, b) => b.price - a.price || a.name.localeCompare(b.name));
    for (const k of byPrice.filter((p) => p.role === 'WK')) if (add(k)) break;
    let nb = picked.filter(isBowler).length;
    for (const b of byPrice.filter(isBowler)) { if (nb >= 5) break; if (add(b)) nb++; }
    for (const p of byPrice) add(p);
    const order = { top: 0, mid: 1, fin: 2, tail: 3 };
    const roleOrder = { BAT: 0, WK: 1, AR: 2, BOWL: 3 };
    const xi = [...picked].sort((a, b) => order[a.batPos] - order[b.batPos] || roleOrder[a.role] - roleOrder[b.role]).map((p) => p.id);
    const lead = [...picked].sort((a, b) => b.price - a.price);
    const wk = (picked.find((p) => p.role === 'WK') || picked.find((p) => p.role === 'BAT') || picked[0])?.id ?? null;
    const impact = byPrice.filter((p) => !xi.includes(p.id) && (os < max || !p.overseas)).slice(0, 5).map((p) => p.id);
    return { xi, impact, captain: lead[0]?.id ?? null, vc: lead[1]?.id ?? null, wk };
  }
  function lineupChecks(d, squad) {
    const byId = new Map(squad.map((p) => [p.id, p]));
    const xi = d.xi.map((id) => byId.get(id)).filter(Boolean);
    const imp = d.impact.map((id) => byId.get(id)).filter(Boolean);
    const allOs = squad.filter((p) => p.overseas).length;
    const need = Math.min(11, squad.length - allOs + Math.min(allOs, S.settings.maxOverseasXI));
    const os = xi.filter((p) => p.overseas).length;
    const bowlers = xi.filter(isBowler).length;
    const max = S.settings.maxOverseasXI;
    const keeper = byId.get(d.wk);
    return [
      { ok: xi.length === need, hard: true, t: `${xi.length}/${need} in the XI${need < 11 ? ' (short squad)' : ''}` },
      { ok: os <= max, hard: true, t: `${os}/${max} overseas in XI` },
      { ok: !(os >= max && imp.some((p) => p.overseas)), hard: true, t: os >= max
        ? (imp.some((p) => p.overseas)
          ? `XI has ${max} overseas (${xi.filter((p) => p.overseas).map((p) => p.name.split(' ').slice(-1)[0]).join(', ')}), so ${imp.filter((p) => p.overseas).map((p) => p.name).join(', ')} can't be an impact sub`
          : `XI has ${max} overseas, so impact subs must be Indian`)
        : `${max - os} overseas spot${max - os === 1 ? '' : 's'} left, so an overseas impact sub is fine` },
      { ok: !!d.captain && (xi.length < 2 || !!d.vc), hard: true, t: 'Captain and vice-captain picked' },
      { ok: !!keeper || xi.length === 0, hard: true, t: 'Wicketkeeper picked (WK)' },
      keeper && { ok: keeper.role === 'WK', t: keeper.role !== 'WK' ? `${keeper.name} is a part-time keeper` : 'Specialist keeper' },
      { ok: bowlers >= 5, t: `${bowlers} bowlers and all-rounders (want 5+)` },
      { ok: xi.some((p) => isBowler(p) && p.bowlType === 'S'), t: 'A spin option' },
      { ok: xi.some((p) => isBowler(p) && p.bowlType === 'P'), t: 'A pace option' },
      { ok: xi.some((p) => p.batPos === 'fin'), t: 'A finisher in the order' },
      { ok: imp.length > 0, t: 'At least one Impact Player sub' },
    ].filter(Boolean);
  }

  let saveTimer = null;
  function saveDraft(submit = false) {
    clearTimeout(saveTimer);
    const run = () => call('lineup:save', { lineup: ui.draft, submit }, !submit).then((r) => {
      if (r.ok && submit) toast('Lineup submitted!', true);
    });
    if (submit) return run();
    saveTimer = setTimeout(run, 600);
  }

  function renderBuilding() {
    if (ui.dragging) return; // don't rebuild the list under someone's finger
    const fresh = setView('building', `${topbar('<span id="hostJudge"></span>')}<div class="page"><div class="builder">
      <div class="card pad"><div class="row"><h2 style="font-size:26px">Your squad <span id="benchCount" class="muted" style="font-size:16px"></span></h2><div class="spacer"></div><button class="btn sm" id="autoBtn">✨ Auto-pick</button></div>
        <p class="small muted" style="margin:4px 0 10px">Drag ⠿ a player into the Playing XI or Impact subs, or tap <b>XI</b> / <b>IP</b>. Whoever is left here sits on the bench.</p><div id="squadList" class="drop-list"></div></div>
      <div class="card pad"><h2 style="font-size:26px">Playing XI${S.stage === 'mini' ? ' <span class="chip gold" style="vertical-align:middle">After trades + mini auction</span>' : ''}</h2><p class="small muted" style="margin:4px 0 10px">Batting order top to bottom. Drag ⠿ to move a player, or drag him back up to drop him. C = captain, VC = vice-captain, WK = wicketkeeper.</p>
        <div id="xiList" class="drop-list"></div><div class="section-title">Impact Player subs (up to 5, first is your preferred)</div><div id="impList" class="drop-list"></div></div>
      <div class="col-checks"><div class="card pad"><h2 style="font-size:24px">Checklist</h2><div class="checks" id="checks" style="margin:10px 0 14px"></div><div id="submitArea"></div></div>
        <div class="card pad" style="margin-top:14px"><h2 style="font-size:22px;margin-bottom:6px">Teams</h2><div id="subStatus"></div><div id="judgePanel" style="margin-top:14px"></div><div id="judgeErr"></div></div>
        <div class="card" style="margin-top:14px"><div class="tabs" id="tabsHead"></div><div id="tabBody"></div></div></div>
      </div><div class="card pad" style="margin-top:14px" id="xiWall"></div></div>`);
    if (fresh) {
      bindTopbar();
      $('.builder').addEventListener('pointerdown', onDragStart);
    }
    morph($('#xiWall'), xiWallHtml());
    const team = S.me.team;
    const mine = S.teams.find((t) => t.code === team);
    $('#hostJudge').innerHTML = S.me.isHost ? `<button class="btn sm" id="reopenBtn">Reopen auction</button>` : '';
    $('#reopenBtn') && ($('#reopenBtn').onclick = async () => {
      if (await confirmBox('Reopen the auction?', 'Goes back to the auction so you can run an accelerated round from starred players.', 'Reopen')) call('host:reopen');
    });
    const judgePanel = $('#judgePanel');
    if (S.me.isHost) {
      morph(judgePanel, `<button class="btn gold block" id="startJudgeBtn">⚖️ Start judging</button>
        <p class="hint">Locks every XI. You copy a prompt into ChatGPT or Claude and paste its answer back. Everyone else plays a guessing game meanwhile.</p>`);
      $('#startJudgeBtn').onclick = async () => {
        const pending = S.teams.filter((t) => t.owner && t.count && !t.lineupSubmitted).map((t) => t.code);
        if (pending.length && !(await confirmBox('Start judging now?', `${pending.join(', ')} haven't submitted. Their saved draft (or an auto-picked XI) will be used.`, 'Start judging'))) return;
        call('host:startJudging');
      };
    } else {
      morph(judgePanel, '<p class="hint">The host starts judging once everyone has submitted.</p>');
    }
    $('#subStatus').innerHTML = S.teams.filter((t) => t.owner).map((t) => `<div class="member">${teamBadge(t.code)}<span class="grow">${esc(t.owner.name)}</span>
      <span class="small ${t.count < S.settings.minSquad ? 'short' : 'muted'}">${t.count}/${S.settings.minSquad}+ players</span>${t.lineupSubmitted ? '<span class="chip green">Submitted</span>' : '<span class="chip">Building</span>'}</div>`).join('');
    $('#judgeErr').innerHTML = S.judgeError ? `<p class="block-msg" style="text-align:left;margin-top:10px">${esc(S.judgeError)}</p>` : '';
    renderTabs(['squads', 'chat']);

    if (!team || !mine) {
      $('#squadList').innerHTML = '<p class="muted">You are spectating. Sit back and watch the judging.</p>';
      $('#xiList').innerHTML = '';
      $('#impList').innerHTML = '';
      $('#checks').innerHTML = '';
      $('#submitArea').innerHTML = '';
      return;
    }
    const squad = squadOf(team);
    const serverLu = S.myLineup || { xi: [], impact: [], captain: null, vc: null };
    const sig = JSON.stringify([serverLu.xi, serverLu.impact, serverLu.captain, serverLu.vc, serverLu.wk, serverLu.submitted]);
    if (!ui.draft || (ui.draftSig !== sig && serverLu.submitted)) {
      ui.draft = { xi: [...serverLu.xi], impact: [...serverLu.impact], captain: serverLu.captain, vc: serverLu.vc, wk: serverLu.wk ?? null };
    }
    ui.draftSig = sig;
    const locked = !!serverLu.submitted;
    const d = ui.draft;
    const byId = new Map(squad.map((p) => [p.id, p]));

    const roleOrder = { BAT: 0, WK: 1, AR: 2, BOWL: 3 };
    // Players already in the XI or Impact subs leave this list, so what's here is your bench
    const bench = [...squad].filter((p) => !d.xi.includes(p.id) && !d.impact.includes(p.id))
      .sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || b.price - a.price);
    $('#benchCount').textContent = squad.length ? `${bench.length} of ${squad.length} left` : '';
    $('#squadList').innerHTML = !squad.length ? '<p class="muted">You didn\'t buy anyone. Brave strategy.</p>'
      : !bench.length ? '<p class="small muted drop-empty">Everyone is in your XI or Impact subs. Drag a player back here to bench him.</p>'
      : bench.map((p) => `<div class="prow ${locked ? '' : 'can-drag'}" data-id="${p.id}" style="grid-template-columns:${locked ? '' : '26px '}22px minmax(0,1fr) auto auto">
        ${locked ? '' : '<button class="drag" data-drag aria-label="Drag to move">⠿</button>'}<span>${roleIcon(p)}</span><div style="min-width:0"><div class="nm">${esc(p.name)}</div><div class="sub">${roleLabel(p)} · ${fmt(p.price)}</div></div>
        ${p.overseas ? '<span class="chip os">OS</span>' : '<span></span>'}
        <span class="xi-tools"><button data-act="xi" data-id="${p.id}" ${locked ? 'disabled' : ''}>XI</button><button data-act="imp" data-id="${p.id}" ${locked ? 'disabled' : ''}>IP</button></span></div>`).join('');

    const allOs = squad.filter((p) => p.overseas).length;
    const need = Math.min(11, squad.length - allOs + Math.min(allOs, S.settings.maxOverseasXI));
    let xiHtml = d.xi.map((id, i) => {
      const p = byId.get(id);
      return `<div class="xi-slot ${locked ? '' : 'can-drag'}" data-id="${id}" data-key="x${id}">${locked ? '' : '<button class="drag" data-drag aria-label="Drag to move">⠿</button>'}<span class="n">${i + 1}</span>
        <div style="min-width:0"><div class="nm" style="font-weight:600">${roleIcon(p)} ${esc(p.name)}</div><div class="sub small muted">${roleLabel(p)}${p.overseas ? ' <span class="chip os xs">OS</span>' : ''}</div></div>
        <span class="xi-tools"><button class="${d.captain === id ? 'on' : ''}" data-act="c" data-id="${id}" ${locked ? 'disabled' : ''}>C</button><button class="${d.vc === id ? 'on' : ''}" data-act="vc" data-id="${id}" ${locked ? 'disabled' : ''}>VC</button><button class="${d.wk === id ? 'on' : ''}" data-act="wk" data-id="${id}" ${locked ? 'disabled' : ''}>WK</button>
        ${locked ? '' : `<button data-act="xi" data-id="${id}" aria-label="Remove">✕</button>`}</span></div>`;
    }).join('');
    for (let i = d.xi.length; i < need; i++) xiHtml += `<div class="xi-slot empty" data-key="e${i}"><span class="n">${i + 1}</span><span>Empty slot</span><span></span></div>`;
    morph($('#xiList'), xiHtml);
    morph($('#impList'), d.impact.length ? d.impact.map((id, i) => {
      const p = byId.get(id);
      return `<div class="xi-slot ${locked ? '' : 'can-drag'}" data-id="${id}" data-key="i${id}">${locked ? '' : '<button class="drag" data-drag aria-label="Drag to move">⠿</button>'}<span class="n">${i === 0 ? '⭐' : i + 1}</span>
        <div style="min-width:0"><div class="nm" style="font-weight:600">${roleIcon(p)} ${esc(p.name)}</div><div class="small muted">${roleLabel(p)}${p.overseas ? ' <span class="chip os xs">OS</span>' : ''}</div></div>
        <span class="xi-tools">${locked ? '' : `<button data-act="imp" data-id="${id}" aria-label="Remove">✕</button>`}</span></div>`;
    }).join('') : `<p class="small muted drop-empty">${locked ? 'No impact subs.' : 'Drag players here or tap IP.'}</p>`);

    const checks = lineupChecks(d, squad);
    $('#checks').innerHTML = checks.map((c) => `<div class="check"><span class="i">${c.ok ? '✅' : c.hard ? '❌' : '⚠️'}</span><span class="${c.ok ? '' : 'muted'}">${c.t}</span></div>`).join('');
    const canSubmit = squad.length > 0 && checks.filter((c) => c.hard).every((c) => c.ok);
    $('#submitArea').innerHTML = locked
      ? `<div class="chip green" style="padding:8px 12px;margin-bottom:8px">Submitted ✓ waiting for others</div><button class="btn block" id="unsubBtn">Edit lineup</button>`
      : `<button class="btn gold block" id="submitBtn" ${canSubmit ? '' : 'disabled'}>Submit lineup</button><p class="small muted" style="margin-top:8px">⚠️ items are allowed, but the judge will notice.</p>`;
    $('#submitBtn') && ($('#submitBtn').onclick = () => saveDraft(true));
    $('#unsubBtn') && ($('#unsubBtn').onclick = () => call('lineup:unsubmit'));
    $('#autoBtn').disabled = locked;
    $('#autoBtn').onclick = () => { ui.draft = autoPick(squad); saveDraft(); renderBuilding(); };

    $('.builder').onclick = (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled || locked) return;
      const id = Number(b.dataset.id);
      const act = b.dataset.act;
      const p = byId.get(id);
      const osInXi = d.xi.filter((x) => byId.get(x).overseas).length;
      if (act === 'xi') {
        if (d.xi.includes(id)) {
          d.xi = d.xi.filter((x) => x !== id);
          if (d.captain === id) d.captain = null;
          if (d.vc === id) d.vc = null;
          if (d.wk === id) d.wk = null;
        } else {
          if (d.xi.length >= 11) return toast('XI is full. Remove someone first.');
          if (p.overseas && osInXi >= S.settings.maxOverseasXI) return toast(`Max ${S.settings.maxOverseasXI} overseas in the XI.`);
          d.impact = d.impact.filter((x) => x !== id);
          d.xi.push(id);
        }
      } else if (act === 'imp') {
        if (d.impact.includes(id)) d.impact = d.impact.filter((x) => x !== id);
        else {
          if (d.impact.length >= 5) return toast('Max 5 impact subs.');
          if (d.xi.includes(id)) {
            d.xi = d.xi.filter((x) => x !== id);
            if (d.captain === id) d.captain = null;
            if (d.vc === id) d.vc = null;
            if (d.wk === id) d.wk = null;
          }
          d.impact.push(id);
        }
      } else if (act === 'wk') {
        d.wk = d.wk === id ? null : id;
      } else if (act === 'c') {
        d.captain = d.captain === id ? null : id;
        if (d.vc === id) d.vc = null;
      } else if (act === 'vc') {
        d.vc = d.vc === id ? null : id;
        if (d.captain === id) d.captain = null;
      }
      saveDraft();
      renderBuilding();
    };
  }

  // Drag the ⠿ handle to move a player between Your squad, the Playing XI and the Impact subs,
  // or to reorder inside a list. Works with touch and mouse. A floating copy follows the finger and
  // an amber line shows where he'll land; the page scrolls when you hold near the top or bottom.
  const DROP_LISTS = '#squadList, #xiList, #impList';
  function onDragStart(e) {
    const h = e.target.closest('[data-drag]');
    if (!h || S.myLineup?.submitted || !ui.draft) return;
    const row = h.closest('[data-id]');
    const fromList = row?.closest(DROP_LISTS);
    if (!row || !fromList) return;
    e.preventDefault();
    try { h.setPointerCapture(e.pointerId); } catch { /* fine */ }
    ui.dragging = true;
    const r0 = row.getBoundingClientRect();
    const grabY = e.clientY - r0.top;
    const ghost = row.cloneNode(true);
    ghost.classList.add('drag-ghost');
    Object.assign(ghost.style, { left: `${r0.left}px`, top: `${r0.top}px`, width: `${r0.width}px` });
    document.body.appendChild(ghost);
    row.classList.add('drag-src');
    const line = document.createElement('div');
    line.className = 'drop-line';
    let x = e.clientX, y = e.clientY, target = null, raf = 0;
    const locate = () => {
      ghost.style.top = `${y - grabY}px`;
      const hit = document.elementFromPoint(x, y);
      const list = hit?.closest(DROP_LISTS) || hit?.closest('.card')?.querySelector(hit.closest('.section-title, #impList') ? '#impList' : DROP_LISTS);
      document.querySelectorAll('.drop-list.over').forEach((l) => l !== list && l.classList.remove('over'));
      if (!list) { line.remove(); target = null; return; }
      list.classList.add('over');
      const rows = [...list.querySelectorAll(':scope > [data-id]')].filter((el) => el !== row);
      let index = rows.length;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i].getBoundingClientRect();
        if (y < r.top + r.height / 2) { index = i; break; }
      }
      const ref = rows[index] || list.querySelector(':scope > .xi-slot.empty') || null;
      if (line.parentElement !== list || line.nextSibling !== ref) list.insertBefore(line, ref);
      target = { list: list.id, index };
    };
    const tick = () => {
      const edge = 90;
      const v = y < edge ? -Math.ceil((edge - y) / 6) : y > innerHeight - edge ? Math.ceil((y - innerHeight + edge) / 6) : 0;
      if (v) { window.scrollBy(0, v); locate(); }
      raf = requestAnimationFrame(tick);
    };
    const move = (ev) => { x = ev.clientX; y = ev.clientY; locate(); };
    const up = () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      ghost.remove();
      line.remove();
      row.classList.remove('drag-src');
      document.querySelectorAll('.drop-list.over').forEach((l) => l.classList.remove('over'));
      ui.dragging = false;
      if (target && movePlayer(Number(row.dataset.id), fromList.id, target.list, target.index)) saveDraft();
      renderBuilding();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    locate();
    raf = requestAnimationFrame(tick);
  }
  // Applies a drag to the draft lineup. Returns false (with a toast) if the move isn't allowed.
  function movePlayer(id, from, to, index) {
    const d = ui.draft;
    const p = squadOf(S.me.team).find((x) => x.id === id);
    if (!p) return false;
    const untag = () => { for (const k of ['captain', 'vc', 'wk']) if (d[k] === id) d[k] = null; };
    const take = (arr) => arr.filter((x) => x !== id);
    if (to === 'squadList') {
      if (from === 'squadList') return false;
      d.xi = take(d.xi); d.impact = take(d.impact); untag();
      return true;
    }
    if (to === 'xiList') {
      if (from !== 'xiList') {
        if (d.xi.length >= 11) { toast('XI is full. Drag someone out first.'); return false; }
        const os = d.xi.filter((x) => squadOf(S.me.team).find((q) => q.id === x)?.overseas).length;
        if (p.overseas && os >= S.settings.maxOverseasXI) { toast(`Max ${S.settings.maxOverseasXI} overseas in the XI.`); return false; }
        d.impact = take(d.impact);
      }
      d.xi = take(d.xi);
      d.xi.splice(Math.min(index, d.xi.length), 0, id);
      return true;
    }
    if (to === 'impList') {
      if (from !== 'impList') {
        if (d.impact.length >= 5) { toast('Max 5 impact subs.'); return false; }
        d.xi = take(d.xi); untag();
      }
      d.impact = take(d.impact);
      d.impact.splice(Math.min(index, d.impact.length), 0, id);
      return true;
    }
    return false;
  }

  // ---------- judging in progress ----------
  // Live status from the server (packing, sent, retrying, reading), a time bar with the automatic
  // give-up point, and host escape hatches so the room can't get stuck here.
  // ---------- judging: host fetches the AI verdict, everyone else guesses ----------
  function renderJudging() {
    const js = S.judgeStatus || {};
    const host = S.members.find((m) => m.isHost);
    const hostName = esc(host?.name || 'The host');
    const fresh = setView('judging', `${topbar()}<div class="page"><div class="judge-layout">
      <div class="card pad" id="waitPanel"></div><div class="card pad judging-card" id="judgeCard"></div></div>
      <div class="card" style="margin-top:14px"><div class="tabs" id="tabsHead"></div><div id="tabBody"></div></div></div>`);
    if (fresh) { bindTopbar(); ui.judgeKey = null; }
    if (S.me.isHost) {
      // built once per round so the pasted text and copy state survive state updates
      if (ui.judgeKey !== js.code) {
        ui.judgeKey = js.code;
        $('#judgeCard').innerHTML = `<h2 style="font-size:26px">Get the AI verdict</h2>
          <ol class="paste-steps">
            <li><b>Make your guesses first, then tap Copy prompt.</b> Copying locks everyone's guesses, so nobody can peek at the AI's answer. <span class="small muted" id="guessCount"></span>
              <div class="row" style="margin-top:8px"><button class="btn gold sm" id="cpPrompt">📋 Copy prompt</button><span class="small muted" id="cpState"></span></div>
              <textarea id="promptBox" class="hide" rows="4" readonly></textarea></li>
            <li><b>Paste it into ChatGPT or Claude.</b> Turn on web search if you have it.
              <div class="row wrap" style="margin-top:8px"><a class="btn sm" href="https://chatgpt.com/" target="_blank" rel="noopener">Open ChatGPT</a><a class="btn sm" href="https://claude.ai/new" target="_blank" rel="noopener">Open Claude</a></div></li>
            <li><b>Wait until the answer is completely finished.</b> With search on, this can take a couple of minutes.</li>
            <li><b>Copy the whole answer and paste it here, exactly as it is.</b>
              <textarea id="replyBox" rows="5" placeholder="Paste the AI's whole answer here" style="margin-top:8px"></textarea>
              <button class="btn gold block" id="cjSubmit" style="margin-top:8px">Show results</button><div id="pasteErr"></div></li>
          </ol>
          <p class="hint">Don't edit or shorten it. The game reads the scores block at the end, and any change can stop the verdict from loading. Everyone can read the raw answer after the reveal.</p>
          <div class="row wrap small muted" style="margin-top:10px"><span>Verdict code <b class="mono" style="color:var(--text)">${esc(js.code || '')}</b></span><span class="spacer"></span><span id="jtime" data-live></span></div>
          <div class="row wrap" style="margin-top:12px;gap:8px"><button class="btn sm" id="jQuick">⚡ Use the built-in judge instead</button><button class="btn sm red" id="jCancel">Back to XIs</button></div>`;
        $('#cpPrompt').onclick = async () => {
          const q = S.quiz;
          if (q && !q.locked && q.guessed < q.players && !(await confirmBox('Lock the guesses?', `${q.players - q.guessed} of ${q.players} haven't finished guessing. Copying the prompt locks everyone's guesses.`, 'Copy and lock'))) return;
          const res = await call('host:judgePrompt');
          if (!res.ok) return;
          const box = $('#promptBox');
          box.value = res.prompt;
          try {
            await navigator.clipboard.writeText(res.prompt);
            $('#cpState').textContent = 'Copied. Paste it into a new chat.';
          } catch {
            box.classList.remove('hide');
            box.focus();
            box.select();
            $('#cpState').textContent = 'Select all of this text and copy it.';
          }
        };
        $('#cjSubmit').onclick = async () => {
          const text = $('#replyBox').value.trim();
          const err = $('#pasteErr');
          if (!text) { err.innerHTML = '<p class="block-msg">Paste the AI\'s answer first.</p>'; return; }
          const btn = $('#cjSubmit');
          btn.disabled = true;
          const res = await call('host:judgeManual', { text }, true);
          btn.disabled = false;
          err.innerHTML = res.ok ? '' : `<p class="block-msg" style="text-align:left">${esc(res.error || 'Could not read that answer.')}</p>`;
        };
        $('#jQuick').onclick = async () => {
          if (await confirmBox('Use the built-in judge?', 'Instant, but it judges from player ratings only, not current form. Guesses are still scored.', 'Use built-in judge')) call('host:judgeBuiltin');
        };
        $('#jCancel').onclick = async () => {
          if (await confirmBox('Back to XIs?', 'Judging is cancelled, everyone can edit their XI again and guesses are cleared.', 'Back to XIs', true)) call('host:cancelJudge');
        };
      }
    } else {
      morph($('#judgeCard'), `<div class="jhead"><div class="jscale">⚖️</div>
        <h2>${S.quiz && !S.quiz.locked ? `Guess now. ${hostName} asks the AI next.` : `${hostName} is asking the AI judge.`}</h2>
        <p class="muted">${S.quiz && !S.quiz.locked ? 'Guesses lock the moment the host copies the prompt, so nobody can peek at the answer.' : 'The answer gets pasted in exactly as the AI wrote it, and you can read it after the reveal.'}</p>
        <p class="small muted">${host && !host.online ? `${hostName} is in ChatGPT or Claude right now, so they show as offline. That's normal.` : 'This usually takes a couple of minutes.'}</p>
        <div class="small muted" id="jtime" data-live></div></div>`);
    }
    const gc = $('#guessCount');
    if (gc && S.quiz) gc.textContent = S.quiz.locked ? 'Guesses are locked.' : `${S.quiz.guessed} of ${S.quiz.players} have guessed everything.`;
    renderWaitPanel();
    renderTabs(['squads', 'chat']);
    tickJudging();
  }
  function renderWaitPanel() {
    const q = S.quiz;
    const tab = q ? ui.waitTab || 'guess' : 'xi';
    const head = `<div class="wait-head">${q ? (q.locked ? '<b>While you wait:</b> check your guesses or everyone\'s XI.' : '<b>First, the guessing game.</b> Then the host asks the AI.') : '<b>While you wait:</b> check out everyone\'s XI.'}</div>
      ${q ? `<div class="tabs wait-tabs"><button class="tab ${tab === 'guess' ? 'on' : ''}" data-wt="guess">🔮 Guess</button><button class="tab ${tab === 'xi' ? 'on' : ''}" data-wt="xi">Everyone's XI</button></div>` : ''}`;
    let body;
    if (tab === 'guess') {
      const done = q.questions.filter((x) => q.mine[x.id]).length;
      body = `<p class="oracle-note">🔮 <b>Get the most guesses right to win the Oracle badge and +1 room point for your team.</b> Ties all get it. Picks stay hidden until the reveal${q.locked ? '.' : ' and lock when the host copies the prompt.'}</p>
        ${q.locked ? '<p class="block-msg" style="text-align:left">🔒 Guesses are locked. Good luck!</p>' : ''}
        ${q.questions.map((x, i) => `<div class="guess-q"><div class="guess-t">${i + 1}. ${esc(x.text)}</div><div class="guess-opts">${q.teams.map((t) => {
          const team = S.teams.find((y) => y.code === t);
          const on = q.mine[x.id] === t;
          return `<button class="guess-opt ${on ? 'on' : ''}" ${q.locked ? 'disabled' : ''} data-q="${x.id}" data-t="${t}" style="--tc:${team.color};--tt:${team.text}"><b>${t}</b><span>${esc(team.owner?.name || '')}</span></button>`;
        }).join('')}</div></div>`).join('')}
        <p class="small muted" style="margin-top:10px">${q.locked ? '' : done === q.questions.length ? '✓ All picked. You can change them until the host copies the prompt. ' : ''}${q.guessed} of ${q.players} have guessed everything.</p>`;
    } else {
      body = xiWallHtml();
    }
    const box = $('#waitPanel');
    morph(box, head + body);
    box.onclick = (e) => {
      const wt = e.target.closest('[data-wt]');
      if (wt) { ui.waitTab = wt.dataset.wt; renderWaitPanel(); return; }
      const g = e.target.closest('[data-q]');
      if (g && !g.disabled) {
        const same = S.quiz?.mine?.[g.dataset.q] === g.dataset.t;
        call('guess', { qid: g.dataset.q, team: same ? null : g.dataset.t });
      }
    };
  }
  function tickJudging() {
    const js = S?.status === 'judging' ? S.judgeStatus : null;
    const tEl = $('#jtime');
    if (!js || !tEl) return;
    const sec = Math.floor(Math.max(0, Date.now() + clockOffset - js.startedAt) / 1000);
    tEl.textContent = `⏱ ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  setInterval(tickJudging, 1000);

  // ---------- results ----------
  // A fresh verdict is revealed one team at a time, last place first, then the winner.
  // Anyone who opens the page later (or taps Skip) sees the full results straight away.
  function revealKey(r) { return `gavel_rev_${S.code}_${r.ts}`; }
  function renderResults() {
    const r = S.result;
    if (!r) return;
    const fresh = setView('results', `${topbar('<button class="btn sm" id="newRoom">New room</button>')}<div class="page"><div id="postPanel"></div><div id="resultsPage"></div>
      <div class="card" style="margin-top:14px"><div class="tabs" id="tabsHead"></div><div id="tabBody"></div></div><div id="postBottom"></div></div>`);
    if (fresh) {
      bindTopbar();
      ui.resultTs = null;
      $('#newRoom').onclick = () => { localStorage.removeItem('ipl_last'); location.href = '/'; };
    }
    renderTabs(['squads', 'log', 'chat']);
    if (ui.resultTs === r.ts) {
      renderPostPanel();
      if (!ui.reveal) {
        if (ui.resultFinal !== !!S.final) { ui.resultFinal = !!S.final; drawResults(); }
        else { refreshStandings(); refreshSeasonBox(); }
      }
      return;
    }
    ui.resultTs = r.ts;
    ui.resultFinal = !!S.final;
    clearTimeout(ui.revealTimer);
    const seen = (() => { try { return localStorage.getItem(revealKey(r)); } catch { return '1'; } })();
    const recent = Date.now() + clockOffset - r.ts < 10 * 60000;
    ui.reveal = !seen && recent && r.teams.length > 1 ? { step: 0 } : null;
    if (ui.reveal) revealStep();
    else { drawResults(); if (recent && !seen) sfx.win(); }
    renderPostPanel();
  }
  function endReveal() {
    clearTimeout(ui.revealTimer);
    ui.reveal = null;
    try { localStorage.setItem(revealKey(S.result), '1'); } catch { /* private mode */ }
    drawResults();
    renderPostPanel();
    window.scrollTo({ top: 0 });
  }
  // step k shows the team in position n-k (last place first); step n is the winner
  function revealStep() {
    const r = S.result;
    const rv = ui.reveal;
    if (!rv || !r) return;
    const n = r.teams.length;
    const idx = n - 1 - rv.step;
    const t = r.teams[idx];
    const team = S.teams.find((x) => x.code === t.team);
    const shown = r.teams.slice(idx + 1);
    const last = idx === 0;
    $('#resultsPage').innerHTML = `<div class="card pad reveal-card">
        <div class="section-title" style="margin:0 0 6px;color:var(--gold)">${r.stage === 'mini' ? 'Final verdict' : 'Mega auction verdict'} · revealing last to first</div>
        <div class="reveal-pos">${last ? '👑 And the winner is…' : `#${idx + 1}`}</div>
        <div class="reveal-body ${last ? 'win' : ''}" style="--tc:${team.color}">${teamBadge(t.team, ';height:34px;min-width:70px;font-size:20px')}
          <h2>${esc(team.owner?.name || team.name)}</h2><div class="score">${t.score}<small> / 100</small></div>
          ${t.verdict ? `<p>${esc(t.verdict)}</p>` : ''}
          ${buysHtml(t)}</div>
        ${shown.length ? `<div class="reveal-ladder">${shown.map((x) => `<div class="row">${teamBadge(x.team)}<span class="grow">#${r.teams.indexOf(x) + 1} ${esc(S.teams.find((y) => y.code === x.team)?.owner?.name || '')}</span><b>${x.score}</b></div>`).join('')}</div>` : ''}
        <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn sm" id="skipReveal">Skip to results</button></div></div>`;
    $('#skipReveal').onclick = endReveal;
    const champNext = last && S.final && S.gameTotals?.length;
    if (last && !champNext) { confetti(); sfx.win(); }
    ui.revealTimer = setTimeout(() => {
      if (!ui.reveal) return;
      if (champNext) return revealChampion();
      if (last) return endReveal();
      rv.step += 1;
      revealStep();
    }, last ? 3000 : 2000);
  }
  function revealChampion() {
    $('#resultsPage').innerHTML = `<div class="card pad reveal-card">
      <div class="section-title" style="margin:0 0 6px;color:var(--gold)">Adding up both rounds, missions and Oracle points</div>
      ${champHtml()}
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn sm" id="skipReveal">See full results</button></div></div>`;
    $('#skipReveal').onclick = endReveal;
    confetti();
    sfx.win();
    ui.revealTimer = setTimeout(() => ui.reveal && endReveal(), 4500);
  }
  // Game champion = most points this game: verdicts (out of 10 each) + mission + Oracle
  function champHtml() {
    const tot = S.gameTotals || [];
    if (!tot.length) return '';
    const top = tot[0].points;
    const champs = tot.filter((x) => x.points === top);
    const verdictPts = (t) => (S.pointsLog || []).filter((l) => l.gameNo === S.gameNo).reduce((a, l) => a + (l.rows.find((r) => r.team === t)?.pts || 0), 0);
    const misPts = (t) => S.result?.missions?.find((m) => m.team === t)?.pts || 0;
    return champs.map((c) => {
      const team = S.teams.find((x) => x.code === c.team);
      const v = verdictPts(c.team);
      const m = misPts(c.team);
      const o = Math.round((c.points - v - m) * 2) / 2;
      return `<div class="champ" style="--tc:${team.color}"><div class="crown">👑</div><div class="section-title" style="margin:0;color:var(--gold)">Game champion${champs.length > 1 ? ' (tied)' : ''}</div>
        <div style="margin:8px 0">${teamBadge(c.team, ';height:34px;min-width:70px;font-size:20px')}</div>
        <h1>${esc(team.owner?.name || team.name)}</h1><div class="champ-pts">${pts(c.points)} <small>points</small></div>
        <div class="small muted">${pts(v)} from the verdicts${m ? ` + ${pts(m)} mission` : ''}${o ? ` + ${pts(o)} Oracle` : ''}</div></div>`;
    }).join('');
  }
  function buysHtml(t) {
    return `${t.change ? `<p class="small buy"><b>Since round 1:</b> ${esc(t.change)}</p>` : ''}${t.bench ? `<p class="small buy"><b>Bench:</b> ${esc(t.bench)}</p>` : ''}${t.bestBuy ? `<p class="small buy good"><b>Best buy:</b> ${esc(t.bestBuy)}</p>` : ''}${t.worstBuy ? `<p class="small buy bad"><b>Worst buy:</b> ${esc(t.worstBuy)}</p>` : ''}${t.flags?.length ? `<p class="small judge-flag">Heads-up: the judge mentions ${t.flags.map((f) => `<b>${esc(f.name)}</b> (in ${esc(f.team)}'s squad)`).join(', ')}, who isn't in this squad. Treat those lines with a pinch of salt.</p>` : ''}`;
  }
  function quizHtml(q) {
    if (!q || !q.questions?.length) return '';
    const oracleNames = q.players.filter((p) => q.oracles.includes(p.userId)).map((p) => esc(p.name));
    return `<div class="card pad quiz-res"><h2 style="font-size:24px">🔮 Guessing game</h2>
      ${q.questions.map((x) => {
        const total = Object.values(x.votes).reduce((a, v) => a + v.length, 0);
        const rows = Object.entries(x.votes).sort((a, b) => b[1].length - a[1].length);
        return `<div class="qr"><div class="qr-q">${esc(x.text)} <span class="qr-a">✅ ${x.correct.map((c) => teamBadge(c)).join(' ') || 'n/a'}</span></div>
          ${rows.length ? rows.map(([t, names]) => `<div class="qr-row ${x.correct.includes(t) ? 'ok' : ''}">${teamBadge(t)}<span class="pct">${Math.round((names.length / total) * 100)}%</span><span class="grow small">${names.map(esc).join(', ')}</span></div>`).join('') : '<div class="small muted">Nobody guessed this one.</div>'}</div>`;
      }).join('')}
      ${q.players.length ? `<div class="qr-scores small">${q.players.map((p) => `<span class="chip ${q.oracles.includes(p.userId) ? 'gold' : ''}">${esc(p.name)} ${p.right}/${q.outOf}</span>`).join(' ')}</div>` : ''}
      <div class="oracle-win">${oracleNames.length ? `🔮 <b>Oracle${oracleNames.length > 1 ? 's' : ''}:</b> ${oracleNames.join(', ')}${q.bonusTeams?.length ? ` · +1 room point for ${q.bonusTeams.join(', ')}` : ''}` : 'Nobody got one right. No Oracle this round.'}</div></div>`;
  }
  function refreshStandings() {
    const box = $('#standingsBox');
    if (box) morph(box, standingsHtml());
    const mb = $('#missionsBox');
    if (mb) morph(mb, missionsHtml(S.result?.missions));
    const cb = $('#champBox');
    if (cb) morph(cb, champHtml());
  }
  function drawResults() {
    drawResultsPage();
    refreshSeasonBox();
  }
  function drawResultsPage() {
    const r = S.result;
    if (!r) return;
    const w = S.teams.find((t) => t.code === r.winner);
    const mega = S.megaResult;
    const megaScore = (code) => mega?.teams.find((t) => t.team === code)?.score;
    const sub = (label, v) => `<div class="bar"><span>${label}</span><i><b style="width:${v * 10}%"></b></i><span>${v}</span></div>`;
    const lu = r.lineups || {};
    $('#resultsPage').innerHTML = `
      ${S.final ? `<div class="card pad champ-card" id="champBox">${champHtml()}</div>` : ''}
      ${S.final ? `<div id="hlBox">${highlightsHtml()}</div>` : ''}
      ${S.final ? `<div id="standingsBox">${standingsHtml()}</div><div id="seasonBox"></div>` : ''}
      <div class="card winner" style="background:linear-gradient(160deg, ${w.color}55, var(--card) 60%)">
        <div class="section-title" style="margin:0 0 6px;color:var(--gold)">${r.stage === 'mini' ? 'Final verdict winner · after trades + mini auction' : 'Mega auction verdict'}</div>
        <div class="crown">👑</div><div>${teamBadge(w.code, ';height:34px;min-width:70px;font-size:20px')}</div>
        <h1>${esc(w.name)}</h1><div class="muted">Owned by <b style="color:var(--text)">${esc(w.owner?.name || '')}</b></div>
        ${mega && mega.winner !== r.winner ? `<p class="small" style="color:var(--gold2)">New champion! ${esc(mega.winner)} won the mega auction round.</p>` : ''}
        ${r.headline ? `<p style="font-size:18px;font-weight:600">${esc(r.headline)}</p>` : ''}<p>${esc(r.summary)}</p>
        <p class="small muted" style="margin-top:14px">${r.judge === 'manual' ? "Judged by the host's ChatGPT / Claude" : 'Judged by the built-in scorer (player ratings only)'}</p>
        ${gameStart() ? `<p class="small muted stage-times">⏱ ${stageTimes()}</p>` : ''}
      </div>
      ${(S.me.team && r.teams.some((t) => t.team === S.me.team)) || (S.final && S.gameTotals?.length) ? `<div class="row" style="justify-content:center;margin:12px 0 0;gap:8px;flex-wrap:wrap">${S.final && S.gameTotals?.length ? '<button class="btn" id="shareRecap">📸 Share game recap</button>' : ''}${S.me.team && r.teams.some((t) => t.team === S.me.team) ? '<button class="btn" id="shareCard">📤 Share my team card</button>' : ''}</div>` : ''}
      ${S.final ? '' : `<div id="standingsBox">${standingsHtml()}</div>`}
      <div class="rank-grid">${r.teams.map((t, i) => {
        const team = S.teams.find((x) => x.code === t.team);
        const l = lu[t.team] || { xi: [], impact: [] };
        const before = megaScore(t.team);
        const delta = before != null ? t.score - before : null;
        return `<div class="card rank-card"><div class="pos">#${i + 1}</div>
          <div class="row">${teamBadge(t.team)}<b>${esc(team.owner?.name || '')}</b></div>
          ${(() => { const bm = S.members.find((m) => m.bot && m.team === t.team); return bm?.style ? `<div class="bot-style">Played as: ${esc(bm.style.label)} (${esc(bm.style.blurb)})</div>` : ''; })()}
          <div class="row" style="align-items:flex-end;margin-top:8px"><div class="score">${t.score}</div><div class="muted" style="margin-bottom:8px">/ 100</div>
          ${delta != null ? `<span class="chip ${delta > 0 ? 'green' : delta < 0 ? 'red' : ''}" style="margin-bottom:10px">mega ${before} → ${delta > 0 ? '+' : ''}${delta}</span>` : ''}</div>
          <div class="sub-bars">${sub('Batting', t.batting)}${sub('Bowling', t.bowling)}${sub('Balance', t.balance)}${t.conditions != null ? sub('Pitches', t.conditions) : ''}${sub('Impact', t.impact)}${sub('Captain', t.captaincy)}</div>
          ${t.verdict ? `<p style="margin:8px 0">${esc(t.verdict)}</p>` : ''}
          ${buysHtml(t)}
          ${t.venueNote ? `<p class="small" style="margin:6px 0"><span class="muted">Across venues:</span> ${esc(t.venueNote)}</p>` : ''}
          ${t.strengths?.length ? `<div class="section-title">Strengths</div><ul>${t.strengths.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
          ${t.weaknesses?.length ? `<div class="section-title">Weaknesses</div><ul>${t.weaknesses.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
          ${t.keyPlayer ? `<p class="small"><span class="muted">Key player:</span> <b>${esc(t.keyPlayer)}</b></p>` : ''}
          <details><summary class="small muted" style="cursor:pointer">Playing XI${l.auto ? ' (auto-picked)' : ''}</summary>
            <ol style="font-size:13.5px;padding-left:20px">${l.xi.map((id) => `<li>${esc(P.get(id).name)}${id === l.captain ? ' (C)' : ''}${id === l.vc ? ' (VC)' : ''}${id === l.wk ? ' (WK)' : ''}</li>`).join('')}</ol>
            <div class="small"><span class="muted">Impact subs:</span> ${l.impact.map((id, k) => `${k === 0 ? '⭐ ' : ''}${esc(P.get(id).name)}`).join(', ') || 'none'}</div></details>
        </div>`;
      }).join('')}</div>
      ${quizHtml(r.quiz)}
      <div id="missionsBox">${missionsHtml(r.missions)}</div>
      ${r.rivalries?.length ? rivalriesHtml(r.rivalries) : ''}
      ${r.awards?.length ? `<h2 class="awards-h">Awards</h2><div class="awards">${r.awards.map((a) => `<div class="card pad award">
        <div class="award-top"><span class="award-ico">${a.icon || '🏅'}</span><span class="award-title">${esc(a.title || '')}</span></div>
        ${a.player ? `<div class="award-player">${esc(a.player)}</div>` : ''}
        ${a.team ? `<div class="row" style="gap:8px;margin:4px 0 6px">${teamBadge(a.team)}<span class="small">${esc(a.owner || '')}</span></div>` : ''}
        <div class="small muted">${esc(a.reason || a.detail || '')}</div></div>`).join('')}</div>` : ''}
      ${r.raw ? `<details class="card pad raw-answer"><summary><b>Read the AI's full answer</b> <span class="small muted">exactly as the host pasted it</span></summary><pre>${esc(r.raw)}</pre></details>` : ''}`;
    $('#shareCard') && ($('#shareCard').onclick = () => shareTeamCard());
  }
  function missionsHtml(list) {
    if (!list?.length) return '';
    return `<div class="card pad missions-res"><h2 style="font-size:24px">🤫 Secret missions</h2>
      <p class="small muted" style="margin:2px 0 10px">Each owner had one. Completed missions add +${S.missionPoints || 2} to the room table.</p>
      ${list.map((m) => `<div class="mis-row ${m.done ? 'ok' : ''}">${teamBadge(m.team)}<div class="grow"><b>${esc(m.owner)}</b><div class="small">${esc(m.text)}</div><div class="small muted">${esc(m.progress || '')}</div></div>
        <span class="mis-res">${m.done ? `✅ +${m.pts}` : '❌'}</span></div>`).join('')}</div>`;
  }
  function rivalriesHtml(list) {
    if (!list?.length) return '';
    const nm = (t) => esc(S.teams.find((x) => x.code === t)?.owner?.name || t);
    return `<div class="card pad rivals"><h2 style="font-size:24px">⚔️ Rivalries</h2>
      ${list.map((r) => `<div class="rival-row">${teamBadge(r.a)}<span class="grow"><b>${nm(r.a)}</b> beat <b>${nm(r.b)}</b> in ${r.aWins} bidding war${r.aWins === 1 ? '' : 's'}${r.bWins ? `, ${nm(r.b)} won ${r.bWins}` : ''}.</span>${teamBadge(r.b)}</div>`).join('')}</div>`;
  }

  // Room points table: one column per verdict, total last. Carries across games in this room.
  function standingsHtml() {
    const log = S.pointsLog || [];
    if (!log.length) return '';
    const rows = (S.standings || []).filter((r) => S.teams.find((t) => t.code === r.team)?.owner || r.points);
    const over = S.final;
    const hasMissions = rows.some((r) => r.mission != null);
    const hasOracle = rows.some((r) => r.oracle != null);
    const colName = (l) => `${l.gameNo > 1 || S.gameNo > 1 ? `G${l.gameNo} ` : ''}${l.stage === 'mini' ? 'Final' : 'Mega'}`;
    return `<div class="card pad standings"><div class="row"><h2 style="font-size:24px">Room table</h2><div class="spacer"></div>
      <span class="chip">Game ${S.gameNo}${over ? '' : ' · after round 1'}</span></div>
      <p class="small muted" style="margin:2px 0 10px">Each verdict is out of 10: the top team gets 10, everyone else loses 1 point for every 3 judge points behind (never below 1). A completed secret mission adds 2, and the Oracle of each round adds 1. The table carries on if you play another game in this room.</p>
      <div class="table-wrap"><table class="pts"><thead><tr><th></th><th>Team</th><th>Total</th>${log.map((l) => `<th>${colName(l)}<div class="th-sub">/10</div></th>`).join('')}${hasMissions ? '<th>Mission<div class="th-sub">+2</div></th>' : ''}${hasOracle ? '<th>🔮<div class="th-sub">+1/round</div></th>' : ''}</tr></thead><tbody>
      ${rows.map((r, i) => {
        const team = S.teams.find((t) => t.code === r.team);
        const orc = team?.owner && S.oracles?.[team.owner.userId];
        const tro = team?.owner && S.trophies?.[team.owner.userId];
        return `<tr class="${i === 0 ? 'lead' : ''}"><td>${i === 0 && over ? '👑' : i + 1}</td><td><div class="row" style="gap:8px;flex-wrap:nowrap">${teamBadge(r.team)}<span class="nm">${esc(team?.owner?.name || '')}${tro ? ` <span title="Games won">🏆${tro > 1 ? `×${tro}` : ''}</span>` : ''}${orc ? ` <span title="Oracle badges">🔮${orc > 1 ? `×${orc}` : ''}</span>` : ''}</span></div></td>
          <td class="tot"><b>${pts(r.points)}</b></td>${log.map((l) => { const x = l.rows.find((y) => y.team === r.team); return `<td>${x ? pts(x.pts) : '·'}</td>`; }).join('')}${hasMissions ? `<td>${r.mission ? `+${pts(r.mission)}` : '·'}</td>` : ''}${hasOracle ? `<td>${r.oracle ? `+${pts(r.oracle)}` : '·'}</td>` : ''}</tr>`;
      }).join('')}</tbody></table></div></div>`;
  }

  function renderPostPanel() {
    const box = $('#postPanel');
    if (ui.reveal) { morph(box, ''); return; } // votes and next steps wait until the reveal is over
    const owners = S.teams.filter((t) => t.owner);
    let html = '';
    if (S.stage === 'mega' && !S.final) {
      const yes = owners.filter((t) => t.voted === true).length;
      const no = owners.filter((t) => t.voted === false).length;
      const mine = S.me.team ? S.teams.find((t) => t.code === S.me.team)?.voted : undefined;
      html = `<div class="card pad post-card"><div class="row wrap"><div class="grow"><h2 style="font-size:28px">Trade window + mini auction?</h2>
        <p class="muted small" style="margin:4px 0 0">If more owners vote yes: release players for purse, trade with each other, then a mini auction where you can win back players you released with an RTM card, and a final verdict.</p></div>
        ${S.me.team ? `<div class="row"><button class="btn ${mine === true ? 'green' : ''}" data-vote="1">👍 Yes</button><button class="btn ${mine === false ? 'red' : ''}" data-vote="0">👎 No</button></div>` : ''}</div>
        <div class="row wrap" style="margin-top:12px;gap:6px">${owners.map((t) => `<span class="chip ${t.voted === true ? 'green' : t.voted === false ? 'red' : ''}">${t.code} ${t.voted === true ? 'yes' : t.voted === false ? 'no' : '…'}</span>`).join('')}
        <span class="small muted" style="margin-left:6px">${yes} yes · ${no} no · ${owners.length - yes - no} waiting</span>
        ${S.me.isHost ? '<div class="spacer"></div><button class="btn sm" id="closeVote">Close vote now</button>' : ''}</div></div>`;
    } else if (S.ended) {
      html = `<div class="card pad post-card" style="text-align:center"><h2 style="font-size:28px">Game over. GG 🏏</h2><p class="muted small">Start a new room anytime with the button up top.</p>
        ${S.me.isHost ? '<div class="row" style="justify-content:center;margin-top:10px"><button class="btn red" data-endroom>⛔ End room for everyone</button></div>' : ''}</div>`;
    } else if (S.final) {
      const lead = S.standings?.[0];
      const lt = lead && S.teams.find((t) => t.code === lead.team);
      html = `<div class="card pad post-card"><div class="row wrap"><div class="grow"><h2 style="font-size:28px">That's game ${S.gameNo}</h2>
        <p class="muted small" style="margin:4px 0 0">${lt ? `${esc(lt.owner?.name || lt.code)} (${lt.code}) tops the room table with ${lead.points} points. ` : ''}${S.me.isHost ? 'Play another game in this room (the table carries on) or end it here.' : 'Waiting for the host to start another game or end it.'}</p></div>
        ${S.me.isHost ? '<div class="row wrap"><button class="btn gold" id="restartBtn">🔁 New game, same room</button><button class="btn red" id="endGameBtn">End game</button><button class="btn red" data-endroom>⛔ End room</button></div>' : ''}</div></div>`;
    }
    morph(box, html);
    // the same choices again at the very end of the results, so nobody has to scroll back up
    const bottom = $('#postBottom');
    if (bottom) {
      const host = S.me.isHost && S.final && !ui.reveal;
      morph(bottom, host ? `<div class="card pad post-bottom"><div class="small muted">${S.ended ? 'Game over.' : `That's game ${S.gameNo}.`} What next?</div><div class="row wrap">
          ${S.ended ? '' : '<button class="btn gold" id="restartBtn2">🔁 New game, same room</button><button class="btn red" id="endGameBtn2">End game</button>'}<button class="btn red" data-endroom>⛔ End room</button></div></div>`
        : S.final && !ui.reveal ? `<div class="card pad post-bottom"><div class="small muted">${S.ended ? 'Game over. GG 🏏' : 'Waiting for the host: another game, or end it here.'}</div><button class="btn" id="homeBtn2">Home</button></div>` : '');
      $('#restartBtn2') && ($('#restartBtn2').onclick = () => $('#restartBtn')?.click());
      $('#endGameBtn2') && ($('#endGameBtn2').onclick = () => $('#endGameBtn')?.click());
      $('#homeBtn2') && ($('#homeBtn2').onclick = () => exitRoom());
    }
    document.querySelectorAll('#postPanel [data-endroom], #postBottom [data-endroom]').forEach((b) => (b.onclick = async () => {
      if (await confirmBox('End this room for everyone?', 'Everyone goes back to the home screen and the room is closed. Finished games stay in everyone\'s history.', 'End room', true)) call('room:end', { userId, code: S.code });
    }));
    box.querySelectorAll('[data-vote]').forEach((b) => (b.onclick = () => call('vote', { yes: b.dataset.vote === '1' })));
    $('#closeVote') && ($('#closeVote').onclick = async () => {
      if (await confirmBox('Close the vote?', 'Counts the votes so far. Ties mean no trade window.', 'Close vote')) call('host:closeVote');
    });
    $('#restartBtn') && ($('#restartBtn').onclick = async () => {
      if (await confirmBox('Start a new game?', 'Everyone goes back to the lobby with empty squads and full purses. The room table keeps its points.', 'New game')) call('host:restart');
    });
    $('#endGameBtn') && ($('#endGameBtn').onclick = async () => {
      if (await confirmBox('End the game?', 'Results stay on screen. Anyone can start a new room after.', 'End game', true)) call('host:endGame');
    });
  }

  // ---------- trade window ----------
  function renderTrading() {
    const fresh = setView('trading', `${topbar('<span id="tradeHost"></span>')}<div class="page"><div class="builder trading">
      <div class="card pad"><h2 style="font-size:26px">Your squad</h2><p class="small muted" style="margin:4px 0 10px">Release a player to get his full price back in your purse. Released players open the mini auction, and you get up to ${S.rtmPerTeam || 2} RTM cards to win them back by matching the winning bid.</p>
        <div id="mySquad"></div><div id="myReleased"></div></div>
      <div class="card pad"><h2 style="font-size:26px">Make a trade</h2><p class="small muted" style="margin:4px 0 10px">Salaries move with players. Add cash to sweeten it.</p>
        <div class="row wrap" id="tradeTeams" style="gap:6px;margin-bottom:10px"></div>
        <div class="trade-cols"><div><div class="section-title">You give</div><div id="tradeGive"></div></div><div><div class="section-title" id="getTitle">You get</div><div id="tradeGet"></div></div></div>
        <div class="section-title">Cash (₹ Cr)</div>
        <div class="row" id="tradeCash"><select id="cashDir" style="width:auto"><option value="pay">You pay</option><option value="get">You receive</option></select>
          <input id="cashAmt" type="number" min="0" max="50" step="0.05" value="0" style="width:110px" /><button class="btn gold grow" id="sendOffer">Send offer</button></div>
        <div id="tradePreview" class="small muted" style="margin-top:8px"></div>
        <div id="offers"></div></div>
      <div class="col-checks"><div class="card pad"><h2 style="font-size:24px">Teams</h2><div id="tradeTeamsOverview" style="margin:8px 0 12px"></div><div id="readyArea"></div></div>
        <div class="card" style="margin-top:14px"><div class="tabs" id="tabsHead"></div><div id="tabBody"></div></div></div>
      </div></div>`);
    if (fresh) {
      bindTopbar();
      ui.trade = { to: null, give: [], get: [] };
      ui.tab = 'pool';
      $('#sendOffer').onclick = sendOffer;
      $('#cashAmt').oninput = renderTradePreview;
      $('#cashDir').onchange = renderTradePreview;
      $('.trading').addEventListener('click', onTradeClick);
    }
    const me = S.me.team;
    const owners = S.teams.filter((t) => t.owner);
    const myT = S.teams.find((t) => t.code === me);

    $('#tradeHost').innerHTML = S.me.isHost
      ? `<button class="btn sm" data-mini="starred">Mini: released + starred</button> <button class="btn gold" data-mini="full">Start mini auction</button>`
      : '<span class="small muted">Trade window open</span>';
    $('#tradeHost').onclick = async (e) => {
      const b = e.target.closest('[data-mini]');
      if (!b) return;
      const ready = owners.filter((t) => t.tradeReady).length;
      const msg = b.dataset.mini === 'full'
        ? 'Every player not in a squad (released, unsold and never auctioned) comes up, released players first.'
        : 'Only released players and players someone starred come up.';
      if (await confirmBox('Close trades and start the mini auction?', `${msg}<br><br>${ready}/${owners.length} owners are ready. Pending offers will be cancelled.`, 'Start')) call('host:startMini', { mode: b.dataset.mini });
    };

    morph($('#tradeTeamsOverview'), owners.map((t) => `<div class="member">${teamBadge(t.code)}<span class="grow">${esc(t.owner.name)}<div class="small muted">${t.count}/${S.settings.maxSquad} · OS ${t.overseas}${t.cash ? ` · cash ${t.cash > 0 ? '+' : '-'}${fmt(Math.abs(t.cash))}` : ''}</div></span>
      <b style="font-family:var(--display);font-size:18px">${fmt(t.purseLeft)}</b>${t.tradeReady ? '<span class="chip green">Ready</span>' : ''}</div>`).join(''));
    const readyN = owners.filter((t) => t.tradeReady).length;
    morph($('#readyArea'), `${S.miniStartsAt ? `<div class="mini-count">Mini auction starts in <b id="miniIn" data-live></b></div>` : ''}
      ${myT ? `<button class="btn block ${myT.tradeReady ? 'green' : ''}" id="readyBtn">${myT.tradeReady ? '✓ Ready for mini auction (undo)' : "I'm ready for the mini auction"}</button>` : ''}
      <p class="small muted" style="margin:6px 0 0">${readyN}/${owners.length} ready. When everyone is, the mini auction starts by itself after 3 seconds.</p>`);
    tickMiniIn();
    $('#readyBtn') && ($('#readyBtn').onclick = () => call('trade:ready'));
    renderTabs(['pool', 'squads', 'log', 'chat']);

    if (!myT) {
      $('#mySquad').innerHTML = '<p class="muted">Spectating the trade window.</p>';
      return;
    }
    const mySquad = squadOf(me).sort((a, b) => b.price - a.price);
    morph($('#mySquad'), mySquad.map((p) => `<div class="prow" style="grid-template-columns:22px 1fr auto auto"><span>${roleIcon(p)}</span>
      <div style="min-width:0"><div class="nm">${esc(p.name)}</div><div class="sub">${roleLabel(p)} · ${fmt(p.price)}</div></div>
      ${p.overseas ? '<span class="chip os">OS</span>' : '<span></span>'}<button class="btn sm red" data-release="${p.id}">Release</button></div>`).join('') || '<p class="muted">Empty squad.</p>');
    const myRel = S.log.filter((l) => l.type === 'released' && l.team === me && S.released.includes(l.id) && !S.teams.some((t) => t.players.some((x) => x.id === l.id)));
    const seen = new Set();
    morph($('#myReleased'), myRel.length ? `<div class="section-title">Released by you</div>${myRel.filter((l) => !seen.has(l.id) && seen.add(l.id)).map((l) => `<div class="log-row"><span class="grow muted">${esc(P.get(l.id).name)}</span><span class="small">${fmt(l.price)}</span><button class="btn sm" data-unrelease="${l.id}">Undo</button></div>`).join('')}` : '');

    // trade builder
    const partners = owners.filter((t) => t.code !== me);
    if (!partners.find((t) => t.code === ui.trade.to)) ui.trade = { to: partners[0]?.code || null, give: [], get: [] };
    const myIds = new Set(mySquad.map((p) => p.id));
    ui.trade.give = ui.trade.give.filter((id) => myIds.has(id));
    morph($('#tradeTeams'), partners.length ? partners.map((t) => `<button data-partner="${t.code}" style="opacity:${t.code === ui.trade.to ? 1 : 0.45}">${teamBadge(t.code)}</button>`).join('') : '<p class="muted small">No other teams to trade with.</p>');
    const theirs = ui.trade.to ? squadOf(ui.trade.to).sort((a, b) => b.price - a.price) : [];
    const theirIds = new Set(theirs.map((p) => p.id));
    ui.trade.get = ui.trade.get.filter((id) => theirIds.has(id));
    const pick = (p, side) => {
      const on = ui.trade[side].includes(p.id);
      return `<button class="trade-pick ${on ? 'on' : ''}" data-pick="${side}" data-id="${p.id}"><span>${on ? '☑' : '☐'}</span><span class="grow" style="text-align:left">${esc(p.name)}${p.overseas ? ' <span class="chip os">OS</span>' : ''}<br><span class="small muted">${roleLabel(p)} · ${fmt(p.price)}</span></span></button>`;
    };
    morph($('#tradeGive'), mySquad.map((p) => pick(p, 'give')).join('') || '<p class="muted small">Nothing to give.</p>');
    $('#getTitle').textContent = ui.trade.to ? `You get from ${ui.trade.to}` : 'You get';
    morph($('#tradeGet'), theirs.map((p) => pick(p, 'get')).join('') || '<p class="muted small">Their squad is empty.</p>');
    renderTradePreview();

    // offers
    const mineOffers = S.offers.filter((o) => o.from === me || o.to === me);
    const names = (ids) => ids.map((id) => esc(P.get(id).name)).join(', ') || 'no players';
    const offerHtml = (o) => {
      const incoming = o.to === me;
      const cashTxt = o.cash ? ` + ${fmt(Math.abs(o.cash))} cash to ${o.cash > 0 ? o.to : o.from}` : '';
      const status = o.status === 'pending' ? '' : `<span class="chip ${o.status === 'accepted' ? 'green' : 'red'}">${o.status}</span>`;
      return `<div class="offer ${incoming && o.status === 'pending' ? 'incoming' : ''}"><div class="row">${teamBadge(o.from)}<span class="small muted">→</span>${teamBadge(o.to)}<div class="spacer"></div>${status}</div>
        <div class="small" style="margin:6px 0">${o.from} gives <b>${names(o.give)}</b><br>${o.to} gives <b>${names(o.get)}</b>${cashTxt}</div>
        ${o.reason ? `<div class="small muted">${esc(o.reason)}</div>` : ''}
        ${o.status === 'pending' ? (incoming
          ? `<div class="row"><button class="btn sm green" data-accept="${o.id}">Accept</button><button class="btn sm red" data-reject="${o.id}">Reject</button></div>`
          : `<button class="btn sm" data-cancel="${o.id}">Cancel offer</button>`) : ''}</div>`;
    };
    const pend = mineOffers.filter((o) => o.status === 'pending');
    const done = mineOffers.filter((o) => o.status !== 'pending').slice(0, 6);
    const others = S.offers.filter((o) => o.status === 'accepted' && o.from !== me && o.to !== me).slice(0, 5);
    morph($('#offers'), `${pend.length ? `<div class="section-title">Open offers</div>${pend.map(offerHtml).join('')}` : ''}
      ${done.length ? `<div class="section-title">Your recent offers</div>${done.map(offerHtml).join('')}` : ''}
      ${others.length ? `<div class="section-title">Other trades</div>${others.map(offerHtml).join('')}` : ''}`);
  }

  function cashLakhs() {
    const cr = Math.max(0, Math.min(50, Number($('#cashAmt').value) || 0));
    const l = Math.round((cr * 100) / 5) * 5;
    return $('#cashDir').value === 'pay' ? l : -l;
  }
  function renderTradePreview() {
    const el = $('#tradePreview');
    if (!el || !ui.trade?.to) { if (el) el.textContent = ''; return; }
    const priceOf = (code, id) => S.teams.find((t) => t.code === code).players.find((p) => p.id === id)?.price || 0;
    const me = S.me.team;
    const cash = cashLakhs();
    const out = ui.trade.give.reduce((a, id) => a + priceOf(me, id), 0);
    const inn = ui.trade.get.reduce((a, id) => a + priceOf(ui.trade.to, id), 0);
    const mine = S.teams.find((t) => t.code === me).purseLeft + out - inn - cash;
    const theirs = S.teams.find((t) => t.code === ui.trade.to).purseLeft - out + inn + cash;
    el.innerHTML = `After this trade: you ${mine < 0 ? '<b style="color:var(--red)">' : '<b>'}${fmt(mine)}</b> · ${ui.trade.to} ${theirs < 0 ? '<b style="color:var(--red)">' : '<b>'}${fmt(theirs)}</b>`;
  }
  async function sendOffer() {
    if (!ui.trade.to) return;
    const res = await call('trade:propose', { to: ui.trade.to, give: ui.trade.give, get: ui.trade.get, cash: cashLakhs() });
    if (res.ok) {
      toast('Offer sent', true);
      ui.trade.give = [];
      ui.trade.get = [];
      $('#cashAmt').value = 0;
      renderTrading();
    }
  }
  async function onTradeClick(e) {
    const t = e.target.closest('[data-partner],[data-pick],[data-release],[data-unrelease],[data-accept],[data-reject],[data-cancel]');
    if (!t) return;
    const d = t.dataset;
    if (d.partner) { ui.trade = { to: d.partner, give: ui.trade.give, get: [] }; return renderTrading(); }
    if (d.pick) {
      const id = Number(d.id);
      const arr = ui.trade[d.pick];
      ui.trade[d.pick] = arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];
      return renderTrading();
    }
    if (d.release) {
      const p = P.get(Number(d.release));
      const price = S.teams.find((x) => x.code === S.me.team).players.find((x) => x.id === p.id)?.price;
      if (await confirmBox(`Release ${esc(p.name)}?`, `${fmt(price)} goes back into your purse and he enters the mini auction, where you can win him back with an RTM card by matching the winning bid. You can undo until the mini auction starts.`, 'Release', true)) call('trade:release', { playerId: p.id });
      return;
    }
    if (d.unrelease) return call('trade:unrelease', { playerId: Number(d.unrelease) });
    if (d.accept) {
      if (await confirmBox('Accept this trade?', 'Players and cash move straight away.', 'Accept')) call('trade:respond', { id: Number(d.accept), accept: true });
      return;
    }
    if (d.reject) return call('trade:respond', { id: Number(d.reject), accept: false });
    if (d.cancel) return call('trade:cancel', { id: Number(d.cancel) });
  }

  function confetti() {
    const c = document.createElement('canvas');
    c.className = 'confetti';
    c.width = innerWidth;
    c.height = innerHeight;
    document.body.appendChild(c);
    const ctx = c.getContext('2d');
    const colors = ['#f5c451', '#22c55e', '#60a5fa', '#ef4444', '#a78bfa', '#ffffff'];
    const parts = Array.from({ length: 160 }, () => ({
      x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.5, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4,
      s: 4 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, col: colors[(Math.random() * colors.length) | 0],
    }));
    const t0 = performance.now();
    (function frame(t) {
      ctx.clearRect(0, 0, c.width, c.height);
      for (const p of parts) {
        p.x += p.vx; p.y += p.vy; p.r += p.vr; p.vy += 0.03;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.col; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
      }
      if (t - t0 < 4500) requestAnimationFrame(frame);
      else c.remove();
    })(t0);
  }

  // ---------- voice chat (WebRTC mesh, server only relays signalling) ----------
  const voice = { on: false, joining: false, muted: false, stream: null, self: null, peers: new Map(), levels: new Map(), ctx: null };

  function voiceCtx() {
    if (!voice.ctx) {
      try { voice.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
    }
    if (voice.ctx.state === 'suspended') voice.ctx.resume();
    return voice.ctx;
  }
  function watchLevel(key, stream) {
    const ctx = voiceCtx();
    if (!ctx) return;
    try {
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      voice.levels.set(key, { an, buf: new Uint8Array(an.fftSize), speaking: false });
    } catch { /* some browsers refuse remote stream analysis; fine */ }
  }
  setInterval(() => {
    if (!voice.on) return;
    let changed = false;
    for (const [key, l] of voice.levels) {
      l.an.getByteTimeDomainData(l.buf);
      let sum = 0;
      for (const v of l.buf) sum += (v - 128) * (v - 128);
      const rms = Math.sqrt(sum / l.buf.length);
      const speaking = rms > 6 && !(key === voice.self && voice.muted);
      if (speaking !== l.speaking) { l.speaking = speaking; changed = true; }
    }
    if (changed) renderVoice();
  }, 150);
  // Remote speaking from WebRTC stats (more reliable on iPhone than routing remote audio through WebAudio)
  setInterval(async () => {
    if (!voice.on) return;
    let changed = false;
    for (const [sid, peer] of voice.peers) {
      try {
        const stats = await peer.pc.getStats();
        let level = 0;
        stats.forEach((r) => { if (r.type === 'inbound-rtp' && r.kind === 'audio' && typeof r.audioLevel === 'number') level = r.audioLevel; });
        const speaking = level > 0.03;
        if (speaking !== !!peer.speaking) { peer.speaking = speaking; changed = true; }
      } catch { /* peer closing */ }
    }
    if (changed) renderVoice();
  }, 300);

  async function voiceJoin() {
    if (voice.on || voice.joining) return;
    if (!window.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) {
      return toast(location.protocol === 'https:' || location.hostname === 'localhost' ? 'Your browser does not support voice chat.' : 'Voice chat needs the https:// link.');
    }
    voice.joining = true;
    renderVoice();
    try {
      voice.stream = voice.stream || await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch {
      voice.joining = false;
      renderVoice();
      return toast('Microphone permission was blocked. Allow it in your browser settings.');
    }
    try {
      const ice = await (await fetch('/api/ice')).json();
      voice.ice = ice.iceServers;
      voice.relay = ice.relay;
    } catch {
      voice.ice = META.iceServers;
      voice.relay = false;
    }
    voice.code = S?.code || voice.code;
    const res = await call('voice:join', { code: voice.code, userId });
    voice.joining = false;
    if (!res.ok) { stopStream(); return renderVoice(); }
    voice.on = true;
    voice.self = res.self;
    // A real phone or WhatsApp call takes the microphone away from the browser: the track is muted
    // or ended by the system. Leave voice so the call isn't fighting Gavel, and say why.
    for (const t of voice.stream.getAudioTracks()) {
      t.onended = () => { if (voice.on) { voiceLeave(); toast('You left voice: another app took the microphone (a call?). Tap Join voice to come back.', false, 'vcall', 6000); } };
      t.onmute = () => {
        clearTimeout(voice.callTimer);
        voice.callTimer = setTimeout(() => {
          if (voice.on && t.muted) { voiceLeave(); toast('You left voice because a call took your microphone. Tap Join voice when you\'re back.', false, 'vcall', 6000); }
        }, 2500);
      };
      t.onunmute = () => clearTimeout(voice.callTimer);
    }
    voice.stream.getAudioTracks().forEach((t) => (t.enabled = !voice.muted));
    if (voice.muted) call('voice:mute', { muted: true }, true);
    watchLevel(res.self, voice.stream);
    for (const sid of res.peers) makePeer(sid, true);
    renderVoice();
  }
  function stopStream() {
    voice.stream?.getTracks().forEach((t) => t.stop());
    voice.stream = null;
  }
  function voiceLeave(fromServer = false) {
    if (!voice.on) return;
    for (const sid of [...voice.peers.keys()]) closePeer(sid);
    voice.levels.clear();
    voice.on = false;
    voice.self = null;
    stopStream();
    if (!fromServer) call('voice:leave', {}, true);
    renderVoice();
  }
  function voiceToggleMute() {
    voice.muted = !voice.muted;
    voice.stream?.getAudioTracks().forEach((t) => (t.enabled = !voice.muted));
    call('voice:mute', { muted: voice.muted }, true);
    renderVoice();
  }
  // Keep voice data small: ~24 kbps Opus, and DTX so silence sends almost nothing.
  // That stretches the free relay allowance a long way.
  function capBitrate(pc) {
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== 'audio') continue;
      try {
        const params = sender.getParameters();
        if (!params.encodings || !params.encodings.length) params.encodings = [{}];
        params.encodings[0].maxBitrate = 24000;
        sender.setParameters(params).catch(() => {});
      } catch { /* not supported yet; default bitrate is fine */ }
    }
  }
  function withDtx(desc) {
    try {
      const pt = (desc.sdp.match(/a=rtpmap:(\d+) opus\/48000/i) || [])[1];
      if (!pt) return desc;
      const re = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`);
      const sdp = desc.sdp.replace(re, (line, params) => (/usedtx=/.test(params) ? line : `a=fmtp:${pt} ${params};usedtx=1`));
      return { type: desc.type, sdp };
    } catch {
      return desc;
    }
  }

  function makePeer(sid, initiator) {
    const pc = new RTCPeerConnection({ iceServers: voice.ice || META.iceServers });
    const peer = { pc, audio: null, pending: [], initiator };
    voice.peers.set(sid, peer);
    voice.stream.getTracks().forEach((t) => pc.addTrack(t, voice.stream));
    capBitrate(pc);
    pc.onicecandidate = (e) => { if (e.candidate) socket.emit('voice:signal', { to: sid, data: { candidate: e.candidate } }); };
    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      if (!peer.audio) {
        peer.audio = document.createElement('audio');
        peer.audio.autoplay = true;
        peer.audio.setAttribute('playsinline', '');
        $('#voiceAudio').appendChild(peer.audio);
      }
      peer.audio.srcObject = stream;
      peer.audio.play().catch(() => {
        toast('Tap anywhere to hear voice chat');
        document.addEventListener('pointerdown', () => peer.audio?.play().catch(() => {}), { once: true });
      });
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'connected') peer.failed = false;
      if (st === 'failed') {
        if (peer.initiator && !peer.restarted) {
          peer.restarted = true;
          pc.restartIce?.();
          pc.createOffer({ iceRestart: true }).then((o) => pc.setLocalDescription(withDtx(o))).then(() => socket.emit('voice:signal', { to: sid, data: { sdp: pc.localDescription } })).catch(() => {});
        } else markFailed();
      }
      renderVoice();
    };
    function markFailed() {
      if (peer.failed) return;
      peer.failed = true;
      const who = S?.members.find((m) => m.userId === (S.voice || []).find((v) => v.socketId === sid)?.userId)?.name || 'a player';
      toast(voice.relay
        ? `Voice couldn't connect to ${who}. Try leaving and rejoining voice.`
        : `Voice couldn't connect to ${who}. Different networks need a relay server: the host should add one (see the README, "Voice chat").`);
      renderVoice();
    }
    // Some browsers sit in "connecting" forever instead of reporting failure
    setTimeout(() => {
      if (voice.peers.get(sid) === peer && !['connected', 'closed'].includes(pc.connectionState)) markFailed();
    }, 20000);
    if (initiator) {
      pc.createOffer().then((o) => pc.setLocalDescription(withDtx(o))).then(() => socket.emit('voice:signal', { to: sid, data: { sdp: pc.localDescription } })).catch((e) => console.warn('offer', e));
    }
    return peer;
  }
  function closePeer(sid) {
    const p = voice.peers.get(sid);
    if (!p) return;
    try { p.pc.close(); } catch { /* ignore */ }
    p.audio?.remove();
    voice.peers.delete(sid);
    voice.levels.delete(sid);
    renderVoice();
  }
  socket.on('voice:signal', async ({ from, data }) => {
    if (!voice.on || !data) return;
    let peer = voice.peers.get(from);
    try {
      if (data.sdp) {
        if (data.sdp.type === 'offer') {
          if (!peer) peer = makePeer(from, false);
          await peer.pc.setRemoteDescription(data.sdp);
          for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
          await peer.pc.setLocalDescription(withDtx(await peer.pc.createAnswer()));
          capBitrate(peer.pc);
          socket.emit('voice:signal', { to: from, data: { sdp: peer.pc.localDescription } });
        } else if (peer) {
          await peer.pc.setRemoteDescription(data.sdp);
          for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
        }
      } else if (data.candidate && peer) {
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
        else peer.pending.push(data.candidate);
      }
    } catch (e) {
      console.warn('voice signal', e);
    }
  });
  socket.on('voice:peer-left', ({ socketId }) => closePeer(socketId));
  socket.on('voice:kicked', () => { voiceLeave(true); toast('You joined voice from another tab.'); });
  socket.on('voice:closed', () => voiceLeave(true));
  socket.on('connect', () => {
    // socket id changed: rebuild the mesh
    if (voice.on) {
      for (const sid of [...voice.peers.keys()]) closePeer(sid);
      voice.on = false;
      voice.rejoin = true;
      // on the home screen there's no room rejoin to pick this up, so reconnect voice directly
      if (!S && voice.code) { voice.rejoin = false; voiceJoin(); }
    }
  });

  // Voice bar: mic button (green dot live, red dot muted), Leave right beside it, and a chip with the
  // number of people on the call that opens the list. Only redrawn when something visible changed.
  function renderVoice() {
    const el = $('#voice');
    if (!el) return;
    const draw = (html) => { if (el._html !== html) { el.innerHTML = html; el._html = html; } };
    const micBtn = () => `<button class="vbtn vmic ${voice.muted ? 'muted' : 'live'}" id="vMute" aria-label="${voice.muted ? 'Unmute' : 'Mute'}" title="${voice.muted ? 'Muted: tap to talk' : 'Live: tap to mute'}">${icon(voice.muted ? 'micOff' : 'mic', 20)}<i class="vdot"></i></button>`;
    const leaveBtn = `<button class="vbtn vleave" id="vLeave" aria-label="Leave voice" title="Leave voice">${icon('leave', 19)}</button>`;
    if (!S || !S.me) {
      // exited to the home screen but still talking
      if (!voice.on || !voice.code) { draw(''); return; }
      const n = [...voice.peers.values()].filter((p) => p.pc.connectionState === 'connected').length;
      draw(`<div class="voicebar on">${micBtn()}${leaveBtn}<span class="small nowrap vcount">${esc(voice.code)}${n ? ` · ${n} on call` : ''}</span><button class="btn sm" id="vBack">Back to room</button></div>`);
    } else {
      const list = S.voice || [];
      const anySpeaking = list.some((v) => (v.socketId === voice.self ? voice.levels.get(v.socketId)?.speaking : voice.peers.get(v.socketId)?.speaking));
      const failed = voice.on && list.some((v) => voice.peers.get(v.socketId)?.failed);
      const chip = list.length ? `<button class="vchip ${anySpeaking ? 'speaking' : ''} ${failed ? 'failed' : ''}" id="vList" aria-label="Who's on the call">${icon('people', 17)}<span>${list.length}${voice.on ? '' : ' on call'}</span></button>` : '';
      if (!voice.on) {
        draw(`<div class="voicebar"><button class="btn sm ${voice.joining ? '' : 'green'}" id="vJoin" ${voice.joining ? 'disabled' : ''}>${icon('mic', 17)} ${voice.joining ? 'Joining…' : 'Join voice'}</button>${chip}</div>`);
      } else {
        draw(`<div class="voicebar on">${micBtn()}${leaveBtn}${chip}</div>`);
      }
    }
    el.onclick = (e) => {
      if (e.target.closest('#vJoin')) return voiceJoin();
      if (e.target.closest('#vMute')) return voiceToggleMute();
      if (e.target.closest('#vLeave')) return voiceLeave();
      if (e.target.closest('#vBack')) { const n2 = myName(); if (n2) joinRoom(voice.code, n2); return; }
      if (e.target.closest('#vList')) { ui.voiceList = !ui.voiceList; return renderVoiceList(); }
    };
    renderVoiceList();
  }
  // who's on the call: opens above the bar
  function renderVoiceList() {
    let pop = $('#voicePop');
    if (!ui.voiceList || !S?.me || !(S.voice || []).length) { pop?.remove(); if (!(S?.voice || []).length) ui.voiceList = false; return; }
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'voicePop';
      document.body.appendChild(pop);
      pop.onclick = () => { ui.voiceList = false; pop.remove(); };
    }
    const rows = (S.voice || []).map((v) => {
      const m = S.members.find((x) => x.userId === v.userId);
      const peer = voice.peers.get(v.socketId);
      const me = v.socketId === voice.self;
      const speaking = me ? voice.levels.get(v.socketId)?.speaking : peer?.speaking;
      const failedP = voice.on && peer?.failed;
      const connecting = voice.on && !me && !failedP && peer?.pc.connectionState !== 'connected';
      const state = v.muted ? 'muted' : failedP ? "can't connect" : connecting ? 'connecting…' : speaking ? 'talking' : '';
      return `<div class="vrow ${speaking ? 'speaking' : ''}">${m?.team ? teamBadge(m.team) : '<span class="badge">–</span>'}<span class="grow">${esc(m?.name || '?')}${me ? ' (you)' : ''}</span><span class="small muted">${state}</span>${v.muted ? icon('micOff', 15) : ''}</div>`;
    }).join('');
    const html = `<div class="small muted" style="margin-bottom:6px">On the call</div>${rows}`;
    if (pop._html !== html) { pop.innerHTML = html; pop._html = html; }
  }

  // ---------- reactions, banter, floating comments ----------
  // Four fixed reaction buttons on the right edge plus 💬 for one-tap banter lines. Reactions,
  // banter and short chat messages float up everyone's screen, see-through, and fade out.
  // One reaction or banter every 2 s per person; floating chat one every 5 s (server enforces both).
  const react = { hidden: localStorage.getItem('ipl_float_off') === '1', last: 0, live: new Map(), banterOpen: false };
  function renderReactBar() {
    let el = $('#reactBar');
    if (!S || !S.me) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'reactBar';
      document.body.appendChild(el);
      el.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.r === 'banter') { react.banterOpen = !react.banterOpen; return drawReactBar(el); }
        const now = Date.now();
        if (now - react.last < 2000) return;
        react.last = now;
        if (b.dataset.b != null) { call('banter', { i: Number(b.dataset.b) }, true); react.banterOpen = false; drawReactBar(el); }
        else call('react', { emoji: b.dataset.r }, true);
        el.classList.add('cool');
        setTimeout(() => el.classList.remove('cool'), 2000);
      };
    }
    if (!el.dataset.drawn) drawReactBar(el);
  }
  function drawReactBar(el) {
    el.dataset.drawn = '1';
    const R = META.reactions || ['🔥', '😂', '💸', '🤡'];
    const B = META.banter || [];
    el.innerHTML = `${react.banterOpen && B.length ? `<div class="banter-pop${B.length > 6 ? ' grid' : ''}">${B.map((x, i) => `<button data-b="${i}">${esc(x)}</button>`).join('')}</div>` : ''}
      <div class="react-col">${R.map((x) => `<button data-r="${x}" aria-label="React ${x}">${x}</button>`).join('')}
      ${B.length ? `<button data-r="banter" class="${react.banterOpen ? 'on' : ''}" aria-label="Banter lines">💬</button>` : ''}</div>`;
  }
  const floatBox = (id) => {
    let box = $(`#${id}`);
    if (!box) { box = document.createElement('div'); box.id = id; document.body.appendChild(box); }
    return box;
  };
  const badge = (r) => {
    const t = r.team ? T.get(r.team) : null;
    return `<span class="rn" style="${t ? `background:${t.color};color:${t.text}` : ''}">${esc(r.team || r.name.slice(0, 6))}</span>`;
  };
  socket.on('react', (r) => {
    if (react.hidden) return;
    const box = floatBox('reactFloat');
    const key = `${r.userId}:${r.emoji}`;
    const live = react.live.get(key);
    if (live && live.el.isConnected) {
      live.n++;
      live.el.querySelector('.rc').textContent = `×${live.n}`;
      live.el.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 250 });
      clearTimeout(live.t);
      live.t = setTimeout(() => { live.el.remove(); react.live.delete(key); }, 3200);
      return;
    }
    while (box.children.length >= 6) box.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = 'rbubble';
    el.innerHTML = `<span class="re">${r.emoji}</span>${badge(r)}<span class="rc"></span>`;
    box.appendChild(el);
    react.live.set(key, { el, n: 1, t: setTimeout(() => { el.remove(); react.live.delete(key); }, 3200) });
  });
  socket.on('float', (f) => {
    if (react.hidden || !S) return;
    const box = floatBox('commentFloat');
    while (box.children.length >= 3) box.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = `fbubble ${f.kind}`;
    el.innerHTML = `${badge(f)}<span class="fname">${esc(f.name)}</span><span class="ftext">${esc(f.text)}</span>`;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  });

  // ---------- shareable team card ----------
  async function shareTeamCard() {
    const r = S.result;
    const code = S.me.team;
    const team = S.teams.find((t) => t.code === code);
    const tr = r?.teams.find((t) => t.team === code);
    const lu = r?.lineups?.[code];
    if (!team || !tr || !lu) return toast('No team to share yet');
    try { await document.fonts.ready; } catch { /* fine */ }
    const W = 1080, H = 1350;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, team.color);
    bg.addColorStop(0.42, '#133429');
    bg.addColorStop(1, '#0B231B');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.03)';
    for (let x = 0; x < W; x += 128) g.fillRect(x, 0, 64, H);
    const font = (w, size) => `${w} ${size}px Archivo, system-ui, sans-serif`;
    const rank = r.teams.findIndex((t) => t.team === code) + 1;
    // header
    g.fillStyle = '#EEF0E6'; g.font = font(800, 40); g.fillText('Gavel', 64, 92);
    g.fillStyle = '#D7263D'; g.beginPath(); g.arc(64 + g.measureText('Gavel').width + 14, 80, 9, 0, 7); g.fill();
    g.fillStyle = 'rgba(238,240,230,0.75)'; g.font = font(600, 28); g.textAlign = 'right';
    g.fillText(`${r.stage === 'mini' ? 'Final · after trades + mini auction' : 'Mega auction'} · Room ${S.code}`, W - 64, 90);
    g.textAlign = 'left';
    // badge + name
    g.fillStyle = team.color; g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 3;
    g.beginPath(); g.roundRect(64, 140, 170, 84, 18); g.fill(); g.stroke();
    g.fillStyle = team.text; g.font = font(900, 46); g.textAlign = 'center'; g.fillText(team.code, 149, 199); g.textAlign = 'left';
    g.fillStyle = '#EEF0E6'; g.font = font(800, 54); g.fillText(team.name, 262, 186);
    g.fillStyle = 'rgba(238,240,230,.8)'; g.font = font(500, 30); g.fillText(`Owned by ${team.owner?.name || ''}`, 262, 228);
    // score + rank
    g.fillStyle = '#FFB627'; g.font = font(900, 150); g.fillText(String(tr.score), 64, 410);
    const sw = g.measureText(String(tr.score)).width;
    g.fillStyle = 'rgba(238,240,230,.75)'; g.font = font(600, 36); g.fillText('/ 100', 64 + sw + 14, 405);
    g.textAlign = 'right'; g.fillStyle = '#EEF0E6'; g.font = font(900, 96);
    g.fillText(`#${rank}`, W - 64, 395);
    g.font = font(600, 28); g.fillStyle = 'rgba(238,240,230,.75)';
    g.fillText(`of ${r.teams.length} teams${S.standings?.length && S.pointsLog?.length ? ` · ${S.standings.find((x) => x.team === code)?.points || 0} table pts` : ''}`, W - 64, 435);
    g.textAlign = 'left';
    // XI
    g.fillStyle = 'rgba(11,35,27,.72)'; g.beginPath(); g.roundRect(48, 470, W - 96, 640, 28); g.fill();
    g.fillStyle = '#FFB627'; g.font = font(800, 30); g.fillText('PLAYING XI', 88, 525);
    const tags = (id) => [id === lu.captain && 'C', id === lu.vc && 'VC', id === lu.wk && 'WK'].filter(Boolean).join(' · ');
    lu.xi.forEach((id, i) => {
      const p = P.get(id);
      const col = i < 6 ? 0 : 1;
      const row = i < 6 ? i : i - 6;
      const x = 88 + col * 480;
      const y = 585 + row * 80;
      g.fillStyle = 'rgba(238,240,230,.45)'; g.font = font(800, 30); g.fillText(String(i + 1), x, y);
      g.fillStyle = '#EEF0E6'; g.font = font(700, 32);
      let name = p.name;
      while (g.measureText(name).width > 330 && name.length > 4) name = name.slice(0, -2) + '…';
      g.fillText(name, x + 46, y);
      g.font = font(600, 22); g.fillStyle = p.overseas ? '#B9A6FF' : 'rgba(238,240,230,.6)';
      g.fillText(`${roleLabel(p)}${p.overseas ? ' · OS' : ''}${tags(id) ? ` · ${tags(id)}` : ''}`, x + 46, y + 30);
    });
    if (lu.impact?.length) {
      g.fillStyle = '#FFB627'; g.font = font(800, 24); g.fillText('IMPACT SUBS', 88, 1072);
      g.fillStyle = '#EEF0E6'; g.font = font(600, 26);
      let line = lu.impact.map((id) => P.get(id).name).join(', ');
      while (g.measureText(line).width > W - 330 && line.length > 6) line = line.slice(0, -2) + '…';
      g.fillText(line, 290, 1072);
    }
    // verdict line + participants
    g.fillStyle = 'rgba(238,240,230,.9)'; g.font = font(500, 28);
    const words = (tr.verdict || r.headline || '').split(' ');
    let ln = '', y = 1170, lines = 0;
    for (const w of words) {
      if (g.measureText(ln + w).width > W - 128) { g.fillText(ln.trim(), 64, y); y += 38; ln = ''; if (++lines === 2) break; }
      ln += w + ' ';
    }
    if (lines < 2 && ln) g.fillText(ln.trim(), 64, y);
    const others = S.teams.filter((t) => t.owner && t.code !== code).map((t) => `${t.owner.name} (${t.code})`).join(', ');
    g.fillStyle = 'rgba(238,240,230,.6)'; g.font = font(500, 24);
    let pl = `Played with ${others}`;
    while (g.measureText(pl).width > W - 128 && pl.length > 12) pl = pl.slice(0, -2) + '…';
    if (others) g.fillText(pl, 64, H - 70);
    g.fillStyle = 'rgba(238,240,230,.4)'; g.font = font(600, 22); g.fillText('Gavel · IPL auction with friends', 64, H - 34);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    const file = new File([blob], `Gavel ${team.code} XI.png`, { type: 'image/png' });
    const text = `${team.name}: ${tr.score}/100, #${rank} of ${r.teams.length} in our Gavel IPL auction 🏏`;
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], text }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Team card saved');
  }

  // ---------- group crests ----------
  const crestSvg = (id, size = 18) => (id && window.GavelIcons?.crest ? GavelIcons.crest(id, size) : '');
  const withCrest = (id, label, size = 18) => (id ? `<span class="wc">${crestSvg(id, size)}${label}</span>` : label);
  // Groups card: your crest for this group, or a prompt to pick one
  function crestLine(g) {
    const c = g.myCrest || {};
    if (!c.crest) return `<button class="crest-line pick" data-crestpick="${g.code}"><span class="cl-empty"></span><span><b>Pick your crest</b><span class="small muted">It locks until season ${g.liveSeason || 1} ends.</span></span></button>`;
    const name = GavelIcons.crestName(c.crest);
    return c.locked
      ? `<div class="crest-line">${crestSvg(c.crest, 34)}<span><b>${esc(name)}</b><span class="small muted">Your crest. Locked until season ${c.until} ends.</span></span></div>`
      : `<button class="crest-line" data-crestpick="${g.code}">${crestSvg(c.crest, 34)}<span><b>${esc(name)}</b><span class="small muted">Season ${c.until ?? ''} is over, so you can change it. Tap to pick again.</span></span></button>`;
  }
  async function openCrestPicker(code) {
    const g = (ui.profile?.groups || []).find((x) => x.code === code);
    if (!g) return;
    const mine = g.myCrest?.crest;
    const taken = new Set(Object.entries(g.crests || {}).filter(([h]) => h !== ui.profile.profile?.handle).map(([, c]) => c));
    const allTaken = GavelIcons.crestIds.every((c) => taken.has(c));
    const root = $('#modal-root');
    let sel = null;
    const draw = () => {
      root.innerHTML = `<div class="modal-back"><div class="modal card crest-modal"><h3>Pick your crest</h3>
        <p class="muted small">For ${esc(g.name)}. Once you pick, it's locked until season ${g.liveSeason} ends.${allTaken ? ' All 10 are taken, so you can share one.' : ' Faded crests are taken in this group.'}</p>
        <div class="crest-grid">${GavelIcons.crestIds.map((id) => {
          const off = (taken.has(id) && !allTaken) || id === mine;
          return `<button class="crest-opt ${sel === id ? 'sel' : ''} ${off ? 'off' : ''}" ${off ? 'disabled' : ''} data-crest="${id}">${crestSvg(id, 52)}<span>${GavelIcons.crestName(id)}</span></button>`;
        }).join('')}</div>
        <div class="row" style="justify-content:flex-end;gap:8px;margin-top:14px"><button class="btn" data-x>Cancel</button><button class="btn gold" data-lock ${sel ? '' : 'disabled'}>${sel ? `Lock in ${GavelIcons.crestName(sel)}` : 'Lock it in'}</button></div></div></div>`;
    };
    draw();
    root.onclick = async (e) => {
      const opt = e.target.closest('[data-crest]');
      if (opt && !opt.disabled) { sel = opt.dataset.crest; return draw(); }
      if (e.target.closest('[data-lock]') && sel) {
        const r = await call('group:crest', { userId, code, crest: sel });
        if (r.ok) { root.innerHTML = ''; root.onclick = null; toast(`${GavelIcons.crestName(sel)} is your crest until season ${r.until} ends.`, true); loadProfile(); }
        return;
      }
      if (e.target.closest('[data-x]') || e.target.classList.contains('modal-back')) { root.innerHTML = ''; root.onclick = null; }
    };
  }

  // ---------- group seasons: 10 games each ----------
  const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10] || 'th');
  const moveTxt = (m) => (m > 0 ? `<span class="mv up">up ${m}</span>` : m < 0 ? `<span class="mv down">down ${-m}</span>` : '');
  const wrapKey = (code, no) => `ipl_wrap_${code}_${no}`;
  const wrapSeen = (code, no) => { try { return !!localStorage.getItem(wrapKey(code, no)); } catch { return false; } };
  const crore = (l) => (l >= 100 ? `₹${Math.round(l / 100).toLocaleString('en-IN')} Cr` : fmt(l));
  // lobby of a group room: which game of the season this is
  function seasonChipHtml() {
    const s = S.season;
    if (!s) return '';
    const no = s.complete ? s.no + 1 : s.no;
    const g = s.complete ? 1 : s.games + 1;
    return g === s.of
      ? `<div class="season-chip final">🏆 Final game of season ${no}</div>`
      : `<div class="season-chip">🏆 Season ${no}, game ${g} of ${s.of}</div>`;
  }
  // final results: three highlight cards (bidding war, steal, overpay)
  function highlightsHtml() {
    const h = S.result?.highlights;
    if (!h) return '';
    const card = (ic, k, name, d) => `<div class="hl-card"><div class="hl-k">${ic} ${k}</div><div class="hl-nm">${esc(name)}</div><div class="hl-d">${d}</div></div>`;
    const cards = [];
    if (h.war) cards.push(card('⚔️', 'Bidding war', h.war.player, `${h.war.teams} teams${h.war.bids ? `, ${h.war.bids} bids` : ''}. <b>${esc(h.war.team)}</b> won him at <b>${fmt(h.war.price)}</b>.`));
    if (h.steal) cards.push(card('✨', 'Steal of the night', h.steal.player, `<b>${fmt(h.steal.price)}</b>, and the judge picked him as <b>${esc(h.steal.team)}</b>'s best buy.`));
    if (h.overpay) cards.push(card('👎', 'Worst overpay', h.overpay.player, `<b>${fmt(h.overpay.price)}</b>, the judge's worst buy for <b>${esc(h.overpay.team)}</b>.`));
    if (!cards.length) return '';
    return `<div class="hl-head"><b>Highlights</b>${cards.length > 1 ? '<span class="small muted">swipe</span>' : ''}</div><div class="hl-strip">${cards.join('')}</div>`;
  }
  // final results of a group game: the season so far, or the season-over banner after game 10
  function seasonHtml() {
    const s = S.season;
    if (!s || !S.final || !s.games) return '';
    if (s.complete) {
      return `<div class="season-banner"><div class="t">That's season ${s.no} done</div>
        <div class="s">${esc(s.champion || s.rows[0]?.name || '')} wins season ${s.no} on ${s.rows[0]?.points ?? 0} points.${s.me ? ` You finished ${ordinal(s.me.rank)}.` : ''}</div>
        <button class="btn wrap-btn" data-wrap="${s.code}:${s.no}">Watch season wrapped</button></div>`;
    }
    const rows = s.rows.slice(0, 3);
    const mine = s.rows.find((r) => r.me);
    if (mine && mine.rank > 3) rows.push(mine);
    const left = s.of - s.games;
    return `<div class="card season-strip"><div class="ss-h"><b>Season ${s.no}</b><span class="small muted">game ${s.games} of ${s.of}</span></div>
      <div class="sprog"><i style="width:${(s.games / s.of) * 100}%"></i></div>
      <table class="smini">${rows.map((r) => `<tr class="${r.me ? 'me' : ''}"><td>${r.rank} ${withCrest(r.crest, esc(r.name))} ${moveTxt(r.move)}</td><td>${r.points}</td></tr>`).join('')}</table>
      <div class="small muted">${left} game${left === 1 ? '' : 's'} left. Full table in Stats, Groups.</div></div>`;
  }
  function refreshSeasonBox() {
    const box = $('#seasonBox');
    if (!box) return;
    const html = seasonHtml();
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }
  // home Groups card: one line about the season
  function groupSeasonLine(g) {
    const sv = g.season;
    if (!sv) return '';
    const l = sv.latest;
    if (l.complete && !wrapSeen(g.code, l.no)) return `<button class="grp-season ready" data-wrap="${g.code}:${l.no}">Season ${l.no} wrapped is ready. Tap to watch.</button>`;
    const c = sv.current;
    if (!c.games) return `<div class="grp-season">Season ${c.no} starts with your next game.</div>`;
    return `<div class="grp-season">Season ${c.no}, ${c.games} of ${c.of} played.${c.me ? ` You're ${ordinal(c.me.rank)} on ${c.me.points}.` : ''}</div>`;
  }
  // Season | All-time tabs. The season tab is also the season picker when there are past seasons.
  function boardSwitch(code, c, past, bt) {
    const onSeason = bt.mode !== 'all';
    const pick = bt.pick || 'season';
    const pickNo = /^s\d+$/.test(pick) && past.some((p) => `s${p.no}` === pick) ? Number(pick.slice(1)) : c.no;
    const options = [`<option value="season" ${pickNo === c.no ? 'selected' : ''}>Season ${c.no} (now)</option>`]
      .concat(past.map((p) => `<option value="s${p.no}" ${pickNo === p.no ? 'selected' : ''}>Season ${p.no}</option>`)).join('');
    return `<div class="seg bseg">
      <div class="bseg-season ${onSeason ? 'on' : ''}" data-bmode="${code}:season">
        <span>Season ${pickNo}</span>${past.length ? `<i class="chev" aria-hidden="true"></i><select data-bpick="${code}" aria-label="Pick a season" ${onSeason ? '' : 'tabindex="-1"'}>${options}</select>` : ''}
      </div>
      <button class="${onSeason ? '' : 'on'}" data-bmode="${code}:all">All-time</button>
    </div>`;
  }
  // Above a season table: who won it, or TBD while it's still being played
  function champStrip(no, champion, left) {
    return `<div class="champ-strip ${champion ? 'won' : ''}"><span class="cs-k">🏆 Season ${no} champion</span><b>${champion ? esc(champion) : 'TBD'}</b>${!champion && left > 0 ? `<span class="cs-note">${left} game${left === 1 ? '' : 's'} to go</span>` : ''}</div>`;
  }
  // Stats → Groups: season table, all-time table, past seasons
  function groupBoardHtml(g) {
    const sv = g.season;
    const bt = (ui.boardTab || {})[g.code] || {};
    const tab = bt.mode === 'all' ? 'all' : bt.pick || 'season';
    const won = sv?.seasonsWon || {};
    const members = [...g.members].sort((a, b) => (won[b.handle] || 0) - (won[a.handle] || 0) || b.wins - a.wins || b.points - a.points || b.games - a.games);
    const allTime = `<table class="gboard"><thead><tr><th></th><th>Player</th><th title="Seasons won">🏆</th><th title="Games won">👑</th><th title="Games">G</th><th title="Points">Pts</th><th title="Missions completed">🎯</th><th title="Guessing points">🔮</th></tr></thead>
      <tbody>${members.map((m, i) => `<tr class="${m.me ? 'me' : ''}" data-who="${esc(m.handle)}"><td>${i + 1}</td><td class="gname">${withCrest(g.crests?.[m.handle], esc(m.handle))}</td><td>${won[m.handle] || 0}</td><td>${m.wins}</td><td>${m.games}</td><td>${Math.round(Number(m.points) * 2) / 2}</td><td>${m.missions_done}/${m.missions}</td><td>${m.oracles}</td></tr>`).join('')}</tbody></table>
      <p class="small muted" style="margin-top:8px">All games, in any room. 🏆 seasons won, 👑 games won, G games, 🎯 missions, 🔮 guessing points.</p>`;
    if (!sv) return `<h3 class="pf-sub">${esc(g.name)}</h3>${allTime}`;
    const c = sv.current;
    const rowsTable = (rows, champ) => `<table class="gboard"><thead><tr><th></th><th>Player</th><th title="Games played">G</th><th title="Games won">👑</th><th title="Top-3 finishes">Top 3</th><th title="Missions done">🎯</th><th title="Guessing points">🔮</th><th title="Season points">Pts</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}" data-who="${esc(r.handle)}"><td>${champ && i === 0 ? '🏆' : i + 1}</td><td class="gname">${withCrest(g.crests?.[r.handle], esc(r.handle))}</td><td>${r.played}</td><td>${r.wins}</td><td>${r.top3}</td><td>${r.missionsDone ?? 0}/${r.missions ?? 0}</td><td>${r.guessing ?? 0}</td><td><b>${r.points}</b></td></tr>`).join('')}</tbody></table>`;
    const rules = `<div class="season-note"><b>How season points work</b>
      <p>After each game's final verdict you get points for where you finished in that game's points table: 1st gets 10, 2nd gets 9, last gets 1, and the places in between are spread from 7 down to 1. So the gaps are wider in smaller games.</p>
      <p class="sn-eg">10 teams: 10, 9, 7, 6, 5, 4, 3, 2, 1, 1<br>6 teams: 10, 9, 7, 5, 3, 1<br>4 teams: 10, 9, 7, 1</p>
      <p>Tied teams share the higher place. Bots take places but aren't listed. Level on points? More wins goes higher, then more top-3 finishes. 🎯 missions and 🔮 guessing points are shown here but don't add to season points, because they already count in each game's points table.</p></div>`;
    const seasonTable = c.games ? rowsTable(c.rows) + rules : `<p class="small muted">No games yet in season ${c.no}. It starts with the group's next game.</p>`;
    const pastPick = /^s\d+$/.test(tab) ? sv.past.find((p) => `s${p.no}` === tab) : null;
    const pastTable = pastPick ? `${rowsTable(pastPick.rows, true)}<div class="past-row" style="justify-content:flex-end"><button class="btn sm" data-wrap="${g.code}:${pastPick.no}">Watch season ${pastPick.no} wrapped</button></div>` : '';
    const past = sv.past.length ? sv.past.map((p) => `<div class="past-row"><span>Season ${p.no}${p.champion ? `, won by <b>${esc(p.champion)}</b>` : ''}</span><button class="btn sm" data-wrap="${g.code}:${p.no}">Watch wrapped</button></div>`).join('')
      : `<p class="small muted">None yet. Season ${c.no} ends after game ${c.of}.</p>`;
    return `<h3 class="pf-sub">${esc(g.name)}</h3>
      <div class="small muted">${c.games ? `Season ${c.no}, game ${c.games} of ${c.of}` : `Season ${c.no} starts with the group's next game`}</div><div class="sprog"><i style="width:${(c.games / c.of) * 100}%"></i></div>
      ${boardSwitch(g.code, c, sv.past, bt)}
      ${tab === 'all' ? '' : champStrip(pastPick ? pastPick.no : c.no, pastPick ? pastPick.champion : null, pastPick ? 0 : c.of - c.games)}
      ${tab === 'all' ? allTime : pastPick ? pastTable : seasonTable}
      ${pastPick ? '' : `<div class="past-h">Past seasons</div>${past}`}`;
  }

  // ---------- season wrapped: slides you tap through ----------
  async function openWrapped(code, no) {
    const r = await call('group:wrapped', { userId, code, season: no });
    if (!r.ok) return;
    const w = r.wrapped;
    const a = w.awards;
    const slides = [];
    const head = `<div class="wr-top"><span>${esc(r.group.name)}</span><span>Season ${w.no} wrapped</span></div>`;
    const st = w.stats || {};
    const statGrid = st.spend != null
      ? `<div class="wr-stats"><div><b>${crore(st.spend)}</b>spent</div><div><b>${(st.sold || 0).toLocaleString('en-IN')}</b>players sold</div><div><b>${st.wars || 0}</b>bidding wars</div><div><b>${st.trades || 0}</b>trades</div></div>` : '';
    slides.push({ bg: 'var(--field)', html: `<div class="wr-k">Season ${w.no}</div><div class="wr-huge" style="color:var(--amber);font-size:clamp(52px,17vw,76px)">${w.games} games.<br>${w.stats.friends} friend${w.stats.friends === 1 ? '' : 's'}.<br>1 champion.</div>${statGrid}` });
    if (w.me) {
      const m = w.me;
      const lines = [`${m.wins} win${m.wins === 1 ? '' : 's'}, ${m.top3} top-3 finish${m.top3 === 1 ? '' : 'es'}, ${m.played === w.games ? `all ${w.games} games played` : `${m.played} of ${w.games} games played`}.`];
      if (m.best) lines.push(`Best night: <b>game ${m.best.game}</b>, ${Math.round(m.best.points)} points.`);
      if (m.favTeam) lines.push(`You picked <b>${esc(m.favTeam.team)}</b> ${m.favTeam.times} time${m.favTeam.times === 1 ? '' : 's'}.`);
      if (m.biggest) lines.push(`Biggest buy: <b>${esc(m.biggest.text || fmt(m.biggest.price))}</b>.`);
      slides.push({ bg: 'linear-gradient(160deg,#2B1E57,#0F2B22)', html: `${m.crest ? `<div class="wr-crest">${crestSvg(m.crest, 64)}</div>` : ''}<div class="wr-k">Your season, ${esc(m.name)}</div><div class="wr-huge" style="font-size:clamp(56px,19vw,80px)">You finished<br><span style="color:var(--os)">${ordinal(m.rank)}</span></div><p class="wr-p">${lines.join('<br>')}</p>` });
    }
    const award = (o) => slides.push({ bg: o.bg || 'var(--field)', dark: o.dark, html: `<div class="wr-k">${o.ic} ${o.k}</div><div class="wr-huge" style="font-size:${o.size || 'clamp(64px,22vw,96px)'};${o.color ? `color:${o.color}` : ''}">${o.big}</div><p class="wr-p">${o.p}</p>` });
    if (a.everPresent?.length) award({ ic: '🎮', k: 'Ever-present', big: a.everPresent.map(esc).join('<br>'), size: a.everPresent.length > 2 ? 'clamp(40px,12vw,56px)' : undefined, p: `Played all ${w.games} games.` });
    if (a.biggestBuy) award({ ic: '🔨', k: 'Biggest buy', big: esc(a.biggestBuy.name), p: `${esc(a.biggestBuy.text || fmt(a.biggestBuy.price))}, the most anyone paid all season.` });
    if (a.orangeCap) award({ ic: '<span class="cap-ic"></span>', k: 'Orange Cap', big: esc(a.orangeCap.name), bg: '#FF9F43', dark: true, p: `Built the best squads all season. <b>${a.orangeCap.score}</b> judge points across ${w.games} games${a.orangeCap.by ? `, ${a.orangeCap.by} more than anyone else` : ''}.` });
    if (a.steal) award({ ic: '✨', k: 'Steal of the season', big: esc(a.steal.player), color: 'var(--amber)', p: `${esc(a.steal.name)} got him for <b>${fmt(a.steal.price)}</b> in game ${a.steal.game}, and the judge called him ${esc(a.steal.team)}'s best buy.` });
    if (a.missionMaster) award({ ic: '🎯', k: 'Mission master', big: esc(a.missionMaster.name), p: `${a.missionMaster.done} of ${a.missionMaster.of} secret missions done.` });
    if (a.purpleCap) award({ ic: '<span class="cap-ic"></span>', k: 'Purple Cap', big: esc(a.purpleCap.name), bg: 'linear-gradient(160deg,#3B2A78,#1C1440)', p: `Most guessing points: <b>${a.purpleCap.points}</b>. The best at calling how the judge would see it.` });
    if (a.runnerUp) award({ ic: '🏅', k: 'Runner-up', big: esc(a.runnerUp.name), p: `${a.runnerUp.points} points. So close.` });
    if (a.champion) slides.push({ bg: '#FFB627', dark: true, center: true, html: `<div class="wr-crown">🏆</div><div class="wr-k" style="justify-content:center">Season ${w.no} champion</div>${w.crests?.[a.champion.name] ? `<div class="wr-crest">${crestSvg(w.crests[a.champion.name], 72)}</div>` : ''}<div class="wr-huge" style="font-size:clamp(84px,30vw,130px)">${esc(a.champion.name)}</div><p class="wr-p">${a.champion.points} points. ${a.champion.wins} win${a.champion.wins === 1 ? '' : 's'}.${a.champion.by ? ` Finished on top by ${a.champion.by}.` : ''}</p>` });
    const sumRow = (ic, k, v, cls = '') => (v ? `<div class="wr-r"><span class="${cls}">${ic} ${k}</span><b>${w.crests?.[v] ? withCrest(w.crests[v], esc(v)) : esc(v)}</b></div>` : '');
    slides.push({ bg: 'var(--field)', top: true, html: `<div class="wr-huge" style="font-size:46px;margin:6px 0 10px">Season ${w.no} awards</div><div class="wr-sum">
      ${sumRow('🏆', 'Champion', a.champion?.name)}${sumRow('🏅', 'Runner-up', a.runnerUp?.name)}${sumRow('<span class="cap-ic"></span>', 'Orange Cap', a.orangeCap?.name, 'cap-o')}${sumRow('<span class="cap-ic"></span>', 'Purple Cap', a.purpleCap?.name, 'cap-p')}
      ${sumRow('🎯', 'Mission master', a.missionMaster?.name)}${sumRow('✨', 'Steal of the season', a.steal?.name)}${sumRow('🔨', 'Biggest buy', a.biggestBuy?.name)}${sumRow('🎮', 'Ever-present', a.everPresent?.join(', '))}</div>
      <div class="wr-btns"><button class="btn gold" data-wshare>Share image</button><button class="btn" data-wclose>Done</button></div>
      <p class="small muted" style="margin-top:10px">Saved under Past seasons in Stats, Groups, so anyone can watch it again.</p>` });
    try { localStorage.setItem(wrapKey(code, no), '1'); } catch { /* private mode */ }
    let i = 0;
    let root = $('#wrapRoot');
    if (!root) { root = document.createElement('div'); root.id = 'wrapRoot'; document.body.appendChild(root); }
    const CAP = '<svg class="gi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 15a7.5 7.5 0 0 1 15 0z"/><path d="M15 15h6.5a1.2 1.2 0 0 1 0 2.4H15"/><path d="M12 7.5V6.5"/></svg>';
    const draw = () => {
      const s = slides[i];
      root.innerHTML = `<div class="wr ${s.dark ? 'dark' : ''}" style="background:${s.bg}">
        <div class="wr-bars">${slides.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>
        <button class="wr-x" data-wclose aria-label="Close">✕</button>${head}
        <div class="wr-mid ${s.center ? 'center' : ''} ${s.top ? 'top' : ''}">${s.html}</div>
        ${i < slides.length - 1 ? '<div class="wr-tap">Tap to continue</div>' : ''}</div>`;
      root.querySelectorAll('.cap-ic').forEach((e) => (e.outerHTML = CAP));
    };
    root.onclick = (e) => {
      if (e.target.closest('[data-wclose]')) { root.remove(); if (ui.profile) renderGroupsBox(); return; }
      if (e.target.closest('[data-wshare]')) return shareWrapped(r.group.name, w);
      const left = e.clientX < window.innerWidth / 3;
      if (left) { if (i > 0) { i--; draw(); } return; }
      if (i < slides.length - 1) { i++; draw(); }
    };
    draw();
  }
  // the awards as one picture for the group chat
  async function shareWrapped(groupName, w) {
    const a = w.awards;
    const W = 1080, H = 1350;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    try { await document.fonts.load("800 80px 'Big Shoulders Display'"); } catch { /* fallback font */ }
    g.fillStyle = '#0B231B'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#FFB627'; g.font = "800 120px 'Big Shoulders Display', sans-serif";
    g.fillText(`SEASON ${w.no} AWARDS`, 72, 200);
    g.fillStyle = 'rgba(238,240,230,.7)'; g.font = '600 38px Archivo, sans-serif';
    g.fillText(`${groupName}, ${w.games} games`, 72, 262);
    const rows = [['Champion', a.champion?.name], ['Runner-up', a.runnerUp?.name], ['Orange Cap', a.orangeCap?.name], ['Purple Cap', a.purpleCap?.name],
      ['Mission master', a.missionMaster?.name], ['Steal of the season', a.steal?.name], ['Biggest buy', a.biggestBuy?.name], ['Ever-present', a.everPresent?.join(', ')]].filter((x) => x[1]);
    let y = 380;
    for (const [k, v] of rows) {
      g.fillStyle = k === 'Orange Cap' ? '#FF9F43' : k === 'Purple Cap' ? '#B9A6FF' : 'rgba(238,240,230,.75)';
      g.font = '500 40px Archivo, sans-serif'; g.fillText(k, 72, y);
      g.fillStyle = k === 'Champion' ? '#FFB627' : '#EEF0E6'; g.font = '800 44px Archivo, sans-serif';
      let t = v;
      while (g.measureText(t).width > 460 && t.length > 4) t = t.slice(0, -2) + '…';
      g.textAlign = 'right'; g.fillText(t, W - 72, y); g.textAlign = 'left';
      g.fillStyle = 'rgba(238,240,230,.12)'; g.fillRect(72, y + 30, W - 144, 2);
      y += 104;
    }
    g.fillStyle = 'rgba(238,240,230,.4)'; g.font = '600 30px Archivo, sans-serif'; g.fillText('Gavel · IPL auction with friends', 72, H - 60);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    const file = new File([blob], `Gavel season ${w.no} awards.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], text: `${groupName}: season ${w.no} awards 🏆` }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = file.name;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    toast('Season awards saved', true);
  }
  document.addEventListener('change', (e) => {
    const sel = e.target.closest('select[data-bpick]');
    if (!sel) return;
    const cur = (ui.boardTab || {})[sel.dataset.bpick] || {};
    ui.boardTab = { ...(ui.boardTab || {}), [sel.dataset.bpick]: { ...cur, mode: 'season', pick: sel.value } };
    renderStatsBox();
  });
  document.addEventListener('click', (e) => {
    const w = e.target.closest('[data-wrap]');
    if (!w || e.target.closest('#wrapRoot')) return;
    const [code, no] = w.dataset.wrap.split(':');
    openWrapped(code, Number(no));
  });

  // keep the phone screen on during live bidding
  let wakeLock = null;
  async function syncWakeLock() {
    const want = S?.status === 'auction' && document.visibilityState === 'visible';
    if (want && !wakeLock && navigator.wakeLock) {
      try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => (wakeLock = null));
      } catch { /* not allowed, ignore */ }
    } else if (!want && wakeLock) {
      wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  }
  document.addEventListener('visibilitychange', syncWakeLock);

  // ---------- per-game recap image ----------
  function crestImage(id, size) {
    if (!id || !window.GavelIcons?.crest) return Promise.resolve(null);
    const svg = GavelIcons.crest(id, size).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
    return new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => res(null);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }
  async function shareRecap() {
    const tot = S.gameTotals || [];
    if (!tot.length) return;
    const h = S.result?.highlights || {};
    const owner = (t) => S.teams.find((x) => x.code === t)?.owner;
    const who = (t) => owner(t)?.name || t;
    const W = 1080, H = 1350, X = 72;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    try { await document.fonts.load("800 80px 'Big Shoulders Display'"); } catch { /* fallback font */ }
    const fit = (t, max) => { let s2 = String(t); while (g.measureText(s2).width > max && s2.length > 4) s2 = s2.slice(0, -2) + '…'; return s2; };
    g.fillStyle = '#0B231B'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#FFB627'; g.font = "800 120px 'Big Shoulders Display', sans-serif";
    g.fillText(`GAME ${S.gameNo} RECAP`, X, 190);
    g.fillStyle = 'rgba(238,240,230,.7)'; g.font = '600 38px Archivo, sans-serif';
    const when = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    g.fillText(fit(`${S.groupName || `Room ${S.code}`}, ${when}`, W - 2 * X), X, 252);
    // champion
    const top = tot[0];
    const champs = tot.filter((x) => x.points === top.points);
    g.fillStyle = 'rgba(255,182,39,.10)'; g.fillRect(X, 300, W - 2 * X, 250);
    g.fillStyle = '#FFB627'; g.fillRect(X, 300, 8, 250);
    g.fillStyle = 'rgba(238,240,230,.75)'; g.font = '600 36px Archivo, sans-serif';
    g.fillText(`Game champion${champs.length > 1 ? 's (tied)' : ''}`, X + 44, 362);
    const champImg = await crestImage(S.crests?.[owner(top.team)?.userId], 150);
    let cx = X + 44;
    if (champImg) { g.drawImage(champImg, X + 40, 385, 140, 140); cx = X + 210; }
    g.fillStyle = '#FFB627'; g.font = "800 96px 'Big Shoulders Display', sans-serif";
    g.fillText(fit(champs.map((c) => who(c.team)).join(' & '), W - X - cx - 40), cx, 470);
    g.fillStyle = '#EEF0E6'; g.font = '700 38px Archivo, sans-serif';
    g.fillText(`${champs.map((c) => c.team).join(', ')} · ${pts(top.points)} points`, cx, 525);
    // 2nd and 3rd
    let y = 625;
    tot.filter((x) => x.points < top.points).slice(0, 2).forEach((t) => {
      const place = tot.findIndex((x) => x.points === t.points) + 1;
      g.fillStyle = 'rgba(238,240,230,.6)'; g.font = '700 40px Archivo, sans-serif'; g.fillText(ordinal(place), X, y);
      g.fillStyle = '#EEF0E6'; g.font = '800 42px Archivo, sans-serif'; g.fillText(fit(`${who(t.team)} (${t.team})`, 640), X + 120, y);
      g.textAlign = 'right'; g.fillText(`${pts(t.points)} pts`, W - X, y); g.textAlign = 'left';
      y += 70;
    });
    // highlights
    y = Math.max(y + 20, 780);
    const rows = [];
    if (h.steal) rows.push(['Steal of the night', '#7CE0A3', h.steal.player, `${fmt(h.steal.price)} to ${who(h.steal.team)}`]);
    if (h.war) rows.push(['Biggest bidding war', '#FF9F43', h.war.player, `${h.war.teams} teams${h.war.bids ? `, ${h.war.bids} bids` : ''}, ${who(h.war.team)} won at ${fmt(h.war.price)}`]);
    if (h.overpay) rows.push(['Worst overpay', '#FF7A7A', h.overpay.player, `${fmt(h.overpay.price)} by ${who(h.overpay.team)}`]);
    for (const [k, col, name, d] of rows) {
      g.fillStyle = col; g.font = '700 32px Archivo, sans-serif'; g.fillText(k, X, y);
      g.fillStyle = '#EEF0E6'; g.font = '800 44px Archivo, sans-serif'; g.fillText(fit(name, W - 2 * X), X, y + 52);
      g.fillStyle = 'rgba(238,240,230,.7)'; g.font = '500 32px Archivo, sans-serif'; g.fillText(fit(d, W - 2 * X), X, y + 94);
      y += 140;
    }
    // your finish
    const mine = S.me?.team ? tot.findIndex((x) => x.team === S.me.team) : -1;
    if (mine >= 0) {
      const place = tot.findIndex((x) => x.points === tot[mine].points) + 1;
      const yy = Math.max(y, H - 175);
      g.fillStyle = 'rgba(238,240,230,.12)'; g.fillRect(X, yy, W - 2 * X, 2);
      g.fillStyle = '#EEF0E6'; g.font = '700 36px Archivo, sans-serif';
      g.fillText(fit(`You, ${S.me.name} (${S.me.team}): ${ordinal(place)} of ${tot.length}, ${pts(tot[mine].points)} pts`, W - 2 * X), X, yy + 58);
    }
    g.fillStyle = 'rgba(238,240,230,.4)'; g.font = '600 30px Archivo, sans-serif'; g.fillText('Gavel · IPL auction with friends', X, H - 55);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    const file = new File([blob], `Gavel game ${S.gameNo} recap.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], text: `Game ${S.gameNo} recap: ${champs.map((c) => who(c.team)).join(' & ')} wins 👑` }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = file.name;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    toast('Game recap saved', true);
  }
  window.__gavelRecap = shareRecap;
  document.addEventListener('click', (e) => { if (e.target.closest('#shareRecap')) shareRecap(); });

  // ---------- warm-up: the free server naps when nobody's playing ----------
  // The saved copy of the page opens straight away; this covers the ~minute the server takes to wake.
  const warm = { el: null, t0: 0, raf: 0 };
  function showWarm() {
    if (warm.el) return;
    warm.t0 = Date.now();
    warm.el = document.createElement('div');
    warm.el.id = 'warmRoot';
    warm.el.innerHTML = `<div class="warm-box"><div class="warm-icon">${window.GavelIcons ? GavelIcons.svg('gavel') : '🔨'}</div>
      <div class="warm-t">Warming up the auction room…</div>
      <div class="warm-s">The free server naps when nobody's playing. It takes about a minute to wake up.</div>
      <div class="warm-bar"><i></i></div><div class="warm-n">0%</div></div>`;
    document.body.appendChild(warm.el);
    const bar = warm.el.querySelector('.warm-bar i'), num = warm.el.querySelector('.warm-n');
    const step = () => {
      // eases towards 95% over about 50 s; the last bit fills when the server answers
      const p = 95 * (1 - Math.exp(-(Date.now() - warm.t0) / 22000));
      bar.style.width = p.toFixed(1) + '%'; num.textContent = Math.floor(p) + '%';
      warm.raf = requestAnimationFrame(step);
    };
    step();
  }
  function hideWarm() {
    if (!warm.el) return;
    cancelAnimationFrame(warm.raf);
    const el = warm.el;
    warm.el = null;
    el.querySelector('.warm-bar i').style.width = '100%';
    el.querySelector('.warm-n').textContent = 'Ready';
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 350); }, 300);
  }
  (async () => {
    const slow = setTimeout(showWarm, 1200);
    let h = null;
    while (!h) {
      try {
        const r = await fetch('/api/health', { cache: 'no-store' });
        if (r.ok) h = await r.json();
      } catch { /* still waking */ }
      if (!h) await new Promise((res) => setTimeout(res, 2000));
    }
    clearTimeout(slow);
    // a newer version went live since this phone saved its copy: reload once to get it
    if (h.v && window.GAVEL_V && h.v !== window.GAVEL_V && sessionStorage.getItem('gavel_v_reload') !== h.v) {
      sessionStorage.setItem('gavel_v_reload', h.v);
      location.reload();
      return;
    }
    hideWarm();
  })();
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

  // ---------- boot ----------
  // keeps trying while the server wakes up
  (async () => {
    let meta = null;
    while (!meta) {
      try {
        const r = await fetch('/api/meta');
        if (r.ok) meta = await r.json();
      } catch { /* still waking */ }
      if (!meta) await new Promise((res) => setTimeout(res, 2000));
    }
    META = meta;
    for (const p of meta.players) P.set(p.id, p);
    for (const t of meta.teams) T.set(t.code, t);
    render();
  })();
})();
