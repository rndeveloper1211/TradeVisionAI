# Strategy lab verification • 17 December 2026

**Desktop and live verification paused at the user's request.** No orders were placed. The desktop client was closed and the temporary diagnostic build replaced. There are no verified live chart screenshots from this run.

## Real chart and source status

| Instrument | Status | Evidence |
|---|---|---|
| NIFTY 50 | Pending Verification | TradeOne loaded in the actual app. The active chart reported NIFTY, 1_99926000 and 5m. Both chart export and history interfaces were present. A subsequent visibility check failed while the window was minimized. |
| BANK NIFTY | Automated Test Only | Spot name mapping and simulated provider input |
| FINNIFTY | Automated Test Only | Spot name mapping and simulated provider input |
| MIDCPNIFTY | Automated Test Only | Spot name mapping and simulated provider input |
| SENSEX | Automated Test Only | Spot name mapping and simulated provider input |
| BANKEX | Automated Test Only | Spot name mapping and simulated provider input |

Complete NIFTY 50 first when interactive testing resumes. Real chart OHLC, timestamps, axis calibration, current price, candle direction, volume, developing bars, visible history, theme, zoom, scrolling, chart switching, overlay alignment, and screenshots remain pending. No independently measured live price or time deviation is available. No live strategy is designated Real Chart Verified or No Valid Setup. The program compares named chart data with broker history, not visual axis OCR. The mock mismatch test deliberately changes the high by 0.1 point and requires withholding. No live INDmoney call was made. Direct and Hybrid verification use test doubles.

## Historical Data Verified • NIFTY 50 spot only

Source is the project's existing local extracts of [bsakash137 India index options 1m](https://huggingface.co/datasets/bsakash137/india-index-options-1m), CC BY-NC 4.0. Only INDEX rows from jan75, jan25, feb75 and mar75 were used. This verifies engine behavior on supplied history. Independent exchange validation is pending.

22,125 minutes were available across 59 full sessions from 1 January to 27 March 2025. Retrospective session labels include 20 bullish, 26 bearish and 13 sideways days using an absolute open-to-close threshold of 0.2%. Fourteen opened above the previous supplied high and nine below the previous low. On 52 days a five-minute bar beyond the first 15 minutes pierced a boundary and closed inside. These tags overlap and do not imply a qualifying trade. At 140 distinct confirmation times the engine was rerun with only the prefix of data then available. Every previously confirmed reference matched the full replay. This check excludes later simulated executions.

The initial 29 sessions supplied history. The remaining 30 sessions from 11 February were divided into three consecutive ten-session walk-forward windows. The rules were fixed with no fitting. These calendar splits are retrospective and the project has used these data before. Assumed costs were **1 spot point per round trip plus 0.1 per fill** for illustration. They do not represent broker fees. The app defaults to zero until configured. Results are spot simulations, with no conversion to executable option prices or rupees.

| Strategy | Full closed N | Holdout N | Win % (95% Wilson interval) | Profit factor | Mean net pts | Max drawdown pts | Net pts by window |
|---|---:|---:|---|---:|---:|---:|---|
| ORB + Retest | 30 | 12 | 41.7 (19.3–68.0) | 1.24 | 3.38 | 116.94 | 52.7 / 37.4 / −49.6 |
| Momentum | 33 | 16 | 56.3 (33.2–76.9) | 2.38 | 25.15 | 106.60 | 222.8 / 160.1 / 19.5 |
| PDH/PDL | 16 | 8 | 12.5 (2.2–47.1) | 0.21 | −26.56 | 255.23 | −115.6 / −77.6 / −19.2 |
| Sweep + CHoCH | 11 | 5 | 100 (56.6–100) | — | 90.78 | 0 | 172.3 / — / 281.6 |
| Big Bar | 34 | 18 | 44.4 (24.6–66.3) | 0.97 | −1.03 | 307.85 | −185.7 / −20.1 / 187.3 |
| Compression | 2 | 1 | 0 (0–79.3) | 0 | −69.50 | 69.50 | — / — / −69.5 |
| Fake ORB | 1 | 1 | 100 (20.7–100) | — | 72.25 | 0 | — / — / 72.2 |
| VWAP pullback | 0 | 0 | Insufficient Data | — | — | — | Missing volume |
| SMC | 11 | 6 | 83.3 (43.6–97.0) | 2.66 | 27.95 | 101.09 | 37.6 / −101.1 / 231.2 |
| VWAP reversion | 0 | 0 | Insufficient Data | — | — | — | Missing volume |

All metrics except full closed N refer to the holdout. A dash denotes no trades or an undefined denominator. Both volume rules have synthetic tests only. Several samples have just one or five observations. These numbers cannot establish profitability. See [machine-readable results](research-results.json) and [rules and assumptions](STRATEGY_LAB.md).

## Implementation audit

Production build, strict TypeScript and ESLint passed. All 148 automated tests in 21 suites passed, including 25 research tests. The serialized chart adapter and drawing round-trip were exercised against a simulated chart in Node. Vite reported a 527.58 kB minified main renderer bundle, above its 500 kB warning threshold. No interactive Electron test or installer build was run for this revision.

### Background regression run

The offline replay reproduced the stored JSON exactly, including 138 closed simulations and 140 confirmation-time comparisons. Additional tests covered both trade directions, gap exits, ambiguous stop/target touches, costs, missing minutes, EMA seeding, prior ATR, interrupted VWAP volume and a mismatched Hybrid minute.

Five local TradeOne exports for NIFTY 1_99926000 at 10:24 IST on 17 December contained 238 common five-minute timestamps with zero OHLC differences. These exports share a source. They cannot establish live recognition accuracy. The ORB file also contained three flat rows at 15:35 IST on 14–16 December. The Angel adapter now excludes that specific off-session pattern before validation. All five files replayed successfully after the change. The legacy Morning Scalp report recorded an SL drawing verification error. The line endpoint now snaps to the candle grid. Its live appearance still requires verification.

- The existing Trading Browser, capture and region checks, same-origin chart adapter, legend parser, live chart watcher, drawing registry, premium CSV replay and paper controls remain available. No production Python analysis worker was found. Existing local Python scripts are data preparation utilities. The lab uses a shared TypeScript engine.
- New data and execution code is in `src/shared/chart-strategies.ts`, `src/shared/research/`, `src/main/browser/angel-series.ts` and `src/main/browser/research.ts`. Integration changes cover daily-levels, five-minute-patterns, main IPC, shared schemas, index scanner and index master.
- New controls are in `src/renderer/features/analysis/Research.tsx` and `research.css`, mounted from Workspace and Analysis. Offline tooling and checks are in `scripts/research.cjs`, `tests/research.test.ts` and `tests/research-sources.test.ts`. Other worktree changes to premium charts, tests and lint configuration predate this lab task.
