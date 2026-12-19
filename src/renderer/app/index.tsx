import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createRoot } from "react-dom/client";
import { Provider, useDispatch, useSelector } from "react-redux";
import {
  Activity,
  LayoutDashboard,
  Globe2,
  ScanLine,
  BrainCircuit,
  Workflow,
  Layers3,
  Wallet,
  History,
  FileBarChart2,
  Settings2,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Radio,
  ArrowUpRight,
  CandlestickChart,
  Clock3,
  FlaskConical,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { terminal, store, type RootState } from "../store/store";
import { desktop, type Send } from "../services/desktop";
import { themes } from "../theme/tokens";
import { Workspace, ist, modes } from "../features/browser/Workspace";
import { Analysis } from "../features/analysis/Analysis";
import { Settings, Strategies } from "../features/settings/Settings";
import "../styles/app.css";
import { OptionChain } from "../features/premium/OptionChain";
import type { ChainIntent, Overlay } from "../../shared/chain";
import { AlgoPanel } from "../features/premium/AlgoPanel";
import { PremiumPanel } from "../features/premium/PremiumPanel";
import { IndexDashboard } from "../features/indices/IndexDashboard";
import {IndChart} from "../features/indices/IndChart";
const nav = [
  ["Dashboard", LayoutDashboard],
  ["Trading Browser", Globe2],
  ["IND Chart", Activity],
  ["Index Scanner", CandlestickChart],
  ["Chart Scanner", ScanLine],
  ["AI Analysis", BrainCircuit],
  ["Strategies", Workflow],
  ["Option Chain", Layers3],
  ["Paper Trading", Wallet],
  ["Backtesting", History],
  ["Reports", FileBarChart2],
  ["Settings", Settings2],
] as const;
type Page = (typeof nav)[number][0];
function App() {
  const dispatch = useDispatch(),
    { snapshot: state, frame } = useSelector((x: RootState) => x.terminal);
  const [intent, setIntent] = useState<ChainIntent>();
  const [overlay, setOverlay] = useState<Overlay>();
  const [algoState, setAlgoState] = useState("");
  const [backtestBusy, setBacktestBusy] = useState(false);
  const backtestLock = useRef(false);
  const lockBacktest = useCallback((busy: boolean) => {
    backtestLock.current = busy;
    setBacktestBusy(busy);
  }, []);
  const [page, setPage] = useState<Page>("Trading Browser"),
    [clock, setClock] = useState(Date.now()),
    [connection, setConnection] = useState("");
  const send = useCallback<Send>(
    async (command) => {
      try {
        const r = await desktop.command(command);
        if (r.ok) {
          if (r.state) dispatch(terminal.snapshot(r.state));
          if (command.type !== "bounds") setConnection("");
        } else if (command.type !== "bounds") setConnection(r.error);
        return r;
      } catch {
        const error =
          "The desktop connection was interrupted. Restart TradeVision AI.";
        setConnection(error);
        return { ok: false, error };
      }
    },
    [dispatch],
  );
  useEffect(() => {
    const unsubscribeState = desktop.onState((value) =>
      dispatch(terminal.snapshot(value)),
    );
    const unsubscribeFrame = desktop.onFrame((value) =>
      dispatch(terminal.frame(value)),
    );
    const unsubscribeTone = desktop.onTone((tone) => {
      const ctx = new AudioContext(),
        speaker = ctx.createOscillator(),
        gain = ctx.createGain();
      speaker.frequency.value = tone === "soft" ? 440 : 740;
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      speaker.connect(gain);
      gain.connect(ctx.destination);
      speaker.start();
      speaker.stop(ctx.currentTime + 0.19);
      speaker.onended = () => void ctx.close();
    });
    void desktop
      .command({ type: "state" })
      .then((r) => {
        if (r.ok && r.state) dispatch(terminal.snapshot(r.state));
      })
      .catch(() => setConnection("Could not connect to the desktop process."));
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => {
      unsubscribeState();
      unsubscribeFrame();
      unsubscribeTone();
      clearInterval(timer);
    };
  }, [dispatch]);
  const go = (next: Page) => {
    if (backtestLock.current) return;
    setPage(next);
    setConnection("");
  };

  const navCollapsed = state?.workspace.navCollapsed;
  const fullscreen = state?.window.fullscreen;
  useEffect(() => {
    const toggleNavigation = (event: KeyboardEvent) => {
      if (
        backtestBusy ||
        navCollapsed === undefined ||
        fullscreen ||
        event.defaultPrevented ||
        event.repeat ||
        !event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.metaKey ||
        event.key.toLowerCase() !== "b"
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          "input,textarea,select,[contenteditable]:not([contenteditable=false])",
        )
      )
        return;
      event.preventDefault();
      void send({
        type: "workspace",
        changes: { navCollapsed: !navCollapsed },
      });
    };
    window.addEventListener("keydown", toggleNavigation);
    return () => window.removeEventListener("keydown", toggleNavigation);
  }, [navCollapsed, fullscreen, send, backtestBusy]);
  if (!state)
    return (
      <div className="loading-app" role="status">
        {connection || "Starting TradeVision AI…"}
      </div>
    );
  const style = Object.fromEntries(
    Object.entries(themes[state.settings.theme]).map(([key, value]) => [
      `--tv-${key}`,
      value,
    ]),
  ) as CSSProperties;
  const { insets } = state.window;
  Object.assign(style, {
    paddingLeft: insets.left,
    paddingTop: insets.top,
    paddingRight: insets.right,
    paddingBottom: insets.bottom,
  });
  const collapsed = state.workspace.navCollapsed;
  const browserPage = page === "Trading Browser";
  const full = browserPage && state.window.fullscreen;
  const Icon = nav.find((item) => item[0] === page)?.[1] ?? Activity;
  return (
    <div
      className="terminal"
      data-theme={state.settings.theme}
      style={style}
      data-collapsed={collapsed}
      data-immersive={full}
    >
      {!full && (
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-mark">
              <Activity size={23} />
            </div>
            <div className="brand-text">
              <b>
                TradeVision <em>AI</em>
              </b>
              <span>Chart workstation</span>
            </div>
          </div>
          <div className="nav-label">WORKSPACE</div>
          <nav aria-label="Main navigation">
            {nav.map(([title, Symbol]) => (
              <button
                key={title}
                onClick={() => go(title)}
                disabled={backtestBusy}
                data-algo={
                  title === "Paper Trading" && algoState
                    ? algoState === "Confirm entry"
                      ? "pending"
                      : "running"
                    : undefined
                }
                title={
                  title === "Paper Trading" && algoState
                    ? "Paper Trading · " + algoState
                    : title
                }
                aria-label={title}
                aria-current={page === title ? "page" : undefined}
              >
                <Symbol size={17} />
                <span>{title}</span>
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <Button
              variant="ghost"
              className="nav-toggle"
              disabled={backtestBusy}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() =>
                void send({
                  type: "workspace",
                  changes: { navCollapsed: !collapsed },
                })
              }
            >
              {collapsed ? (
                <PanelLeftOpen size={17} />
              ) : (
                <PanelLeftClose size={17} />
              )}
              <span>Collapse sidebar</span>
            </Button>
          </div>
        </aside>
      )}
      <main className="main">
        {!browserPage && (
          <div className="topbar">
            <div>
              <span>TradeVision AI</span>
              <span className="crumb">/</span>
              <b>{page}</b>
            </div>
            <div>
              <ShieldCheck size={15} />
              <span>Local processing</span>
              <span className="clock">
                <Clock3 size={14} />
                {ist(clock)} IST
              </span>
            </div>
          </div>
        )}
        {page !== "Trading Browser" &&
          connection &&
          connection !== state.error && (
            <div className="connection" role="alert">
              {connection}
            </div>
          )}
        <AlgoPanel
          visible={page === "Paper Trading"}
          settings={() => go("Backtesting")}
          scanner={() => go("Index Scanner")}
          report={setAlgoState}
          intent={intent}
          consume={setIntent}
          onOverlay={setOverlay}
        />
        {page === "Paper Trading" ? null : page === "Trading Browser" ? (
          <Workspace
            state={state}
            connectionError={connection}
            frame={frame}
            send={send}
            settings={() => go("Chart Scanner")}
            premium={() => go("Backtesting")}
            onBacktestBusy={lockBacktest}
          />
        ) : page === "IND Chart" ? (
          <IndChart send={send} connect={()=>go("Index Scanner")} risk={state.settings.backtestRisk}/>
        ) : page === "Option Chain" ? (
          <OptionChain
            scanner={() => go("Index Scanner")}
            busy={!!algoState}
            overlay={overlay}
            algo={(v) => {
              setIntent(v);
              go("Paper Trading");
            }}
          />
        ) : page === "Backtesting" ? (
          <PremiumPanel send={send} scanner={() => go("Index Scanner")} />
        ) : page === "Index Scanner" ? (
          <IndexDashboard
            browser={() => go("Trading Browser")}
            send={send}
            now={Math.floor(clock / 1000)}
          />
        ) : page === "Settings" || page === "Chart Scanner" ? (
          <Settings
            key={page}
            state={state}
            send={send}
            scannerOnly={page === "Chart Scanner"}
            goToBrowser={() => go("Trading Browser")}
          />
        ) : page === "AI Analysis" ? (
          <div className="page">
            <div className="page-head">
              <h1>AI Analysis</h1>
            </div>
            <Analysis
              frame={frame}
              scan={state.scan}
              dailyLevels={state.dailyLevels}
              orb={state.orb}
              bigbar={state.bigbar}
              sweep={state.sweep}
              scalp={state.scalp}
              fvg={state.fvg}
              standalone
            />
          </div>
        ) : page === "Strategies" ? (
          <Strategies state={state} send={send} />
        ) : page === "Dashboard" ? (
          <div className="page">
            <div className="page-head">
              <div>
                <div className="eyebrow">WORKSPACE</div>
                <h1>Dashboard</h1>
              </div>
              <Button variant="primary" onClick={() => go("Trading Browser")}>
                Open Trading Browser <ArrowUpRight size={15} />
              </Button>
            </div>
            <div className="dashboard-metrics">
              {[
                ["Screenshots captured", state.scan.total],
                ["Duplicates skipped", state.scan.skipped],
                ["Capture mode", modes[state.settings.scanner.mode]],
                ["Last capture (IST)", ist(state.scan.last)],
              ].map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
            <div className="module">
              <CandlestickChart size={28} />
              <h2>Chart Scanner</h2>
              <p>
                {state.region
                  ? "Chart region approved"
                  : "Choose a chart and approve the region to begin."}
              </p>
              <Button onClick={() => go("Chart Scanner")}>
                Capture and Scanning Settings
              </Button>
            </div>
          </div>
        ) : (
          <div className="page">
            <div className="page-head">
              <h1>{page}</h1>
            </div>
            <div className="module">
              <Icon size={30} />
              <h2>{page}</h2>
              <p>Not Implemented</p>
            </div>
          </div>
        )}
        {!browserPage && (
          <footer className="statusbar">
            <span>
              <Radio size={13} />{" "}
              {state.scan.status === "running"
                ? "Scanner running"
                : `Scanner ${state.scan.status}`}
            </span>
            <span className="status-right">
              <FlaskConical size={13} /> Phase 1 <span>·</span>{" "}
              {state.scan.analysis}
            </span>
          </footer>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <App />
  </Provider>,
);
