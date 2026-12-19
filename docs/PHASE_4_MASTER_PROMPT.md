# TradeVision AI | Phase 4 master prompt for Codex

You are the implementation engineer for the **Advanced Trading Strategy Engine** in rndeveloper1211/TradeVisionAI. Work only on Phase 4 under the revised roadmap. Deliver inspectable TypeScript, tests and documentation. All outputs are for research and paper simulation. Do not place orders, launch Electron or open any visible window.

## 1. Verify the handoff before implementation

- The integrated reference is origin/feature/strategy-engine at 07a704eb980225d8bd78233505a093c085e951fd. It includes Phase 3 c86666b, a previous project milestone called Phase 4 for offline optimization a145d20, and Phase 4.1 hardening c9bf304. Preserve all three. The old optimization milestone does not complete this assignment.
- Check git status, the remote head and ancestry. Read repository instructions and the current source. Inspect any newer commits and record the exact approved base. Never use a stale local branch, reset someone else's edits, force-push, or change main. Use an isolated worktree if the shared checkout is in use.
- The integrated snapshot previously passed 484 tests in 36 files including 64 market-intelligence tests. Reproduce the baseline. Check the independent Phase 3 reviewer verdict and matching SHA. If unavailable or changes were requested, perform only read-only review and baseline checks, report the exact unresolved gate and request the missing verdict or fixes. Do not self-approve. Start development only after Phase 3 acceptance, with any approved deferrals explicitly recorded.
- Create feature/advanced-strategy-engine from the approved integrated head. If the branch already exists, inspect and resume it safely. Commit and push exclusively to this feature branch. Do not merge into main or the integration branch. Preserve an isolated reviewable diff.

## 2. Scope and ownership

Read src/shared/research/{engine,config,model,indicators,breakouts,trend,structure,vwap,smc,intelligence,performance,validation}.ts, src/shared/market-intelligence/{types,selection,regime,breakout,timeframes}.ts, src/shared/strategy-optimization and their tests. Inspect docs/STRATEGY_LAB.md, docs/RESEARCH_INTEGRATION.md and docs/system-hardening/README.md.

All ten strategy names already exist. First produce a concise gap matrix with existing behavior, required behavior, reuse decision and proposed tests per strategy. Reuse the current catalog, settings validation, indicator math, market selector and causal replay path. Preserve exact public names, strategy IDs, sides, units and exported contracts. Keep one independently versioned implementation per rule, sharing common utilities. Increment versions for changed behavior, record migration notes and make new parameters backward-compatible with saved settings. Preserve historical reproducibility with pinned versions or explicit migration errors. Never silently change the meaning of old results.

Keep changes in src/shared/research, tests and docs/advanced-strategy-engine. Make narrowly scoped additive changes to shared market-intelligence contracts or evidence validation when required, with compatibility tests. Keep changes to risk, broker, Electron, renderer, order routing, premium fills, optimization objectives and legacy chart overlays out of scope. Preserve Morning Scalp, existing standalone FVG drawings, Big Bar EMA crossover mode, manual CE/PE controls and existing paper positions. Do not build the separate Phase 5 confirmation engine, options selection, ML or dashboard redesign. Consume existing timeframe services where a strategy already requires them. No new external API dependency.

## 3. Common strategy contract

Use strict TypeScript. Use pure transitions with explicit state or isolated per-stream factories. No shared mutable trade state, hidden system time, random production values or network calls. Use the same decision logic for verified live inputs, CSV replay and backtests. Preserve the raw-reference API and clearly distinguish a detected candidate, confirmed reference, market-approved reference and simulated execution. A reference can never authorize an order.

- Support NIFTY 50, BANK NIFTY, FINNIFTY, MIDCPNIFTY, SENSEX and BANKEX, independently or as a selected set. Key state by instrument, source, session, timeframe, strategy version and settings. Reset pending intraday setups on session change. Carry only explicitly valid indicator history and prior-session levels.
- Unix seconds for timestamps, IST for session boundaries. A candle covers [openSec, openSec + durationSec). Use only bars closed and available by the decision time. Record exchange time and receipt time if supplied. Never invent receipt timestamps. Aggregate from complete, contiguous constituents aligned to 09:15 IST. Never split a larger candle to create smaller ones.
- Default setup timeframe 5m, confirmation 1m or 3m, higher 15m. Default entry window 09:15–11:00 IST. Use completed regular sessions for context. Honour the configured market calendar. Missing expected sessions, stale or contradictory bars, invalid timestamps, duplicates with conflicting prices, incomplete OHLC, unverified symbol mappings and inadequate history must fail closed. Distinguish insufficient data from a valid scan with no setup. Do not silently replace yesterday with the visible chart range.
- Use the actual configured freshness limits, including Phase 3 decision lag. Missing data may recover within that window. Never mutate a sealed decision. Pending follow-through must preserve its original trigger, expire deterministically and use the later confirmation price. Prevent duplicate emission on repeated polls.
- Each setup must expose or preserve an auditable record of strategy/version, configuration identity, instrument and timeframe, side, detection and confirmation times, earliest eligible execution time, entry reference, stop, targets, R multiple, known level timestamps, supporting candles, expiry, invalidation, data quality, regime compatibility and reason codes. Keep detailed diagnostics separate from legacy IPC fields when necessary. Strip any simulated execution before market selection.
- Default reference is the completed confirmation close E. For side d = +1 long or −1 short, risk R = d × (E − stop). Require positive finite R and positive prices. Default target = E + d × 2R. For a structural target T, require d × (T − E) / R ≥ 1.5. Apply configured minimum R again at a simulated fill. Account for partial exits explicitly if used. Do not move targets after confirmation to rescue invalid trades.
- Earliest simulated execution is the next eligible observed open or quote after confirmation and receipt. Never fill at an already-known confirmation close. Preserve the existing distinction between replay and strictly later live execution. Missing entry or exit quotes produce incomplete coverage. Simulate stop, target, time exit and session cutoff using existing conservative gap and same-bar ambiguity rules. Mark ambiguous fills. Never assume a favorable intrabar path. Keep index points separate from premium points, rupees and integer paise. Existing risk controls retain final authority.
- Unless specified, pending entries expire after one eligible execution interval or the configured entry cutoff, whichever comes first. Do not expire protective exits with the entry window. Document expiry boundaries, invalidation priority, stop and target handling per strategy. Label any added default as a research choice.

## 4. Mathematical conventions

All numeric values below are configurable research defaults. Validate ranges and relationships at configuration load. Reuse existing formulas where equivalent and test numerical parity. Document indexing, initialization, units, inclusive boundaries and zero-denominator behavior.

- Range = H − L. Body ratio = |C − O| / range. A zero range cannot qualify. Upper wick = H − max(O,C). Lower wick = min(O,C) − L. Require a strict close through a level unless a rule explicitly permits touching.
- TR(t) = max(H−L, |H−prior close|, |L−prior close|). Wilder smoothing seeds with the first n valid observations, then (previous × (n−1) + current) / n. Default ATR period 14. Use ATR through t−1 for setup candle t, including range filters, tolerances and buffers. An insufficient or nonpositive denominator blocks the dependent signal.
- EMA(n) seeds with the SMA of n completed closes, then uses alpha = 2/(n+1). A rising EMA exceeds its preceding value. Falling is the inverse. Compute reference ranges without the tested breakout candle.
- For ADX(14), up = H(t) − H(t−1), down = L(t−1) − L(t). Positive DM equals up only when up > down and up > 0. Negative DM mirrors it. DI± = 100 × Wilder(DM±) / Wilder(TR). DX = 100 × |DI+ − DI−| / (DI+ + DI−). ADX = Wilder(DX). Explicitly document flat-market zero cases and warm-up.
- Bollinger middle = SMA20, bands = middle ± 2 population standard deviations of closes. Bandwidth = (upper − lower) / middle. Require a positive middle. Use the nearest-rank 20th percentile of the preceding 100 valid widths, excluding the tested width.
- Typical price P = (H+L+C)/3. VWAP = sum(VP)/sum(V). Weighted standard deviation = sqrt(sum(V × (P−VWAP)^2)/sum(V)). Reset at the session open. Use numerically stable accumulation. Require reliable traded volume on the same instrument as the tested prices. A numeric volume column alone does not prove provenance. Never attach futures volume to spot OHLC. Leave unsupported VWAP signals unavailable. A separate traded-instrument input needs explicit identity and verified provenance.
- A strength-3 pivot at i is available only at the close of i+3, after comparison with three completed bars on each side. Define a deterministic tie rule. Track pivot time and knowledge time separately. Higher highs plus higher lows indicate bullish structure, lower highs plus lower lows indicate bearish structure. Equal-level tolerance = 0.15 ATR. Never backdate a signal to the pivot.

## 5. Strategy specifications

Implement and test both directions. Mirror comparisons and buffered stops for shorts. The directional stop buffer is 0.10 × prior ATR beyond the specified extreme when a buffer is required. Keep the common execution and exit rules unless explicitly overridden. Treat priority as the order of development and evaluation. Never use priority to bypass eligibility or manufacture a signal.

### Priority 1

**15 Minute ORB + Retest**

Freeze the high and low of the complete 09:15–09:30 range at 09:30. Require a subsequent first close above the high or below the low. Within five setup candles after breakout, require an intersection with the level ±0.15 ATR and then a distinct directional candle closing beyond the level. Track the adverse extreme of the retest. Invalidate a failed reclaim, excessive adverse close or expired window. Entry at confirmation reference, stop beyond retest extreme with buffer, target 2R. Keep direct breakout off by default as a separate variant with a documented breakout-bar stop. Never count the breakout candle as its own retest.

**VWAP Trend Pullback**

Require a prior close on the trend side of session VWAP and EMA20 moving in that direction. A pullback intersects VWAP ±0.20 ATR and rejects with a directional close back on the trend side. Require the next completed directional candle to close beyond the rejection extreme with the EMA trend intact. Invalidate on trend failure, stale volume or missed continuation. Stop beyond pullback extreme with buffer, target 2R.

**PDH/PDL Breakout + Retest**

From the complete preceding trading session calculate PDH, PDL and PDC. Classify an open above PDH as a gap-up breakout context and below PDL as a gap-down context. Record opening gap versus PDC separately. The open itself never triggers entry. Require a completed breakout close, subsequent retest within 0.15 ATR and separate directional confirmation within five setup candles. Track gap continuation and failed gaps separately. Stop beyond retest extreme with buffer, target 2R. Reject incomplete prior data, expired retests or a failed breakout.

**Volatility Compression Breakout**

Require at least five consecutive widths strictly below their own historical 20th-percentile thresholds. Maintain the box high and low over qualifying bars. Test each expansion against the prior box before adding the current bar. Freeze boundaries when compression ends. Require a completed close outside the box with range ≥1.2 prior ATR. Expire after the configured five-bar wait measured from the last compression close. Reject failed expansion or an invalidated box. Default stop at the opposite box boundary, optional configured ATR stop, target 2R. Preserve box start, final known time, boundaries and actual breakout close as distinct evidence.

### Priority 2

**Intraday Momentum Breakout**

EMA20 > EMA50 and close above the previous ten completed highs for bullish setups. Reverse for bearish. Body ratio ≥0.65 and range in [1.2, 3] prior ATR. Confirm at that close. Stop at the adverse breakout extreme or a previously confirmed swing when configured. Reject missing swing, excessive extension and inadequate reward. Target 2R. Expire without chasing a late entry.

**Opening Range Fake Breakout**

Require a complete ORB. A bull trap penetrates the high by ≥0.05 ATR then closes strictly inside the range. A bear trap mirrors it. Reject ambiguous two-sided sweeps. Require a subsequent completed opposite-direction structural break through a level confirmed before the break within five setup candles. Invalidate a renewed breach of the trap extreme. Stop beyond the trap extreme with buffer. T1 is the midpoint and T2 the opposite boundary. Freeze both, reject targets behind entry and apply minimum R to the declared exit plan. Preserve T1 as a marker unless explicit partial booking is supported.

**VWAP Mean Reversion**

Require ADX14 <20, reliable volume and positive weighted dispersion. A touch or cross of VWAP − 2σ sets up a bullish reversal and VWAP + 2σ a bearish reversal. Require a subsequent completed directional rejection returning inside the band. Specify and test a bounded confirmation window. Recheck ADX at confirmation. Freeze the confirmation VWAP as target, place a buffered stop beyond the reversal swing and reject insufficient R, a trend transition or an expired setup.

### Experimental

**Big Bar + EMA 9/15**

Require EMA9 above EMA15 with both rising and a bullish candle, or the bearish mirror. Body ratio ≥0.70 and range in [1.5, 3] prior ATR. A separate close must break the Big Bar extreme within three bars. Reject an adverse extreme breach or extension beyond the configurable default of 1 ATR past the breakout edge. Stop at the opposite Big Bar extreme or a configured confirmed swing. Target 2R. Do not conflate this rule with the premium fresh-crossover strategy or chart drawing heuristics.

**Liquidity Sweep + CHoCH**

Use confirmed swings, equal highs or lows, complete PDH/PDL and available ORB boundaries. A bullish sweep penetrates below a known level by ≥0.05 ATR and closes back above it. Mirror for bearish. Require existing bearish structure and a subsequent close above its relevant confirmed lower high, or bullish structure and close below its higher low. Limit CHoCH to ten setup bars. Reject missing structure, invalidated sweep or expiry. Support an optional bounded retest. Stop beyond sweep extreme with buffer. Target 2R or the next previously confirmed opposing liquidity level if configured and sufficient. Preserve the swept level separately from the CHoCH trigger.

**SMC FVG + Order Block**

Use 15m directional bias, 5m setup, 1m confirmation and confirmed strength-3 swings. Require BOS by a completed close beyond a known swing. A directional displacement has range ≥1.5 prior ATR and body ratio ≥0.70. A bullish three-candle gap has L3 > H1 with zone [H1,L3]. A bearish gap has H3 < L1 with zone [H3,L1]. Minimum size 0.10 ATR. Link the displacement to the gap or order block. Select the last opposite candle within five bars preceding displacement and use its full range. A block becomes actionable only after BOS. An FVG must also await candle 3 completion. Require a later retest of a valid FVG or block and a completed directional 1m confirmation available after the retest. Reject unclear intrabar ordering. Use buffered zone invalidation as the stop and 2R or valid opposing liquidity as the target. Track fresh, mitigated, invalidated and expired zones with event times, default expiry 20 setup bars, deterministic overlap rules and no duplicate entries.

## 6. Integrate with Phase 3 and close the evidence gap

Use defaultStrategyRules, existing eligibility, regime hysteresis, correlation groups, ranking, conflict margins and pending follow-through. Map each strategy to its existing regime policy and document the mapping. Preserve volume, structural and timeframe vetoes. Return NO TRADE with machine-readable reasons for uncertainty, unavailable inputs, failed setup, conflicting signals, inadequate reward, stale observations, duplicate or expired signals. Keep setup quality separate from probability. Do not count correlated evidence twice.

At the integrated baseline, ResearchStream.review calls fromResearchSignal without explicit breakout evidence. deriveResearchBreakout reconstructs four continuation cases. Compression, the opening-range trap and liquidity sweep need explicit supporting evidence. First reproduce the gap through the real adapter. For these cases, pass the actual known level, knownSec, breakoutCloseSec, kind and retest requirement from the originating strategy through typed metadata. Validate against the originating candles and strategy settings. Compression uses CONTINUATION and its actual breakout close. The trap and liquidity sweep use SWEEP_REVERSAL and their sweep close. Preserve the independent confirmation timestamp. Do not synthesize evidence from a final stop or target. Reject stale, unrelated or future levels. Keep VERIFIED_BREAKOUT_CONTEXT_REQUIRED for missing evidence. Never bypass checks to make a positive fixture pass. Preserve compatibility with Phase 4.1 pending rechecks, same-close recovery and sealed decisions.

## 7. Verification and acceptance

1. Add deterministic tests per strategy for bullish and bearish positives, mirrored failures, exact thresholds, one tick outside each boundary, zero range, minimum warm-up, invalidation, last allowed candle, one bar too late, missing inputs, insufficient R and session rollover. Include direct ORB versus retest, gap handling, pivot knowledge time, compression extension, VWAP reset and unreliable volume, and FVG/OB lifecycle.
2. Test repeated scans, reordered or conflicting bars, late recovery within and beyond freshness limits, independent indices, single, subset and all-ten scans, selector ranking, contradictory directions, pending follow-through, duplicate prevention and expired setup rejection. Demonstrate the three evidence paths with missing, valid and tampered contexts. A valid candidate may still lose a legitimate regime or risk gate. Test a suitable regime separately.
3. Run prefix-invariance checks across every strategy. For each decision compare a stream containing only the available prefix with a longer stream evaluated as of the same instant. Mutate future OHLC, timestamps and volume. Previously sealed detection, confirmation, levels, reasons and decisions must stay identical. Compare fills only after their actual observation. Compare sequential processing with replay jumps, restarted sessions and repeated identical inputs.
4. Verify legacy settings, public exports, exact catalog names and strategy versions, optimizer grid compatibility, costs, missing outcome coverage, immutable paper fills and chart behavior. Do not weaken an assertion to manufacture green tests. Classify synthetic fixtures explicitly. If authorized real tapes are unavailable, state that limitation. No invented accuracy, trade sample or profitability claims.
5. Run npm.cmd run typecheck, npm.cmd run lint, npm.cmd test -- --dir tests --maxWorkers=3 --minWorkers=1, npm.cmd run build and git diff --check on Windows. Use npm equivalents on other systems. Run all project tests from tests, excluding unrelated temporary checkout copies. Do not run desktop tests or visible app commands during office hours. Report visual verification as pending.
6. Supply a per-strategy specification and gap matrix, mathematical conventions, state transitions and timing examples, reason-code table, test file references, command results, before/after counts, warnings, compatibility notes, branch and commit SHA. Separate functional correctness from measured trading performance. Report unresolved gaps and any deliberate deviations.
7. Push only the reviewed implementation candidate to feature/advanced-strategy-engine for independent review. Return an independent-review checklist with exact reproduction commands. A different Codex session must review the SHA for future leakage, math, evidence provenance, stale input handling and regressions. Fix findings on this branch and rerun checks. The integration owner handles application integration and regression testing after review. Require explicit phase approval before starting Phase 5. Do not self-approve or merge into main.
