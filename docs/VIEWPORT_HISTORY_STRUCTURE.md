# Visible chart history and intraday market structure

## Fix

- The earlier toolbar path read six calendar days of chart history for live analysis and selected only one earlier completed session to draw. The new independent history layer follows the actual chart viewport, including dates older than that live horizon.
- On Hybrid 1m/5m charts, **Visible history** (on by default) draws each loaded, fully reconciled visible session. **Past setups** switches the historical display from compact (latest distinct reference per strategy) to all distinct setup references, subject to the chart-object budget. Current-session strategy rules, thresholds, candidate scoring and the daily paper lock are unchanged.
- Each toolbar strategy retains separate enable/disable and visibility controls. Native history drawings have a separate ownership registry; panning, disabling, changing symbol/resolution or clearing the application layer does not remove manual drawings.
- Support/resistance and supply/demand are calculated from the selected regular intraday minute resolution (1–375 minutes, including 1/3/5/15/30/60). On higher intervals, confirmed swings and displacement zones can use preceding contiguous verified sessions as warm-up; a genuine shorter final candle at 15:30 IST is accepted only after it closes. No lower-timeframe price projection is used. Existing native Angel-only strategy scopes are preserved; the new all-strategy history path uses Hybrid toolbar 1m/5m.
- Panning to earlier dates, including an earlier part of the current session, does not invoke the live research/daily selection path. The history IPC has no scanner, alert, token, paper-lock or actual-order capability. All historical setups are labelled as Angel One reference drawings, not cross-broker-confirmed live signals. For an in-progress session the history path can draw verified structure from the available closed prefix; completed-session strategy references are separate.

## Data and presentation safeguards

- Named chart export is independently reconciled against the Angel One history datafeed at the exact resolution and timestamps. A missing or differing complete session is skipped independently. Invalid/conflicting/off-grid data fails closed. No synthetic candles are inserted. Do not bridge missing weekdays (including holidays) for the warm-up.
- Historical evaluation uses each session's own closed tape and earlier verified warm-up only, never future sessions. Displayed zones and outcomes are retrospective references, not a bar-by-bar replay, executable fills, P&L or profitability backtest.
- The previous live Hybrid reconciliation and stale/duplicate daily selection guards remain unchanged; INDmoney disagreement cannot create a confirmed Hybrid trade through the history path.
- Only chart-loaded ranges are requested. Requests are paged and bounded, cached by symbol, resolution, day range and settings, and refresh on new closed candles when needed. The viewport is rechecked before native geometry is committed.
- Limits are 180 calendar days and a conservative estimated 15,000 candles including warm-up. Above 1,200 chart objects, all-setups history falls back to compact mode; if still too dense, zoom in or hide layers. The toolbar reports skipped sessions, compact mode and retryable failures. Missing broker history cannot be corrected by drawing fabricated levels.
- Daily/weekly/monthly charts and non-regular candle types are not supported by this history reader. Higher-minute Hybrid supports S/R and zones, not new strategy signals.

## Verification

Automated regressions cover more than two sessions and dates outside the six-day live horizon; panning/clearing; per-group history visibility without affecting manual shapes; missing and mismatched dates; no influence from future sessions; all distinct setup display beyond the five-reference current cap; current-session historical panning; actual 30m/60m short final candle closure; cross-session confirmed 60m support and demand. Existing tests are unchanged.

Windows Electron, logged-in real Angel One chart rendering, and live INDmoney cross-feed verification require a local authorized broker session. Verify by enabling Live All, Visible history and Past setups, scrolling through earlier loaded dates, toggling each strategy and eye independently, and switching 1m/3m/5m/15m/30m/60m. Confirm no historical alert or daily selection and no manual chart drawing removal.

Final local checks: 596/596 Vitest tests (47 files), typecheck, lint, production build and diff whitespace check passed. Vite reports a bundle-size warning. The desktop harness could not start because the environment lacks a completed Electron binary installation; no real broker or Windows run is claimed.
