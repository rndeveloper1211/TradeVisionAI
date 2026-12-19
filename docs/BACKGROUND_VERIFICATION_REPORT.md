# Background verification | TradeVision AI

## Scope and provenance

PASS for the offline suite. On 2026-12-19 the clean detached checkout in E:\TradeVisionAI-Phase1 and fetched origin/test/real-angel-one-chart-verification both resolved to 5194069634abdd7eecfe2144ac93b8dfef9f3c80. Work continued on fix/background-verification-5194069. No existing edits were discarded.

All market responses, sockets and chart objects used for verification were fixtures or mocks. No Electron launch, broker windows, login, credential retrieval, real market requests or orders. Results describe paper analysis only.

## Checks

| Command | Status | Evidence |
| --- | --- | --- |
| corepack yarn test before changes | PASS | 612 passed, 0 failed across 49 files |
| corepack yarn vitest run tests/live-chart.test.ts tests/indices.test.ts tests/toolbar-backtest.test.ts | PASS | 40 passed, 0 failed, included in final total |
| corepack yarn typecheck | PASS | tsc --noEmit |
| corepack yarn lint | PASS | ESLint |
| corepack yarn test after changes | PASS | 625 passed, 0 failed across 49 files |
| corepack yarn build | PASS | Main, preload and renderer compiled. Vite warned about a 755.44 kB minified chunk exceeding 500 kB. |

## Confirmed regressions and fixes

| Before | Root cause and change | After |
| --- | --- | --- |
| FAIL on all six millisecond exports | Live polling added seconds directly to a millisecond epoch. Normalize to Unix seconds before selecting the latest closed row, matching historical export handling. | PASS for equivalent second and millisecond fixtures |
| FAIL on 30m and 60m final bars even with seconds | Export and display expected a full interval after 15:15 IST. Use the actual 15:30 close for those intervals and advance the refresh key for the final partial interval. | PASS at close plus two seconds, excluded one second earlier |
| FAIL on off-grid timestamps, impossible OHLC and weekend candles | Feed freshness and candle eligibility had separate checks. Share settlement and grid checks, reject invalid OHLC for live status and exclude weekend candles. Preserve the existing single-price freshness indicator. | PASS for all three cases |

Modified files include src/main/browser/live-chart.ts (only production change), tests/live-chart.test.ts (session and validation matrix), tests/indices.test.ts (disconnect and resubscription), tests/toolbar-backtest.test.ts (SHORT settlement, mirrored ORB and reversed dates) and docs/BACKGROUND_VERIFICATION_REPORT.md (this report).

## Integration and safety

| Area | Status | Evidence and limits |
| --- | --- | --- |
| INDmoney / INDstocks REST | PASS | indstocks, indices and phase1-integration-audit cover scoped batch reuse, concurrent requests, stale and forming data, conflicts, missing history, invalid IDs, master mismatches, weekends and backoff. |
| WebSocket and REST continuity | PASS | Mocked connection loss clears quotes, delays reconnect, resubscribes once and ignores detached events. Scanner fixtures retain REST analysis on socket failure and reject ambiguous bare IDs. |
| Angel One and INDmoney reconciliation | PASS | research-sources exercises matching aggregated OHLC, discrepancies, chart-only references and restoration of verified Hybrid data. Chart-only previews cannot qualify as verified Hybrid entries. |
| Daily best trade and alerts | PASS | daily-trade and phase1-integration-audit cover scanner ownership, exclusive write races, persisted winners, restart, stale candidates and rollover. Manual history stays silent. Historical toolbar runs disable paper selection and use the separate backtest path. |
| Credential handling | PARTIAL | Reviewed fixed REST host, header use, redirect rejection, isolated request caching and mock auth failure handling. No credential handling changed. No live credential or full security audit. |

## Strategy and plotting evidence

PASS below applies to the named deterministic cases. The shared toolbar tests compare all five entry strategies after each closed candle with the corresponding full-session signals on both 1m and 5m. This checks for future leakage on those tapes. Chart presentation and live strategy tests cover independent hiding, disabling, re-enabling, queued refreshes and timeframe changes.

| Strategy or layer | Status | Verified offline |
| --- | --- | --- |
| 15-minute ORB | PASS | Opening range, closed 5m breakout, missing opening bars, long and mirrored short entry, opposite boundary stop, 15-point target and arrow coordinates |
| Big Bar + EMA 9/15 | PASS | Directional price-action fixtures, confirmation, extension rejection and shared toolbar signal levels |
| Liquidity Sweep | PASS | Mirrored sweep fixtures, later confirmation, missing bars and shared toolbar signal levels |
| Fair Value Gap | PASS | Bullish and bearish gaps, retest before confirmation, invalidation, zone bounds and retained historical setups |
| Morning Scalp | PASS | Mirrored entries, configured stop, two target checks, timing restrictions and ambiguous exits |
| PDH, PDL and PDC | PASS | Prior IST session, missing prior weekday, price labels, retry and manual drawing preservation |
| Support and resistance | PASS | Confirmed swing pivots, right-side delay, no flat-tape guesses and native chart coordinates |
| Supply and demand | PASS | Displacement zones, verified multi-session structure, bounds and overlap handling |

Levels and structure are reference drawings. Standalone trade entries, stops and targets do not apply. The live export boundary matrix covers 1m, 3m, 5m, 15m, 30m and 60m. Toolbar date-range entries are restricted to 1m and 5m. Viewport history also tests native 60m structure. Exhaustive strategy-by-resolution combinations and every possible market path remain PARTIAL.

## Backtest and history

- PASS for inclusive IST dates, invalid, reversed, future and oversized ranges, partial and mismatched sessions, weekends and unfinished days. Only independently verified complete sessions contribute trades.
- PASS for shared toolbar detection and settlement, individual records, strategy totals, target, stop, time exit, no entry, active and unavailable outcomes, resolved win rate and signed net points. Both directions use opening gap prices. Dual touches without opening evidence remain AMBIGUOUS with no points. Missing candles block settlement. Scalp cutoff and session end prevent next-day exits.
- PASS for multi-session viewport selection, historical arrow and outcome data, drawing ownership, retry deduplication, hidden groups, manual drawing preservation and unchanged short ORB results with drawing disabled. Evidence comes from toolbar-backtest, viewport-history, daily-levels, five-minute-patterns, chart-presentation and research-sources.

## Outstanding verification

- NOT TESTED against authenticated INDmoney REST or WebSocket services. Actual permissions, stream mappings, reconnect timing, data latency and cross-broker price agreement remain unverified.
- NEEDS REAL CHART RUNTIME VERIFICATION for Angel One exported timestamps and OHLC, shortened session bars, visual placement of arrows, target and SL labels, zones and daily levels, panning, timeframe switches, hide/show, cleanup and persistence of manual drawings on the rendered chart.
