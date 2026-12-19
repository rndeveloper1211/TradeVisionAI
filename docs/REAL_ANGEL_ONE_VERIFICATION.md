# Real Angel One Windows chart verification

The deterministic `test:desktop` command intentionally uses isolated offline fixtures. It is **not** real broker validation. A CDP timeout in that harness does not establish a broker integration failure. It is unchanged by this feature.

On the Windows development checkout, close all TradeVision AI windows normally first (do not log out) and run:

```powershell
corepack yarn test:angel-one
```

This builds and launches the normal Angel One chart with the explicit real verification flag, using the existing normal browser partition. If the broker requires sign-in, do it yourself. Keep the window visible and select a supported regular spot index chart (NIFTY 50 recommended) on 1m or 5m; the runner waits up to three minutes for readiness. It automatically navigates to a seven-calendar-day range ending on the latest completed regular weekday and runs the tests. Do not switch charts or open overlays during verification. It prints a sanitized JSON report after `REAL_ANGEL_ONE_VERIFICATION`, closes the verification window and returns status 0 (PASS), 2 (PARTIAL), or 1 (FAIL).

The report contains instrument, timeframe, requested range, per-session coverage, five toolbar strategy performance rows, native drawing verification, target/SL label verification and temporary drawing cleanup. It compares actual closed chart-export OHLC to the independent Angel One datafeed, only accepting complete and matching sessions. It does not infer a holiday from missing candles. Partial coverage or absent target/SL setups does not count as a complete pass. The historical strategy simulation assumptions remain those in TOOLBAR_STRATEGY_BACKTEST.md. The drawing check samples a matched session and, if available, target/stop labels from other matched dates. Shapes are temporary and use a dedicated owner and disabled-save native geometry; the user's manual shapes are not touched.

Security and boundaries:

- No remote debugging/CDP server, credential access, token logging, login/OTP automation, order placement, or scanner/daily-prescription calls from this verification path.
- The app uses its existing normal browser session; the broker may still require reauthentication. The synthetic launch mode is explicitly excluded and standard startup is unchanged.
- Login, order and payment screens are not acceptable verification targets. Readiness may fail if the browser is hidden, blocked or chart APIs are unavailable.
- This proves only the sampled Angel One chart/history, strategy calculation and native chart geometry. It does not prove INDmoney REST/WS, Hybrid cross-broker reconciliation, live market selection/alerts, Windows offline desktop test suite, strategy profitability or visual rendering across every display/timeframe.
- The report is written to the terminal, not persistent credential files. Only share the JSON result; do not share tokens, account information or screenshots containing private information.

Automated tests use mocked chart data to validate the launcher guard, IST range, missing/mismatched sessions, target and stop geometry, and cleanup; no real authenticated broker session is available in the cloud execution environment. Run the command locally and inspect the actual report before reporting real-broker validation completed.

Final local automated validation: 612/612 tests (49 files), typecheck, lint, production build, and whitespace check passed. The build emits a bundle-size warning. The actual Windows authenticated run is pending; the mock tests are not its substitute.
