/* ==========================================================================
   FXWINNERS v3.1 Pro Chart Terminal — Unified Lightweight Charts Engine
   - Same proven candle implementation & data providers as Live Chart:
     Offline simulated preview data + user-imported CSV. No live provider is connected.
   - Twelve Data completely REMOVED.
   - Pine Script v6 completely REMOVED.
   - Unified Drawing Tools (js/tv-tools.js) synced over Lightweight Charts
     via transparent canvas + floating top Favourites bar (works in fullscreen).
   - Slim bottom Bar Replay panel with 1x, 2x, 3x, 5x, 7x, and 10x speeds
     & explicit HISTORICAL REPLAY badge.
   - Saved Chart Layouts powered by IndexedDB (js/layouts-store.js) with
     full CRUD (save, load, rename, update w/ confirm, duplicate, delete).
   - Preserves 17-metric Paper Backtest Tracker (js/backtest-engine.js).
   ========================================================================== */

(function () {
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
  };
  const json = (k, d) => { try { return JSON.parse(store.get(k)) || d; } catch (e) { return d; } };

  const SYMS = {
    EURUSD: [5],
    GBPUSD: [5],
    USDJPY: [3],
    USDCHF: [5],
    AUDUSD: [5],
    USDCAD: [5],
    NZDUSD: [5],
    GOLD: [3],
    SILVER: [5],
    'US OIL': [3],
    'S&P 500': [1],
    NASDAQ: [1],
    US30: [1],
    BITCOIN: [2],
    CSV: [5],
  };

  const TF = {
    M1: ['1m', 60, '1m', '1'],
    M5: ['5m', 300, '5m', '5'],
    M15: ['15m', 900, '15m', '15'],
    M30: ['30m', 1800, '30m', '30'],
    H1: ['1H', 3600, '1h', '60'],
    H4: ['4H', 14400, '4h', '240'],
    D: ['1D', 86400, '1d', 'D'],
    W: ['1W', 604800, '1w', 'W'],
  };

  const REPLAY_SPEEDS = [
    { label: '0.5x', ms: 2000 },
    { label: '1x', ms: 1000 },
    { label: '2x', ms: 500 },
    { label: '3x', ms: 333 },
    { label: '5x', ms: 200 },
    { label: '7x', ms: 143 },
    { label: '10x', ms: 100 },
  ];

  const DEF = {
    layout: 1,
    active: 0,
    panes: [{ sym: 'BITCOIN', tf: 'M15', ind: {} }],
    draw: {},
    favTF: ['M1', 'M5', 'M15', 'H1', 'H4', 'D'],
    favTool: ['cursor', 'trend', 'hline', 'rect', 'fib', 'long_pos', 'short_pos', 'price_range', 'brush', 'text', 'erase'],
    magnet: false,
    stayDraw: false,
    hideDraw: false,
    lockDraw: false,
    candleSettings: {
      upColor: '#22d3a6',
      downColor: '#ff5450',
      wickUpColor: '#22d3a6',
      wickDownColor: '#ff5450',
      gridVisible: true,
    },
  };

  let S = Object.assign({}, DEF, json('fxw_auto', {}));
  let themeMode = store.get('fxw_theme') === 'light' ? 'light' : 'dark';
  // Clean obsolete properties if carried over from v2.0
  delete S.script;
  delete S.pineBars;
  S.candleSettings = Object.assign({}, DEF.candleSettings, S.candleSettings || {});
  S.favTool = (S.favTool || DEF.favTool).filter((id) => window.FXWTools && window.FXWTools.ALL_TOOLS[id]);
  if (!S.favTool.length) S.favTool = DEF.favTool.slice();

  let acct = Object.assign({ start: 10000, bal: 10000, pos: [], hist: [] }, json('fxw_paper', {}));
  let tool = 'cursor';
  let panes = [];
  let rp = null; // { pane, now, ms, speedLabel, timer, firstCut }
  let picking = false;
  let cutAgainMode = false;
  let hoverX = null;
  let csv = [];
  let undoStack = [];
  let redoStack = [];
  let btTab = 'trade'; // 'trade' | 'perf' | 'journal'

  const dk = (p) => { const i = panes.indexOf(p); return i > 0 ? p.cfg.sym + '#' + i : p.cfg.sym; };
  const makeDrawingId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : 'fxw-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
  function ensureDrawingIds() {
    let changed = false;
    Object.values(S.draw || {}).forEach((list) => (Array.isArray(list) ? list : []).forEach((d) => {
      if (d && !d.id) { d.id = makeDrawingId(); changed = true; }
    }));
    return changed;
  }
  let panelMin = false, barMin = false;
  let sel = null, wsTimer = null, syncing = false;
  const say = (t) => { const el = $('msg'); if (el) el.textContent = t; };
  function themePalette(mode = themeMode) {
    return mode === 'light'
      ? { bg: '#ffffff', text: '#24364b', grid: 'rgba(51, 78, 108, 0.10)', border: '#cbd5e1' }
      : { bg: '#000000', text: '#CFEFFF', grid: 'rgba(0, 191, 255, 0.10)', border: 'rgba(0, 191, 255, 0.35)' };
  }
  function applyTheme(mode, announce = true, persist = true) {
    themeMode = mode === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = themeMode;
    if (persist) store.set('fxw_theme', themeMode);
    const pal = themePalette();
    panes.forEach((p) => {
      if (p.chart) p.chart.applyOptions({
        layout: { background: { color: pal.bg }, textColor: pal.text },
        grid: {
          vertLines: { color: S.candleSettings.gridVisible ? pal.grid : 'transparent' },
          horzLines: { color: S.candleSettings.gridVisible ? pal.grid : 'transparent' },
        },
        rightPriceScale: { borderColor: pal.border },
        timeScale: { borderColor: pal.border },
      });
    });
    if (announce) say(themeMode === 'light' ? 'Light theme enabled' : 'Dark theme enabled');
  }

  window.addEventListener('storage', (event) => {
    if (event.key === 'fxw_theme' && (event.newValue === 'light' || event.newValue === 'dark')) applyTheme(event.newValue, false, false);
  });
  window.addEventListener('fxw-theme-change', (event) => {
    if (event.detail?.theme) applyTheme(event.detail.theme, false, false);
  });

  function save() {
    ensureDrawingIds();
    if (!store.set('fxw_auto', JSON.stringify(S)) || !store.set('fxw_paper', JSON.stringify(acct))) {
      say('Storage full/blocked');
    }
    if (S.wsId) { clearTimeout(wsTimer); wsTimer = setTimeout(flushWs, 800); }
  }

  if (ensureDrawingIds()) store.set('fxw_auto', JSON.stringify(S));

  function flushWs() {
    clearTimeout(wsTimer);
    if (!S.wsId || !panes.length) return Promise.resolve();
    const patch = captureProLayout('');
    delete patch.name;
    return window.FXWLayouts.update(S.wsId, patch).catch((e) => say('Workspace not saved: ' + e.message));
  }

  /* ---------- IndexedDB Candle/Session Cache ---------- */
  const dbp = new Promise((ok) => {
    try {
      const r = indexedDB.open('fxw', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('k');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
    } catch (e) { ok(null); }
  });
  async function idb(op, key, val) {
    const db = await dbp;
    if (!db) return null;
    return new Promise((ok) => {
      const tx = db.transaction('k', op === 'get' || op === 'keys' ? 'readonly' : 'readwrite');
      const st = tx.objectStore('k');
      const q = op === 'get' ? st.get(key) : op === 'keys' ? st.getAllKeys() : op === 'del' ? st.delete(key) : st.put(val, key);
      tx.oncomplete = () => ok(op === 'put' || op === 'del' ? true : q.result);
      tx.onerror = tx.onabort = () => ok(null);
    });
  }

  /* ---------- Market Data Integration (Unified w/ Live Chart — NO Twelve Data!) ---------- */
  const provider = (sym) => (sym === 'CSV' ? 'csv' : 'offline');
  const cacheKey = (c) => ['bars_v3', provider(c.sym), c.sym, c.tf].join('|');

  // Deterministic local OHLC data keeps Pro Charts usable offline and in replay.
  // Timestamps are Unix seconds, matching Lightweight Charts and this app's bar model.
  const SAMPLE_BASE = {
    EURUSD: 1.0850, GBPUSD: 1.2700, USDJPY: 150.00, USDCHF: 0.8900,
    AUDUSD: 0.6600, USDCAD: 1.3500, NZDUSD: 0.6100, GOLD: 2350.0,
    SILVER: 28.0, 'US OIL': 78.0, 'S&P 500': 5200.0, NASDAQ: 18200.0,
    US30: 39000.0, BITCOIN: 65000.0,
  };
  function samplePriceAt(sym, index) {
    const base = SAMPLE_BASE[sym] || 100;
    const seed = sym.split('').reduce((n, ch) => Math.imul(n ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
    const wave = Math.sin(index / 17 + seed % 97) * 0.0018
      + Math.sin(index / 43 + seed % 53) * 0.0011
      + Math.sin(index / 6.7 + seed % 29) * 0.00035;
    return base * (1 + wave);
  }
  async function fetchBars(sym, tf, before, count = 500) {
    if (sym === 'CSV') return before ? [] : csv;
    const step = TF[tf]?.[1] || 900;
    const end = before
      ? Math.floor((before - 1) / step) * step
      : Math.floor(Date.now() / 1000 / step) * step;
    const total = Math.max(1, Math.min(2000, Number(count) || 500));
    const start = end - (total - 1) * step;
    const spread = (SAMPLE_BASE[sym] || 100) * 0.00022;
    const bars = [];
    for (let i = 0; i < total; i++) {
      const t = start + i * step;
      const index = Math.floor(t / step);
      const open = samplePriceAt(sym, index - 1);
      const close = samplePriceAt(sym, index);
      const wick = spread * (0.55 + ((index * 17) % 13) / 20);
      bars.push({
        t, o: open, h: Math.max(open, close) + wick,
        l: Math.max(0.00001, Math.min(open, close) - wick),
        c: close, v: 100 + ((index * 37) % 900),
      });
    }
    return bars;
  }

  function mergeBars(a, b) {
    const m = new Map();
    a.concat(b).forEach((x) => m.set(x.t, x));
    return [...m.values()].sort((x, y) => x.t - y.t);
  }

  /* ---------- Indicators (EMA / SMA / DATE Engulfing — Zero Pine v6) ---------- */
  const emaA = (c, n) => { let v; return c.map((x) => (v = v === undefined ? x.c : v + ((x.c - v) * 2) / (n + 1))); };
  const smaA = (c, n) => { let s = 0; return c.map((x, i) => { s += x.c; if (i >= n) s -= c[i - n].c; return i >= n - 1 ? s / n : null; }); };

  function visibleBars(p) {
    if (!rp || (cutAgainMode && rp.pane === p)) return p.bars;
    const step = TF[p.cfg.tf][1];
    return p.bars.filter((x) => x.t + step <= rp.now);
  }

  // Preserve the viewport by time, not by logical candle index. Logical indexes
  // change whenever the timeframe changes, while timestamps remain meaningful.
  function captureTimeRange(p) {
    if (!p?.chart || p.bars.length < 2) return null;
    const range = p.chart.timeScale().getVisibleLogicalRange();
    if (!range) return null;
    const timeAt = (logical) => {
      const bars = p.bars, last = bars.length - 1;
      if (logical <= 0) return bars[0].t + logical * (bars[1].t - bars[0].t);
      if (logical >= last) return bars[last].t + (logical - last) * (bars[last].t - bars[last - 1].t);
      const i = Math.floor(logical), f = logical - i;
      return bars[i].t + (bars[i + 1].t - bars[i].t) * f;
    };
    return { fromTime: timeAt(range.from), toTime: timeAt(range.to) };
  }

  function logicalAtTime(bars, time) {
    if (!bars.length) return 0;
    const last = bars.length - 1;
    if (time <= bars[0].t) return (time - bars[0].t) / Math.max(1, bars[1]?.t - bars[0].t || 1);
    if (time >= bars[last].t) return last + (time - bars[last].t) / Math.max(1, bars[last].t - bars[last - 1]?.t || 1);
    let lo = 0, hi = last;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (bars[mid].t <= time) lo = mid; else hi = mid - 1;
    }
    const span = bars[lo + 1].t - bars[lo].t;
    return lo + (span > 0 ? (time - bars[lo].t) / span : 0);
  }

  function rangeForTimeRange(p, timeRange) {
    if (!timeRange || !p.bars.length) return null;
    return {
      from: logicalAtTime(p.bars, timeRange.fromTime),
      to: logicalAtTime(p.bars, timeRange.toTime)
    };
  }

  /* ---------- Lightweight Charts Creation & Synchronization ---------- */
  function destroyPaneChart(p) {
    if (p.tvMode) {
      p.host.innerHTML = '';
      p.tvMode = false;
    }
    if (p.chart) {
      try { p.chart.remove(); } catch (e) {}
      p.chart = null;
      p.series = null;
      p.emaSeries = null;
      p.smaSeries = null;
      p.priceLines = [];
    }
  }

  function ensureLWChart(p) {
    if (p.chart) return;
    if (!window.LightweightCharts) {
      setPaneBanner(p, 'Lightweight Charts library failed to load. Check your connection.', 'warn');
      return;
    }
    p.tvMode = false;
    p.host.innerHTML = '';
    const dec = SYMS[p.cfg.sym][0];
    const cs = S.candleSettings;
    p.chart = LightweightCharts.createChart(p.host, {
      autoSize: true,
      layout: {
        background: { color: themePalette().bg },
        textColor: themePalette().text,
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: cs.gridVisible ? themePalette().grid : 'transparent' },
        horzLines: { color: cs.gridVisible ? themePalette().grid : 'transparent' },
      },
      rightPriceScale: {
        borderColor: themePalette().border,
        scaleMargins: { top: 0.12, bottom: 0.14 },
      },
      crosshair: { mode: 0 },
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderColor: themePalette().border,
        rightOffset: 8,
      },
    });
    p.series = p.chart.addCandlestickSeries({
      upColor: cs.upColor || '#22d3a6',
      downColor: cs.downColor || '#ff5450',
      borderVisible: false,
      wickUpColor: cs.wickUpColor || cs.upColor || '#22d3a6',
      wickDownColor: cs.wickDownColor || cs.downColor || '#ff5450',
      priceFormat: { type: 'price', precision: dec, minMove: 1 / 10 ** dec },
    });
    p.priceLines = [];

    p.chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (range && range.from < 20 && !p.busy && !p.done && !rp) {
        loadOlder(p);
      }
      scheduleOverlayRender(p);
      if (S.sync && !syncing && panes[S.active] === p) {
        const r = p.chart.timeScale().getVisibleRange();
        syncing = true;
        if (r) panes.forEach((q) => { if (q !== p && q.chart) try { q.chart.timeScale().setVisibleRange(r); } catch (e) {} });
        requestAnimationFrame(() => (syncing = false));
      }
    });
    p.chart.subscribeCrosshairMove((param) => {
      if (S.sync && panes[S.active] === p) panes.forEach((q) => {
        if (q === p || !q.chart) return;
        const k = param.time ? visibleBars(q).filter((x) => x.t <= param.time).pop() : null;
        if (k) q.chart.setCrosshairPosition(k.c, k.t, q.series); else q.chart.clearCrosshairPosition();
      });
      if (picking && param && param.point) {
        hoverX = param.point.x;
        scheduleOverlayRender(p);
      }
      const bar = param && param.seriesData ? param.seriesData.get(p.series) : null;
      if (bar) updateOHLC(p, bar);
    });

    // Horizontal pan/zoom is covered by the visible-range subscription.
    // Keep only low-frequency completion/resize hooks here; pointermove and
    // touchmove fire continuously during ordinary browsing and duplicate the
    // chart library's own rendering work.
    const chartEl = p.chart.chartElement ? p.chart.chartElement() : p.host;
    ['pointerup', 'wheel', 'touchend'].forEach((type) => {
      chartEl.addEventListener(type, () => scheduleOverlayRender(p), { passive: true });
    });
    p.chart.timeScale().subscribeSizeChange(() => scheduleOverlayRender(p));
  }

  function setPaneBanner(p, text, cls) {
    p.banner.style.display = text ? 'flex' : 'none';
    p.banner.className = 'pane-banner' + (cls ? ' ' + cls : '');
    p.banner.textContent = text || '';
  }

  function updateOHLC(p, bar) {
    if (!p.ohlc) return;
    const dec = SYMS[p.cfg.sym][0];
    const o = bar.open ?? bar.o, h = bar.high ?? bar.h, l = bar.low ?? bar.l, c = bar.close ?? bar.c;
    if (o == null) return;
    const repTag = rp && rp.pane === p ? ` <span class="re-pill">HISTORICAL REPLAY</span>` : picking ? ` <span class="re-pill">PICK START BAR</span>` : '';
    p.ohlc.innerHTML = `<strong>${p.cfg.sym} ${TF[p.cfg.tf][0]}</strong> O ${o.toFixed(dec)} H ${h.toFixed(dec)} L ${l.toFixed(dec)} C ${c.toFixed(dec)}${repTag}`;
  }

  function applySeriesData(p, pendingRange = null) {
    if (!p.chart || !p.series) return;
    const c = visibleBars(p);
    if (!c.length) { p.series.setData([]); if (p.emaSeries) p.emaSeries.setData([]); if (p.smaSeries) p.smaSeries.setData([]); p.series.setMarkers([]); renderOverlay(p); return; }
    const lwData = c.map((b) => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c }));
    p.series.setData(lwData);
    updateOHLC(p, lwData[lwData.length - 1]);

    // EMA indicator
    const I = p.cfg.ind || {};
    if (I.ema) {
      if (!p.emaSeries) p.emaSeries = p.chart.addLineSeries({ color: '#00BFFF', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
      const vals = emaA(c, I.ema);
      p.emaSeries.setData(c.map((b, i) => ({ time: b.t, value: vals[i] })));
    } else if (p.emaSeries) {
      p.chart.removeSeries(p.emaSeries); p.emaSeries = null;
    }

    // SMA indicator
    if (I.sma) {
      if (!p.smaSeries) p.smaSeries = p.chart.addLineSeries({ color: '#f5b942', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
      const vals = smaA(c, I.sma);
      p.smaSeries.setData(c.map((b, i) => (vals[i] == null ? null : { time: b.t, value: vals[i] })).filter(Boolean));
    } else if (p.smaSeries) {
      p.chart.removeSeries(p.smaSeries); p.smaSeries = null;
    }

    // DATE Engulfing markers
    if (I.engulf) {
      const marks = [];
      for (let i = 1; i < c.length; i++) {
        const a = c[i - 1], b = c[i];
        if (a.c < a.o && b.c > b.o && b.c > a.h && b.l < a.l) marks.push({ time: b.t, position: 'belowBar', color: '#22d3a6', shape: 'arrowUp', text: 'BUY' });
        if (a.c > a.o && b.c < b.o && b.c < a.l && b.h > a.h) marks.push({ time: b.t, position: 'aboveBar', color: '#ff5450', shape: 'arrowDown', text: 'SELL' });
      }
      p.series.setMarkers(marks);
    } else {
      p.series.setMarkers([]);
    }

    // Paper Trade Price Lines (Entry / SL / TP)
    p.priceLines.forEach((pl) => { try { p.series.removePriceLine(pl); } catch (e) {} });
    p.priceLines = [];
    if (rp && p === rp.pane) {
      acct.pos.filter((t) => t.sym === p.cfg.sym).forEach((t) => {
        const rrr = window.FXWBacktest.calcRRR(t.side, t.entry, t.sl, t.tp);
        p.priceLines.push(p.series.createPriceLine({ price: t.entry, color: '#f5b942', lineWidth: 1, lineStyle: 2, title: `${t.side > 0 ? 'LONG' : 'SHORT'}${rrr ? ' 1:' + rrr.toFixed(2) : ''}` }));
        if (t.sl) p.priceLines.push(p.series.createPriceLine({ price: t.sl, color: '#ff5450', lineWidth: 1, lineStyle: 1, title: 'SL' }));
        if (t.tp) p.priceLines.push(p.series.createPriceLine({ price: t.tp, color: '#22d3a6', lineWidth: 1, lineStyle: 1, title: 'TP' }));
      });
    }

    if (pendingRange && pendingRange.from != null && pendingRange.to != null) {
      try { p.chart.timeScale().setVisibleLogicalRange(pendingRange); } catch (e) {}
    }
    renderOverlay(p);
  }

  async function loadPane(p, pendingRange = null, preserveTimeRange = null) {
    const id = ++p.run;
    p.bars = []; p.done = false; p.busy = true; p.polled = Date.now();
    setPaneBanner(p, 'Loading candles…', '');

    const cfg = Object.assign({}, p.cfg);
    if (cfg.session) {
      const d = await idb('get', 'session|' + cfg.session);
      if (id !== p.run) return;
      p.bars = d ? d.bars : [];
      p.done = true; p.busy = false;
      if (!p.bars.length) { setPaneBanner(p, 'Saved session not found on this device.', 'warn'); return; }
      ensureLWChart(p);
      setPaneBanner(p, '', '');
      applySeriesData(p, pendingRange || rangeForTimeRange(p, preserveTimeRange));
      return;
    }

    ensureLWChart(p);
    const key = cacheKey(cfg);
    const old = cfg.sym === 'CSV' ? null : await idb('get', key);
    if (id !== p.run) return;
    if (old && old.length) {
      p.bars = old;
      applySeriesData(p, pendingRange);
    }

    try {
      const d = await fetchBars(cfg.sym, cfg.tf);
      if (id !== p.run) return;
      p.bars = old && d.length && old[old.length - 1].t >= d[0].t ? mergeBars(old, d) : d;
      if (cfg.sym !== 'CSV' && p.bars.length) idb('put', key, p.bars);
      setPaneBanner(p, '', '');
      say(cfg.sym === 'CSV' ? `${cfg.sym} ${TF[cfg.tf][0]} · IMPORTED CSV` : `${cfg.sym} ${TF[cfg.tf][0]} · SIMULATED DATA — OFFLINE, NOT LIVE`);
    } catch (e) {
      if (id !== p.run) return;
      setPaneBanner(p, e.message + (p.bars.length ? ' (showing cached candles)' : ''), 'warn');
    }
    p.busy = false;
    applySeriesData(p, pendingRange || rangeForTimeRange(p, preserveTimeRange));
    await ensureDrawingHistory(p);
  }

  function oldestDrawingAnchor(p) {
    const list = S.draw[dk(p)] || [];
    let oldest = Infinity;
    const add = (q) => { if (q && Number.isFinite(q.t)) oldest = Math.min(oldest, q.t); };
    list.forEach((d) => {
      add(d.a); add(d.b); add(d.sl); add(d.tp);
      if (Array.isArray(d.pts)) d.pts.forEach(add);
    });
    return oldest;
  }

  async function ensureDrawingHistory(p) {
    if (!p || p.cfg.sym === 'CSV' || p.cfg.session || p.tvMode || !p.bars.length || p.busy) return;
    const oldest = oldestDrawingAnchor(p);
    if (!Number.isFinite(oldest) || oldest >= p.bars[0].t) return;
    const run = p.run;
    const range = p.chart ? p.chart.timeScale().getVisibleLogicalRange() : null;
    let cursor = p.bars[0].t;
    let older = [];
    let pages = 0;
    p.busy = true;
    try {
      // Accumulate history off-chart, then update the series once. This avoids
      // repeatedly rebuilding a growing candle series for every historical page.
      while (oldest < cursor && pages < 100) {
        const batch = await fetchBars(p.cfg.sym, p.cfg.tf, cursor);
        if (run !== p.run) return;
        const valid = batch.filter((bar) => bar.t < cursor);
        if (!valid.length) { p.done = true; break; }
        // Each page is strictly older than the previous cursor, so prepend
        // without repeatedly sorting the accumulated history.
        older = valid.concat(older);
        const next = older[0].t;
        pages++;
        if (next >= cursor) { p.done = true; break; }
        cursor = next;
        if (cursor <= oldest) break;
      }
      if (run !== p.run) return;
      if (older.length) {
        p.bars = mergeBars(older, p.bars);
        idb('put', cacheKey(p.cfg), p.bars);
        applySeriesData(p, range ? { from: range.from + older.length, to: range.to + older.length } : null);
      }
      if (oldest < cursor && pages >= 100) {
        setPaneBanner(p, 'Drawing history limit reached; some older anchors remain outside loaded data.', 'warn');
      }
    } catch (e) {
      // Keep persisted anchors intact. If a provider cannot supply the older
      // candles, their screen coordinate remains unresolved instead of guessed.
      setPaneBanner(p, 'Some older drawing anchors could not be loaded: ' + e.message, 'warn');
    } finally {
      if (run === p.run) p.busy = false;
    }
    scheduleOverlayRender(p);
  }

  async function loadOlder(p) {
    if (p.busy || p.done || !p.bars.length || p.cfg.sym === 'CSV' || p.cfg.session || p.tvMode) return;
    const id = p.run;
    p.busy = true;
    try {
      const first = p.bars[0].t;
      const d = (await fetchBars(p.cfg.sym, p.cfg.tf, first)).filter((x) => x.t < first);
      if (id !== p.run) return;
      if (!d.length) p.done = true;
      else {
        const range = p.chart ? p.chart.timeScale().getVisibleLogicalRange() : null;
        p.bars = mergeBars(d, p.bars);
        idb('put', cacheKey(p.cfg), p.bars);
        applySeriesData(p, range ? { from: range.from + d.length, to: range.to + d.length } : null);
      }
    } catch (e) {
      p.done = true;
      setTimeout(() => (p.done = false), 60000);
    }
    p.busy = false;
  }

  // Live price polling (3s, same cadence as Live Chart)
  setInterval(async () => {
    if (rp || document.hidden) return;
    for (const p of panes) {
      if (p.busy || p.tvMode || !p.chart || !p.series || !p.bars.length || p.cfg.sym === 'CSV' || p.cfg.session) continue;
      const id = p.run;
      try {
        const d = await fetchBars(p.cfg.sym, p.cfg.tf, null, 4);
        if (id !== p.run || !d.length) continue;
        d.forEach((bar) => {
          const last = p.bars[p.bars.length - 1];
          if (!last || bar.t > last.t) p.bars.push(bar);
          else if (bar.t === last.t) p.bars[p.bars.length - 1] = bar;
          p.series.update({ time: bar.t, open: bar.o, high: bar.h, low: bar.l, close: bar.c });
        });
        const curLast = p.bars[p.bars.length - 1];
        updateOHLC(p, curLast);
        renderOverlay(p);
      } catch (e) {}
    }
  }, 3000);

  /* ---------- Unified Drawing Overlay Mapper (Synced to Lightweight Charts) ---------- */
  function hasOverlayContent(p) {
    if (picking || p.temp || (rp && rp.pane === p && cutAgainMode)) return true;
    if (S.hideDraw) return false;
    const list = S.draw[dk(p)] || [];
    return list.length > 0 || Boolean(sel && sel.p === p);
  }

  function scheduleOverlayRender(p) {
    if (!p || !p.cv || p._overlayFrame || !hasOverlayContent(p)) return;
    p._overlayFrame = requestAnimationFrame(() => {
      p._overlayFrame = 0;
      renderOverlay(p);
    });
  }

  function getMapper(p) {
    if (!p.chart || !p.series || p.tvMode) return null;
    const c = visibleBars(p);
    if (!c.length) return null;
    const ts = p.chart.timeScale();
    const step = TF[p.cfg.tf][1];
    // Lightweight Charts exposes the exact drawable pane size, excluding
    // the price and time axes. The overlay covers the same host, so its
    // coordinate origin and clipping bounds now match the chart pane.
    const pane = p.chart.paneSize ? p.chart.paneSize() : null;
    const pw = Math.max(10, pane?.width || ts.width() || p.cv.clientWidth - p.chart.priceScale('right').width());
    const ph = Math.max(10, pane?.height || p.cv.clientHeight - ts.height());

    const Ix = (t) => {
      const last = c.length - 1;
      // Historical anchors are never extrapolated from a nominal bar duration;
      // market closures and missing candles make that mapping inaccurate.
      if (t < c[0].t) return NaN;
      if (t >= c[last].t) return last + (t - c[last].t) / step;
      let lo = 0, hi = last;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (c[mid].t <= t) lo = mid; else hi = mid - 1;
      }
      const span = c[lo + 1].t - c[lo].t;
      return lo + (span > 0 ? (t - c[lo].t) / span : 0);
    };
    const timeAt = (logical) => {
      const last = c.length - 1;
      if (logical <= 0) return c[0].t + logical * step;
      if (logical >= last) return c[last].t + (logical - last) * step;
      const i = Math.floor(logical);
      const fraction = logical - i;
      return c[i].t + (c[i + 1].t - c[i].t) * fraction;
    };
    const X = (idx) => {
      if (!Number.isFinite(idx)) return -999;
      const coord = ts.logicalToCoordinate(idx);
      return coord != null && Number.isFinite(coord) ? coord : -999;
    };
    const Y = (price) => {
      const y = p.series.priceToCoordinate(price);
      return y != null ? y : -999;
    };
    const V = (y) => {
      const val = p.series.coordinateToPrice(y);
      return val != null ? val : c[c.length - 1].c;
    };
    const logicalAtX = (x) => {
      const logical = ts.coordinateToLogical(x);
      return Number.isFinite(logical) ? logical : null;
    };
    const T = (x) => {
      const logical = logicalAtX(x);
      return logical == null ? c[c.length - 1].t : timeAt(logical);
    };
    const snapPrice = (rawP, x) => {
      if (!S.magnet) return rawP;
      const log = ts.coordinateToLogical(x);
      if (log == null) return rawP;
      const k = c[Math.max(0, Math.min(c.length - 1, Math.round(log)))];
      if (!k) return rawP;
      return [k.o, k.h, k.l, k.c].reduce((best, v) => (Math.abs(v - rawP) < Math.abs(best - rawP) ? v : best), k.c);
    };
    return { X, Y, V, T, Ix, timeAt, logicalAtX, snapPrice, pw, ph, c };
  }

  function renderOverlay(p) {
    if (!p.cv) return;
    const W = p.cv.clientWidth, H = p.cv.clientHeight;
    if (!W || !H) return;
    if (!hasOverlayContent(p)) {
      if (p._overlayPainted) {
        p.cv.getContext('2d').clearRect(0, 0, W, H);
        p._overlayPainted = false;
      }
      return;
    }
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
    if (p.cv.width !== bw || p.cv.height !== bh) {
      p.cv.width = bw; p.cv.height = bh;
    }
    const g = p.cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    p._overlayPainted = true;
    if (p.tvMode || !p.chart || !p.series) return;

    const m = getMapper(p);
    if (!m) return;
    const dec = SYMS[p.cfg.sym][0];

    g.save();
    g.beginPath(); g.rect(0, 0, m.pw, m.ph); g.clip();

    // Draw saved + active drawing objects (unless hidden)
    if (!S.hideDraw) {
      const list = (S.draw[dk(p)] || []).concat(p.temp ? [p.temp] : []);
      for (const d of list) { g.setLineDash(d.dash ? [7, 5] : []); window.FXWTools.drawShape(g, d, m, dec, m.pw, m.ph); }
      g.setLineDash([]);
      if (sel && sel.p === p && list.includes(sel.d)) {
        g.fillStyle = '#fff';
        if (sel.d.k === 'long_pos' || sel.d.k === 'short_pos') {
          [sel.d.a, sel.d.sl, sel.d.tp].filter(Boolean).forEach((q) => {
            g.fillRect(m.X(m.Ix(q.t)) - 5, m.Y(q.p) - 5, 10, 10);
          });
          const rx = Math.max(m.X(m.Ix(sel.d.b.t)), m.X(m.Ix(sel.d.a.t)) + 70);
          const ry = m.Y(sel.d.a.p);
          g.fillRect(rx - 5, ry - 7, 10, 14);
        } else {
          [sel.d.a, sel.d.b].forEach((q) => g.fillRect(m.X(m.Ix(q.t)) - 5, m.Y(q.p) - 5, 10, 10));
        }
      }
    }

    // Current Replay Cut marker when re-cutting
    if (rp && rp.pane === p && cutAgainMode) {
      const step = TF[p.cfg.tf][1];
      const cx = m.X(m.Ix(rp.now - step));
      g.strokeStyle = 'rgba(245, 185, 66, 0.85)';
      g.setLineDash([4, 4]);
      g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, m.ph); g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#f5b942';
      g.font = '700 10px "JetBrains Mono", monospace';
      g.fillText('1st CUT', cx + 4, 42);
    }

    // Replay starting-candle selection hover guide
    if (picking && hoverX != null && hoverX >= 0 && hoverX <= m.pw) {
      g.fillStyle = 'rgba(0, 191, 255, 0.12)';
      g.fillRect(hoverX, 0, m.pw - hoverX, m.ph);
      g.strokeStyle = '#00BFFF';
      g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(hoverX, 0); g.lineTo(hoverX, m.ph); g.stroke();
      g.fillStyle = '#00BFFF';
      g.fillRect(hoverX - 50, 44, 100, 18);
      g.fillStyle = '#000000';
      g.font = '700 10px "JetBrains Mono", monospace';
      g.textAlign = 'center';
      g.fillText(cutAgainMode ? 'CUT HERE ✂' : 'START REPLAY', hoverX, 56);
      g.textAlign = 'left';
    }

    g.restore();
  }

  const renderAllOverlays = () => { panes.forEach(renderOverlay); selBar(); };

  /* ---------- Floating toolbar for the selected drawing ---------- */
  const css = document.createElement('style');
  css.textContent = '#sel-bar{position:absolute;top:54px;left:50%;transform:translateX(-50%);z-index:30;display:none;flex-wrap:wrap;gap:4px;justify-content:center;width:max-content;max-width:94%;padding:5px;background:#06121a;border:1px solid #1b6f8f;border-radius:8px}#sel-bar button,#sel-bar select{min-height:34px;padding:3px 8px}#sel-bar input[type=color]{width:38px;height:34px;padding:0}#sel-bar .set{flex-basis:100%;display:flex;flex-wrap:wrap;gap:4px}#sel-bar .set input{width:110px}#panel.min{top:auto!important;height:auto!important;min-height:0!important;bottom:56px!important}#panel.min>:not(.panel-head){display:none!important}';
  document.head.append(css);
  let barFor = null, setOpen = false;
  const templates = () => json('fxw_tpl', {});
  function selBar(force) {
    let bar = $('sel-bar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'sel-bar'; $('grid-wrap').append(bar); }
    const d = sel && (S.draw[dk(sel.p)] || []).includes(sel.d) && !S.hideDraw ? sel.d : null;
    if (!d) { bar.style.display = 'none'; barFor = null; return; }
    if (barFor === d && !force) return;
    if (barFor !== d) setOpen = false;
    barFor = d;
    bar.style.display = 'flex';
    bar.innerHTML = '';
    const el = (tag, props) => Object.assign(document.createElement(tag), props);
    const change = (fn) => {
      if (d.locked || S.lockDraw) return say('Unlock the drawing first');
      pushUndo(dk(sel.p)); fn(); save(); renderAllOverlays(); selBar(true);
    };
    const b = (text, title, fn) => el('button', { textContent: text, title, onclick: fn });
    const color = el('input', { type: 'color', title: 'Color', value: d.col || '#4dd9ff' });
    color.onchange = () => change(() => (d.col = color.value));
    const tpl = el('select', { title: 'Apply template' });
    tpl.add(new Option('Templates', ''));
    const mine = templates()[d.k] || {};
    Object.keys(mine).forEach((n) => tpl.add(new Option(n, n)));
    tpl.onchange = () => tpl.value && change(() => Object.assign(d, mine[tpl.value]));
    bar.append(
      color,
      b((d.w || 1.6) + 'px', 'Line width', () => change(() => (d.w = { 1.6: 2.5, 2.5: 4, 4: 1 }[d.w || 1.6] || 1.6))),
      b(d.dash ? '┅' : '━', 'Line style', () => change(() => (d.dash = !d.dash))),
      b('⚙', 'Settings', () => { setOpen = !setOpen; selBar(true); }),
      b(d.locked ? '🔒' : '🔓', d.locked ? 'Unlock' : 'Lock', () => { d.locked = !d.locked; save(); selBar(true); }),
      tpl,
      b('💾', 'Save as template', () => {
        const n = (prompt('Template name:') || '').trim();
        if (!n) return;
        const all = templates();
        (all[d.k] = all[d.k] || {})[n] = { col: d.col || '#4dd9ff', w: d.w || 1.6, dash: Boolean(d.dash) };
        store.set('fxw_tpl', JSON.stringify(all)); say('Template saved'); selBar(true);
      }),
      b('🗑', 'Delete', deleteSelected),
      b('✕', 'Deselect', () => { sel = null; renderAllOverlays(); })
    );
    if (!setOpen) return;
    const box = el('div', { className: 'set' });
    const field = (label, value) => { const i = el('input', { value, placeholder: label }); box.append(label + ' ', i); return i; };
    const isPosition = d.k === 'long_pos' || d.k === 'short_pos';
    const entry = isPosition ? field('Entry', d.a.p.toFixed(SYMS[sel.p.cfg.sym][0])) : field('Price 1', d.a.p.toFixed(SYMS[sel.p.cfg.sym][0]));
    const stop = isPosition ? field('Stop Loss', Number(d.sl?.p ?? d.a.p).toFixed(SYMS[sel.p.cfg.sym][0])) : field('Price 2', d.b.p.toFixed(SYMS[sel.p.cfg.sym][0]));
    const target = isPosition ? field('Take Profit', Number(d.tp?.p ?? d.a.p).toFixed(SYMS[sel.p.cfg.sym][0])) : null;
    const label = field('Label', d.text || '');
    box.append(b('Apply', 'Apply', () => change(() => {
      if (isFinite(+entry.value)) d.a = { ...d.a, p: +entry.value };
      if (isPosition) {
        if (isFinite(+stop.value)) d.sl = { ...(d.sl || d.a), p: +stop.value };
        if (isFinite(+target.value)) d.tp = { ...(d.tp || d.a), p: +target.value };
      } else if (isFinite(+stop.value)) d.b = { ...d.b, p: +stop.value };
      if (label.value || d.text !== undefined) d.text = label.value;
    })));
    bar.append(box);
  }

  function updateCanvasInteractivity() {
    const needDraw = picking || (tool !== 'cursor' && tool !== 'dot');
    panes.forEach((p) => {
      p.cv.classList.toggle('interactive', Boolean(needDraw && !p.tvMode));
      p.cv.style.touchAction = needDraw ? 'none' : '';
      if (picking && hoverX == null) hoverX = p.cv.clientWidth * 0.6;
    });
  }

  function pushUndo(sym) {
    undoStack.push({ sym, snap: JSON.stringify(S.draw[sym] || []) });
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
  }

  function bindOverlay(p) {
    let drawing = false;
    let freehand = false;
    let cutDrag = false;
    const xy = (e) => { const r = p.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

    p.cv.addEventListener('pointerdown', (e) => {
      setActive(panes.indexOf(p));
      if (p.tvMode) return;
      const m = getMapper(p); if (!m) return;
      const q = xy(e);

      // Replay starting-candle cut OR Cut Again!
      if (picking) {
        hoverX = q.x; cutDrag = true;
        p.cv.setPointerCapture(e.pointerId);
        renderOverlay(p);
        return;
      }

      // Eraser
      if (tool === 'erase') {
        // Locking prevents edits and movement, but never prevents deletion.
        const list = S.draw[dk(p)] || [];
        const hit = window.FXWTools.hitTest(list, m, q.x, q.y);
        if (hit >= 0) {
          pushUndo(dk(p));
          list.splice(hit, 1);
          save(); renderAllOverlays();
          say('Drawing removed');
        }
        return;
      }

      // Active Drawing Tool
      if (tool !== 'cursor' && tool !== 'dot') {
        if (S.lockDraw) return say('Drawings are locked');
        const spec = window.FXWTools.ALL_TOOLS[tool];
        const a = { t: m.T(q.x), p: m.snapPrice(m.V(q.y), q.x) };
        if (tool === 'long_pos' || tool === 'short_pos') {
          const logical = m.logicalAtX(q.x);
          const index = logical == null ? -1 : Math.max(0, Math.min(m.c.length - 1, Math.round(logical)));
          if (index >= 0 && m.c[index]) a.t = m.c[index].t;
        }
        let textVal;
        if (spec && ['text', 'anchored_text', 'note', 'price_note', 'callout'].includes(tool)) {
          textVal = prompt('Enter label text:', tool === 'note' ? 'DATE Setup' : 'Key Level');
          if (textVal === null) return;
        }
        if (tool === 'long_pos' || tool === 'short_pos') {
          const widthT = m.T(Math.min(m.pw, q.x + 120));
          // TradingView-style first placement: fixed, unequal screen-space
          // zone heights. These are visual defaults, not an imposed R:R.
          const isLong = tool === 'long_pos';
          const screenPrice = (offset) => {
            const y = Math.max(0, Math.min(m.ph, q.y + offset));
            return m.V(y);
          };
          const below = Math.abs(a.p - screenPrice(54));
          const above = Math.abs(screenPrice(-78) - a.p);
          const fallback = Math.max(Math.abs(a.p) * 0.0001, 0.00001);
          const risk = below > 0 ? below : fallback;
          const reward = above > 0 ? above : fallback * 1.45;
          p.temp = {
            id: makeDrawingId(), k: tool, a,
            sl: { t: a.t, p: isLong ? a.p - risk : a.p + risk },
            tp: { t: a.t, p: isLong ? a.p + reward : a.p - reward },
            b: { t: widthT, p: a.p }, text: textVal
          };
        } else {
          p.temp = { id: makeDrawingId(), k: tool, a, b: a, text: textVal, pts: spec?.freehand ? [a] : undefined };
        }
        drawing = true;
        freehand = Boolean(spec?.freehand);
        p.cv.setPointerCapture(e.pointerId);
        renderOverlay(p);
      }
    });

    p.cv.addEventListener('pointermove', (e) => {
      const q = xy(e);
      if (picking) { hoverX = q.x; renderOverlay(p); return; }
      if (!drawing || !p.temp) return;
      const m = getMapper(p); if (!m) return;
      const pt = { t: m.T(q.x), p: freehand ? m.V(q.y) : m.snapPrice(m.V(q.y), q.x) };
      if (p.temp.k === 'long_pos' || p.temp.k === 'short_pos') {
        // A single pointer gesture places the complete position drawing.
        // Keep the entry tied to the initial touch; handles become draggable
        // once the first pointer is released.
      } else {
        if (freehand) p.temp.pts.push(pt);
        p.temp.b = pt;
      }
      renderOverlay(p);
    });

    p.cv.addEventListener('pointerup', (e) => {
      if (!cutDrag) return;
      cutDrag = false;
      const m = getMapper(p); if (!picking || !m) return;
      const t = m.T(Math.max(0, Math.min(m.pw, xy(e).x)));
      if (cutAgainMode && rp) applyNewCut(p, t);
      else startReplay(p, t);
    });
    p.cv.addEventListener('pointercancel', () => (cutDrag = false));

    const finish = () => {
      if (!drawing || !p.temp) return;
      drawing = false;
      p.posStage = 0;
      pushUndo(dk(p));
      (S.draw[dk(p)] = S.draw[dk(p)] || []).push(p.temp);
      sel = { p, d: p.temp };
      const completed = p.temp;
      p.temp = null;
      save();
      if (completed.k === 'long_pos' || completed.k === 'short_pos') {
        say((completed.k === 'long_pos' ? 'Long' : 'Short') + ' position placed — drag the right-edge grip to resize');
      }
      if (!S.stayDraw) tool = 'cursor';
      updateCanvasInteractivity();
      renderDock();
      renderFavBar();
      renderAllOverlays();
    };
    const cancelDrawing = () => {
      if (!drawing) return;
      drawing = false;
      p.posStage = 0;
      p.temp = null;
      renderOverlay(p);
      say('Drawing cancelled');
    };
    p.cv.addEventListener('pointerup', finish);
    p.cv.addEventListener('pointercancel', cancelDrawing);
  }

  function bindEdit(p) {
    let drag = null;
    const xy = (e) => { const r = p.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const lockChart = (on) => p.chart?.applyOptions({ handleScroll: !on, handleScale: !on });
    const move = (e) => {
      const m = getMapper(p); if (!drag || !m) return;
      const q = xy(e);
      // Preserve fractional logical positions when translating drawings. Rounding
      // here snapped every moved anchor to a whole candle and could change its
      // horizontal placement after a zoom or a subsequent redraw.
      const at = (i) => m.timeAt(i);
      const fromLogical = m.logicalAtX(drag.q.x), toLogical = m.logicalAtX(q.x);
      if (fromLogical == null || toLogical == null) return;
      const di = toLogical - fromLogical, dp = m.V(q.y) - m.V(drag.q.y);
      const shift = (z) => z ? ({ t: at(m.Ix(z.t) + di), p: z.p + dp }) : z;
      const o = drag.orig;
      if (drag.end === 'width') {
        sel.d.b = Object.assign({}, sel.d.b, { t: m.T(q.x) });
      } else if (drag.end === 'sl' || drag.end === 'tp') {
        sel.d[drag.end] = { t: sel.d[drag.end]?.t ?? m.T(q.x), p: m.snapPrice(m.V(q.y), q.x) };
      } else if (drag.end === 'a') {
        // Each of the three price anchors is edited independently.
        sel.d.a = { t: m.T(q.x), p: m.snapPrice(m.V(q.y), q.x) };
      } else {
        sel.d.a = shift(o.a); sel.d.b = shift(o.b);
        if (o.sl) sel.d.sl = shift(o.sl);
        if (o.tp) sel.d.tp = shift(o.tp);
        if (o.pts) sel.d.pts = o.pts.map(shift);
      }
      drag.moved = true;
      renderOverlay(p);
    };
    const cleanupDrag = () => {
      drag = null;
      lockChart(false);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
    };
    const up = () => {
      if (!drag) return;
      if (drag.moved) save(); else undoStack.pop();
      cleanupDrag();
      if (sel && sel.p === p) ensureDrawingHistory(p);
    };
    const cancel = () => {
      if (!drag) return;
      const original = drag.orig;
      Object.keys(sel.d).forEach((key) => { if (!(key in original)) delete sel.d[key]; });
      Object.assign(sel.d, JSON.parse(JSON.stringify(original)));
      undoStack.pop();
      cleanupDrag();
      renderOverlay(p);
      say('Drawing edit cancelled');
    };
    p.el.addEventListener('pointerdown', (e) => {
      if (picking || (tool !== 'cursor' && tool !== 'dot') || S.hideDraw) return;
      const m = getMapper(p); if (!m) return;
      const q = xy(e), list = S.draw[dk(p)] || [];
      const near = (z) => Math.hypot(q.x - m.X(m.Ix(z.t)), q.y - m.Y(z.p)) < 16;
      const own = sel && sel.p === p && list.includes(sel.d) ? sel.d : null;
      let end = null;
      if (own && (own.k === 'long_pos' || own.k === 'short_pos')) {
        const rightX = Math.max(m.X(m.Ix(own.b.t)), m.X(m.Ix(own.a.t)) + 70);
        if (Math.abs(q.x - rightX) < 14 && Math.abs(q.y - m.Y(own.a.p)) < 22) end = 'width';
        else if (own.tp && near(own.tp)) end = 'tp';
        else if (own.sl && near(own.sl)) end = 'sl';
        else if (near(own.a)) end = 'a';
      } else if (own && !own.pts) {
        end = near(own.b) ? 'b' : near(own.a) ? 'a' : null;
      }
      const d = end ? own : list[window.FXWTools.hitTest(list, m, q.x, q.y)];
      if (d && (d.k === 'long_pos' || d.k === 'short_pos') && !end) {
        const rightX = Math.max(m.X(m.Ix(d.b.t)), m.X(m.Ix(d.a.t)) + 70);
        if (Math.abs(q.x - rightX) < 14 && Math.abs(q.y - m.Y(d.a.p)) < 22) end = 'width';
        else if (d.tp && near(d.tp)) end = 'tp';
        else if (d.sl && near(d.sl)) end = 'sl';
        else if (near(d.a)) end = 'a';
      }
      sel = d ? { p, d } : null;
      renderAllOverlays();
      if (!d) return;
      e.stopPropagation(); e.preventDefault();
      setActive(panes.indexOf(p));
      // Allow selecting locked drawings so they can be deleted, but keep
      // their geometry immutable while either lock is active.
      if (S.lockDraw || d.locked) return;
      pushUndo(dk(p));
      drag = { q, end, orig: JSON.parse(JSON.stringify(d)) };
      lockChart(true);
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
    }, true);
    p.el.addEventListener('touchmove', (e) => { if (drag) { e.preventDefault(); e.stopPropagation(); } }, { passive: false, capture: true });
    p.el.addEventListener('dblclick', () => {
      if (!sel || sel.p !== p || sel.d.text === undefined || S.lockDraw) return;
      const t = prompt('Edit label:', sel.d.text);
      if (t === null) return;
      pushUndo(dk(p)); sel.d.text = t; save(); renderOverlay(p);
    });
  }

  function deleteSelected() {
    const list = sel && S.draw[dk(sel.p)];
    const i = list ? list.indexOf(sel.d) : -1;
    if (i < 0) return say('Tap a drawing first (cursor tool)');
    pushUndo(dk(sel.p)); list.splice(i, 1); sel = null; save(); renderAllOverlays();
  }

  /* ---------- Multi-Pane Grid, Left Dock & Floating Top Favourites Bar ---------- */
  function build() {
    endReplay();
    panes.forEach((p) => {
      p.run++;
      if (p.overlayResizeObserver) p.overlayResizeObserver.disconnect();
      if (p._overlayFrame) cancelAnimationFrame(p._overlayFrame);
      destroyPaneChart(p);
    });
    panes = [];
    $('grid').innerHTML = '';
    while (S.panes.length < S.layout) {
      S.panes.push({ sym: S.panes[0].sym, tf: Object.keys(TF)[S.panes.length % 8], ind: {} });
    }
    for (let i = 0; i < S.layout; i++) {
      const el = document.createElement('div'); el.className = 'pane';
      const host = document.createElement('div'); host.className = 'pane-chart-host';
      const cv = document.createElement('canvas'); cv.className = 'pane-draw-cv';
      const ohlc = document.createElement('div'); ohlc.className = 'pane-ohlc';
      const banner = document.createElement('div'); banner.className = 'pane-banner'; banner.style.display = 'none';
      el.append(host, cv, ohlc, banner);
      el.addEventListener('pointerdown', () => setActive(i));
      $('grid').append(el);
      const p = { el, host, cv, ohlc, banner, cfg: S.panes[i], bars: [], run: 0, chart: null, series: null, priceLines: [], _overlayFrame: 0, _overlayPainted: false };
      panes.push(p);
      if (window.ResizeObserver) {
        p.overlayResizeObserver = new ResizeObserver(() => scheduleOverlayRender(p));
        p.overlayResizeObserver.observe(el);
      }
      bindOverlay(p);
      bindEdit(p);
    }
    shape();
    S.active = Math.min(S.active, S.layout - 1);
    setActive(S.active);
    updateCanvasInteractivity();
    return Promise.all(panes.map((p) => loadPane(p)));
  }

  window.addEventListener('resize', () => panes.forEach(scheduleOverlayRender), { passive: true });
  window.addEventListener('orientationchange', () => panes.forEach(scheduleOverlayRender), { passive: true });

  function shape() {
    const n = S.layout, wide = innerWidth > innerHeight;
    const cols = n === 1 ? 1 : wide ? Math.ceil(n / (n > 2 ? 2 : 1) / (n > 8 ? 1.5 : 1)) : n < 4 ? 1 : 2;
    $('grid').style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    $('grid').style.gridTemplateRows = `repeat(${Math.ceil(n / cols)}, 1fr)`;
    renderAllOverlays();
  }

  const active = () => panes[S.active];
  function setActive(i) {
    S.active = i;
    panes.forEach((p, j) => p.el.classList.toggle('on', j === i));
    if (active()) $('sym').value = active().cfg.sym;
    tfbar();
  }

  function tfbar() {
    const el = $('tfs');
    el.innerHTML = '';
    S.favTF.forEach((k) => {
      const b = document.createElement('button');
      b.textContent = TF[k][0];
      b.className = active() && active().cfg.tf === k ? 'on' : '';
      b.onclick = () => {
        const p = active();
        const timeRange = captureTimeRange(p);
        delete p.cfg.session;
        p.cfg.tf = k;
        save(); tfbar();
        loadPane(p, null, timeRange);
      };
      el.append(b);
    });
  }

  function selectTool(id) {
    tool = id;
    updateCanvasInteractivity();
    renderDock();
    renderFavBar();
    const spec = window.FXWTools.ALL_TOOLS[id];
    if (spec) say(`Tool: ${spec.name}`);
  }

  function renderFavBar() {
    const bar = $('fav-bar');
    if (!bar) return;
    bar.innerHTML = `<span class="fav-label" title="Favourite Drawing Tools">★</span>`;
    if (!S.favTool.length) {
      bar.innerHTML += `<span class="fav-empty">Star tools in Tools ★</span>`;
    } else {
      S.favTool.forEach((id) => {
        const spec = window.FXWTools.ALL_TOOLS[id]; if (!spec) return;
        const b = document.createElement('button');
        b.className = 'fav-icon-btn' + (tool === id ? ' on' : '');
        b.title = spec.name;
        b.setAttribute('aria-label', spec.name);
        b.innerHTML = window.FXWTools.svgIcon(id);
        b.onclick = () => selectTool(id);
        bar.append(b);
      });
    }
    const manage = document.createElement('button');
    manage.className = 'fav-icon-btn';
    manage.title = 'All Drawing Tools & Favourites';
    manage.setAttribute('aria-label', 'All Drawing Tools');
    manage.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.4L20.5 9l-4.3 4 1.1 5.8L12 16l-5.3 2.8L7.8 13 3.5 9l5.9-.6z"/></svg>`;
    manage.onclick = () => openPanel('toolp');
    bar.append(manage);
  }

  let dockFlyout = null;
  function renderDock() {
    const dock = $('dock');
    if (!dock) return;
    dock.innerHTML = '';

    const groups = [
      { id: 'cursors', label: 'Cursor & selection', icon: 'cursor' },
      { id: 'lines', label: 'Trend lines', icon: 'trend' },
      { id: 'fib', label: 'Fibonacci & Gann', icon: 'fib' },
      { id: 'patterns', label: 'Patterns & waves', icon: 'elliott_imp' },
      { id: 'measure', label: 'Prediction & measurement', icon: 'long_pos' },
      { id: 'shapes', label: 'Shapes & brushes', icon: 'rect' },
      { id: 'annotations', label: 'Text & annotations', icon: 'text' }
    ];
    const cats = window.FXWTools.TOOL_CATEGORIES;
    const makeButton = (cls, title, icon, fn) => {
      const b = document.createElement('button');
      b.className = 'dock-btn ' + cls;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.innerHTML = icon;
      b.onclick = fn;
      return b;
    };
    const closeFlyout = () => {
      const old = dock.querySelector('.dock-flyout');
      if (old) old.remove();
      dockFlyout = null;
    };
    groups.forEach((group) => {
      const cat = cats.find((x) => x.id === group.id);
      if (!cat) return;
      const activeInGroup = cat.tools.some((x) => x.id === tool);
      const b = makeButton((activeInGroup ? 'on ' : '') + 'dock-group-btn',
        group.label, window.FXWTools.svgIcon(group.icon), () => {
          if (dockFlyout === group.id) { closeFlyout(); return; }
          closeFlyout();
          dockFlyout = group.id;
          const fly = document.createElement('div');
          fly.className = 'dock-flyout';
          fly.setAttribute('role', 'menu');
          const head = document.createElement('div');
          head.className = 'dock-flyout-head';
          head.textContent = group.label;
          fly.append(head);
          cat.tools.forEach((spec) => {
            const item = makeButton('dock-flyout-item' + (tool === spec.id ? ' on' : ''),
              spec.name, window.FXWTools.svgIcon(spec.id), () => {
                selectTool(spec.id); closeFlyout();
              });
            const name = document.createElement('span');
            name.textContent = spec.name;
            item.append(name);
            fly.append(item);
          });
          dock.append(fly);
        });
      dock.append(b);
    });

    const sep = document.createElement('div'); sep.className = 'dock-sep'; dock.append(sep);
    const controls = [
      ['star-dock', 'All Drawing Tools & Favourites', '<svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.4L20.5 9l-4.3 4 1.1 5.8L12 16l-5.3 2.8L7.8 13 3.5 9l5.9-.6z"/></svg>', () => openPanel('toolp')],
      [S.magnet ? 'on' : '', 'Magnet Snap (OHLC)', '<svg viewBox="0 0 24 24"><path d="M6 3v7a6 6 0 0 0 12 0V3M6 7h4M14 7h4"/></svg>', () => { S.magnet = !S.magnet; save(); renderDock(); say(S.magnet ? 'Magnet ON' : 'Magnet OFF'); }],
      [S.stayDraw ? 'on' : '', 'Stay in Drawing Mode', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/></svg>', () => { S.stayDraw = !S.stayDraw; save(); renderDock(); }],
      [S.lockDraw ? 'on' : '', 'Lock All Drawings', '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>', () => { S.lockDraw = !S.lockDraw; save(); renderDock(); }],
      [S.hideDraw ? 'on' : '', 'Hide / Show Drawings', '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>', () => { S.hideDraw = !S.hideDraw; save(); renderDock(); renderAllOverlays(); }],
      ['', 'Delete selected drawing', '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/></svg>', deleteSelected],
      ['', 'Undo Drawing (Ctrl+Z)', '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 1 1 0 12h-3"/></svg>', doUndo],
      ['', 'Redo Drawing (Ctrl+Y)', '<svg viewBox="0 0 24 24"><path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 1 0 0 12h3"/></svg>', doRedo]
    ];
    controls.forEach(([cls,title,icon,fn]) => dock.append(makeButton(cls,title,icon,fn)));
  }

  function doUndo() {
    const last = undoStack.pop(); if (!last) return;
    redoStack.push({ sym: last.sym, snap: JSON.stringify(S.draw[last.sym] || []) });
    S.draw[last.sym] = JSON.parse(last.snap);
    save(); renderAllOverlays();
  }
  function doRedo() {
    const last = redoStack.pop(); if (!last) return;
    undoStack.push({ sym: last.sym, snap: JSON.stringify(S.draw[last.sym] || []) });
    S.draw[last.sym] = JSON.parse(last.snap);
    save(); renderAllOverlays();
  }

  document.addEventListener('keydown', (e) => {
    if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); deleteSelected(); }
    else if (e.key === 'Escape' && sel) { sel = null; renderAllOverlays(); }
    else if (e.key === 'Escape' && picking) { picking = false; cutAgainMode = false; updateCanvasInteractivity(); renderAllOverlays(); say('Cut cancelled'); }
  });

  /* ---------- Slim Bottom Bar Replay (1x, 2x, 3x, 5x, 7x, 10x) & Paper Trading ---------- */
  const price = () => {
    if (!rp) return null;
    const d = TF[rp.pane.cfg.tf][1];
    const bars = rp.pane.bars.filter((x) => x.t + d <= rp.now);
    return bars[bars.length - 1] || null;
  };
  const defUnits = () => ({ GOLD: 1, SILVER: 50, 'US OIL': 10, 'S&P 500': 1, NASDAQ: 1, US30: 1, BITCOIN: 0.01 }[rp?.pane.cfg.sym] || 1000);
  const pnl = (t, x) => {
    const v = (x - t.entry) * t.side * t.units;
    return ['USDJPY', 'USDCHF', 'USDCAD'].includes(t.sym) ? v / x : v;
  };

  function updateReplayBar() {
    const bar = $('replay-bar');
    if (!bar) return;
    if (!rp) { bar.classList.remove('on'); return; }
    bar.classList.add('on');
    bar.innerHTML = '';

    const tag = document.createElement('span');
    tag.className = 'rp-tag';
    tag.textContent = rp.timer ? 'HISTORICAL REPLAY · PLAYING' : 'HISTORICAL REPLAY';

    const curBar = price();
    const info = document.createElement('span');
    info.className = 'rp-info';
    info.textContent = curBar ? new Date((curBar.t - 10800) * 1000).toISOString().slice(0, 16).replace('T', ' ') : '';

    const mk = (txt, fn, cls) => {
      const b = document.createElement('button');
      b.textContent = txt; if (cls) b.className = cls; b.onclick = fn; return b;
    };

    if (barMin) return bar.append(mk('◀', () => jumpBars(-1)), mk(rp.timer ? '⏸' : '▶', togglePlayReplay), mk('▶|', nextBar), mk('▲ Replay', () => { barMin = false; updateReplayBar(); }));
    bar.append(
      mk('▼ Min', () => { barMin = true; updateReplayBar(); }),
      tag,
      mk('✂ Cut', enterCutAgain, 'warn-btn'),
      mk('-50', () => jumpBars(-50)),
      mk('-20', () => jumpBars(-20)),
      mk('◀', () => jumpBars(-1)),
      mk(rp.timer ? '⏸' : '▶', togglePlayReplay, rp.timer ? 'on' : ''),
      mk('▶|', nextBar),
      ...REPLAY_SPEEDS.map((sp) => mk(sp.label, () => setSpeed(sp.ms, sp.label), rp.speedLabel === sp.label ? 'on' : '')),
      info,
      mk('Tracker', () => { btTab = 'perf'; openPanel('replay'); }),
      mk('Reset', resetReplay),
      mk('Stop', () => { endReplay(); $('panel').style.display = 'none'; }, 'danger')
    );
  }

  function enterPickReplay() {
    const p = active();
    if (!p || p.tvMode || !p.bars.length) {
      return say('Import a CSV candle dataset to use Pro Charts in this offline build');
    }
    picking = true;
    cutAgainMode = false;
    tool = 'cursor';
    updateCanvasInteractivity();
    renderDock();
    renderFavBar();
    $('panel').style.display = 'none';
    say('Click any historical candle to start Bar Replay (Esc to cancel)');
    renderAllOverlays();
  }

  function startReplay(p, cutTime) {
    picking = false;
    cutAgainMode = false;
    const step = TF[p.cfg.tf][1];
    rp = { pane: p, now: cutTime + step, firstCut: cutTime, ms: 1000, speedLabel: '1x', timer: null };
    updateCanvasInteractivity();
    const view = p.chart.timeScale().getVisibleLogicalRange();
    panes.forEach((q) => applySeriesData(q, q === p ? view : null));
    panes.filter((q) => q !== p).forEach(async (q) => {
      for (let i = 0; i < 15 && rp && !q.done && q.bars.length && q.bars[0].t > cutTime; i++) await loadOlder(q);
    });
    updateReplayBar();
    say('Historical Replay active — select speed 1x to 10x below');
  }

  function enterCutAgain() {
    if (!rp) return;
    if (rp.timer) { clearInterval(rp.timer); rp.timer = null; }
    picking = true;
    cutAgainMode = true;
    tool = 'cursor';
    updateCanvasInteractivity();
    applySeriesData(rp.pane);
    updateReplayBar();
    say('Click any earlier candle to cut further back (Esc to cancel)');
  }

  function applyNewCut(p, newCutTime) {
    picking = false;
    cutAgainMode = false;
    const step = TF[p.cfg.tf][1];
    rp.now = newCutTime + step;
    rp.firstCut = newCutTime;
    const view = p.chart.timeScale().getVisibleLogicalRange();
    acct.pos = acct.pos.filter((pos) => (pos.barT || 0) <= newCutTime);
    updateCanvasInteractivity();
    panes.forEach((q) => applySeriesData(q, q === p ? view : null));
    updateReplayBar();
    say('Re-cut historical replay bar');
  }

  function jumpBars(delta) {
    if (!rp) return;
    const d = TF[rp.pane.cfg.tf][1];
    const bars = rp.pane.bars;
    const visCount = bars.filter((x) => x.t + d <= rp.now).length;
    const targetIdx = Math.max(5, Math.min(bars.length - 1, visCount - 1 + delta));
    rp.now = bars[targetIdx].t + d;
    if (delta < 0) acct.pos = acct.pos.filter((pos) => (pos.barT || 0) <= bars[targetIdx].t);
    afterReplayStep();
  }

  function resetReplay() {
    if (!rp) return;
    clearInterval(rp.timer); rp.timer = null;
    rp.now = rp.firstCut + TF[rp.pane.cfg.tf][1];
    acct.pos = acct.pos.filter((x) => (x.barT || 0) <= rp.firstCut);
    afterReplayStep();
  }

  function togglePlayReplay() {
    if (!rp) return;
    if (rp.timer) { clearInterval(rp.timer); rp.timer = null; }
    else rp.timer = setInterval(nextBar, rp.ms);
    updateReplayBar();
    if ($('panel').style.display === 'block' && $('panel').dataset.n === 'replay' && btTab !== 'trade') openPanel('replay');
  }

  function setSpeed(ms, label) {
    if (!rp) return;
    rp.ms = ms;
    rp.speedLabel = label;
    if (rp.timer) { clearInterval(rp.timer); rp.timer = setInterval(nextBar, rp.ms); }
    updateReplayBar();
    say(`Replay speed: ${label}`);
  }

  function endReplay() {
    if (!rp) { picking = false; cutAgainMode = false; updateCanvasInteractivity(); return; }
    clearInterval(rp.timer);
    if (acct.pos.length) {
      const k = price();
      if (k) acct.pos.slice().forEach((t) => closeTrade(t, k.c, 'REPLAY_EXIT'));
    }
    const oldPane = rp.pane;
    rp = null; picking = false; cutAgainMode = false;
    updateCanvasInteractivity();
    save(); updateReplayBar(); say('Returned to live chart');
    if (oldPane) panes.forEach((q) => loadPane(q));
  }

  function nextBar() {
    if (!rp) return;
    const d = TF[rp.pane.cfg.tf][1];
    const k = rp.pane.bars.find((x) => x.t + d > rp.now);
    if (!k) {
      clearInterval(rp.timer); rp.timer = null;
      say('Reached end of loaded historical candles');
      updateReplayBar();
      return;
    }
    rp.now = k.t + d;
    for (const t of acct.pos.slice()) {
      const hitSL = t.sl && (t.side > 0 ? k.l <= t.sl : k.h >= t.sl);
      const hitTP = t.tp && (t.side > 0 ? k.h >= t.tp : k.l <= t.tp);
      if (hitSL) closeTrade(t, t.side > 0 ? Math.min(k.o, t.sl) : Math.max(k.o, t.sl), 'SL');
      else if (hitTP) closeTrade(t, t.side > 0 ? Math.max(k.o, t.tp) : Math.min(k.o, t.tp), 'TP');
    }
    afterReplayStep();
  }

  function placeOrder(side, units, sl, tp) {
    const k = price();
    if (!k) return say('Wait for candles to load');
    const e = k.c;
    if (!(units > 0)) return say('Enter units above zero');
    if (sl && (e - sl) * side <= 0) return say('Stop loss is on the wrong side of price');
    if (tp && (tp - e) * side <= 0) return say('Take profit is on the wrong side of price');
    const rrr = window.FXWBacktest.calcRRR(side, e, sl, tp);
    acct.units = units;
    acct.pos.push({
      id: 'T' + Date.now() + Math.floor(Math.random() * 999),
      sym: rp.pane.cfg.sym, side, units, entry: e,
      sl: sl || 0, tp: tp || 0, rrr,
      barT: k.t, openedAt: Date.now(),
    });
    say(`${side > 0 ? 'LONG' : 'SHORT'} @ ${e.toFixed(SYMS[rp.pane.cfg.sym][0])}`);
    afterReplayStep();
  }

  function closeTrade(t, exitPx, reason = 'MANUAL') {
    const pl = pnl(t, exitPx);
    acct.bal += pl;
    const closed = {
      id: t.id || ('T' + Date.now()),
      sym: t.sym, side: t.side, units: t.units,
      entry: t.entry, exit: exitPx, sl: t.sl || 0, tp: t.tp || 0,
      rrr: window.FXWBacktest.calcRRR(t.side, t.entry, t.sl, t.tp),
      pl, reason, startCap: acct.start, endCap: acct.bal,
      openedAt: t.openedAt || Date.now(), closedAt: Date.now(),
    };
    acct.hist.push(closed);
    const idx = acct.pos.indexOf(t);
    if (idx >= 0) acct.pos.splice(idx, 1);
    if (window.FXWSupabase && window.FXWSupabase.isAuthenticated()) {
      window.FXWSupabase.upsertPaperTrade(closed).catch(() => {});
    }
  }

  function afterReplayStep() {
    save();
    if (rp) panes.forEach((q) => applySeriesData(q));
    updateReplayBar();
    // Avoid wiping focused inputs while typing in the order ticket
    const P = $('panel');
    if (P && P.style.display === 'block' && P.dataset.n === 'replay' && document.activeElement?.tagName !== 'INPUT') {
      openPanel('replay');
    }
  }

  /* ---------- Saved Layouts Capture & Restore (IndexedDB via FXWLayouts) ---------- */
  function captureProLayout(name) {
    let visibleRange = null;
    try { if (active()?.chart) visibleRange = active().chart.timeScale().getVisibleLogicalRange(); } catch (e) {}
    return {
      name,
      scope: 'pro',
      symbol: active()?.cfg.sym || 'BITCOIN',
      timeframe: active()?.cfg.tf || 'M15',
      source: provider(active()?.cfg.sym || 'BITCOIN'),
      visibleRange,
      candleSettings: S.candleSettings,
      drawings: S.draw,
      layoutCount: S.layout,
      panes: S.panes,
      favTool: S.favTool,
      favTF: S.favTF,
      sync: Boolean(S.sync),
      replay: rp ? { pane: panes.indexOf(rp.pane), cut: rp.firstCut, now: rp.now } : null,
      toolbarPrefs: { magnet: S.magnet, stayDraw: S.stayDraw, hideDraw: S.hideDraw, lockDraw: S.lockDraw },
    };
  }

  function restoreReplay(r) {
    const p = r && panes[r.pane];
    if (!p || !p.bars.length) return false;
    startReplay(p, r.cut); rp.now = r.now; afterReplayStep();
    return true;
  }

  async function applyProLayout(ly) {
    await flushWs();
    S.wsId = null;
    endReplay();
    ly = (await window.FXWLayouts.get(ly.id)) || ly;
    S.sync = Boolean(ly.sync);
    if (ly.layoutCount) S.layout = ly.layoutCount;
    if (Array.isArray(ly.panes) && ly.panes.length) S.panes = JSON.parse(JSON.stringify(ly.panes));
    else if (ly.symbol) S.panes = [{ sym: ly.symbol, tf: ly.timeframe || 'M15', ind: {} }];
    if (ly.drawings && typeof ly.drawings === 'object') S.draw = JSON.parse(JSON.stringify(ly.drawings));
    if (ly.candleSettings) S.candleSettings = Object.assign({}, DEF.candleSettings, ly.candleSettings);
    if (Array.isArray(ly.favTool) && ly.favTool.length) S.favTool = ly.favTool.filter((id) => window.FXWTools.ALL_TOOLS[id]);
    if (Array.isArray(ly.favTF) && ly.favTF.length) S.favTF = ly.favTF.slice();
    if (ly.toolbarPrefs) Object.assign(S, ly.toolbarPrefs);
    save();
    renderDock();
    renderFavBar();
    await build();
    if (restoreReplay(ly.replay)) {}
    else if (ly.visibleRange && panes[0]?.chart) panes[0].chart.timeScale().setVisibleLogicalRange(ly.visibleRange);
    S.wsId = ly.id;
    save();
    say(`Loaded layout: ${ly.name}`);
  }

  /* ---------- Overlay Panels ---------- */
  function openPanel(name) {
    const P = $('panel');
    P.style.display = 'block';
    if (P.dataset.n !== name) panelMin = false;
    P.classList.toggle('min', panelMin);
    P.dataset.n = name;
    P.innerHTML = '';

    const head = document.createElement('div'); head.className = 'panel-head';
    const titleMap = {
      toolp: 'All TradingView Drawing Tools — Star (★) for Floating Favourites Bar',
      tfp: 'Favourite Timeframes',
      ind: 'Indicators & CSV Import',
      layouts: 'Saved Chart Layouts (IndexedDB) & Multi-Chart Grid',
      sessions: 'Saved Candle Sessions',
      settings: 'Appearance Settings',
      chartsettings: 'Chart Settings',
      replay: 'Bar Replay & Paper Money Backtest Tracker',
    };
    head.innerHTML = `<span class="panel-title">${titleMap[name] || name}</span>`;
    const closeBtn = document.createElement('button');
    closeBtn.textContent = '✕ Close';
    closeBtn.onclick = () => { panelMin = false; P.style.display = 'none'; };
    const minBtn = document.createElement('button');
    minBtn.textContent = panelMin ? '▲ Expand' : '▼ Minimize';
    minBtn.onclick = () => { panelMin = !panelMin; openPanel(name); };
    head.append(minBtn, closeBtn);
    P.append(head);

    const row = (...els) => { const d = document.createElement('div'); d.className = 'row'; d.append(...els); P.append(d); return d; };
    const btn = (t, f, cls) => { const b = document.createElement('button'); b.textContent = t; b.onclick = f; if (cls) b.className = cls; return b; };
    const num = (v, ph) => { const i = document.createElement('input'); i.type = 'number'; i.step = 'any'; i.value = v; i.placeholder = ph || ''; return i; };
    const txt = (t, cls) => { const s = document.createElement('span'); s.textContent = t; if (cls) s.className = cls; return s; };

    /* --- APPEARANCE SETTINGS --- */
    if (name === 'settings') {
      row(txt('Choose the interface appearance. Your choice is saved on this device.'));
      row(
        btn((themeMode === 'dark' ? '✓ ' : '') + 'Dark Theme', () => { applyTheme('dark'); openPanel('settings'); }, themeMode === 'dark' ? 'on' : ''),
        btn((themeMode === 'light' ? '✓ ' : '') + 'Light Theme', () => { applyTheme('light'); openPanel('settings'); }, themeMode === 'light' ? 'on' : '')
      );
      row(txt('Theme changes affect the terminal interface and chart canvas. Drawings, chart data and saved layouts are preserved.'));
    }

    /* --- CHART SETTINGS --- */
    if (name === 'chartsettings') {
      const cs = S.candleSettings;
      const colorInput = (value, label) => {
        const wrap = document.createElement('label');
        wrap.className = 'chart-setting-field';
        wrap.append(txt(label));
        const input = document.createElement('input');
        input.type = 'color';
        input.value = value;
        wrap.append(input);
        return { wrap, input };
      };
      const up = colorInput(cs.upColor || '#22d3a6', 'Bullish candle');
      const down = colorInput(cs.downColor || '#ff5450', 'Bearish candle');
      const applyChartColors = () => {
        cs.upColor = up.input.value;
        cs.downColor = down.input.value;
        panes.forEach((p) => {
          if (!p.chart || !p.series) return;
          p.series.applyOptions({
            upColor: cs.upColor, wickUpColor: cs.upColor,
            downColor: cs.downColor, wickDownColor: cs.downColor,
          });
        });
        save();
      };
      up.input.onchange = applyChartColors;
      down.input.onchange = applyChartColors;
      row(up.wrap, down.wrap);
      const gridToggle = btn(cs.gridVisible ? '✓ Grid Lines On' : 'Grid Lines Off', () => {
        cs.gridVisible = !cs.gridVisible;
        const pal = themePalette();
        panes.forEach((p) => p.chart?.applyOptions({ grid: {
          vertLines: { color: cs.gridVisible ? pal.grid : 'transparent' },
          horzLines: { color: cs.gridVisible ? pal.grid : 'transparent' },
        }}));
        save(); openPanel('chartsettings');
      }, cs.gridVisible ? 'on' : '');
      row(gridToggle);
      row(txt('Theme changes automatically set the chart canvas to white in Light Theme and dark in Dark Theme. Candle colours and grid preference are saved separately.'));
    }

    /* --- ALL TRADINGVIEW TOOLS --- */
    if (name === 'toolp') {
      row(txt('Click any tool to draw. Star (★) tools to pin them in the floating toolbar along the top of the chart (works in fullscreen).'));
      window.FXWTools.TOOL_CATEGORIES.forEach((cat) => {
        const ct = document.createElement('div');
        ct.className = 'tool-cat-title';
        ct.textContent = `${cat.name} (${cat.tools.length})`;
        P.append(ct);
        const grid = document.createElement('div');
        grid.className = 'tool-grid';
        cat.tools.forEach((t) => {
          const isFav = S.favTool.includes(t.id);
          const item = document.createElement('div');
          item.className = 'tool-item' + (tool === t.id ? ' active' : '');
          const pick = document.createElement('button');
          pick.className = 'pick-btn';
          pick.innerHTML = `${window.FXWTools.svgIcon(t.id)}<span>${t.name}</span>`;
          pick.onclick = () => { selectTool(t.id); P.style.display = 'none'; };
          const star = document.createElement('button');
          star.className = 'star-btn' + (isFav ? ' on' : '');
          star.textContent = isFav ? '★' : '☆';
          star.title = isFav ? 'Remove from floating favourites toolbar' : 'Add to floating favourites toolbar';
          star.onclick = () => {
            S.favTool = isFav ? S.favTool.filter((x) => x !== t.id) : [...S.favTool, t.id];
            save(); renderFavBar(); openPanel('toolp');
          };
          item.append(pick, star);
          grid.append(item);
        });
        P.append(grid);
      });
    }

    /* --- FAVOURITE TIMEFRAMES --- */
    if (name === 'tfp') {
      row(...Object.keys(TF).map((k) => {
        const on = S.favTF.includes(k);
        return btn((on ? '★ ' : '☆ ') + TF[k][0], () => {
          S.favTF = Object.keys(TF).filter((x) => (x === k ? !on : S.favTF.includes(x)));
          save(); tfbar(); openPanel('tfp');
        }, on ? 'on' : '');
      }));
    }

    /* --- INDICATORS & CANDLE COLORS --- */
    if (name === 'ind') {
      const I = active().cfg.ind;
      const apply = () => { save(); applySeriesData(active()); openPanel('ind'); };
      const e = num(I.ema || 50), m = num(I.sma || 200);
      row(txt('EMA Period:'), e, btn(I.ema ? 'Remove EMA' : 'Add EMA', () => { I.ema = I.ema ? 0 : Math.max(1, Math.round(+e.value) || 50); apply(); }, I.ema ? 'on' : ''));
      row(txt('SMA Period:'), m, btn(I.sma ? 'Remove SMA' : 'Add SMA', () => { I.sma = I.sma ? 0 : Math.max(1, Math.round(+m.value) || 200); apply(); }, I.sma ? 'on' : ''));
      row(
        btn('DATE Engulfing Signals', () => { I.engulf = !I.engulf; apply(); }, I.engulf ? 'on' : ''),
        btn(S.candleSettings.gridVisible ? 'Hide Grid' : 'Show Grid', () => {
          S.candleSettings.gridVisible = !S.candleSettings.gridVisible;
          save();
          if (active().chart) {
            active().chart.applyOptions({
              grid: {
                vertLines: { color: S.candleSettings.gridVisible ? themePalette().grid : 'transparent' },
                horzLines: { color: S.candleSettings.gridVisible ? themePalette().grid : 'transparent' },
              },
            });
          }
          openPanel('ind');
        }),
        btn('Clear Drawings on ' + active().cfg.sym, () => {
          if (!confirm(`Clear all drawings on ${active().cfg.sym}?`)) return;
          pushUndo(dk(active()));
          delete S.draw[dk(active())];
          save(); renderAllOverlays();
        }, 'danger')
      );
      const f = document.createElement('input'); f.type = 'file'; f.accept = '.csv';
      f.onchange = async () => {
        const t = await f.files[0].text();
        csv = t.trim().split(/\r?\n/).map((l) => {
          const v = l.split(/[,;\t]/);
          return { t: isNaN(+v[0]) ? Math.floor(Date.parse(v[0]) / 1000) : Math.floor(+v[0]), o: +v[1], h: +v[2], l: +v[3], c: +v[4] };
        }).filter((x) => [x.t, x.o, x.h, x.l, x.c].every(isFinite)).sort((a, b) => a.t - b.t);
        endReplay(); delete active().cfg.session; active().cfg.sym = 'CSV'; $('sym').value = 'CSV'; loadPane(active());
        say(`${csv.length} CSV candles loaded`);
      };
      row(txt('Import CSV (time,o,h,l,c):'), f);
    }

    /* --- SAVED CHART LAYOUTS (INDEXEDDB) + MULTI-CHART GRID --- */
    if (name === 'layouts') {
      row(txt('Multi-Chart Grid:'), ...[1, 2, 3, 4, 6, 8, 9, 12].map((n) => btn(String(n), () => { S.layout = n; save(); build(); openPanel('layouts'); }, S.layout === n ? 'on' : '')));

      const nameIn = document.createElement('input');
      nameIn.placeholder = 'Layout name (e.g. BTC 15m DATE)';
      nameIn.style.flex = '1'; nameIn.style.minWidth = '180px';
      row(btn('Sync charts: ' + (S.sync ? 'on' : 'off'), () => { S.sync = !S.sync; save(); openPanel('layouts'); }, S.sync ? 'on' : ''), txt(S.wsId ? 'Auto-save is on for the open workspace' : 'Save or load a workspace to turn on auto-save'));
      row(nameIn, btn('Save as', async () => {
        const nm = nameIn.value.trim();
        if (!nm) return say('Enter a layout name first');
        try {
          S.wsId = (await window.FXWLayouts.save(captureProLayout(nm))).id; save();
          nameIn.value = '';
          say(`Saved layout "${nm}" to IndexedDB`);
          openPanel('layouts');
        } catch (e) { say(e.message); }
      }, 'on'));

      const listBox = document.createElement('div');
      P.append(listBox);
      window.FXWLayouts.list().then((items) => {
        if (!items.length) {
          listBox.innerHTML = '<p style="color:#6DA9BE;margin:8px 0;">No saved layouts yet. Layouts persist locally in IndexedDB with zero login required.</p>';
          return;
        }
        items.forEach((ly) => {
          const r = document.createElement('div'); r.className = 'layout-row';
          const meta = document.createElement('div'); meta.className = 'layout-meta';
          meta.innerHTML = `<span class="layout-name">${ly.name.replace(/</g, '&lt;')}</span><span class="layout-sub">${ly.symbol} · ${ly.timeframe} · ${ly.scope.toUpperCase()} · ${window.FXWLayouts.countDrawings(ly)} drawing(s) · ${new Date(ly.updatedAt).toLocaleString()}</span>`;
          const acts = document.createElement('div'); acts.className = 'row'; acts.style.margin = '0';
          acts.append(
            btn('Load', () => { applyProLayout(ly); P.style.display = 'none'; }, 'on'),
            btn('Update', async () => {
              if (!confirm(`Overwrite layout "${ly.name}" with current chart state?`)) return;
              await window.FXWLayouts.update(ly.id, captureProLayout(ly.name));
              say(`Updated "${ly.name}"`); openPanel('layouts');
            }),
            btn('Rename', async () => {
              const nm = prompt('New name:', ly.name);
              if (!nm || !nm.trim()) return;
              await window.FXWLayouts.rename(ly.id, nm.trim());
              say(`Renamed to "${nm.trim()}"`); openPanel('layouts');
            }),
            btn('Duplicate', async () => {
              await window.FXWLayouts.duplicate(ly.id);
              openPanel('layouts');
            }),
            btn('Delete', async () => {
              if (!confirm(`Delete layout "${ly.name}" permanently?`)) return;
              if (S.wsId === ly.id) { clearTimeout(wsTimer); S.wsId = null; save(); }
              await window.FXWLayouts.remove(ly.id);
              say(`Deleted "${ly.name}"`); openPanel('layouts');
            }, 'danger')
          );
          r.append(meta, acts);
          listBox.append(r);
        });
      });

      const imp = document.createElement('input'); imp.type = 'file'; imp.accept = '.json,application/json'; imp.style.display = 'none';
      imp.onchange = async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        try { const n = await window.FXWLayouts.importJSON(await f.text()); say(`Imported ${n} layout(s)`); openPanel('layouts'); }
        catch (err) { say('Invalid layout JSON'); }
      };
      row(
        btn('Export Layouts JSON', async () => {
          const raw = await window.FXWLayouts.exportAllJSON();
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
          a.download = `FXWINNERS-layouts-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
        }),
        btn('Import JSON', () => imp.click()),
        imp
      );
    }

    /* --- SESSIONS (LOCAL + OPTIONAL SUPABASE) --- */
    if (name === 'sessions') {
      const i = document.createElement('input'); i.placeholder = 'Session name (e.g. BTC-NY)';
      const put = (n, d) => idb('put', 'session|' + n, d);
      const use = (n) => {
        endReplay();
        idb('get', 'session|' + n).then((d) => {
          if (!d) return;
          const p = active(); p.cfg.sym = d.sym; p.cfg.tf = d.tf; p.cfg.session = n;
          $('sym').value = d.sym; save(); tfbar(); loadPane(p); P.style.display = 'none';
        });
      };
      row(i, btn('Save Chart Candles', async () => {
        const n = i.value.trim().replace(/[^A-Za-z0-9_-]+/g, '-'), p = active();
        if (!n || !p.bars.length) return say('Enter a name and load candles first');
        say((await put(n, { sym: p.cfg.sym, tf: p.cfg.tf, bars: p.bars })) ? 'Saved on device: ' + n : 'Save failed');
        openPanel('sessions');
      }, 'on'));
      const local = row(txt('Device:'));
      idb('keys').then((k) => (k || []).filter((x) => String(x).startsWith('session|')).forEach((x) => {
        const n = x.slice(8);
        local.append(btn(n, () => use(n)), btn('✕', async () => { await idb('del', x); openPanel('sessions'); }, 'danger'));
      }));
    }

    /* --- BAR REPLAY & 17-METRIC BACKTEST TRACKER --- */
    if (name === 'replay') {
      const k = rp ? price() : null;
      const curPx = k ? k.c : 0;
      const uPnL = rp ? acct.pos.reduce((a, t) => a + pnl(t, curPx), 0) : 0;
      const M = window.FXWBacktest.computeMetrics(acct, uPnL);

      const tabs = document.createElement('div'); tabs.className = 'bt-tabs';
      tabs.append(
        btn('Trade Ticket & Positions', () => { btTab = 'trade'; openPanel('replay'); }, btTab === 'trade' ? 'on' : ''),
        btn('Performance Tracker (17 KPIs)', () => { btTab = 'perf'; openPanel('replay'); }, btTab === 'perf' ? 'on' : ''),
        btn(`Trade Journal (${acct.hist.length})`, () => { btTab = 'journal'; openPanel('replay'); }, btTab === 'journal' ? 'on' : '')
      );
      P.append(tabs);

      if (!rp) {
        row(btn('✂ Choose Starting Candle on Chart', enterPickReplay, 'warn-btn'));
      } else {
        row(
          btn('✂ Cut Again', enterCutAgain, 'warn-btn'),
          btn(rp.timer ? '⏸ Pause' : '▶ Play', togglePlayReplay, rp.timer ? 'on' : ''),
          btn('Exit Replay', () => { endReplay(); openPanel('replay'); }, 'danger')
        );
      }

      if (btTab === 'trade') {
        if (rp) {
          const dec = SYMS[rp.pane.cfg.sym][0];
          const uIn = num(acct.units || defUnits(), 'Units');
          const slIn = num('', 'SL');
          const tpIn = num('', 'TP');
          const rrrOut = txt('R:R —', 'rrr-badge');
          const updateRRR = () => {
            const pNow = price()?.c || 0;
            const slv = +slIn.value, tpv = +tpIn.value;
            const sg = slv ? (pNow > slv ? 1 : -1) : tpv ? (tpv > pNow ? 1 : -1) : 1;
            rrrOut.textContent = 'R:R ' + window.FXWBacktest.formatRRR(window.FXWBacktest.calcRRR(sg, pNow, slv, tpv));
          };
          slIn.oninput = tpIn.oninput = updateRRR;
          row(txt('Units'), uIn, txt('SL'), slIn, txt('TP'), tpIn, rrrOut);
          row(
            btn('▲ BUY / LONG', () => placeOrder(1, +uIn.value, +slIn.value, +tpIn.value), 'buy-btn'),
            btn('▼ SELL / SHORT', () => placeOrder(-1, +uIn.value, +slIn.value, +tpIn.value), 'sell-btn'),
            btn('Close All', () => { const c = price(); if (c) acct.pos.slice().forEach((t) => closeTrade(t, c.c, 'CLOSE_ALL')); afterReplayStep(); }, 'danger'),
            txt(`Price: ${curPx.toFixed(dec)} | Equity: $${M.equity.toFixed(2)} | Open PnL: ${uPnL >= 0 ? '+' : ''}$${uPnL.toFixed(2)}`)
          );
        }

        if (acct.pos.length) {
          const wrap = document.createElement('div'); wrap.className = 'bt-table-wrap';
          const tbl = document.createElement('table'); tbl.className = 'bt-table';
          tbl.innerHTML = `<thead><tr><th>Pair</th><th>Side</th><th>Entry</th><th>Stop Loss</th><th>Take Profit</th><th>RRR</th><th>PnL</th><th>Actions</th></tr></thead><tbody></tbody>`;
          const tb = tbl.querySelector('tbody');
          acct.pos.forEach((t) => {
            const dec = SYMS[t.sym]?.[0] ?? 5;
            const live = rp ? pnl(t, curPx) : 0;
            const rrr = window.FXWBacktest.calcRRR(t.side, t.entry, t.sl, t.tp);
            const tr = document.createElement('tr');
            tr.innerHTML = `
              <td>${t.sym}</td>
              <td class="${t.side > 0 ? 'side-long' : 'side-short'}">${t.side > 0 ? 'LONG' : 'SHORT'}</td>
              <td>${t.entry.toFixed(dec)}</td>
              <td><input type="number" step="any" class="ed-sl" value="${t.sl || ''}"></td>
              <td><input type="number" step="any" class="ed-tp" value="${t.tp || ''}"></td>
              <td><span class="rrr-badge">${window.FXWBacktest.formatRRR(rrr)}</span></td>
              <td class="${live >= 0 ? 'side-long' : 'side-short'}">${live >= 0 ? '+' : ''}$${live.toFixed(2)}</td>
              <td></td>
            `;
            const slEl = tr.querySelector('.ed-sl'), tpEl = tr.querySelector('.ed-tp');
            tr.lastElementChild.append(
              btn('Update', () => {
                const ns = +slEl.value || 0, nt = +tpEl.value || 0;
                if (ns && (curPx - ns) * t.side <= 0) return say('SL must be on risk side');
                if (nt && (nt - curPx) * t.side <= 0) return say('TP must be on reward side');
                t.sl = ns; t.tp = nt; t.rrr = window.FXWBacktest.calcRRR(t.side, t.entry, t.sl, t.tp);
                afterReplayStep();
              }, 'on'),
              ' ',
              btn('BE', () => { t.sl = t.entry; t.rrr = window.FXWBacktest.calcRRR(t.side, t.entry, t.sl, t.tp); afterReplayStep(); }),
              ' ',
              btn('Close', () => { closeTrade(t, curPx || t.entry, 'MANUAL'); afterReplayStep(); }, 'danger')
            );
            tb.append(tr);
          });
          wrap.append(tbl); P.append(wrap);
        }

        const capIn = num(acct.start);
        row(
          txt('Starting Capital $:'), capIn,
          btn('Reset Backtest Account', () => {
            if (!confirm('Reset backtest account and trade journal?')) return;
            const v = Math.max(100, +capIn.value || 10000);
            acct = { start: v, bal: v, pos: [], hist: [] };
            save(); openPanel('replay');
          }, 'danger'),
          btn('Export CSV', () => window.FXWBacktest.exportCSV(acct.hist))
        );
      }

      if (btTab === 'perf') {
        const eqWrap = document.createElement('div'); eqWrap.className = 'eq-canvas-wrap';
        eqWrap.innerHTML = `<canvas id="eq-cv"></canvas>`;
        P.append(eqWrap);
        const kpis = [
          ['Starting Capital', `$${M.startCap.toFixed(2)}`, 'ice'],
          ['Ending Capital', `$${M.equity.toFixed(2)}`, M.equity >= M.startCap ? 'pos' : 'neg'],
          ['Growth %', `${M.growthPct >= 0 ? '+' : ''}${M.growthPct.toFixed(2)}%`, M.growthPct >= 0 ? 'pos' : 'neg'],
          ['Total PnL', `${M.netPnL >= 0 ? '+' : ''}$${M.netPnL.toFixed(2)}`, M.netPnL >= 0 ? 'pos' : 'neg'],
          ['Winrate %', `${M.winRate.toFixed(1)}%`, M.winRate >= 50 ? 'pos' : 'gold'],
          ['Winning Trades', String(M.winCount), 'pos'],
          ['Losing Trades', String(M.lossCount), 'neg'],
          ['Best Asset', M.bestAsset === '—' ? '—' : `${M.bestAsset} ($${M.bestAssetPnL.toFixed(2)})`, 'gold'],
          ['Net Profit', `$${M.netProfit.toFixed(2)}`, 'pos'],
          ['Gross Profit', `$${M.grossProfit.toFixed(2)}`, 'pos'],
          ['Net Loss', `$${M.netLoss.toFixed(2)}`, 'neg'],
          ['Gross Loss', `-$${M.grossLossAbs.toFixed(2)}`, 'neg'],
          ['Max Equity DD', `$${M.maxDD.toFixed(2)} (${M.maxDDPct.toFixed(2)}%)`, 'neg'],
          ['Min Equity DD', `$${M.minDD.toFixed(2)} (${M.minDDPct.toFixed(2)}%)`, 'gold'],
          ['Profit Factor', M.profitFactor === Infinity ? '∞' : M.profitFactor.toFixed(2), M.profitFactor >= 1.5 ? 'pos' : 'gold'],
          ['Expected Return', `${M.expectancy >= 0 ? '+' : ''}$${M.expectancy.toFixed(2)}/tr`, M.expectancy >= 0 ? 'pos' : 'neg'],
          ['ROI %', `${M.roiPct >= 0 ? '+' : ''}${M.roiPct.toFixed(2)}%`, M.roiPct >= 0 ? 'pos' : 'neg'],
          ['Yield / Time', `${M.yieldPctPerDay >= 0 ? '+' : ''}${M.yieldPctPerDay.toFixed(2)}%/day`, 'ice'],
        ];
        const grid = document.createElement('div'); grid.className = 'kpi-grid';
        kpis.forEach(([lbl, val, cls]) => {
          const box = document.createElement('div'); box.className = 'kpi-box';
          box.innerHTML = `<div class="k-lbl">${lbl}</div><div class="k-val ${cls}">${val}</div>`;
          grid.append(box);
        });
        P.append(grid);
        row(btn('Export Full CSV', () => window.FXWBacktest.exportCSV(acct.hist), 'on'));
        requestAnimationFrame(() => window.FXWBacktest.drawEquityCurve($('eq-cv'), M.curve, M.startCap));
      }

      if (btTab === 'journal') {
        if (!acct.hist.length) {
          row(txt('No closed trades yet. Run Bar Replay and close trades to build your journal.'));
        } else {
          const wrap = document.createElement('div'); wrap.className = 'bt-table-wrap';
          const tbl = document.createElement('table'); tbl.className = 'bt-table';
          tbl.innerHTML = `<thead><tr><th>#</th><th>Asset</th><th>Side</th><th>Entry</th><th>Exit</th><th>SL / TP</th><th>RRR</th><th>Reason</th><th>PnL</th></tr></thead><tbody></tbody>`;
          const tb = tbl.querySelector('tbody');
          acct.hist.slice().reverse().forEach((h, idx) => {
            const dec = SYMS[h.sym]?.[0] ?? 5;
            const tr = document.createElement('tr');
            tr.innerHTML = `
              <td>${acct.hist.length - idx}</td>
              <td>${h.sym}</td>
              <td class="${h.side > 0 ? 'side-long' : 'side-short'}">${h.side > 0 ? 'LONG' : 'SHORT'}</td>
              <td>${Number(h.entry).toFixed(dec)}</td>
              <td>${Number(h.exit).toFixed(dec)}</td>
              <td>${h.sl ? Number(h.sl).toFixed(dec) : '—'} / ${h.tp ? Number(h.tp).toFixed(dec) : '—'}</td>
              <td>${window.FXWBacktest.formatRRR(h.rrr)}</td>
              <td>${h.reason || 'MANUAL'}</td>
              <td class="${h.pl >= 0 ? 'side-long' : 'side-short'}">${h.pl >= 0 ? '+' : ''}$${Number(h.pl).toFixed(2)}</td>
            `;
            tb.append(tr);
          });
          wrap.append(tbl); P.append(wrap);
        }
      }
    }
  }

  /* ---------- Wire Top Toolbar & Direct Hash Destinations ---------- */
  Object.keys(SYMS).forEach((k) => $('sym').add(new Option(k, k)));
  $('sym').onchange = () => {
    endReplay();
    delete active().cfg.session;
    active().cfg.sym = $('sym').value;
    save(); loadPane(active());
  };
  document.querySelectorAll('[data-panel]').forEach((b) => {
    b.onclick = () => {
      const P = $('panel');
      if (P.style.display === 'block' && P.dataset.n === b.dataset.panel) P.style.display = 'none';
      else openPanel(b.dataset.panel);
    };
  });
  $('replay-btn').onclick = () => {
    if (rp) { btTab = 'trade'; openPanel('replay'); }
    else enterPickReplay();
  };
  $('bt-btn').onclick = () => { btTab = 'perf'; openPanel('replay'); };
  $('fit').onclick = () => panes.forEach((p) => { try { p.chart?.timeScale().fitContent(); } catch (e) {} });
  $('full').onclick = () => {
    const a = $('app');
    if (document.fullscreenElement) return document.exitFullscreen();
    if (a.classList.contains('fake')) { a.classList.remove('fake'); return shape(); }
    if (a.requestFullscreen) a.requestFullscreen().catch(() => { a.classList.add('fake'); shape(); });
    else { a.classList.add('fake'); shape(); }
  };

  window.addEventListener('resize', shape);
  document.addEventListener('fullscreenchange', () => setTimeout(shape, 100));

  applyTheme(themeMode, false);
  renderDock();
  renderFavBar();
  const lastWs = S.wsId;
  S.wsId = null; // no auto-save until the workspace is restored
  build().then(async () => {
    const ly = lastWs && (await window.FXWLayouts.get(lastWs));
    if (ly) { restoreReplay(ly.replay); S.wsId = lastWs; }
  });
  addEventListener('pagehide', flushWs);

  // Direct destination hash handling (from Homepage Feature Tour!)
  const h = location.hash.replace('#', '').toLowerCase();
  if (h === 'tools') openPanel('toolp');
  else if (h === 'layouts') openPanel('layouts');
  else if (h === 'backtest') { btTab = 'perf'; openPanel('replay'); }
  else if (h === 'replay') setTimeout(enterPickReplay, 600);
})();
