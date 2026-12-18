# Toolbar strategy backtest (paper-only)

## Use

Open the Angel One 1m or 5m regular candlestick chart. Click **Backtest** next to Settings, choose an inclusive From/To date range (IST, up to 30 calendar days), select one or more entry strategies, keep **Plot outcomes** selected, and Run Backtest. The explicit command attempts to navigate the chart to the requested range. It does not place orders or access a token. Toolbar auto-updates pause while the panel is open; the independent index scanner is unchanged. Close or clear to remove only the backtest layer.

The report lists all five actual toolbar entry rules (15m ORB, Big Bar, Liquidity Sweep, FVG and Morning Scalp), setup counts, target/stop hits, timed exits, ambiguous/other outcomes, resolved win rate and points. Daily Levels and Support/Resistance/Supply/Demand remain informational reference layers; they have no standalone entry/exit rule to backtest. Expand session coverage and trade details; filter trade detail by strategy. Results refer to the instrument and timeframe shown in the report, not other indices or strikes.

## Model

- The same chartSetups implementation as the toolbar and viewport history detects setups. Its 1m and 5m full-session results are checked against every closed prefix on fixtures containing all five strategies.
- Only full regular sessions whose actual chart export exactly agrees with the independently fetched Angel One historical series are counted. Missing sessions, incomplete candles, mismatches and the current unfinished session are excluded. A no-data weekday can be a holiday or unavailable data: the program does not assume either. Weekend no-data dates are shown separately. This is not independent INDmoney/Angel Hybrid validation.
- Setups are independent idealized paper references at the confirmation close, not broker executions or a capacity-constrained portfolio. No overlapping trade suppression beyond the existing strategy rules. Outcomes use only subsequent CLOSED candles, with contiguous expected timestamps. At a gap past a stop or target the opening price is the first observable price; otherwise the first touched level is used. If both are touched in one candle and the open does not establish which first, the outcome is AMBIGUOUS. No tick-level sequence is asserted.
- Use the existing strategy target (T2 for price/scalp rules). A setup with no target or stop by the horizon is a TIME EXIT at the last closed candle's close (11:00 IST for Morning Scalp; 15:30 IST for other intraday setups). A signal at or beyond its cutoff is NO ENTRY. No overnight outcome. Win rate is positive-point outcomes divided by resolved outcomes (including flat and timed exits); ambiguous, no-entry, active and unavailable cases do not contribute to points or win rate. No fees, slippage model, capital, position sizing or execution guarantees. Display points to two decimals.
- Chart outcome labels use actual price and candle timestamp, with a separate native backtest ownership registry and coordinate verification. Historical Past setups labels use the same settlement logic. Do not confuse prior references with real or confirmed live trades. Above 1,200 chart objects the report remains complete, but the panel asks for fewer dates/strategies. Native chart geometry or data loading can fail; the report distinguishes drawing failure from calculation failure.
- The chart reader can only reconcile history the provider returns and the chart export exposes. A selected range may therefore be partial. No synthetic fills, candles or fabricated performance. On a large range the existing bounded paging/timeouts may require a shorter selection. Higher timeframes are not covered by this backtest; existing S/R support remains unchanged.

## Regression verification

Tests cover IST range validation, confirmation vs later candles, missing candles, gap opens, long/short first touch, ambiguous dual touches, timed cutoff and overnight rejection, resolved aggregate statistics, all five strategy causal prefix checks on 1m/5m, independent per-date coverage and mismatch exclusion, matching annotations, selecting earlier dates via serialized chart navigation, and isolated clear without deleting manual shapes.

Real Windows Electron + authenticated Angel One chart, historical availability and exact native chart rendering must still be tested locally. Backtest uses no broker credentials, order API, alerts or daily paper selection.

Final local verification: 607/607 automated tests (48 test files), typecheck, lint, production build and whitespace check passed. The build has a bundle-size warning. Desktop harness could not start because the Electron binary is missing in this environment; real Windows/broker validation remains pending.
