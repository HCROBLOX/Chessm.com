// ==UserScript==
// @name         Chess.com Analysis + AutoPlay v10 FULL
// @namespace    local-stockfish-analysis
// @version      10.0.0
// @description  Stockfish chess.com: mobile/Via, opening book a-e, blunder mode, time management, stealth, glassmorphism, collapsible UI, panic switch.
// @match        https://*.chess.com/*
// @match        https://chess.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  /* ============================================================
   * CONFIG
   * ============================================================ */
  var GH_USER = 'HCROBLOX';
  var GH_REPO = 'Chessm.com';
  var GH_DIR  = '';
  var ENGINE_FILE = '';
  var TARGET_DEPTH = 18;
  var MIN_SHOW_DEPTH = 8;
  var CLASSIFY_DEPTH = 12;
  var LIVE_DEPTH = 14;
  var LIVE_FAST_DEPTH = 10;
  var LIVE_FAST_THRESHOLD = 30;
  var AUTO_STABLE_MS = 350;
  var AUTO_TIMEOUT_MS = 3500;
  var INFO_THROTTLE_MS = 100;
  var BOOK_FILES = ['a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv'];  // tự fetch tất cả tồn tại
  var BOOK_MAX_MOVES = 14;   // dùng book cho 14 nước đầu
  var BOOK_CACHE_DAYS = 7;

  /* ===== STEALTH ===== */
  var STEALTH = {
    hideScript: true, maskConsole: true, randomizeIds: true,
    maxMovesPerMin: 12, minDelayMs: 800, maxDelayMs: 3500,
    jitterPx: 4, jitterSteps: 3,
    detectCaptcha: true, detectWarning: true, detectDisconnect: true,
    maxConsecutiveFail: 3,
    autoOffAfterMin: 45, pauseOnHiddenMin: 5,
    panicKey: 'Escape', panicTripleTap: true
  };

  /* ===== BLUNDER MODE ===== */
  var WEAKNESS = {
    off:    { pickBest: 1.00, maxLoss: 0,   minDepth: 18 },
    mild:   { pickBest: 0.70, maxLoss: 50,  minDepth: 14 },
    normal: { pickBest: 0.50, maxLoss: 150, minDepth: 12 },
    weak:   { pickBest: 0.30, maxLoss: 400, minDepth: 10 }
  };

  var HAS_POINTER = typeof window.PointerEvent === 'function';
  var HAS_VIBRATE = typeof navigator.vibrate === 'function';
  var HAS_TOUCH = 'ontouchstart' in window;
  var IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  var IS_SMALL = window.innerWidth < 420;

  if (window.__sfLive10) return;
  window.__sfLive10 = true;

  /* ===== STEALTH: mask console ===== */
  var _origLog = console.log;
  if (STEALTH.maskConsole) {
    console.log = function () {};
    console.warn = function () {};
    console.info = function () {};
    console.debug = function () {};
  }

  /* ===== STEALTH: random IDs ===== */
  var SESSION_ID = Math.random().toString(36).slice(2, 8);
  function rid(base) { return STEALTH.randomizeIds ? (base + '-' + SESSION_ID) : base; }

  ['sfp','sffab','sfbub','sfbar','sfarrow','sftoast','sfdbg'].forEach(function (id) {
    var o = document.getElementById(id); if (o) o.remove();
  });

  var ON_CHESSCOM = /(^|\.)chess\.com$/i.test(location.hostname);
  function pageKind() {
    var p = location.pathname.toLowerCase();
    if (/\/analysis/.test(p)) return 'analysis';
    if (/\/play\/(computer|bot)/.test(p) || /\/vs-computer/.test(p)) return 'bot';
    if (/\/play\/online/.test(p) || /\/game\/live/.test(p) || /\/play\//.test(p)) return 'live';
    if (/\/puzzles?/.test(p)) return 'puzzle';
    if (/\/game\/daily/.test(p) || /\/daily/.test(p)) return 'daily';
    return 'other';
  }
  var isAnalysis = function () { return ON_CHESSCOM; };

  var dir = GH_DIR.replace(/^\/|\/$/g, '');
  var BASE = 'https://' + GH_USER + '.github.io/' + GH_REPO + '/' + (dir ? dir + '/' : '');
  var FALLBACK = [
    'stockfish-19-lite-single.js','stockfish-lite-19-single.js','stockfish-lite.js',
    'stockfish.js','stockfish-17.1-lite-single-03e3232.js','stockfish-nnue-16-single.js'
  ];
  var CHESSJS_CDNS = [
    'https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js',
    'https://cdn.jsdelivr.net/npm/chess.js@0.10.3/chess.min.js',
    'https://unpkg.com/chess.js@0.10.3/chess.min.js'
  ];
  var NS = 'http://www.w3.org/2000/svg';

  /* ============================================================
   * CONFIG PERSIST
   * ============================================================ */
  var DEF = {
    r: 8, b: 8, scale: IS_SMALL ? 0.85 : 1,
    theme: (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark',
    mpv: 3, arrows: true, min: IS_SMALL,
    heatmap: true, debug: false, autoFast: true,
    sound: false, vibrate: true, stealth: true,
    openingBook: true, bookRandom: 0.3,
    weakness: 'off',
    autoResign: true, autoDraw: false,
    antiRepetition: true,
    timeManage: true
  };
  var cfg = {};
  var k;
  for (k in DEF) if (DEF.hasOwnProperty(k)) cfg[k] = DEF[k];
  try {
    var saved = JSON.parse(localStorage.getItem('sf_cfg') || '{}');
    for (k in saved) if (saved.hasOwnProperty(k) && DEF.hasOwnProperty(k)) cfg[k] = saved[k];
  } catch (e) {}
  function save() { try { localStorage.setItem('sf_cfg', JSON.stringify(cfg)); } catch (e) {} }

  /* ============================================================
   * CSS — glassmorphism + collapsible + mobile
   * ============================================================ */
  var css = document.createElement('style');
  css.textContent = [
    '[data-sfx]{position:fixed;z-index:2147483000;font-family:system-ui,-apple-system,sans-serif;touch-action:none;-webkit-tap-highlight-color:transparent}',
    '[data-sfx-panel]{background:rgba(11,27,58,.88);backdrop-filter:blur(20px) saturate(180%);-webkit-backdrop-filter:blur(20px) saturate(180%);color:#e6efff;border:1px solid rgba(255,255,255,.15);border-radius:14px;box-shadow:0 8px 32px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.1);overflow:hidden;max-width:calc(100vw - 8px);max-height:calc(100vh - 8px);overflow-y:auto;-webkit-overflow-scrolling:touch;display:none}',
    '[data-sfx-panel].sfd{--bg:#0b1b3a;--card:#12285a;--tx:#e6efff;--mu:#8fb0e8;--ac:#3b82f6;--ac2:#60a5fa;--bd:#1e3a8a;--red:#dc2626;--green:#16a34a;--gold:#eab308}',
    '[data-sfx-panel].sfl{--bg:#eaf2ff;--card:#ffffff;--tx:#0b1b3a;--mu:#4b6aa8;--ac:#2563eb;--ac2:#3b82f6;--bd:#bcd3ff;--red:#dc2626;--green:#16a34a;--gold:#ca8a04;background:rgba(234,242,255,.88);color:#0b1b3a;border:1px solid rgba(37,99,235,.2)}',
    '#sfz{width:320px;max-width:calc(100vw - 16px);zoom:var(--z,1);transform-origin:bottom right}',
    '[data-sfx-head]{display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:linear-gradient(135deg,var(--ac),var(--ac2));color:#fff;cursor:grab;min-height:38px;user-select:none}',
    '[data-sfx-head] b{font-size:13px;white-space:nowrap}',
    '.sfhb{display:flex;gap:3px}',
    '[data-sfx-panel] button{background:var(--card);color:var(--tx);border:1px solid var(--bd);border-radius:9px;min-height:38px;padding:6px 4px;font-size:12px;cursor:pointer;font-family:inherit;line-height:1.15;word-break:break-word;-webkit-appearance:none;transition:background .15s}',
    '[data-sfx-panel] button:active{background:var(--ac);color:#fff}',
    '[data-sfx-panel] button.on{background:var(--ac);color:#fff}',
    '[data-sfx-panel] button.danger{background:var(--red);color:#fff;border-color:var(--red)}',
    '[data-sfx-panel] button.danger.on{background:var(--green);border-color:var(--green)}',
    '[data-sfx-head] button{min-height:32px;min-width:32px;padding:0;background:rgba(255,255,255,.15);color:#fff;border:0;border-radius:8px;font-size:14px;font-weight:700}',
    '#sfbody{padding:8px}',
    '.sfrow{display:flex;align-items:center;gap:8px}',
    '#sfs{font-size:26px;font-weight:800;transition:color .25s;line-height:1}',
    '#sflab{font-size:11px;color:var(--mu);flex:1}',
    '#sfspin{width:14px;height:14px;border:3px solid var(--bd);border-top-color:var(--ac2);border-radius:50%;opacity:0;flex-shrink:0}',
    '#sfspin.on{opacity:1;animation:sfr .8s linear infinite}@keyframes sfr{to{transform:rotate(360deg)}}',
    '#sfbest{margin:5px 0;font-size:15px;font-weight:700;color:var(--ac2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '#sfquality{font-size:11px;color:var(--mu);margin:3px 0;display:flex;gap:8px;flex-wrap:wrap}',
    '#sfquality span{font-weight:700}',
    '.sfln{display:flex;justify-content:space-between;padding:5px 8px;margin:2px 0;background:var(--card);border-radius:7px;font-size:12px;border-left:3px solid var(--ac)}',
    '.sfln:nth-child(2){border-left-color:rgba(96,165,250,.6)}.sfln:nth-child(3){border-left-color:rgba(147,197,253,.4)}',
    '#sfpv{display:flex;flex-wrap:wrap;gap:3px;margin:5px 0}',
    '#sfpv span{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:2px 7px;font-size:11px}',
    '#sfg{width:100%;height:40px;background:var(--card);border-radius:7px;display:block;margin:5px 0}',
    '#sfi{color:var(--mu);font-size:10px;min-height:13px;word-break:break-word;line-height:1.3}',
    '.sfgrid{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:6px}',
    '.sfgrid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;margin-top:4px}',
    '#sfapinfo{font-size:10px;color:var(--mu);margin-top:3px;min-height:13px;text-align:center;line-height:1.3}',
    '[data-sfx-bub]{width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#2563eb,#60a5fa);color:#fff;font-weight:800;font-size:12px;display:none;align-items:center;justify-content:center;box-shadow:0 4px 16px rgba(0,0,0,.5);border:2px solid rgba(255,255,255,.4);cursor:pointer}',
    '[data-sfx-fab]{width:52px;height:52px;border-radius:50%;background:linear-gradient(135deg,#2563eb,#60a5fa);color:#fff;font-weight:800;font-size:16px;display:none;align-items:center;justify-content:center;box-shadow:0 4px 20px rgba(0,0,0,.6);border:2px solid rgba(255,255,255,.5);cursor:pointer;z-index:2147483001}',
    '[data-sfx-bar]{position:fixed;z-index:2147482990;width:9px;border-radius:5px;background:#0f1d3d;overflow:hidden;pointer-events:none;display:none;box-shadow:0 0 0 1px rgba(255,255,255,.25)}',
    '[data-sfx-barw]{position:absolute;left:0;right:0;background:#f1f5f9;transition:height .35s ease}',
    '@keyframes sfin{from{opacity:0}to{opacity:1}}[data-sfx-arr] g{animation:sfin .25s}',
    '[data-sfx-toast]{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483100;background:#1d4ed8;color:#fff;font:13px/1.4 system-ui,sans-serif;padding:10px 16px;border-radius:20px;box-shadow:0 4px 16px rgba(0,0,0,.5);animation:sfin .2s;max-width:calc(100vw - 32px);text-align:center;pointer-events:none}',
    '[data-sfx-dbg]{position:fixed;z-index:2147482995;left:4px;bottom:4px;background:rgba(11,27,58,.94);color:#e6efff;font:10px/1.35 ui-monospace,monospace;padding:7px 9px;border-radius:7px;max-width:calc(100vw - 8px);display:none;white-space:pre-wrap;word-break:break-all;box-shadow:0 4px 16px rgba(0,0,0,.5);pointer-events:none}',
    '[data-sfx-dbg] b{color:#60a5fa}',
    'details summary{cursor:pointer;padding:6px 8px;color:var(--mu);font-size:11px;user-select:none;font-weight:600;list-style:none;display:flex;align-items:center;gap:6px;border-top:1px solid var(--bd);margin-top:6px}',
    'details summary::-webkit-details-marker{display:none}',
    'details summary::before{content:"▸";display:inline-block;transition:transform .2s;font-size:14px}',
    'details[open] summary::before{transform:rotate(90deg)}',
    'details[open] summary{color:var(--ac2)}',
    '@media (max-width:520px){#sfz{width:min(calc(100vw - 12px),360px)}[data-sfx-panel] button{min-height:44px;font-size:13px}[data-sfx-head] button{min-height:36px;min-width:36px}#sfs{font-size:28px}}',
    '@media (max-height:500px){#sfbody{padding:6px}#sfbest{margin:3px 0;font-size:14px}#sfg{height:30px}}',
    '[data-sfx-panel]{bottom:calc(8px + env(safe-area-inset-bottom,0px))!important}',
    '#sfbody{-webkit-overflow-scrolling:touch}'
  ].join('\n');
  document.head.appendChild(css);

  /* ============================================================
   * UI DOM
   * ============================================================ */
  var panel = document.createElement('div');
  panel.setAttribute('data-sfx', '');
  panel.setAttribute('data-sfx-panel', '');
  panel.innerHTML =
    '<div id="sfz">' +
      '<div data-sfx-head>' +
        '<b>♞ Stockfish v10</b>' +
        '<span class="sfhb">' +
          '<button data-act="zoom-out">−</button>' +
          '<button data-act="zoom-in">+</button>' +
          '<button data-act="theme">◐</button>' +
          '<button data-act="min">—</button>' +
          '<button data-act="close">✕</button>' +
        '</span>' +
      '</div>' +
      '<div id="sfbody">' +
        '<div class="sfrow"><div id="sfs">0.00</div><div id="sflab">Cân bằng</div><div id="sfspin"></div></div>' +
        '<div id="sfbest">Nước tốt nhất: …</div>' +
        '<div id="sfquality"></div>' +
        '<div id="sflines"></div>' +
        '<div id="sfpv"></div>' +
        '<svg id="sfg" viewBox="0 0 200 40" preserveAspectRatio="none"></svg>' +
        '<div id="sfi">Đang tải…</div>' +
        '<details open><summary>⚙ Điều khiển</summary>' +
        '<div class="sfgrid">' +
          '<button data-act="follow">Theo bàn: Bật</button>' +
          '<button data-act="turn">Lượt: Tự động</button>' +
          '<button data-act="mpv">Dòng: 3</button>' +
          '<button data-act="arrows">Mũi tên: Bật</button>' +
        '</div>' +
        '<div class="sfgrid3">' +
          '<button data-act="heatmap">Heatmap</button>' +
          '<button data-act="debug">Debug</button>' +
          '<button data-act="reset">Reset</button>' +
        '</div>' +
        '</details>' +
        '<details open><summary>🎯 Auto-play</summary>' +
        '<div class="sfgrid3">' +
          '<button data-act="auto" class="danger">Auto: Tắt</button>' +
          '<button data-act="automode">Mạnh</button>' +
          '<button data-act="autodepth">D18</button>' +
        '</div>' +
        '<div class="sfgrid3">' +
          '<button data-act="weakness">Yếu: Tắt</button>' +
          '<button data-act="book">📖 Book</button>' +
          '<button data-act="resetbook">↻ Book</button>' +
        '</div>' +
        '<div class="sfgrid3">' +
          '<button data-act="autoresign">Resign</button>' +
          '<button data-act="timemanage">Time</button>' +
          '<button data-act="antirep">Anti-rep</button>' +
        '</div>' +
        '<div id="sfapinfo"></div>' +
        '</details>' +
        '<details><summary>🛡 Bảo mật</summary>' +
        '<div class="sfgrid3">' +
          '<button data-act="stealth">Stealth</button>' +
          '<button data-act="panic" class="danger">PANIC</button>' +
          '<button data-act="session">Reset sess</button>' +
        '</div>' +
        '</details>' +
      '</div>' +
    '</div>';

  var fab = document.createElement('div');
  fab.setAttribute('data-sfx', '');
  fab.setAttribute('data-sfx-fab', '');
  fab.textContent = '♞';

  var bub = document.createElement('div');
  bub.setAttribute('data-sfx', '');
  bub.setAttribute('data-sfx-bub', '');
  bub.textContent = '0.0';

  var bar = document.createElement('div');
  bar.setAttribute('data-sfx', '');
  bar.setAttribute('data-sfx-bar', '');
  bar.innerHTML = '<div data-sfx-barw></div>';

  var dbg = document.createElement('div');
  dbg.setAttribute('data-sfx', '');
  dbg.setAttribute('data-sfx-dbg', '');

  var arrowSvg = document.createElementNS(NS, 'svg');
  arrowSvg.setAttribute('data-sfx', '');
  arrowSvg.setAttribute('data-sfx-arr', '');
  arrowSvg.style.cssText = 'position:fixed;pointer-events:none;z-index:2147482980;display:none';

  document.body.appendChild(panel);
  document.body.appendChild(fab);
  document.body.appendChild(bub);
  document.body.appendChild(bar);
  document.body.appendChild(dbg);
  document.body.appendChild(arrowSvg);

  function $(id) { return panel.querySelector('#' + id); }
  function say(t) { var e = $('sfi'); if (e) e.textContent = t; }

  var toastTimer = null;
  function toast(t, ms) {
    var o = document.querySelector('[data-sfx-toast]');
    if (o) o.remove();
    var d = document.createElement('div');
    d.setAttribute('data-sfx', '');
    d.setAttribute('data-sfx-toast', '');
    d.textContent = t;
    document.body.appendChild(d);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { d.remove(); }, ms || 3500);
  }

  /* ============================================================
   * STATE
   * ============================================================ */
  var follow = true, turnPref = 'auto', lastFen = '', jobToken = 0;
  var closed = false, wasOn = false, booted = false;
  var worker = null, ready = false, active = null, pending = [];
  var mpvApplied = 0, ENGINE_JS = '', ENGINE_WASM = '', ENGINE_NAME = '';
  var arrowLines = [], badge = null, lastKey = '', prevFen = '', hist = [];
  var barPct = 50, classified = '', lastFenSource = '';
  var cache = new Map();
  var lastInfoTime = 0, lastOverlayRaf = 0;
  var lastBoardRead = 0, cachedBoard = null, cachedBoardTime = 0;
  var lastEval = null;

  var autoPlay = 'off', autoPlayDepth = 18, autoPlayBusy = false;
  var autoPlayLastFen = '', autoPlayTimer = null, autoPlayFailCount = 0;
  var autoPlayStartedAt = 0, autoPlayHistory = [], hiddenSince = 0;

  var circuit = { tripped: false, reason: '', failStreak: 0, lastCheck: 0 };
  var panicTaps = [];

  // Opening book
  var openingBook = null;
  var openingBookReady = false;
  var openingBookLoading = false;

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function rnd(min, max) { return min + Math.random() * (max - min); }
  function rndInt(min, max) { return Math.floor(rnd(min, max + 1)); }

  /* ============================================================
   * OPENING BOOK
   * ============================================================ */
  function pgnToMoves(pgn) {
    return pgn
      .replace(/\d+\.\.\./g, '')
      .replace(/\d+\./g, '')
      .replace(/[!?+#]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter(function (m) { return m && !/^\d+$/.test(m); });
  }

  function fenKey(fen) {
    return fen.split(' ').slice(0, 4).join(' ');
  }

  function parseBookText(tsvText) {
    var lines = tsvText.split('\n');
    var book = {};
    var lineCount = 0, parsedCount = 0, errorCount = 0;
    for (var i = 1; i < lines.length; i++) {
      var parts = lines[i].split('\t');
      if (parts.length < 3) continue;
      lineCount++;
      var moves = pgnToMoves(parts[2]);
      if (moves.length < 2) continue;
      var chess = new Chess();
      var parsed = 0;
      for (var j = 0; j < Math.min(moves.length, BOOK_MAX_MOVES + 2); j++) {
        var fenBefore = chess.fen();
        var m;
        try { m = chess.move(moves[j]); } catch (e) { m = null; }
        if (!m) break;
        parsed++;
        var key = fenKey(fenBefore);
        if (!book[key]) book[key] = {};
        var uci = m.from + m.to + (m.promotion || '');
        book[key][uci] = (book[key][uci] || 0) + 1;
      }
      if (parsed === moves.length) parsedCount++;
      else errorCount++;
    }
    // Convert → array sorted
    var out = {};
    for (var fen in book) {
      if (!book.hasOwnProperty(fen)) continue;
      var arr = [];
      for (var uci in book[fen]) {
        if (book[fen].hasOwnProperty(uci)) {
          arr.push({ uci: uci, weight: book[fen][uci] });
        }
      }
      arr.sort(function (a, b) { return b.weight - a.weight; });
      out[fen] = arr;
    }
    return out;
  }

  function mergeBook(target, src) {
    for (var fen in src) {
      if (!src.hasOwnProperty(fen)) continue;
      if (!target[fen]) { target[fen] = src[fen]; continue; }
      // Merge uci
      var map = {};
      target[fen].forEach(function (x) { map[x.uci] = x.weight; });
      src[fen].forEach(function (x) {
        map[x.uci] = (map[x.uci] || 0) + x.weight;
      });
      var arr = [];
      for (var uci in map) if (map.hasOwnProperty(uci)) arr.push({ uci: uci, weight: map[uci] });
      arr.sort(function (a, b) { return b.weight - a.weight; });
      target[fen] = arr;
    }
  }

  function loadOpeningBook(force) {
    if (openingBookLoading) return Promise.resolve();
    if (openingBookReady && !force) return Promise.resolve();
    openingBookLoading = true;

    // Cache
    var cacheKey = 'sf_book_v10';
    var cacheTime = 'sf_book_time_v10';
    if (!force) {
      try {
        var saved = localStorage.getItem(cacheKey);
        var savedTime = +localStorage.getItem(cacheTime);
        if (saved && savedTime && Date.now() - savedTime < BOOK_CACHE_DAYS * 86400000) {
          openingBook = JSON.parse(saved);
          openingBookReady = true;
          openingBookLoading = false;
          say('📖 Book: ' + Object.keys(openingBook).length + ' thế cờ (cache)');
          return Promise.resolve();
        }
      } catch (e) {}
    }

    // Fetch all books in parallel
    say('📖 Đang tải opening book a-e…');
    var promises = BOOK_FILES.map(function (file) {
      return fetch(BASE + file)
        .then(function (r) { return r.ok ? r.text() : null; })
        .catch(function () { return null; });
    });

    return Promise.all(promises).then(function (texts) {
      var merged = {};
      var loadedFiles = [];
      for (var i = 0; i < texts.length; i++) {
        if (!texts[i]) continue;
        try {
          var book = parseBookText(texts[i]);
          mergeBook(merged, book);
          loadedFiles.push(BOOK_FILES[i]);
        } catch (e) {}
      }
      if (!Object.keys(merged).length) throw new Error('Không đọc được book nào');
      openingBook = merged;
      openingBookReady = true;
      openingBookLoading = false;
      try {
        localStorage.setItem(cacheKey, JSON.stringify(openingBook));
        localStorage.setItem(cacheTime, String(Date.now()));
      } catch (e) {
        try {
          localStorage.removeItem(cacheKey);
          localStorage.removeItem('sf_hist');
          localStorage.setItem(cacheKey, JSON.stringify(openingBook));
          localStorage.setItem(cacheTime, String(Date.now()));
        } catch (e2) {}
      }
      say('📖 Book: ' + Object.keys(openingBook).length + ' thế cờ (' + loadedFiles.join(',') + ')');
      toast('📖 Opening book: ' + Object.keys(openingBook).length + ' thế cờ', 3000);
    }).catch(function (e) {
      openingBookReady = false;
      openingBookLoading = false;
      say('📖 Book lỗi: ' + e.message);
    });
  }

  function getBookMove(fen) {
    if (!cfg.openingBook || !openingBookReady || !openingBook) return null;
    var parts = fen.split(' ');
    var fullmove = parseInt(parts[5] || '1', 10);
    if (fullmove > BOOK_MAX_MOVES) return null;
    var key = fenKey(fen);
    var candidates = openingBook[key];
    if (!candidates || !candidates.length) return null;
    if (Math.random() < cfg.bookRandom && candidates.length > 1) {
      var others = candidates.slice(1);
      return others[Math.floor(Math.random() * others.length)].uci;
    }
    return candidates[0].uci;
  }

  /* ============================================================
   * CIRCUIT BREAKER
   * ============================================================ */
  function checkCircuitBreaker() {
    if (!STEALTH.detectCaptcha && !STEALTH.detectWarning && !STEALTH.detectDisconnect) return false;
    var now = Date.now();
    if (now - circuit.lastCheck < 1000) return circuit.tripped;
    circuit.lastCheck = now;
    if (STEALTH.detectCaptcha) {
      var cap = document.querySelector(
        '.captcha, [class*="captcha"], iframe[src*="captcha"], iframe[src*="hcaptcha"], iframe[src*="recaptcha"]'
      );
      if (cap) return tripCircuit('Phát hiện captcha');
    }
    if (STEALTH.detectWarning) {
      var warn = document.querySelector(
        '.warning-banner, .fair-play-warning, [class*="fair-play"], [class*="anti-cheat"], [class*="violation"]'
      );
      if (warn) return tripCircuit('Phát hiện cảnh báo');
    }
    if (STEALTH.detectDisconnect) {
      var disc = document.querySelector(
        '.disconnect, .connection-lost, [class*="offline"], [class*="reconnect"]'
      );
      if (disc) return tripCircuit('Mất kết nối');
    }
    return false;
  }

  function tripCircuit(reason) {
    if (circuit.tripped) return true;
    circuit.tripped = true;
    circuit.reason = reason;
    if (autoPlay !== 'off') { setAutoPlay('off'); toast('⛔ ' + reason, 6000); }
    if (HAS_VIBRATE && cfg.vibrate) { try { navigator.vibrate([100, 50, 100, 50, 100]); } catch (e) {} }
    return true;
  }

  function resetCircuit() {
    circuit.tripped = false;
    circuit.reason = '';
    circuit.failStreak = 0;
  }

  /* ============================================================
   * RATE LIMIT + SESSION GUARD
   * ============================================================ */
  function rateLimitOk() {
    if (autoPlay === 'off') return true;
    var now = Date.now();
    autoPlayHistory = autoPlayHistory.filter(function (t) { return now - t < 60000; });
    if (autoPlayHistory.length >= STEALTH.maxMovesPerMin) {
      toast('Rate limit: ' + STEALTH.maxMovesPerMin + ' nước/phút', 3000);
      return false;
    }
    if (autoPlayHistory.length) {
      var last = autoPlayHistory[autoPlayHistory.length - 1];
      if (now - last < STEALTH.minDelayMs) return false;
    }
    return true;
  }
  function recordMove() { autoPlayHistory.push(Date.now()); }

  function sessionGuardOk() {
    if (autoPlay === 'off') return true;
    var now = Date.now();
    if (autoPlayStartedAt && now - autoPlayStartedAt > STEALTH.autoOffAfterMin * 60000) {
      tripCircuit('Auto chạy quá ' + STEALTH.autoOffAfterMin + ' phút');
      return false;
    }
    if (document.hidden && hiddenSince && now - hiddenSince > STEALTH.pauseOnHiddenMin * 60000) {
      tripCircuit('Tab ẩn quá lâu');
      return false;
    }
    return true;
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) hiddenSince = Date.now();
    else hiddenSince = 0;
  });

  /* ============================================================
   * PANIC
   * ============================================================ */
  function panic() {
    setAutoPlay('off');
    stopEngine();
    cfg.min = true;
    save();
    applyCfg();
    resetCircuit();
    panel.style.display = 'none';
    fab.style.display = 'none';
    bub.style.display = 'none';
    bar.style.display = 'none';
    arrowSvg.style.display = 'none';
    dbg.style.display = 'none';
    toast('🛑 PANIC — Alt+Shift+Z để khôi phục', 6000);
    if (HAS_VIBRATE) { try { navigator.vibrate([200, 100, 200]); } catch (e) {} }
  }

  addEventListener('keydown', function (e) {
    if (e.key === STEALTH.panicKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (autoPlay !== 'off') { e.preventDefault(); panic(); }
      return;
    }
    if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      closed = false; cfg.min = false; save(); applyCfg();
      toast('Đã khôi phục', 2000);
      return;
    }
    if (!e.altKey) return;
    var kk = e.key.toLowerCase();
    if (kk === 's') {
      e.preventDefault();
      if (!isAnalysis()) return;
      if (!closed && !cfg.min) cfg.min = true; else { cfg.min = false; closed = false; }
      save(); applyCfg();
    } else if (kk === 'r') {
      e.preventDefault(); cache.clear(); lastFen = '';
      toast('Đã xóa cache', 1500);
    } else if (kk === 'f') {
      e.preventDefault(); setFollow(!follow);
    } else if (kk === 'x') {
      e.preventDefault();
      if (autoPlay !== 'off') { setAutoPlay('off'); toast('Dừng auto', 2000); }
    }
  });

  if (STEALTH.panicTripleTap) {
    fab.addEventListener('click', function () {
      var now = Date.now();
      panicTaps = panicTaps.filter(function (t) { return now - t < 1200; });
      panicTaps.push(now);
      if (panicTaps.length >= 3) { panicTaps = []; panic(); }
    });
  }

  /* ============================================================
   * APPLY CONFIG
   * ============================================================ */
  function applyCfg() {
    panel.className = cfg.theme === 'light' ? 'sfl' : 'sfd';
    panel.querySelector('#sfz').style.setProperty('--z', cfg.scale);
    function setBtn(act, text, on) {
      var b = panel.querySelector('[data-act="' + act + '"]');
      if (b) { if (text !== null) b.textContent = text; b.classList.toggle('on', !!on); }
    }
    setBtn('mpv', 'Dòng: ' + cfg.mpv);
    setBtn('arrows', 'Mũi tên: ' + (cfg.arrows ? 'Bật' : 'Tắt'), cfg.arrows);
    setBtn('heatmap', 'Heatmap', cfg.heatmap);
    setBtn('debug', 'Debug', cfg.debug);
    setBtn('stealth', 'Stealth', cfg.stealth);
    setBtn('book', '📖 Book', cfg.openingBook);
    setBtn('autoresign', 'Resign', cfg.autoResign);
    setBtn('timemanage', 'Time', cfg.timeManage);
    setBtn('antirep', 'Anti-rep', cfg.antiRepetition);
    setBtn('weakness', 'Yếu: ' + ({ off: 'Tắt', mild: 'Nhẹ', normal: 'Vừa', weak: 'Yếu' })[cfg.weakness], cfg.weakness !== 'off');
    setBtn('autodepth', 'D' + autoPlayDepth);
    dbg.style.display = cfg.debug ? 'block' : 'none';
    setPos(cfg.r, cfg.b);
    visibility();
  }
  function setPos(r, b) {
    panel.style.right = r + 'px';
    panel.style.bottom = b + 'px';
    bub.style.right = r + 'px';
    bub.style.bottom = b + 'px';
    fab.style.right = r + 'px';
    fab.style.bottom = b + 'px';
  }
  function visibility() {
    var on = isAnalysis() && !closed;
    if (!on) {
      panel.style.display = 'none';
      bub.style.display = 'none';
      fab.style.display = 'none';
      return;
    }
    if (cfg.min) {
      panel.style.display = 'none';
      if (IS_SMALL || HAS_TOUCH) { fab.style.display = 'flex'; bub.style.display = 'none'; }
      else { bub.style.display = 'flex'; fab.style.display = 'none'; }
    } else {
      panel.style.display = 'block';
      bub.style.display = 'none';
      fab.style.display = 'none';
    }
  }

  /* ============================================================
   * BUTTON HANDLERS
   * ============================================================ */
  panel.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-act]');
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    switch (act) {
      case 'zoom-out': cfg.scale = Math.max(.6, +(cfg.scale - .1).toFixed(2)); save(); applyCfg(); break;
      case 'zoom-in': cfg.scale = Math.min(1.5, +(cfg.scale + .1).toFixed(2)); save(); applyCfg(); break;
      case 'theme': cfg.theme = cfg.theme === 'dark' ? 'light' : 'dark'; save(); applyCfg(); break;
      case 'min': cfg.min = true; save(); applyCfg(); break;
      case 'close': closed = true; setFollow(false); stopAutoPlay(); visibility(); break;
      case 'follow': setFollow(!follow); break;
      case 'turn':
        turnPref = turnPref === 'auto' ? 'w' : turnPref === 'w' ? 'b' : 'auto';
        lastFen = '';
        btn.textContent = 'Lượt: ' + (turnPref === 'auto' ? 'Tự động' : turnPref === 'w' ? 'Trắng' : 'Đen');
        break;
      case 'mpv': cfg.mpv = cfg.mpv % 3 + 1; save(); applyCfg(); lastFen = ''; break;
      case 'arrows': cfg.arrows = !cfg.arrows; save(); applyCfg(); lastKey = ''; break;
      case 'heatmap': cfg.heatmap = !cfg.heatmap; save(); applyCfg(); lastKey = ''; break;
      case 'debug': cfg.debug = !cfg.debug; save(); applyCfg(); updateDebug(); break;
      case 'reset': cache.clear(); lastFen = ''; toast('Đã xóa cache', 2000); break;
      case 'weakness':
        var wk = ['off', 'mild', 'normal', 'weak'];
        var nextW = wk[(wk.indexOf(cfg.weakness) + 1) % wk.length];
        cfg.weakness = nextW; save(); applyCfg();
        toast('Độ yếu: ' + ({ off: 'Tắt', mild: 'Nhẹ', normal: 'Vừa', weak: 'Yếu' })[nextW], 2000);
        break;
      case 'book':
        cfg.openingBook = !cfg.openingBook; save(); applyCfg();
        if (cfg.openingBook && !openingBookReady) loadOpeningBook();
        break;
      case 'resetbook':
        try {
          localStorage.removeItem('sf_book_v10');
          localStorage.removeItem('sf_book_time_v10');
        } catch (e) {}
        openingBook = null; openingBookReady = false;
        toast('Đang tải lại book…', 2000);
        loadOpeningBook(true);
        break;
      case 'autoresign': cfg.autoResign = !cfg.autoResign; save(); applyCfg(); break;
      case 'timemanage': cfg.timeManage = !cfg.timeManage; save(); applyCfg(); break;
      case 'antirep': cfg.antiRepetition = !cfg.antiRepetition; save(); applyCfg(); break;
      case 'auto':
        var order = ['off', 'best', 'human', 'once'];
        var next = order[(order.indexOf(autoPlay) + 1) % order.length];
        if (next !== 'off' && next !== 'once') {
          if (!confirm('⚠️ Auto vi phạm ToS chess.com, có thể bị khóa.\nChỉ dùng analysis/bot/test. Tiếp tục?')) return;
        }
        setAutoPlay(next);
        break;
      case 'automode':
        var cur = autoPlay === 'human' ? 'human' : 'best';
        var nxt = cur === 'human' ? 'best' : 'human';
        if (autoPlay !== 'off') setAutoPlay(nxt);
        btn.textContent = nxt === 'human' ? 'Người' : 'Mạnh';
        break;
      case 'autodepth':
        var opts = [10, 12, 14, 16, 18, 20, 22];
        var i = opts.indexOf(autoPlayDepth);
        autoPlayDepth = opts[(i + 1) % opts.length];
        btn.textContent = 'D' + autoPlayDepth;
        break;
      case 'stealth': cfg.stealth = !cfg.stealth; save(); applyCfg(); break;
      case 'panic': panic(); break;
      case 'session':
        resetCircuit(); autoPlayStartedAt = 0; autoPlayHistory = [];
        toast('Đã reset session', 2000);
        break;
    }
  });

  function setFollow(on) {
    follow = on; lastFen = ''; jobToken++;
    var b = panel.querySelector('[data-act="follow"]');
    if (b) { b.textContent = 'Theo bàn: ' + (on ? 'Bật' : 'Tắt'); b.classList.toggle('on', on); }
    if (!on) {
      arrowLines = []; badge = null; lastKey = '';
      stopEngine(); hideOverlay(); stopAutoPlay();
    }
  }

  /* ============================================================
   * DRAG
   * ============================================================ */
  function makeDraggable(el, handle, onTap) {
    var sx = 0, sy = 0, sr = 0, sb = 0, moved = false, down = false, pid = null;
    function start(x, y) { down = true; moved = false; sx = x; sy = y; sr = cfg.r; sb = cfg.b; }
    function move(x, y) {
      if (!down) return;
      var dx = x - sx, dy = y - sy;
      if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
      if (!moved) return;
      var nr = Math.max(0, Math.min(window.innerWidth - 48, sr - dx));
      var nb = Math.max(0, Math.min(window.innerHeight - 48, sb - dy));
      cfg.r = nr; cfg.b = nb; setPos(nr, nb);
    }
    function end() {
      if (!down) return;
      down = false;
      if (moved) save(); else if (onTap) onTap();
    }
    if (HAS_POINTER) {
      handle.addEventListener('pointerdown', function (e) {
        if (e.target.tagName === 'BUTTON') return;
        pid = e.pointerId;
        try { handle.setPointerCapture(pid); } catch (x) {}
        start(e.clientX, e.clientY); e.preventDefault();
      });
      handle.addEventListener('pointermove', function (e) {
        if (e.pointerId !== pid) return;
        move(e.clientX, e.clientY);
      });
      handle.addEventListener('pointerup', function (e) {
        if (e.pointerId !== pid) return;
        pid = null; end();
      });
      handle.addEventListener('pointercancel', function () { pid = null; down = false; });
    } else {
      handle.addEventListener('touchstart', function (e) {
        if (e.target.tagName === 'BUTTON') return;
        var t = e.touches[0]; start(t.clientX, t.clientY);
      }, { passive: true });
      handle.addEventListener('touchmove', function (e) {
        if (!down) return;
        var t = e.touches[0]; move(t.clientX, t.clientY);
        if (moved) e.preventDefault();
      }, { passive: false });
      handle.addEventListener('touchend', function () { end(); });
      handle.addEventListener('touchcancel', function () { down = false; });
    }
  }
  makeDraggable(panel, panel.querySelector('[data-sfx-head]'));
  makeDraggable(fab, fab, function () { cfg.min = false; save(); applyCfg(); });
  makeDraggable(bub, bub, function () { cfg.min = false; save(); applyCfg(); });

  /* ============================================================
   * EVAL HELPERS
   * ============================================================ */
  function num(e) {
    if (!e) return 0;
    if (e.mate !== undefined && e.mate !== 0) {
      return (e.mate > 0 ? 1 : -1) * (10000 - Math.abs(e.mate) * 10);
    }
    return e.cp || 0;
  }
  function fmt(e) {
    if (!e) return '–';
    if (e.mate === 0) return '#';
    if (e.mate !== undefined) return (e.mate > 0 ? '+' : '-') + 'M' + Math.abs(e.mate);
    return (e.cp > 0 ? '+' : '') + (e.cp / 100).toFixed(2);
  }
  function whiteScore(s, fen) {
    var g = fen.split(' ')[1] === 'w' ? 1 : -1;
    if (s.t === 'mate') return { mate: s.v * g };
    return { cp: s.v * g };
  }
  function label(e) {
    if (!e) return '–';
    if (e.mate === 0) return 'Chiếu hết';
    if (e.mate !== undefined) return e.mate > 0 ? 'Trắng thắng' : 'Đen thắng';
    var a = Math.abs(e.cp || 0);
    if (a < 30) return 'Cân bằng';
    var s = e.cp > 0 ? 'Trắng' : 'Đen';
    return a < 100 ? s + ' hơi hơn' : a < 300 ? s + ' hơn' : s + ' thắng thế';
  }
  function colorOf(e) {
    var v = num(e);
    return v > 30 ? '#4ade80' : v < -30 ? '#f87171' : '#93c5fd';
  }
  function san(fen, u) {
    try {
      var m = new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      return m ? m.san : u;
    } catch (e) { return u; }
  }
  function pvSan(fen, pv) {
    var o = [];
    try {
      var c = new Chess(fen);
      for (var i = 0; i < pv.length; i++) {
        var u = pv[i];
        var m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
        if (!m) break;
        o.push(m.san);
      }
    } catch (e) {}
    return o;
  }

  /* ============================================================
   * CHESS.JS LOAD
   * ============================================================ */
  function loadChessJs() {
    if (typeof Chess !== 'undefined') return Promise.resolve();
    var idx = 0;
    return new Promise(function (resolve, reject) {
      function tryNext() {
        if (idx >= CHESSJS_CDNS.length) return reject(new Error('Không tải được chess.js'));
        var src = CHESSJS_CDNS[idx++];
        var s = document.createElement('script');
        s.src = src;
        s.onload = function () {
          if (typeof Chess !== 'undefined') resolve();
          else tryNext();
        };
        s.onerror = tryNext;
        document.head.appendChild(s);
      }
      tryNext();
    });
  }

  /* ============================================================
   * ENGINE
   * ============================================================ */
  function detectEngine() {
    var names = [];
    return fetch('https://api.github.com/repos/' + GH_USER + '/' + GH_REPO + '/contents/' + dir)
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (arr) {
        if (Array.isArray(arr)) names = arr.map(function (f) { return f.name; });
      })
      .catch(function () {})
      .then(function () {
        var js = '';
        if (ENGINE_FILE) {
          return fetch(BASE + ENGINE_FILE, { method: 'HEAD' }).then(function (r) {
            if (r.ok) { js = ENGINE_FILE; ENGINE_WASM = BASE + ENGINE_FILE.replace(/\.js$/i, '.wasm'); }
            return js;
          }).catch(function () { return ''; });
        }
        if (names.length) {
          var sc = function (n) {
            return (/19/.test(n) ? 4 : 0) + (/lite/i.test(n) ? 2 : 0) + (/single/i.test(n) ? 1 : 0);
          };
          var cands = names.filter(function (n) { return /stockfish.*\.js$/i.test(n) && !/worker/i.test(n); });
          cands.sort(function (a, b) { return sc(b) - sc(a); });
          js = cands[0] || '';
          if (js) {
            var stem = js.replace(/\.js$/i, '');
            var w = names.filter(function (n) { return n === stem + '.wasm'; })[0];
            if (!w) w = names.filter(function (n) { return /lite.*\.wasm$/i.test(n); })[0];
            if (!w) w = names.filter(function (n) { return /\.wasm$/i.test(n); })[0];
            if (w) ENGINE_WASM = BASE + w;
          }
        }
        if (js) return js;
        var i = 0;
        return new Promise(function (resolve) {
          function tryNext() {
            if (i >= FALLBACK.length) return resolve('');
            var n = FALLBACK[i++];
            fetch(BASE + n, { method: 'HEAD' }).then(function (r) {
              if (r.ok) resolve(n); else tryNext();
            }).catch(tryNext);
          }
          tryNext();
        });
      })
      .then(function (js) {
        if (!js) throw new Error('không thấy file Stockfish');
        ENGINE_JS = BASE + js;
        if (!ENGINE_WASM) ENGINE_WASM = BASE + js.replace(/\.js$/i, '.wasm');
        ENGINE_NAME = js;
      });
  }

  function initEngine() {
    detectEngine()
      .then(function () {
        var blob = new Blob(["importScripts('" + ENGINE_JS + "');"], { type: 'application/javascript' });
        worker = new Worker(URL.createObjectURL(blob) + '#' + ENGINE_WASM);
        worker.onerror = function () { say('Không tải được engine'); };
        worker.onmessage = onWorkerMsg;
        worker.postMessage('uci');
      })
      .catch(function (e) { say('Lỗi engine: ' + (e && e.message)); });
  }

  function onWorkerMsg(e) {
    var line = String(e.data);
    var p = line.split(' ');
    if (line === 'uciok') {
      worker.postMessage('setoption name Hash value 32');
      ready = true;
      say('Engine: ' + ENGINE_NAME);
      lastFen = '';
      toast('Stockfish sẵn sàng', 2000);
      return;
    }
    if (!active) return;
    if (p[0] === 'info' && p.indexOf('score') > 0 && line.indexOf('bound') < 0 && p.indexOf('pv') > 0) {
      var i = p.indexOf('score');
      var pv = p.indexOf('pv');
      var mp = p.indexOf('multipv') > 0 ? parseInt(p[p.indexOf('multipv') + 1], 10) : 1;
      active.m[mp] = {
        t: p[i + 1],
        v: parseInt(p[i + 2], 10),
        d: parseInt(p[p.indexOf('depth') + 1], 10),
        pv: p.slice(pv + 1, pv + 9)
      };
      var now = Date.now();
      if (now - lastInfoTime >= INFO_THROTTLE_MS) {
        lastInfoTime = now;
        if (active.onInfo) active.onInfo(active.m);
      }
    } else if (p[0] === 'bestmove') {
      var a = active;
      active = null;
      if (a) a.res({ m: a.m, best: p[1] === '(none)' ? null : p[1] });
      drainPending();
    }
  }

  function drainPending() {
    if (pending.length) {
      var f = pending.shift();
      try { f(); } catch (e) {}
    }
  }
  function stopEngine() {
    while (pending.length) { var f = pending.shift(); try { f(); } catch (e) {} }
    if (active && worker) worker.postMessage('stop');
  }
  function search(fen, depth, onInfo) {
    var c;
    try { c = new Chess(fen); } catch (e) { return Promise.resolve({ term: { cp: 0 }, m: {}, best: null }); }
    if (c.in_checkmate()) return Promise.resolve({ term: { mate: 0, cp: c.turn() === 'w' ? -10000 : 10000 }, m: {}, best: null });
    if (c.in_draw() || c.in_stalemate()) return Promise.resolve({ term: { cp: 0 }, m: {}, best: null });
    return new Promise(function (res) {
      if (!ready) { say('Engine chưa sẵn sàng'); return res({ m: {}, best: null }); }
      function start() {
        if (mpvApplied !== cfg.mpv) {
          worker.postMessage('setoption name MultiPV value ' + cfg.mpv);
          mpvApplied = cfg.mpv;
        }
        active = { fen: fen, res: res, onInfo: onInfo, m: {} };
        worker.postMessage('position fen ' + fen);
        worker.postMessage('go depth ' + depth);
      }
      if (active) { pending.push(start); worker.postMessage('stop'); }
      else start();
    });
  }

  /* ============================================================
   * BOARD READ
   * ============================================================ */
  function boardEl() { return document.querySelector('wc-chess-board, chess-board, .board'); }
  function sqOf(el) {
    var cl = el.classList;
    for (var i = 0; i < cl.length; i++) {
      var m = /^square-(\d)(\d)$/.exec(cl[i]);
      if (m) return m;
    }
    return null;
  }
  function sqName(m) { return 'abcdefgh'[+m[1] - 1] + m[2]; }

  function readPieces() {
    var bd = boardEl(); if (!bd) return null;
    var pcs = bd.querySelectorAll('.piece');
    if (!pcs.length) return null;
    var grid = [];
    for (var i = 0; i < 8; i++) grid.push([null, null, null, null, null, null, null, null]);
    for (var j = 0; j < pcs.length; j++) {
      var el = pcs[j];
      var pt = null;
      var cl = el.classList;
      for (var kk = 0; kk < cl.length; kk++) {
        if (/^[wb][pnbrqk]$/.test(cl[kk])) { pt = cl[kk]; break; }
      }
      var s = sqOf(el);
      if (pt && s) grid[8 - +s[2]][+s[1] - 1] = pt[0] === 'w' ? pt[1].toUpperCase() : pt[1];
    }
    return grid;
  }

  function fenFromBoardAttr() {
    var bd = boardEl(); if (!bd) return null;
    var f = bd.getAttribute('data-fen') || (bd.dataset && bd.dataset.fen) || bd.getAttribute('data-board');
    if (f && f.split(' ').length >= 4) return f.trim();
    return null;
  }
  function fenFromDomInput() {
    var el = document.querySelector('[data-fen], .fen-input, input.fen, textarea.fen, .fen-text');
    if (el) {
      var f = (el.value || el.getAttribute('data-fen') || el.textContent || '').trim();
      if (f && f.split(' ').length >= 4) return f;
    }
    return null;
  }
  function fenFromWindowState() {
    try {
      var c = window.chesscom;
      if (c) {
        var f = (c.game && c.game.getFEN && c.game.getFEN())
             || (c.board && (c.board.fen || (c.board.getFEN && c.board.getFEN())));
        if (f && f.split(' ').length >= 4) return f;
      }
      var w = window.__chesscom;
      if (w) {
        var f2 = (w.board && w.board.fen) || (w.game && w.game.fen);
        if (f2 && f2.split(' ').length >= 4) return f2;
      }
    } catch (e) {}
    return null;
  }

  function turnFromHighlight(grid) {
    var bd = boardEl(); if (!bd) return null;
    var hs = bd.querySelectorAll('.highlight');
    for (var i = 0; i < hs.length; i++) {
      var s = sqOf(hs[i]);
      var p = s && grid[8 - +s[2]][+s[1] - 1];
      if (p) return p === p.toUpperCase() ? 'b' : 'w';
    }
    return null;
  }
  function turnFromMoveList() {
    var nodes = document.querySelectorAll('.move-list .node, .vertical-move-list .node, .play-controller-move-list .node, [data-cy="move-list"] .node');
    if (!nodes.length) return null;
    var count = 0;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.querySelector('.node-highlight-content, .move-san') || n.textContent.trim().match(/^[a-hNBRQKOx=\-+#]/)) count++;
    }
    return count % 2 === 0 ? 'w' : 'b';
  }
  var clockSnap = {};
  function turnFromClock() {
    var clocks = Array.prototype.slice.call(document.querySelectorAll('.clock, .clock-component'));
    if (!clocks.length) return null;
    var bd = boardEl();
    var flipped = bd && bd.classList.contains('flipped');
    var vals = [];
    for (var i = 0; i < clocks.length; i++) {
      var c = clocks[i];
      var t = c.textContent.trim().match(/(\d+):(\d+)(?::(\d+))?/);
      var sec = t ? (+t[1] * 60 + +t[2]) : null;
      vals.push({ idx: i, sec: sec, running: /clock-player-turn|running|active/.test(c.className || '') });
    }
    for (var j = 0; j < vals.length; j++) {
      if (vals[j].running) {
        var isBottom = vals[j].idx === clocks.length - 1;
        if (isBottom) return flipped ? 'b' : 'w';
        return flipped ? 'w' : 'b';
      }
    }
    for (var m = 0; m < vals.length; m++) {
      var prev = clockSnap[vals[m].idx];
      if (prev !== undefined && vals[m].sec !== null && vals[m].sec < prev) {
        var isBot = vals[m].idx === clocks.length - 1;
        return isBot ? (flipped ? 'b' : 'w') : (flipped ? 'w' : 'b');
      }
    }
    for (var n2 = 0; n2 < vals.length; n2++) {
      if (vals[n2].sec !== null) clockSnap[vals[n2].idx] = vals[n2].sec;
    }
    return null;
  }

  function determineTurn(grid) {
    if (turnPref !== 'auto') return turnPref;
    return turnFromHighlight(grid) || turnFromMoveList() || turnFromClock() || 'w';
  }

  function epFromLastMove(prevFen) {
    if (!prevFen) return '-';
    var last = hist[hist.length - 1];
    if (last && last.mv && last.mv.uci) {
      var from = last.mv.uci.slice(0, 2), to = last.mv.uci.slice(2, 4);
      if (from[0] === to[0] && Math.abs(+from[1] - +to[1]) === 2) {
        return to[0] + ((+from[1] + +to[1]) / 2);
      }
    }
    return '-';
  }
  function castlingFromPieces(grid) {
    var cs = '';
    if (grid[7][4] === 'K') {
      if (grid[7][7] === 'R') cs += 'K';
      if (grid[7][0] === 'R') cs += 'Q';
    }
    if (grid[0][4] === 'k') {
      if (grid[0][7] === 'r') cs += 'k';
      if (grid[0][0] === 'r') cs += 'q';
    }
    return cs || '-';
  }
  function buildFen(grid, turn, ep) {
    var rows = [];
    for (var r = 0; r < 8; r++) {
      var o = '', n = 0;
      for (var c = 0; c < 8; c++) {
        var p = grid[r][c];
        if (p) { if (n) { o += n; n = 0; } o += p; }
        else n++;
      }
      if (n) o += n;
      rows.push(o);
    }
    return rows.join('/') + ' ' + turn + ' ' + castlingFromPieces(grid) + ' ' + (ep || '-') + ' 0 1';
  }

  function readBoard() {
    var now = Date.now();
    if (cachedBoard && now - cachedBoardTime < 50) return cachedBoard;
    var f = fenFromBoardAttr() || fenFromDomInput() || fenFromWindowState();
    if (f && f.split(' ').length >= 4) {
      lastFenSource = 'attr';
      cachedBoard = f;
      cachedBoardTime = now;
      return f;
    }
    var grid = readPieces(); if (!grid) { cachedBoard = null; cachedBoardTime = now; return null; }
    var turn = determineTurn(grid);
    var ep = epFromLastMove(prevFen);
    lastFenSource = 'grid';
    var out = buildFen(grid, turn, ep);
    cachedBoard = out;
    cachedBoardTime = now;
    return out;
  }

  function highlightSquares() {
    var bd = boardEl();
    if (!bd) return [];
    var hs = bd.querySelectorAll('.highlight');
    var out = [];
    for (var i = 0; i < hs.length; i++) {
      var s = sqOf(hs[i]);
      if (s) out.push(sqName(s));
    }
    return out;
  }

  function relate(prev, cur) {
    var hs = highlightSquares();
    var pl = cur.split(' ')[0];
    if (hs.length < 2 || !prev) return null;
    for (var i = 0; i < hs.length; i++) {
      for (var j = 0; j < hs.length; j++) {
        if (hs[i] === hs[j]) continue;
        try {
          var t = new Chess(prev);
          var m = t.move({ from: hs[i], to: hs[j], promotion: 'q' });
          if (m && t.fen().split(' ')[0] === pl) {
            return { from: hs[i], to: hs[j], color: m.color, uci: hs[i] + hs[j] + (m.promotion || '') };
          }
        } catch (e) {}
      }
    }
    return null;
  }

  /* ============================================================
   * OVERLAY
   * ============================================================ */
  function hideOverlay() {
    arrowSvg.style.display = 'none';
    bar.style.display = 'none';
    lastKey = '';
  }
  function drawOverlay() {
    var bd = boardEl();
    if (!bd || !isAnalysis() || closed || !follow) return hideOverlay();
    var r = bd.getBoundingClientRect();
    if (r.width < 50) return hideOverlay();
    var fl = bd.classList.contains('flipped');
    bar.style.display = 'block';
    bar.style.left = (r.left + 3) + 'px';
    bar.style.top = (r.top + 3) + 'px';
    bar.style.height = (r.height - 6) + 'px';
    var w = bar.firstChild;
    w.style.height = barPct + '%';
    w.style.top = fl ? '0' : 'auto';
    w.style.bottom = fl ? 'auto' : '0';
    var key = [r.left | 0, r.top | 0, r.width | 0, fl ? 1 : 0, cfg.arrows ? 1 : 0, cfg.heatmap ? 1 : 0,
      arrowLines.join(','), badge ? (badge.sq + badge.sym) : ''].join('|');
    if (key === lastKey) return;
    lastKey = key;
    var sq = r.width / 8;
    arrowSvg.style.display = 'block';
    arrowSvg.style.left = r.left + 'px';
    arrowSvg.style.top = r.top + 'px';
    arrowSvg.style.width = r.width + 'px';
    arrowSvg.style.height = r.height + 'px';
    arrowSvg.setAttribute('viewBox', '0 0 ' + r.width + ' ' + r.height);
    function pos(n) {
      var c = n.charCodeAt(0) - 97;
      var rk = 8 - +n[1];
      if (fl) { c = 7 - c; rk = 7 - rk; }
      return [(c + .5) * sq, (rk + .5) * sq];
    }
    var cols = ['rgba(37,99,235,.92)', 'rgba(96,165,250,.62)', 'rgba(147,197,253,.45)'];
    var wid = [.15, .11, .08];
    var g = '<g>';
    if (cfg.heatmap) {
      var start = Math.max(0, hist.length - 3);
      for (var hi = start; hi < hist.length; hi++) {
        var h = hist[hi];
        if (!h.badge || !h.mv) continue;
        if (h.badge.sym === '??' || h.badge.sym === '?') {
          var pp = pos(h.mv.to);
          g += '<circle cx="' + pp[0] + '" cy="' + pp[1] + '" r="' + sq * .45 + '" fill="#dc262644" stroke="#dc2626" stroke-width="2"/>';
        }
      }
    }
    if (cfg.arrows) {
      var lim = Math.min(arrowLines.length, 3);
      for (var i = lim - 1; i >= 0; i--) {
        var u = arrowLines[i]; if (!u) continue;
        var p1 = pos(u.slice(0, 2)), p2 = pos(u.slice(2, 4));
        var x1 = p1[0], y1 = p1[1], x2 = p2[0], y2 = p2[1];
        var dx = x2 - x1, dy = y2 - y1;
        var len = Math.sqrt(dx * dx + dy * dy) || 1;
        var ux = dx / len, uy = dy / len;
        var hw = sq * (.22 - i * .03);
        var hl = sq * .34;
        var bx = x2 - ux * hl, by = y2 - uy * hl;
        var px = -uy, py = ux;
        g += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + bx + '" y2="' + by + '" stroke="' + cols[i] +
             '" stroke-width="' + (sq * wid[i]) + '" stroke-linecap="round"/>' +
             '<polygon fill="' + cols[i] + '" stroke="' + cols[i] +
             '" stroke-linejoin="round" stroke-width="3" points="' +
             x2 + ',' + y2 + ' ' + (bx + px * hw) + ',' + (by + py * hw) + ' ' + (bx - px * hw) + ',' + (by - py * hw) + '"/>';
      }
    }
    if (badge) {
      var bp = pos(badge.sq);
      var cx = bp[0], cy = bp[1];
      var rad = sq * .2;
      var bx2 = cx + sq * .32, by2 = cy - sq * .32;
      g += '<circle cx="' + bx2 + '" cy="' + by2 + '" r="' + rad + '" fill="' + badge.col +
           '" stroke="#fff" stroke-width="2"/>' +
           '<text x="' + bx2 + '" y="' + (by2 + rad * .36) +
           '" text-anchor="middle" font-size="' + (rad * 1.05) +
           '" font-weight="800" font-family="system-ui" fill="#fff">' + badge.sym + '</text>';
    }
    arrowSvg.innerHTML = g + '</g>';
  }
  function scheduleOverlay() {
    if (lastOverlayRaf) return;
    lastOverlayRaf = requestAnimationFrame(function () {
      lastOverlayRaf = 0;
      lastKey = '';
      drawOverlay();
    });
  }

  /* ============================================================
   * UI UPDATE
   * ============================================================ */
  function drawGraph() {
    var svg = $('sfg');
    if (!svg) return;
    var pts = [];
    for (var i = 0; i < hist.length; i++) {
      if (hist[i].ev) pts.push([i, hist[i].ev]);
    }
    if (pts.length < 2) {
      svg.innerHTML = '<line x1="0" x2="200" y1="20" y2="20" stroke="#3b82f655" stroke-width=".6"/>';
      return;
    }
    var n = hist.length - 1;
    function y(e) { return 20 - Math.max(-800, Math.min(800, num(e))) / 800 * 18; }
    var dparts = [];
    for (var j = 0; j < pts.length; j++) {
      dparts.push(((pts[j][0] / n) * 196 + 2).toFixed(1) + ',' + y(pts[j][1]).toFixed(1));
    }
    var l = pts[pts.length - 1];
    svg.innerHTML = '<line x1="0" x2="200" y1="20" y2="20" stroke="#3b82f655" stroke-width=".6"/>' +
      '<polyline points="' + dparts.join(' ') + '" fill="none" stroke="#60a5fa" stroke-width="1.6"/>' +
      '<circle cx="' + ((l[0] / n) * 196 + 2) + '" cy="' + y(l[1]) + '" r="2.6" fill="#fff" stroke="#3b82f6"/>';
  }

  function drawQualityStats() {
    var el = $('sfquality');
    if (!el) return;
    var stats = { '★': 0, '✓': 0, '?!': 0, '?': 0, '??': 0 };
    for (var i = 0; i < hist.length; i++) {
      if (hist[i].badge && stats[hist[i].badge.sym] !== undefined) stats[hist[i].badge.sym]++;
    }
    var colors = { '★': '#16a34a', '✓': '#0ea5e9', '?!': '#eab308', '?': '#f97316', '??': '#dc2626' };
    var html = '';
    for (var sym in stats) {
      if (!stats.hasOwnProperty(sym)) continue;
      html += '<span style="color:' + colors[sym] + '">' + sym + ' ' + stats[sym] + '</span>';
    }
    el.innerHTML = html;
  }

  function show(fen, ev, lines, depth) {
    var sfs = $('sfs'); if (sfs) { sfs.textContent = fmt(ev); sfs.style.color = colorOf(ev); }
    var sflab = $('sflab'); if (sflab) sflab.textContent = label(ev);
    bub.textContent = fmt(ev).replace('+', '');
    fab.textContent = fmt(ev).replace('+', '');
    lastEval = ev;
    var v = Math.max(-1500, Math.min(1500, num(ev)));
    barPct = 50 + 50 * (2 / (1 + Math.exp(-.004 * v)) - 1);
    if (lines.length && lines[0].pv[0]) {
      var sfbest = $('sfbest');
      if (sfbest) sfbest.textContent = 'Tốt nhất: ' + san(fen, lines[0].pv[0]);
      var linesHtml = '';
      for (var i = 0; i < lines.length; i++) {
        linesHtml += '<div class="sfln"><span>' + (i + 1) + '. ' + san(fen, lines[i].pv[0]) + '</span><b>' + fmt(lines[i].ev) + '</b></div>';
      }
      var sl = $('sflines'); if (sl) sl.innerHTML = linesHtml;
      var pvS = pvSan(fen, lines[0].pv).slice(0, 6);
      var pvHtml = '';
      for (var j = 0; j < pvS.length; j++) pvHtml += '<span>' + pvS[j] + '</span>';
      var pvEl = $('sfpv'); if (pvEl) pvEl.innerHTML = pvHtml;
      arrowLines = [];
      for (var m = 0; m < lines.length; m++) arrowLines.push(lines[m].pv[0]);
    }
    if (hist.length && hist[hist.length - 1].fen === fen) {
      hist[hist.length - 1].ev = ev;
    }
    drawGraph();
    drawQualityStats();
    say('Sâu ' + depth + ' · ' + lines.length + ' dòng');
    scheduleOverlay();
  }

  function classify(fen, ev) {
    var h = hist[hist.length - 1];
    var pv = hist[hist.length - 2];
    if (!h || h.fen !== fen || !h.mv || !pv) return;
    var pd = cache.get(pv.fen);
    if (!pd) return;
    var loss = (num(pd.ev) - num(ev)) * (h.mv.color === 'w' ? 1 : -1);
    var best = h.mv.uci === pd.lines[0].pv[0];
    var b = null;
    if (best && loss <= 15) b = { sym: '★', col: '#16a34a' };
    else if (loss <= 30) b = { sym: '✓', col: '#0ea5e9' };
    else if (loss <= 70) b = null;
    else if (loss <= 150) b = { sym: '?!', col: '#eab308' };
    else if (loss <= 300) b = { sym: '?', col: '#f97316' };
    else b = { sym: '??', col: '#dc2626' };
    badge = b ? { sq: h.mv.to, sym: b.sym, col: b.col } : null;
    h.badge = badge;
    classified = fen;
    lastKey = '';
    drawQualityStats();
  }

  function updateDebug() {
    if (!cfg.debug) return;
    dbg.innerHTML =
      '<b>Src:</b> ' + (lastFenSource || '?') + ' <b>Stealth:</b> ' + (cfg.stealth ? 'Y' : 'N') + '\n' +
      '<b>FEN:</b> ' + (lastFen || '—') + '\n' +
      '<b>Pref:</b> ' + turnPref + ' <b>Page:</b> ' + pageKind() + '\n' +
      '<b>D:</b> ' + currentDepth() + ' <b>R:</b> ' + (ready ? 'Y' : 'N') + ' <b>CB:</b> ' + (circuit.tripped ? 'TRIP' : 'OK') + '\n' +
      '<b>Cache:</b> ' + cache.size + ' <b>Hist:</b> ' + hist.length + '\n' +
      '<b>Auto:</b> ' + autoPlay + ' <b>Weak:</b> ' + cfg.weakness + ' <b>Book:</b> ' + (openingBookReady ? Object.keys(openingBook).length : 'N') + '\n' +
      '<b>My:</b> ' + (myColor() || '?') + ' <b>Turn:</b> ' + (isMyTurn(lastFen) ? 'Y' : 'N') + '\n' +
      '<b>Rate:</b> ' + autoPlayHistory.length + '/' + STEALTH.maxMovesPerMin + '/min' +
      (circuit.reason ? '\n<b>CB:</b> ' + circuit.reason : '');
  }

  /* ============================================================
   * ANALYZE
   * ============================================================ */
  function toLines(m, fen) {
    var o = [];
    for (var kk = 1; kk <= cfg.mpv; kk++) {
      if (m[kk]) o.push({ ev: whiteScore(m[kk], fen), pv: m[kk].pv });
    }
    return o;
  }
  function clockSeconds() {
    var clocks = document.querySelectorAll('.clock, .clock-component');
    for (var i = 0; i < clocks.length; i++) {
      var c = clocks[i];
      if (/clock-player-turn|running|active/.test(c.className || '')) {
        var t = c.textContent.trim().match(/(\d+):(\d+)/);
        if (t) return +t[1] * 60 + +t[2];
      }
    }
    return null;
  }
  function currentDepth() {
    var kk = pageKind();
    if (kk === 'analysis') return TARGET_DEPTH;
    if (cfg.autoFast && (kk === 'live' || kk === 'bot')) {
      var s = clockSeconds();
      if (s !== null && s < LIVE_FAST_THRESHOLD) return LIVE_FAST_DEPTH;
    }
    return LIVE_DEPTH;
  }

  function analyze(fen) {
    var t = ++jobToken;
    var spin = $('sfspin'); if (spin) spin.classList.add('on');
    var valid = false;
    try { valid = new Chess().validate_fen(fen).valid; } catch (e) { valid = false; }
    if (!valid) {
      if (spin) spin.classList.remove('on');
      updateDebug();
      return say('FEN không hợp lệ.');
    }
    var hit = cache.get(fen);
    var DEPTH = currentDepth();
    if (hit && hit.depth >= DEPTH && hit.n === cfg.mpv) {
      show(fen, hit.ev, hit.lines, hit.depth);
      classify(fen, hit.ev);
      if (spin) spin.classList.remove('on');
      updateDebug();
      return;
    }
    if (hit) show(fen, hit.ev, hit.lines, hit.depth);
    else {
      arrowLines = [];
      var sfbest = $('sfbest'); if (sfbest) sfbest.textContent = 'Tốt nhất: …';
      var sl = $('sflines'); if (sl) sl.innerHTML = '';
      var pv = $('sfpv'); if (pv) pv.innerHTML = '';
    }
    search(fen, DEPTH, function (m) {
      if (t !== jobToken || !follow || !m[1] || m[1].d < MIN_SHOW_DEPTH) return;
      var lines = toLines(m, fen), ev = lines[0].ev;
      show(fen, ev, lines, m[1].d);
      cache.set(fen, { ev: ev, lines: lines, depth: m[1].d, n: cfg.mpv });
      if (m[1].d >= CLASSIFY_DEPTH && classified !== fen) classify(fen, ev);
      updateDebug();
    }).then(function (r) {
      if (t !== jobToken) return;
      if (spin) spin.classList.remove('on');
      if (r.term) {
        arrowLines = [];
        var sfs = $('sfs'); if (sfs) { sfs.textContent = fmt(r.term); sfs.style.color = colorOf(r.term); }
        var sflab = $('sflab'); if (sflab) sflab.textContent = label(r.term);
        var sfbest2 = $('sfbest'); if (sfbest2) sfbest2.textContent = 'Thế cờ kết thúc';
        var sl2 = $('sflines'); if (sl2) sl2.innerHTML = '';
        var pv2 = $('sfpv'); if (pv2) pv2.innerHTML = '';
        return;
      }
      if (follow && r.m[1]) {
        var lines = toLines(r.m, fen);
        cache.set(fen, { ev: lines[0].ev, lines: lines, depth: Math.max(r.m[1].d, DEPTH), n: cfg.mpv });
        if (classified !== fen) classify(fen, lines[0].ev);
      }
      updateDebug();
    });
  }

  function positionChanged(f) {
    var rel = relate(prevFen, f);
    if (rel) hist.push({ fen: f, ev: null, mv: rel });
    else {
      var i = -1;
      for (var j = hist.length - 1; j >= 0; j--) {
        if (hist[j].fen === f) { i = j; break; }
      }
      if (i >= 0) hist.length = i + 1;
      else hist = [{ fen: f, ev: null }];
    }
    if (hist.length > 150) hist.shift();
    badge = null; classified = ''; lastKey = ''; prevFen = f;
    try {
      var compact = hist.slice(-50).map(function (h) {
        return { f: h.fen, e: h.ev, b: h.badge ? h.badge.sym : null, m: h.mv ? h.mv.uci : null };
      });
      localStorage.setItem('sf_hist', JSON.stringify(compact));
    } catch (e) {}
  }

  /* ============================================================
   * AUTO-PLAY HELPERS
   * ============================================================ */
  function myColor() {
    var bd = boardEl(); if (!bd) return null;
    return bd.classList.contains('flipped') ? 'b' : 'w';
  }
  function isMyTurn(fen) {
    if (!fen) return false;
    var turn = fen.split(' ')[1];
    var me = myColor();
    return me && turn === me;
  }

  function squareEl(name) {
    var bd = boardEl(); if (!bd) return null;
    var file = 'abcdefgh'.indexOf(name[0]) + 1;
    var rank = name[1];
    return bd.querySelector('.square-' + file + rank);
  }
  function squareCenter(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  function jitterPoint(p) {
    if (!STEALTH.jitterPx) return p;
    return { x: p.x + rnd(-STEALTH.jitterPx, STEALTH.jitterPx), y: p.y + rnd(-STEALTH.jitterPx, STEALTH.jitterPx) };
  }

  function fireEvent(el, type, x, y) {
    var opts = {
      bubbles: true, cancelable: true, composed: true,
      clientX: x, clientY: y, button: 0,
      buttons: type === 'pointerup' || type === 'mouseup' ? 0 : 1
    };
    if (HAS_POINTER) {
      try {
        el.dispatchEvent(new PointerEvent(type.replace('mouse', 'pointer'), Object.assign(opts, {
          pointerId: 1, pointerType: IS_MOBILE ? 'touch' : 'mouse', isPrimary: true
        })));
      } catch (e) {}
    }
    try {
      el.dispatchEvent(new MouseEvent(type.replace('pointer', 'mouse'), opts));
    } catch (e) {}
    if (HAS_TOUCH) {
      try {
        var touchType = type === 'pointerdown' ? 'touchstart' : type === 'pointerup' ? 'touchend' : 'touchmove';
        var touch = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
        el.dispatchEvent(new TouchEvent(touchType, {
          bubbles: true, cancelable: true, composed: true,
          touches: touchType === 'touchend' ? [] : [touch],
          targetTouches: touchType === 'touchend' ? [] : [touch],
          changedTouches: [touch]
        }));
      } catch (e) {}
    }
  }

  function tryDragMove(uci) {
    return new Promise(function (resolve) {
      var from = squareEl(uci.slice(0, 2));
      var to = squareEl(uci.slice(2, 4));
      if (!from || !to) return resolve(false);
      var p1 = jitterPoint(squareCenter(from));
      var p2 = jitterPoint(squareCenter(to));
      fireEvent(from, 'pointerdown', p1.x, p1.y);
      setTimeout(function () {
        fireEvent(from, 'pointermove', p1.x + rnd(-3, 3), p1.y + rnd(-3, 3));
        setTimeout(function () {
          var steps = rndInt(3, 6);
          var i = 0;
          function stepMove() {
            if (i >= steps) {
              fireEvent(to, 'pointerup', p2.x, p2.y);
              return resolve(true);
            }
            var ratio = (i + 1) / steps;
            var mx = p1.x + (p2.x - p1.x) * ratio + rnd(-2, 2);
            var my = p1.y + (p2.y - p1.y) * ratio + rnd(-2, 2);
            fireEvent(to, 'pointermove', mx, my);
            i++;
            setTimeout(stepMove, rndInt(12, 22));
          }
          stepMove();
        }, rndInt(20, 45));
      }, rndInt(20, 45));
    });
  }
  function tryClickMove(uci) {
    return new Promise(function (resolve) {
      var from = squareEl(uci.slice(0, 2));
      var to = squareEl(uci.slice(2, 4));
      if (!from || !to) return resolve(false);
      var p1 = jitterPoint(squareCenter(from));
      var p2 = jitterPoint(squareCenter(to));
      fireEvent(from, 'pointerdown', p1.x, p1.y);
      fireEvent(from, 'pointerup', p1.x, p1.y);
      setTimeout(function () {
        fireEvent(to, 'pointerdown', p2.x, p2.y);
        fireEvent(to, 'pointerup', p2.x, p2.y);
        resolve(true);
      }, rndInt(60, 120));
    });
  }
  function waitFenChange(fenBefore, timeout) {
    return new Promise(function (resolve) {
      var start = Date.now();
      function check() {
        var f = null;
        try { f = readBoard(); } catch (e) {}
        if (f && f !== fenBefore) return resolve(true);
        if (Date.now() - start > timeout) return resolve(false);
        setTimeout(check, 100);
      }
      check();
    });
  }
  function performMove(uci, fenBefore) {
    return tryDragMove(uci)
      .then(function () { return waitFenChange(fenBefore, AUTO_TIMEOUT_MS); })
      .then(function (ok) {
        if (ok) return true;
        return tryClickMove(uci).then(function () {
          return waitFenChange(fenBefore, AUTO_TIMEOUT_MS);
        });
      });
  }

  /* ============================================================
   * HUMAN DELAY (Time Management)
   * ============================================================ */
  function humanDelay(fen, clockSec) {
    if (!cfg.timeManage) return rnd(STEALTH.minDelayMs, STEALTH.maxDelayMs);
    var base = 1500;
    try {
      var c = new Chess(fen);
      var moveCount = c.history().length;
      if (moveCount < 6) base = 800;
      var legalMoves = c.moves().length;
      if (legalMoves > 30) base += 800;
    } catch (e) {}
    if (lastEval && lastEval.ev) {
      // Đã có eval trước → không dùng
    }
    if (clockSec !== null && clockSec !== undefined) {
      if (clockSec < 10) base = 400;
      else if (clockSec < 30) base = Math.min(base, 800);
    }
    var factor = 0.6 + Math.random() * 0.8;
    return base * factor;
  }

  /* ============================================================
   * MOVE SELECTION
   * ============================================================ */
  function pickMoveFromMpv(result, fen) {
    var w = WEAKNESS[cfg.weakness] || WEAKNESS.off;
    if (Math.random() < w.pickBest) return result.best;
    var bestVal = num(whiteScore(result.m[1], fen));
    var candidates = [];
    for (var i = 2; i <= 3; i++) {
      if (!result.m[i]) continue;
      var val = num(whiteScore(result.m[i], fen));
      var loss = Math.abs(bestVal - val);
      if (loss <= w.maxLoss) candidates.push(result.m[i].pv[0]);
    }
    if (!candidates.length) return result.best;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function avoidRepetition(uci, fen, result) {
    if (!cfg.antiRepetition) return uci;
    try {
      var c = new Chess(fen);
      var m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      if (!m) return uci;
      var newFenKey = fenKey(c.fen());
      var count = 0;
      for (var i = 0; i < hist.length; i++) {
        if (fenKey(hist[i].fen) === newFenKey) count++;
      }
      if (count >= 2) {
        if (result.m[2] && result.m[2].pv[0] !== uci) return result.m[2].pv[0];
        if (result.m[3] && result.m[3].pv[0] !== uci) return result.m[3].pv[0];
      }
    } catch (e) {}
    return uci;
  }

  function adjustDepthForContext() {
    if (hist.length < 4) return autoPlayDepth;
    var recent = [];
    for (var i = Math.max(0, hist.length - 3); i < hist.length; i++) {
      if (hist[i].ev) recent.push(num(hist[i].ev));
    }
    if (recent.length < 2) return autoPlayDepth;
    var current = hist[hist.length - 1].ev ? num(hist[hist.length - 1].ev) : 0;
    var drop = Math.max.apply(null, recent) - current;
    if (drop > 200) return Math.min(22, autoPlayDepth + 4);
    return autoPlayDepth;
  }

  /* ============================================================
   * AUTO-RESIGN
   * ============================================================ */
  function checkAutoResign(ev, fen) {
    if (!cfg.autoResign || autoPlay === 'off') return false;
    var v = num(ev);
    var me = myColor();
    // Eval âm lớn = mình thua
    if (me === 'w' && v < -1500) return tryResign();
    if (me === 'b' && v > 1500) return tryResign();
    return false;
  }
  function tryResign() {
    var btn = document.querySelector('[data-cy="resign"], .resign-button, button[aria-label*="Resign"], button[aria-label*="resign"]');
    if (btn) {
      try { btn.click(); } catch (e) {}
      tripCircuit('Thua nặng → tự resign');
      return true;
    }
    return false;
  }

  /* ============================================================
   * AUTO-PLAY MAIN
   * ============================================================ */
  function setAutoPlayInfo(t) {
    var el = $('sfapinfo'); if (el) el.textContent = t;
  }
  function setAutoPlay(mode) {
    autoPlay = mode;
    var btn = panel.querySelector('[data-act="auto"]');
    if (!btn) return;
    btn.classList.remove('on');
    if (mode === 'off') btn.textContent = 'Auto: Tắt';
    else if (mode === 'best') { btn.textContent = 'Auto: Mạnh'; btn.classList.add('on'); }
    else if (mode === 'human') { btn.textContent = 'Auto: Người'; btn.classList.add('on'); }
    else if (mode === 'once') { btn.textContent = 'Auto: 1 nước'; btn.classList.add('on'); }
    autoPlayFailCount = 0;
    setAutoPlayInfo(mode === 'off' ? '' : 'Sẵn sàng');
    if (mode !== 'off') {
      if (!autoPlayStartedAt) autoPlayStartedAt = Date.now();
      if (!autoPlayTimer) autoPlayTimer = setInterval(autoPlayTick, 500);
      if (cfg.openingBook && !openingBookReady) loadOpeningBook();
    }
    if (mode === 'off') {
      clearInterval(autoPlayTimer);
      autoPlayTimer = null;
      autoPlayBusy = false;
      autoPlayStartedAt = 0;
      autoPlayHistory = [];
      setAutoPlayInfo('');
    }
  }
  function stopAutoPlay() { if (autoPlay !== 'off') setAutoPlay('off'); }

  function autoPlayTick() {
    if (autoPlay === 'off' || autoPlayBusy) return;
    if (!follow || !ready || closed) return;
    if (!isAnalysis() || pageKind() === 'analysis') return;
    if (document.hidden) return;
    if (cfg.stealth && checkCircuitBreaker()) return;
    if (cfg.stealth && !sessionGuardOk()) return;
    if (cfg.stealth && !rateLimitOk()) return;

    var fen = null;
    try { fen = readBoard(); } catch (e) { return; }
    if (!fen || fen === autoPlayLastFen) return;
    if (!isMyTurn(fen)) return;

    // Auto-resign check
    if (lastEval && checkAutoResign(lastEval, fen)) { autoPlayBusy = false; return; }

    var stableFen = fen;
    autoPlayBusy = true;
    setAutoPlayInfo('Đang tính…');
    sleep(AUTO_STABLE_MS)
      .then(function () {
        var f2 = null;
        try { f2 = readBoard(); } catch (e) {}
        if (f2 !== stableFen) { autoPlayBusy = false; return; }

        // ⭐ Ưu tiên book
        var bookUci = getBookMove(fen);
        if (bookUci) {
          setAutoPlayInfo('📖 Book: ' + san(fen, bookUci));
          var bd = humanDelay(fen, clockSeconds());
          return sleep(bd).then(function () {
            return performMove(bookUci, fen);
          }).then(function (ok) {
            if (ok) {
              autoPlayLastFen = readBoard() || fen;
              autoPlayFailCount = 0;
              recordMove();
              setAutoPlayInfo('📖 Book: ' + san(fen, bookUci));
              if (HAS_VIBRATE && cfg.vibrate) { try { navigator.vibrate(20); } catch (e) {} }
            } else {
              autoPlayFailCount++;
              setAutoPlayInfo('Book fail → engine');
            }
          });
        }

        // Fallback engine
        var depth = cfg.weakness !== 'off'
          ? (WEAKNESS[cfg.weakness].minDepth)
          : adjustDepthForContext();
        if (autoPlay === 'human') depth = Math.min(depth, 14);

        return search(fen, depth, null).then(function (result) {
          if (!result || !result.best) {
            setAutoPlayInfo('Không tìm được nước');
            autoPlayBusy = false;
            return;
          }
          var uci = pickMoveFromMpv(result, fen);
          uci = avoidRepetition(uci, fen, result);
          var delay = autoPlay === 'human'
            ? humanDelay(fen, clockSeconds())
            : rnd(400, 1200);
          setAutoPlayInfo('Đi: ' + san(fen, uci));
          if (HAS_VIBRATE && cfg.vibrate) { try { navigator.vibrate(30); } catch (e) {} }
          return sleep(delay).then(function () {
            return performMove(uci, fen);
          }).then(function (ok) {
            if (ok) {
              autoPlayLastFen = readBoard() || fen;
              autoPlayFailCount = 0;
              recordMove();
              setAutoPlayInfo('Đã đi: ' + san(fen, uci));
            } else {
              autoPlayFailCount++;
              circuit.failStreak++;
              setAutoPlayInfo('Lỗi (' + autoPlayFailCount + '/3)');
              if (autoPlayFailCount >= STEALTH.maxConsecutiveFail) {
                tripCircuit('Quá nhiều lần fail');
              }
            }
          });
        });
      })
      .catch(function (e) {
        setAutoPlayInfo('Lỗi: ' + (e && e.message));
      })
      .then(function () {
        autoPlayBusy = false;
        if (autoPlay === 'once') setAutoPlay('off');
      });
  }

  /* ============================================================
   * MAIN LOOP
   * ============================================================ */
  var lastReadError = 0;
  function tick() {
    var on = isAnalysis() && !closed;
    if (on !== wasOn) {
      wasOn = on; visibility();
      if (on) {
        if (!booted) {
          booted = true;
          loadChessJs()
            .then(function () {
              initEngine();
              if (cfg.openingBook) {
                setTimeout(function () { loadOpeningBook(); }, 2000);
              }
            })
            .catch(function (e) { say('Không tải chess.js'); });
        }
        lastFen = ''; prevFen = ''; hist = [];
      } else {
        jobToken++; arrowLines = []; badge = null;
        stopEngine(); hideOverlay(); stopAutoPlay();
      }
    }
    if (!on) return;
    drawOverlay();
    if (!follow || !ready || typeof Chess === 'undefined') { updateDebug(); return; }
    var f = null;
    try { f = readBoard(); } catch (e) {
      var now = Date.now();
      if (now - lastReadError > 5000) { lastReadError = now; say('Lỗi đọc bàn'); }
      return;
    }
    if (f && f !== lastFen) { positionChanged(f); lastFen = f; analyze(f); }
    updateDebug();
  }

  var baseInterval = IS_MOBILE ? 400 : 250;
  var idleInterval = 800;
  function scheduleTick() {
    var now = Date.now();
    var interval = (now - lastBoardRead < 1000) ? baseInterval : idleInterval;
    setTimeout(function () {
      lastBoardRead = Date.now();
      tick();
      scheduleTick();
    }, interval);
  }

  applyCfg();
  if (!isAnalysis()) toast('Chỉ chạy trên chess.com');
  else if (!sessionStorage.getItem('sf_toast_v10')) {
    sessionStorage.setItem('sf_toast_v10', '1');
    setTimeout(function () {
      toast('SF v10 sẵn sàng — Book a-e, Weak mode, Stealth, Panic: Esc', 5000);
    }, 800);
  }

  scheduleTick();

  addEventListener('resize', scheduleOverlay, { passive: true });
  addEventListener('scroll', function () { scheduleOverlay(); }, { passive: true, capture: true });

  var moTimer = null;
  var mo = new MutationObserver(function () {
    if (!isAnalysis() || closed || cfg.min) return;
    if (moTimer) return;
    moTimer = setTimeout(function () { moTimer = null; tick(); }, 150);
  });
  if (document.body) mo.observe(document.body, { childList: true, subtree: true });
})();
