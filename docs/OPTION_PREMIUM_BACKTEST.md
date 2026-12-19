# Index and option premium paper backtests

## Using the report page

- **Index points** retains the selected Angel One spot strategy signals and native chart outcome markings. The strategy's original stop is retained, and the backtest target uses the configured reward/risk ratio. This is index performance, not an options profit estimate.
- **Option premium** uses the same verified, closed spot-bar signals, then selects the nearest historically valid listed expiry and the nearest listed strike to the spot confirmation close (ties choose the higher strike). Bullish signals buy CE and bearish signals buy PE. It never substitutes today's instrument ID for an expired contract. Premium prices are not plotted on a spot price axis.
- Backtest risk settings are saved locally: default R:R 1:2, premium stop distance 10 points, 1 lot, zero modeled fees and zero modeled slippage. All are editable. Lot quantities are derived from the contract's broker-reported lot size. These are paper model choices, not position-size recommendations. No live strategy parameters or order functions are changed.
- In option mode, connect INDstocks through the existing in-memory token flow, open a supported 1m/5m spot chart and run the selected dates and strategies. Verify date and contract coverage before interpreting results.

## Provider data and replay

Only read-only INDstocks endpoints are used, through the existing throttled market transport:

- `GET /market/instruments/expired/expiries`, `GET /market/instruments/expired/contracts` for past expiries and exact broker trading symbols.
- `GET /market/historical/expired/1minute` for expired contract candles (symbol-based batches of at most 50 and one session per query).
- `GET /market/instruments/expiries`, `GET /market/instruments/search`, and `GET /market/historical/1minute` for broker-confirmed still-listed contracts.
  See [INDstocks API documentation](https://api-docs.indstocks.com/).

The entry is modeled at the exact minute open after the underlying confirmation, with configured entry slippage. Stop/target are computed in premium points. Settlement uses subsequent closed option minutes, open-price gaps, first hit, strategy cutoff and session close; if both stop and target are touched in one minute and the sequence is unknown, the outcome is ambiguous. Missing entry or intervening candles, wrong contract identity, access failure and incomplete spot sessions do not produce fabricated prices or wins. An invalid stop below the valid premium price range produces no entry. Repeated contract/day requests are deduplicated. Authentication changes invalidate the run.

The report page and TXT/CSV exports separate index points from option premium points and modeled net INR. Premium reports include expiry, strike, side, contract, quantity, entry, stop, target, outcome, actual modeled exit, and coverage/reason. Win rate for premium uses resolved trades after configured costs; ambiguous or unavailable trades are excluded. Planned risk is stop distance times quantity, not a guaranteed maximum loss (fees, slippage and gaps can change outcomes).

## Limitations and verification

- Underlying history must still pass the existing Angel One chart/history reconciliation and completed-session checks. Selecting a longer range does not guarantee full coverage; missing/holiday/mismatched sessions remain reported. Broker retention, entitlements and available contracts can further reduce premium coverage.
- OHLC replay cannot establish intraminute order or real execution. Fees/slippage are user-configured approximations, expire-day quirks or liquidity/fill restrictions are not a fill simulator. Individual setups are evaluated independently, not as a capital-constrained portfolio.
- Tests use deterministic candle fixtures and mocked HTTP responses only, with instrument/expiry and missing-data regression coverage. Authenticated INDstocks expired/current historical requests and Windows Electron/Angel One rendering still need a real local run. No API credentials are fetched or stored by this feature, and no order is placed.

Validation: typecheck PASS; lint PASS; all 676 tests in 53 files PASS (13 additional regression tests); production build PASS with the existing non-blocking bundle size warning. Windows broker runtime remains pending.
