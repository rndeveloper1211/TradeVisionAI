# TradeVision AI | System hardening review

17 December 2026 · **REQUEST CHANGES** · paper simulation only

Reproduced 478 passing tests across 35 files on an isolated archive of c9bf3041cab4d85a96f8c085562f29a6ceea9c41 using npm.cmd test -- --dir tests --maxWorkers=3 --minWorkers=1. This commit is an ancestor of integrated 07a704eb980225d8bd78233505a093c085e951fd. The latter adds six integration tests, with 484 passing in 36 files in the preceding integrated verification. The recovery and premium scanner source files are identical across both snapshots. The following additional synthetic probes ran on 07a704e in memory, outside the suite.

## R1 · High · Restart silently discards a queued manual exit

In src/shared/algo.ts, exit(now) queues exitAt. checkpoint() and restore() omit that field. The renderer saves livePaperRecord on sync. The open position survives but the user's requested exit disappears.

Reproduce with the openManaged(true) fixture and pair from tests/system-hardening/regression.test.ts. Call s.exit(at(3)+3). Serialize livePaperRecord(s,pair) through JSON. Restore with resumeLivePaper at at(3)+5. Feed bar(3) and bar(4) to both sessions and advance each to at(5) with now at(5)+2. The original queues 09:19 IST and closes as Manual exit. The restored session has undefined exitAt and remains open.

Preserve the validated request time and eligible exit time across restart. Respect freshness, earlier stops, targets and time exits. If execution is no longer eligible, surface an explicit expired or unresolved request without creating a fill. Test same-day recovery, stale requests, intervening stops, missing bars and repeated restart with exactly-once ledger updates.

## R2 · High · Changed contract feed ID accepted on recovery

In src/shared/paper-recovery.ts, resumeLivePaper checks index, expiry, active strike and distinct CE/PE IDs. An independent binding of the active ID to the saved position is missing. In src/main/indices/scanner.ts, premium() requests bars by supplied ID and labels them with the supplied side, strike and expiry. A mismatched ID can therefore associate unrelated quotes with the position.

With the same serialized fixture, replace only saved.pair.CE.id from 123 to 999. Leave the PE ID, strike, side, expiry, index and risk checkpoint unchanged. resumeLivePaper accepted 999. The existing wrong-strike test does not cover this case.

Bind the verified feed identity to the checkpoint independently at entry. Validate against the instrument master where available. Reject mismatches before ingest or exposure changes. Keep reservations and require explicit reconciliation when a legacy open position cannot be verified. Test changed IDs, swaps, CE and PE, legacy records and valid recovery. Do not infer identity from price.

## Remaining boundaries

Prior-day unresolved positions already block new live paper sessions. Historical reconciliation remains separate work. The originating breakout level propagation gap in PHASE_3_VERIFICATION.md is distinct from rejecting mismatched evidence. This review does not certify desktop behavior, live charts or profitability.

## Handoff

Branch from the current integrated feature/strategy-engine after checking ancestry. Address only R1 and R2 in a dedicated recovery-fix branch. Reproduce both failures before editing, preserve existing assertions, then rerun the full suite, typecheck, lint and production build in the background. Return the new SHA, regression results and migration behavior for independent re-review. Do not launch Electron, place orders or merge into main.
