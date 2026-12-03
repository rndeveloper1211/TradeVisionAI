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
