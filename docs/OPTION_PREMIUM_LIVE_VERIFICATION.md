# Option premium live verification

## 19 December 2026

**Live verification pending.** The previous run, as reported by the operator, had five verified NIFTY sessions and 33 setups, all missing premiums. It did not record a route, HTTP status or broker error class. The old message was shared by all 401 and 403 responses. The first request in the old replay was expired expiry discovery. The message alone cannot establish that this request failed.

The running Electron instance held the application lock during relaunch. No credentials were extracted. No authenticated HTTP result was available to this investigation. No live outcomes or P&L are inferred from the regression fixtures.

## Read-only checks

| Probe | GET path | Live result |
| --- | --- | --- |
| Session | /user/profile | Unverified |
| NIFTY index | /market/historical/1minute with NIDX ID from scanner | Unverified |
| Upcoming dates | /market/instruments/expiries | Unverified |
| Current options | /market/instruments/search with OPTIDX, paginated | Unverified |
| Current premium | /market/historical/1minute with NFO security ID | Unverified |
| Past dates | /market/instruments/expired/expiries | Unverified |
| Past options | /market/instruments/expired/contracts with OPTIDX | Unverified |
| Expired premium | /market/historical/expired/1minute with returned symbol and NFO | Unverified |

Connect or select Test Historical API in Option Premium Backtest. The scanner owns the in-memory session. The profile check reads only verification and onboarding information into status, and runs again before replay. A failed lookup leaves its dependent checks unchecked. The two expiry branches run independently. The diagnostic uses the latest completed weekday for current instruments and the last expired contract's expiry day for its premium. Holidays or absent trades can leave an empty series even on HTTP 200.

[Authentication](https://api-docs.indstocks.com/Users/) specifies the raw token in Authorization. [Contract discovery](https://api-docs.indstocks.com/contracts/) uses DERIVATIVE. Replay checks the returned symbol against underlying, expiry, strike and CE or PE, and uses each row's lot size. [History](https://api-docs.indstocks.com/historicalData/) uses NFO for NSE and BFO for BSE, with the segment in the current code prefix or a separate expired query parameter. The NIFTY probe exercises NSE only. Start and exclusive end are milliseconds, with candle opens normalized to seconds on the IST trading grid.

## Confirmed fixes and limits

- Preserve the failing path and HTTP status, distinguish local throttling, and classify [broker errors](https://api-docs.indstocks.com/errors/) without forwarding raw responses. A generic TokenException cannot distinguish expiration, revocation and invalid input. An unexplained 401 or 403 remains undetermined.
- Report omitted instrument series separately from gaps at entry. Never substitute spot prices. The trade table includes normalized one-minute entry and outcome OHLC for direct comparison.
- Require a verified scanner session before premium replay. Disconnect clears diagnostic state.

## Paper replay awaiting authentication

Use Angel One NIFTY 50 on 5m, 12–18 December 2026 inclusive, all five strategies, 10 premium points of stop distance, 20 points of target distance and one historical lot. Record applicable slippage and fees. For each sample compare the returned symbol, expiry, strike, direction, quantity, confirmation-minute open and first stop or target crossing against one-minute data. Check both levels within the same candle for ambiguity. Reconcile net points and INR after costs and report unavailable rows by session. No sample or coverage count has been independently verified.

## Local checks

Typecheck, lint, test and build passed. The suite includes 676 existing tests and two new offline regression tests covering sanitized classification and independent discovery. Vite reported a large bundle warning.
