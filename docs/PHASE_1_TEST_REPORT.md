# Phase 1 test report

Verification date: 3 December 2026 (Asia/Kolkata).

| Check                         | Observed result                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------- |
| `corepack.cmd yarn install`   | Dependencies installed with Yarn Classic 1.22.22 and one `yarn.lock`                              |
| `corepack.cmd yarn typecheck` | Strict TypeScript verification passed                                                             |
| `corepack.cmd yarn lint`      | ESLint passed                                                                                     |
| `corepack.cmd yarn test`      | 17 passed across two Vitest files                                                                 |
| `corepack.cmd yarn format`    | Project sources and documentation formatted                                                       |
| `corepack.cmd yarn build`     | Production Electron and Vite build passed                                                         |
| `corepack.cmd yarn start`     | Windows app opened. Its dark trading workspace was visually inspected at the host's display scale |
| `node tests/desktop.cjs`      | Passed in an isolated Windows test profile with the production build                              |
| `corepack.cmd yarn dist`      | Generated the unsigned x64 NSIS installer under `release/` in the normal Windows session          |

The unit suite covers tab state, navigation policy, IPC shape and sender checks, geometry, thumbnail comparison, locking, all scanner modes, live interval updates, pause/resume/stop, stale work, IST session transitions, and storage.

The desktop suite opened the local chart in Chromium, verified that its page had neither Node nor app bridge access, rejected unsafe navigation and malformed IPC, approved a rectangle through the numeric selector, and verified the actual cropped JPEG preview. It exercised Smart Auto duplicate suppression and changed-chart capture, Fixed Interval, Manual Mode, pause and manual capture while paused, resume and stop. It verified refresh and zoom invalidation, back/forward navigation between bundled fixture routes, tab creation/switching/closing, and settings restore with a stopped scanner after relaunch. Visual artifacts are in `.tools/desktop`.

The restricted command sandbox failed to start Chromium subprocesses. A normal Windows launch ran with Electron's renderer sandbox enabled. An early desktop test found that dismissing an error could change viewport height during region selection. The application now reserves a fixed-height slot for those messages, and the desktop suite passed after that fix.

Computer Use was stopped during the original Phase 1 hands-on inspection. Manual pointer dragging, broker authentication, live TradingView capture, Chrome fallback, native confirmation dialogs, and moving between monitors with different DPI settings remain unverified. Unit tests cover memory-only defaults, managed history filenames, and screenshot deletion. Installer execution remains unverified.

## Responsive workspace regression

Verification date: 3 December 2026 (Asia/Kolkata).

| Check                                                      | Result                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `corepack.cmd yarn typecheck` and `corepack.cmd yarn lint` | Passed                                                                                                                                                                                                                                                                                                                                                                           |
| `corepack.cmd yarn test`                                   | 22 tests passed, including the original 17 and five workspace tests                                                                                                                                                                                                                                                                                                              |
| `corepack.cmd yarn build`                                  | Passed                                                                                                                                                                                                                                                                                                                                                                           |
| `node tests/desktop.cjs`                                   | Passed in a fresh test profile with Electron sandboxing enabled                                                                                                                                                                                                                                                                                                                  |
| Renderer matrix                                            | 1280×720, 1366×768, 1600×900, and 1920×1080 at emulated 100%, 125%, and 150% scaling. All 36 Standard, Chart Focus, and Analysis Focus combinations kept the checked controls within the workspace and showed no root-level horizontal overflow                                                                                                                                  |
| `corepack.cmd yarn dist`                                   | Rebuilt the unsigned Windows x64 NSIS installer at `release/TradeVision AI Setup 1.0.0.exe`. The packaged app contains the verified renderer assets and bundled chart fixture                                                                                                                                                                                                    |
| Native desktop                                             | Maximized launch, F11 fullscreen and return, divider pointer and keyboard resizing, sidebar toggle, active-tab scrolling, toolbar shortcuts, chart viewport bounds, the fixture screenshot preview, scanner pause and region invalidation, and restart restoration of layout preferences and site zoom passed. Chromium reported a host device pixel ratio of approximately 1.22 |

The renderer matrix used Chromium device-metric emulation. Windows display settings stayed unchanged. Native fullscreen, chart alignment, region approval, and capture ran on the host desktop. Other physical monitors, native minimize and restore interactions, and live Angel One sign-in and chart viewing remain manual checks. The detailed renderer measurements are in `.tools/desktop/layout-matrix.json`.

### Changed files

- `src/main/main.ts`, `src/main/browser/browser.ts`, and `src/main/storage/settings.ts` handle native window state, approved-region invalidation, zoom persistence, and independent workspace storage.
- `src/shared/constants/workspace.ts`, `src/shared/schemas/workspace.ts`, `src/shared/schemas/ipc.ts`, `src/shared/schemas/settings.ts`, and `src/shared/utils/geometry.ts` define workspace preferences, validated commands, and viewport geometry.
- `src/renderer/app/index.tsx`, `src/renderer/features/browser/Workspace.tsx`, `src/renderer/features/analysis/Analysis.tsx`, `src/renderer/features/settings/Settings.tsx`, and `src/renderer/styles/app.css` implement the compact controls, responsive workspace, and pane preferences.
- `tests/layout.test.ts` and `tests/desktop.cjs` verify work-area clamping, geometry, zoom migration, workspace persistence, responsiveness, and native capture behavior. The README describes the workspace and Angel One manual check.

## Multi-broker capture regression

Verification date: 3 December 2026 (Asia/Kolkata).

The original `chartRoute()` gate recognized only the two bundled fixture routes and TradingView chart workspaces. It rejected Angel One's TradeOne chart before any plot or authentication checks ran. The capture registry now requires a dedicated broker route plus positive, readable chart evidence. The offline Angel One fixture exercises the same-origin TradingView compatibility iframe pattern found in Angel One's public chart module.

| Broker or option               | Dedicated chart entry covered by the adapter                | Offline evidence                                                                |
| ------------------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Angel One                      | `www.angelone.in/trade/tradeone/chart`                      | TradingView in a same-origin compatibility iframe                               |
| Groww                          | `groww.in/charts`                                           | TradingView canvas                                                              |
| Dhan                           | `tv.dhan.co` and dedicated `web.dhan.co` chart routes       | TradingView library iframe on the TV host fixture                               |
| Zerodha Kite                   | `kite.zerodha.com/chart/...`                                | ChartIQ canvas on a Kite chart route                                            |
| Upstox                         | `tv.upstox.com` and dedicated `pro.upstox.com` chart routes | ChartIQ canvas on the Pro host fixture                                          |
| TradingView                    | `www.tradingview.com/chart/...`                             | TradingView canvas                                                              |
| Local fixture and Custom Chart | Bundled chart and an explicitly reviewed HTTPS chart route  | Native fixture and a recognized library plot. A bare custom canvas was rejected |

The desktop suite uses broker-origin fixtures in a temporary, offline Electron session. It covers manual captures for each broker, login, OTP, and payment rejection, OTP appearing inside the Angel One frame while running, Smart Auto duplicate suppression and changed-chart capture, Fixed Interval capture, zoom and navigation invalidation, Capture and Analyze, cropped previews, screenshot history, and browser isolation. Simulated pointer input exercises drawing, moving, and resizing in the native overlay. The Angel One fixture verifies crop placement using a known color marker and its edge in the resulting JPEG. The existing responsive matrix and native layout tests cover the sidebar controls, chart bounds, and fullscreen.

`corepack.cmd yarn typecheck`, `corepack.cmd yarn lint`, `corepack.cmd yarn test`, and `corepack.cmd yarn build` passed. The unit suite reported 39 passes across four files. The complete desktop suite passed with `node tests/desktop.cjs` in a normal Windows desktop session, with isolated profiles. The broker tests can also run on their own with `node tests/desktop.cjs --brokers-only`.

`corepack.cmd yarn dist` rebuilt the unsigned Windows x64 NSIS installer at `release/TradeVision AI Setup 1.0.0.exe`. The staged package contains the verified capture code, renderer assets, and bundled chart fixture. Offline broker test pages are excluded. Installer execution remains unverified.

Live authenticated broker capture remains unverified. An unrecognized plot, cross-origin or sandbox-opaque iframe, order or authentication overlay, or protected/blank image can still block capture on any broker. Other physical monitors and physical mouse input remain manual checks.

### Changed files

- `src/main/capture/{adapters,chart-probe,capture}.ts`, `src/main/security/navigation.ts`, and `src/main/browser/browser.ts` implement route and plot eligibility, Custom Chart consent, and screenshot invalidation.
- `src/main/main.ts`, `src/main/windows/selection.ts`, `src/shared/schemas/ipc.ts`, `src/shared/types/capture.ts`, and `src/shared/utils/{geometry,selection}.ts` connect status, preview, approval, and work-area geometry.
- `src/renderer/app/index.tsx`, `src/renderer/styles/app.css`, and `src/renderer/features/browser/{Workspace.tsx,selector.ts,selector.css}` update the capture controls, status, selector, and sidebar layout.
- `tests/capture-adapters.test.ts`, `tests/desktop.cjs`, and `tests/fixtures/{broker.html,broker.js}` cover the gates and real Electron capture. `README.md`, `docs/ARCHITECTURE.md`, and `docs/SECURITY.md` document the workflow and limits.

## Complete chart-region validation

- Typecheck, ESLint, production build, and all 48 unit tests passed.
- `node tests/desktop.cjs --brokers-only` passed. The Angel One fixture verified Auto Detect and Manual Custom Region, both axes, volume, the instrument/timeframe/OHLC header, explicit approval, Capture Now, screenshot counts, and manual capture with the schedule closed. Captured pixel samples verified chart placement at all 11 zoom presets. The boundary diagnostics rejected an order panel and selections outside the verified chart.
- `node tests/desktop.cjs` passed in full, including the workspace, responsive layout, native window, capture, and broker regressions.
- An OTP form inside the Angel One chart frame paused the scanner, cleared approval, and blocked capture. Native resize and restore events were interrupting the desktop assertions by revoking approval as designed. The offline broker fixture now uses a fixed-size window. The regular desktop test still checks window management separately. Chart hit-testing also accounts for a one-DIP shared edge between verified components, while the crop and exclusion boundaries remain exact.

The existing Electron Builder NSIS configuration produced the updated unsigned x64 installer at `release/TradeVision AI Setup 1.0.0.exe`. Installation itself was not exercised.

**Development checkpoint** — Phase 1 chart-region validation passed with offline fixtures. The next checkpoint is a manual authenticated Angel One chart check using the updated build. Phase 2 is outside this checkpoint.

## Angel One TradeOne overlay regression

The full-chart and plot-only hit tests could both reject a small foreground label when it fell outside the recognized chart elements. TradeOne’s public chart bundle identifies passive TradingView title and interval markers. The probe now accepts those narrowly verified labels in the chart iframe. Auto Fit can exclude an unrecognized overlay using its measured visible boundary, including any overflowing inline content. Manual approval still rejects an overlap. The exact DOM element reported at x 62–99, y 133–150 on the authenticated page remains unidentified.

- Typecheck, ESLint, production build, and all 48 unit tests passed.
- The full Windows Electron suite passed with native occlusion disabled only in the test launcher. The Angel One fixture at 85% preserved the full crop with a passive legend label, excluded an unknown overlay from Auto Fit, blocked a manual overlap, and captured the approved crop. The suite also passed the existing 11 zoom presets, OTP invalidation, login and payment rejection, order-panel checks, frame isolation, and other broker regressions.
- Electron Builder produced the unsigned Windows x64 NSIS installer at `release/TradeVision AI Setup 1.0.0.exe`. Installation and the authenticated broker flow remain manual checks.
- Changed files are `src/main/capture/{chart-probe,chart-region,capture}.ts`, `src/main/main.ts`, `tests/desktop.cjs`, and `tests/fixtures/broker.js`.

**Development checkpoint** — Install the rebuilt x64 package and retry **Select Region** at 85% on the authenticated Angel One chart. If it still fails, share `chart-overlay-diagnostic.json` from the desktop app profile, typically `%APPDATA%\tradevision-ai`. The explicit selection attempt records the sanitized tag, CSS classes, bounds, frame, coordinate space, and classification reason. It records no page text, form values, URLs, or screenshots.
