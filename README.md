# TradeVision AI

Open **Trading Browser → AI Analysis → Strategy lab** for the ten configurable spot research strategies, Angel One chart comparison and offline replay. See the [rules and controls](docs/STRATEGY_LAB.md) and [verification report](docs/STRATEGY_VERIFICATION.md). Live broker verification is pending.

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

The separate **Today’s paper session** on the Backtesting page uses the INDstocks token and history mapping from Index Scanner. Enter each option’s numeric history ID, strike and expiry. The two contracts are checked against the computed strike. Only those two contracts are loaded. The page replays completed one-minute bars from market open every 15 seconds while open. It can report a historical entry after that minute closes. It does not submit orders or automatically switch strikes. Angel One chart scans remain separate.

### Saved educational replay

[Trade-by-trade results](docs/nifty-premium-jan2025.csv) cover 22 NIFTY sessions from January 1 through January 30, 2025. The input was [bsakash137, India Index & Options 1-minute OHLC](https://huggingface.co/datasets/bsakash137/india-index-options-1m) under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). The results are derived simulations using third-party historical data. They have not been independently verified against exchange records.

The run paired spot bars with the nearest January expiry (2, 9, 16, 23 or 30), removed identical duplicate rows, excluded zero-volume option bars and used a strike interval of 50. The [NSE lot-size transition circular](https://nsearchives.nseindia.com/content/circulars/FAOP64625.pdf) specifies the weekly and monthly transition dates. January weekly lots had 75 units and the January monthly lot had 25 units. Each run used two lots, assumed ₹60 total charges per trade and 0.10 points of adverse slippage per fill. Stops fill at the worse of stop and gap-open price before slippage. If candle order is indeterminate, the stop takes precedence. Exit timestamps indicate the end of the exit bar. Partial-trade P&L includes the T1 fill. Missing exits are excluded.

All eight variants lost money in this sample. The ATM opening ₹1,000 objective was reached in 5 of 22 sessions and lost ₹880 overall. The separate ₹1,500 objective was reached once and lost ₹4,877.50 overall. These are separate scenarios, not additive. Do not extrapolate from a single month.

Run `npm test`, then `npm run build` and `node tests/desktop.cjs --premium-only` to verify calculation and desktop import behavior.

## Algo modes

Open **Paper Trading** in the sidebar. All three modes use virtual positions. There are no broker order requests. Use **Strategy settings** to configure the CE/PE strategy, contract lot size, strike interval, costs, exit rules and session. Return to **Paper Trading** after saving. The app freezes the configuration for each active run.

| Mode | Entry | Exit |
|---|---|---|
| Paper Algo | Select a supplied option after its minute closes | Manual exit or strategy rules |
| Semi-Auto Algo | Confirm or skip a 5m index and 1m premium signal | Manual exit or strategy rules |
| Fully Automatic Algo | The first eligible signal queues a virtual buy | Automatic stop, target or timed exit, with a manual override |

For historical playback, load the same one-minute CSV format as Backtesting, choose a date and start a session. Each run permits one position. Paper Algo starts paused. Step one minute at a time or play at one minute per second. Semi-Auto pauses at a signal until you confirm or skip. CSV entries use the following minute’s open after the signal. Fills are revealed only after the bar closes.

For current market data, connect in Index Scanner and set the index history ID. Choose **INDstocks · Today** under Paper Trading. **Auto contracts** discovers the nearest expiry and uses the last completed five-minute index close to select the ATM or one-step ITM call and put. Verify the strike interval and lot size for the selected index. Turn off Auto contracts to enter CE and PE history IDs, strikes and expiry manually. The app checks completed bars every 12 seconds. A live confirmation expires at the next minute. A new position uses the first minute open at or after a decision, so entry time can differ from the historical replay. Missing data cannot generate an assumed fill. If a feed is interrupted, an incomplete session can be ended without recording a result.

Estimated P&L uses the latest completed option close, includes partial exits and deducts estimated slippage and charges. Active monitoring continues across app pages while the desktop app is open. Closing the app ends the active simulation. The last 200 closed simulations are kept in a local journal, including repeated historical runs. The desktop test for all three modes runs with `node tests/desktop.cjs --premium-only` after building.

## 5 Intraday Setups in ORB Pro

On a regular 1m or 5m Flash chart, select **15m ORB → ORB Pro → 5 Intraday Setups**. The same preset is available in the Flash backtest. The first 15 minutes establish the opening range. Each entry uses the close of a completed chart candle, bearish for shorts and bullish for longs. The midpoint is halfway between the opening high and low.

| Setup | Trigger | Initial stop | Target |
| --- | --- | --- | --- |
| 1st ORB L Breakdown · short | First close below the opening low | Above the opening low | Previous day low (PDL) |
| ORB L Reclaim · long | After a breakdown, close back above the opening low and below the midpoint | Below the lowest wick through the reclaim | Midpoint |
| Mid-Range Rejection · short | Test the midpoint band and close lower, between the midpoint and opening low | Above the two-candle swing high | Opening low |
| 2nd ORB L Breakdown · short | After a prior break and recovery, close below the opening low and the consolidation low | Above the consolidation high | PDL |
| PDL Support Bounce · long | Touch or pierce PDL with a lower wick of at least 30% of candle height and close between PDL and the opening low | Below the wick | Opening low |

Stops include a buffer of 1% of opening range width, with a minimum of 0.01. Consolidation requires three consecutive closes in the bottom 20% of the opening range, with their combined high-to-low span at most 30% of that range. The second breakdown uses the first qualifying consolidation break after the initial breakdown. The initial breakdown need not have generated a trade.

Load the previous session for the purple PDL line and the three PDL-dependent setups. Each setup has its own checkbox. The preset allows one entry per setup per session and one open position at a time. It disables stopping after a loss and trailing to breakeven. The risk cap, entry cutoff and session filters still apply. The displayed reward ratio follows the actual target distance. Enabling Scalp mode replaces level exits with premium-based distances.

### Automatic history in Flash

INDmoney Flash chart overlays and backtests use the 15-minute opening range from 09:15 to 09:30 IST.

With Auto draw and ORB Pro enabled, **Auto Backtest & historical signals** starts automatically on regular 1m and 5m Flash charts. Flash requests the visible chart and up to seven calendar days before it. The report uses complete sessions available in that export. It refreshes when you pan, change the timeframe or edit the strategy. A trading day still in progress stays out of the report.

Click **ORB Backtest** in the Flash status row, then expand **Auto Backtest** to select one date or all sessions. The table shows the candle start and the confirmation time in IST. Trades use simulated fills. Chart-only results use the loaded candles and can differ from the separate date-range backtest with broker verification. The report flags skipped sessions and missing previous-day lows.

Pan left to see older arrows, stops, targets and exits. Drawings end within their own session. If the chart reaches its drawing limit, zoom in on the desired dates. The report retains all complete sessions from the export.

## 15m ORB and reversals

Select **15m ORB** on a regular 1m or 5m Flash chart. Both use completed 5m candles. The first three candles (09:15–09:30 IST) define the opening range. Flash shades the bottom and top 5% of the latest session's range as support and resistance. The bands start at 09:30. **REV Support** is a long reversal and **REV Resistance** is a short reversal.

**ORB Confirm** starts on in Flash and applies to that tab's backtest. Turn it off for the original first-close breakout. **ORB?** starts a watch on a close outside the range. The amber band extends 5% of the opening width on either side of the broken level. Within the next three completed 5m candles either of these can confirm a breakout.

- **ORB OK** requires a prior close outside the band, a wick in the band and a strong close beyond it again. The directional body must cover at least 30% of the candle and the close must sit in the outer third.
- **MOM LONG / SHORT** covers a move that continues without a retest. The confirmation candle stays beyond the band, has at least 60% directional body and closes past the initial break candle's extreme. It must advance at least 5% of opening width from a previous close outside the band.

The breakout stop sits 1% of opening width beyond the inside of the band. Risk cannot exceed half the opening width. The chart uses a 1.5R target. Once a breakout reaches either level, the scanner can accept another crossing. Another breakout on the same side requires a close back through the band first.

A close back at or through the level during the watch prints **FAKE**. An immediate reversal requires its own confirmation and its stop covers the failed move. If the return closes just inside the band, the next candle can produce **RECLAIM LONG / SHORT**. It must hold the band, have at least 60% directional body and close past both the band and the previous candle's inward extreme. This delayed reclaim uses the outer edge of the band plus a buffer of 1% of opening width as its stop. The original move must have extended outside the band.

A watch expires without an entry after three bars or at the session cutoff. A new watch requires a fresh crossing. **Clean** displays the two latest checks in view and prioritizes momentum and reclaim markers. **Detail** displays up to twelve checks and marks the original break. Requiring confirmation can delay or skip moves.

After price approaches a band from inside, a reversal requires a rejection wick of at least 30% of the candle, a failed break back inside on the next candle, or a close beyond the previous band-test candle's inward extreme. The confirming candle must have at least 30% body and close in its directional outer third, past the band but before the range midpoint. A candle testing both bands is skipped. A gap in the 5m data ends that session's scan.

The paper entry uses the confirming close. The stop sits 1% of the opening range beyond the farther of the wick and range edge. The chart skips risk over half the range or a 1.5R target that would cross the opposite band. One reversal can be active at a time. A new attempt on the same side requires a return to the midpoint on a close. The backtest lists **15m ORB Reversal** separately when present. Changing backtest R:R changes simulated exits while chart signals stay fixed. Breakouts and reversals can overlap and their results are independent.

## Fib V3 Clean on broker charts

In Trading Browser, open **IND Flash** or the **Angel One TradeOne** spot-index chart. Select regular **5m** candles and turn on **Fib V3 Clean**. The overlay uses closed candles and shows recent CE/PE plans with their entry, stop, T1 and T2. Grey labels show closed plans. **Fib settings** has the confirmation modes, IST windows and simulated risk settings. **Fib summary** shows the latest plan and its result in chart points. **Fib alerts** enables desktop notifications for new events on the active chart. The chart's loaded history and reported tick size determine the simulation. The overlay does not place orders.

**FIB REJ** looks for a wick rejection near a Fib level and confirmation beyond that candle's high or low on the next close. **FIB MOM** can enter on a strong breakout close. A smaller breakout can qualify on the next close when price continues beyond the breakout candle and holds the Fib level without touching it. Both use opening-range Fib levels by default. Select **Previous day** under **Fib settings** to use the previous session's high and low for these setups. Entry windows, VWAP settings and simulated risk limits still apply. Expand **Skipped Fib setups** under **Fib summary** for recent confirmation and risk rejections.

Morning entries start at the 09:45 IST close by default. Two opposite-side skips within 20 minutes at the same Fib price start a 30-minute cooldown. Enhanced EMA pullbacks use a 14:30 cutoff, require price outside the opening range with EMA separation, and take a full exit at the configured R multiple. Enhanced Fib rejection trades the −0.618, 0.618 and 1.618 levels with a tighter stop cap. Enhanced PDL setups require a sweep and reclaim or a break and retest. These filters are configurable in **Fib settings**. **Fib momentum-to-retest handoff** is off by default. When enabled, a qualifying touch of a broken Fib level can queue a retest entry for the next close.

## FibPulse Pro 9/21

In **Trading Browser**, open **IND Flash** or **Angel One TradeOne**, use regular **5m** candles and select **FibPulse Pro 9/21 · 5m** in the Fib dropdown. Selecting it turns on the overlay. On a new tab, use the **FibPulse Pro** button if the profile is already selected. Use **Fib settings** for the inputs from the [original Pine script](docs/FibPulse_Pro_9_21.pine). The other profiles keep their own settings.

**OPEN** uses the opening drive. **FIB** watches breaks of the morning high or low, and **EMA** uses the 9/21 trend. The opening range defaults to the 09:15 through 09:40 IST candles. The high, low and 0.236 lines start at 09:45. A pending setup requires confirmation on the very next close with the original stop intact. Missing 5m bars block new entries until the next continuous session from 09:15. **Fib alerts** sends desktop notifications for fresh confirmed entries on the active chart.

**Fib summary** shows simulated plans. By default, half the position exits at 1R, the stop moves to entry and the remainder targets 2R. A stop takes priority over targets on the same candle. The time exit uses the close of the 15:10 IST bar. Trade count, win rate and net points cover closed plans in the loaded data, including a default cost of 2 points per trade. Results depend on the chart history available for EMA, RSI and ATR. This indicator never submits orders.

### FibPulse CE Reversal (paper)

**IND Flash → NIFTY 50** starts with **FibPulse · CE Reversal (paper) · 5m** enabled. Select regular 5m candles. The Fib button turns the overlay off or on. NIFTY 50 remembers that choice and its profile separately from other charts. Alerts start off. **Clean** shows FibPulse boxes without the extra ORB and Auto Fib drawings while the reversal overlay is active on NIFTY 50 5m. **Detail** brings Flash drawings back. The ORB calculations and configured alerts continue in both views.

Red shows the initial risk from entry to the original SL. Green shows the reward from entry to T2, with a dashed T1 line. Both boxes extend to the same candle. After T1 the red stop line moves to entry. The paper row shows the current stop and marks T1 when half is booked. Hover over SL for the original level or T1 for the booking candle time in IST.

Use the Fib dropdown to compare the [reversal study](docs/FibPulse_CE_Reversal.pine) with the original. The profiles save their settings separately. Morning Fib entries are PE only in this version. Independent EMA and opening-drive entries remain available in both directions.

After an initial PE stop, a green recovery over EMA21 can show **REV CE watch**. A confirmed crossover on the next candle must break both the recovery high and the PE stop within an hour of that stop. Only a confirmed entry generates a notification. The stop uses the breakout candle low minus one tick, with a minimum distance of 0.6 ATR. The normal three-bar cooldown applies. **Fib settings** includes an experimental early entry switch that only affects REV CE. See the [replay and limitations](docs/fib-pulse-reversal.md) for results with and without the cooldown.

## INDmoney Flash chart controls

In **IND Flash**, use **Show wicks** to restore the lines from the candle body to the high and low. If a one-pixel line would occupy less than a screen pixel, this sets the current view to 100% zoom and leaves the saved site zoom unchanged. A candle has no upper wick when its high equals the top of its body, and no lower wick when its low equals the bottom.

## IND Chart · Big Bar

Select **Big Bar** on regular 1m or 5m candles. The purple line is SMA 9, blue is EMA 9 and orange is EMA 15. Each session starts at 09:15 IST. The first 15 closes establish the averages. On longer IND Chart intervals the signals use 5m candles. Switch to 5m to inspect the setup.

The setup range must be at least 1.8 times the median range of the previous ten candles. Its body must cover at least 70% of the range. For a long setup, the candle must close above the previous ten highs and the next bullish candle must close above the setup high while holding its low. Shorts reverse the rule. A candle that sweeps both extremes is excluded.

For longs, both 9-period averages must already be above EMA 15 before the setup. All three averages must rise on both the setup and confirmation, with both closes above the fast averages. Shorts require the reverse. **BB?** appears on the first refresh with the closed setup candle. A 12:20 five-minute candle becomes eligible at 12:25 IST. At 12:30 the next close updates the label to **BB** if confirmed or **BB×** if expired. Only confirmed signals generate paper entries and arrows. Expand **Big Bar trend checks** for candle start, setup close, confirmation time and rejection reason.

## Big Bar EMA 9/15

During a Paper Trading scan, **Premium preview** shows the latest completed one-minute candles for the selected contract. Changing this preview does not place a trade or change signal selection. Once a signal arrives, the chart follows its contract.

With Big Bar selected, the separate five-minute index chart shows EMA 9 in blue and EMA 15 in orange. Each line starts at its initial average. The legend counts completed candles until then. A gap in the index history from 09:15 IST makes the averages unavailable until the missing data arrives.

Select **Backtesting → Strategy → Big Bar EMA 9/15 · Fresh crossover + ITM**. Supply the historical strike interval and units per lot. The preset selects two lots, split exits at +7 and +15, a five point stop and a 15 minute maximum hold. Review fees and slippage before saving. In **Paper Trading**, select Semi-Auto to approve signals or Fully Automatic to replay virtual fills. Paper Algo uses manual entries.

EMAs reset at 09:15 IST and start with simple averages. The five minute candle confirming the Big Bar must cross EMA 9 through EMA 15 in the breakout direction. This requires 16 completed bars and continuous index data. From that close, watch one step ITM for five minutes. A bullish one minute option close above the preceding high signals entry at the next open. The daily backtest takes at most one trade. Signal and entry timestamps coincide when consecutive bars share a boundary. Live decisions can fill later.

The [daily simulation log](docs/bigbar-fresh-itm-daily.csv) uses [bsakash137's historical data](https://huggingface.co/datasets/bsakash137/india-index-options-1m) under CC BY-NC 4.0, transformed into nearest expiry bars and simulated results. The run covers 59 supplied sessions through March 27, 2025, with 50 point strike spacing, ₹60 fees per trade and 0.10 points slippage per fill. January 30 expiry uses 25 units per lot and the other sampled expiries use 75 under the [NSE transition schedule](https://nsearchives.nseindia.com/content/circulars/FAOP64625.pdf). January was used to select the strategy. February and March were evaluated separately without changing the parameters.

## Option Chain

Connect an INDstocks token in **Index Scanner**, then open **Option Chain**. Choose an index and the nearest or a specific listed expiry. The dashboard requests up to 50 strikes per side and refreshes about every 12 seconds. **Retrieved** is the time the snapshot was requested. The provider may return a previous session’s prices when markets are closed. The chart uses the latest 90 completed one-minute bars and shows their timestamps in IST.

Select **Follow CE** or **Follow PE** to track ATM or one step ITM based on spot. Click a price in the table to pin a strike. The selected leg shows open interest and its change since the previous day, traded volume, bid and ask, IV, the IV difference against the opposite leg and all four supplied Greeks. The sensitivity calculator gives a local premium estimate for a small change in spot, IV or elapsed time. It uses delta and gamma for spot, vega per IV percentage point and theta per day. It never substitutes estimates for market data. Read the [Options Industry Council Greeks guide](https://prd-web.optionseducation.org/advancedconcepts/volatility-the-greeks) for the assumptions behind these measures.

The OI put/call ratio and totals cover only the visible strike range. A missing field displays a dash and prevents totals that would require that value. **Use auto pair in Paper Trading** transfers the index, expiry, strike interval and ATM/ITM preference. Verify the contract’s units per lot. The algo uses the index history ID configured in Index Scanner. It locks the selected contracts for a pending signal or open position. Starting a session is a separate action. Paper chart annotations show the signal candle, entry, stop, configured targets and exit when available. CSV replay shows markings on its own historical chart. Angel One browser charts are independent.

The data adapter uses the [INDstocks option chain](https://api-docs.indstocks.com/utility/), [listed expiries](https://api-docs.indstocks.com/contracts/), [index master](https://api-docs.indstocks.com/instruments/) and [contract history](https://api-docs.indstocks.com/historicalData/). Contract automatic selection uses the security IDs returned by the chain. Missing expiry, ambiguous mapping or unavailable data produces an explicit error.
