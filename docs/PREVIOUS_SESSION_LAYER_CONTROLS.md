# Previous session chart references and independent layer controls

Date: 18 December 2026 (IST). Base: `fix/chart-plot-clarity` at GitHub commit `222950b30f8a40d3ea112b4928d32e15ba004a28`.

## Confirmed issues
- The previous toolbar evaluated only the latest session. The Past setups option displayed ended setups from that same date, not earlier trading dates.
- Hybrid toolbar exposed enable/disable but no independent hide/show; native Angel One mode only hid Big Bar and Structure when disabled.
- Rejected historical viewport reports could perform unnecessary empty candidate enrichment/daily-lock work.
- Newly created native ORB/scalp/daily shapes were not all registered by group, making visibility depend on labels.

## Changes
- In the Hybrid 1m/5m toolbar, Previous day is ON by default and can be switched OFF. Plot the latest and nearest earlier loaded complete trading session as separate analyses. The earlier session is evaluated against a strictly closed prefix of independently reconciled Angel One chart bars; the matching INDmoney minute prefix must also be complete for Hybrid. Existing exact comparison and chart-only fallback policies remain. No new network history requests.
- Historical overlay labels show the actual session date and historical-reference status. Show a bounded recent distinct reference per strategy and recent zones; never project signals backwards from the latest session. If a user pans to the preceding session, with the latest session still available and valid, display only historical references and withhold current signals and daily selection. Missing or incomplete earlier loaded sessions are reported, not silently replaced with an older session. Weekends are handled by choosing actual available earlier data. An exchange holiday calendar is not supplied; the date identifies the earlier loaded session.
- All seven toolbar groups have separate strategy ON/OFF and eye controls. Hybrid hide/show filters geometry only; the enabled group still calculates under unchanged rules, and the disabled group is removed from the calculation. A toggle applies to both current and previous sessions. Native Angel One mode pauses drawing updates while hidden. Live All re-enables and shows all seven; Stop live requests layer cleanup.
- Store distinct group ownership in native chart registries; visibility work is scoped to the active tab and correct source, serialized with refreshes, and retried on failure without blocking other groups. Per-tab selections and pending visibility/cleanup work survive tab changes. Native legacy labels retain their previously supported visibility behavior; manual user drawings are not claimed by the new ownership logic.
- Exclude historical-only and initially rejected reports from live enrichment and daily paper selection. No changes to scoring, tolerances, strategy formulas, credential storage, alert logic or order placement. Earlier-session marks never become candidate records.

## Tests
- 7 new focused regressions: separate Friday/Monday geometry and date; prior-only viewport never selects; missing earlier candles; OHLC mismatch preview provenance; scoped owned-shape visibility; all seven group rendering transitions; queued native/Hybrid visibility transitions.
- 587/587 automated tests across 46 suites passed; typecheck, lint, build, and whitespace checks passed. Existing presentation fixture explicitly enables every layer it models; no existing assertions were removed.
- Electron desktop suite blocked before launch (missing Electron platform binary). Existing large Vite chunk warning remains.

## Manual verification
On Windows, launch the normal application and connect INDmoney in memory. On a real index 5m/1m chart, enable Live All and Previous day; inspect both dated sessions. Toggle Previous day off/on. Individually toggle each strategy's eye and ON/OFF; check both sessions and refresh, switch tabs and return, then Stop live. Verify exact line/zone coordinates, chart-only warnings where OHLC differs, and no historical signal/alert or daily selection. Native Angel One mode retains its strategy-specific historical scopes; the new previous-session selector applies to the Hybrid toolbar. Real broker history availability, actual chart visual behavior, REST/WS and live single-selection remain pending. No automatic merge.
