# Phase 4 | Advanced strategy engine 1.1.0

This review candidate extends the existing ten Strategy Lab modules on top of the managed recovery fixes. The version refers to research rules. The standalone chart overlays, premium crossover mode, Morning Scalp and paper order controls retain their own behavior. No order routing is added. Historical 1.0.0 comparisons can be reproduced at integrated commit 07a704e with the original settings. Compare runs by exact commit, rule version, instrument, source tape and settings. Do not pool versions.

## Timing and evidence

The shared evaluator validates closed inputs on an IST session grid. It accepts a longer historical tape but ignores developing and future prices. A malformed timestamp is still an error. References use prior ATR, completed closes and the configured entry window. The defaults remain 5m setup, 1m confirmation, 15m higher frame, 09:15–11:00, ATR14, minimum 1.5R and target 2R unless a strategy specifies a structural target. Audit fields identify the primary interval, prior ATR, reference reward/risk, source when supplied and next-open window. The earliest simulated open is the confirmation boundary and the window expires after one base interval or at session end. The replay never searches later bars for a more favorable fill. Execution and protective management remain separate from signal confirmation.

The report carries the canonical parsed settings and optional source instrument. ResearchStream rejects mismatches. The spot adapter provides no traded volume authorization. The evaluator requires a caller-supplied matching reliable volume instrument ID for VWAP. The caller must actually validate the provenance. Numeric CSV volume alone is insufficient. The offline optimizer passes its declared reliability flag. No spot price is paired with another contract's volume.

| Rule | Current behavior and changes |
|---|---|
| 15 Minute ORB + Retest | Separate breakout, retest and later directional close. Buffered stop includes the adverse extreme of the confirmation candle. Direct mode stays optional. |
| PDH/PDL Breakout + Retest | Complete prior weekday session required. Gap context uses the actual opening price even when the qualifying close comes later. Same conservative stop rule. |
| VWAP Trend Pullback | Requires verified volume, rising or falling EMA20 and a separate continuation. An excursion through the rejection extreme invalidates continuation. |
| Volatility Compression Breakout | Preserve the qualifying box boundary and its last known close independently of the first compression detection and later expansion. |
| Intraday Momentum Breakout | Reference range excludes the tested bar. Reject zero-range bars even under relaxed thresholds. |
| Opening Range Fake Breakout | Preserve the failed ORB boundary with the ORB close timestamp. Reject two-sided sweeps. The opposite boundary remains the final target and midpoint a marker. |
| VWAP Mean Reversion | Both ADX values must be finite and below the threshold. The next reversal close must return inside the current band with VWAP still ahead. |
| Big Bar + EMA 9/15 | Pending break expires if directional EMA ordering is lost. Preserve extension, time and adverse-extreme limits. |
| Liquidity Sweep + CHoCH | Store the swept price separately from the structural trigger. A swing is available at the close of its final right-side confirmation bar. |
| SMC FVG + Order Block | Check lower and higher close times against the decision boundary and retain their timestamps in the audit record. Zone lifecycle and structure rules remain in the existing module. |

Compression supplies CONTINUATION. Both sweep setups supply SWEEP_REVERSAL. The selector checks the exact originating reference by replaying just that rule through its original confirmation on completed primary data when research settings are provided. This also checks a deferred reference against its original geometry. Missing context yields VERIFIED_BREAKOUT_CONTEXT_REQUIRED. Disagreement yields BREAKOUT_EVIDENCE_MISMATCH. Data readiness, volatility, structure, ranking and conflict vetoes still apply. A valid reference can result in NO TRADE.

## Review and limitations

The fixtures in tests/advanced-strategies.test.ts and tests/strategy-directions.test.ts cover both directions, adverse data, evidence integrity and prefix stability. They do not establish profitability. Use the full suite from tests, including system hardening, recovery and integration cases. Reviewers should verify the new stop and reversal filters against an authorized tape before accepting a version change. Inspect selector latency on large historical tapes and recheck overlay alignment in a visible desktop session when permitted.

This phase has no independent sign-off yet. Live broker identity verification, prior-day position reconciliation, exchange holiday coverage, historical performance on real option tapes and full execution of all ten rules in paper modes remain outside these changes.
