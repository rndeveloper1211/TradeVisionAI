# Phase 3 — market intelligence (independent spot research layer)

This module classifies regimes, screens existing **confirmed spot strategy
references**, evaluates breakout evidence, and selects at most one research
reference at a decision boundary. It does **not** generate broker orders,
infer an option contract, size a trade, optimize strategy parameters, train a
model, or imply profitability. The ten strategy modules and Phase 1/2 risk
code are unchanged. The integration session owns signal production, premium
mapping, execution, journal, UI, persistence, and risk authorization.

All settings here are transparent, unoptimized research assumptions. A score
is a **heuristic quality score, not a probability, confidence interval,
forecast, or statistically calibrated win rate**. No historical market data
was introduced or performance results claimed. Automated fixtures are explicitly
synthetic mathematical/timing scenarios.

## Public files and entry points

| File            | Responsibility                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| `types.ts`      | Spot input identity, regime labels, reference-only candidate and breakout level contracts, existing Signal adapter |
| `config.ts`     | Configurable indicator periods, thresholds, hysteresis, breakout criteria, quality weights, validation             |
| `timeframes.ts` | Validated completed session prefix, prior complete session, aggregation and frame direction/volume availability    |
| `indicators.ts` | Shared ATR/ADX/EMA/bandwidth/VWAP math, DI+/DI-, ATR/width percentile ranks, ER, confirmed structure               |
| `regime.ts`     | Raw directional/volatility classification, opening gap, sustained breakout, causal hysteresis                      |
| `breakout.ts`   | Candidate-specific breakout/sweep assessment and explicit vetoes                                                   |
| `selection.ts`  | Ten strategy policies, metadata derivation, grouped quality score, duplicate/correlation and conflict handling     |
| `engine.ts`     | `evaluateMarketIntelligence`, `replayMarketIntelligence`                                                           |
| `index.ts`      | Public exports                                                                                                     |

Use `src/shared/market-intelligence/index.ts`. The request/response types in
source are canonical. All functions take data, timestamp and state explicitly;
there is no hidden clock, random generator, network access, or persistent
shared state. Treat input snapshots, configuration and returned states as
immutable. Unavailable series returns typed data/status reasons. Invalid
configurations, wrong spot identity, stream mismatch and out-of-order state
transitions can throw RangeError; catch and withhold **new** entry references.
Never route protective exits through this module.

## 1. Data contract and multi-timeframe clock

`SpotInput` includes kind SPOT_INDEX, explicit stable instrumentId, baseMinutes
(1, 3, 5 or 15), chronological or sortable repository Candle rows, and an
explicit volumeReliability flag. Rows use repository OHLC **spot points**
(finite positive numeric prices, not integer paise), Unix opening seconds,
optional same-instrument traded volume. The option premium/risk engine uses
integer paise separately; these spot values must never be passed as premium
prices. The host must verify the selected instrument and provider's source;
assigning a SPOT_INDEX label to option data is invalid usage.

- Session boundaries: regular weekdays 09:15–15:30 IST, UTC+05:30, consistent
  with the existing `dayOpen` and `validateBars` logic. No inferred exchange
  holiday calendar or special sessions. At final session close, analysis is
  possible but selection vetoes new entries.
- For primary timeframe P minutes, decision timestamp t is the latest
  aligned primary close at or before supplied asOfSec. A configurable maximum
  decision lag (default 30 seconds) withholds stale processing. If a complete
  primary interval does not exist, no decision is manufactured.
- Filter to source candles whose opening time + base interval <= t **before**
  looking at their OHLC/volume. This means a larger future tape produces the
  same output as its completed prefix. Timestamp validity is required even
  for rows outside the prefix, but developing/future prices are not inspected.
- Use the existing validated candle and aggregation implementation. Duplicate
  completed timestamps, invalid OHLC, off-grid bars or nonregular dates
  invalidate the input. The current session must contain every expected base
  candle from 09:15 through t. Missing latest required bar is STALE_CANDLES,
  interior gap is MISSING_CANDLES, not interpolated. Unavailable feeds never
  synthesize prices.
- For indicator warmup, use current contiguous session plus complete adjacent
  weekday sessions (Friday→Monday is allowed). A missing/incomplete preceding
  weekday resets history. This is intentionally conservative on holidays.
  Prior high, low and close require all source candles from that preceding
  session (375 minutes). No partial prior levels or stale gap reference.
- All requested timeframes must be complete integer multiples of source
  interval, aligned from 09:15; larger whole-minute frames up to 375 minutes
  are supported (including 30, 60, 75). An unavailable requested lower or
  higher frame is explicitly reported; it is never reconstructed from coarser
  OHLC. Partial last buckets, including the truncated end-of-day bucket for
  some higher intervals, are not used.
- Frame bias is the sign of the **latest completed current-session candle's**
  close minus open. Prior-day candles do not count as current higher
  confirmation. The primary and lower/higher observations all use the same
  t; nothing completed after t is used even if available at actual poll time.
  Lower timeframe may equal primary (e.g. 1m); it is not an independent vote.
- Only flag RELIABLE_SAME_INSTRUMENT when the feed genuinely provides
  entitled traded volume for that exact series and the session prefix is
  complete/nonnegative with positive total. Missing/invalid volume degrades
  volume availability, not valid OHLC. Never impute volume or borrow options,
  futures or another instrument's volume for index VWAP. Aggregate volume
  only when all constituent volumes exist.

The result reports instrument/decision clock, status, per-frame latest close
and direction, volume availability, raw/stable regime, trend/volatility axes,
bias, ADX trend strength (0–100), indicator values or null and reason codes.
Warmup failure or zero prior ATR returns INSUFFICIENT_WARMUP (UNCERTAIN); no
setup score/selection in that state. Inputs with unavailable volume can
remain READY for non-volume-dependent strategies.

## 2. Indicators and regime math

The module reuses the exact shared strategy indicator implementation
(`research/indicators.ts`) for EMA, previous ATR, ADX, population-bandwidth
and session VWAP, and its `smooth` operation for current ATR and DI. EMA seeds
with the mean of n closes then alpha = 2/(n+1). No independent confirmation is
claimed from several transformations of the same OHLC.

- True range TR = max(high-low, |high-prior close|, |low-prior close|); for
  the first candle use high-low. ATR is Wilder (alpha = 1/n, seeded by
  n observations). Current ATR is for volatility rank; prior completed ATR
  (available before evaluation candle) normalizes price distances.
- DM+ = positive high advance only if greater than low decline; DM- mirrors
  this. Ties and nonpositive movements are zero. DI+/- = 100 × Wilder DM /
  Wilder TR; first directional observation needs a previous bar, zero scale
  yields zero DI. DX = 100 × |DI+ - DI-|/(DI+ + DI-), zero when denominator
  zero. ADX is Wilder average of DX. These match the existing lab convention
  (ADX uses smoothed DM ratio algebraically); insufficient smoothing is null.
- EMA slope per bar = (fastEMA_now − fastEMA_n-bars-ago) /
  (n × prior ATR); EMA separation = (fastEMA − slowEMA)/prior ATR.
- Bollinger bandwidth = (2 × multiplier × population SD) / mean of n closes.
- Efficiency ratio = |close_now − close_n-bars-ago| /
  sum of absolute n sequential close changes. Zero movement yields 0.
- ATR and bandwidth percentile ranks compare the current observation only
  against the immediately preceding configured number of finite observations:
  (count less + 0.5 × count equal)/N. Numerical ties use relative/absolute
  tolerance 1e-12 × max(1, absolute values). Constant series rank 0.5,
  not spuriously extreme. A full prior window is required.
- Strict pivot highs/lows compare configured left and right neighbors;
  right-hand candle must be completed. No equal-high/low pivot, no
  confirmation across a timestamp gap. Pivots include both open timestamp
  and confirming close timestamp. HH/HL or LH/LL requires last two confirmed
  highs and lows; otherwise mixed/unconfirmed. A complete adjacent prior
  session can provide older pivots, but no pivot straddles overnight.
- VWAP resets each session, cumulative typical price ((H+L+C)/3) × volume /
  cumulative volume, with existing reliability checks. Deviation =
  (close − VWAP)/prior ATR; unavailable volume yields null. VWAP trend
  pullback must remain on its directional side of VWAP; mean reversion
  must still face VWAP. This is not another independent vote.
- Opening gap = current session's actual first base open minus prior complete
  adjacent weekday's close, with percent and signed ATR units using
  prior session's last completed primary ATR. If gap magnitude < configurable
  gapMinAtr or zero: FLAT; else GAP_UP/GAP_DOWN. Unknown normalization or
  missing prior session is UNKNOWN. The gap is contextual information, not
  automatic continuation/reversal evidence or a prediction.

Trend classification uses **joint conditions**, not a sum of indicator votes.
For direction d=+1/-1, require DI gap, signed slope, signed separation and ER
thresholds, ADX above threshold, and no opposing confirmed HH/HL or LH/LL
structure. Strong thresholds must be at least as demanding as weak. Require
strict direction even when configured thresholds are zero. If not trending,
sideways needs ADX <= limit, ER <= limit, and absolute EMA separation <=
limit. Otherwise UNCERTAIN. Flat/zero ATR does not qualify as valid warmup.

Volatility independently uses high/low ATR percentile conditions; compression
requires low ATR rank **and** low bandwidth rank. High has precedence if
thresholds conflict (validation requires ordered high/low thresholds).
Otherwise NORMAL. The primary regime label prioritizes sustained BREAKOUT,
then HIGH_VOLATILITY/LOW_VOLATILITY/VOLATILITY_COMPRESSION, then the trend
label. Therefore HIGH_VOLATILITY may still have bullish/bearish trend axis.
Do not infer direction from volatility.

Breakout regime: a completed directional body above configured fraction and
close exceeding the preceding N same-session highs (or below lows), with
distance at least configured multiple of prior ATR. Close must remain beyond
that level on all subsequent completed bars in a configurable hold window.
A move back inside invalidates the ongoing breakout. Report level, side,
confirmation time and whether prior frame showed compression. A potential
wick-only sweep does not qualify as a directional breakout regime.

### Hysteresis and state

Classify raw regime each primary close. `advanceRegime` stores the stable
combination of primary label, trend, volatility, bias and breakout side.
A change requires hysteresisBars **consecutive distinct adjacent completed
primary closes** with identical proposed combination. Repeated polls of the
same completed candle do not advance counts, and a return to the stable
regime clears pending. New session or skipped decision resets classification
to current raw state, not invented intermediate confirmations. Unavailable
data or UNCERTAIN regime overrides immediately on a new decision. Repeated
polls preserve the sealed ready regime state even if the decision-lag window expires. A close first observed with unavailable data is not sealed; it may recover within the freshness window using the last ready hysteresis anchor;
current observation quality separately vetoes selection. This avoids clearing
hysteresis every time an intrabar poll is too late for the previous close. On
recovery at a new close, reconfirm as required; never use a stale stable label
to bypass the current data veto.

The default entry filter rejects during pending changes; configurable
allowPendingTransition can relax that filter for research. Default high
volatility veto examines both raw and stable volatility, not only primary
label. Contradictory strong trend and breakout direction veto new entries.
Reset/replay state when changing thresholds, strategy policies, dataset,
timeframes or source identity. Sealed historical decisions must not be edited
in place after provider corrections: use a separate corrected-data replay.
The no-look-ahead/no-repainting property assumes an immutable completed
prefix, not that a data provider can never revise historical observations.

## 3. Strategy selection and correlation

The exact ten names are matched with existing `research/engine.ts` modules.
Use `fromResearchSignal` to copy a confirmed research Signal along with
instrumentId, primary timeframe and optional breakout evidence; deliberately
ignore its execution field. Candidate confirmation must equal the current
decision close, detection must be within the session and <= confirmation, and
entry matches the completed **spot** reference close (absolute tolerance
1e-7 points). Positive stop/target and directional geometry are validated.
Any proposed option trade must independently pass the actual premium
mapping and Phase 1/2 risk evaluator.

Eligibility table below describes default policies (also subject to
freshness, warmup, volatility, evidence, score and all other vetoes):

| Existing strategy               | Default suitable context                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| 15 Minute ORB + Retest          | Directional trend/breakout, opening range complete; verified breakout level               |
| Intraday Momentum Breakout      | Directional trend/breakout, normal or allowed high volatility; breakout evidence          |
| PDH/PDL Breakout + Retest       | Directional trend/breakout, complete preceding session and breakout/retest evidence       |
| Liquidity Sweep + CHoCH         | Weak trend or sideways, sweep/reversal evidence                                           |
| Big Bar + EMA 9/15              | Directional trend/breakout, normal or allowed high volatility, breakout evidence          |
| Volatility Compression Breakout | Compression or breakout with verified breakout context                                    |
| Opening Range Fake Breakout     | Weak trend or sideways, opening range complete, sweep/reversal evidence                   |
| VWAP Trend Pullback             | Directional trend/breakout; reliable VWAP and directional deviation                       |
| SMC FVG + Order Block           | Directional trend/breakout, required aligned completed higher/lower frames                |
| VWAP Mean Reversion             | Sideways, normal/low/compression volatility, reliable VWAP still ahead in trade direction |

All ten policies can be overridden with a validated StrategyRule map
(`defaultStrategyRules` as base); categories, volatility set, prior/opening
prerequisites, required evidence, counter-bias and alignment requirements
and regime preference are explicit. Unknown strategy names are rejected.
The defaults are logical research filters, **not validated profitability
rankings**. High volatility veto is global by default; a permitted policy
must still allow it. An opposing-direction trend candidate is rejected
unless allowed by its reversal policy. SMC requires both completed lower/higher
directions to agree (not a substitute for its original zone/retest rules).

For ORB, PDH/PDL, Momentum and Big Bar, `deriveResearchBreakout` can derive
the level and timing from the exact verified existing research Settings
(primary must match; pass actual settings, never silently assume a different
lookback or opening period). ORB levels come from completed opening range,
PDH/PDL from complete prior session, Momentum from preceding lookback
extremes, Big Bar from the detected setup candle edge. If settings are
provided, opening eligibility uses their openingMinutes unless a policy
override was provided. PDH/PDL and retest-mode ORB require retest evidence
when derived. For compression/fake/sweep (where original Signal does not carry
the exact level), the caller supplies explicit `BreakoutAttempt` from that
strategy's verified closed context; without required evidence, the
candidate receives VERIFIED_BREAKOUT_CONTEXT_REQUIRED. Do not fabricate a
level from a signal entry, a future chart drawing, a spot pixel, or a
different strategy. Explicit candidate evidence takes precedence over
derived evidence: use trusted, version-matched metadata. SMC/VWAP may
supply optional evidence; actual strategy confirmation is still prerequisite.

Freshness, stale data, geometry, missing evidence and conflicting indicators
produce rejected strategy/candidate reasons instead of implicit authorizations.
`eligibility` and `eligibleStrategies` describe all ten watchlist policies,
even if there is no signal; `rejectedStrategies` additionally reports why no
usable signal was selected for a strategy. These sets may overlap when a
watchlist-eligible rule has no actual candidate or is suppressed. The only
authorized **research reference** is selection.selected if decision=SELECT.
It is not an order approval or recommendation.

### Explainable quality score

Score is rounded to 0–100 from configurable weights (default 40 regime,
35 price-action, 15 reward/risk, 10 volume). Each component is bounded
0–1. No floating probability interpretation:

- Regime family: policy preference × min(bias fit, higher candle alignment
  fit). Bias fit matching = 1, neutral = 0.85, allowed counter = 0.5. Higher
  aligned = 1, neutral = 0.75, opposed = 0.4, unavailable = 0.7. ADX, DI,
  EMA, ER, structure, breakout/volatility context and higher price direction
  are related features within the single regime family, _not_ separate votes.
- Price-action family: grouped breakout strength / 100 if evidence exists;
  otherwise directional body fraction, 0 if wrong-direction body.
- Reward/risk: directional target distance / stop distance. Reject below
  configurable minimum, normalize by configured full-score ratio (cap 1).
  This is geometry, not expected return.
- Trusted volume: capped ratio / configured minimum confirmation ratio; for
  breakout use actual breakout candle ratio, not later volume. Null if
  unavailable; contributes zero while retaining denominator. With default
  weights untrusted volume cannot supply the ten volume points. A VWAP
  rule or explicit required-volume filter with missing volume is vetoed.

Score = round(100 × sum(weight × component) / sum(weights)). Related price
measurements are combined inside their family; they are never counted as
independent probability evidence. No bonus for the number of confirming
strategies. Threshold and weights are configurable; the illustrative
subcomponent scales are documented rather than fitted. A rejected candidate
can have a diagnostic score, but warmup/malformed references have null score.
Top-level setupQualityScore refers only to selected reference (null for NO_TRADE).

Rank passing candidates by score, then stable strategy catalog order and
canonical key; this deterministic tie-break is not inferred profitability.
Same instrument/decision, direction, within configurable time window and same
policy family OR nearby entry (ATR-normalized) are correlated. Group connected
components of eligible references, select at most one, annotate suppressed
correlated/lower-ranked candidates. Recent selected references in the same
stream also veto correlated new candidates inside correlationWindowSec. Opposite
directions are conflicts: compare highest score on each side, not majority
counts. When score margin <= conflictMargin, NO_TRADE; otherwise the leading
reference can proceed and the opposed candidate is suppressed.

Stable keys are (instrument, timeframe, strategy, version, side, detected,
confirmed), plus setup key omitting confirmed. Duplicate keys within a batch
are ambiguous/rejected (including collisions with differing geometry); previously
selected signal/setup keys are retained to prevent repeated entries. One
ready decision per completed close is finalized, including NO_TRADE (repeated polls
return DECISION_ALREADY_PROCESSED and preserve state). Only finalize once
the entire reference batch is available; do not separately select each
strategy, and do not reuse returned state across streams or research settings. Evidence must correspond to the signal’s original detection/confirmation, not an unrelated earlier breakout. An otherwise qualified signal awaiting breakout follow-through may be retained in pendingBreakouts. On a later completed close it is re-evaluated with fresh entry geometry, frozen original stop/target, expiry and intervening level-touch checks. Risk/reward, eligibility, quality and conflict checks still apply. A stale input signal alone cannot authorize entry. The selected reference includes originalConfirmed when deferred.
Keep the ledger in the host's serialized persistent journal; the pure
module does not guarantee concurrent process safety, and seen keys grow
until explicitly archived by the host with durable deduplication.

## 4. Breakout and false-breakout analysis

`analyzeBreakout(data, config, attempt, side, entry)` assesses closed
premium-independent **spot** bars. A BreakoutAttempt specifies
CONTINUATION or SWEEP_REVERSAL, level price and timestamp known at/before
breakout candle open, breakout candle's closing timestamp, retest requirement,
and optional dated opposing levels. Use only a verified known level and
completed bar in current session, within maxAttemptBars. A future or
unconfirmed breakout is UNAVAILABLE; future opposing levels are ignored.

Let d be candidate side (+1 long spot reference, -1 short spot reference),
A prior ATR at breakout, B breakout candle, and L level.

- Distance = d × (B.close − L)/A. Range/A and body/range (zero on flat)
  describe strength. Continuation requires directional body, positive
  breakout close, configured min distance/body/range, and adverse wick
  fraction <= max. Upper wick = (H−max(O,C))/range, lower wick =
  (min(O,C)−L_candle)/range. Adverse is upper for bullish and lower for
  bearish. Failed penetration with close back inside is a liquidity sweep,
  not confirmation. SWEEP_REVERSAL instead requires an opposite-direction
  penetration at least minSweepAtr and close back on candidate side; the
  rejection wick is measured oppositely. It is not a regular breakout.
- Entry extension = d × (actual current reference close − level)/A; negative
  or excessive extension vetoes.
- A later bar touching level ± retestToleranceAtr × A may be a retest.
  A deep retest beyond maxRetestPenetrationAtr × A rejects even after an
  earlier valid retest. When required, a successful retest must close on
  correct side and a **subsequent** completed candle have directional
  body/close beyond level. Retest quality = 1 − positive penetration /
  allowed penetration, clipped; worst qualifying touch used. Pending
  retest does not manufacture confirmation from future candles.
- Follow-through: return beyond tolerance inside invalidates; optionally
  require at least configured subsequent bars and directional movement
  from breakout close >= minFollowThroughAtr × A. Until the configured
  window is present, PENDING. Default zero permits immediate signals
  without pretending subsequent follow-through already exists.
- Compare with latest completed higher-frame direction at decision.
  Report alignment and optional hard veto. SMC policy separately requires
  higher/lower agreement. No developing higher-timeframe candle.
- Find nearest confirmed opposing pivot high/low ahead of candidate
  price plus complete prior session opposing level and caller's dated known
  levels. Veto if distance/A strictly below configured minimum. This is
  limited structural context, not guaranteed support/resistance.
- Trusted volume ratio = B.volume / mean of preceding configured
  same-session completed volumes, denominator positive, all reliable.
  Confirmation >= configured minimum. Veto only when required and
  missing/weak; otherwise report explicit true/false/null.
- Strength is one grouped diagnostic: average of clipped shape (body for
  continuation, rejection wick / .5 for reversal), movement (distance or
  sweep depth normalized by twice minimum, small positive denominator),
  retention (penalize extension / twice max; zero if invalidation), and
  adverse-wick or reversal close-recovery factor. Add required retest and
  follow-through components when configured. Multiply by 100. It is
  a deterministic heuristic; individual shape features are not independent
  observations. Hard veto/PENDING takes precedence over this score.

PASS / REJECTED / PENDING / UNAVAILABLE are distinct. The result exposes
body, wick, strength, distance, sweep depth, retest/follow-through status,
higher alignment, opposing level, extension, volume confirmation and reason
codes. Missing evidence is never a positive vote.

## 5. Integration example

Illustrative API (use your application's verified real source data and settings,
not dummy prices):

```ts
import {
  evaluateMarketIntelligence,
  fromResearchSignal,
  defaultMarketConfig,
  type IntelligenceState,
  type BreakoutAttempt,
  type SpotInput,
} from "./market-intelligence";

// The host supplies these from the existing verified data/strategy engine:
// spot: SpotInput; asOfSec: number; researchRun: Run; settings: Settings;
// previous: IntelligenceState | undefined;
// evidenceBySignal: Map<string, BreakoutAttempt> (stable verified setup key).
const currentReferences = researchRun.status
  .flatMap((status) => (status.signal ? [status.signal] : []))
  .map((signal) =>
    fromResearchSignal(
      signal,
      spot.instrumentId,
      settings.primary,
      evidenceBySignal.get(signal.strategy + ":" + signal.detected),
    ),
  );

const config = {
  ...defaultMarketConfig,
  primaryMinutes: settings.primary,
  lowerMinutes: settings.confirmation,
  higherMinutes: settings.higher,
};

const result = evaluateMarketIntelligence({
  spot,
  asOfSec,
  config,
  researchSettings: settings,
  signals: currentReferences,
  previous,
});

// Atomically persist the result's state after the complete batch.
// If result.selection.decision === "SELECT", pass only that reference
// to the option-mapping / Phase 1 + Phase 2 risk gate; do not place an order.
// NO_TRADE blocks new references, never protective exits.
```

Call at every aligned completed primary close to get the same sequential
results as replay. Use `replayMarketIntelligence` with strictly increasing
steps (asOfSec and confirmed candidate batch) over the same verified spot
tape; it simply folds the exact single-decision function and explicit state,
not a different historical heuristic. Omit previously selected execution
fields from candidate adapters; simulation execution belongs to later stages.
Prefix replay tests compare full tape versus as-of prefix including state,
eligibility, scores and selection decisions. Precomputing windows repeatedly
is acceptable for isolated research; very long histories/replays may need
a separately validated stateful/incremental optimization in the application,
without changing the results.

## 6. Verification and limitations

Run in repository root with dependencies installed, background-only:

```bash
npm run typecheck
npm run lint
npm test -- --maxWorkers=3 --minWorkers=1
npm run build
```

Focused tests: `npm test -- tests/market-intelligence --maxWorkers=3 --minWorkers=1`.
Tests cover all ten labels/axes, bullish/bearish/weak/sideways/volatile
synthetic cases, ATR and DI/EMA/ER/VWAP/pivots, gap-up/down, hysteresis,
1m/3m/5m/15m/higher aggregation, missing/late/invalid data, fake and valid
breakout/sweeps, retest/follow-through, optional volume and higher alignment,
exact ten-strategy contract, conflict and correlated suppression, duplicate
and current-reference checks, and deterministic prefix replay. They are
functional tests, **not** evidence of trade profitability or calibrated
probabilities. Synthetic fixtures must never be reported as real-market
performance. No external data pull, credentials, desktop window, or order
operation was used.

Default thresholds require sufficient prior complete sessions on larger
frames (e.g. 100 prior bandwidth observations); expect deliberate
INSUFFICIENT_WARMUP after gaps/holidays rather than guessed values. No exchange
holiday calendar, cross-instrument correlation estimates, real liquidity/order
book analysis, ML, portfolio optimization, option-premium confirmation or
execution is included. Correlation detection is a conservative logical
same-stream suppression rule, not empirical return correlation estimation.
The actual strategy session, data rights, provider/instrument fidelity,
parameter validation across holdout periods, and Phase 1/2 premium risk
authorization remain integration/research requirements.
