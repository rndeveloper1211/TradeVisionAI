# Chart plotting clarity and reference verification

Date: 18 December 2026 (IST). Base: integration/final-stable, GitHub commit `f7555aec8f6706c2b143e7150dc9ebc7e66e72b9`.

## Observed issues

The user's real Angel One screenshot confirmed the earlier Hybrid mismatch fallback can create drawings. However, many strategy arrows, text labels and entry/stop/target lines occupied the same chart area. Current and invalidated FVGs were visually indistinguishable; sweep reference lines extended to the last bar even after the associated reference was resolved. The existing renderer could also create the same owned geometry twice during one reconciliation because it did not record newly created keys until the next refresh.

## Fixes

- The Hybrid toolbar defaults to the latest two distinct unresolved setup references from the selected strategies, excluding references whose stop or target was touched by a subsequent closed candle. The **Active setups / Past setups** button toggles bounded history (latest five distinct references). This is display filtering, not a trade-management rule or change to historical signal records.
- Default display retains at most two nearest nonoverlapping active FVGs per direction and the latest unresolved sweep per direction; daily levels and verified support/resistance and supply/demand zones retain their original exact geometry. FVG lifecycle uses the existing detection, retest and close-through invalidation rules. Sweep reference lifetime ends on the first subsequent stop/target touch (stop takes precedence if both are touched).
- Color by reference type (green support/demand/target, red resistance/supply/stop, purple FVG, blue ORB/entry, brown daily levels, amber sweep), remove redundant arrow text, suppress lower-priority colliding text using the visible time and price span, and deduplicate identical geometry. No candle prices, signal prices, or time anchors are shifted or averaged. Actual screen collisions are estimated; broker layout/zoom may still require visual adjustment.
- Reconcile app-owned shapes by their geometry and style; avoid creating duplicates within a single refresh and replace a moved app-owned shape if it no longer round-trips to its reference. User-created shapes remain untouched. The existing chart identity and strict coordinate checks are retained.
- Closed-candle verification, strategy algorithms, candidate scoring, daily selection/lock, alert ownership and startup behavior remain unchanged. Chart-only fallback continues to visibly identify Hybrid as unverified and cannot authorize a Hybrid paper selection or signal record. No orders or credentials are stored or submitted. No new strategies or UI redesign.

## Validation

| Check | Result |
| --- | --- |
| Focused presentation/source tests | 21/21 passed |
| Earlier existing chart/source/daily tests | 40/40 passed |
| Full automated regression | 580/580 across 46 suites |
| Typecheck, lint, build, Git whitespace | Passed |
| Electron desktop suite | Blocked before launch: Electron failed to install correctly |

Five new regression cases cover display-only filtering (including candidate invariance), exact zone bounds and colors, FVG lifecycle, collision suppression without coordinate movement, duplicate shape reconciliation and correction of moved owned references. Existing tests were retained without weakening. Existing Vite chunk-size warning remains.

## Manual Windows verification before merge

On the review branch, run the production build and start Angel One normally, connect INDmoney in memory, select one real index on 1m/5m, use Latest candles, then Live All. Enable each toolbar strategy individually and together, toggle Active/Past setups, zoom and switch chart/timeframe. Check prices on the chart and verify no synthetic fixture is active. Supply/demand and setup arrows must appear only when their closed-candle conditions are satisfied, not for every chart/session. The actual broker's OHLC discrepancy, visual collision handling, real REST/WS including reconnection, and live daily single-selection remain unverified here. A per-candle comparison of the two real authenticated feeds is needed to determine the discrepancy's root cause; no tolerance has been relaxed. No merge or production deployment is authorized by this report.
