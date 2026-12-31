(function () {
  const $ = (id) => document.getElementById(id);
  const DIGITS = { EURUSD: 5, GBPUSD: 5, USDJPY: 3, XAUUSD: 2, US30: 2 };
  const TFS = [['1m', '1', 1, 'minute'], ['5m', '5', 5, 'minute'], ['15m', '15', 15, 'minute'], ['30m', '30', 30, 'minute'],
    ['1H', '60', 1, 'hour'], ['4H', '240', 4, 'hour'], ['1D', 'D', 1, 'day'], ['1W', 'W', 1, 'week']];
  const say = (t) => ($('state').textContent = t);
  if (!window.klinecharts) return say('Chart library failed to load');

  const chart = klinecharts.init('chart', { timezone: 'Africa/Dar_es_Salaam' });
  function applyChartTheme(mode) {
    const light = mode === 'light';
    chart.setStyles(light ? 'light' : 'dark');
    chart.setStyles({
    grid: { horizontal: { color: light ? 'rgba(51,78,108,0.12)' : 'rgba(0,191,255,0.10)' }, vertical: { color: light ? 'rgba(51,78,108,0.12)' : 'rgba(0,191,255,0.10)' } },
    candle: { bar: { upColor: '#22d3a6', downColor: '#ff5450', upBorderColor: '#22d3a6', downBorderColor: '#ff5450', upWickColor: '#22d3a6', downWickColor: '#ff5450' } },
    });
  }
  applyChartTheme(localStorage.getItem('fxw_theme') === 'light' ? 'light' : 'dark');
  window.addEventListener('storage', (event) => { if (event.key === 'fxw_theme') applyChartTheme(event.newValue); });
  window.addEventListener('fxw-theme-change', (event) => applyChartTheme(event.detail?.theme));
  let tf = TFS[2];
  const resolutionOf = (p) => TFS.find((t) => t[2] === p.span && t[3] === p.type)[1];
  const symbol = () => ({ ticker: $('sym').value, pricePrecision: DIGITS[$('sym').value], volumePrecision: 0 });

  Object.keys(DIGITS).forEach((s) => $('sym').add(new Option(s, s)));
  chart.setSymbol(symbol());
  chart.setPeriod({ span: tf[2], type: tf[3] });
  chart.setDataLoader({
    // "forward" is KLineChart's name for loading older bars on the left
    async getBars({ type, timestamp, symbol, period, callback }) {
      if (type === 'backward') return callback([], false);
      const res = resolutionOf(period);
      try {
        const d = await FXWFeed.history(symbol.ticker, res, type === 'forward' ? timestamp : null);
        if (symbol.ticker !== $('sym').value || res !== tf[1]) return;
        callback(d.bars, { forward: d.hasMore, backward: false });
      } catch (e) {
        say(e.message + '. Pick the timeframe again to retry.');
        callback([], false);
      }
    },
    subscribeBar({ symbol, period, callback }) { FXWFeed.subscribe(symbol.ticker, resolutionOf(period), callback); },
    unsubscribeBar() { FXWFeed.unsubscribe(); },
  });
  FXWFeed.connect(say, () => chart.resetData());

  function button(parent, label, onClick) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => onClick(b);
    $(parent).append(b, ' ');
    return b;
  }
  $('sym').onchange = () => { chart.removeOverlay(); chart.setSymbol(symbol()); };
  TFS.forEach((t) => {
    const b = button('tfs', t[0], () => {
      tf = t;
      [...$('tfs').children].forEach((x) => x.classList.toggle('on', x === b));
      chart.setPeriod({ span: t[2], type: t[3] });
      chart.resetData();
    });
    b.className = t === tf ? 'on' : '';
  });
  const active = {};
  ['MA', 'EMA', 'BOLL', 'VOL', 'MACD', 'RSI'].forEach((name) => button('inds', name, (b) => {
    if (active[name]) {
      chart.removeIndicator({ id: active[name] });
      delete active[name];
    } else {
      const main = ['MA', 'EMA', 'BOLL'].includes(name);
      active[name] = chart.createIndicator(main ? { name, paneId: 'candle_pane' } : { name }, main);
    }
    b.classList.toggle('on', !!active[name]);
  }));
  [['Level', 'horizontalStraightLine'], ['Trend', 'segment'], ['Ray', 'rayLine'], ['Channel', 'priceChannelLine'], ['Fib', 'fibonacciLine']]
    .forEach(([label, name]) => button('tools', label, () => chart.createOverlay(name)));
  button('tools', 'Clear all', () => chart.removeOverlay());
})();
