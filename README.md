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
