# TradeVision AI

TradeVision AI is a Windows workstation for browsing Indian-market charts, approving chart regions, and taking screenshots locally. Phase 1 provides the browser, scanner, configuration, and interfaces for future analysis. The analysis panel shows **Analysis Engine Not Connected** and unavailable market fields show **N/A**.

## Run in Windows PowerShell

Use Node.js 20.20.0 and Yarn Classic 1.22.22. The project includes a single Yarn Classic lockfile. Corepack can supply Yarn Classic if the `yarn` command is absent:

```powershell
Set-Location E:\TradeVisionAI
$env:COREPACK_HOME = Join-Path $PWD '.tools/corepack'
$env:YARN_CACHE_FOLDER = Join-Path $PWD '.tools/yarn-cache'
$env:electron_config_cache = Join-Path $PWD '.tools/electron'
corepack.cmd yarn install --frozen-lockfile
corepack.cmd yarn build
corepack.cmd yarn start
```

Run the launcher from a normal interactive Windows desktop. In this environment the command sandbox prevented a Chromium subprocess from starting. The desktop launch used Electron's built-in sandbox.

| Script              | Operation                                                            |
| ------------------- | -------------------------------------------------------------------- |
| `yarn dev`          | Build the sources and launch the desktop app                         |
| `yarn start`        | Launch an existing build                                             |
| `yarn typecheck`    | Check strict TypeScript                                              |
| `yarn lint`         | Run ESLint                                                           |
| `yarn test`         | Run the Vitest suite                                                 |
| `yarn format`       | Format the source and documentation                                  |
| `yarn build`        | Bundle Electron main, preload, and both renderer pages               |
| `yarn test:desktop` | Run the synthetic chart desktop suite with a temporary local profile |
| `yarn dist`         | Build an NSIS Windows installer                                      |

The `yarn` commands can be run as `corepack.cmd yarn` on Windows.

## Use the scanner

1. Open **Trading Browser**, then **Open local chart** to use the repeatable fixture or open a site from the shortcuts.
2. Choose **Select Region**. Drag across the chart or enter the rectangle numerically, then click **Approve region**.
3. Choose **Capture Now** to preview a screenshot. **Capture & Analyze** also requests analysis and displays the disconnected engine status.
4. Click **Start Scanner** for Smart Auto or Fixed Interval. The local fixture's **Update chart** button changes the chart on demand. The interval in the bottom row can be changed while the scanner runs.
5. Use **Chart Scanner** to change modes, set IST session hours, enable local history, or configure shortcuts. Leaving the browser workspace invalidates the region because the chart view is detached. Return to the chart and approve the region again.

Broker login is manual. If a site blocks embedded Chromium sign-in, use **Open in Chrome**. The capture gate supports Angel One TradeOne, Groww, Dhan, Zerodha Kite, Upstox, TradingView, and the bundled fixture when the active chart route and plot pass validation. Use **Custom Chart** on another HTTPS chart page to review a recognized TradingView or ChartIQ plot. The page and rectangle must both pass verification before a cropped preview appears in AI Analysis. See [Security](docs/SECURITY.md) for the capture boundary.

## Workspace controls

The app starts maximized and restores the last normal window rectangle when you use the Windows Restore button. It fits that rectangle to the selected monitor's current work area.

Use the workspace mode selector for **Standard**, **Chart Focus**, **Full Screen Chart**, or **Analysis Focus**. The navigation button and AI analysis buttons collapse or restore their respective panes. Drag the divider to resize the analysis panel, or focus it and use the left and right arrow keys. Each split mode remembers its panel width. **F11**, **Ctrl+B**, **Ctrl+Shift+A**, and **Ctrl+0** work when the app controls have focus. The last shortcut removes the active site's zoom override and restores the configured default, initially 85%.

A layout or zoom change clears the selected region and pauses automatic scanning. Use **Select Region** to reapprove the chart, then **Resume**.

To verify Angel One manually, sign in yourself and open the TradeOne chart at `https://www.angelone.in/trade/tradeone/chart`. Wait for **Chart detected**, then click **Select Region**. Draw over the plotted candles, drag the rectangle or its corners to adjust it, and choose **Approve region**. The AI Analysis pane shows the cropped preview. Use **Capture Now** to test a capture before starting the scanner. A login prompt, payment or order dialog, or an uninspectable embedded frame blocks approval.

## Project files

- `src/main` owns Electron windows, tabs, navigation, capture, scanner scheduling, IPC, and persistence.
- `src/preload` exposes a scoped bridge to local UI pages.
- `src/renderer` contains the React workspace, settings, analysis UI, strategy registry, typed theme, and Redux store.
- `src/shared` contains Zod schemas, the broker and strategy catalog, and future engine contracts.
- `resources` contains the deterministic local chart.
- `tests` contains unit and desktop integration suites.
- `docs` contains [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md), [roadmap](docs/DEVELOPMENT_ROADMAP.md), and the [Phase 1 test report](docs/PHASE_1_TEST_REPORT.md).

Pinned dependency versions are listed in [package.json](package.json). The application uses Electron 41.10.7, React 19.1.1, TypeScript 5.8.3, Vite 6.4.1, Redux Toolkit 2.8.2, Tailwind 4.1.8, Zod 3.25.76, Vitest 3.2.6, and Electron Builder 26.18.0.

### Watching closed candles

On an active Angel One TradeOne intraday candlestick chart, choose **Watch candles** to check every five seconds. The toolbar shows the latest closed bar when the chart exposes OHLC data. **Live All** also runs the strategy layers.

For INDmoney, open **INDmoney** and select **Login** on the broker site. **IND live** works independently of browser sign-in. Use **Get API token** to open the [INDstocks access token page](https://indstocks.com/app/api-trading/access-tokens). Enter your NSE or BSE scrip code, select 1, 3, 5 or 15 minutes, paste the API token in the masked field and choose **Start candles**. The app keeps the token in memory during monitoring. **Stop IND live** ends polling.

The IND panel checks the [INDstocks candle API](https://api-docs.indstocks.com/historicalData/) every ten seconds during regular weekday sessions (09:15 to 15:30 IST, with a minute for the final close). Scroll horizontally for the five most recent closed bars, newest first. Times show the close in IST. Data can arrive late. There is no exchange holiday calendar or special session support. This panel displays candle direction and prices only.

## Index Scanner

Open **Index Scanner** in the sidebar. The chart, watchlist and analysis selection are independent. The browser’s separate Chart Scanner still handles image capture. **Follow Active Chart** tracks the dashboard chart only. Closing the dashboard leaves the background service running until you stop it or exit the app.

### Getting data

- In **Index settings**, choose each index and enter its numeric INDstocks history and stream IDs. Save each mapping before changing indices. The app adds NIDX for NSE indices and BIDX for BSE indices. Check the mapping with your provider. The [INDstocks glossary](https://api-docs.indstocks.com/glossary/) distinguishes the option-chain, historical and streaming identifiers. The app does not guess IDs or verify the name behind a user-supplied numeric ID.
- Use **Get token in Trading Browser**, sign in on the broker site and enter your API token in the scanner’s masked field. Tokens are memory-only. Auto-start runs on connection after the user supplies a token. A loaded token does not establish data entitlement. Inspect the quote and bar timestamps before interpreting a result.
- For offline analysis, select a chart, import its one-minute CSV and repeat for any other selected indices. Use the header `time,open,high,low,close` with candle-open Unix seconds, up to 15,000 rows and 2 MB. The file is associated with the chart you selected. **Analyze Now** uses that file for the corresponding index until removed. Automatic runs use the provider only. Imports, signal history and API sessions are cleared on exit.

### Operation

Single selection analyzes one enabled index. Multiple selection supports any subset. Automatic selection includes every enabled index. The chart and watchlist may receive quotes even when excluded from analysis. Click a result to see the corresponding chart, detection candle and reference levels. Automatic switching is opt-in and suppressed while following the chart.

**Analyze Now** runs once over the selected indices, even when paused or outside hours. **Continuous Live Analysis** reevaluates every three seconds and displays the quote relative to the latest minute close. **Analyze on Candle Close** evaluates new completed primary bars. **Scheduled Session Analysis** gates close analysis by each index’s IST session. The regular session uses weekdays from 09:15 until 15:30 IST. There is no exchange holiday or special session calendar. Missing or delayed bars can produce an unavailable state.

The [history API](https://api-docs.indstocks.com/historicalData/) supplies real one-minute OHLC bars in batches of up to five instruments. The app groups bars from session open and rejects incomplete buckets. One shared [quote WebSocket](https://api-docs.indstocks.com/Websockets/) serves the union of scanner, chart and watchlist subscriptions. Price falls back to the last available candle close. Change uses the provider’s previous close or an available prior session’s final minute. The chart plots completed candles with a current price marker. Requests share a throttle and back off on provider errors according to [API conventions](https://api-docs.indstocks.com/conventions/).

### Paper setup rules

Big Bar and Liquidity Sweep use the existing ten-bar reference, setup candle and next-close confirmation. Range breakout requires a close beyond the preceding eleven highs or lows. Every enabled confirmation timeframe and the higher timeframe must have a completed candle pointing in the same direction at the primary close. At least twelve complete primary bars are required. Trend uses the higher candle. Structure compares the latest two primary highs and lows.

Entry is the confirmation close. Swing stops use the two most recent primary candles. Points stops use a fixed offset. Targets use either fixed points or a multiple of risk. The minimum reward per unit of risk filters both modes. References do not place orders. Manual and historical signals are silent. To receive alerts, enable an index, its alert channels and strategy alerts, and include it in the alert selection. Clearing history preserves duplicate suppression.

Settings persist in `indices.json` in Electron user data. Run `npm test` for the unit suite. After building, run `node tests/desktop.cjs --indices-only` for an offline six-index dashboard and restart check.

## CE/PE paper strategies

In Trading Browser, choose **Settings** on the broker row, or open **Backtesting**. The separate Scanner Settings control still opens the screenshot scanner. Choose the index, strike interval, verified units per lot and estimated costs. Settings persist locally. The engine simulates long premium only. It never routes orders.

The index direction comes from the last fully closed five-minute candle. A bullish candle selects CE, a bearish candle selects PE and a flat candle does not qualify. ATM is the index close rounded to the nearest strike interval, with ties rounded up. ITM is one step lower for calls or higher for puts. The option must close green above its previous minute’s high. The entry reference is the next minute’s open plus slippage. This makes 09:21 IST the earliest possible entry. The selected contract stays fixed until exit.

- **15m premium scalp** takes the first daily confirmation, exits one of two lots at +5 and the other at +7, with a −3 point stop. Maximum holding is 15 minutes, capped at the session close.
- **Opening 09:15–09:30** takes one trade with a hard exit at 09:30 IST. Both lots exit at T2 by default. T1 is tracked as a milestone. Split exits are optional.
- **Opening ₹ goal** and **Opening ₹ stretch** replace the fixed targets with separate net objectives of ₹1,000 and ₹1,500. They keep the same stop, holding limit and opening cutoff. The target distance is the net goal plus round-trip costs divided by units, plus exit slippage, rounded up to 0.05 points. The goals are tests, never guaranteed earnings.

Use one-minute CSV with the header `time,side,strike,expiry,open,high,low,close`. Time is Unix seconds at candle open. Supply INDEX rows with empty strike and expiry plus CE and PE rows with numeric strikes and YYYY-MM-DD expiry. Supply one underlying, one lot size per run and a single expiry per session. The engine uses only available matching contracts. Use complete data including the preceding option minute and all bars through exit. The app cannot verify that manually labelled contracts match their identifiers.

**Today’s paper session** uses the INDstocks token and history mapping from Index Scanner. Enter each option’s numeric history ID, strike and expiry. The two contracts are checked against the computed strike. Only those two contracts are loaded. The page replays completed one-minute bars from market open every 15 seconds while open. It can report a historical entry after that minute closes. It does not submit orders or automatically switch strikes. Angel One chart scans remain separate.

### Saved educational replay

[Trade-by-trade results](docs/nifty-premium-jan2025.csv) cover 22 NIFTY sessions from January 1 through January 30, 2025. The input was [bsakash137, India Index & Options 1-minute OHLC](https://huggingface.co/datasets/bsakash137/india-index-options-1m) under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). The results are derived simulations using third-party historical data. They have not been independently verified against exchange records.

The run paired spot bars with the nearest January expiry (2, 9, 16, 23 or 30), removed identical duplicate rows, excluded zero-volume option bars and used a strike interval of 50. The [NSE lot-size transition circular](https://nsearchives.nseindia.com/content/circulars/FAOP64625.pdf) specifies the weekly and monthly transition dates. January weekly lots had 75 units and the January monthly lot had 25 units. Each run used two lots, assumed ₹60 total charges per trade and 0.10 points of adverse slippage per fill. Stops fill at the worse of stop and gap-open price before slippage. If candle order is indeterminate, the stop takes precedence. Exit timestamps indicate the end of the exit bar. Partial-trade P&L includes the T1 fill. Missing exits are excluded.

All eight variants lost money in this sample. The ATM opening ₹1,000 objective was reached in 5 of 22 sessions and lost ₹880 overall. The separate ₹1,500 objective was reached once and lost ₹4,877.50 overall. These are separate scenarios, not additive. Do not extrapolate from a single month.

Run `npm test`, then `npm run build` and `node tests/desktop.cjs --premium-only` to verify calculation and desktop import behavior.
