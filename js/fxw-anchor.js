/* FXWINNERS drawing anchor layer.
   Load AFTER lightweight-charts and js/tv-tools.js, BEFORE the chart code.
   Saved anchors stay as {t: timestamp, p: price}. Navigation only changes screen positions. */
(function (global) {
  const LC = global.LightweightCharts;
  const tools = global.FXWTools;
  if (!LC || !tools) return;

  function createChart(el, options) {
    const chart = LC.createChart(el, options);
    const ts = chart.timeScale();
    let onResize = null;

    // v4.2.0 returns x = 0 for a fractional index, which happens whenever an anchor
    // time falls inside a candle (e.g. a 1m anchor shown on 1H). Use the containing candle.
    const toX = ts.logicalToCoordinate.bind(ts);
    ts.logicalToCoordinate = (i) => toX(Math.floor(i + 1e-6));

    const subscribeSize = ts.subscribeSizeChange.bind(ts);
    ts.subscribeSizeChange = (fn) => { onResize = fn; subscribeSize(fn); };

    // Redraw drawings every time the chart repaints, including price-axis drag,
    // vertical pan and autoscale, which raise no time-range event.
    const redraw = () => {
      if (onResize) onResize();
      else if (typeof global.drawLiveDrawings === 'function') global.drawLiveDrawings();
    };
    const views = [{ renderer: () => ({ draw: redraw }) }];

    const addCandles = chart.addCandlestickSeries.bind(chart);
    chart.addCandlestickSeries = (opts) => {
      const series = addCandles(opts);
      const update = series.update.bind(series);
      // Feeds resend older candles; without this the live poll stops at the first one.
      series.update = (bar) => {
        try { update(bar); } catch (e) { if (!/oldest data/i.test(e.message)) throw e; }
      };
      series.attachPrimitive({ paneViews: () => views });
      return series;
    };
    return chart;
  }
  global.LightweightCharts = Object.assign({}, LC, { createChart });

  // Anchors older than the loaded candles: place them left of the data, not at x = -999.
  function withHistory(m) {
    const c = m.c;
    if (!c || c.length < 2) return m;
    let step = Infinity;
    for (let i = 1; i < Math.min(c.length, 50); i++) step = Math.min(step, c[i].t - c[i - 1].t);
    const first = c[0].t;
    return Object.assign({}, m, { Ix: (t) => (t < first ? (t - first) / step : m.Ix(t)) });
  }

  // Never let an invalid timestamp replace a good one (it would be saved as null).
  const good = new WeakMap();
  function protect(d) {
    const g = good.get(d) || {};
    ['a', 'b', 'sl', 'tp'].forEach((k) => {
      if (!d[k]) return;
      if (Number.isFinite(d[k].t)) g[k] = d[k].t;
      else if (k in g) d[k] = Object.assign({}, d[k], { t: g[k] });
    });
    if (d.pts) {
      if (d.pts.every((q) => Number.isFinite(q.t))) g.pts = d.pts;
      else if (g.pts) d.pts = g.pts;
    }
    good.set(d, g);
  }

  const draw = tools.drawShape;
  const hit = tools.hitTest;
  tools.drawShape = (ctx, d, m, dec, pw, ph) => { protect(d); draw(ctx, d, withHistory(m), dec, pw, ph); };
  tools.hitTest = (list, m, x, y) => hit(list, withHistory(m), x, y);
})(window);
