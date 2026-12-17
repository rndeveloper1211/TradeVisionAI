# Phase 2: isolated paper risk and dynamic trade management

This library is independent of the application runtime. It does not contact a
broker, discover instruments, detect signals or market regimes, optimize
parameters, place orders, persist a journal, or change the existing option
strategies. It applies only to **simulated long CE/PE positions**. The stop,
target and mark inputs must be actual premiums for the same identified contract,
not index spot or future prices.

The public entry point is `src/shared/risk/index.ts`. The previous
`src/shared/paper-risk.ts` entry checks are reused by the daily reservation
transition, unchanged. All money and quantity inputs/outputs are safe integer
numbers; calculations use integer paise (100 paise = one premium point), with
BigInt intermediates for amounts and exact integer division. Fractions,
non-finite or unsafe integers, invalid limits and unrepresentable monetary
results fail closed. Dimensionless statistics use floating-point arithmetic.
Functions are pure: no clock, randomness from the runtime, I/O, or shared mutable
state. Do not mutate returned state; persist it via the application's own
journal if needed.

## Modules

| File                  | Public interface                                                                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `premium-data.ts`     | `PremiumCandle`, `validatePremiumCandle`, `completedPremiumHistory`, `parsePremiumCsv`                                                 |
| `dynamic-stop.ts`     | `initialStop`, `validateInitialStop`, `wilderAtrPaise`, stop configuration and result types                                            |
| `trailing-stop.ts`    | `tightenStop`, `validateTrailConfig`, fixed/ATR/step/BE/profit-lock configuration                                                      |
| `trade-management.ts` | `defaultTradeConfig`, `openPaperTrade`, `advancePaperTrade`, `tradeExposure`, `closePaperTradeAtQuote`                                 |
| `daily-state.ts`      | `createDailyRiskState`, `advanceDailyRisk`, `setRiskHalt`, `reservePaperEntry`, `updateRiskPosition`, `dailyExposure`, `istSessionDay` |
| `analytics.ts`        | `riskAnalytics`, `monteCarloRisk`                                                                                                      |
| `comparison.ts`       | `standardRiskVariants`, `defaultResearchVariants`, `compareRiskVariants`                                                               |
| `money.ts`            | Internal integer/overflow validation helpers                                                                                           |

The types in the source are the canonical integration contract. An unavailable
stop is a typed rejection; authorization returns a typed veto and zero lots.
Malformed configurations, bad state transitions, corrupt premium data and
arithmetic overflows can throw RangeError. The application must treat exceptions
as unavailable for new entries, never convert them into authorization. Do not
silently reset a position after a failed update. Reconcile using valid
observations. Never use the entry veto as permission to prevent a protective exit.

## Premium data and timing

Supply a stable contract ID that encodes or maps unambiguously to underlying,
expiry, strike and CE/PE. Lot size must come from the historical/current
instrument master for that specific contract. The caller is responsible for
validating the mapping and provider entitlement; marking a spot candle as
`OPTION_PREMIUM` is prohibited. OHLC must be positive, integer paise, with
low <= open/close <= high. Zero is allowed as a modeled sell fill only when
adverse slippage floors it at zero.

Times are Unix **seconds**. Candle timestamps are opens; close is open plus
duration. Input must be chronological. The indicator functions consume only the
contiguous completed same-contract suffix ending exactly at the evaluation time.
A missing interval (including an overnight gap) or interval change resets
warm-up. If the final required close is missing, history is unavailable.
Developing/future candle prices are never used for a stop decision. The ATR
helper requires a validated completed contiguous prefix. No swing value exists
until its right-hand confirming bars have closed; ties do not qualify.

For simulation, a confirmed signal at time t uses the opening premium at t (the
next candle boundary), not the signal close or a later open substituted for
missing data. The entry object includes only an observed opening price plus
prior completed history. A candle can be evaluated only when the supplied
observation time is at/after its close and observations never go backwards.
Modeled fill event time is the bar open for a definite opening-gap event or the
bar close for an uncertain intrabar event/close; observation time is separately
recorded. These are modeled OHLC fills, not evidence of executable bid/ask
prices, liquidity or actual fill timing.

## Initial stop formulas

Let E be the opening premium reference, L/H/C the premium candle prices, and TR
be true range in paise:

- TR on the initial candle = H - L. Later TR = max(H - L, |H - previous C|,
  |L - previous C|).
- Wilder ATR: seed = ceil(sum of first n TR / n); update = ceil(((n-1) \* prior
  ATR + TR) / n). The upward rounding at each update is deliberate conservative
  integer quantization; it may differ slightly from floating-point ATR libraries.
- Fixed distance = configured integer distance.
- ATR distance = ceil(ATR \* multiplierBps / 10000). E.g. 20000 = 2x.
- Swing: find the latest strict low below each of the configured number of bars
  on both sides. Reference stop = swing low minus buffer; distance = E minus
  reference stop. The right-hand confirmation timestamp is returned.
- Volatility adjustment = ceil(baseDistance \* current ATR / referenceATR).
  Reference ATR is a positive caller-provided research baseline, determined
  before the decision (not estimated from a future period). No regime prediction
  is performed here.

Raw distance is clamped to caller-supplied positive min/max distances; the
return records both raw and effective distances plus a clamp flag. A swing
distance beyond max is **rejected** rather than moving the stop inside the
confirmed structure; a swing inside min may be widened. All approved stops
satisfy 0 < stop < E. A stop that cannot be represented or fit within the
entry premium is unavailable; do not replace it with a spot stop or arbitrary
price. For ATR/volatility models incomplete warm-up returns
`INSUFFICIENT_HISTORY`; for swing no confirmed pivot returns
`NO_CONFIRMED_SWING`.

## Trailing rules

Let W be the high watermark of completed observed premium highs (not an
assumed high at the slipped entry), F the actual simulated entry fill, G = W - F,
and S the last active stop. A global activation gain is optional.

- Fixed-point candidate = W - configured distance.
- ATR candidate = W - ceil(current ATR \* multiplierBps / 10000). If warm-up is
  unavailable the previous stop remains valid (other configured levels can
  still tighten it).
- Step: once G >= activation, candidate = F + lockAtActivation +
  floor((G - activation) / step) \* step. Initial lock must be below activation.
- Break-even: once G >= configured trigger, candidate = F + optional offset.
- Profit locking: for every triggered tier, candidate = F + tier lock.
  Tiers need not be sorted; use the highest candidate, never reduce a stop.
- The next stop is max(S, min(highest candidate, completed close - 1 paise)).
  A tightened stop cannot be installed above the known close; after a
  retracement the requested break-even/profit lock may therefore not be fully
  attainable. If the prior stop is already above the close, **do not loosen it**;
  process the stop/exit against the old stop first.

The existing stop is effective throughout the entire candle. All decisions
from its high/close become effective next observation. A price gap through a
new stop can yield a loss; a stop is not a guaranteed fill price.

## Multi-lot trade and execution assumptions

`defaultTradeConfig(unitsPerLot)` returns a transparent starting research
configuration, not optimized settings or a recommendation:

| Parameter                                   | Default                                  |
| ------------------------------------------- | ---------------------------------------- |
| Total/first-target lots                     | 2 / 1                                    |
| Initial stop distance                       | 500 paise (5 premium points)             |
| T1/T2 offsets                               | 700 / 1500 paise (7 / 15 points)         |
| BE after T1                                 | Off                                      |
| Trailing before/after T1                    | Off                                      |
| Max hold                                    | 900 seconds                              |
| Round-trip fee / per-unit per-fill slippage | 0 / 0 (set realistic caller assumptions) |

All parameters are configurable. With one lot use target1Lots = 0. T1 can
still act as a management milestone when no partial is booked; T2 closes the
remainder. No stop or target is derived from spot. If the opening premium
reference is E, entry fill F = E + per-fill slippage. T1 and T2 are reference
offsets from E; the stop is supplied by the initial-stop module or fixed
distance. A large slippage can make a nominal target unprofitable. The caller
may supply an earlier aligned absolute `exitBySec` (e.g. actual session
cutoff); deadline is min(entry + maxHoldSec, exitBySec). Both deadlines must
align to the selected bar interval. Carrying positions overnight is not a
default and the integration should set the exchange session cutoff.

Execution ordering for each complete premium candle:

1. If the open is at/below active stop, exit all at the worse opening
   premium. At/above a target at open, the corresponding target fill is
   definite; cap each at its specified target. If time has expired at open
   liquidate at open after checking for an opening stop.
2. If a stop and a not-already-filled target are both touched intrabar, assume
   the stop happened first on the remaining lots. Count ambiguous bars. An
   opening T1 partial remains valid even if the remainder stops intrabar.
3. If stop is not touched, process T1 then T2, with T1 booking configured
   lots once and T2 booking remainder. At deadline close, exit any remaining
   lots at that completed close.
4. Only if lots remain: update completed high watermark, BE and trailing.
   The resulting stop is active on the following candle. No intrabar
   assumption that T1 precedes the stop can improve the result.

Sell fill = max(0, reference exit premium - slippage). For exit L lots with U
units per lot, net before fees = L _ U _ (sell fill - F). Fees are a single
fixed total per trade, charged once at opening in cumulative realized P&L
(including partials); they are not charged twice on splits. Caller must supply
the full expected brokerage/charges for a multi-fill trade. No quote spread,
depth, fill probability, tick-size rounding, taxes beyond supplied fees,
margin or market impact is inferred.

`tradeExposure` returns cumulative realized P&L, unrealized liquidation P&L
(after modeled sell slip), reserved stop risk and cash. Reserved risk =
remaining units _ max(0, F - max(0, stop - sell slip)). Paid fees are already
reflected in realized P&L; no unrealized gains increase risk budget. Cash =
remaining units _ F. A tightened profitable stop may reserve zero modeled
price risk, but gaps remain possible.

A missing, repeated or wrong-interval candle throws without changing state;
do not invent fill information across missing history. When a protective
liquidation is needed independently of completed-candle simulation, call
`closePaperTradeAtQuote` with current same-contract premium, quote time,
observation time and positive freshness limit. It closes all remaining lots
using that observed reference and adverse slip, records PROTECTIVE rather than
pretending to reconstruct the unknown stop/target sequence, and never consults
the halt. Already closed trades are idempotent. No function sends broker
orders.

## Daily risk ledger and integration sequence

Daily state contains realized P&L, a list of open positions with unrealized P&L
and reserved risk/cash, count of approved entries, consecutive **fully
closed** net losses, cooldown, kill switch, and seen trade IDs. Aggregate
exposure is returned by `dailyExposure`.

IST is UTC+05:30, no DST. At midnight IST (first supplied timestamp on a new
date), day counters, realized daily P&L, streak and cooldown reset. Open
positions, their reservations/cumulative realized totals, duplicate IDs and
the manual halt persist; new entries are withheld if old positions remain
unreconciled. A prior-day position may still be closed; the cumulative P&L
delta accrues to the current date. Regular weekday entry window defaults to
09:15 inclusive / 15:30 exclusive IST and is configurable. No exchange
holiday calendar or special sessions are built in. The integrator must honor
the verified session schedule separately.

`reservePaperEntry`:

- Reject halt, outside-session, duplicate ID, unresolved prior-day positions
  and cooldown. IDs must be stable per strategy+signal+contract+session; do
  not generate a fresh random ID on a retry. Different IDs represent
  distinct opportunities; the engine does not infer duplicate market signals.
- Daily loss veto uses realized losses plus negative per-position unrealized
  P&L (unrealized gains never offset losses for this veto). Phase 1 uses
  realized net losses and reserved open stop risk for actual sizing; marks
  are not subtracted a second time.
- Reuse Phase 1 exactly: remaining daily = daily limit - max(0,-realized) -
  reserved risk. Per-trade capital budget = floor(capital _ riskBps /10000).
  Risk for L lots = L _ U _ (E - S + 2 _ slip) + fees; cash = L _ U _
  (E + slip) + fees. Choose the largest permissible whole lots (not
  greater than request.maxLots) constrained by daily/risk/cash budgets,
  daily trade count and consecutive loss cap. Phase 1 prioritizes risk
  budget over cash if both fail. Quote freshness/future and invalid input
  checks still apply.
- Available cash passed to Phase 1 is max(0, cashBeforeReservationsPaise -
  sum(reserved cash)). The application supplies its current reconciled
  paper-cash envelope BEFORE the ledger's own reservations; do not supply
  already-reserved net free cash or double-net fees/proceeds.
- The successful return includes a new state with risk/cash reserved and
  trade count incremented. A random, stale or concurrently computed state
  must not be committed over a newer state.

Illustrative integration sequence (not a change to application files):

1. Validate premium identity/freshness, strategy signal close, current
   confirmed option data and session cutoff. Obtain `initialStop` using
   only completed premiums; if denied, no new entry.
2. Call `reservePaperEntry(previous, request, limits)` with that stop.
   A denial is a new-entry veto only; retain the returned rollover state.
3. If approved, construct `openPaperTrade` with exactly the same entry
   reference, contract, time, stop, units, slippage and fees. Use returned
   lots; clamp configured T1 partial lots to at most approved lots minus
   one (zero for one lot). Use the absolute session cutoff. Treat the
   authorization as provisional until construction succeeds. Atomically
   persist the new ledger and paper position together or discard the
   provisional reservation on construction failure.
4. Immediately sync initial `tradeExposure(trade)` through
   `updateRiskPosition` revision 1 (paid fees, post-open cash/risk). Then
   on each completed premium candle, advance the trade and sync its total
   exposure at the next revision, atomically with paper trade state.
   This API accepts cumulative per-trade realized amounts, not incremental
   fills; it derives delta against prior state, including across IST date
   changes. Revisions must increment exactly once and timestamps be
   monotonic. Unknown, duplicated, or out-of-order updates fail without
   applying state. Lots/reserved cash/risk cannot increase; closure releases
   all exposure. Do not pass an arbitrary external exposure; derive it
   from the corresponding trade's `tradeExposure`.
5. A fully closed negative net increments streak and starts a cooldown
   until close time + configured seconds. Nonnegative closure resets
   streak (including zero). Equal to a cap rejects entries; equal to the
   cooldown expiry permits entry if other checks pass.
6. `setRiskHalt(state,true,nowSec)` disables new entries until explicitly
   cleared. The switch is not an instruction to liquidate and does not
   interfere with protective/timed exits or daily update. Never route
   exits through Phase 1. The application owns serialized transactions,
   persistence, reconciliation after data gaps/restart, and operator
   authorization of kill-switch release.

A realized loss or unrealized veto is entry-only, not automatic liquidation.
No reservation guarantees losses will remain within limits; gaps/illiquidity
can exceed modeled loss. This module does not guarantee broker/account state.
Persist state and IDs with trusted schema/version validation; retaining all IDs
over sessions is intentional, and the host may need a durable deduplicated
journal rather than unbounded in-memory retention.

## Analytics and risk-of-ruin assumptions

Supply chronological **closed, net after all fees/slippage** trade results.
Each value is integer paise. Do not treat partial closures as separate
trades. Starting capital must be positive.

- Equity = initial capital + cumulative closed net. Drawdown = peak-to-trough
  equity including starting capital; bps = floor((peak - equity) \* 10000 /
  peak). Report the maximum of each independently. It may exceed 100% if
  modeled equity becomes negative. No intratrade or mark-to-market drawdown.
- Profit factor = total positive net / absolute total negative net. With no
  losses the ratio is undefined (null), including all-zero/no trades.
- Expectancy = mean net; mean win positive, mean loss signed negative; round
  each monetary mean to nearest paise, ties away from zero. Empty means
  null. Zero net breaks a loss streak.
- Trade Sharpe-like ratio = sample mean of per-trade net / fixed starting
  capital divided by its sample standard deviation (Welford, n-1). It is
  dimensionless, zero risk-free rate, nonannualized, no compounding. With
  fewer than two or zero variance, null; it is not daily/annual Sharpe.

`monteCarloRisk` samples observed net trades with replacement using
Mulberry32 (explicit uint32 seed), fixed start capital and absolute ruin
threshold (0 <= threshold < initial capital), configured independent paths
and trades per path. Each path stops updating equity once it first crosses
threshold; it still consumes the full horizon draws to preserve deterministic
path boundaries. Ruin estimate = hit paths / paths. A Wilson 95% interval
reflects **simulation sampling error conditional on this empirical model**;
nearest-rank p05/p50/p95 final equity and p50/p95 drawdown are returned.
No losses/wins are invented. The sample must contain a closed trade; cap at
100,000 paths and 10 million simulated draws to avoid runaway evaluation.

This is an IID fixed-cash bootstrap, not an exchange, strategy, or probability
forecast. It assumes sample representativeness, constant trade-size
distribution, no dependence, no new regimes, no margin calls besides the
configured threshold, and no compounding, adaptive sizing or liquidity
changes. Serial dependence, sample selection, structural changes and tail
events are not captured. Small or biased samples can yield very misleading
ruin probabilities. No genuine trading recommendation follows.

## Offline comparison

`compareRiskVariants` takes one dataset description, a list of opportunity
IDs with a chronologically confirmed signal boundary, identified premium
candles (before and after that time), per-contract historical lot size,
optional absolute session exit, and independent configurable variants. The
standard variants hold the default T2, lot count, costs and hold period fixed
and compare fixed stop/no partial, ATR stop, confirmed swing stop, BE after
T1, fixed trail after T1 and partial booking; they change one rule at a time.
The default stop bounds 100-2000 paise, ATR 14 x 2, swing 3+3 with 10 paise
buffer, and trail 500 paise are unoptimized illustrative research settings;
provide explicit `ResearchVariant[]` for any other parameters/stop methods.
The standard partial variant requires a positive configured partial size to
differ from its fixed baseline.

Variants start at the same boundary if premium data is available; no
alternative signal search, look-ahead parameter fitting, or replacement of
missing bars. Results explicitly distinguish CLOSED, MISSING_ENTRY,
STOP_UNAVAILABLE, INCOMPLETE and INVALID_DATA. Both independently closed
outcomes and the intersection of opportunities closed by every variant are
reported; absent data yields null metrics, not zero-profit fabricated trades.
Use **matchedAnalytics** to compare exit variants; unmatched coverage and
selection must still be examined. Equity metrics sort completed trades by
modeled final exit timestamp, then ID. Independent opportunities may overlap;
this is a trade-level controlled rule comparison, not a capital-constrained
portfolio/equity backtest. Do not interpret results as portfolio performance,
and do not use the same period for selecting and testing configurations.

### Run on a locally permitted CSV

No broker token or network is needed. Use one CSV per instrument with

```text
time,open,high,low,close
```

where time is candle-open Unix seconds, prices are decimal _rupee_ premiums
(with 0-2 fractional digits parsed exactly to paise), all OHLC complete and
increasing without duplicate timestamps. Encode the actual contract ID, lot
size, interval and independently confirmed signal-close epoch in a JSON
manifest. Multiple opportunities may share the same CSV. The manifest fields:

- `dataset`: datasetId, source, licenseOrPermission, classification
  (HISTORICAL_PREMIUM or SYNTHETIC_TEST), permittedForThisUse (explicit true
  only after permission confirmed). The flag is caller attestation, not an
  automatic verification of the license or market authenticity.
- `startingCapitalPaise`: positive initial reference capital.
- `opportunities`: array of {id, contractId, signalCloseSec, unitsPerLot,
  durationSec, csvPath, exitBySec?}. csvPath is relative to manifest directory
  (or absolute). Use timestamps from actual supplied candles, not inferred
  dates, and verified session cutoff.
- `management`: optional default trade-config overrides (including fees,
  slip, hold and targets). Alternatively `variants`: array of explicit
  ResearchVariant objects. Explicit variants take precedence; lot size is
  always per opportunity.

Run once dependencies are installed:

```bash
node docs/risk/compare.mjs /path/to/permitted-manifest.json > report.json
```

The CLI bundles the pure module to a temporary directory using the existing
esbuild dependency, reads explicit local CSVs only, records SHA-256 of inputs,
prints JSON, and removes the temporary bundle. It does not fetch or upload
data. Do not commit private candles or credentials.

### Historical evidence and limitation

At the Phase 2 starting commit `df19eeb`,
`docs/nifty-premium-jan2025.csv` contains trade-by-trade **derived results**,
not minute-level OHLC per premium contract. The README attributes the raw
third-party dataset to bsakash137's India Index & Options 1-minute OHLC under
CC BY-NC 4.0 and states the results were not independently exchange-verified.
Other tracked CSVs are also aggregate/trade logs, not the candle path needed
for a counterfactual stop/trailing comparison. No permission for business use
of those third-party raw candles was established here. They were not
downloaded, converted from trade logs into pseudo-candles, or used to claim
an alternative exit would have performed better. No new historical metrics
are reported. Run the CLI on entitled option-premium exports or data for
which applicable rights are verified. Tests and the CLI smoke test use
explicitly labeled synthetic fixtures to verify math/timing only.

## Background verification

```bash
npm run typecheck
npm run lint
npm test -- --maxWorkers=3 --minWorkers=1
```

Use `npm test -- tests/risk --maxWorkers=3 --minWorkers=1` for the focused
Phase 2 suites. No app windows, broker logins, desktop tests or live orders
are required. Full-app integration, exchange data validation and trading
acceptance remain with the integration owner.
