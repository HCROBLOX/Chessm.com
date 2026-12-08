// ==UserScript==
// @name         Chess.com Live Analysis - Stockfish Lite (Blue UI)
// @namespace    local-stockfish-analysis
// @version      5.0.0
// @description  Phân tích chess.com bằng Stockfish lite: mũi tên, thanh đánh giá, phân loại nước đi, giao diện xanh dương. Chạy trên mọi trang chess.com (analysis, live, online, puzzle, vs bot).
// @match        https://*.chess.com/*
// @match        https://chess.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ===== CẤU HÌNH =====
  const GH_USER = 'HCROBLOX';
  const GH_REPO = 'Chessm.com';
  const GH_DIR  = '';
  const OWN_HOSTS = [];
  const ENGINE_FILE = '';
  const TARGET_DEPTH = 18;      // giảm nhẹ để mượt trên live
  const MIN_SHOW_DEPTH = 8;
  const CLASSIFY_DEPTH = 12;
  const LIVE_DEPTH = 14;        // độ sâu thấp hơn khi đang chơi live (tự động)
  // =====================

  if (window.__sfLive5) return;
  window.__sfLive5 = true;
  ['sfp', 'sfbub', 'sfbar', 'sfarrow', 'sftoast'].forEach(id => { const o = document.getElementById(id); if (o) o.remove(); });

  const ON_CHESSCOM = /(^|\.)chess\.com$/i.test(location.hostname);
  const isChesscomAnyPage = () => ON_CHESSCOM || OWN_HOSTS.includes(location.hostname);
  // Phát hiện ngữ cảnh: analysis / live / puzzle / bot / other
  function pageKind() {
    const p = location.pathname.toLowerCase();
    if (/\/analysis/.test(p)) return 'analysis';
    if (/\/play\/(computer|bot)/.test(p) || /\/vs-computer/.test(p)) return 'bot';
    if (/\/play\/online/.test(p) || /\/game\/live/.test(p) || /\/play\//.test(p)) return 'live';
    if (/\/puzzles?/.test(p)) return 'puzzle';
    if (/\/game\/daily/.test(p) || /\/daily/.test(p)) return 'daily';
    return 'other';
  }
  const isAnalysis = () => isChesscomAnyPage();

  const dir = GH_DIR.replace(/^\/|\/$/g, '');
  const BASE = 'https://' + GH_USER + '.github.io/' + GH_REPO + '/' + (dir ? dir + '/' : '');
  const FALLBACK = ['stockfish-19-lite-single.js', 'stockfish-lite-19-single.js', 'stockfish-lite.js', 'stockfish.js', 'stockfish-17.1-lite-single-03e3232.js', 'stockfish-nnue-16-single.js'];
  const CHESSJS = 'https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js';
  const NS = 'http://www.w3.org/2000/svg';

  /* ---------- Cài đặt lưu lại ---------- */
  const DEF = { r: 8, b: 8, scale: 1, theme: window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark', mpv: 3, arrows: true, min: false };
  let cfg = Object.assign({}, DEF);
  try { Object.assign(cfg, JSON.parse(localStorage.getItem('sf_cfg') || '{}')); } catch (e) {}
  const save = () => { try { localStorage.setItem('sf_cfg', JSON.stringify(cfg)); } catch (e) {} };

  /* ---------- Giao diện ---------- */
  const css = document.createElement('style');
  css.textContent = `
  #sfp,#sfbub{position:fixed;z-index:99999;font-family:system-ui,sans-serif;display:none;touch-action:none}
  #sfp.sfd{--bg:#0b1b3a;--card:#12285a;--tx:#e6efff;--mu:#8fb0e8;--ac:#3b82f6;--ac2:#60a5fa;--bd:#1e3a8a}
  #sfp.sfl{--bg:#eaf2ff;--card:#ffffff;--tx:#0b1b3a;--mu:#4b6aa8;--ac:#2563eb;--ac2:#3b82f6;--bd:#bcd3ff}
  #sfp{background:var(--bg);color:var(--tx);border:1px solid var(--bd);border-radius:14px;box-shadow:0 6px 24px #0008;overflow:hidden}
  #sfz{width:272px;zoom:var(--z,1)}
  #sfh{display:flex;justify-content:space-between;align-items:center;padding:8px 10px;background:linear-gradient(135deg,var(--ac),var(--ac2));color:#fff;cursor:grab}
  #sfh b{font-size:14px}.sfhb{display:flex;gap:4px}
  #sfp button{background:var(--card);color:var(--tx);border:1px solid var(--bd);border-radius:9px;min-height:36px;padding:6px 8px;font-size:13px;cursor:pointer}
  #sfp button:active{background:var(--ac);color:#fff}
  #sfh button{min-height:28px;min-width:28px;padding:0;background:#ffffff26;color:#fff;border:0;border-radius:8px;font-size:14px}
  #sfbody{padding:10px}
  .sfrow{display:flex;align-items:center;gap:8px}
  #sfs{font-size:30px;font-weight:800;transition:color .25s}
  #sflab{font-size:12px;color:var(--mu);flex:1}
  #sfspin{width:16px;height:16px;border:3px solid var(--bd);border-top-color:var(--ac2);border-radius:50%;opacity:0}
  #sfspin.on{opacity:1;animation:sfr .8s linear infinite}@keyframes sfr{to{transform:rotate(360deg)}}
  #sfbest{margin:6px 0;font-size:17px;font-weight:700;color:var(--ac2)}
  .sfln{display:flex;justify-content:space-between;padding:6px 9px;margin:3px 0;background:var(--card);border-radius:8px;font-size:13px;border-left:4px solid var(--ac)}
  .sfln:nth-child(2){border-left-color:#60a5fa99}.sfln:nth-child(3){border-left-color:#93c5fd66}
  #sfpv{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
  #sfpv span{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:3px 8px;font-size:12px}
  #sfg{width:100%;height:46px;background:var(--card);border-radius:8px;display:block;margin:6px 0}
  #sfi{color:var(--mu);font-size:11px;min-height:14px;word-break:break-word}
  .sfgrid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}
  #sfbub{width:48px;height:48px;border-radius:50%;background:linear-gradient(135deg,#2563eb,#60a5fa);color:#fff;font-weight:800;font-size:13px;
    display:none;align-items:center;justify-content:center;box-shadow:0 4px 16px #0008;border:2px solid #fff6;cursor:pointer}
  #sfbar{position:fixed;z-index:99997;width:11px;border-radius:6px;background:#0f1d3d;overflow:hidden;pointer-events:none;display:none;box-shadow:0 0 0 1px #fff4}
  #sfbarw{position:absolute;left:0;right:0;background:#f1f5f9;transition:height .35s ease}
  @keyframes sfin{from{opacity:0}to{opacity:1}}#sfarrow g{animation:sfin .25s}
  #sftoast{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:99999;background:#1d4ed8;color:#fff;font:13px system-ui,sans-serif;padding:8px 14px;border-radius:20px;box-shadow:0 4px 16px #0008;animation:sfin .2s}
  `;
  document.head.appendChild(css);

  const panel = document.createElement('div');
  panel.id = 'sfp';
  panel.innerHTML =
    '<div id="sfz"><div id="sfh"><b>♞ Stockfish</b><span class="sfhb"><button id="sfzm">−</button><button id="sfzp">+</button>' +
    '<button id="sfth">◐</button><button id="sfmin">—</button><button id="sfx">✕</button></span></div>' +
    '<div id="sfbody"><div class="sfrow"><div id="sfs">0.00</div><div id="sflab">Cân bằng</div><div id="sfspin"></div></div>' +
    '<div id="sfbest">Nước tốt nhất: …</div><div id="sflines"></div><div id="sfpv"></div>' +
    '<svg id="sfg" viewBox="0 0 200 46" preserveAspectRatio="none"></svg><div id="sfi">Đang tải…</div>' +
    '<div class="sfgrid"><button id="sfw">Theo bàn: Bật</button><button id="sfn">Lượt: Tự động</button>' +
    '<button id="sfl">Dòng: 3</button><button id="sfa">Mũi tên: Bật</button></div></div></div>';
  const bub = document.createElement('div'); bub.id = 'sfbub'; bub.textContent = '0.0';
  const bar = document.createElement('div'); bar.id = 'sfbar'; bar.innerHTML = '<div id="sfbarw"></div>';
  const arrowSvg = document.createElementNS(NS, 'svg');
  arrowSvg.id = 'sfarrow'; arrowSvg.style.cssText = 'position:fixed;pointer-events:none;z-index:99998;display:none';
  document.body.append(panel, bub, bar, arrowSvg);
  const $ = id => panel.querySelector('#' + id);
  const say = t => { $('sfi').textContent = t; };
  function toast(t) {
    const o = document.getElementById('sftoast'); if (o) o.remove();
    const d = document.createElement('div'); d.id = 'sftoast'; d.textContent = t;
    document.body.appendChild(d); setTimeout(() => d.remove(), 3500);
  }

  let follow = true, turnPref = 'auto', lastFen = '', jobToken = 0, closed = false, wasOn = false, booted = false;
  let worker = null, ready = false, active = null, pending = null, mpvApplied = 0, ENGINE_JS = '', ENGINE_WASM = '';
  let arrowLines = [], badge = null, lastKey = '', prevFen = '', hist = [], barPct = 50, classified = '';
  let lastMoveUci = '', moveHistory = [];
  const cache = new Map();

  /* ---------- Áp dụng cài đặt ---------- */
  function applyCfg() {
    panel.className = cfg.theme === 'light' ? 'sfl' : 'sfd';
    panel.querySelector('#sfz').style.setProperty('--z', cfg.scale);
    $('sfl').textContent = 'Dòng: ' + cfg.mpv;
    $('sfa').textContent = 'Mũi tên: ' + (cfg.arrows ? 'Bật' : 'Tắt');
    panel.style.right = bub.style.right = cfg.r + 'px';
    panel.style.bottom = bub.style.bottom = cfg.b + 'px';
    visibility();
  }
  function visibility() {
    const on = isAnalysis() && !closed;
    panel.style.display = on && !cfg.min ? 'block' : 'none';
    bub.style.display = on && cfg.min ? 'flex' : 'none';
  }
  $('sfzp').onclick = () => { cfg.scale = Math.min(1.6, +(cfg.scale + .1).toFixed(2)); save(); applyCfg(); };
  $('sfzm').onclick = () => { cfg.scale = Math.max(.6, +(cfg.scale - .1).toFixed(2)); save(); applyCfg(); };
  $('sfth').onclick = () => { cfg.theme = cfg.theme === 'dark' ? 'light' : 'dark'; save(); applyCfg(); };
  $('sfmin').onclick = () => { cfg.min = true; save(); applyCfg(); };
  $('sfx').onclick = () => { closed = true; setFollow(false); visibility(); };
  $('sfw').onclick = () => setFollow(!follow);
  $('sfn').onclick = () => { turnPref = turnPref === 'auto' ? 'w' : turnPref === 'w' ? 'b' : 'auto'; lastFen = ''; $('sfn').textContent = 'Lượt: ' + (turnPref === 'auto' ? 'Tự động' : turnPref === 'w' ? 'Trắng' : 'Đen'); };
  $('sfl').onclick = () => { cfg.mpv = cfg.mpv % 3 + 1; save(); applyCfg(); lastFen = ''; };
  $('sfa').onclick = () => { cfg.arrows = !cfg.arrows; save(); applyCfg(); lastKey = ''; };
  function setFollow(on) {
    follow = on; lastFen = ''; jobToken++;
    $('sfw').textContent = 'Theo bàn: ' + (on ? 'Bật' : 'Tắt');
    if (!on) { arrowLines = []; badge = null; lastKey = ''; stopEngine(); hideOverlay(); }
  }

  function draggable(el, handle, onTap) {
    let sx, sy, sr, sb, moved, down = false;
    handle.addEventListener('pointerdown', e => { if (e.target.tagName === 'BUTTON') return; down = true; moved = false; sx = e.clientX; sy = e.clientY; sr = cfg.r; sb = cfg.b; handle.setPointerCapture(e.pointerId); });
    handle.addEventListener('pointermove', e => {
      if (!down) return; const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) + Math.abs(dy) > 5) moved = true; if (!moved) return;
      cfg.r = Math.max(0, Math.min(innerWidth - 48, sr - dx)); cfg.b = Math.max(0, Math.min(innerHeight - 48, sb - dy));
      panel.style.right = bub.style.right = cfg.r + 'px'; panel.style.bottom = bub.style.bottom = cfg.b + 'px';
    });
    handle.addEventListener('pointerup', () => { if (!down) return; down = false; if (moved) save(); else if (onTap) onTap(); });
  }
  draggable(panel, panel.querySelector('#sfh'));
  draggable(bub, bub, () => { cfg.min = false; save(); applyCfg(); });

  /* ---------- Hàm tiện ích ---------- */
  const num = e => e.mate !== undefined && e.mate !== 0 ? (e.mate > 0 ? 1 : -1) * (10000 - Math.abs(e.mate) * 10) : e.cp;
  const fmt = e => !e ? '–' : e.mate === 0 ? '#' : e.mate !== undefined ? (e.mate > 0 ? '+' : '-') + 'M' + Math.abs(e.mate) : (e.cp > 0 ? '+' : '') + (e.cp / 100).toFixed(2);
  const whiteScore = (s, fen) => { const g = fen.split(' ')[1] === 'w' ? 1 : -1; return s.t === 'mate' ? { mate: s.v * g } : { cp: s.v * g }; };
  function label(e) {
    if (e.mate === 0) return 'Chiếu hết';
    if (e.mate !== undefined) return e.mate > 0 ? 'Trắng chiếu hết' : 'Đen chiếu hết';
    const a = Math.abs(e.cp); if (a < 30) return 'Cân bằng';
    const s = e.cp > 0 ? 'Trắng' : 'Đen';
    return a < 100 ? s + ' hơi hơn' : a < 300 ? s + ' hơn' : s + ' thắng thế';
  }
  const colorOf = e => { const v = num(e); return v > 30 ? '#4ade80' : v < -30 ? '#f87171' : '#93c5fd'; };
  const san = (fen, u) => { const m = new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return m ? m.san : u; };
  function pvSan(fen, pv) { const c = new Chess(fen), o = []; for (const u of pv) { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); if (!m) break; o.push(m.san); } return o; }

  /* ---------- Engine ---------- */
  const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('bị chặn hoặc lỗi mạng')); document.head.appendChild(s); });
  async function detectEngine() {
    let names = [];
    try { const r = await fetch('https://api.github.com/repos/' + GH_USER + '/' + GH_REPO + '/contents/' + dir); if (r.ok) names = (await r.json()).map(f => f.name); } catch (e) {}
    let js = '';
    if (ENGINE_FILE) {
      try { const r = await fetch(BASE + ENGINE_FILE, { method: 'HEAD' }); if (r.ok) { js = ENGINE_FILE; ENGINE_WASM = BASE + ENGINE_FILE.replace(/\.js$/i, '.wasm'); } } catch (e) {}
    }
    if (!js && names.length) {
      const sc = n => (/19/.test(n) ? 4 : 0) + (/lite/i.test(n) ? 2 : 0) + (/single/i.test(n) ? 1 : 0);
      js = names.filter(n => /stockfish.*\.js$/i.test(n) && !/worker/i.test(n)).sort((a, b) => sc(b) - sc(a))[0] || '';
      if (js) { const stem = js.replace(/\.js$/i, ''); const w = names.find(n => n === stem + '.wasm') || names.find(n => /lite.*\.wasm$/i.test(n)) || names.find(n => /\.wasm$/i.test(n)); if (w) ENGINE_WASM = BASE + w; }
    }
    if (!js) { for (const n of FALLBACK) { try { const r = await fetch(BASE + n, { method: 'HEAD' }); if (r.ok) { js = n; break; } } catch (e) {} } if (js) ENGINE_WASM = BASE + js.replace(/\.js$/i, '.wasm'); }
    if (!js) throw new Error('không thấy file Stockfish trong ' + BASE);
    ENGINE_JS = BASE + js;
  }
  async function initEngine() {
    try { await detectEngine(); } catch (e) { return say('Lỗi dò engine: ' + e.message); }
    try { worker = new Worker(URL.createObjectURL(new Blob(["importScripts('" + ENGINE_JS + "');"], { type: 'application/javascript' })) + '#' + ENGINE_WASM); }
    catch (e) { return say('Không tạo được Worker: ' + e.message); }
    worker.onerror = () => say('Không tải được engine (URL sai, thiếu .wasm hoặc bị chặn).');
    worker.onmessage = e => {
      const line = String(e.data), p = line.split(' ');
      if (line === 'uciok') { worker.postMessage('setoption name Hash value 32'); ready = true; say('Engine: ' + ENGINE_JS.split('/').pop()); lastFen = ''; return; }
      if (!active) return;
      if (p[0] === 'info' && p.includes('score') && !line.includes('bound') && p.includes('pv')) {
        const i = p.indexOf('score'), pv = p.indexOf('pv'), mp = p.includes('multipv') ? +p[p.indexOf('multipv') + 1] : 1;
        active.m[mp] = { t: p[i + 1], v: +p[i + 2], d: +p[p.indexOf('depth') + 1], pv: p.slice(pv + 1, pv + 9) };
        if (active.onInfo) active.onInfo(active.m);
      } else if (p[0] === 'bestmove') {
        const a = active; active = null; a.res({ m: a.m, best: p[1] === '(none)' ? null : p[1] });
        if (pending) { const f = pending; pending = null; f(); }
      }
    };
    worker.postMessage('uci');
  }
  function stopEngine() { pending = null; if (active && worker) worker.postMessage('stop'); }
  function search(fen, depth, onInfo) {
    const c = new Chess(fen);
    if (c.in_checkmate()) return Promise.resolve({ term: { mate: 0, cp: c.turn() === 'w' ? -10000 : 10000 }, m: {}, best: null });
    if (c.in_draw() || c.in_stalemate()) return Promise.resolve({ term: { cp: 0 }, m: {}, best: null });
    return new Promise(res => {
      if (!ready) return res({ m: {}, best: null });
      const start = () => {
        if (mpvApplied !== cfg.mpv) { worker.postMessage('setoption name MultiPV value ' + cfg.mpv); mpvApplied = cfg.mpv; }
        active = { fen, res, onInfo, m: {} }; worker.postMessage('position fen ' + fen); worker.postMessage('go depth ' + depth);
      };
      if (active) { pending = start; worker.postMessage('stop'); } else start();
    });
  }

  /* ---------- Đọc bàn cờ chess.com ---------- */
  const boardEl = () => document.querySelector('wc-chess-board, chess-board, .board');
  const sqOf = el => Array.from(el.classList).map(c => /^square-(\d)(\d)$/.exec(c)).find(Boolean);
  const sqName = m => 'abcdefgh'[+m[1] - 1] + m[2];

  function readPieces() {
    const bd = boardEl(); if (!bd) return null;
    const pcs = bd.querySelectorAll('.piece'); if (!pcs.length) return null;
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    pcs.forEach(el => {
      const pt = Array.from(el.classList).find(c => /^[wb][pnbrqk]$/.test(c)), s = sqOf(el);
      if (pt && s) grid[8 - +s[2]][+s[1] - 1] = pt[0] === 'w' ? pt[1].toUpperCase() : pt[1];
    });
    return grid;
  }

  // Nguồn 1: highlight trên bàn (chỉ khi click)
  function turnFromHighlight(grid) {
    const bd = boardEl(); if (!bd) return null;
    for (const h of bd.querySelectorAll('.highlight')) {
      const s = sqOf(h), p = s && grid[8 - +s[2]][+s[1] - 1];
      if (p) return p === p.toUpperCase() ? 'b' : 'w';
    }
    return null;
  }
  // Nguồn 2: move-list (lịch sử nước đi) — chính xác nhất trên live
  function turnFromMoveList() {
    const nodes = document.querySelectorAll('.move-list .node, .vertical-move-list .node, .play-controller-move-list .node, [data-cy="move-list"] .node');
    if (!nodes.length) return null;
    // đếm số nước đã đi → lượt kế tiếp
    let count = 0;
    nodes.forEach(n => { if (n.querySelector('.node-highlight-content, .move-san') || n.textContent.trim().match(/^[a-hNBRQKOx=\-+#]/)) count++; });
    return count % 2 === 0 ? 'w' : 'b';
  }
  // Nguồn 3: clock — đồng hồ đang chạy là bên đi
  function turnFromClock() {
    const clocks = document.querySelectorAll('.clock, .clock-component');
    if (!clocks.length) return null;
    for (const c of clocks) {
      const cls = c.className || '';
      if (/clock-player-turn|running|active/.test(cls)) {
        // clock đầu tiên là đối thủ (top), clock thứ hai là mình (bottom)
        // nhưng trên live, bên đang chạy là bên đi
        const idx = Array.from(clocks).indexOf(c);
        const bd = boardEl(); const flipped = bd && bd.classList.contains('flipped');
        const isBottom = (idx === clocks.length - 1);
        // nếu không flipped: bottom = Trắng; nếu flipped: bottom = Đen
        if (isBottom) return flipped ? 'b' : 'w';
        return flipped ? 'w' : 'b';
      }
    }
    return null;
  }
  // Nguồn 4: chess.com FEN trong DOM (analysis, review, daily)
  function fenFromDom() {
    // Analysis: chess.com đôi khi lưu FEN trong input/textarea/attribute
    const el = document.querySelector('[data-fen], .fen-input, input.fen, textarea.fen');
    if (el) {
      const f = el.value || el.getAttribute('data-fen') || el.textContent;
      if (f && f.split(' ').length >= 4) return f.trim();
    }
    return null;
  }

  function determineTurn(grid) {
    if (turnPref !== 'auto') return turnPref;
    // Ưu tiên: highlight > move-list > clock > mặc định
    return turnFromHighlight(grid) || turnFromMoveList() || turnFromClock() || 'w';
  }

  function buildFen(grid, turn) {
    const rows = grid.map(r => { let o = '', n = 0; r.forEach(p => { if (p) { if (n) o += n; n = 0; o += p; } else n++; }); return o + (n || ''); });
    // castling: chỉ suy ra nếu vua + xe còn ở vị trí gốc (an toàn)
    let cs = '';
    if (grid[7][4] === 'K') { if (grid[7][7] === 'R') cs += 'K'; if (grid[7][0] === 'R') cs += 'Q'; }
    if (grid[0][4] === 'k') { if (grid[0][7] === 'r') cs += 'k'; if (grid[0][0] === 'r') cs += 'q'; }
    // en passant: bỏ qua (chess.com không expose dễ dàng) — engine vẫn chạy đúng vì không có ep
    return rows.join('/') + ' ' + turn + ' ' + (cs || '-') + ' - 0 1';
  }

  function readBoard() {
    const grid = readPieces(); if (!grid) return null;
    const turn = determineTurn(grid);
    return buildFen(grid, turn);
  }

  function highlightSquares() { const bd = boardEl(); return bd ? Array.from(bd.querySelectorAll('.highlight')).map(sqOf).filter(Boolean).map(sqName) : []; }
  function relate(prev, cur) {
    const hs = highlightSquares(), pl = cur.split(' ')[0]; if (hs.length < 2 || !prev) return null;
    for (const a of hs) for (const b of hs) if (a !== b) {
      const t = new Chess(prev), m = t.move({ from: a, to: b, promotion: 'q' });
      if (m && t.fen().split(' ')[0] === pl) return { from: a, to: b, color: m.color, uci: a + b + (m.promotion || '') };
    }
    return null;
  }

  /* ---------- Vẽ overlay ---------- */
  function hideOverlay() { arrowSvg.style.display = 'none'; bar.style.display = 'none'; lastKey = ''; }
  function drawOverlay() {
    const bd = boardEl();
    if (!bd || !isAnalysis() || closed || !follow) return hideOverlay();
    const r = bd.getBoundingClientRect(); if (r.width < 50) return hideOverlay();
    const fl = bd.classList.contains('flipped');
    bar.style.cssText = 'display:block;left:' + (r.left + 3) + 'px;top:' + (r.top + 3) + 'px;height:' + (r.height - 6) + 'px';
    const w = $('sfbar') || bar.firstChild; w.style.height = barPct + '%'; w.style.top = fl ? '0' : 'auto'; w.style.bottom = fl ? 'auto' : '0';
    const key = [r.left | 0, r.top | 0, r.width | 0, fl, cfg.arrows, JSON.stringify(arrowLines), JSON.stringify(badge)].join('|');
    if (key === lastKey) return; lastKey = key;
    const sq = r.width / 8;
    arrowSvg.style.cssText = 'position:fixed;pointer-events:none;z-index:99998;display:block;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
    arrowSvg.setAttribute('viewBox', '0 0 ' + r.width + ' ' + r.height);
    const pos = n => { let c = n.charCodeAt(0) - 97, rk = 8 - +n[1]; if (fl) { c = 7 - c; rk = 7 - rk; } return [(c + .5) * sq, (rk + .5) * sq]; };
    const cols = ['rgba(37,99,235,.92)', 'rgba(96,165,250,.62)', 'rgba(147,197,253,.45)'], wid = [.15, .11, .08];
    let g = '<g>';
    if (cfg.arrows) for (let i = Math.min(arrowLines.length, 3) - 1; i >= 0; i--) {
      const u = arrowLines[i]; if (!u) continue;
      const [x1, y1] = pos(u.slice(0, 2)), [x2, y2] = pos(u.slice(2, 4));
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
      const hw = sq * (.22 - i * .03), hl = sq * .34, bx = x2 - ux * hl, by = y2 - uy * hl, px = -uy, py = ux;
      g += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + bx + '" y2="' + by + '" stroke="' + cols[i] + '" stroke-width="' + sq * wid[i] + '" stroke-linecap="round"/>' +
        '<polygon fill="' + cols[i] + '" stroke="' + cols[i] + '" stroke-linejoin="round" stroke-width="3" points="' + x2 + ',' + y2 + ' ' + (bx + px * hw) + ',' + (by + py * hw) + ' ' + (bx - px * hw) + ',' + (by - py * hw) + '"/>';
    }
    if (badge) {
      const [cx, cy] = pos(badge.sq), rad = sq * .2, bx2 = cx + sq * .32, by2 = cy - sq * .32;
      g += '<circle cx="' + bx2 + '" cy="' + by2 + '" r="' + rad + '" fill="' + badge.col + '" stroke="#fff" stroke-width="2"/>' +
        '<text x="' + bx2 + '" y="' + (by2 + rad * .36) + '" text-anchor="middle" font-size="' + rad * 1.05 + '" font-weight="800" font-family="system-ui" fill="#fff">' + badge.sym + '</text>';
    }
    arrowSvg.innerHTML = g + '</g>';
  }

  /* ---------- Cập nhật UI ---------- */
  function drawGraph() {
    const svg = $('sfg'), pts = hist.map((h, i) => h.ev ? [i, h.ev] : null).filter(Boolean);
    if (pts.length < 2) { svg.innerHTML = '<line x1="0" x2="200" y1="23" y2="23" stroke="#3b82f655" stroke-width=".6"/>'; return; }
    const n = hist.length - 1, y = e => 23 - Math.max(-800, Math.min(800, num(e))) / 800 * 20;
    const d = pts.map(p => (p[0] / n * 196 + 2).toFixed(1) + ',' + y(p[1]).toFixed(1)).join(' '), l = pts[pts.length - 1];
    svg.innerHTML = '<line x1="0" x2="200" y1="23" y2="23" stroke="#3b82f655" stroke-width=".6"/><polyline points="' + d + '" fill="none" stroke="#60a5fa" stroke-width="1.6"/>' +
      '<circle cx="' + (l[0] / n * 196 + 2) + '" cy="' + y(l[1]) + '" r="2.6" fill="#fff" stroke="#3b82f6"/>';
  }
  function show(fen, ev, lines, depth) {
    $('sfs').textContent = fmt(ev); $('sfs').style.color = colorOf(ev); $('sflab').textContent = label(ev);
    bub.textContent = fmt(ev).replace('+', '');
    const v = Math.max(-1500, Math.min(1500, num(ev))); barPct = 50 + 50 * (2 / (1 + Math.exp(-.004 * v)) - 1);
    if (lines.length && lines[0].pv[0]) {
      $('sfbest').textContent = 'Nước tốt nhất: ' + san(fen, lines[0].pv[0]);
      $('sflines').innerHTML = lines.map((l, i) => '<div class="sfln"><span>' + (i + 1) + '. ' + san(fen, l.pv[0]) + '</span><b>' + fmt(l.ev) + '</b></div>').join('');
      $('sfpv').innerHTML = pvSan(fen, lines[0].pv).slice(0, 6).map(s => '<span>' + s + '</span>').join('');
      arrowLines = lines.map(l => l.pv[0]);
    }
    const h = hist[hist.length - 1]; if (h && h.fen === fen) h.ev = ev;
    drawGraph(); say('Độ sâu ' + depth + ' · ' + lines.length + ' dòng'); drawOverlay();
  }
  function classify(fen, ev) {
    const h = hist[hist.length - 1], pv = hist[hist.length - 2];
    if (!h || h.fen !== fen || !h.mv || !pv) return;
    const pd = cache.get(pv.fen); if (!pd) return;
    const loss = (num(pd.ev) - num(ev)) * (h.mv.color === 'w' ? 1 : -1), best = h.mv.uci === pd.lines[0].pv[0];
    let b = null;
    if (best && loss <= 15) b = { sym: '★', col: '#16a34a' };
    else if (loss <= 30) b = { sym: '✓', col: '#0ea5e9' };
    else if (loss <= 70) b = null;
    else if (loss <= 150) b = { sym: '?!', col: '#eab308' };
    else if (loss <= 300) b = { sym: '?', col: '#f97316' };
    else b = { sym: '??', col: '#dc2626' };
    badge = b ? { sq: h.mv.to, sym: b.sym, col: b.col } : null; classified = fen; lastKey = '';
  }

  /* ---------- Phân tích ---------- */
  const toLines = (m, fen) => { const o = []; for (let k = 1; k <= cfg.mpv; k++) if (m[k]) o.push({ ev: whiteScore(m[k], fen), pv: m[k].pv }); return o; };
  function currentDepth() {
    // live thì dùng depth thấp hơn để mượt
    return pageKind() === 'analysis' ? TARGET_DEPTH : LIVE_DEPTH;
  }
  async function analyze(fen) {
    const t = ++jobToken; $('sfspin').classList.add('on');
    if (!new Chess().validate_fen(fen).valid) { $('sfspin').classList.remove('on'); return say('Thế cờ đọc được không hợp lệ.'); }
    const hit = cache.get(fen);
    const DEPTH = currentDepth();
    if (hit && hit.depth >= DEPTH && hit.n === cfg.mpv) { show(fen, hit.ev, hit.lines, hit.depth); classify(fen, hit.ev); $('sfspin').classList.remove('on'); return; }
    if (hit) show(fen, hit.ev, hit.lines, hit.depth); else { arrowLines = []; $('sfbest').textContent = 'Nước tốt nhất: …'; $('sflines').innerHTML = ''; $('sfpv').innerHTML = ''; }
    const r = await search(fen, DEPTH, m => {
      if (t !== jobToken || !follow || !m[1] || m[1].d < MIN_SHOW_DEPTH) return;
      const lines = toLines(m, fen), ev = lines[0].ev; show(fen, ev, lines, m[1].d);
      cache.set(fen, { ev, lines, depth: m[1].d, n: cfg.mpv });
      if (m[1].d >= CLASSIFY_DEPTH && classified !== fen) classify(fen, ev);
    });
    if (t !== jobToken) return;
    $('sfspin').classList.remove('on');
    if (r.term) { arrowLines = []; $('sfs').textContent = fmt(r.term); $('sfs').style.color = colorOf(r.term); $('sflab').textContent = label(r.term); $('sfbest').textContent = 'Thế cờ kết thúc'; $('sflines').innerHTML = ''; $('sfpv').innerHTML = ''; return; }
    if (follow && r.m[1]) { const lines = toLines(r.m, fen); cache.set(fen, { ev: lines[0].ev, lines, depth: Math.max(r.m[1].d, DEPTH), n: cfg.mpv }); if (classified !== fen) classify(fen, lines[0].ev); }
  }
  function positionChanged(f) {
    const rel = relate(prevFen, f);
    if (rel) hist.push({ fen: f, ev: null, mv: rel });
    else { const i = hist.findIndex(h => h.fen === f); if (i >= 0) hist.length = i + 1; else hist = [{ fen: f, ev: null }]; }
    if (hist.length > 150) hist.shift();
    badge = null; classified = ''; lastKey = ''; prevFen = f;
  }

  /* ---------- Vòng lặp chính ---------- */
  let lastReadError = 0;
  function tick() {
    const on = isAnalysis() && !closed;
    if (on !== wasOn) {
      wasOn = on; visibility();
      if (on) {
        if (!booted) { booted = true; loadScript(CHESSJS).then(initEngine).catch(e => say('Không tải được chess.js: ' + e.message)); }
        lastFen = ''; prevFen = ''; hist = [];
      } else { jobToken++; arrowLines = []; badge = null; stopEngine(); hideOverlay(); }
    }
    if (!on) return;
    drawOverlay();
    if (!follow || !ready || typeof Chess === 'undefined') return;
    let f = null;
    try { f = readBoard(); } catch (e) {
      const now = Date.now();
      if (now - lastReadError > 5000) { lastReadError = now; say('Lỗi đọc bàn: ' + e.message); }
      return;
    }
    if (f && f !== lastFen) { positionChanged(f); lastFen = f; analyze(f); }
  }

  applyCfg();
  console.log('[Stockfish script] đã nạp, trang:', location.pathname, '· loại:', pageKind());
  if (!isAnalysis()) {
    toast('Stockfish đã nạp nhưng domain này chưa có trong OWN_HOSTS.');
  } else {
    // thông báo nhẹ khi mở lần đầu
    if (!sessionStorage.getItem('sf_toast_shown')) {
      sessionStorage.setItem('sf_toast_shown', '1');
      setTimeout(() => toast('Stockfish sẵn sàng — ' + pageKind()), 800);
    }
  }
  setInterval(tick, 250);
  addEventListener('resize', () => { lastKey = ''; drawOverlay(); });
  addEventListener('scroll', () => { lastKey = ''; drawOverlay(); }, true);
  // Theo dõi DOM thay đổi để cập nhật nhanh hơn (debounce bằng tick 250ms)
  const mo = new MutationObserver(() => {});
  if (document.body) mo.observe(document.body, { childList: true, subtree: true });
})();
