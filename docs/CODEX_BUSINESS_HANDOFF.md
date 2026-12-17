# TradeVision AI | Project overview and Codex handoff

**Snapshot date** 17 December 2026

**Platform** Windows desktop, Electron, TypeScript and React

**Local workspace** `E:\TradeVisionAI`

**Branch for independent risk work** `feature/risk-engine` · [Task and interface](BUSINESS_PARALLEL_TASK.md)

TradeVision AI is a desktop workstation for researching intraday Indian index and option strategies. A user can inspect broker charts, evaluate rules on completed candles, replay historical data, simulate CE/PE trades and review results. The next milestone is to verify the new strategy engine against the actual Angel One chart, starting with NIFTY 50.

## Instructions for the next Codex session

1. Inspect the current working tree and preserve existing edits. Run `git status --short` and check for `src/shared/research/engine.ts`, `src/main/browser/angel-series.ts` and `tests/research-sources.test.ts`. The earlier baseline `d29b4f3` predates these files. Use a separate checkout for the risk task.
2. **Use background-only checks during office hours.** Keep TradeVision, browser windows and desktop test windows closed until the user explicitly resumes interactive testing. Do not run `start`, `dev`, `test:desktop` or Electron launch commands during this period.
3. **Keep all trading simulated.** Do not place real orders, automate broker authentication or request PINs and OTPs in chat. The user handles login directly. Keep credentials, broker sessions and private captures out of source control and handoff artifacts.
4. Reuse the shared strategy engine. Keep index spot calculations, option premium simulations and the original browser studies distinct. When data is unreliable, explain the missing requirement and withhold confirmation.

## Product workflows

| Area | Current capability | Important boundary |
|---|---|---|
| Trading Browser | Embedded broker tabs, chart detection, approved-region captures, zoom, layout and chart studies | The capture gate requires a visible, verified chart. |
| Strategy lab | Select one or more strategies and indices, follow the active chart, analyze manually, scan continuously or on candle close, pause, resume and stop | Find it under **Trading Browser → AI Analysis → Strategy lab**. Angel One and Hybrid use one active verified chart at a time. |
| Index Scanner | Configurable index mapping, historical imports and INDstocks market-data connection | Direct scanning requires valid credentials, instrument mapping and fresh data. |
| Option Chain | Expiries, strikes, CE/PE prices, open interest, IV, Greeks and one-minute premium charts where available | Missing market fields remain unavailable. |
| Paper Trading | Manual Paper Algo, Semi-Auto confirmation and Fully Automatic virtual entries, premium preview and local journal | The existing option strategies use separate CE/PE rules. The ten spot strategies do not automatically execute option trades. |
| Replay and backtesting | Sequential CSV replay, spot references, simulated fills, cost assumptions and chronological performance reports | Historical simulation cannot establish future performance. |

Supported index selections are **NIFTY 50, BANK NIFTY, FINNIFTY, MIDCPNIFTY, SENSEX and BANKEX**. Each needs its own verified market-data source.

## Strategy engine

The lab is a deterministic TypeScript rules engine. The project audit found no production Python analysis worker. The AI Analysis label includes chart information and research controls. Do not infer that a trained prediction model is running.

| Module | Version 1.0.0 strategies |
|---|---|
| `breakouts.ts` | 15 Minute ORB + Retest, PDH/PDL Breakout + Retest, Volatility Compression Breakout |
| `trend.ts` | Intraday Momentum Breakout, Big Bar + EMA 9/15 |
| `structure.ts` | Liquidity Sweep + CHoCH, Opening Range Fake Breakout |
| `vwap.ts` | VWAP Trend Pullback, VWAP Mean Reversion |
| `smc.ts` | SMC FVG + Order Block |

Defaults use 5-minute setup candles, 1-minute confirmation with a 3-minute option, 15-minute higher-timeframe bias, 09:15–11:00 IST, ATR 14, a 2R target and a 1.5R minimum. These are configurable research assumptions. Detection, confirmation and simulated execution are recorded separately. The next eligible bar open supplies the simulated fill. Missing history, unconfirmed pivots and incomplete candles must not create a confirmed setup. Both VWAP strategies require reliable same-instrument traded volume.

The older Big Bar toolbar study, the premium fresh-crossover strategy and the lab’s ATR-based Big Bar rule have different definitions. Preserve those differences. See [exact formulas and defaults](STRATEGY_LAB.md).

## Architecture and entry points

| Path | Responsibility |
|---|---|
| `src/main/main.ts`, `src/preload/`, `src/shared/schemas/ipc.ts` | Electron lifecycle, scoped desktop bridge and validated commands |
| `src/main/capture/`, `src/main/browser/` | Chart safety checks, broker tabs, Angel One series export, history comparison and temporary chart drawings |
| `src/main/indices/` | Market data, instrument mapping, index scanner and option chain |
| `src/shared/chart-strategies.ts`, `src/shared/research/` | Candle validation, indicators, versioned modules, replay, execution and performance statistics |
| `src/shared/premium.ts`, `src/shared/algo.ts` | Option premium rules, simulation and session state |
| `src/renderer/features/analysis/Research.tsx` | Strategy lab controls and results |
| `src/renderer/features/browser/`, `src/renderer/features/premium/` | Browser workspace, chart controls, option chain, backtesting and paper trading UI |
| `scripts/research.cjs`, `tests/research*.test.ts` | Offline evaluation, replay consistency and source validation |

The stack includes Node.js 20.20.0, Yarn Classic 1.22.22, Electron 41, React 19, Redux Toolkit, TypeScript 5.8, Zod, Vite, esbuild, Tailwind CSS and Vitest. See [package.json](../package.json) for pinned versions.

## Evidence and limitations

- The last recorded background run passed **152 tests across 21 suites**, strict TypeScript, lint and the production build. Vite warned that the main renderer bundle was 528.64 kB minified. The new lab has not completed interactive desktop acceptance or installer verification.
- The NIFTY spot replay used **22,125 one-minute candles over 59 sessions** from 1 January to 27 March 2025. It produced 138 closed simulations across strategies. Recalculating 140 distinct confirmation timestamps using only data available by each timestamp reproduced the earlier references.
- The historical report assumes one spot point per round trip plus 0.1 point of slippage per fill. App defaults are zero. The final 30 sessions were evaluated in three chronological windows. Sample sizes are small. Both VWAP strategies lacked historical volume and have synthetic checks only.
- Five saved Angel One NIFTY exports agreed on OHLC at 238 common five-minute timestamps. They share a source. Independent live price and timestamp accuracy remains unmeasured.
- The real TradeOne page previously exposed NIFTY symbol `1_99926000` at 5m. Full visual verification stopped when the window was minimized. The other five indices, live direct API and Hybrid comparisons remain pending. No verified live screenshots are available.
- Review data rights before business use. The existing historical sample is attributed to a CC BY-NC 4.0 dataset in the project documentation. Keep commercial-use clearance separate from engineering acceptance.

## Background checks

Run from the repository root with dependencies installed. These commands do not launch the desktop application.

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test -- --maxWorkers=3 --minWorkers=1
npm.cmd run build
```

If the local sample files are available, reproduce the historical run with the following command.

```powershell
node scripts/research.cjs .tools/nifty-spot.csv .tools/costs.json --check-prefixes
```

The `.tools/` and `scan-reports/` folders are ignored by Git. In a separate workspace, use a permitted one-minute CSV with Unix opening seconds and columns `time,open,high,low,close` plus optional `volume`. Record the data source and costs whenever comparing results.

## Next acceptance milestone

When the user resumes interactive testing, open Angel One TradeOne inside the existing browser and verify NIFTY 50 first. Compare named OHLC and timestamps against independently readable chart values. Check the instrument, interval, axes, current price, completed and developing bars, volume availability and historical range. Test zoom, scroll, timeframe and theme changes. Verify EMA paths, levels, zones, invalidations and stop/target coordinates, including the recent Morning Scalp endpoint fix.

Then test each strategy individually and together, recording valid setups, no setup and insufficient data separately. Repeat on the remaining five indices wherever accessible. Only after feasible Angel One verification should live INDmoney and Hybrid checks proceed. Compare identical instruments, intervals and timestamps. Document actual deviations, screenshots with private information excluded, failures, fixes and regression results.

**Reference documents** · [Project README](../README.md) · [Strategy rules](STRATEGY_LAB.md) · [Verification report](STRATEGY_VERIFICATION.md) · [Machine-readable results](research-results.json) · [Capture security](SECURITY.md)
