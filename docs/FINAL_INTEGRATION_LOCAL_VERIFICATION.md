# TradeVision AI — final integration, local verification

**Date:** 18 December 2026 (IST)
**Scope:** Resolve previously audited branch differences and confirmed issues. Paper analysis only; no broker order placement, stored credentials, new strategy phase, Footprint/Heatmap, remote branch update or merge to main.

## Local provenance and conflict resolution

All ten branch heads were rechecked against the 18 December branch audit. The latest source already contains the commit ancestry of eight older heads; only the Phase 3 review branch diverges.

- Latest audited GitHub commit: `9d2bd249d28f7a4726f964534a3a7e26980ba413`; complete 206-file tree `099cccaf35b988dee275fb3224082cca0b1ab137`.
- Phase 3 review: `525cf6332a8c94e7cd1f6f3e62ffbef4c03758f9`; complete 192-file tree `c0f7298b209637bf414665ab67a16cc7fffd54d9`.
- Common ancestor: `07a704eb980225d8bd78233505a093c085e951fd`; tree `ed84b41cbb8433b8378887dec0e8e068325f6c48`.
- Local `integration/final-stable` was created as an isolated worktree from exact reconstructed Git trees. The local snapshot commits represent the GitHub trees, not the original remote commit history. A local three-way Git merge resolved all seven source conflicts. The latest strategy versions, validated settings/instrument bindings, canonical closed-bar processing, premium replay, Hybrid/toolbar, startup, and daily-lock paths were retained. Phase 3's remaining guards, scope disclosures, documentation and tests were incorporated.

## Fixes

1. Numeric spot-index volume is displayed as reported/unverified; it cannot authorize VWAP or contribute an unverified volume bonus in either daily candidate path. Explicit same-instrument trusted-volume support in the low-level numerical engine is unchanged; verified ATM option liquidity may still contribute the existing 15 points. The daily lock, score threshold, weights and alert ownership remain unchanged; old persisted daily entries are not unlocked or repicked.
2. Research-origin reconstruction rejects additional unverified opposing levels for the three stateful strategies. Prior geometry and version checks are retained. The first confirmed knowledge time of a repeated swing price is preserved; an unknown swing knowledge time is no longer fabricated.
3. Option walk-forward results expose scope flags (independent premium strategies, market selection and managed portfolio limits not applied). The UI identifies that boundary instead of implying combined-system validation.

## Local check results

| Check | Result |
| --- | --- |
| `corepack yarn typecheck` | PASS |
| `corepack yarn lint` | PASS |
| `corepack yarn test` | PASS — 574/574 (45 suites) |
| `corepack yarn build` | PASS |
| `node tests/desktop.cjs` (after successful build) | BLOCKED before Electron launch: "Electron failed to install correctly" |
| Git merge conflict and whitespace check | Clean before local commit |

Compared with the 558-test latest baseline, added 11 Phase 3 regression cases, three invented-opposing-level cases, one duplicate swing knowledge-time case and one spot-volume scoring case. Adapted only the explicit trusted-volume input signature in the Phase 3 tests. Replaced the earlier assertion that positive index volume was trusted with assertions that reported raw data survives but trusted VWAP, volume indications and volume scoring are withheld. Updated two existing scanner fixtures to supply a valid synthetic ATM option chain instead of untrusted spot-volume scoring, preserving their one-alert, stale-data, multi-index and REST-fallback assertions; added checks for actual ATM liquidity scoring. Existing test cases were not removed or weakened.

The production bundle retains the existing Vite >500 kB chunk warning (744 kB minified main JS). All automated tests are offline fixtures. Electron's platform binary is absent in this Linux environment; no GUI window opened and no Windows desktop test was verified. Real authenticated INDmoney REST/WebSocket, real Angel One chart and OHLC reconciliation, Windows startup/fixture isolation, and live market single-selection still require manual verification. No profitability or execution-accuracy claim is made.

## Next step

Keep the local integrated branch separate from remote main and the existing unmerged PR #1. When authorized, publish a new integration branch against the real GitHub latest parent (not the reconstructed local commits), then perform Windows and broker checks before manual approval.

## Follow-up: Hybrid toolbar drawing suppression (18 December 2026)

The user's Angel One NIFTY 5m screenshot showed 62 OHLC differences, zero missing INDmoney timestamps and a maximum price difference of 2.6500. Strict cross-broker OHLC comparison stopped evaluation and cleared every toolbar drawing, even though the chart had independently reconciled with its own broker history. The discrepancy does not establish which broker's prices are correct.

- For the drawing-enabled Hybrid toolbar only, fully timestamp-matched OHLC differences allow an explicitly labelled **Angel One chart-only preview**. Calculations use the independently reconciled chart bars, never mismatched INDmoney candles. Existing strategy references, daily levels, ORB, FVG, EMA and support/resistance/supply/demand geometry can draw where the existing rules produce them. Strategy arrow/entry/stop/target annotations are references, not confirmed Hybrid signals.
- Missing timestamps, invalid instruments/candles, stale or incomplete sessions, chart/broker disagreement and the Research Lab's strict reconciliation continue to block analysis. Exact cross-broker comparison, chart identity and geometry round-trip checks remain unchanged. The preview cannot submit a daily paper candidate or signal record, and historical sessions never emit live signals. Exact reconciliation restores the regular Hybrid path.
- Regression fixtures reproduce 62 differences and a 2.65-point deviation during a complete historical session, test the price coordinates and preview label, test a live mismatch followed by exact reconciliation, and retain the missing-candle and independent chart discrepancy rejection checks.

Follow-up validation: 16/16 focused research-source tests; 575/575 total automated tests across 45 suites; typecheck, lint, production build and whitespace check passed. The existing bundle-size warning remains. The real Windows Electron chart, actual broker feeds and chart shape APIs still require manual verification; no live signal accuracy claim is made. Publish the verified integrated tree as a new branch with the original GitHub latest and Phase 3 heads as parents. Leave original branches and PR #1 unchanged; no automatic merge.
