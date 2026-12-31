# FXWINNERS V5

Public V5 workspace based on FXWINNERS V4.5 and the latest website-wide theme branch.

## Included
- Homepage and website assets
- Pro Charts interface, drawing tools, layouts, indicators and paper backtester
- Website-wide Dark/Light theme preference
- Offline sample candles and historical replay workspace
- CSV candle import for user-provided historical datasets

## Data mode
This V5 starter is intentionally offline/replay-only. Broker relay servers and external live-market feed connectors are not included. Pro Charts uses CSV data or empty/offline states; the Live Charts workspace uses deterministic sample candles for UI and replay testing.

## Theme
The global `fxw_theme` preference is shared across pages. Dark and Light appearance applies to the website and chart workspaces.

## Deployment
The site is a static website. Configure GitHub Pages to publish from the repository's `main` branch (root) when ready.


## V4.5 data-feed preservation reference

V5 is an incremental continuation of V4.5, not a replacement project. Keep original data-provider designs and chart integrations documented and independently versioned when adding unfinished modules. Do not silently substitute simulated data for a real provider or label simulated candles as live.

The V4.5 Deriv implementation is documented separately in [docs/V4_5_DERIV_FEED_REFERENCE.md](docs/V4_5_DERIV_FEED_REFERENCE.md). V5 currently remains an offline/replay build: this documentation does not restore, connect, or activate an external market-data service.
