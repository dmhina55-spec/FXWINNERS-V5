# V4.5 Deriv feed — preservation reference

## Why this document exists

FXWINNERS V5 should extend the V4.5 codebase without discarding working components simply because other modules are unfinished. This note records the role of the original V4.5 Deriv adapter so future V5 work can preserve its boundaries and avoid confusing it with the offline sample-data provider.

## Original V4.5 component map

- `js/deriv-feed.js`: browser-side adapter exposed as `window.FXWDeriv`.
- `symbols()`: retrieves the provider's available-symbol list and maps it to chart-facing symbol metadata.
- `history(symbol, granularity, options)`: converts historical candle records into the chart's compact OHLC shape: `{t,o,h,l,c}`.
- `bars(label, timeframe, before, count)`: maps chart labels/timeframes to provider symbols and candle granularities, including weekly aggregation and display-time adjustment.
- `subscribe(symbol, granularity, onBar, onError)`: maintains a per-symbol subscription and aggregates tick updates into a forming OHLC bar.
- Reconnection/resume logic: attempts to restore subscriptions after a dropped socket.
- `pro.html`: originally loaded the adapter before `pro-app.js`.
- `js/pro-app.js`: originally delegated non-CSV, non-Bitcoin candle history to `window.FXWDeriv.bars()`.

## V5 preservation rules

1. Keep provider adapters separate from chart rendering, drawing tools, layouts, theme controls, and replay controls.
2. Do not replace an existing provider adapter with a stub as a shortcut for unfinished work. If a provider is unavailable in a build, mark that state explicitly and preserve the adapter in version control/reference material.
3. Keep simulated/offline candles visibly identified as simulated. Never display them with a live-data status.
4. Keep replay data selection explicit and separate from any live-data status or provider state.
5. When changing provider interfaces, document the old and new contracts and add compatibility tests before removing an old implementation.
6. Verify history pagination, timestamp units, timeframe aggregation, forming-versus-completed candle handling, reconnect behavior, and symbol mapping independently before claiming an adapter works.

## Current V5 status

V5 currently contains an offline stub at `js/deriv-feed.js`; `pro.html` does not load that adapter, and Pro Charts currently creates deterministic sample candles in `js/pro-app.js`. This is not an active Deriv connection. No browser-level verification is implied by this document.

## Source reference

Original source: [FXWINNERS V4.5 — js/deriv-feed.js](https://github.com/dmhina55-spec/FXWINNERS-V4.5/blob/main/js/deriv-feed.js)

Original Pro Charts integration points: [FXWINNERS V4.5 — pro.html](https://github.com/dmhina55-spec/FXWINNERS-V4.5/blob/main/pro.html) and [FXWINNERS V4.5 — js/pro-app.js](https://github.com/dmhina55-spec/FXWINNERS-V4.5/blob/main/js/pro-app.js).
