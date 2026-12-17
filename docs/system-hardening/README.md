# Phase 4.1 — System hardening

## Baseline and scope

This dedicated branch is based on Phase 4 (feature/strategy-optimization,
a145d2066f3b6cefc3207f85603f9ce624abe7bb). It also includes the seven-file
managed-paper integration snapshot from feature/strategy-engine
(75dbcf04504eed1ec05af21a4998cb0cc1d79829) so that the cross-module fixes
can be tested together. No merge into main is involved. Phase 3 and Phase 4
research modules remain independent of the live application strategy selection.

## Nine reproduced issues

| Issue                                   | Corrected behavior                                                                                                                                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open marked loss undercounted           | Per open position use max(reserved risk, negative unrealized net, 0), plus realized losses under the existing daily accounting policy. Prevent both omission and double-counting.                               |
| Managed orphan on missing data / reload | Refuse discard; persist versioned ledger, exact contract feed and replay checkpoint; verify identity, exposures and fills when restoring. Let protective exits remain available during halt.                    |
| Conflicting duplicate premium candles   | Deduplicate identical records; reject differing same-identity OHLC in a batch before mutation. Historical batches may not revise earlier records. Consumed live locked candles stay immutable.                  |
| Unrelated breakout evidence             | Evidence must correspond to strategy's actual detection or confirmation candle, and match derived geometry/retest when available.                                                                               |
| Unknown regime sealed on late data      | Initially unavailable decision can recover within freshness window from last ready hysteresis anchor. Sealed ready decisions do not repaint.                                                                    |
| Pending follow-through never rechecked  | Store only otherwise viable pending breakout references; re-evaluate at a new completed close with fresh entry and original stop/target; reject invalidated, expired or duplicate references.                   |
| False one-factor sensitivity            | Validate real Settings, matching declared coordinates and identical full canonical risk variant, not just labels.                                                                                               |
| Missing outcomes silently dropped       | Coverage-aware legacy research reports distinguish missing entry, incomplete exit, no eligible fill, skipped overlap and closed. Unknown eligible outcomes withhold performance aggregates; no synthetic fills. |
| Exact-minute live execution look-ahead  | Strictly later minute open for live entries and exits; replay's original causal next-open path unchanged.                                                                                                       |

Regression suites: tests/system-hardening/regression.test.ts, plus updated existing
managed-paper and sensitivity test fixtures to reflect strict live timing and
truthful parameter coordinates.

## Integration contracts

- A missing or invalid candle does not authorize a new fill, fabricate an exit
  or erase reserved risk. Normal replay resumes at the missing candle; it never
  estimates the absent path. A separately requested protective quote exit
  uses the latest identified completed premium close available within 90s,
  even after an opening-only cutoff but within the same trading session.
  It records observed price, costs and a missing-path label, not an inferred
  earlier stop. No real broker orders.
- Persist the LivePaperRecord as one value. Only a clean ledger may roll at IST
  midnight. An invalid record, old unresolved ledger without a checkpoint or
  prior-day unresolved position blocks new live sessions. Same-day recoverable
  positions can resume from the preserved feed. Historical reconciliation of
  unresolved prior-day/legacy positions is outside the current UI; never
  delete storage to bypass this protection. Local storage is single-instance,
  not a distributed transactional order journal.
- Carry both regime and selection state as a pair, by instrument and settings.
  Observe all complete candidates together per decision. A deferred setup is
  not an order and does not carry its old entry price forward.
- Use simulateReferenceReport + referenceStatistics and walkForwardReferences
  for legacy spot research. simulateReferences is a closed-only compatibility
  accessor, not evidence of complete data. Coverage only concerns references
  detected from available data: it does not prove the input dataset covers
  every market session or that missing candles did not suppress signals.
- No new dependencies, external services or trading profitability assumptions.
  Synthetic fixtures validate software behavior only; they do not establish
  accuracy, expected returns or profitable execution on real data.

## Validation commands

```sh
npm run typecheck
npm run lint
npm test -- --maxWorkers=3 --minWorkers=1
npm run build
```

The desktop GUI, live broker data and Windows installer require separate
environment-specific smoke tests. Production compilation and unit tests do not
establish their successful behavior.
