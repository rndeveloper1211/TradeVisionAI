# TradeVision AI — Phase 3 correction and verification report

17 December 2026 · revised roadmap · simulation and research only

**Engineering verdict: fixes tested; ready for independent review. Phase 3
acceptance remains pending. Do not start Phase 4 implementation or self-approve.**

## Baseline and provenance

- Repository: rndeveloper1211/TradeVisionAI.
- Integrated reference: feature/strategy-engine at
  07a704eb980225d8bd78233505a093c085e951fd.
- Remote ancestry verified via GitHub comparison: Phase 3 c86666b, historical
  offline optimization a145d20, and hardening c9bf304 are all ancestors
  (respectively 6, 5 and 4 commits ahead, zero behind).
- Main observed at 477c3c75d248dcc5beba5eec41ac22689f8a9c11.
- Source reconstructed into isolated scratch from the exact remote tree;
  all 190 tracked file blob hashes verified. Git CLI remote credentials were
  unavailable, so the GitHub connector was used to read and publish the named
  branch, with the original remote parent. Existing local installed dependencies
  were reused; no dependency changes or new packages.
- No independent Phase 3 approval found in tracked docs or accessible repository
  pull requests. This fix author is not an independent approver.
- Correction candidate branch: feature/phase-3-review-fixes. No changes to main
  or feature/strategy-engine, no merge, no broker orders or desktop launch.

## Findings and resolution

| Finding | Severity | Baseline observation | Resolution |
| --- | --- | --- | --- |
| Missing strategy breakout evidence | High | ResearchStream sent no explicit evidence; selector only derived four continuation contexts. Three required contexts were rejected even for valid raw origins. | Compression and reversal producers now emit frozen level, actual knowledge time, breakout or sweep close and kind; adapter forwards; selector with research settings verifies the originating rule and geometry on the available prefix. |
| Unverified numeric volume | High (research-data integrity) | Market review vetoed unverified spot volume, but raw research indicators could use CSV/chart numeric volume. | Raw research defaults to unavailable. Both VWAP modules return their insufficient-volume reason; only an explicit trusted same-instrument assertion enables the low-level path. Missing/invalid input still blocks. |
| Validation scope | Reporting boundary | Option walk-forward was independent strategy research, not integrated market-selection or managed-portfolio validation. | Explicit machine-readable scope flags and UI disclosure; existing independent metrics preserved. Full integrated backtest remains a later roadmap requirement, not a completed validation. |

### Evidence timing and safeguards

The compression strategy uses the final qualifying box edge and box close,
not its initial compression detection or final stop. Opening-range trap uses
the actual swept OR boundary, known on range completion. Liquidity sweep
uses its actual opening, prior-session or confirmed swing level. Swing knowledge
times are recorded from the last confirmation-window candle close. Existing
CHOCH retest logic tests a different structural level, not the swept level;
the retest requirement on sweep evidence remains false. The original
confirmation is independent of the sweep time.

Selection retains VERIFIED_BREAKOUT_CONTEXT_REQUIRED for missing data.
Reproduction compares exact strategy, version, detection, original confirmation,
side, entry, stop, target, evidence kind, level value, knowledge time, breakout
close and retest flag. Incorrect explicit evidence for these research paths
returns BREAKOUT_EVIDENCE_MISMATCH. No new selection exception was added.
The raw-reference strategy version and geometry rules are unchanged;
unverified-volume VWAP outcomes from earlier scans must be discarded and rerun.

The generic external-reference API without research settings retains its
caller-supplied level contract. This is not verified research-rule provenance.
History regeneration costs additional CPU when a candidate is evaluated;
long-tape latency has not been benchmarked.

## Reproduction and regression tests

All new fixtures are deterministic synthetic tapes, not real market data.
Use tests/phase3-review.test.ts. The reproduction used one-minute settings
with shortened research warm-ups (ATR 3, pivot 1, bandwidth period/history 5,
compression count 3, entry cutoff 15:30), so no performance is inferred.

Before the fix, real ResearchStream candidates from seed 1 (liquidity sweep,
session minute 11 and compression, minute 24) and seed 2 (opening trap, minute
141) included VERIFIED_BREAKOUT_CONTEXT_REQUIRED. Additional regime or quality
reasons could also apply. After the fix, positive actual-adapter fixtures
(seed 1/minute 342 sweep, seed 2/minute 141 trap, seed 10/minute 329 compression)
each pass the breakout assessment and are selected under a suitable regime.
No global gates were relaxed.

Eleven new deterministic tests cover the three originating paths, omission
and tampering of price, timestamp, kind and retest requirement, future-price
invariance, immutable repeated decisions, continued rejection in an unsuitable
regime, numeric CSV volume veto, and explicit trusted-volume computation.
The existing synthetic chronological holdout test also asserts the new
validation scope flags, without modifying its numerical expected results.

## Command results

Linux, Node v24.24.0, npm 11.21.3. Commands executed without visible windows.

| Check | Integrated baseline | Correction candidate |
| --- | --- | --- |
| npm run typecheck | PASS | PASS |
| npm run lint | PASS | PASS |
| npm test -- --dir tests --maxWorkers=3 --minWorkers=1 | 484 / 484 (36 files) | 495 / 495 (37 files) |
| npm run build | PASS | PASS |
| git diff --check | Clean baseline | PASS |

The original 64 market-intelligence tests (regime 22, selection 17, breakout
13, timeframes 12), six integration tests and 23 hardening tests are included
in the full suite. Final test runtime 14.11 seconds in this environment.
Build retains the Vite >500 kB bundle warning (main JS 730.05 kB baseline,
732.66 kB corrected). Pre-existing npm environment configuration warning also
appears. No desktop or Windows installer smoke tests conducted.

## Independent reviewer checklist

Review the exact correction commit reported in the handoff before merge.

1. Check remote branch SHA and ancestry; compare with 07a704e. Confirm
   main and integrated branch unchanged, no accidental dependency/GUI/order
   routing changes.
2. Re-run npm run typecheck, npm run lint, npm test -- --dir tests
   --maxWorkers=3 --minWorkers=1, npm run build, git diff --check.
3. Independently scrutinize the three evidence paths in both directions,
   causal knowledge timestamps, origin reproduction and tamper rejection,
   including pending follow-through and same-close recovery. Review all ten
   selector paths and unchanged regime/quality vetoes; spot-check default 5m.
4. Check disabled VWAP raw and selected paths for unverified data. Verify
   no volume from a futures instrument is attached to underlying spot OHLC.
5. Verify the scope flags and UI copy cannot be mistaken for portfolio-level
   validation; verify legacy metrics and saved settings still work.
6. Report reviewed SHA, observations, severity, unresolved risks, approved
   deferrals and owner, and explicit APPROVE or REQUEST CHANGES.

## Gate and limitations

No actual historical index/option return validation, no API/GUI smoke test,
no profitability or accuracy claim. An authoritative traded-instrument volume
feed is not available to the application. Combined portfolio validation
(including costs, selector, options and daily risk) is deferred to the
revised historical backtesting/quantitative validation phases and requires the
integration/research owner to implement and validate it. This is a proposed
deferral, not an approved waiver.

Revised Phase 4 means Advanced Trading Strategy Engine, not the earlier
optimization milestone. Do not start its supplied master prompt until an
independent reviewer approves the exact correction SHA and the integration
owner has integrated it and rerun checks. A passing test count alone is not
acceptance.
