// Gavel icon set: one line style for the whole game (24px grid, 2px round strokes, currentColor),
// drawn from the cricket ground: bats, balls, gloves, the pitch, the scoreboard.
// window.GavelIcons.svg(name, size) returns an <svg>; .fromEmoji maps the old UI emojis.
// The reaction bar (🔥 😂 💸 🤡 💬) keeps stock emojis on purpose, so they are not mapped here.
(function () {
  const P = {
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5.5a2.5 2.5 0 0 0 2.6 4"/><path d="M16 6h2.5a2.5 2.5 0 0 1-2.6 4"/><path d="M12 13v4"/><path d="M8.5 20h7"/><path d="M10 17h4"/>',
    oracle: '<circle cx="12" cy="10" r="6.5"/><path d="M9.5 8.2a3 3 0 0 1 2.5-1.7"/><path d="M7.5 15.5 6 20h12l-1.5-4.5"/>',
    mission: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="m3.5 7 8.5 6.5L20.5 7"/><circle cx="12" cy="15.6" r="1.4" fill="currentColor" stroke="none"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
    bolt: '<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
    starOn: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" fill="currentColor"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    bat: '<path d="M5.6 15.4 15 6a2.1 2.1 0 0 1 3 3l-9.4 9.4z"/><path d="m7 17-4 4"/>',
    allround: '<path d="M5.6 15.4 15 6a2.1 2.1 0 0 1 3 3l-9.4 9.4z"/><path d="m7 17-4 4"/><circle cx="18" cy="18" r="2.6"/>',
    pace: '<circle cx="15" cy="12" r="6"/><path d="M12.6 6.6c1.5 3.5 1.5 7.3 0 10.8"/><path d="M15.4 6c1.7 3.9 1.7 8.1 0 12"/><path d="M2.5 9.5h4M3.5 14.5h3"/>',
    spin: '<circle cx="11" cy="10" r="5.5"/><path d="M8.6 5c1.4 3.2 1.4 6.8 0 10"/><path d="M11.2 4.5c1.5 3.5 1.5 7.5 0 11"/><path d="M4 18.5a10 10 0 0 0 15.5-3"/><path d="M20 12.5v3.5h-3.5"/>',
    gloves: '<path d="M7.5 21v-6l-2.3-3.6a1.5 1.5 0 0 1 2.5-1.7L9 11.5V5a1.5 1.5 0 0 1 3 0v5.5V4a1.5 1.5 0 0 1 3 0v6.5V6a1.5 1.5 0 0 1 3 0v8.5A6.5 6.5 0 0 1 11.5 21z"/>',
    bot: '<rect x="4" y="8" width="16" height="11.5" rx="3"/><path d="M12 4.5V8"/><circle cx="12" cy="3.5" r="1"/><circle cx="9" cy="13" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="13" r="1.1" fill="currentColor" stroke="none"/><path d="M10 16.5h4"/>',
    block: '<circle cx="12" cy="12" r="9"/><path d="M7.5 12h9"/>',
    timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 10v3.5l2.5 1.5"/><path d="M10 2.5h4M12 2.5V6"/>',
    trade: '<path d="M4 8h14l-3.5-3.5"/><path d="M20 16H6l3.5 3.5"/>',
    loop: '<path d="M4.5 11a7.5 7.5 0 0 1 13-4.6"/><path d="M18 3v3.6h-3.6"/><path d="M19.5 13a7.5 7.5 0 0 1-13 4.6"/><path d="M6 21v-3.6h3.6"/>',
    shuffle: '<path d="M3 7h3c4.5 0 5.5 10 10 10h4"/><path d="m17 14 3 3-3 3"/><path d="M3 17h3c1.6 0 2.7-1.3 3.6-3"/><path d="M14.4 10c.9-1.7 2-3 3.6-3h2"/><path d="m17 4 3 3-3 3"/>',
    crown: '<path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 10.5H5z"/><path d="M5.5 21h13"/>',
    mystery: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .9-1 1.5v.7"/><path d="M12 17h.01"/>',
    skip: '<path d="M5 6l8 6-8 6z"/><path d="M17 6v12"/>',
    up: '<path d="M7 11v9H4v-9z"/><path d="M7 11l4-7c1.4 0 2.4 1.2 2.1 2.6L12.5 10H18a2 2 0 0 1 2 2.4l-1.2 5.8a2 2 0 0 1-2 1.8H7"/>',
    down: '<g transform="rotate(180 12 12)"><path d="M7 11v9H4v-9z"/><path d="M7 11l4-7c1.4 0 2.4 1.2 2.1 2.6L12.5 10H18a2 2 0 0 1 2 2.4l-1.2 5.8a2 2 0 0 1-2 1.8H7"/></g>',
    list: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9z"/><path d="M8.5 11h7M8.5 15h5"/>',
    balance: '<path d="M12 4v16M7.5 20h9M5 7h14"/><path d="m5 7-2.8 6a2.8 2.8 0 0 0 5.6 0z"/><path d="m19 7-2.8 6a2.8 2.8 0 0 0 5.6 0z"/>',
    warn: '<path d="M10.3 4.2 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 10v4M12 17.5h.01"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    play: '<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M6.5 12.5h4M8.5 10.5v4"/><circle cx="15.5" cy="11.5" r=".9" fill="currentColor" stroke="none"/><circle cx="17.5" cy="13.5" r=".9" fill="currentColor" stroke="none"/>',
    pause: '<path d="M8.5 5v14M15.5 5v14"/>',
    done: '<circle cx="12" cy="12" r="9"/><path d="m7.8 12.3 2.9 2.9 5.5-5.9"/>',
    gavel: '<rect x="12.5" y="3" width="5.5" height="11.5" rx="1.5" transform="rotate(-45 15.25 8.75)"/><path d="m12.8 11.2-8.3 8.3"/><path d="M13 21h8"/>',
    sparkle: '<path d="m11 3 1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z"/><path d="m18.5 15 .7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
    share: '<path d="M12 15V3.5M8 7.5l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
    medal: '<circle cx="12" cy="15.5" r="5.5"/><path d="M7.5 3l3 7.2M16.5 3l-3 7.2"/>',
    rivals: '<path d="M2.5 12h7.5"/><path d="m7 8.5 3.5 3.5L7 15.5"/><path d="M21.5 12H14"/><path d="M17 8.5 13.5 12l3.5 3.5"/>',
    pitch: '<path d="M9.2 3h5.6L18 21H6z"/><path d="M8.4 7.5h7.2M7 16.5h10"/>',
    hidden: '<path d="M3 3l18 18"/><path d="M10.6 6.1A9.6 9.6 0 0 1 12 6c5 0 9 6 9 6a16.5 16.5 0 0 1-2.6 3.3"/><path d="M6.6 6.6A16.6 16.6 0 0 0 3 12s4 6 9 6a9.4 9.4 0 0 0 4.4-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    box: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
    boxOn: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12.3 2.8 2.8L16.2 9"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4h11.5l-2.2 4 2.2 4H5"/>',
    stats: '<path d="M4 20h16"/><path d="M7 16V10M12 16V5M17 16v-4"/>',
  };
  const fromEmoji = {
    '🏆': 'trophy', '🔮': 'oracle', '🤫': 'mission', '🎯': 'target', '⚡': 'bolt', '★': 'starOn', '⭐': 'starOn', '☆': 'star',
    '✅': 'done', '✓': 'check', '✕': 'close', '❌': 'close', '🏏': 'bat', '🧤': 'gloves', '🌀': 'spin', '⚖️': 'balance', '⚖': 'balance',
    '🤖': 'bot', '⛔': 'block', '⏱': 'timer', '⏱️': 'timer', '🔁': 'loop', '🔀': 'shuffle', '👑': 'crown', '❓': 'mystery',
    '📊': 'stats', '⏭': 'skip', '⏭️': 'skip', '👍': 'up', '👎': 'down', '📋': 'list', '⚠️': 'warn', '⚠': 'warn', '🔗': 'link',
    '🎮': 'play', '⏸': 'pause', '⏸️': 'pause', '🤝': 'done', '🔨': 'gavel', '✨': 'sparkle', '🔒': 'lock', '📤': 'share',
    '🏅': 'medal', '⚔️': 'rivals', '⚔': 'rivals', '🌴': 'pitch', '🙈': 'hidden', '☐': 'box', '☑': 'boxOn', '🏴': 'flag',
    '🎉': 'sparkle', '🧮': 'balance', '🔄': 'loop',
  };
  // Group crests (original designs): [name, field colour, ink colour, mark]
  const CRESTS = {
    yorker: ['Yorker', '#1F6F4A', '#FFB627', '<path d="M54 78V44M62 78V44M70 78V44" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/><path d="M52 40h20" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><circle cx="40" cy="74" r="7" fill="currentColor"/><path d="M18 58 L32 70" stroke="currentColor" stroke-width="4" stroke-linecap="round" opacity=".5"/><path d="M20 66 L30 72" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity=".35"/>'],
    stumps: ['Stumps', '#7A2333', '#F3E9D2', '<path d="M38 76V40M50 76V40M62 76V40" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><path d="M36 36h12M52 36h12" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>'],
    seam: ['Seam', '#B5261E', '#FFF4E0', '<circle cx="50" cy="56" r="20" fill="none" stroke="currentColor" stroke-width="5"/><path d="M42 38c6 10 6 26 0 36M58 38c-6 10-6 26 0 36" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="3 3"/>'],
    googly: ['Googly', '#3B2A78', '#C9B8FF', '<circle cx="52" cy="58" r="11" fill="currentColor"/><path d="M28 60a24 24 0 1 1 30 23" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/><path d="M53 79l6 4-1 7" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>'],
    helmet: ['Helmet', '#123A5C', '#8FD3FF', '<path d="M30 60a20 20 0 0 1 40 0v4H30z" fill="currentColor"/><path d="M33 66h34M36 66v10M44 66v12M52 66v12M60 66v10M34 72h32" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>'],
    gloves: ['Gloves', '#0E5A55', '#9EF0D8', '<path d="M38 80V64l-5-8a3 3 0 0 1 5-3l4 5V42a3 3 0 0 1 6 0v12V38a3 3 0 0 1 6 0v16V41a3 3 0 0 1 6 0v22a14 14 0 0 1-14 17z" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>'],
    willow: ['Willow', '#5B3A1E', '#F2C97D', '<path d="M41 70 L62 34a5 5 0 0 1 8 5 L49 75z" fill="currentColor"/><path d="M44 72 L34 86" stroke="currentColor" stroke-width="6" stroke-linecap="round"/>'],
    sixer: ['Sixer', '#0B3D2E', '#7EE2AA', '<path d="M26 74a24 24 0 0 1 48 0" fill="none" stroke="currentColor" stroke-width="3.5" stroke-dasharray="5 4"/><text x="50" y="66" text-anchor="middle" font-family="Big Shoulders Display" font-weight="800" font-size="34" fill="currentColor">6</text><circle cx="68" cy="38" r="5" fill="currentColor"/>'],
    century: ['Century', '#1C1C1C', '#FFB627', '<text x="50" y="66" text-anchor="middle" font-family="Big Shoulders Display" font-weight="800" font-size="30" fill="currentColor">100</text><path d="M32 74h36" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/><path d="M50 30v8M42 34l3 5M58 34l-3 5" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>'],
    duck: ['Duck', '#2D4A1F', '#FFE07A', '<path d="M34 64c0-10 8-16 16-16 3-8 14-8 15 0 1 5-2 8-6 9 6 3 9 8 8 14H40c-4 0-6-3-6-7z" fill="currentColor"/><circle cx="58" cy="44" r="2" fill="#2D4A1F"/><path d="M65 46l7 1-6 3" fill="currentColor"/><text x="50" y="88" text-anchor="middle" font-family="Archivo" font-weight="800" font-size="9" fill="currentColor" opacity=".8">0</text>'],
  };
  const SHIELD = 'M50 6 L86 18 V48 C86 72 70 88 50 96 C30 88 14 72 14 48 V18 Z';
  function crest(id, size = 20) {
    const c = CRESTS[id];
    if (!c) return '';
    return `<svg class="crest" viewBox="0 0 100 100" width="${size}" height="${size}" style="color:${c[2]}" role="img" aria-label="${c[0]} crest"><path d="${SHIELD}" fill="${c[1]}"/><path d="${SHIELD}" fill="none" stroke="${c[2]}" stroke-opacity=".35" stroke-width="2"/>${c[3]}</svg>`;
  }
  function svg(name, size) {
    const body = P[name];
    if (!body) return '';
    const s = size ? ` width="${size}" height="${size}"` : '';
    return `<svg class="gi gi-${name}"${s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }
  // longest keys first, so a variation selector (⚠️) wins over the bare symbol (⚠)
  const keys = Object.keys(fromEmoji).sort((a, b) => b.length - a.length);
  const RE = new RegExp(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const SKIP = new Set(['OPTION', 'TEXTAREA', 'SCRIPT', 'STYLE', 'TITLE', 'INPUT', 'SELECT', 'svg', 'SVG']);
  // Swap mapped emojis in every text node under root for icons (attributes are left alone)
  function iconize(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        RE.lastIndex = 0;
        if (!RE.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
        const el = n.parentNode;
        if (!el || SKIP.has(el.nodeName) || el.closest?.('#reactBar,#reactFloat,.no-icons,svg')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const hits = [];
    while (walker.nextNode()) hits.push(walker.currentNode);
    for (const n of hits) {
      const tpl = document.createElement('template');
      const text = n.nodeValue;
      let out = '';
      let last = 0;
      RE.lastIndex = 0;
      let m;
      while ((m = RE.exec(text))) {
        out += esc(text.slice(last, m.index)) + svg(fromEmoji[m[0]]);
        last = m.index + m[0].length;
      }
      out += esc(text.slice(last));
      tpl.innerHTML = out;
      n.replaceWith(tpl.content);
    }
  }
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  window.GavelIcons = { svg, fromEmoji, iconize, names: Object.keys(P), crest, crestIds: Object.keys(CRESTS), crestName: (id) => CRESTS[id]?.[0] || '' };
})();
