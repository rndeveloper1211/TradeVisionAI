# Strategy Lab integration

## Market review

Open **Strategy lab · 10 rules**, choose one or more strategies and scan or replay. Each instrument has its own regime and selection history. Live review advances on observations. A gap in observations resets regime hysteresis as defined by Phase 3. Replay reconstructs skipped primary closes in the current IST session. The first visible live observation can therefore differ from a full replay.

The summary shows ADX, direction, volatility, regime eligibility, at most one selected spot reference and its heuristic quality score. Expand the ranking for timeframe readiness and reasons. Raw strategy rows and chart drawings still represent unfiltered research references. A score is not a win probability. This panel cannot place an order or authorize a paper fill.

Only completed inputs may contribute. The default maximum lag is 30 seconds after the primary candle close. A later scan can show NO TRADE until the next boundary. A primary chart without one-minute data cannot supply missing lower frames. A discrepancy between chart and minute OHLC withholds the recommendation. Spot volume has no verified traded-instrument provenance in this integration. VWAP candidates remain unavailable to the selector.

## Option validation

Use **Option validation · Walk-forward** in the same panel. Choose an authorized local JSON file, review costs and chronological splits, then select **Run validation**. Work runs in a cancellable worker. Changing settings or selected strategies invalidates the report. A spot CSV alone cannot establish option returns.

Supply a UTF-8 [OptimizationDataset](../src/shared/strategy-optimization/types.ts) of at most 64 MiB and 500 completed sessions. The [import schema](../src/shared/research/validation.ts) specifies all required fields.

- Use one of the six index names exactly for instrumentId. Set reliableSpotVolume to false. Supply provenance with datasetId, source, licenseOrPermission, permittedForThisUse true and classification HISTORICAL_PREMIUM or SYNTHETIC_TEST. Declaration of permission and authenticity is the data supplier's responsibility.
- Supply an ordered exchange calendar in sessions. Include an empty spot array for missing sessions. Each openSec is 09:15 IST in Unix seconds. A complete session contains 375 one-minute spot candles with time, open, high, low and close in index points. No holiday calendar is inferred beyond the engine's weekday checks.
- Each mappings item identifies a signal with confirmedSec and side (1 for CE, -1 for PE). Include knownSec no later than confirmation, instrumentId, contractId, optionSide, expirySec, historical unitsPerLot and candles. A mapping must use the contract actually available at that time.
- Each premium candle has kind OPTION_PREMIUM, matching contractId, openSec, durationSec 60, openPaise, highPaise, lowPaise and closePaise. Include continuous history for stop warm-up and through the exit. All monetary fields in the tape are integer paise. See the [synthetic integration test](../tests/phase-integration.test.ts) for the shape.

The default split requires at least 22 sessions including warm-up, training, two embargo gaps, test and final holdout. Each selected strategy competes with fixed, ATR and swing stops. The selection objective is training net less maximum drawdown, subject to minimum trades and nonnegative net. Unavailable sessions disqualify a candidate. Folds with no winner stay flat. If no folds select a candidate the panel withholds out-of-sample metrics. Repeated tuning on the same holdout invalidates its independence.

The simulation uses one lot, 15 minutes maximum hold and a full exit at T2. T1 is a marker. Stop distance bounds are 1–20 premium points. The app sets distanceBasis to FILL for stop and target distances, matching managed paper pricing. Existing standalone comparison callers default to QUOTE for reproducibility. Stress costs add the configured fees and slippage again, with a one-paisa minimum increase each. The Wilson interval describes observed wins and ignores serial dependence.

This comparison evaluates the underlying rules separately from the Phase 3 selection filter and daily sizing ledger. It does not establish the performance of an automated portfolio. No historical tape is bundled and no real-data return is assumed.
