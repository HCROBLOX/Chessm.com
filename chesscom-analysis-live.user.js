// ==UserScript==
// @name         Chess.com Analysis Live - Stockfish Lite
// @namespace    local-stockfish-analysis
// @version      2.0.0
// @description  Tự đọc bàn Analysis của chess.com, phân tích nhanh bằng Stockfish lite và vẽ mũi tên nước tốt nhất. Chỉ chạy ở trang Analysis.
// @match        https://www.chess.com/analysis*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ===== CẤU HÌNH: điền repo GitHub (đã bật GitHub Pages) chứa file Stockfish lite .js + .wasm =====
  const GH_USER = 'TENBAN';
  const GH_REPO = 'TENREPO';
  const GH_DIR  = '';          // thư mục trong repo, '' nếu ở gốc
  const TARGET_DEPTH = 22;     // engine chạy tới độ sâu này, mũi tên cập nhật liên tục trong lúc chạy
  const MIN_ARROW_DEPTH = 8;   // vẽ mũi tên sớm từ độ sâu này để cảm giác nhanh
  // ==================================================================================================

  if (!location.pathname.startsWith('/analysis')) return; // không bao giờ chạy ở trang chơi
  if (document.getElementById('sfp')) return;

  const dir = GH_DIR.replace(/^\/|\/$/g, '');
  const BASE = 'https://' + GH_USER + '.github.io/' + GH_REPO + '/' + (dir ? dir + '/' : '');
  const FALLBACK = ['stockfish-lite.js', 'stockfish.js', 'stockfish-17.1-lite-single-03e3232.js', 'stockfish-nnue-16-single.js'];
  const CHESSJS = 'https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js';
  const NS = 'http://www.w3.org/2000/svg';

  /* ---------- Giao diện ---------- */
  const css = document.createElement('style');
  css.textContent =
    '#sfp{position:fixed;right:6px;bottom:6px;z-index:99999;width:min(250px,80vw);background:#262421;color:#e8e6e3;' +
    'font:13px system-ui,sans-serif;padding:8px;border-radius:8px;box-shadow:0 2px 12px #000a}' +
    '#sfp button{background:#3c3a37;color:#e8e6e3;border:0;border-radius:5px;padding:7px;font-size:13px}' +
    '#sfp button.g{background:#81b64c;color:#fff;font-weight:700}' +
    '.sfr{display:flex;gap:5px;margin-top:6px}.sfr>*{flex:1}' +
    '#sfs{font-size:26px;font-weight:700}#sfbest{font-size:16px;font-weight:700;color:#81b64c}' +
    '#sfi{color:#989795;font-size:11px;min-height:28px;word-break:break-word}';
  document.head.appendChild(css);

  const panel = document.createElement('div');
  panel.id = 'sfp';
  panel.innerHTML =
    '<div style="display:flex;justify-content:space-between"><b>Stockfish Lite</b><span><span id="sfm">—</span> <span id="sfx">✕</span></span></div>' +
    '<div id="sfs">0.00</div><div id="sfbest">Nước tốt nhất: …</div><div id="sfi">Đang tải…</div>' +
    '<div class="sfr" id="sfbtns"><button class="g" id="sfw">Theo bàn: Bật</button><button id="sfn">Lượt: Tự động</button></div>';
  document.body.appendChild(panel);
  const $ = id => panel.querySelector('#' + id);
  const say = t => { $('sfi').textContent = t; };

  let follow = true, turnPref = 'auto', arrowUci = null, lastFen = '', jobToken = 0;
  let worker = null, ready = false, active = null, pending = null, ENGINE_JS = '', ENGINE_WASM = '';
  const cache = new Map(); // fen -> {ev, best, depth}

  $('sfx').onclick = () => { follow = false; if (worker) worker.terminate(); arrowSvg.remove(); panel.remove(); };
  $('sfm').onclick = () => { const b = $('sfbtns').style.display === 'none'; $('sfbtns').style.display = b ? 'flex' : 'none'; $('sfm').textContent = b ? '—' : '+'; };
  $('sfw').onclick = () => setFollow(!follow);
  $('sfn').onclick = () => {
    turnPref = turnPref === 'auto' ? 'w' : turnPref === 'w' ? 'b' : 'auto'; lastFen = '';
    $('sfn').textContent = 'Lượt: ' + (turnPref === 'auto' ? 'Tự động' : turnPref === 'w' ? 'Trắng' : 'Đen');
  };
  function setFollow(on) {
    follow = on; lastFen = ''; jobToken++;
    $('sfw').textContent = 'Theo bàn: ' + (on ? 'Bật' : 'Tắt');
    if (!on) { arrowUci = null; drawArrow(); if (active && worker) worker.postMessage('stop'); }
  }

  /* ---------- Tải chess.js và engine ---------- */
  const loadScript = src => new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok;
    s.onerror = () => no(new Error('bị chặn hoặc lỗi mạng')); document.head.appendChild(s);
  });

  async function detectEngine() {
    let names = [];
    try { const r = await fetch('https://api.github.com/repos/' + GH_USER + '/' + GH_REPO + '/contents/' + dir); if (r.ok) names = (await r.json()).map(f => f.name); } catch (e) {}
    let js = '';
    if (names.length) {
      const sc = n => (/lite/i.test(n) ? 2 : 0) + (/single/i.test(n) ? 1 : 0);
      js = names.filter(n => /stockfish.*\.js$/i.test(n) && !/worker/i.test(n)).sort((a, b) => sc(b) - sc(a))[0] || '';
      if (js) {
        const stem = js.replace(/\.js$/i, '');
        const w = names.find(n => n === stem + '.wasm') || names.find(n => /lite.*\.wasm$/i.test(n)) || names.find(n => /\.wasm$/i.test(n));
        if (w) ENGINE_WASM = BASE + w;
      }
    }
    if (!js) {
      for (const n of FALLBACK) { try { const r = await fetch(BASE + n, { method: 'HEAD' }); if (r.ok) { js = n; break; } } catch (e) {} }
      if (js) ENGINE_WASM = BASE + js.replace(/\.js$/i, '.wasm');
    }
    if (!js) throw new Error('không thấy file Stockfish trong ' + BASE);
    ENGINE_JS = BASE + js;
  }

  const whiteScore = (s, fen) => { const g = fen.split(' ')[1] === 'w' ? 1 : -1; return s.t === 'mate' ? { mate: s.v * g } : { cp: s.v * g }; };
  const fmt = e => !e ? '–' : e.mate === 0 ? '#' : e.mate !== undefined ? (e.mate > 0 ? '+' : '-') + 'M' + Math.abs(e.mate) : (e.cp > 0 ? '+' : '') + (e.cp / 100).toFixed(2);
  const san = (fen, u) => { const m = new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return m ? m.san : u; };

  async function initEngine() {
    try { await detectEngine(); } catch (e) { return say('Lỗi dò engine: ' + e.message); }
    try {
      const blob = new Blob(["importScripts('" + ENGINE_JS + "');"], { type: 'application/javascript' });
      worker = new Worker(URL.createObjectURL(blob) + '#' + ENGINE_WASM); // wasm truyền qua hash
    } catch (e) { return say('Không tạo được Worker: ' + e.message); }
    worker.onerror = () => say('Không tải được engine (URL sai hoặc chess.com chặn CSP).');
    worker.onmessage = e => {
      const line = String(e.data), p = line.split(' ');
      if (line === 'uciok') { worker.postMessage('setoption name Hash value 32'); ready = true; say('Engine: ' + ENGINE_JS.split('/').pop()); lastFen = ''; return; }
      if (!active) return;
      if (p[0] === 'info' && p.includes('score') && !line.includes('bound') && p.includes('pv')) {
        const i = p.indexOf('score'), pv = p.indexOf('pv');
        const raw = { t: p[i + 1], v: +p[i + 2], d: +p[p.indexOf('depth') + 1], pv: p.slice(pv + 1, pv + 6) };
        active.last = raw; if (active.onInfo) active.onInfo(whiteScore(raw, active.fen), raw);
      } else if (p[0] === 'bestmove') {
        const a = active; active = null;
        a.res({ ev: a.last ? whiteScore(a.last, a.fen) : null, best: p[1] === '(none)' ? null : p[1], depth: a.last ? a.last.d : 0 });
        if (pending) { const f = pending; pending = null; f(); }
      }
    };
    worker.postMessage('uci');
  }

  function search(fen, depth, onInfo) {
    const c = new Chess(fen);
    if (c.in_checkmate()) return Promise.resolve({ ev: { mate: 0, cp: c.turn() === 'w' ? -10000 : 10000 }, best: null, depth: 99 });
    if (c.in_draw() || c.in_stalemate()) return Promise.resolve({ ev: { cp: 0 }, best: null, depth: 99 });
    return new Promise(res => {
      if (!ready) return res({ ev: null, best: null, depth: 0 });
      const start = () => { active = { fen, res, onInfo, last: null }; worker.postMessage('position fen ' + fen); worker.postMessage('go depth ' + depth); };
      if (active) { pending = start; worker.postMessage('stop'); } else start();
    });
  }

  /* ---------- Đọc thế cờ từ bàn chess.com ---------- */
  const boardEl = () => document.querySelector('wc-chess-board, chess-board');
  const sqOf = el => Array.from(el.classList).map(c => /^square-(\d)(\d)$/.exec(c)).find(Boolean);

  function readBoard() {
    const bd = boardEl(); if (!bd) return null;
    const pcs = bd.querySelectorAll('.piece'); if (!pcs.length) return null;
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    pcs.forEach(el => {
      const pt = Array.from(el.classList).find(c => /^[wb][pnbrqk]$/.test(c)), s = sqOf(el);
      if (pt && s) grid[8 - +s[2]][+s[1] - 1] = pt[0] === 'w' ? pt[1].toUpperCase() : pt[1];
    });
    let turn = turnPref === 'auto' ? null : turnPref;
    if (!turn) { // bên đi = đối diện với quân vừa đi (ô tô sáng nước đi cuối)
      for (const h of bd.querySelectorAll('.highlight')) {
        const s = sqOf(h), p = s && grid[8 - +s[2]][+s[1] - 1];
        if (p) { turn = p === p.toUpperCase() ? 'b' : 'w'; break; }
      }
      turn = turn || 'w';
    }
    const rows = grid.map(r => { let o = '', n = 0; r.forEach(p => { if (p) { if (n) o += n; n = 0; o += p; } else n++; }); return o + (n || ''); });
    let cs = '';
    if (grid[7][4] === 'K') { if (grid[7][7] === 'R') cs += 'K'; if (grid[7][0] === 'R') cs += 'Q'; }
    if (grid[0][4] === 'k') { if (grid[0][7] === 'r') cs += 'k'; if (grid[0][0] === 'r') cs += 'q'; }
    return rows.join('/') + ' ' + turn + ' ' + (cs || '-') + ' - 0 1';
  }

  /* ---------- Mũi tên trên bàn chess.com ---------- */
  const arrowSvg = document.createElementNS(NS, 'svg');
  arrowSvg.style.cssText = 'position:fixed;pointer-events:none;z-index:99998;display:none';
  document.body.appendChild(arrowSvg);

  function drawArrow() {
    const bd = boardEl();
    if (!bd || !arrowUci || !follow) { arrowSvg.style.display = 'none'; return; }
    const r = bd.getBoundingClientRect(); if (r.width < 50) { arrowSvg.style.display = 'none'; return; }
    const sq = r.width / 8, fl = bd.classList.contains('flipped');
    arrowSvg.style.cssText = 'position:fixed;pointer-events:none;z-index:99998;display:block;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
    arrowSvg.setAttribute('viewBox', '0 0 ' + r.width + ' ' + r.height);
    const pos = n => { let c = n.charCodeAt(0) - 97, rk = 8 - +n[1]; if (fl) { c = 7 - c; rk = 7 - rk; } return [(c + .5) * sq, (rk + .5) * sq]; };
    const [x1, y1] = pos(arrowUci.slice(0, 2)), [x2, y2] = pos(arrowUci.slice(2, 4));
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const hw = sq * .2, hl = sq * .32, bx = x2 - ux * hl, by = y2 - uy * hl, px = -uy, py = ux, col = 'rgba(40,120,255,.85)';
    arrowSvg.innerHTML =
      '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + bx + '" y2="' + by + '" stroke="' + col + '" stroke-width="' + sq * .14 + '" stroke-linecap="round"/>' +
      '<polygon fill="' + col + '" points="' + x2 + ',' + y2 + ' ' + (bx + px * hw) + ',' + (by + py * hw) + ' ' + (bx - px * hw) + ',' + (by - py * hw) + '"/>';
  }

  /* ---------- Phân tích nhanh: hiện cache ngay, vẽ mũi tên sớm, tinh chỉnh dần ---------- */
  function show(fen, ev, best, depth) {
    $('sfs').textContent = fmt(ev);
    if (best) { arrowUci = best; $('sfbest').textContent = 'Nước tốt nhất: ' + san(fen, best); }
    drawArrow();
    say('Độ sâu ' + depth);
  }

  async function analyze(fen) {
    const t = ++jobToken;
    if (!new Chess().validate_fen(fen).valid) { arrowUci = null; drawArrow(); return say('Thế cờ đọc được không hợp lệ.'); }
    const hit = cache.get(fen);
    if (hit && hit.depth >= TARGET_DEPTH) { show(fen, hit.ev, hit.best, hit.depth); return; } // lặp lại thế cũ: tức thì
    arrowUci = hit ? hit.best : null; $('sfbest').textContent = 'Nước tốt nhất: …'; drawArrow();
    if (hit) show(fen, hit.ev, hit.best, hit.depth);
    const r = await search(fen, TARGET_DEPTH, (ev, raw) => {
      if (t !== jobToken || !follow || raw.d < MIN_ARROW_DEPTH || !raw.pv[0]) return;
      show(fen, ev, raw.pv[0], raw.d);
      cache.set(fen, { ev, best: raw.pv[0], depth: raw.d });
    });
    if (t !== jobToken || !follow || !r.ev) return;
    if (r.best) { cache.set(fen, { ev: r.ev, best: r.best, depth: Math.max(r.depth, TARGET_DEPTH) }); show(fen, r.ev, r.best, r.depth); }
    else { arrowUci = null; drawArrow(); $('sfs').textContent = fmt(r.ev); $('sfbest').textContent = 'Thế cờ kết thúc'; }
  }

  /* ---------- Theo dõi bàn cờ ---------- */
  function tick() {
    drawArrow();
    if (!follow || !ready || typeof Chess === 'undefined') return;
    const f = readBoard();
    if (f && f !== lastFen) { lastFen = f; analyze(f); }
  }
  setInterval(tick, 250);
  window.addEventListener('resize', drawArrow);
  window.addEventListener('scroll', drawArrow, true);

  loadScript(CHESSJS).then(initEngine).catch(e => say('Không tải được chess.js: ' + e.message + '.'));
})();
