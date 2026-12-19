# Background INDmoney verification

## 19 December 2026

**Initial live verification passed.** The 12–18 December NIFTY 50 replay had five complete 5m sessions and 33 index setups. The first authenticated run lacked premiums for 11 expired setups. After the fix, both expired CE and PE probes returned HTTP 200 and 375 valid one-minute bars each. The baseline replay resolved 32 trades, all independently checked against OHLC. The remaining setup had a nonpositive stop and was correctly classified as no entry. No setups lacked data. Longer ranges were enabled separately.

The next live run isolated the cause. GET /market/instruments/expired/contracts returned HTTP 200 in 257 ms with no lot_size on any of 466 rows. GET /market/instruments/expired/search also returned HTTP 200 in 246 ms with lot_size absent on all 100 first-page rows. Requiring the field during discovery blocked the entire expiry before the premium calls. The absence of security_id on expired options is expected. The two expired premium probes were untested.

For expired NIFTY 50 rows with an omitted lot, the service now reads public NSE derivatives bhavcopy metadata without broker headers. It requires the same expiry, underlying, strike and side and a positive integer NewBrdLotQty. An unmatched ATM leg cannot shift to another strike. Missing archives, conflicts and duplicate identities fail closed. The service still uses the INDstocks trading symbol and premium candles. No NSE prices are used. Current contracts and other indices still require the broker lot.

The [15 December NSE archive](https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_20261215_F_0000.csv.zip) contained 236 NIFTY options for that expiry. The live parser confirmed 65 units on all five expected pairs for the 11 setups. The [14 December file](https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_20261214_F_0000.csv.zip) independently confirmed the three pairs needed for that day. The subsequent authenticated replay matched all 11 affected setups, including the no-entry decision.

The shared service now identifies failed fields and counts or identity conflicts. For a success envelope with unusable rows it can independently query [expired search](https://api-docs.indstocks.com/contracts/) for the same expiry. It checks every page, requires the complete count and validates identities and lot sizes before using any returned symbol. No current contract is substituted. A broker rejection or timeout does not switch routes. The two routes are separate from authentication.

## Extended live replay

All requested windows completed, with **partial** data coverage beyond seven days. Of 2,775 logged checks, 2,741 passed. There were 32 empty index responses across the two intervals on 16 listed holidays and two expired premium request timeouts, on 2 and 11 December. The yearly window covered 19 December 2025 through 18 December 2026. The shorter rolling windows also ended on 18 December. Holiday counts were checked against the [NSE 2026 F&O calendar](https://nsearchives.nseindia.com/content/circulars/FAOP71777.pdf), [January amendment](https://nsearchives.nseindia.com/content/circulars/FAOP72262.pdf) and [2025 calendar](https://nsearchives.nseindia.com/content/circulars/CMTR65587.pdf). Regular weekday sessions only.

| Window | Complete sessions per interval | Resolved 5m / setups | Resolved 1m / setups |
| --- | ---: | ---: | ---: |
| 30 days | 21 | 168 / 173 | 967 / 990 |
| 90 days | 61 | 479 / 488 | 2,792 / 2,819 |
| Six months | 125 | 943 / 962 | 5,288 / 5,341 |
| One year | 245 | 1,953 / 1,989 | 11,093 / 11,248 |

The annual baseline had three missing 5m setups and 14 missing 1m setups. Other unresolved setups were no-entry decisions or ambiguous touches. The same two timeouts affected the shorter overlapping windows. No synthetic fills were used. All resolved baseline trades passed first-touch OHLC verification. An independent annual CSV check found no discrepancies in side, entry timestamp, quantity or net INR. After the live run began, diagnostics were improved to retain timeout causes for cached missing series in future trade exports. The original exports say missing entry candle for these rows. Detailed results remain local.

### Prior profile attempts

**Profile authentication failed initially.** Two subsequent live GET /user/profile requests returned HTTP 401 with TokenException in 171 ms and 184 ms. Each run skipped the remaining 15 checks. The broker rejected authentication before any historical option request. No evidence of an option permission restriction was obtained. The [broker error guide](https://api-docs.indstocks.com/errors/) groups invalid, expired and revoked credentials under this exception.

The scanner snapshot's connected flag indicates a nonempty in-memory token. The backtest requires a verified profile. After a profile TokenException, the runner now checks a JWT expiry field locally when available. This unverified hint cannot establish identity or grant access. Tokens and claims are excluded from diagnostic output. Generate the latest access token using the [dashboard instructions](https://api-docs.indstocks.com/Users/) and enter it only at the masked prompt.

### Earlier transport checks

Two local attempts stopped at GET /user/profile after 17 ms each, with no HTTP status recorded. The remaining 15 rows in each report were untested. Neither attempt demonstrates a token rejection or an option permission issue. The previous error handler discarded underlying transport errors, so those two runs cannot distinguish header encoding, DNS, TLS or other failures.

A separate credential-free probe through Node and then the runner received HTTP 400 from /user/profile. This establishes reachability at probe time only. An offline fixture verified the PowerShell pipe byte transfer. A subsequent masked input attempt triggered the input-format warning. This identifies a paste issue for that attempt only. The launcher now uses a byte pipe independent of console encoding. It trims outer whitespace and normalizes wrapping only for a single compact JWT. Unexpected non-ASCII characters and ambiguous internal spaces are rejected. It prints the first failed route and sanitized reason. Network errors expose only approved codes. Retry through the masked prompt to capture a new authenticated result.

Offline smoke checks verify report generation only.

The existing 38 local backtest CSV headers contained no usable Angel One OHLC export. The runner is INDmoney-only. It does not open an app, read browser state or place orders.

## Run from an existing PowerShell session

```powershell
& 'E:\TradeVisionAI-Phase1\scripts\verify-indmoney.ps1'
```

Enter a fresh raw token only at the masked prompt. The launcher transfers it over a private stdin pipe. It releases the secure string and zeroes its unmanaged buffer. Node clears the input buffer and token reference and exits after testing. JavaScript cannot guarantee immediate erasure of immutable strings. No token is sent in arguments or retained in output. Use `-NetworkCheck` for a credential-free profile reachability probe. Add `-Offline` to check report generation without credentials or HTTP.

Each run writes a timestamped folder under `$HOME\TradeVisionAI-Reports`. The API text and CSV contain route, public instrument query, HTTP status, elapsed milliseconds including local pacing, record and candle counts, and categorized errors. Blank values are unavailable or inapplicable. Empty dependent checks stay untested. A rejected profile prevents dependent API calls. Throttling stops further requests.

## Method and limits

- Check the [profile](https://api-docs.indstocks.com/Users/), index master and all six index histories. Validate NIFTY [expiry lists and contract catalogs](https://api-docs.indstocks.com/contracts/) for current and expired CE and PE. Use the [historical data](https://api-docs.indstocks.com/historicalData/) segment and identifier for each instrument. Report [broker errors](https://api-docs.indstocks.com/errors/) without copying response text.
- Start with 12–18 December 2026 on 5m. Require five complete weekday sessions, resolved premium trades and no missing baseline setups before expanding to the 30-day, 90-day, six-month and one-year presets. Use the toolbar engine on 1m and 5m only. Its settlement function rejects 15m and 30m. Missing weekdays may include exchange holidays.
- Compare index targets at five reward/risk settings using the existing toolbar stops. Premium uses the same signals, the nearest verified strike at confirmation, the broker's lot size and next minute open. Reuse candles by contract, day and interval. Run 25 stop/ratio pairs plus separate sensitivity cases with illustrative INR 40 fees and/or 0.50 points per side. Audit baseline resolved outcomes independently against the normalized OHLC path.
- Strategy and timeframe summaries use the baseline. Risk comparison, trade details and daily results include all configurations. Daily results cover setups only. Session coverage includes missing dates. Premium monetary metrics use INR after modeled costs. Gross profit and loss sum positive and negative outcomes separately. Overlapping trades have no drawdown or loss streak. Results describe independent setups and do not model portfolio capital.

## Local regression

Typecheck, lint, 692 tests across 56 files and build passed. Nine background tests cover cached timeout attribution, rejected-profile expiry hints, paste formatting, transport diagnostics, header safety, risk variants, overlap handling, OHLC and lot reconciliation, and offline network isolation. Vite emitted a large chunk warning. These checks do not establish live connectivity. Three NSE archive tests cover metadata matching, missing lots and strike selection. Two further regression cases cover expired search, rejected responses and duplicate identities. The runner reuses the production expiry and contract validators.
