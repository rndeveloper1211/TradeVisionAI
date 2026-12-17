# Phase 4 — Offline strategy optimization and statistical validation

Independent research framework, not a trading recommendation or production
execution system. Parent: reviewed Phase 3 branch snapshot. New source/test/docs
directories only; no application, broker, strategy or risk-code changes, no new
dependencies.

## API and ownership

Import from `src/shared/strategy-optimization/index.ts`.

| File              | Responsibility                                                                        |
| ----------------- | ------------------------------------------------------------------------------------- |
| types.ts          | Source permission, calendar, spot versus option, parameter and result contracts       |
| grid.ts           | Bounded deterministic Cartesian search of existing validated strategy Settings        |
| premium-replay.ts | Completed spot signal replay plus causal, fixed-lot option premium replay via Phase 2 |
| walk-forward.ts   | Chronological splits, train-only ranking, embargo, holdout and stress tests           |
| statistics.ts     | Regime metrics, parameter sensitivity, generalization warnings and bootstrap          |
| index.ts          | Public exports                                                                        |

The ten exact strategy names come from the existing `research/engine.ts` catalog.
`parameterGrid` sorts axes by key; the user's explicit value order is preserved.
Grid product is capped before materialization (hard cap 10,000); every combination
must satisfy the existing Zod settings schema. Invalid constraints fail the grid,
not silently change the experiment. Generate one grid per strategy and risk
variant and concatenate them to compare all ten. Use strategy-specific parameters
rather than sweeping irrelevant parameters; risk variants can differ but use
comparable position size, costs and data. IDs encode strategy, risk variant ID and
coordinates: use a distinct risk ID for a distinct management configuration;
duplicate IDs across grids are rejected. Freeze all grids, costs, objective and
split calendar before observing any validation results.

## Data and execution boundaries

Supply an explicit ordered calendar of regular IST weekday sessions, including an
empty/partial session for any expected session with missing data. Caller must
identify exchange holidays correctly. Current adapter requires complete 375
one-minute spot OHLC bars per session. Adjacent weekday history is reused and
missing sessions reset history (holidays can cause conservative resets). No
synthetic fill-in. Positive same-instrument volume is mandatory for VWAP.
Minimum indicator warm-up by strategy is checked by last eligible primary
decision: ATR n+1, relevant slow EMA/lookback, compression bandwidth history,
confirmed-pivot window or two ADX periods as applicable. PDH/PDL needs an adjacent
complete prior session. Warm-up during eligible hours is part of existing rule
behavior; choose sufficient excluded warm-up sessions. Phase 3 returns its
raw regime at each signal's original completed timestamp (candidate timeframe).
Uncertain regimes remain uncertain; no regime label is retroactively reassigned.
Phase 3 selection is not applied as an additional gate in this isolated adapter.

The dataset carries a source, ID, classification and affirmative permission.
For each possible confirmed spot reference, supply a point-in-time mapping:
instrument identity, direction (long CE for bullish; long PE for bearish),
contract ID, expiry timestamp, historically valid lot size, time mapping was
known, and one-minute premium OHLC in **integer paise**. Map known time must be
no later than signal confirmation; expiry must cover that session. Caller must
validate actual strike/expiry selection and contract identity against licensed
historical instrument metadata; a timestamp field alone does not prove provenance.
Mapping must be unique by confirmation timestamp and side. Never select the
contract using its future performance. The required mapping set may be generated
by an independent, predeclared contract-selection method covering potential
candidate signals, not only by successful trades.

Reuse existing `evaluate` to generate strategy references for the current closed
session with prior completed history. Ignore the spot execution field: fill the
actual premium at the next one-minute open at confirmation, with adverse slippage.
No spot-to-premium arithmetic. Replay uses `compareRiskVariants` and the existing
dynamic stop, trailing and partial booking engines. Session-end exit is mandatory;
unavailable initial stop, missing entry or missing candle before exit invalidates
the session rather than deleting a possible loss. No overnight holding.
Single active position per candidate; another reference before the observed
completed exit is suppressed, including when a gap exit's event time is earlier
than its observed time. Re-entry at that observed boundary is permitted. OHLC
ambiguity, trailing latency, gaps, brokerage and slippage inherit Phase 2 semantics.
The full session is needed for offline completeness, but reference/entry/exit
logic must be causal. No future session passed into the evaluator.

Fixed-lot simulations are **not** portfolio backtests: starting capital is used
for analytics, not capital or margin authorization; compounding, cash reservation,
Phase 1 risk limits, daily kill switch, multiple simultaneous strategy allocation
and live fills are not modeled. Evaluate those during application integration.
Stress scenarios increase explicit incremental per-fill per-unit slippage and
fixed round-trip fees in integer paise, with base fees/slippage from risk variant.
Actual regulatory fees, tax schedule, liquidity and market impact must be supplied
as research assumptions; no default legal/tax rate is asserted.

## Chronological validation

All periods are whole session indices, with no shuffled split. Warm-up sessions
are context only; initial rolling/expanding training window precedes an optional
embargo and a fixed test window. Each successive test window advances by test
length. Previously elapsed development tests can enter later training. Test
windows do not overlap. Reserve the final holdout and a separate embargo from
the entire development area. After all walk-forward folds, select once using
all development sessions, evaluate only that winner on reserved holdout. If no
eligible train candidate, report NO SELECTION and do not evaluate holdout. In
pooled development OOS, no-selection folds represent explicitly flat sessions.
The test winner cannot be re-selected on its test results or stress results.

Use a common calendar and complete session coverage per candidate. A completed
no-signal session has zero P&L; a missing session has null P&L. Any missing
evaluation excludes the candidate from that selection window. No cherry-picked
matched closed trades, and no treating missing as break-even. Train score
(integer paise) = sum of realized **net** trades − floor(maximum closed-trade
equity drawdown × penaltyBps / 10000). Require user-configured minimum net and
minimum trade count. No annualized performance estimate. Rank eligible first,
descending score, then lexical stable candidate ID. No implicit suitability or
profitability claim. Session and trade analytics separately reuse Phase 2 (daily
drawdown is session-close only; trade drawdown is closed-trade only, neither is
intrabar mark-to-market). No-loss profit factor remains null per Phase 2.

Cache evaluations by candidate/session/cost; work cap bounds worst-case number
of such evaluations (up to 100,000), not per-session input size. Full prefixes
are replayed repeatedly, not a production-optimized rolling computation.
Optional evaluator injection is intended for deterministic fixtures or externally
audited evaluators. It is trusted code; cannot guarantee absence of hidden
future data in a callback closure. Supply only the prefix, enforce accounting
and timestamp contract, and independently verify prefix invariance. Do not
mutate inputs or return stateful results. The built-in adapter is the default.

## Research diagnostics

- `parameterSensitivity` compares same-strategy/same-risk-ID trials differing in
  exactly one coordinate, using training scores only. Includes all tested
  changes along that axis (not necessarily immediately adjacent grid steps).
  Report null if missing; compare with the center. Non-grid changes and
  interaction effects need separate predeclared experiments.
- `generalizationDiagnostics`: per-session train/unseen mean; for positive
  train rate, deterioration = 10000 × (train − unseen) / train. Configurable
  threshold and positive-to-nonpositive sign reversal flag; no calibrated
  overfit probability, no hypothesis test. A non-warning is not proof of
  robustness. Do not repeatedly tune based on the final holdout. A new
  independent untouched holdout is required for a changed research plan.
- `regimePerformance`: trade-level net metrics grouped by entry-time raw regime,
  never by later prevailing regime. Null on incomplete sample. Trade subgroup
  drawdowns are within that subgroup and not portfolio drawdown.
- `tradeBootstrap`: reuses Phase 2 seeded IID trade bootstrap including first
  passage ruin. IID assumption ignores serial dependence.
- `blockBootstrap`: moving contiguous blocks of observed net sessions, sampled
  uniformly with replacement, truncate last block at horizon. Includes genuine
  zero days, never missing ones. Seeded Mulberry32; hard cap 10 million draws.
  Stop simulated equity changes at first session-close equity <= ruin threshold
  (complete draw schedule retained). Quantiles use nearest rank; p2.5/p50/p97.5
  describe simulated horizon net P&L, NOT a confidence interval of future profit.
  Drawdown is at session-close, ruin fraction conditional on sample, chosen block
  length, horizon, threshold, constant absolute exposure and stationarity.
  Small samples and structural breaks undermine estimates; no probability of
  future winning or guaranteed safe capital. Inspect multiple predeclared
  block lengths, not whichever produces attractive conclusions.
- No multiple-testing-adjusted statistical significance or guaranteed best
  parameter estimate. Record total candidate trials, search budget, failed
  candidates, all folds and holdout; avoid selecting a hypothesis from the test
  data. Generalization warning is descriptive.

## Integration

```ts
import {
  parameterGrid,
  optimizeWalkForward,
  parameterSensitivity,
  regimePerformance,
  blockBootstrap,
  generalizationDiagnostics,
} from "./strategy-optimization";

// supplied/verified: dataset, baseSettings, strategy, riskVariant,
// explicitAxes, splitConfig, objective, baseCost, stressCosts, bootstrapConfig
const candidates = parameterGrid({
  strategy,
  base: baseSettings,
  risk: riskVariant,
  axes: explicitAxes,
  maxCandidates: 200,
});
const report = optimizeWalkForward({
  dataset,
  candidates,
  splits: splitConfig,
  objective,
  baseCost,
  stressCosts,
  maxEvaluations: 100000,
});
const id = report.holdout.candidateId;
if (id !== null) {
  const train = report.training.find((r) => r.candidateId === id)!;
  const sensitivity = parameterSensitivity(candidates, report.training, id);
  const generalization = generalizationDiagnostics(
    train.metrics,
    report.holdout.metrics,
    5000,
  ); // illustrative warning threshold
  const byRegime = regimePerformance(
    report.outOfSampleRows,
    objective.startingCapitalPaise,
  );
  // Only resample chronological, complete, sufficiently large OOS session sets.
  // Prefer a separately documented data-validation/research pipeline.
}
```

For a research report, include source, dataset class and rights, instrument,
date range, all costs, fixed sizing, candidate grid, windows and warmup, per-fold
training/test metrics, missing results, holdout, sensitivity, cost stress and
bootstrap assumptions. Never auto-deploy selected parameters.

## Real data status and validation

The parent repo's `docs/nifty-premium-jan2025.csv` and other CSV summaries are
trade-level outputs, not complete timestamped historical option OHLC tapes
with independently verified spot/contract mapping across all parameter trials.
They cannot be used to optimize these strategies without outcome leakage and
missing-coverage bias. Project handoff also notes commercial-use permission
needs verification. No real historical parameter fit, backtest performance,
returns or win-rate is claimed; no external datasets downloaded. Tests use
explicitly labeled synthetic deterministic fixtures only. Run:

```bash
npm run typecheck
npm run lint
npm test -- --maxWorkers=3 --minWorkers=1
npm run build
```

No desktop application, live API, real orders or new dependencies.

### Phase 4.1 sensitivity integrity

Sensitivity comparisons verify the actual validated strategy settings and the full canonical risk configuration, not just declared search coordinates or a risk variant ID. A reported one-parameter neighbor must change exactly that setting, with matching coordinate labels and unchanged risk settings. Mixed changes are excluded.
