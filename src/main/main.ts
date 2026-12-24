import { IndexScanner } from "./indices/scanner";
import { isAngelChart, launchMode, realVerificationRequested, startPage, watchRunner } from "./launch";
import { readyAngelChart, verifyAngel, recentCompletedRange, type AngelVerification } from "./browser/angel-verification";
import { setTimeout as delay } from "node:timers/promises";
import { readFileSync, writeFileSync } from "node:fs";
import { dailySchema } from "../shared/daily-trade";
import { loadIndChart } from "./indices/ind-chart";
import { drawFlash, flashWickZoom, showFlashWicks } from "./browser/flash";
import { drawFibV3 } from "./browser/fib-v3";
import { research, plotStructure } from "./browser/research";
import { plotViewportHistory } from "./browser/viewport-history";
import { runChartBacktest } from "./browser/toolbar-backtest";
import { restrictFlashBacktest } from "../shared/research/request";
import { traceStep, type BacktestTraceEntry } from "./browser/backtest-trace";
import { saveBacktestRun } from "./storage/backtest-reports";
import { configSchema, defaults as indexDefaults } from "../shared/indices";
import { indCandles } from "./browser/indstocks";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  Notification,
  protocol,
  screen,
  session,
  shell,
  type IpcMainInvokeEvent,
  type Session,
} from "electron";
import { readFile, access, writeFile, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { Browser } from "./browser/browser";
import {
  chartAccess,
  plotDailyLevels,
  setDrawingVisibility,
} from "./browser/daily-levels";
import { chartWindow, scanFiveMinute } from "./browser/five-minute-patterns";
import { liveWindow, liveKeys, latestChart } from "./browser/live-chart";
import { Capture } from "./capture/capture";
import { brokerAdapters } from "./capture/adapters";
import { Scanner } from "./scheduler/scanner";
import { JsonStore, SettingsStore } from "./storage/settings";
import {
  fitWindow,
  sameBounds,
  windowMinimum,
  noInsets,
  visibleWindowInsets,
} from "../shared/utils/geometry";
import {
  layoutDefaults,
  layoutSchema,
  type DisplayMode,
} from "../shared/schemas/workspace";
import { History } from "./storage/history";
import { saveFiveMinuteReport, saveScanReport } from "./storage/scan-reports";
import { Selection } from "./windows/selection";
import { trustedFrame } from "./ipc/trust";
import {
  commandSchema,
  selectionSchema,
  type Command,
  type DailyLevelsStatus,
  type FiveMinuteStatus,
  type Result,
  type State,
  type Frame,
} from "../shared/schemas/ipc";
import { brokers, fixture, fixtureDetail } from "../shared/constants/catalog";
import { safeURL } from "./security/navigation";

app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([
  { scheme: "tradevision-chart", privileges: { standard: true, secure: true } },
  {
    scheme: "tradevision-app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);
const mode = launchMode(
  app.isPackaged,
  process.argv,
  process.env,
  process.ppid,
  app.getPath("userData"),
);
const testProfile = mode.profile;
const realVerification = realVerificationRequested(app.isPackaged, process.argv, mode);
if (testProfile) {
  app.setPath("userData", testProfile);
  watchRunner(process.ppid, () => app.exit(0));
}
let requestAngel: (() => void) | undefined;
const renderer = "tradevision-app://desktop/index.html";
const selector = "tradevision-app://desktop/selection.html";
const rendererRoot = resolve(__dirname, "../../dist");
const preload = resolve(__dirname, "../preload/index.cjs");
const resource = app.isPackaged
  ? join(process.resourcesPath, "chart")
  : resolve(__dirname, "../../resources");

function restrict(target: Session) {
  target.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false),
  );
  target.setPermissionCheckHandler(() => false);
  target.setDevicePermissionHandler(() => false);
  target.on("will-download", (event) => event.preventDefault());
}
async function openChrome(url: string) {
  const target = safeURL(url);
  const candidates = [
    process.env.PROGRAMFILES,
    process.env["PROGRAMFILES(X86)"],
    process.env.LOCALAPPDATA,
  ];
  for (const base of candidates) {
    if (!base) continue;
    const executable = join(
      base,
      "Google",
      "Chrome",
      "Application",
      "chrome.exe",
    );
    try {
      await access(executable);
    } catch {
      continue;
    }
    await new Promise<void>((resolve, reject) => {
      const child = spawn(executable, [target], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
    return;
  }
  throw Error(
    "Chrome could not be located. Open this HTTPS address in your external browser.",
  );
}

async function run() {
  Menu.setApplicationMenu(null);
  const store = new SettingsStore(
    join(app.getPath("userData"), "preferences.json"),
  );
  let settings = await store.load(),
    error = "",
    frame: Frame | null = null,
    lastAlert = 0;
  const layoutStore = new JsonStore(
    join(app.getPath("userData"), "workspace.json"),
    layoutSchema,
    layoutDefaults,
  );
  const layout = await layoutStore.load();
  const display = layout.windowBounds
    ? screen.getDisplayMatching(layout.windowBounds)
    : screen.getPrimaryDisplay();
  const area = display.workArea;
  const initial = fitWindow(
    layout.windowBounds ?? {
      x: area.x + Math.max(0, Math.floor((area.width - 1200) / 2)),
      y: area.y + Math.max(0, Math.floor((area.height - 780) / 2)),
      width: 1200,
      height: 780,
    },
    area,
  );
  const fixtureBrokerSession = mode.fixtures;
  const win = new BrowserWindow({
    ...initial,
    minWidth: Math.min(windowMinimum.width, area.width),
    minHeight: Math.min(windowMinimum.height, area.height),
    show: false,
    resizable: !fixtureBrokerSession,
    maximizable: !fixtureBrokerSession,
    minimizable: !fixtureBrokerSession,
    title: "TradeVision AI",
    backgroundColor: "#0b111a",
    webPreferences: {
      preload,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
    },
  });
  const remote = session.fromPartition(
    fixtureBrokerSession
      ? "tradevision-broker-test"
      : "persist:tradevision-browser",
  );
  if (fixtureBrokerSession) {
    win.on("page-title-updated", (event) => event.preventDefault());
    win.setTitle("TradeVision AI · OFFLINE TEST · Synthetic Broker");
    const origins = new Set(
      brokerAdapters.flatMap((adapter) =>
        adapter.routes.map((route) => route.origin),
      ),
    );
    origins.add("https://mychart.example.test");
    origins.add("https://unverified.example.test");
    const directory = resolve(__dirname, "../../tests/fixtures");
    await remote.protocol.handle("https", async (request) => {
      const url = new URL(request.url);
      if (!origins.has(url.origin) || request.method !== "GET")
        return new Response(null, { status: 404 });
      const script = url.pathname === "/fixture-render.js";
      return new Response(
        await readFile(
          join(directory, script ? "broker.js" : "broker.html"),
          "utf8",
        ),
        {
          headers: {
            "Content-Type": script
              ? "text/javascript; charset=utf-8"
              : "text/html; charset=utf-8",
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-src 'self' https://unverified.example.test; form-action 'none'; base-uri 'none'",
          },
        },
      );
    });
  }
  const local = session.fromPartition("tradevision-fixture");
  for (const target of [remote, local, session.defaultSession])
    restrict(target);
  await protocol.handle("tradevision-app", async (request) => {
    const url = new URL(request.url);
    const path = url.pathname;
    if (
      url.host !== "desktop" ||
      request.method !== "GET" ||
      !/^\/(index\.html|selection\.html|assets\/[\w-]+\.(?:js|css))$/.test(path)
    )
      return new Response(null, { status: 404 });
    const type = path.endsWith(".js")
      ? "text/javascript"
      : path.endsWith(".css")
        ? "text/css"
        : "text/html";
    try {
      return new Response(
        await readFile(join(rendererRoot, path.slice(1)), "utf8"),
        { headers: { "Content-Type": type + "; charset=utf-8" } },
      );
    } catch {
      return new Response(null, { status: 404 });
    }
  });
  await local.protocol.handle("tradevision-chart", async (request) => {
    const name =
      request.url === fixture || request.url === fixtureDetail
        ? "chart.html"
        : request.url === "tradevision-chart://local/chart.js"
          ? "chart.js"
          : "";
    if (!name || request.method !== "GET")
      return new Response(null, { status: 404 });
    return new Response(await readFile(join(resource, name), "utf8"), {
      headers: {
        "Content-Type":
          name === "chart.html"
            ? "text/html; charset=utf-8"
            : "text/javascript; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
      },
    });
  });
  const history = new History(
    () => settings.scanner.storage,
    join(app.getPath("userData"), "screenshots"),
  );
  const projectRoot = app.isPackaged
    ? app.getPath("userData")
    : resolve(__dirname, "../..");
  const reportRoot = testProfile
    ? resolve(testProfile)
    : await access(join(projectRoot, "package.json")).then(
        () => projectRoot,
        () => app.getPath("userData"),
      );
  const reportDirectory = join(reportRoot, "scan-reports");
  let persistence: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(work: () => Promise<T>) => {
    const pending = persistence.then(work);
    persistence = pending.catch(() => undefined);
    return pending;
  };
  let layoutRevision = 0;
  let dailyLevels:
    | { tab: string | null; status: DailyLevelsStatus }
    | undefined;
  const plots: Partial<
    Record<
      "orb" | "fvg" | "scalp" | "bigbar" | "sweep",
      { tab: string | null; status: FiveMinuteStatus }
    >
  > = {};
  const windowInsets = () => {
    if (!win.isMaximized() && !win.isFullScreen()) return noInsets;
    const display = screen.getDisplayMatching(win.getBounds());
    return visibleWindowInsets(
      win.getContentBounds(),
      win.isFullScreen() ? display.bounds : display.workArea,
    );
  };
  const state = (): State => ({
    tabs: [...browser.tabs.items.values()].map((x) => x.tab),
    active: browser.tabs.active,
    offlineBrokerTest: fixtureBrokerSession,
    workspace: layout.workspace,
    window: {
      fullscreen: win.isFullScreen(),
      maximized: win.isMaximized(),
      minimized: win.isMinimized(),
      viewport: browser.viewport,
      insets: windowInsets(),
    },
    layoutRevision,
    region: capture.approval?.region ?? null,
    captureStatus: capture.status,
    dailyLevels:
      dailyLevels?.tab === browser.tabs.active &&
      browser.current?.tab.url === brokers["Angel One"]
        ? dailyLevels?.status
        : undefined,
    orb: plots.orb?.tab === browser.tabs.active ? plots.orb?.status : undefined,
    bigbar:
      plots.bigbar?.tab === browser.tabs.active
        ? plots.bigbar?.status
        : undefined,
    sweep:
      plots.sweep?.tab === browser.tabs.active
        ? plots.sweep?.status
        : undefined,
    scalp:
      plots.scalp?.tab === browser.tabs.active
        ? plots.scalp?.status
        : undefined,
    fvg: plots.fvg?.tab === browser.tabs.active ? plots.fvg?.status : undefined,
    scan: scanner.state,
    settings,
    error,
  });
  const send = (channel: string, value: unknown) => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed())
      win.webContents.send(channel, value);
  };
  const emit = () => send("tradevision:state", state());
  const report = (caught: unknown) => {
    error = caught instanceof Error ? caught.message : String(caught);
    emit();
  };
  const pauseCapture = () => {
    if (
      scanner.state.status === "running" ||
      scanner.state.status === "waiting"
    )
      scanner.control("pause");
  };
  const invalidate = () => {
    selection.close();
    capture.clear();
    pauseCapture();
    emit();
  };
  const browser = new Browser(
    win,
    remote,
    local,
    emit,
    invalidate,
    (site) =>
      (site ? layout.siteZoom[site] : undefined) ?? settings.browser.zoom,
  );
  const refreshLayout = () => {
    layoutRevision++;
    if (browser.bounds) browser.layout(null);
    else invalidate();
  };
  const displayMode = (mode: DisplayMode) => {
    const fullscreen = mode === "fullscreen";
    if (mode !== "fullscreen" && mode !== layout.workspace.mode) {
      layout.workspace = {
        ...layout.workspace,
        mode,
        ...(mode === "chart"
          ? { navCollapsed: true, analysisVisible: true }
          : {}),
        ...(mode === "analysis" ? { analysisVisible: true } : {}),
      };
    }
    if (win.isFullScreen() !== fullscreen) win.setFullScreen(fullscreen);
    refreshLayout();
  };
  const capture = new Capture(
    browser,
    win,
    () => settings.scanner,
    (newFrame, jpeg) => {
      frame = newFrame;
      send("tradevision:frame", frame);
      if (settings.scanner.storage.enabled)
        void enqueue(() => history.save(jpeg, newFrame.time)).catch(report);
      const cfg = settings.scanner.alerts;
      if (Date.now() - lastAlert >= 15_000 && (cfg.desktop || cfg.sound)) {
        lastAlert = Date.now();
        if (cfg.desktop && Notification.isSupported())
          new Notification({
            title: "TradeVision AI",
            body: "Chart screenshot captured",
            silent: true,
          }).show();
        if (cfg.sound) {
          if (cfg.tone === "system") shell.beep();
          else send("tradevision:tone", cfg.tone);
        }
      }
    },
    (preview) => {
      frame = preview;
      send("tradevision:frame", preview);
    },
    emit,
    pauseCapture,
    (detail) => {
      void writeFile(
        join(app.getPath("userData"), "chart-overlay-diagnostic.json"),
        JSON.stringify({ time: new Date().toISOString(), ...detail }, null, 2),
        "utf8",
      ).catch(() => undefined);
    },
  );
  const scanner = new Scanner(
    () => settings.scanner,
    () => !!capture.approval && !selection.contents,
    (automatic, valid) => capture.take(automatic, valid),
    emit,
    async (scan, analysis, ohlc) => {
      await enqueue(() =>
        saveScanReport(
          reportDirectory,
          scan,
          analysis,
          fixtureBrokerSession,
          ohlc,
        ),
      );
    },
  );
  const selection = new Selection(
    win,
    selector,
    preload,
    (rect, valid) => capture.approve(rect, valid),
    () => capture.preview(),
    async () => (await capture.startSelection()).proof.region,
    report,
  );
  const captureMonitor = setInterval(() => {
    if (!selection.contents && !win.isDestroyed() && !win.isMinimized())
      void capture.poll();
  }, 900);
  const shellURL = renderer;
  const authorized = (
    event: IpcMainInvokeEvent,
    id: number | undefined,
    url: string,
  ) =>
    trustedFrame(
      id,
      event.sender.id,
      url,
      event.senderFrame?.url,
      !!event.senderFrame && !event.senderFrame.parent,
    );
  const ok = (more: Partial<Extract<Result, { ok: true }>> = {}): Result => ({
    ok: true,
    ...more,
  });
  let saving = false;
  const indexStore = new JsonStore(
    join(app.getPath("userData"), "indices.json"),
    configSchema,
    indexDefaults,
  );
  const dailyFile = (day: number) =>
    join(app.getPath("userData"), "paper-pick-" + day + ".json");
  const indexScanner = new IndexScanner(
    await indexStore.load(),
    (signal) => {
      const prefs = indexScanner.config.byIndex[signal.index];
      if (prefs.sound) send("tradevision:tone", "bright");
      if (prefs.desktop && Notification.isSupported())
        new Notification({
          title: "TradeVision AI | " + signal.index,
          body:
            signal.strategy +
            " | " +
            signal.direction +
            " | " +
            signal.minutes +
            "m close",
          silent: true,
        }).show();
    },
    (config) => indexStore.save(config),
    undefined,
    undefined,
    {
      load(day) {
        try {
          return dailySchema.parse(
            JSON.parse(readFileSync(dailyFile(day), "utf8")),
          );
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
      },
      save(day, trade) {
        writeFileSync(
          dailyFile(day),
          JSON.stringify(dailySchema.parse(trade)),
          { flag: "wx", mode: 0o600 },
        );
      },
    },
  );
  const indexTimer = setInterval(
    () => void indexScanner.tick().catch(report),
    1000,
  );
  win.once("closed", () => {
    clearInterval(indexTimer);
    indexScanner.dispose();
  });
  let plotting = false;
  let flashLogged = false;
  async function handle(command: Command): Promise<Result> {
    if (command.type === "premiumDiagnostics")
      return { ok: true, diagnostics: await indexScanner.diagnostics(command.test) };
    if (!["state", "bounds"].includes(command.type)) error = "";
    switch (command.type) {
      case "fibV3Draw": {
        if (plotting) throw Error("Chart busy. Retry shortly.");
        plotting = true;
        try {
          const notify = command.alerts && Notification.isSupported()
            ? (symbol: string, message: string) => {
                const study = "profile" in command.config
                  ? command.config.profile === "pulseCombined"
                    ? "Combined Fib · Paper"
                    : command.config.profile === "pulseV42"
                      ? "V4.2 EMA + Fib Enhanced"
                      : "FibPulse Pro 9/21"
                  : "Fib V3 Clean";
                new Notification({ title: study + " · " + symbol, body: message }).show();
              }
            : undefined;
          const fibV3 = await drawFibV3(capture, command.tab, command.clear, command.config, notify);
          return { ok: true, fibV3 };
        } finally {
          plotting = false;
        }
      }
      case "flashWicks": {
        if (plotting) throw Error("Chart busy. Retry shortly.");
        plotting = true;
        try {
          const applied = await showFlashWicks(capture, command.tab);
          const active = browser.current;
          if (!active || active.tab.id !== command.tab) throw Error("Flash tab changed.");
          // Keep at least one device pixel per chart pixel for thin wicks.
          // Only change the open view, preserving the saved site preference.
          const scale = screen.getDisplayMatching(win.getBounds()).scaleFactor;
          const zoom = flashWickZoom(active.tab.zoom, scale);
          if (zoom !== active.tab.zoom) browser.zoom(zoom);
          return { ok: true, flashStatus: applied
            ? "Wicks enabled"
            : "Open chart settings → Symbol → Candles → Wick" };
        } finally {
          plotting = false;
        }
      }
      case "flashDraw": {
        if(plotting)throw Error("Chart busy. Retry shortly.");
        plotting=true;
        try {
          const display = await drawFlash(
            capture, command.tab, command.clear, settings.trading.stop, command.layers, command.clean,
            command.focus, undefined, command.confirmOrb, command.orbPro, command.autoFib, command.fibOnly,
          );
          const flashStatus = display?.status;
          if (mode.flash && !flashLogged && !command.clear && flashStatus) {
            console.info("[INDmoney]", flashStatus);
            flashLogged = true;
          }
          return { ok: true, flashStatus, flashInsight: display?.insight };
        } finally {
          plotting = false;
        }
      }
      case "indChart": {
        if (plotting) throw Error("Chart busy. Retry shortly.");
        plotting=true;
        try {
          return {ok:true,indChart:await loadIndChart(command,indexScanner,settings.trading.stop)};
        } finally { plotting=false; }
      }
      case "chartBacktest": {
        if (plotting) throw Error("Chart scan in progress. Retry the backtest.");
        const option = command.mode === "option-premium" && !command.clear;
        if (option) await indexScanner.verifyPremiumSession();
        if (plotting) throw Error("Chart scan in progress. Retry the backtest.");
        plotting = true;
        const started = Date.now();
        const request = restrictFlashBacktest(command);
        const effective = request.mode && !request.clear
          ? { ...request, risk: request.risk ?? settings.backtestRisk, draw: option ? false : request.draw }
          : request;
        const trace: BacktestTraceEntry[] = [];
        const save = async (chartBacktest?: Awaited<ReturnType<typeof runChartBacktest>>) => {
          if (command.clear) return {};
          try {
            const backtestFiles = await saveBacktestRun(
              join(app.getPath("userData"), "backtest-reports"),
              { request: effective, started, finished: Date.now(), trace, report: chartBacktest },
            );
            return { backtestFiles, backtestFileIssue: backtestFiles.issue };
          } catch {
            return { backtestFileIssue: "Could not save the local backtest report. Check app-profile disk permissions." };
          }
        };
        try {
          const chartBacktest = await runChartBacktest(effective, capture, entry => trace.push(entry), indexScanner);
          if (option && chartBacktest) {
            chartBacktest.premium = await traceStep(entry => trace.push(entry), "premium-history",
              () => indexScanner.historicalPremiumBacktest(chartBacktest, effective.risk ?? settings.backtestRisk, effective.layers),
              undefined, result => ({
                verifiedSessions: result.coverage.filter(day => day.status === "verified").length,
                trades: result.trades.filter(row => row.points !== undefined).length,
              }));
          }
          return { ok: true, chartBacktest, ...await save(chartBacktest) };
        } catch (caught) {
          report(caught);
          return { ok: false, error, ...await save() };
        } finally {
          plotting = false;
        }
      }
      case "openBacktestReports": {
        const directory = join(app.getPath("userData"), "backtest-reports");
        await mkdir(directory, { recursive: true });
        if (await shell.openPath(directory)) throw Error("Could not open the backtest reports folder.");
        return ok({ directory });
      }
      case "chartHistory": {
        if (plotting) throw Error("Chart scan in progress.");
        plotting = true;
        try {
          return { ok: true, chartHistory: await plotViewportHistory(command, capture, indexScanner) };
        } finally {
          plotting = false;
        }
      }
      case "research": {
        if (plotting) throw Error("Chart scan in progress.");
        plotting = true;
        try {
          return {
            ok: true,
            research: await research(command, capture, indexScanner),
          };
        } finally {
          plotting = false;
        }
      }
      case "optionChain":
      case "autoPremium":
        try {
          return command.type === "optionChain"
            ? { ok: true, chainView: await indexScanner.optionChain(command) }
            : { ok: true, ...(await indexScanner.autoPremium(command)) };
        } catch (caught) {
          return {
            ok: false,
            error:
              caught instanceof Error
                ? caught.message
                : "Option data unavailable.",
          };
        }
      case "premiumFeed":
        return { ok: true, premium: await indexScanner.premium(command) };
      case "indexSettings":
      case "indexConnect":
      case "indexAction":
      case "indexImport":
        return { ok: true, indices: await indexScanner.command(command) };
      case "indexInstruments":
        return { ok: true, indexInstruments: await indexScanner.instrumentList() };
      case "indCandles":
        return { ok: true, indFeed: await indCandles(command) };
      case "latestChart": {
        const live = await capture.verify();
        if (live.source !== "angel-one")
          throw Error("Open an Angel One chart.");
        await live.wc.executeJavaScript(
          `(${latestChart.toString()})(${chartAccess.toString()})`,
        );
        return ok();
      }
      case "chartWindow": {
        if (plotting || win.isMinimized() || !win.isVisible()) return ok();
        const live = await capture.verify();
        if (live.source !== "angel-one") return ok();
        const view = await live.wc.executeJavaScript(
          `(${liveWindow.toString()})(${chartAccess.toString()},${chartWindow.toString()})`,
        );
        return ok({ liveKeys: liveKeys(view, Math.floor(Date.now() / 1000)) });
      }
      case "scanStructure": {
        if (plotting) throw Error("A chart drawing operation is already running.");
        plotting = true;
        try {
          await plotStructure(capture, browser.tabs.active ?? undefined);
          return ok();
        } finally {
          plotting = false;
        }
      }
      case "scanOrb":
      case "scanBigBar":
      case "scanSweep":
      case "scanScalp":
      case "scanFvg": {
        const mode =
          command.type === "scanBigBar"
            ? "bigbar"
            : command.type === "scanSweep"
              ? "sweep"
              : command.type === "scanScalp"
                ? "scalp"
                : command.type === "scanOrb"
                  ? "orb"
                  : "fvg";
        if (plotting)
          throw Error("A chart drawing operation is already running.");
        plotting = true;
        const tab = browser.tabs.active;
        plots[mode] = { tab, status: { state: "loading" } };
        emit();
        try {
          const result = await scanFiveMinute(
            capture,
            mode,
            settings.trading.stop,
          );
          const report = await enqueue(() =>
            saveFiveMinuteReport(reportDirectory, result, fixtureBrokerSession),
          );
          plots[mode] = { tab, status: { state: "complete", ...report } };
          emit();
          return ok();
        } catch (caught) {
          const detail =
            caught instanceof Error ? caught.message : String(caught);
          plots[mode] = { tab, status: { state: "failed", error: detail } };
          throw caught;
        } finally {
          plotting = false;
        }
      }
      case "plotDailyLevels": {
        if (plotting)
          throw Error("A chart drawing operation is already running.");
        plotting = true;
        const tab = browser.tabs.active;
        dailyLevels = { tab, status: { state: "loading" } };
        emit();
        try {
          dailyLevels = {
            tab,
            status: {
              state: "plotted",
              levels: await plotDailyLevels(capture),
            },
          };
          emit();
          return ok();
        } catch (caught) {
          const detail =
            caught instanceof Error ? caught.message : String(caught);
          dailyLevels = { tab, status: { state: "failed", error: detail } };
          throw caught;
        } finally {
          plotting = false;
        }
      }
      case "toggleDrawings": {
        const verified = await capture.verify();
        if (command.tab && verified.current.tab.id !== command.tab)
          throw Error("Chart tab changed. Retry drawing visibility.");
        const access = chartAccess.toString();
        await verified.wc.executeJavaScript(
          `(${setDrawingVisibility.toString()})(${access},${JSON.stringify(command.group)},${command.visible},${!!command.researchOnly})`,
        );
        return ok();
      }
      case "state":
        if (frame) send("tradevision:frame", frame);
        return ok({ state: state() });
      case "bounds": {
        // A backtest restores the real native view before requesting candles.
        // Return the applied viewport, not merely acknowledgement of receipt.
        const ack = () => ok({
          layoutAck: {
            revision: layoutRevision,
            viewport: browser.viewport,
            active: browser.tabs.active,
          },
        });
        if (command.revision !== layoutRevision || win.isMinimized())
          return ack();
        const b = command.bounds,
          [width = 0, height = 0] = win.getContentSize();
        browser.layout(
          b && b.x + b.width <= width && b.y + b.height <= height ? b : null,
        );
        emit();
        return ack();
      }
      case "new":
        browser.open(
          command.url || settings.browser.home || undefined,
          settings.browser.zoom,
        );
        break;
      case "fixture":
        browser.open(fixture, settings.browser.zoom, true);
        break;
      case "switch":
        browser.switch(command.id);
        break;
      case "close":
        browser.close(command.id);
        break;
      case "navigate": {
        if (!browser.current || browser.current.adapter.fixture)
          browser.open(command.url, settings.browser.zoom);
        else browser.load(command.url);
        break;
      }
      case "back":
      case "forward":
      case "refresh":
      case "stopLoad":
        browser.action(command.type);
        break;
      case "workspace": {
        const next = { ...layout.workspace, ...command.changes };
        if (JSON.stringify(next) !== JSON.stringify(layout.workspace)) {
          layout.workspace = next;
          refreshLayout();
          await layoutStore.save(layout);
        }
        break;
      }
      case "displayMode":
        displayMode(command.mode);
        await layoutStore.save(layout);
        break;
      case "zoom":
      case "resetZoom": {
        const factor =
          command.type === "zoom" ? command.zoom : settings.browser.zoom;
        const site = browser.zoom(factor);
        if (site) {
          if (command.type === "zoom") layout.siteZoom[site] = factor;
          else delete layout.siteZoom[site];
          await layoutStore.save(layout);
        }
        break;
      }
      case "external":
        await openChrome(browser.current?.tab.url ?? "");
        break;
      case "clearData":
      case "logout": {
        const current = browser.current;
        if (
          command.type === "logout" &&
          !current?.tab.url.startsWith("https://")
        )
          throw Error("Open the broker site before clearing its session.");
        const origin = current?.tab.url.startsWith("https://")
          ? new URL(current.tab.url).origin
          : undefined;
        const confirm = await dialog.showMessageBox(win, {
          type: "question",
          message:
            command.type === "logout"
              ? "Clear the current site session?"
              : "Clear all embedded browser data?",
          detail: "This closes embedded tabs and can sign you out.",
          buttons: ["Cancel", "Clear and sign out"],
          defaultId: 0,
          cancelId: 0,
        });
        if (confirm.response === 1) {
          browser.closeAll();
          await remote.clearStorageData(
            command.type === "logout" && origin ? { origin } : undefined,
          );
          if (command.type === "clearData") {
            await remote.clearCache();
            await remote.clearAuthCache();
          }
          browser.open(undefined, settings.browser.zoom);
        }
        break;
      }
      case "customChart":
      case "select": {
        if (command.type === "customChart") browser.approveCustomChart();
        pauseCapture();
        const { bounds, proof } = await capture.startSelection();
        selection.open(bounds, proof.region, capture.approval?.region ?? null);
        capture.selecting();
        break;
      }
      case "fullTab": {
        if (!settings.scanner.allowFullTab)
          throw Error("Enable full-tab approval in Scanner Settings first.");
        const { bounds, version } = await capture.startSelection();
        const confirm = await dialog.showMessageBox(win, {
          type: "question",
          message: "Approve the entire verified chart tab?",
          detail:
            "Approval applies to this tab, zoom and layout until any of them changes.",
          buttons: ["Cancel", "Approve full tab"],
          cancelId: 0,
          defaultId: 0,
        });
        if (confirm.response === 1) {
          if ((await capture.verify()).version !== version)
            throw Error("The chart changed while permission was requested.");
          await capture.approve({
            x: 0,
            y: 0,
            width: bounds.width,
            height: bounds.height,
          });
          await capture.preview();
        }
        break;
      }
      case "clearRegion":
        invalidate();
        if (scanner.state.status !== "stopped") scanner.control("stop");
        break;
      case "start":
      case "pause":
      case "resume":
      case "stop":
        scanner.control(command.type);
        break;
      case "capture":
        await scanner.take();
        break;
      case "both":
        await scanner.take(true);
        break;
      case "analyze":
        await scanner.analyze();
        break;
      case "settings": {
        if (saving) throw Error("Settings are already being saved.");
        const next = command.settings;
        if (next.browser.home) next.browser.home = safeURL(next.browser.home);
        if (
          next.scanner.storage.directory !== settings.scanner.storage.directory
        )
          throw Error("Use Choose directory to change the storage path.");
        saving = true;
        try {
          await enqueue(async () => {
            await store.save(next);
            settings = next;
          });
          scanner.resetSchedule();
          if (settings.scanner.storage.enabled)
            void enqueue(() => history.prune()).catch(report);
        } finally {
          saving = false;
        }
        break;
      }
      case "chooseDir": {
        const choice = await dialog.showOpenDialog(win, {
          properties: ["openDirectory", "createDirectory"],
        });
        const directory = choice.filePaths[0];
        if (!choice.canceled && directory) {
          if (directory.startsWith("\\\\"))
            throw Error("Choose a local screenshot directory.");
          await enqueue(async () => {
            const next = {
              ...settings,
              scanner: {
                ...settings.scanner,
                storage: { ...settings.scanner.storage, directory },
              },
            };
            await store.save(next);
            settings = next;
          });
          emit();
          return ok({ directory });
        }
        break;
      }
      case "history":
        return ok({ history: await enqueue(() => history.list()) });
      case "historyItem":
        return ok({ frame: await enqueue(() => history.read(command.name)) });
      case "deleteHistory": {
        const result = await dialog.showMessageBox(win, {
          type: "warning",
          message: "Delete saved screenshots in the current directory?",
          buttons: ["Cancel", "Delete screenshots"],
          defaultId: 0,
          cancelId: 0,
        });
        if (result.response === 1) await enqueue(() => history.delete());
        return ok({ history: await enqueue(() => history.list()) });
      }
    }
    emit();
    return ok();
  }
  ipcMain.handle("tradevision:command", async (event, input: unknown) => {
    if (!authorized(event, win.webContents.id, shellURL))
      return { ok: false, error: "Unauthorized application frame." };
    const parsed = commandSchema.safeParse(input);
    if (!parsed.success)
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid request.",
      };
    try {
      return await handle(parsed.data);
    } catch (caught) {
      report(caught);
      return { ok: false, error };
    }
  });
  ipcMain.handle("tradevision:selection", async (event, input: unknown) => {
    if (!authorized(event, selection.contents?.id, selection.url)) return null;
    const parsed = selectionSchema.safeParse(input);
    return parsed.success ? selection.handle(parsed.data) : null;
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.webContents.on("will-attach-webview", (event) => event.preventDefault());
  win.webContents.on("before-input-event", (event, input) => {
    if (
      input.type !== "keyDown" ||
      input.isAutoRepeat ||
      input.control ||
      input.alt ||
      input.meta ||
      input.shift
    )
      return;
    const keys = settings.shortcuts;
    const action =
      input.key === keys.toggle
        ? scanner.state.status === "paused"
          ? "resume"
          : scanner.state.status === "stopped"
            ? "start"
            : "pause"
        : input.key === keys.capture
          ? "capture"
          : input.key === keys.both
            ? "both"
            : input.key === keys.stop
              ? "stop"
              : null;
    if (action) {
      event.preventDefault();
      void handle({ type: action }).catch(report);
    }
  });
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let closing = false;
  const saveWindow = () => {
    const normal = win.getNormalBounds();
    layout.windowBounds = fitWindow(
      normal,
      screen.getDisplayMatching(normal).workArea,
    );
    clearTimeout(saveTimer);
    saveTimer = setTimeout(
      () => void layoutStore.save(layout).catch(report),
      250,
    );
  };
  let lastDisplay = display;
  const updateMonitor = () => {
    const current = screen.getDisplayMatching(win.getBounds());
    const changed =
      lastDisplay.id !== current.id ||
      lastDisplay.scaleFactor !== current.scaleFactor;
    lastDisplay = current;
    if (changed) refreshLayout();
    return current;
  };
  const constrainWindow = () => {
    const current = updateMonitor();
    const work = current.workArea;
    win.setMinimumSize(
      Math.min(windowMinimum.width, work.width),
      Math.min(windowMinimum.height, work.height),
    );
    if (!win.isMaximized() && !win.isFullScreen() && !win.isMinimized()) {
      const bounds = win.getBounds();
      const fitted = fitWindow(bounds, work);
      if (!sameBounds(bounds, fitted)) win.setBounds(fitted);
    }
    saveWindow();
  };
  const displayChanged = () => {
    constrainWindow();
    refreshLayout();
  };
  win.on("resize", () => {
    refreshLayout();
    saveWindow();
  });
  win.on("move", () => {
    updateMonitor();
    saveWindow();
  });
  win.on("moved", constrainWindow);
  win.on("resized", constrainWindow);
  win.on("maximize", refreshLayout);
  win.on("unmaximize", () => {
    constrainWindow();
    refreshLayout();
  });
  win.on("restore", () => {
    constrainWindow();
    refreshLayout();
  });
  win.on("minimize", refreshLayout);
  win.on("hide", refreshLayout);
  win.on("enter-full-screen", refreshLayout);
  win.on("leave-full-screen", () => {
    constrainWindow();
    refreshLayout();
  });
  screen.on("display-metrics-changed", displayChanged);
  screen.on("display-removed", displayChanged);
  win.on("close", (event) => {
    if (closing) {
      clearInterval(captureMonitor);
      invalidate();
      browser.closeAll();
      screen.removeListener("display-metrics-changed", displayChanged);
      screen.removeListener("display-removed", displayChanged);
      return;
    }
    event.preventDefault();
    saveWindow();
    clearTimeout(saveTimer);
    void layoutStore
      .save(layout)
      .catch(report)
      .finally(() => {
        closing = true;
        win.close();
      });
  });
  win.once("ready-to-show", () => {
    // Pin the isolated broker fixture viewport during capture assertions.
    // Window-management behavior is covered separately without this flag.
    if (!fixtureBrokerSession) win.maximize();
    win.show();
  });
  await win.loadURL(renderer);
  const pageURL = startPage(mode, settings.browser.home);
  const openAngel = !testProfile && pageURL === brokers["Angel One"];
  browser.open(pageURL, settings.browser.zoom);
  if (!testProfile)
    requestAngel = () => {
      try {
        const existing = [...browser.tabs.items.values()].find(
          ({ tab, adapter }) =>
            !adapter.fixture &&
            isAngelChart(
              tab.loading || tab.error
                ? tab.url
                : adapter.view.webContents.getURL() || tab.url,
            ),
        );
        if (existing) {
          browser.switch(existing.tab.id);
          if (existing.tab.error) browser.load(brokers["Angel One"]);
        } else browser.open(brokers["Angel One"], settings.browser.zoom);
      } catch (e) {
        report(e);
      }
    };
  if (openAngel) {
    const page = browser.current?.adapter.view.webContents;
    page?.on("did-finish-load", () => {
      const url = new URL(page.getURL());
      if (url.hostname === "www.angelone.in")
        console.info(
          isAngelChart(url.href)
            ? "TradeOne chart page loaded"
            : "Angel One page loaded",
        );
    });
    page?.on("did-fail-load", (_event, code, _desc, _url, main) => {
      if (main && code !== -3) console.error("TradeOne load error", code);
    });
  }
  if (settings.scanner.storage.enabled)
    void enqueue(() => history.prune()).catch(report);
  if (realVerification && !fixtureBrokerSession && !testProfile) {
    // Use the normal authenticated partition. No debugger port, synthetic
    // fixture, credentials, chart capture or scanner operation is requested.
    let completed = false;
    const failure = (detail: string): AngelVerification => ({
      status: "FAIL",
      range: recentCompletedRange(Date.now() / 1000),
      checks: [{ name: "Real chart verification", status: "FAIL", detail }],
    });
    const finish = (result: AngelVerification) => {
      if (completed) return;
      completed = true;
      const code =
        result.status === "PASS" ? 0 : result.status === "PARTIAL" ? 2 : 1;
      writeFileSync(
        1,
        "\nREAL_ANGEL_ONE_VERIFICATION\n" +
          JSON.stringify(result, null, 2) +
          "\n",
      );
      // Normal window close releases the chart and flushes workspace settings.
      // Exit with the verification status only in this explicit mode.
      if (win.isDestroyed()) {
        app.exit(code);
        return;
      }
      win.once("closed", () => app.exit(code));
      win.close();
    };
    win.once("closed", () => {
      if (!completed)
        finish(
          failure("The verification window was closed before completion."),
        );
    });
    async function runRealCheck() {
      console.info(
        "[Angel One] Real chart verification: keep the app visible; select NIFTY or another supported spot index, 1m/5m. Sign in yourself if needed.",
      );
      const deadline = Date.now() + 180000;
      while (!completed && Date.now() < deadline) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const ready = await Promise.race([
            readyAngelChart(capture).catch(() => false),
            new Promise<false>((_, reject) => {
              timer = setTimeout(
                () => reject(Error("Chart readiness probe timed out.")),
                8000,
              );
            }),
          ]);
          if (ready) {
            if (plotting) {
              await delay(1000);
              continue;
            }
            plotting = true;
            console.info(
              "[Angel One] Live chart detected. Verifying completed historical sessions and temporary native drawings.",
            );
            let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
            try {
              const result = await Promise.race([
                verifyAngel(capture, settings.trading.stop),
                new Promise<AngelVerification>((resolve) => {
                  deadlineTimer = setTimeout(
                    () =>
                      resolve(
                        failure(
                          "Broker/chart verification exceeded 120 seconds.",
                        ),
                      ),
                    120000,
                  );
                }),
              ]);
              finish(result);
            } finally {
              clearTimeout(deadlineTimer);
              plotting = false;
            }
            return;
          }
        } finally {
          clearTimeout(timer);
        }
        await delay(1500);
      }
      if (!completed)
        finish(
          failure(
            "No logged-in regular 1m/5m Angel One spot chart was ready within 180 seconds.",
          ),
        );
    }
    void runRealCheck().catch(() =>
      finish(
        failure(
          "Verification could not complete. Retry with the actual chart visible.",
        ),
      ),
    );
  }
}
if (!app.requestSingleInstanceLock()) {
  if (realVerification) {
    console.error("Close all existing TradeVision AI windows, then retry test:angel-one. Your existing normal browser session is reused.");
    app.exit(1);
  } else app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (!testProfile && argv.includes("--angel-one")) {
      if (requestAngel) requestAngel();
      else mode.angel = true;
    }
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app
    .whenReady()
    .then(run)
    .catch((caught) => {
      if (realVerification) {
        console.error("Real Angel One verification could not start. Close existing windows and retry.");
        app.exit(1);
        return;
      }
      if (testProfile) {
        console.error(caught);
        app.exit(1);
        return;
      }
      dialog.showErrorBox("TradeVision AI could not start", String(caught));
      app.quit();
    });
  app.on("window-all-closed", () => app.quit());
}
