# Option premium live verification

## 19 December 2026

**Partial live verification.** A new authenticated run returned HTTP 200 for the profile, index master, all six index histories, current and expired expiry lists, current contract search and both current option premium probes. NIFTY 50 had five complete 5m sessions and 33 resolved index setups for 12–18 December. Of these, 22 premium setups on 16–18 December resolved and passed independent OHLC checks. The remaining four setups on 14 December and seven on 15 December required the 15 December expired catalog. Longer ranges were withheld.

GET /market/instruments/expired/contracts returned HTTP 200 with 466 records for that expiry. The local validator rejected the response. The original report did not preserve the exact field or identity failure. Expired CE and PE history remained untested. This is separate from the earlier profile rejections.

The shared service now identifies failed fields and counts or identity conflicts. For a success envelope with unusable rows it can independently query [expired search](https://api-docs.indstocks.com/contracts/) for the same expiry. It checks every page, requires the complete count and validates identities and lot sizes before using any returned symbol. No current contract is substituted. A broker rejection or timeout does not switch routes. The new route still needs an authenticated rerun.

## Read-only checks

| Probe | GET path | Live result |
| --- | --- | --- |
| Session | /user/profile | HTTP 200 |
| NIFTY index | /market/historical/5minute with NIDX ID from master | HTTP 200 |
| Upcoming dates | /market/instruments/expiries | HTTP 200 |
| Current options | /market/instruments/search with OPTIDX, paginated | HTTP 200 |
| Current premium | /market/historical/1minute with NFO security ID | HTTP 200 |
| Past dates | /market/instruments/expired/expiries | HTTP 200 |
| Past options | /market/instruments/expired/contracts with OPTIDX | HTTP 200, catalog rejected |
| Expired premium | /market/historical/expired/1minute with returned symbol and NFO | Not tested |

Connect or select Test Historical API in Option Premium Backtest. The scanner owns the in-memory session. The profile check reads only verification and onboarding information into status, and runs again before replay. A failed lookup leaves its dependent checks unchecked. The two expiry branches run independently. The diagnostic uses the latest completed weekday for current instruments and the last expired contract's expiry day for its premium. Holidays or absent trades can leave an empty series even on HTTP 200.

[Authentication](https://api-docs.indstocks.com/Users/) specifies the raw token in Authorization. [Contract discovery](https://api-docs.indstocks.com/contracts/) uses DERIVATIVE. Replay checks the returned symbol against underlying, expiry, strike and CE or PE, and uses each row's lot size. [History](https://api-docs.indstocks.com/historicalData/) uses NFO for NSE and BFO for BSE, with the segment in the current code prefix or a separate expired query parameter. The NIFTY probe exercises NSE only. Start and exclusive end are milliseconds, with candle opens normalized to seconds on the IST trading grid.

## Confirmed fixes and limits

- Preserve the failing path and HTTP status, distinguish local throttling, and classify [broker errors](https://api-docs.indstocks.com/errors/) without forwarding raw responses. A generic TokenException cannot distinguish expiration, revocation and invalid input. An unexplained 401 or 403 remains undetermined.
- Report omitted instrument series separately from gaps at entry. Never substitute spot prices. The trade table includes normalized one-minute entry and outcome OHLC for direct comparison.
- Require a verified scanner session before premium replay. Disconnect clears diagnostic state.

## Verification scope

The live run used the background runner and INDmoney data only. See [background verification](BACKGROUND_PREMIUM_VERIFICATION.md) for the test results, replay settings and limitations.
