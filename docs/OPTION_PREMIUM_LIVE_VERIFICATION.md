# Option premium live verification

## 19 December 2026

**Initial live verification passed.** The 12–18 December NIFTY 50 replay had five complete 5m sessions and 33 index setups. The first authenticated run lacked premiums for 11 expired setups. After the fix, both expired CE and PE probes returned HTTP 200 and 375 valid one-minute bars each. The baseline replay resolved 32 trades, all independently checked against OHLC. The remaining setup had a nonpositive stop and was correctly classified as no entry. No setups lacked data. Longer ranges were enabled separately.

The next live run isolated the cause. GET /market/instruments/expired/contracts returned HTTP 200 in 257 ms with no lot_size on any of 466 rows. GET /market/instruments/expired/search also returned HTTP 200 in 246 ms with lot_size absent on all 100 first-page rows. Requiring the field during discovery blocked the entire expiry before the premium calls. The absence of security_id on expired options is expected. The two expired premium probes were untested.

For expired NIFTY 50 rows with an omitted lot, the service now reads public NSE derivatives bhavcopy metadata without broker headers. It requires the same expiry, underlying, strike and side and a positive integer NewBrdLotQty. An unmatched ATM leg cannot shift to another strike. Missing archives, conflicts and duplicate identities fail closed. The service still uses the INDstocks trading symbol and premium candles. No NSE prices are used. Current contracts and other indices still require the broker lot.

The [15 December NSE archive](https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_20261215_F_0000.csv.zip) contained 236 NIFTY options for that expiry. The live parser confirmed 65 units on all five expected pairs for the 11 setups. The [14 December file](https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_20261214_F_0000.csv.zip) independently confirmed the three pairs needed for that day. The subsequent authenticated replay matched all 11 affected setups, including the no-entry decision.

The shared service now identifies failed fields and counts or identity conflicts. For a success envelope with unusable rows it can independently query [expired search](https://api-docs.indstocks.com/contracts/) for the same expiry. It checks every page, requires the complete count and validates identities and lot sizes before using any returned symbol. No current contract is substituted. A broker rejection or timeout does not switch routes. Both discovery routes were reached in the second run.

## Read-only checks

| Probe | GET path | Live result |
| --- | --- | --- |
| Session | /user/profile | HTTP 200 |
| NIFTY index | /market/historical/5minute with NIDX ID from master | HTTP 200 |
| Upcoming dates | /market/instruments/expiries | HTTP 200 |
| Current options | /market/instruments/search with OPTIDX, paginated | HTTP 200 |
| Current premium | /market/historical/1minute with NFO security ID | HTTP 200 |
| Past dates | /market/instruments/expired/expiries | HTTP 200 |
| Past options | /market/instruments/expired/contracts with OPTIDX | HTTP 200, 236 exact NSE matches |
| Expired premium | /market/historical/expired/1minute with returned symbol and NFO | HTTP 200, CE and PE |

Connect or select Test Historical API in Option Premium Backtest. The scanner owns the in-memory session. The profile check reads only verification and onboarding information into status, and runs again before replay. A failed lookup leaves its dependent checks unchecked. The two expiry branches run independently. The diagnostic uses the latest completed weekday for current instruments and the last expired contract's expiry day for its premium. Holidays or absent trades can leave an empty series even on HTTP 200.

[Authentication](https://api-docs.indstocks.com/Users/) specifies the raw token in Authorization. [Contract discovery](https://api-docs.indstocks.com/contracts/) uses DERIVATIVE. Replay checks the returned symbol against underlying, expiry, strike and CE or PE, and requires verified historical lot metadata. [History](https://api-docs.indstocks.com/historicalData/) uses NFO for NSE and BFO for BSE, with the segment in the current code prefix or a separate expired query parameter. The NIFTY probe exercises NSE only. Start and exclusive end are milliseconds, with candle opens normalized to seconds on the IST trading grid.

## Confirmed fixes and limits

- Preserve the failing path and HTTP status, distinguish local throttling, and classify [broker errors](https://api-docs.indstocks.com/errors/) without forwarding raw responses. A generic TokenException cannot distinguish expiration, revocation and invalid input. An unexplained 401 or 403 remains undetermined.
- Report omitted instrument series separately from gaps at entry. Never substitute spot prices. The trade table includes normalized one-minute entry and outcome OHLC for direct comparison.
- Require a verified scanner session before premium replay. Disconnect clears diagnostic state.

## Verification scope

The background runner uses INDmoney candles only, with NSE lot metadata when required. See [background verification](BACKGROUND_PREMIUM_VERIFICATION.md) for the test results, replay settings and limitations.
