# Background INDmoney verification

## 19 December 2026

**Profile authentication failed.** Two subsequent live GET /user/profile requests returned HTTP 401 with TokenException in 171 ms and 184 ms. Each run skipped the remaining 15 checks. The broker rejected authentication before any historical option request. No evidence of an option permission restriction was obtained. The [broker error guide](https://api-docs.indstocks.com/errors/) groups invalid, expired and revoked credentials under this exception.

The scanner snapshot's connected flag indicates a nonempty in-memory token. The backtest requires a verified profile. After a profile TokenException, the runner now checks a JWT expiry field locally when available. This unverified hint cannot establish identity or grant access. Tokens and claims are excluded from diagnostic output. Generate the latest access token using the [dashboard instructions](https://api-docs.indstocks.com/Users/) and enter it only at the masked prompt.

### Earlier transport checks

Two local attempts stopped at GET /user/profile after 17 ms each, with no HTTP status recorded. The remaining 15 rows in each report were untested. Neither attempt demonstrates a token rejection or an option permission issue. The previous error handler discarded underlying transport errors, so those two runs cannot distinguish header encoding, DNS, TLS or other failures.

A separate credential-free probe through Node and then the runner received HTTP 400 from /user/profile. This establishes reachability at probe time only. An offline fixture verified the PowerShell pipe byte transfer. A subsequent masked input attempt triggered the input-format warning. This identifies a paste issue for that attempt only. The launcher now uses a byte pipe independent of console encoding. It trims outer whitespace and normalizes wrapping only for a single compact JWT. Unexpected non-ASCII characters and ambiguous internal spaces are rejected. It prints the first failed route and sanitized reason. Network errors expose only approved codes. Retry through the masked prompt to capture a new authenticated result.

An offline smoke run produced all nine output files without network access. No index candles, option fills, P&L or long-range coverage have been established. The old generic rejection did not identify the failing route. Only a new authenticated response can establish the current failure. The original failure cannot be reconstructed from that message alone.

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

Typecheck, lint, 686 tests across 55 files and build passed. Eight background tests cover rejected-profile expiry hints, paste formatting, transport diagnostics, header safety, risk variants, overlap handling, OHLC and lot reconciliation, and offline network isolation. Vite emitted a large chunk warning. These checks do not establish live connectivity. No new broker protocol bug was confirmed. The runner reuses the production expiry and contract validators.
