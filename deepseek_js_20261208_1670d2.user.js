// ==UserScript==
// @name         Chess.com Analysis + AutoPlay v12 (Fixed Click)
// @namespace    local-stockfish-analysis
// @version      12.0.0
// @description  Stockfish chess.com: auto-click fixed (single event, multi-selector, retry), auto farm elo, stealth, mobile/Via.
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
  var TARGET_DEPTH = 16;
  var MIN_SHOW_DEPTH = 10;
  var CLASSIFY_DEPTH = 14;
  var LIVE_DEPTH = 12;
  var LIVE_FAST_DEPTH = 8;
  var LIVE_FAST_THRESHOLD = 30;
  var AUTO_STABLE_MS = 400;
  var AUTO_TIMEOUT_MS = 4000;
  var INFO_THROTTLE_MS = 150;
  var FARM_REMATCH_DELAY = 3000;
  var FARM_MAX_GAMES = 100;

  var STEALTH = {
    maskConsole: true, randomizeIds: true,
    maxMovesPerMin: 15, minDelayMs: 600, maxDelayMs: 2500,
    jitterPx: 3,
    detectCaptcha: true, detectWarning: true, detectDisconnect: true,
    maxConsecutiveFail: 5,
    autoOffAfterMin: 60, pauseOnHiddenMin: 5,
    panicKey: 'Escape'
  };

  var WEAKNESS = {
    off:    { pickBest: 1.00, maxLoss: 0 },
    mild:   { pickBest: 0.75, maxLoss: 50 },
    normal: { pickBest: 0.55, maxLoss: 120 },
    weak:   { pickBest: 0.35, maxLoss: 300 }
  };

  var HAS_POINTER = typeof window.PointerEvent === 'function';
  var HAS_VIBRATE = typeof navigator.vibrate === 'function';
  var HAS_TOUCH = 'ontouchstart' in window;
  var IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  var IS_SMALL = window.innerWidth < 420;

  if (window.__sfLive12) return;
  window.__sfLive12 = true;

  if (STEALTH.maskConsole) {
    console.log = function () {}; console.warn = function () {};
    console.info = function () {}; console.debug = function () {};
  }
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
    mpv: 2, arrows: true, min: IS_SMALL,
    debug: false, autoFast: true,
    vibrate: true, stealth: true,
    weakness: 'off',
    autoResign: true,
    timeManage: true,
    farmElo: false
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
   * CSS
   * ============================================================ */
  var css = document.createElement('style');
  css.textContent = [
    '[data-sfx]{position:fixed;z-index:2147483000;font-family:system-ui,-apple-system,sans-serif;touch-action:none;-webkit-tap-highlight-color:transparent}',
    '[data-sfx-panel]{background:rgba(11,27,58,.92);backdrop-filter:blur(15px);-webkit-backdrop-filter:blur(15px);color:#e6efff;border:1px solid rgba(255,255,255,.15);border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.5);overflow:hidden;max-width:calc(100vw - 8px);max-height:calc(100vh - 8px);overflow-y:auto;-webkit-overflow-scrolling:touch;display:none}',
    '[data-sfx-panel].sfd{--card:#12285a;--tx:#e6efff;--mu:#8fb0e8;--ac:#3b82f6;--ac2:#60a5fa;--bd:#1e3a8a;--red:#dc2626;--green:#16a34a}',
    '[data-sfx-panel].sfl{--card:#ffffff;--tx:#0b1b3a;--mu:#4b6aa8;--ac:#2563eb;--ac2:#3b82f6;--bd:#bcd3ff;--red:#dc2626;--green:#16a34a;background:rgba(234,242,255,.92);color:#0b1b3a}',
    '#sfz{width:300px;max-width:calc(100vw - 16px);zoom:var(--z,1);transform-origin:bottom right}',
    '[data-sfx-head]{display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:linear-gradient(135deg,var(--ac),var(--ac2));color:#fff;cursor:grab;min-height:36px;user-select:none}',
    '[data-sfx-head] b{font-size:12px;white-space:nowrap}',
    '.sfhb{display:flex;gap:3px}',
    '[data-sfx-panel] button{background:var(--card);color:var(--tx);border:1px solid var(--bd);border-radius:8px;min-height:36px;padding:5px 4px;font-size:12px;cursor:pointer;font-family:inherit;line-height:1.15;-webkit-appearance:none}',
    '[data-sfx-panel] button:active{background:var(--ac);color:#fff}',
    '[data-sfx-panel] button.on{background:var(--ac);color:#fff}',
    '[data-sfx-panel] button.danger{background:var(--red);color:#fff;border-color:var(--red)}',
    '[data-sfx-panel] button.danger.on{background:var(--green);border-color:var(--green)}',
    '[data-sfx-head] button{min-height:30px;min-width:30px;padding:0;background:rgba(255,255,255,.15);color:#fff;border:0;border-radius:7px;font-size:13px;font-weight:700}',
    '#sfbody{padding:8px}',
    '.sfrow{display:flex;align-items:center;gap:8px}',
    '#sfs{font-size:24px;font-weight:800;line-height:1}',
    '#sflab{font-size:11px;color:var(--mu);flex:1}',
    '#sfspin{width:12px;height:12px;border:2px solid var(--bd);border-top-color:var(--ac2);border-radius:50%;opacity:0;flex-shrink:0}',
    '#sfspin.on{opacity:1;animation:sfr .8s linear infinite}@keyframes sfr{to{transform:rotate(360deg)}}',
    '#sfbest{margin:4px 0;font-size:14px;font-weight:700;color:var(--ac2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sfln{display:flex;justify-content:space-between;padding:4px 7px;margin:2px 0;background:var(--card);border-radius:6px;font-size:11px;border-left:3px solid var(--ac)}',
    '.sfln:nth-child(2){border-left-color:rgba(96,165,250,.6)}',
    '#sfpv{display:flex;flex-wrap:wrap;gap:3px;margin:4px 0;font-size:11px}',
    '#sfpv span{background:var(--card);border:1px solid var(--bd);border-radius:9px;padding:1px 6px;font-size:10px}',
    '#sfg{width:100%;height:32px;background:var(--card);border-radius:6px;display:block;margin:4px 0}',
    '#sfi{color:var(--mu);font-size:10px;min-height:12px;word-break:break-word;line-height:1.3}',
    '.sfgrid{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:5px}',
    '.sfgrid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;margin-top:4px}',
    '#sfapinfo{font-size:10px;color:var(--mu);margin-top:3px;min-height:12px;text-align:center;line-height:1.3}',
    '[data-sfx-bub]{width:42px;height:42px;border-radius:50%;background:linear-gradient(135deg,#2563eb,#60a5fa);color:#fff;font-weight:800;font-size:12px;display:none;align-items:center;justify-content:center;box-shadow:0 4px 16px rgba(0,0,0,.5);border:2px solid rgba(255,255,255,.4);cursor:pointer}',
    '[data-sfx-fab]{width:50px;height:50px;border-radius:50%;background:linear-gradient(135deg,#2563eb,#60a5fa);color:#fff;font-weight:800;font-size:16px;display:none;align-items:center;justify-content:center;box-shadow:0 4px 20px rgba(0,0,0,.6);border:2px solid rgba(255,255,255,.5);cursor:pointer;z-index:2147483001}',
    '[data-sfx-bar]{position:fixed;z-index:2147482990;width:8px;border-radius:4px;background:#0f1d3d;overflow:hidden;pointer-events:none;display:none;box-shadow:0 0 0 1px rgba(255,255,255,.25)}',
    '[data-sfx-barw]{position:absolute;left:0;right:0;background:#f1f5f9;transition:height .35s ease}',
    '[data-sfx-toast]{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483100;background:#1d4ed8;color:#fff;font:12px/1.4 system-ui,sans-serif;padding:9px 14px;border-radius:18px;box-shadow:0 4px 16px rgba(0,0,0,.5);max-width:calc(100vw - 32px);text-align:center;pointer-events:none}',
    '[data-sfx-dbg]{position:fixed;z-index:2147482995;left:4px;bottom:4px;background:rgba(11,27,58,.94);color:#e6efff;font:10px/1.35 ui-monospace,monospace;padding:6px 8px;border-radius:6px;max-width:calc(100vw - 8px);display:none;white-space:pre-wrap;word-break:break-all;pointer-events:none}',
    '@media (max-width:520px){[data-sfx-panel] button{min-height:42px;font-size:13px}[data-sfx-head] button{min-height:34px;min-width:34px}}',
    '[data-sfx-panel]{bottom:calc(8px + env(safe-area-inset-bottom,0px))!important}'
  ].join('\n');
  document.head.appendChild(css);

  /* ============================================================
   * UI
   * ============================================================ */
  var panel = document.createElement('div');
  panel.setAttribute('data-sfx', '');
  panel.setAttribute('data-sfx-panel', '');
  panel.innerHTML =
    '<div id="sfz">' +
      '<div data-sfx-head>' +
        '<b>♞ Stockfish v12</b>' +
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
        '<div id="sflines"></div>' +
        '<div id="sfpv"></div>' +
        '<svg id="sfg" viewBox="0 0 200 32" preserveAspectRatio="none"></svg>' +
        '<div id="sfi">Đang tải…</div>' +
        '<div class="sfgrid">' +
          '<button data-act="follow">Theo bàn: Bật</button>' +
          '<button data-act="turn">Lượt: Tự động</button>' +
          '<button data-act="mpv">Dòng: 2</button>' +
          '<button data-act="arrows">Mũi tên: Bật</button>' +
        '</div>' +
        '<div class="sfgrid3">' +
          '<button data-act="auto" class="danger">Auto: Tắt</button>' +
          '<button data-act="automode">Mạnh</button>' +
          '<button data-act="autodepth">D16</button>' +
        '</div>' +
        '<div class="sfgrid3">' +
          '<button data-act="weakness">Yếu: Tắt</button>' +
          '<button data-act="farm" class="danger">Farm: Tắt</button>' +
          '<button data-act="reset">Reset</button>' +
        '</div>' +
        '<div id="sfapinfo"></div>' +
        '<div class="sfgrid3">' +
          '<button data-act="stealth">Stealth</button>' +
          '<button data-act="debug">Debug</button>' +
          '<button data-act="panic" class="danger">PANIC</button>' +
        '</div>' +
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
    toastTimer = setTimeout(function () { d.remove(); }, ms || 3000);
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

  var autoPlay = 'off', autoPlayDepth = 16, autoPlayBusy = false;
  var autoPlayLastFen = '', autoPlayTimer = null, autoPlayFailCount = 0;
  var autoPlayStartedAt = 0, autoPlayHistory = [], hiddenSince = 0;
  var lastAttemptFen = '', lastAttemptTime = 0;

  var farmElo = false, farmGames = 0, farmTimer = null, farmBusy = false;

  var circuit = { tripped: false, reason: '', failStreak: 0, lastCheck: 0 };

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function rnd(min, max) { return min + Math.random() * (max - min); }
  function rndInt(min, max) { return Math.floor(rnd(min, max + 1)); }

  /* ============================================================
   * CIRCUIT BREAKER
   * ============================================================ */
  function checkCircuitBreaker() {
    var now = Date.now();
    if (now - circuit.lastCheck < 1500) return circuit.tripped;
    circuit.lastCheck = now;
    if (STEALTH.detectCaptcha) {
      var cap = document.querySelector('.captcha, [class*="captcha"], iframe[src*="captcha"], iframe[src*="hcaptcha"]');
      if (cap) return tripCircuit('Captcha');
    }
    if (STEALTH.detectWarning) {
      var warn = document.querySelector('.warning-banner, .fair-play-warning, [class*="fair-play"], [class*="anti-cheat"]');
      if (warn) return tripCircuit('Cảnh báo');
    }
    if (STEALTH.detectDisconnect) {
      var disc = document.querySelector('.disconnect, .connection-lost, [class*="offline"]');
      if (disc) return tripCircuit('Mất kết nối');
    }
    return false;
  }
  function tripCircuit(reason) {
    if (circuit.tripped) return true;
    circuit.tripped = true;
    circuit.reason = reason;
    if (autoPlay !== 'off') setAutoPlay('off');
    if (farmElo) setFarmElo(false);
    toast('⛔ ' + reason, 5000);
    if (HAS_VIBRATE && cfg.vibrate) { try { navigator.vibrate([100, 50, 100]); } catch (e) {} }
    return true;
  }
  function resetCircuit() {
    circuit.tripped = false; circuit.reason = ''; circuit.failStreak = 0;
  }

  /* ============================================================
   * RATE LIMIT + SESSION
   * ============================================================ */
  function rateLimitOk() {
    if (autoPlay === 'off' && !farmElo) return true;
    var now = Date.now();
    autoPlayHistory = autoPlayHistory.filter(function (t) { return now - t < 60000; });
    if (autoPlayHistory.length >= STEALTH.maxMovesPerMin) return false;
    if (autoPlayHistory.length) {
      var last = autoPlayHistory[autoPlayHistory.length - 1];
      if (now - last < STEALTH.minDelayMs) return false;
    }
    return true;
  }
  function recordMove() { autoPlayHistory.push(Date.now()); }

  function sessionGuardOk() {
    if (autoPlay === 'off' && !farmElo) return true;
    var now = Date.now();
    if (autoPlayStartedAt && now - autoPlayStartedAt > STEALTH.autoOffAfterMin * 60000) {
      tripCircuit('Chạy quá ' + STEALTH.autoOffAfterMin + ' phút');
      return false;
    }
    if (document.hidden && hiddenSince && now - hiddenSince > STEALTH.pauseOnHiddenMin * 60000) {
      tripCircuit('Tab ẩn quá lâu');
      return false;
    }
    return true;
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) hiddenSince = Date.now(); else hiddenSince = 0;
  });

  /* ============================================================
   * PANIC
   * ============================================================ */
  function panic() {
    setAutoPlay('off');
    setFarmElo(false);
    stopEngine();
    cfg.min = true; save(); applyCfg();
    resetCircuit();
    panel.style.display = 'none';
    fab.style.display = 'none';
    bub.style.display = 'none';
    bar.style.display = 'none';
    arrowSvg.style.display = 'none';
    dbg.style.display = 'none';
    toast('🛑 PANIC — Alt+Shift+Z khôi phục', 5000);
    if (HAS_VIBRATE) { try { navigator.vibrate([200, 100, 200]); } catch (e) {} }
  }

  addEventListener('keydown', function (e) {
    if (e.key === STEALTH.panicKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (autoPlay !== 'off' || farmElo) { e.preventDefault(); panic(); }
      return;
    }
    if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault(); closed = false; cfg.min = false; save(); applyCfg();
      toast('Đã khôi phục', 1500); return;
    }
    if (!e.altKey) return;
    var kk = e.key.toLowerCase();
    if (kk === 's') { e.preventDefault(); if (!isAnalysis()) return; if (!closed && !cfg.min) cfg.min = true; else { cfg.min = false; closed = false; } save(); applyCfg(); }
    else if (kk === 'r') { e.preventDefault(); cache.clear(); lastFen = ''; autoPlayLastFen = ''; toast('Đã reset', 1500); }
    else if (kk === 'f') { e.preventDefault(); setFollow(!follow); }
    else if (kk === 'x') { e.preventDefault(); if (autoPlay !== 'off') setAutoPlay('off'); if (farmElo) setFarmElo(false); }
  });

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
    setBtn('stealth', 'Stealth', cfg.stealth);
    setBtn('weakness', 'Yếu: ' + ({ off: 'Tắt', mild: 'Nhẹ', normal: 'Vừa', weak: 'Yếu' })[cfg.weakness], cfg.weakness !== 'off');
    setBtn('farm', 'Farm: ' + (farmElo ? 'Bật' : 'Tắt'), farmElo);
    setBtn('autodepth', 'D' + autoPlayDepth);
    setBtn('debug', 'Debug', cfg.debug);
    dbg.style.display = cfg.debug ? 'block' : 'none';
    setPos(cfg.r, cfg.b);
    visibility();
  }
  function setPos(r, b) {
    panel.style.right = r + 'px'; panel.style.bottom = b + 'px';
    bub.style.right = r + 'px'; bub.style.bottom = b + 'px';
    fab.style.right = r + 'px'; fab.style.bottom = b + 'px';
  }
  function visibility() {
    var on = isAnalysis() && !closed;
    if (!on) { panel.style.display = 'none'; bub.style.display = 'none'; fab.style.display = 'none'; return; }
    if (cfg.min) {
      panel.style.display = 'none';
      if (IS_SMALL || HAS_TOUCH) { fab.style.display = 'flex'; bub.style.display = 'none'; }
      else { bub.style.display = 'flex'; fab.style.display = 'none'; }
    } else {
      panel.style.display = 'block'; bub.style.display = 'none'; fab.style.display = 'none';
    }
  }

  /* ============================================================
   * BUTTON EVENTS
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
      case 'close': closed = true; setFollow(false); stopAutoPlay(); setFarmElo(false); visibility(); break;
      case 'follow': setFollow(!follow); break;
      case 'turn':
        turnPref = turnPref === 'auto' ? 'w' : turnPref === 'w' ? 'b' : 'auto';
        lastFen = ''; autoPlayLastFen = '';
        btn.textContent = 'Lượt: ' + (turnPref === 'auto' ? 'Tự động' : turnPref === 'w' ? 'Trắng' : 'Đen');
        break;
      case 'mpv': cfg.mpv = cfg.mpv >= 3 ? 1 : cfg.mpv + 1; save(); applyCfg(); lastFen = ''; break;
      case 'arrows': cfg.arrows = !cfg.arrows; save(); applyCfg(); lastKey = ''; break;
      case 'debug': cfg.debug = !cfg.debug; save(); applyCfg(); updateDebug(); break;
      case 'reset': cache.clear(); lastFen = ''; autoPlayLastFen = ''; toast('Đã reset', 1500); break;
      case 'weakness':
        var wk = ['off', 'mild', 'normal', 'weak'];
        cfg.weakness = wk[(wk.indexOf(cfg.weakness) + 1) % wk.length];
        save(); applyCfg(); break;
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
        var opts = [10, 12, 14, 16, 18, 20];
        var i = opts.indexOf(autoPlayDepth);
        autoPlayDepth = opts[(i + 1) % opts.length];
        btn.textContent = 'D' + autoPlayDepth;
        break;
      case 'stealth': cfg.stealth = !cfg.stealth; save(); applyCfg(); break;
      case 'farm':
        if (!farmElo) {
          if (!confirm('⚠️ Auto Farm Elo:\n- Chỉ chạy trên bot/unrated\n- Sẽ tự đánh nhiều ván liên tiếp\n- Có thể vi phạm ToS nếu rated\n\nTiếp tục?')) return;
        }
        setFarmElo(!farmElo);
        break;
      case 'panic': panic(); break;
    }
  });

  function setFollow(on) {
    follow = on; lastFen = ''; jobToken++;
    var b = panel.querySelector('[data-act="follow"]');
    if (b) { b.textContent = 'Theo bàn: ' + (on ? 'Bật' : 'Tắt'); b.classList.toggle('on', on); }
    if (!on) {
      arrowLines = []; badge = null; lastKey = '';
      stopEngine(); hideOverlay(); stopAutoPlay(); setFarmElo(false);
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
      cfg.r = Math.max(0, Math.min(window.innerWidth - 48, sr - dx));
      cfg.b = Math.max(0, Math.min(window.innerHeight - 48, sb - dy));
      setPos(cfg.r, cfg.b);
    }
    function end() { if (!down) return; down = false; if (moved) save(); else if (onTap) onTap(); }
    if (HAS_POINTER) {
      handle.addEventListener('pointerdown', function (e) {
        if (e.target.tagName === 'BUTTON') return;
        pid = e.pointerId;
        try { handle.setPointerCapture(pid); } catch (x) {}
        start(e.clientX, e.clientY); e.preventDefault();
      });
      handle.addEventListener('pointermove', function (e) { if (e.pointerId !== pid) return; move(e.clientX, e.clientY); });
      handle.addEventListener('pointerup', function (e) { if (e.pointerId !== pid) return; pid = null; end(); });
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
    if (e.mate !== undefined && e.mate !== 0) return (e.mate > 0 ? 1 : -1) * (10000 - Math.abs(e.mate) * 10);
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
   * CHESS.JS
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
        s.onload = function () { if (typeof Chess !== 'undefined') resolve(); else tryNext(); };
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
      .then(function (arr) { if (Array.isArray(arr)) names = arr.map(function (f) { return f.name; }); })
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
          var sc = function (n) { return (/19/.test(n) ? 4 : 0) + (/lite/i.test(n) ? 2 : 0) + (/single/i.test(n) ? 1 : 0); };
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
            fetch(BASE + n, { method: 'HEAD' }).then(function (r) { if (r.ok) resolve(n); else tryNext(); }).catch(tryNext);
          }
          tryNext();
        });
      })
      .then(function (js) {
        if (!js) throw new Error('không thấy Stockfish');
        ENGINE_JS = BASE + js;
        if (!ENGINE_WASM) ENGINE_WASM = BASE + js.replace(/\.js$/i, '.wasm');
        ENGINE_NAME = js;
      });
  }

  function initEngine() {
    detectEngine().then(function () {
      var blob = new Blob(["importScripts('" + ENGINE_JS + "');"], { type: 'application/javascript' });
      worker = new Worker(URL.createObjectURL(blob) + '#' + ENGINE_WASM);
      worker.onerror = function () { say('Không tải được engine'); };
      worker.onmessage = onWorkerMsg;
      worker.postMessage('uci');
    }).catch(function (e) { say('Lỗi engine'); });
  }

  function onWorkerMsg(e) {
    var line = String(e.data);
    var p = line.split(' ');
    if (line === 'uciok') {
      worker.postMessage('setoption name Hash value 16');
      ready = true;
      say('Engine: ' + ENGINE_NAME);
      lastFen = '';
      toast('Stockfish sẵn sàng', 1500);
      return;
    }
    if (!active) return;
    if (p[0] === 'info' && p.indexOf('score') > 0 && line.indexOf('bound') < 0 && p.indexOf('pv') > 0) {
      var i = p.indexOf('score');
      var pv = p.indexOf('pv');
      var mp = p.indexOf('multipv') > 0 ? parseInt(p[p.indexOf('multipv') + 1], 10) : 1;
      active.m[mp] = {
        t: p[i + 1], v: parseInt(p[i + 2], 10),
        d: parseInt(p[p.indexOf('depth') + 1], 10),
        pv: p.slice(pv + 1, pv + 9)
      };
      var now = Date.now();
      if (now - lastInfoTime >= INFO_THROTTLE_MS) {
        lastInfoTime = now;
        if (active.onInfo) active.onInfo(active.m);
      }
    } else if (p[0] === 'bestmove') {
      var a = active; active = null;
      if (a) a.res({ m: a.m, best: p[1] === '(none)' ? null : p[1] });
      drainPending();
    }
  }
  function drainPending() { if (pending.length) { var f = pending.shift(); try { f(); } catch (e) {} } }
  function stopEngine() { while (pending.length) { var f = pending.shift(); try { f(); } catch (e) {} } if (active && worker) worker.postMessage('stop'); }
  function search(fen, depth, onInfo) {
    var c;
    try { c = new Chess(fen); } catch (e) { return Promise.resolve({ term: { cp: 0 }, m: {}, best: null }); }
    if (c.in_checkmate()) return Promise.resolve({ term: { mate: 0, cp: c.turn() === 'w' ? -10000 : 10000 }, m: {}, best: null });
    if (c.in_draw() || c.in_stalemate()) return Promise.resolve({ term: { cp: 0 }, m: {}, best: null });
    return new Promise(function (res) {
      if (!ready) return res({ m: {}, best: null });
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
    var el = document.querySelector('[data-fen], .fen-input, input.fen, textarea.fen');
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
        var f = (c.game && c.game.getFEN && c.game.getFEN()) || (c.board && (c.board.fen || (c.board.getFEN && c.board.getFEN())));
        if (f && f.split(' ').length >= 4) return f;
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
        return isBottom ? (flipped ? 'b' : 'w') : (flipped ? 'w' : 'b');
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
  function castlingFromPieces(grid) {
    var cs = '';
    if (grid[7][4] === 'K') { if (grid[7][7] === 'R') cs += 'K'; if (grid[7][0] === 'R') cs += 'Q'; }
    if (grid[0][4] === 'k') { if (grid[0][7] === 'r') cs += 'k'; if (grid[0][0] === 'r') cs += 'q'; }
    return cs || '-';
  }
  function buildFen(grid, turn) {
    var rows = [];
    for (var r = 0; r < 8; r++) {
      var o = '', n = 0;
      for (var c = 0; c < 8; c++) {
        var p = grid[r][c];
        if (p) { if (n) { o += n; n = 0; } o += p; } else n++;
      }
      if (n) o += n;
      rows.push(o);
    }
    return rows.join('/') + ' ' + turn + ' ' + castlingFromPieces(grid) + ' - 0 1';
  }
  function readBoard() {
    var now = Date.now();
    if (cachedBoard && now - cachedBoardTime < 50) return cachedBoard;
    var f = fenFromBoardAttr() || fenFromDomInput() || fenFromWindowState();
    if (f && f.split(' ').length >= 4) {
      lastFenSource = 'attr';
      cachedBoard = f; cachedBoardTime = now;
      return f;
    }
    var grid = readPieces(); if (!grid) { cachedBoard = null; cachedBoardTime = now; return null; }
    var turn = determineTurn(grid);
    lastFenSource = 'grid';
    var out = buildFen(grid, turn);
    cachedBoard = out; cachedBoardTime = now;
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
  function hideOverlay() { arrowSvg.style.display = 'none'; bar.style.display = 'none'; lastKey = ''; }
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
    var key = [r.left | 0, r.top | 0, r.width | 0, fl ? 1 : 0, cfg.arrows ? 1 : 0, arrowLines.join(','), badge ? (badge.sq + badge.sym) : ''].join('|');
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
           '<text x="' + bx2 + '" y="' + (by2 + rad * .36) + '" text-anchor="middle" font-size="' + (rad * 1.05) +
           '" font-weight="800" font-family="system-ui" fill="#fff">' + badge.sym + '</text>';
    }
    arrowSvg.innerHTML = g + '</g>';
  }
  function scheduleOverlay() {
    if (lastOverlayRaf) return;
    lastOverlayRaf = requestAnimationFrame(function () {
      lastOverlayRaf = 0; lastKey = ''; drawOverlay();
    });
  }

  /* ============================================================
   * UI UPDATE
   * ============================================================ */
  function drawGraph() {
    var svg = $('sfg');
    if (!svg) return;
    var pts = [];
    for (var i = 0; i < hist.length; i++) if (hist[i].ev) pts.push([i, hist[i].ev]);
    if (pts.length < 2) {
      svg.innerHTML = '<line x1="0" x2="200" y1="16" y2="16" stroke="#3b82f655" stroke-width=".6"/>';
      return;
    }
    var n = hist.length - 1;
    function y(e) { return 16 - Math.max(-800, Math.min(800, num(e))) / 800 * 14; }
    var dparts = [];
    for (var j = 0; j < pts.length; j++) dparts.push(((pts[j][0] / n) * 196 + 2).toFixed(1) + ',' + y(pts[j][1]).toFixed(1));
    var l = pts[pts.length - 1];
    svg.innerHTML = '<line x1="0" x2="200" y1="16" y2="16" stroke="#3b82f655" stroke-width=".6"/>' +
      '<polyline points="' + dparts.join(' ') + '" fill="none" stroke="#60a5fa" stroke-width="1.4"/>' +
      '<circle cx="' + ((l[0] / n) * 196 + 2) + '" cy="' + y(l[1]) + '" r="2.2" fill="#fff" stroke="#3b82f6"/>';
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
      var pvS = pvSan(fen, lines[0].pv).slice(0, 5);
      var pvHtml = '';
      for (var j = 0; j < pvS.length; j++) pvHtml += '<span>' + pvS[j] + '</span>';
      var pvEl = $('sfpv'); if (pvEl) pvEl.innerHTML = pvHtml;
      arrowLines = [];
      for (var m = 0; m < lines.length; m++) arrowLines.push(lines[m].pv[0]);
    }
    if (hist.length && hist[hist.length - 1].fen === fen) hist[hist.length - 1].ev = ev;
    drawGraph();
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
  }

  function updateDebug() {
    if (!cfg.debug) return;
    dbg.innerHTML =
      '<b>Src:</b> ' + (lastFenSource || '?') + ' <b>Ready:</b> ' + (ready ? 'Y' : 'N') + '\n' +
      '<b>FEN:</b> ' + (lastFen || '—') + '\n' +
      '<b>Page:</b> ' + pageKind() + ' <b>Pref:</b> ' + turnPref + '\n' +
      '<b>Auto:</b> ' + autoPlay + ' <b>Busy:</b> ' + (autoPlayBusy ? 'Y' : 'N') + ' <b>Fail:</b> ' + autoPlayFailCount + '\n' +
      '<b>Farm:</b> ' + (farmElo ? 'ON (' + farmGames + ')' : 'off') + '\n' +
      '<b>My:</b> ' + (myColor() || '?') + ' <b>Turn:</b> ' + (isMyTurn(lastFen) ? 'Y' : 'N') + '\n' +
      '<b>CB:</b> ' + (circuit.tripped ? 'TRIP:' + circuit.reason : 'OK');
  }

  /* ============================================================
   * ANALYZE
   * ============================================================ */
  function toLines(m, fen) {
    var o = [];
    for (var kk = 1; kk <= cfg.mpv; kk++) if (m[kk]) o.push({ ev: whiteScore(m[kk], fen), pv: m[kk].pv });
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
    if (!valid) { if (spin) spin.classList.remove('on'); updateDebug(); return say('FEN lỗi'); }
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
    else { arrowLines = []; if ($('sfbest')) $('sfbest').textContent = 'Tốt nhất: …'; if ($('sflines')) $('sflines').innerHTML = ''; if ($('sfpv')) $('sfpv').innerHTML = ''; }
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
        if ($('sfs')) { $('sfs').textContent = fmt(r.term); $('sfs').style.color = colorOf(r.term); }
        if ($('sflab')) $('sflab').textContent = label(r.term);
        if ($('sfbest')) $('sfbest').textContent = 'Kết thúc';
        if ($('sflines')) $('sflines').innerHTML = '';
        if ($('sfpv')) $('sfpv').innerHTML = '';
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
      for (var j = hist.length - 1; j >= 0; j--) if (hist[j].fen === f) { i = j; break; }
      if (i >= 0) hist.length = i + 1;
      else hist = [{ fen: f, ev: null }];
    }
    if (hist.length > 100) hist.shift();
    badge = null; classified = ''; lastKey = ''; prevFen = f;
  }

  /* ============================================================
   * SQUARE FINDER — đa selector
   * ============================================================ */
  function squareEl(name) {
    var bd = boardEl(); if (!bd) return null;
    var file = 'abcdefgh'.indexOf(name[0]);
    var rank = parseInt(name[1], 10);

    // 1. data-square
    var el = bd.querySelector('[data-square="' + name + '"]');
    if (el) return el;

    // 2. .square-XY
    el = bd.querySelector('.square-' + (file + 1) + rank);
    if (el) return el;

    // 3. Fallback scan
    var squares = bd.querySelectorAll('[class*="square-"]');
    for (var i = 0; i < squares.length; i++) {
      var cl = squares[i].className;
      var m = cl.match(/(?:^|\s)square-(\d)(\d)(?:\s|$)/);
      if (!m) continue;
      if (parseInt(m[1], 10) - 1 === file && parseInt(m[2], 10) === rank) return squares[i];
    }
    return null;
  }
  function squareCenter(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  function jitterPoint(p) {
    if (!STEALTH.jitterPx) return p;
    return { x: p.x + rnd(-STEALTH.jitterPx, STEALTH.jitterPx), y: p.y + rnd(-STEALTH.jitterPx, STEALTH.jitterPx) };
  }

  /* ============================================================
   * FIRE EVENT — CHỈ 1 loại
   * ============================================================ */
  function fireEvent(el, type, x, y) {
    // Nếu có PointerEvent → CHỈ pointer, không bắn mouse/touch
    if (HAS_POINTER) {
      try {
        el.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, composed: true,
          clientX: x, clientY: y, button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          pointerId: 1, pointerType: IS_MOBILE ? 'touch' : 'mouse', isPrimary: true
        }));
      } catch (e) {}
      return;
    }
    // Mobile không pointer → touch
    if (HAS_TOUCH && IS_MOBILE) {
      var tt = type === 'pointerdown' ? 'touchstart' : type === 'pointerup' ? 'touchend' : 'touchmove';
      try {
        var touch = new Touch({ identifier: Date.now(), target: el, clientX: x, clientY: y, pageX: x, pageY: y });
        el.dispatchEvent(new TouchEvent(tt, {
          bubbles: true, cancelable: true, composed: true,
          touches: tt === 'touchend' ? [] : [touch],
          targetTouches: tt === 'touchend' ? [] : [touch],
          changedTouches: [touch]
        }));
      } catch (e) {}
      return;
    }
    // Desktop không pointer → mouse
    try {
      el.dispatchEvent(new MouseEvent(type.replace('pointer', 'mouse'), {
        bubbles: true, cancelable: true, composed: true,
        clientX: x, clientY: y, button: 0,
        buttons: type === 'pointerup' ? 0 : 1
      }));
    } catch (e) {}
  }

  /* ============================================================
   * MOVE EXECUTION — 3 phương pháp
   * ============================================================ */
  function tryDragMove(uci) {
    return new Promise(function (resolve) {
      var from = squareEl(uci.slice(0, 2));
      var to = squareEl(uci.slice(2, 4));
      if (!from || !to) return resolve(false);
      var p1 = jitterPoint(squareCenter(from));
      var p2 = jitterPoint(squareCenter(to));

      // pointerdown trên from
      fireEvent(from, 'pointerdown', p1.x, p1.y);

      setTimeout(function () {
        // pointermove trên document
        fireEvent(document, 'pointermove', p1.x + 6, p1.y + 6);

        setTimeout(function () {
          var steps = 4;
          var i = 0;
          function stepMove() {
            if (i >= steps) {
              // pointerup trên to
              fireEvent(to, 'pointerup', p2.x, p2.y);
              setTimeout(function () {
                // Backup pointerup trên document
                fireEvent(document, 'pointerup', p2.x, p2.y);
                resolve(true);
              }, 30);
              return;
            }
            var ratio = (i + 1) / steps;
            var mx = p1.x + (p2.x - p1.x) * ratio;
            var my = p1.y + (p2.y - p1.y) * ratio;
            fireEvent(document, 'pointermove', mx, my);
            i++;
            setTimeout(stepMove, 25);
          }
          stepMove();
        }, 50);
      }, 50);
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
      setTimeout(function () {
        fireEvent(from, 'pointerup', p1.x, p1.y);
        setTimeout(function () {
          fireEvent(to, 'pointerdown', p2.x, p2.y);
          setTimeout(function () {
            fireEvent(to, 'pointerup', p2.x, p2.y);
            resolve(true);
          }, 50);
        }, 120);
      }, 50);
    });
  }

  function tryClickMoveSlow(uci) {
    return new Promise(function (resolve) {
      var from = squareEl(uci.slice(0, 2));
      var to = squareEl(uci.slice(2, 4));
      if (!from || !to) return resolve(false);
      var p1 = jitterPoint(squareCenter(from));
      var p2 = jitterPoint(squareCenter(to));

      fireEvent(from, 'pointerdown', p1.x, p1.y);
      setTimeout(function () {
        fireEvent(from, 'pointerup', p1.x, p1.y);
        setTimeout(function () {
          fireEvent(to, 'pointerdown', p2.x, p2.y);
          setTimeout(function () {
            fireEvent(to, 'pointerup', p2.x, p2.y);
            resolve(true);
          }, 80);
        }, 200);
      }, 80);
    });
  }

  /* ============================================================
   * WAIT FEN CHANGE — so sánh pieces
   * ============================================================ */
  function waitFenChange(fenBefore, timeout) {
    return new Promise(function (resolve) {
      var start = Date.now();
      var piecesBefore = fenBefore.split(' ')[0];
      function check() {
        var f = null;
        try { f = readBoard(); } catch (e) {}
        if (f && f.split(' ')[0] !== piecesBefore) return resolve(true);
        if (Date.now() - start > timeout) return resolve(false);
        setTimeout(check, 150);
      }
      check();
    });
  }

  /* ============================================================
   * PERFORM MOVE — retry 3 cách
   * ============================================================ */
  async function performMove(uci, fenBefore) {
    var methods = [
      { fn: tryDragMove,      name: 'drag' },
      { fn: tryClickMove,     name: 'click' },
      { fn: tryClickMoveSlow, name: 'click-slow' }
    ];
    for (var i = 0; i < methods.length; i++) {
      try {
        var dispatched = await methods[i].fn(uci);
        if (!dispatched) continue;
        var changed = await waitFenChange(fenBefore, 4000);
        if (changed) return true;
        await sleep(400);
      } catch (e) {}
    }
    return false;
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
      if (Math.abs(bestVal - val) <= w.maxLoss) candidates.push(result.m[i].pv[0]);
    }
    if (!candidates.length) return result.best;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function humanDelay(clockSec) {
    var base = cfg.timeManage ? 1200 : 600;
    if (clockSec !== null && clockSec !== undefined) {
      if (clockSec < 10) base = 350;
      else if (clockSec < 30) base = 700;
    }
    return base * (0.6 + Math.random() * 0.8);
  }

  /* ============================================================
   * AUTO-RESIGN
   * ============================================================ */
  function checkAutoResign(ev) {
    if (!cfg.autoResign || (autoPlay === 'off' && !farmElo)) return false;
    var v = num(ev);
    var me = myColor();
    if (me === 'w' && v < -1500) return tryResign();
    if (me === 'b' && v > 1500) return tryResign();
    return false;
  }
  function tryResign() {
    var btn = document.querySelector('[data-cy="resign"], .resign-button, button[aria-label*="Resign"], button[aria-label*="resign"]');
    if (btn) {
      try { btn.click(); } catch (e) {}
      tripCircuit('Thua nặng → resign');
      return true;
    }
    return false;
  }

  /* ============================================================
   * AUTO-PLAY MAIN (FIXED)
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

  function setAutoPlayInfo(t) { var el = $('sfapinfo'); if (el) el.textContent = t; }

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
    autoPlayBusy = false;
    lastAttemptFen = '';
    setAutoPlayInfo(mode === 'off' ? '' : 'Sẵn sàng');

    if (mode !== 'off') {
      if (!autoPlayStartedAt) autoPlayStartedAt = Date.now();
      if (!autoPlayTimer) autoPlayTimer = setInterval(autoPlayTick, 600);
    } else {
      if (autoPlayTimer) { clearInterval(autoPlayTimer); autoPlayTimer = null; }
      autoPlayStartedAt = 0;
      autoPlayHistory = [];
      setAutoPlayInfo('');
    }
  }
  function stopAutoPlay() { if (autoPlay !== 'off') setAutoPlay('off'); }

  function autoPlayTick() {
    if (autoPlay === 'off' || autoPlayBusy) return;
    if (!follow || !ready || closed) return;
    if (!isAnalysis()) return;
    if (document.hidden) return;
    if (cfg.stealth && checkCircuitBreaker()) return;
    if (cfg.stealth && !sessionGuardOk()) return;
    if (cfg.stealth && !rateLimitOk()) return;

    var fen = null;
    try { fen = readBoard(); } catch (e) { return; }
    if (!fen) return;
    if (fen === autoPlayLastFen) return;
    if (fen === lastAttemptFen && Date.now() - lastAttemptTime < 3000) return;
    if (!isMyTurn(fen)) return;
    if (lastEval && checkAutoResign(lastEval)) return;

    lastAttemptFen = fen;
    lastAttemptTime = Date.now();
    autoPlayBusy = true;
    setAutoPlayInfo('Đang tính…');

    (async function () {
      try {
        await sleep(AUTO_STABLE_MS);
        var f2 = null;
        try { f2 = readBoard(); } catch (e) {}
        if (!f2 || f2 !== fen) return;

        var depth = autoPlay === 'human' ? Math.min(autoPlayDepth, 14) : autoPlayDepth;
        if (cfg.weakness !== 'off') depth = Math.max(10, depth - 2);

        var result = await search(fen, depth, null);
        if (!result || !result.best) {
          setAutoPlayInfo('Không tìm được nước');
          return;
        }

        var uci = pickMoveFromMpv(result, fen);
        var delay = autoPlay === 'human' ? humanDelay(clockSeconds()) : rnd(400, 1000);
        setAutoPlayInfo('Đi: ' + san(fen, uci));
        if (HAS_VIBRATE && cfg.vibrate) { try { navigator.vibrate(25); } catch (e) {} }

        await sleep(delay);
        var ok = await performMove(uci, fen);

        if (ok) {
          autoPlayLastFen = fen;
          var after = null;
          try { after = readBoard(); } catch (e) {}
          if (after) autoPlayLastFen = after;
          autoPlayFailCount = 0;
          lastAttemptFen = '';
          recordMove();
          setAutoPlayInfo('✓ ' + san(fen, uci));
        } else {
          autoPlayFailCount++;
          circuit.failStreak++;
          setAutoPlayInfo('✗ click fail (' + autoPlayFailCount + '/5)');
          if (autoPlayFailCount >= STEALTH.maxConsecutiveFail) {
            tripCircuit('Click fail 5 lần liên tiếp');
          }
        }
      } catch (e) {
        setAutoPlayInfo('Lỗi: ' + (e && e.message));
        autoPlayFailCount++;
      } finally {
        autoPlayBusy = false;
        if (autoPlay === 'once' && autoPlayFailCount === 0) setAutoPlay('off');
      }
    })();
  }

  /* ============================================================
   * AUTO FARM ELO
   * ============================================================ */
  function isRatedGame() {
    var p = location.pathname.toLowerCase();
    if (/\/play\/computer/.test(p)) return false;
    if (/\/play\/online/.test(p)) {
      var rated = document.querySelector('[class*="rated"]:not([class*="unrated"]), [data-cy*="rated"]:not([data-cy*="unrated"])');
      if (rated) return true;
      var unrated = document.querySelector('[class*="unrated"], [data-cy*="unrated"]');
      if (unrated) return false;
      return true;
    }
    return false;
  }
  function findRematchButton() {
    var selectors = [
      '[data-cy="new-game"]', '[data-cy="rematch"]',
      '.game-over-modal button[class*="primary"]',
      '.game-over-buttons button', '.new-game-button', '.rematch-button',
      'button[aria-label*="Rematch"]', 'button[aria-label*="New Game"]', 'button[aria-label*="Play again"]'
    ];
    for (var i = 0; i < selectors.length; i++) {
      var b = document.querySelector(selectors[i]);
      if (b && b.offsetParent !== null) return b;
    }
    return null;
  }
  function isGameOver() {
    return !!(
      document.querySelector('.game-over-modal, .game-result, [data-cy="game-over"], .result-modal') ||
      document.querySelector('.result-row, [class*="game-result"]')
    );
  }
  function setFarmElo(on) {
    farmElo = on;
    applyCfg();
    if (on) {
      if (isRatedGame()) {
        if (!confirm('⚠️ CẢNH BÁO: Có thể là game RATED.\nFarm Elo trên rated = VI PHẠM ToS, dễ bị khóa.\n\nVẫn tiếp tục?')) {
          farmElo = false; applyCfg(); return;
        }
      }
      if (autoPlay === 'off') setAutoPlay('best');
      farmGames = 0;
      setAutoPlayInfo('🌾 Farm đang chạy…');
      toast('🌾 Auto Farm Elo bật', 3000);
      farmTimer = setInterval(farmTick, 2000);
    } else {
      if (farmTimer) { clearInterval(farmTimer); farmTimer = null; }
      setAutoPlayInfo('');
    }
  }
  function farmTick() {
    if (!farmElo || farmBusy) return;
    if (document.hidden) return;
    if (cfg.stealth && checkCircuitBreaker()) return;
    if (farmGames >= FARM_MAX_GAMES) {
      setFarmElo(false);
      toast('🌾 Đã đạt ' + FARM_MAX_GAMES + ' ván — dừng', 5000);
      return;
    }
    farmBusy = true;
    (async function () {
      try {
        if (isGameOver()) {
          var rematch = findRematchButton();
          if (rematch) {
            setAutoPlayInfo('🌾 Ván ' + (farmGames + 1) + ' — rematch…');
            try { rematch.click(); } catch (e) {}
            farmGames++;
            await sleep(FARM_REMATCH_DELAY);
            autoPlayLastFen = ''; lastFen = ''; prevFen = ''; hist = []; cache.clear(); lastAttemptFen = '';
            if (autoPlay === 'off') setAutoPlay('best');
          } else {
            var newGame = document.querySelector('[data-cy="new-game"], .new-game-button, button[aria-label*="New Game"]');
            if (newGame) {
              try { newGame.click(); } catch (e) {}
              farmGames++;
              await sleep(FARM_REMATCH_DELAY);
              autoPlayLastFen = ''; lastFen = ''; prevFen = ''; hist = []; cache.clear(); lastAttemptFen = '';
              if (autoPlay === 'off') setAutoPlay('best');
            } else {
              setAutoPlayInfo('🌾 Không tìm thấy rematch');
            }
          }
        } else {
          if (autoPlay === 'off') { setAutoPlay('best'); setAutoPlayInfo('🌾 Farm: bật auto'); }
          var fen = null;
          try { fen = readBoard(); } catch (e) {}
          if (fen && isMyTurn(fen) && !autoPlayBusy) autoPlayTick();
        }
      } catch (e) {
        setAutoPlayInfo('Farm lỗi: ' + (e && e.message));
      } finally {
        farmBusy = false;
      }
    })();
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
          loadChessJs().then(function () { initEngine(); }).catch(function () { say('Lỗi chess.js'); });
        }
        lastFen = ''; prevFen = ''; hist = [];
      } else {
        jobToken++; arrowLines = []; badge = null;
        stopEngine(); hideOverlay(); stopAutoPlay(); setFarmElo(false);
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

  var baseInterval = IS_MOBILE ? 500 : 350;
  var idleInterval = 1000;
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
  else if (!sessionStorage.getItem('sf_toast_v12')) {
    sessionStorage.setItem('sf_toast_v12', '1');
    setTimeout(function () { toast('SF v12 sẵn sàng — Auto-click fixed', 4000); }, 800);
  }

  scheduleTick();
  addEventListener('resize', scheduleOverlay, { passive: true });
  addEventListener('scroll', function () { scheduleOverlay(); }, { passive: true, capture: true });

  var moTimer = null;
  var mo = new MutationObserver(function () {
    if (!isAnalysis() || closed || cfg.min) return;
    if (moTimer) return;
    moTimer = setTimeout(function () { moTimer = null; tick(); }, 200);
  });
  if (document.body) mo.observe(document.body, { childList: true, subtree: true });
})();
