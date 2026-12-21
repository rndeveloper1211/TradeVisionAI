import { Candle, IndWatch } from "./IndWatch";
import { BacktestPanel } from "./BacktestPanel";
import {
  BigBarEmaSettings,
  notifyBigBarSignal,
  playBigBarAlertSound,
} from "./BigBarEmaPanel";
import {
  OrbProSettings,
  notifyOrbProSignal,
  playOrbProAlertSound,
} from "./OrbProPanel";
import { DailyPlaybookPopover } from "./DailyPlaybook";
import {
  defaultBigBarEmaConfig,
  type BigBarEmaConfig,
  type BigBarEmaSignal,
} from "../../../shared/research/big-bar-ema";
import {
  defaultOrbProConfig,
  type OrbProConfig,
  type OrbProRangeInfo,
  type OrbProSignal,
} from "../../../shared/research/orb-pro";
import { restoreBacktestViewport, type ChartLayout } from "./backtest-layout";
import { flushSync } from "react-dom";
import type { CandleFeed } from "../../../shared/schemas/ipc";
import {
  Fragment,
  useEffect,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  RotateCcw,
  Square,
  X,
  Plus,
  Lock,
  Globe2,
  ExternalLink,
  Maximize2,
  ChartCandlestick,
  Crosshair,
  Play,
  Pause,
  Camera,
  ScanLine,
  WandSparkles,
  SlidersHorizontal,
  PanelRightOpen,
  Eye,
  EyeOff,
} from "lucide-react";
import { Button } from "../../components/ui/button";
import { brokers, fixture, flashUrl } from "../../../shared/constants/catalog";
import type { Frame, State } from "../../../shared/schemas/ipc";
import type { Send } from "../../services/desktop";
import { Analysis } from "../analysis/Analysis";
import { Research } from "../analysis/Research";
import { defaults as researchDefaults } from "../../../shared/research/config";
import { modules } from "../../../shared/research/engine";
import type {
  ChartHistoryRequest,
  ChartHistoryReport,
  ChartBacktestRequest,
  Request as ResearchRequest,
} from "../../../shared/research/request";
import { dayOpen } from "../../../shared/chart-strategies";
import { trendDirection } from "../../../shared/research/big-bar";
import { bigBarLabels, bigBarStatus, orbConfirmDescription, orbDescription, tradeStrategies } from "../../../shared/research/toolbar-backtest";
import { captureLabels } from "../../../shared/types/capture";
import {
  analysisWidths,
  zoomOptions,
} from "../../../shared/constants/workspace";
import type { DisplayMode } from "../../../shared/schemas/workspace";
import {
  chartBounds,
  preferredAnalysisWidth,
} from "../../../shared/utils/geometry";
import {
  strategies,
  allLayers,
  scanEnabled,
  selectionChange,
  visibleLayers,
  type Selection,
  type VisibilityJob,
  type Layer,
} from "./live-strategies";
const chartUrl = brokers["Angel One"];
const isFlash = (url?: string) =>
  !!url &&
  /^https:\/\/www\.indmoney\.com\/indstocks\/app\/flash\/(?:nifty-50|bank-nifty|nifty-bank|finnifty|midcpnifty|sensex|bankex)\/?$/i.test(
    url,
  );
const flashDefaults = {
  on: true,
  confirmOrb: true,
  clean: true,
  layers: tradeStrategies.map(([key]) => key),
  structure: true,
  orbPro: defaultOrbProConfig as OrbProConfig,
  bigBarEma: defaultBigBarEmaConfig as BigBarEmaConfig,
};
type FlashState = typeof flashDefaults;
function FlashControls({
  tab,
  send,
  paused,
  config,
  change,
}: {
  tab: string;
  send: Send;
  paused: boolean;
  config: FlashState;
  change: (patch: Partial<FlashState>) => void;
}) {
  const { on, layers, structure, clean, confirmOrb, orbPro, bigBarEma } = config;
  const [status, update] = useState(
    "Select regular candles · 1m/5m for strategies",
  );
  const [playbookOpen, setPlaybookOpen] = useState(false);
  const [liveMeta, setLiveMeta] = useState<{
    ema9?: number;
    ema15?: number;
    close?: number;
  }>({});
  const [orbSettingsOpen, setOrbSettingsOpen] = useState(false);
  const [orbSignals, setOrbSignals] = useState<OrbProSignal[]>([]);
  const [orbRanges, setOrbRanges] = useState<OrbProRangeInfo[]>([]);
  const seenOrbIds = useRef<Set<string>>(new Set());
  const orbAlertsReady = useRef(false);
  const [bbSettingsOpen, setBbSettingsOpen] = useState(false);
  const [bbSignals, setBbSignals] = useState<BigBarEmaSignal[]>([]);
  const seenBbIds = useRef<Set<string>>(new Set());
  const bbAlertsReady = useRef(false);
  const retryCount = useRef(0);
  const pending = useRef<Promise<void> | undefined>(undefined);
  const [wickStatus, setWickStatus] = useState("");
  const [restoringWicks, setRestoringWicks] = useState(false);
  useEffect(() => {
    if (!wickStatus) return;
    const timer = setTimeout(() => setWickStatus(""), 6000);
    return () => clearTimeout(timer);
  }, [wickStatus]);
  useEffect(() => {
    if (!on || paused || restoringWicks) return;
    let stopped = false;
    const draw = () => {
      if (pending.current) return;
      pending.current = send({
        type: "flashDraw",
        tab,
        clear: false,
        confirmOrb,
        orbPro,
        bigBarEma,
        layers,
        structure,
        clean,
      })
        .then((r) => {
          if (stopped) return;
          if (!r.ok) {
            if (/chart page is unavailable/i.test(r.error)) {
              retryCount.current++;
              update(
                `Chart unavailable — retrying (${retryCount.current})…`,
              );
            } else {
              retryCount.current = 0;
              update(r.error);
            }
          } else if (r.flashStatus) {
            retryCount.current = 0;
            const info = r.flashInsight;
            if (info) {
              setLiveMeta({
                ema9: info.ema9,
                ema15: info.ema15,
                close: info.close,
              });
            }
            if (info?.orbProSignals) {
              setOrbSignals(info.orbProSignals);
              setOrbRanges(info.orbProRanges ?? []);
              if (orbPro.alertsEnabled && orbAlertsReady.current) {
                for (const s of info.orbProSignals) {
                  if (!seenOrbIds.current.has(s.id) && s.settlement.outcome === "active") {
                    notifyOrbProSignal(s);
                    playOrbProAlertSound(s.side);
                  }
                }
              }
              orbAlertsReady.current = true;
              for (const s of info.orbProSignals) seenOrbIds.current.add(s.id);
            }
            if (info?.bigBarEmaSignals) {
              setBbSignals(info.bigBarEmaSignals);
              if (bigBarEma.alertsEnabled && bbAlertsReady.current) {
                for (const s of info.bigBarEmaSignals) {
                  if (!seenBbIds.current.has(s.id) && s.settlement.outcome === "active") {
                    notifyBigBarSignal(s);
                    playBigBarAlertSound(s.side);
                  }
                }
              }
              bbAlertsReady.current = true;
              for (const s of info.bigBarEmaSignals) seenBbIds.current.add(s.id);
            }
            if (!info || info.resolution > 5) {
              update(r.flashStatus);
              return;
            }
            if (layers.includes("orb") && orbPro.enabled && info.orbProSummary && !layers.includes("bigbar")) {
              const sum = info.orbProSummary;
              const last = info.orbProSignals?.at(-1);
              const parts = [r.flashStatus];
              if (last) {
                parts.unshift(
                  `ORB ${last.setupKind.toUpperCase()} ${last.side === 1 ? "BUY" : "SELL"} ${last.entry.toFixed(2)}`,
                  `SL ${last.stop.toFixed(2)}`,
                  `Target ${last.target.toFixed(2)}`,
                  `1:${last.rewardRatio}`,
                  last.grade + (last.highConviction ? " ★HC" : ""),
                );
              }
              if (sum.totalTrades > 0) {
                parts.push(
                  `ORB Pro ${sum.totalTrades} trade(s) · P&L ${sum.totalPnl >= 0 ? "+" : ""}${sum.totalPnl.toFixed(1)}`,
                );
              }
              update(parts.join(" · "));
              return;
            }
            if (!layers.includes("bigbar")) {
              update(r.flashStatus);
              return;
            }
            if (bigBarEma.enabled && info.bigBarEmaSummary) {
              const sum = info.bigBarEmaSummary;
              const last = info.bigBarEmaSignals?.at(-1);
              const parts = [r.flashStatus];
              if (info.ema9 !== undefined && info.ema15 !== undefined) {
                parts.push(
                  `EMA ${bigBarEma.emaFastPeriod} ${info.ema9.toFixed(2)}`,
                  `EMA ${bigBarEma.emaSlowPeriod} ${info.ema15.toFixed(2)}`,
                );
              }
              if (last) {
                const dir = last.side === 1 ? "BUY" : "SELL";
                parts.unshift(
                  `${dir} ${last.entry.toFixed(2)}`,
                  `SL ${last.stop.toFixed(2)}`,
                  `Target ${last.target.toFixed(2)}`,
                  `1:${last.rewardRatio}`,
                  last.grade + (last.highConviction ? " ★HC" : ""),
                );
              }
              if (sum.totalTrades > 0) {
                parts.push(
                  `BB+EMA ${sum.totalTrades} trade(s) · P&L ${sum.totalPnl >= 0 ? "+" : ""}${sum.totalPnl.toFixed(1)}`,
                );
              }
              update(parts.join(" · "));
              return;
            }
            const { sma9, ema9, ema15, lastBigBar } = info;
            const parts = [r.flashStatus];
            if (info.problem) parts.push(info.problem);
            else if (sma9 !== undefined && ema9 !== undefined && ema15 !== undefined) {
              const trend = trendDirection({ sma9, ema9, ema15 });
              parts.push(
                "Latest MA " + trend,
                "SMA 9 " + sma9.toFixed(2),
                "EMA 9 " + ema9.toFixed(2),
                "EMA 15 " + ema15.toFixed(2),
              );
            } else parts.push(info.excluded ? "Check session data" : "MA warm-up");
            if (lastBigBar) {
              const stamp = (t: number) => new Date((t + 19800) * 1000)
                .toISOString().slice(5, 16).replace("T", " ");
              parts.unshift(
                bigBarLabels[lastBigBar.status] + (lastBigBar.side === 1 ? " Long" : " Short"),
                "Setup close " + stamp(lastBigBar.setupClose) + " IST · " + lastBigBar.close.toFixed(2),
                bigBarStatus(lastBigBar) + (lastBigBar.confirmed ? " " + stamp(lastBigBar.confirmed).slice(-5) + " IST" : ""),
                "Candle " + stamp(lastBigBar.setup).slice(-5),
                "Prior MA " + lastBigBar.priorTrend,
                lastBigBar.rangeMultiple.toFixed(2) + "× median",
                lastBigBar.bodyPercent.toFixed(1) + "% body",
              );
            }
            update(parts.join(" · "));
          }
        })
        .finally(() => {
          pending.current = undefined;
        });
    };
    if (pending.current)
      void pending.current.then(() => {
        if (!stopped) draw();
      });
    else draw();
    const timer = setInterval(draw, 1200);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [tab, send, on, paused, layers, structure, clean, confirmOrb, orbPro, bigBarEma, restoringWicks]);
  const [clearing, setClearing] = useState(false);
  return (
    <>
      <Button
        size="small"
        disabled={clearing}
        onClick={async () => {
          if (!on) {
            change({ on: true });
            update("Checking Flash chart…");
            return;
          }
          change({ on: false });
          setClearing(true);
          try {
            await pending.current;
            const r = await send({ type: "flashDraw", tab, clear: true });
            if (r.ok) {
              setBbSignals([]);
              seenBbIds.current.clear();
              bbAlertsReady.current = false;
              setOrbSignals([]);
              setOrbRanges([]);
              seenOrbIds.current.clear();
              orbAlertsReady.current = false;
              setLiveMeta({});
              retryCount.current = 0;
            }
            update(r.ok ? "Flash drawings cleared" : r.error);
          } finally {
            setClearing(false);
          }
        }}
      >
        {on ? "Stop & clear" : "Auto draw · Flash"}
      </Button>
      <Button
        size="small"
        disabled={paused || clearing || restoringWicks}
        title="Restore high and low wicks. Use 100% zoom when thin lines are below one screen pixel."
        onClick={async () => {
          setRestoringWicks(true);
          setWickStatus("");
          try {
            await pending.current;
            const r = await send({ type: "flashWicks", tab });
            setWickStatus(r.ok ? (r.flashStatus ?? "") : r.error);
          } catch {
            setWickStatus("Could not update wicks. Check chart settings.");
          } finally {
            setRestoringWicks(false);
          }
        }}
      >
        {restoringWicks ? "Updating…" : "Show wicks"}
      </Button>
      <div className="flash-view" role="group" aria-label="Flash marking style">
        {([true, false] as const).map((simple) => (
          <button
            type="button"
            key={String(simple)}
            aria-pressed={clean === simple}
            disabled={clearing}
            title={
              simple
                ? "Group nearby signals and show the latest setup"
                : "Show individual arrows, labels and recent setups"
            }
            onClick={() => change({ clean: simple })}
          >
            {simple ? "Clean" : "Detail"}
          </button>
        ))}
      </div>
      {tradeStrategies.map(([key, name]) => {
        const selected = layers.includes(key);
        return (
          <Fragment key={key}>
            <Button
              size="small"
              className="flash-layer"
              title={
                key === "orb"
                  ? confirmOrb
                    ? orbConfirmDescription
                    : orbDescription
                  : key === "bigbar"
                    ? "Big Bar Pro · EMA 9/15 + EMA 50 + ADX(14) + Supertrend(10,3) · min Grade A · strong close confirm · max 2/day · stop after 1 SL"
                    : undefined
              }
              disabled={clearing}
              aria-pressed={selected}
              variant={selected ? "primary" : undefined}
              onClick={() =>
                change({
                  layers: selected
                    ? layers.filter((k) => k !== key)
                    : [...layers, key],
                })
              }
            >
              {name}
            </Button>
            {key === "orb" && selected && !orbPro.enabled && (
              <Button
                size="small"
                className="flash-layer"
                title={orbConfirmDescription}
                disabled={clearing}
                aria-pressed={confirmOrb}
                variant={confirmOrb ? "primary" : undefined}
                onClick={() => change({ confirmOrb: !confirmOrb })}
              >
                ORB Confirm
              </Button>
            )}
            {key === "orb" && selected && (
              <Button
                size="small"
                className="flash-layer"
                title="Configure Advanced 15m ORB Pro (Breakout + Retest + Momentum + Reversal) & live log"
                disabled={clearing}
                aria-pressed={orbSettingsOpen}
                variant={orbSettingsOpen ? "primary" : undefined}
                onClick={() => {
                  setOrbSettingsOpen((v) => !v);
                  setBbSettingsOpen(false);
                  setPlaybookOpen(false);
                }}
              >
                ORB Pro
              </Button>
            )}
            {key === "bigbar" && selected && (
              <Button
                size="small"
                className="flash-layer"
                title="Configure Big Bar + 9/15 EMA strategy & view live signal log"
                disabled={clearing}
                aria-pressed={bbSettingsOpen}
                variant={bbSettingsOpen ? "primary" : undefined}
                onClick={() => {
                  setBbSettingsOpen((v) => !v);
                  setOrbSettingsOpen(false);
                  setPlaybookOpen(false);
                }}
              >
                BB Settings
              </Button>
            )}
          </Fragment>
        );
      })}
      <Button
        size="small"
        disabled={clearing}
        aria-pressed={structure}
        className="flash-layer"
        variant={structure ? "primary" : undefined}
        onClick={() => change({ structure: !structure })}
      >
        S/R &amp; Zones
      </Button>
      <Button
        size="small"
        disabled={clearing}
        aria-pressed={playbookOpen}
        className="flash-layer"
        variant={playbookOpen ? "primary" : undefined}
        title="Daily Playbook, live Market Regime, IST window & hard risk-rule tracker"
        onClick={() => {
          setPlaybookOpen((v) => !v);
          setOrbSettingsOpen(false);
          setBbSettingsOpen(false);
        }}
      >
        Playbook
      </Button>
      {playbookOpen && (
        <DailyPlaybookPopover
          orbSignals={orbSignals}
          orbRanges={orbRanges}
          bbSignals={bbSignals}
          ema9={liveMeta.ema9}
          ema15={liveMeta.ema15}
          close={liveMeta.close}
          onApplyRoutine={(next) => {
            change({
              layers: next.layers,
              orbPro: next.orbPro,
              bigBarEma: next.bigBarEma,
            });
            update("Daily Pro Routine applied · Max 2/day · Lunch skip · 1 SL stop");
          }}
          onClose={() => setPlaybookOpen(false)}
        />
      )}
      {orbSettingsOpen && layers.includes("orb") && (
        <OrbProSettings
          config={orbPro}
          signals={orbSignals}
          ranges={orbRanges}
          onChange={(patch) =>
            change({ orbPro: { ...orbPro, ...patch } })
          }
          onClose={() => setOrbSettingsOpen(false)}
        />
      )}
      {bbSettingsOpen && layers.includes("bigbar") && (
        <BigBarEmaSettings
          config={bigBarEma}
          signals={bbSignals}
          onChange={(patch) =>
            change({ bigBarEma: { ...bigBarEma, ...patch } })
          }
          onClose={() => setBbSettingsOpen(false)}
        />
      )}
      <div className="flash-readout" role="status" title={wickStatus || status}>
        <strong>{on ? "Flash" : "Paused"}</strong>
        {wickStatus && <strong>{wickStatus}</strong>}
        {status.split(" · ").map((part, i) => (
          <span
            key={i}
            className={
              part.startsWith("SL ")
                ? "flash-stop"
                : part.startsWith("Target ")
                  ? "flash-target"
                  : part.startsWith("Entry ")
                    ? "flash-entry"
                    : undefined
            }
          >
            {part}
          </span>
        ))}
      </div>
    </>
  );
}
type TabControls = {
  selection: Selection;
  hybrid: boolean;
  showHistory: boolean;
  previousSession: boolean;
  pending: Map<string, VisibilityJob>;
  verified: { current: ResearchRequest | undefined };
  history: {
    active: boolean;
    key?: string;
    status: string;
    retryAt: number;
    report?: ChartHistoryReport;
  };
};
const tabControls = new Map<string, TabControls>();
function LiveControls({
  id,
  state,
  send,
  backtesting,
}: {
  id: string;
  backtesting: boolean;
  state: State;
  send: Send;
}) {
  const [controls] = useState<TabControls>(() => {
    const existing = tabControls.get(id);
    if (existing) return existing;
    const fresh = {
      selection: { enabled: [], hidden: [] },
      hybrid: true,
      showHistory: false,
      previousSession: true,
      pending: new Map<string, VisibilityJob>(),
      verified: { current: undefined },
      history: { active: false, status: "", retryAt: 0 },
    };
    tabControls.set(id, fresh);
    return fresh;
  });
  const [selection, select] = useState(controls.selection);
  const { enabled, hidden } = selection;
  const [hybrid, setHybrid] = useState(controls.hybrid);
  const [showHistory, setShowHistory] = useState(controls.showHistory);
  const [previousSession, setPreviousSession] = useState(
    controls.previousSession,
  );
  const pending = controls.pending;
  const verified = controls.verified;
  const history = controls.history;
  const [watch, setWatch] = useState(false);
  const [bar, setBar] = useState<CandleFeed["bars"][number]>();
  const [feed, setFeed] = useState("Checking");
  const [checkDate, setCheckDate] = useState("");
  const check = history.report?.checks?.find((c) => c.date === checkDate);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState<Layer[]>([]);
  const [changing, setChanging] = useState(false);
  const keys = useRef<Partial<Record<Layer, string>>>({});
  const busy = useRef(false);
  const mounted = useRef(true);
  const loading = state.tabs.find((t) => t.id === id)?.loading;
  const drawing =
    state.dailyLevels?.state === "loading" ||
    allLayers.some(
      (g) =>
        g !== "levels" && g !== "structure" && state[g]?.state === "loading",
    );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    controls.selection = selection;
    controls.hybrid = hybrid;
    controls.showHistory = showHistory;
    controls.previousSession = previousSession;
  }, [controls, selection, hybrid, showHistory, previousSession]);
  useEffect(() => {
    if (backtesting) {
      keys.current = {};
      history.key = undefined;
      setBar(undefined);
      setFeed("Backtest · Toolbar updates paused");
      return;
    }
    if (loading) {
      keys.current = {};
      history.key = undefined;
      setBar(undefined);
      setFeed("Waiting");
      return;
    }
    if (
      !enabled.length &&
      !watch &&
      !verified.current &&
      !history.active &&
      !pending.size
    )
      return;
    let cancelled = false;
    async function clearHistory() {
      if (!history.active) return true;
      const result = await send({
        type: "chartHistory",
        tab: id,
        layers: [],
        includeHistory: false,
        clear: true,
      });
      if (result.ok) {
        history.active = false;
        history.key = undefined;
        history.status = "";
        history.retryAt = 0;
      }
      return result.ok;
    }
    async function refresh() {
      if (
        cancelled ||
        busy.current ||
        (!enabled.length &&
          !watch &&
          !verified.current &&
          !history.active &&
          !pending.size)
      )
        return;
      busy.current = true;
      try {
        // Serialize visibility commands behind any in-flight drawing scan.
        // Retry failed hides; never let a late refresh recreate a disabled layer.
        let visibilityStatus = "";
        for (const [key, job] of [...pending]) {
          try {
            const result = await send({ ...job, tab: id });
            if (cancelled) return;
            if (result.ok && pending.get(key) === job) pending.delete(key);
            if (!result.ok)
              visibilityStatus = " · Drawing visibility update pending";
          } catch {
            if (cancelled) return;
            visibilityStatus = " · Drawing visibility update pending";
          }
        }
        if (!enabled.length && verified.current) {
          const result = await send({ ...verified.current, clear: true });
          if (cancelled) return;
          if (result.ok) verified.current = undefined;
          else {
            setFeed("Drawing cleanup pending · " + result.error);
            return;
          }
        }
        if (!enabled.length && history.active && !(await clearHistory())) {
          setFeed("History cleanup pending");
          return;
        }
        if (cancelled) return;
        if (!enabled.length && !watch) {
          setFeed(
            visibilityStatus
              ? visibilityStatus.slice(3)
              : "Stopped · Drawings hidden",
          );
          return;
        }
        const r = await send({ type: "chartWindow" });
        if (cancelled) return;
        if (!r.ok || !r.liveKeys) {
          if (hybrid && verified.current)
            await send({ ...verified.current, clear: true });
          await clearHistory();
          setBar(undefined);
          setFeed(r.ok ? "Waiting" : r.error);
          return;
        }
        const live = r.liveKeys;
        const primary = Number(live.resolution);
        const regularStrategies = primary === 1 || primary === 5;
        async function viewport(
          layers: Layer[],
          includeHistory: boolean,
          excludeOpen?: number,
        ) {
          if (!layers.some((g) => !hidden.includes(g))) {
            history.report = undefined;
            return (await clearHistory()) ? "" : " · History cleanup pending";
          }
          const q: ChartHistoryRequest = {
            type: "chartHistory",
            structureSource: hybrid ? "Hybrid" : "Angel",
            precisionSweep: true,
            tab: id,
            layers,
            hiddenLayers: hidden,
            includeHistory,
            showAllSetups: showHistory,
            excludeOpen,
            stopPoints: state.settings.trading.stop,
          };
          const key = JSON.stringify([
            live.historyRange ?? live.structure,
            // Completed historical sessions do not require a new broker
            // request on every current candle. Structure on current higher
            // frames refreshes at each newly closed candle.
            excludeOpen === undefined ? live.historyClose : null,
            q,
          ]);
          const now = Date.now();
          if (history.key === key && now < history.retryAt)
            return history.status;
          history.active = true;
          history.report = undefined;
          history.key = key;
          history.retryAt = now + 15000;
          const result = await send(q);
          if (cancelled) {
            await clearHistory();
            return "";
          }
          if (!result.ok || !result.chartHistory) {
            history.status =
              " · History: " + (result.ok ? "Waiting" : result.error);
            return history.status;
          }
          const report = result.chartHistory;
          history.report = report;
          const format = (date: number) =>
            new Intl.DateTimeFormat("en-IN", {
              timeZone: "Asia/Kolkata",
              day: "2-digit",
              month: "short",
            }).format(new Date(date * 1000));
          history.status =
            (report.indSessions === undefined
              ? " · History (Angel One refs): "
              : " · S/R INDmoney matched " +
                report.indSessions +
                " sessions · Angel refs: ") +
            report.sessions +
            " sessions · " +
            report.setups +
            " setups" +
            (report.first !== undefined && report.last !== undefined
              ? " · " + format(report.first) + "–" + format(report.last)
              : "") +
            (report.skipped
              ? " · " + report.skipped + " incomplete/unverified"
              : "") +
            (report.compact ? " · Compact: zoom in for every setup" : "") +
            (report.issue ? " · " + report.issue : "");
          history.retryAt = now + (report.issue ? 15000 : 120000);
          return history.status;
        }
        if (hybrid && enabled.length) {
          setBar(undefined);
          if (
            !regularStrategies ||
            live.feed === "History" ||
            live.latestVisible === false
          ) {
            if (verified.current) {
              const result = await send({ ...verified.current, clear: true });
              if (result.ok) verified.current = undefined;
              else {
                setFeed("Live drawing cleanup pending");
                return;
              }
            }
            if (cancelled) return;
            const historyLayers = regularStrategies
              ? previousSession
                ? enabled
                : []
              : enabled.filter((g) => g === "structure");
            const status = await viewport(historyLayers, previousSession);
            if (cancelled) return;
            setFeed(
              (regularStrategies
                ? "Historical viewport · No live signals or daily selection"
                : primary + "m · S/R & Zones · Hybrid signals require 1m/5m") +
                status +
                visibilityStatus,
            );
            return;
          }
          const request: ResearchRequest = {
            type: "research",
            mode: "Hybrid",
            tab: id,
            follow: true,
            draw: true,
            paper: true,
            toolbar: true,
            precisionSweep: true,
            showHistory,
            previousSession: false,
            hiddenLayers: hidden,
            indices: ["NIFTY 50"],
            settings: { ...researchDefaults, primary },
            layers: enabled,
            stopPoints: state.settings.trading.stop,
            selected: modules
              .filter(
                (_, i) =>
                  (i === 4 && enabled.includes("bigbar")) ||
                  (i === 0 && enabled.includes("orb")) ||
                  (i === 2 && enabled.includes("levels")) ||
                  (i === 3 && enabled.includes("sweep")) ||
                  (i === 8 && enabled.includes("fvg")),
              )
              .map((m) => m.name),
          };
          if (!request.selected.length) request.selected = [modules[8]!.name];
          verified.current = request;
          const result = await send(request);
          if (cancelled) {
            await send({ ...request, clear: true });
            return;
          }
          const report = result.ok ? result.research?.[0] : undefined;
          const last = report?.run?.bars.at(-1);
          const historyStatus = await viewport(
            previousSession ? enabled : [],
            previousSession,
            report?.run && last && !report.issue
              ? dayOpen(last.time)
              : undefined,
          );
          if (cancelled) return;
          if (!report || !last || report.issue) {
            setFeed(
              "Hybrid · " +
                (result.ok
                  ? (report?.issue ?? "Waiting for verified candles")
                  : result.error) +
                " · Signals withheld" +
                historyStatus +
                visibilityStatus,
            );
            return;
          }
          if (report.historyView) {
            setBar(undefined);
            setFeed(
              report.index +
                " · Historical viewport · No live signals or daily selection" +
                historyStatus +
                visibilityStatus,
            );
            return;
          }
          setBar({ ...last, time: last.time + primary * 60 });
          if (report.historical || report.chartOnly) {
            const closedAt = new Intl.DateTimeFormat("en-IN", {
              timeZone: "Asia/Kolkata",
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
              hourCycle: "h23",
            }).format(
              new Date(
                (report.historical ? report.asOf : last.time + primary * 60) *
                  1000,
              ),
            );
            setFeed(
              report.index +
                (report.chartOnly
                  ? " · Chart-only preview (Angel One) · "
                  : " · Hybrid matched · ") +
                (report.historical ? "Historical · " : "Closed bar · ") +
                closedAt +
                " IST · " +
                report.overlay +
                (report.chartOnly
                  ? " · Hybrid signals withheld · No daily selection · " +
                    report.chartOnly
                  : " · No live signals or daily selection") +
                historyStatus +
                visibilityStatus,
            );
            return;
          }
          const pick = report.pick;
          const confirmations =
            report.run?.signals.filter(
              (s) => s.confirmed === last.time + primary * 60,
            ) ?? [];
          setFeed(
            report.index +
              " · Hybrid matched · INDmoney REST · " +
              (Math.floor(Date.now() / 1000) - last.time - primary * 60) +
              "s since close · WS " +
              report.socket +
              (report.liveBar ? " · LTP " + report.liveBar.close : "") +
              " · " +
              (confirmations.length
                ? confirmations
                    .map(
                      (s) => s.strategy + (s.side === 1 ? " Long" : " Short"),
                    )
                    .join(", ")
                : "No new confirmed setup") +
              " · " +
              (pick
                ? "Daily locked: " +
                  pick.index +
                  " " +
                  pick.strategy +
                  " " +
                  pick.direction +
                  " " +
                  pick.score +
                  "/100"
                : (report.dailyIssue ?? "No daily selection")) +
              historyStatus +
              visibilityStatus,
          );
          return;
        }
        const structureStatus = await viewport(
          enabled.filter((g) => g === "structure"),
          true,
        );
        if (cancelled) return;
        setBar(r.liveKeys.candle);
        setFeed(
          r.liveKeys.symbol +
            " · " +
            r.liveKeys.resolution +
            "m · " +
            r.liveKeys.feed +
            (r.liveKeys.feed === "History" ? " · Historical chart" : "") +
            structureStatus +
            visibilityStatus,
        );
        setPaused(r.liveKeys.scalp === null);
        const errors = await scanEnabled(
          visibleLayers({ enabled, hidden }).filter((g) => g !== "structure"),
          r.liveKeys,
          keys.current,
          send,
          () => cancelled,
        );
        if (!cancelled) setFailed(errors);
      } catch {
        if (!cancelled) setFeed("Chart unavailable · retrying");
      } finally {
        busy.current = false;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    enabled,
    loading,
    backtesting,
    send,
    watch,
    hybrid,
    showHistory,
    previousSession,
    hidden,
    id,
    pending,
    verified,
    history,
    state.settings.trading.stop,
  ]);
  const applySelection = (next: Selection) => {
    selectionChange(selection, next, hybrid, pending);
    const before = visibleLayers(selection);
    for (const group of visibleLayers(next))
      if (!before.includes(group)) delete keys.current[group];
    setPaused(false);
    setFailed([]);
    setFeed("Checking");
    controls.selection = next;
    select(next);
  };
  const changeEnabled = (next: Layer[], showAll = false) =>
    applySelection({
      enabled: next,
      hidden: showAll ? [] : hidden.filter((group) => next.includes(group)),
    });
  return (
    <>
      <Button
        size="small"
        disabled={backtesting || changing || loading || drawing}
        title="Reload the current Angel One index or CE/PE chart and show the latest session"
        onClick={async () => {
          setChanging(true);
          try {
            const r = await send({ type: "latestChart" });
            if (r.ok && mounted.current) {
              keys.current = {};
              history.key = undefined;
              setBar(undefined);
              setFeed("Checking");
              if (!enabled.length) setWatch(true);
            }
          } finally {
            setChanging(false);
          }
        }}
      >
        Latest candles
      </Button>
      {hybrid &&
      enabled.includes("structure") &&
      !hidden.includes("structure") &&
      history.report?.checks?.length ? (
        <>
          <select
            aria-label="S/R checks by date"
            style={{ maxWidth: 220 }}
            value={check?.date ?? ""}
            onChange={(e) => setCheckDate(e.target.value)}
          >
            <option value="">
              S/R checks · {history.report.indSessions ?? 0}/
              {history.report.checks.length} matched
            </option>
            {history.report.checks.map((c) => (
              <option key={c.date} value={c.date}>
                {c.date} · {c.reason}
              </option>
            ))}
          </select>
          {check && (
            <small>
              Angel {history.report.resolution}m chart/ref {check.angel}/
              {check.reference} · IND 1m {check.ind}/{check.expected} · Missing{" "}
              {check.missing}
              {check.firstMissing
                ? " · First " + check.firstMissing + " IST"
                : ""}{" "}
              · OHLC differences {check.ind > 0 ? check.different : "—"} · Max Δ{" "}
              {check.ind > 0 ? check.maxDelta.toFixed(4) : "—"}
            </small>
          )}
        </>
      ) : null}
      <select
        aria-label="Chart strategy source"
        value={hybrid ? "Hybrid" : "Angel One"}
        disabled={backtesting || !!enabled.length}
        onChange={(e) => {
          keys.current = {};
          setHybrid(e.target.value === "Hybrid");
        }}
      >
        <option value="Hybrid">Hybrid · INDmoney → Angel</option>
        <option>Angel One</option>
      </select>
      <Button
        size="small"
        variant="primary"
        disabled={
          backtesting ||
          changing ||
          loading ||
          (enabled.length === allLayers.length && !hidden.length)
        }
        title="Follow all chart strategies and market structure on this tab"
        onClick={() => changeEnabled(allLayers, true)}
      >
        Live All
      </Button>
      {hybrid && !!enabled.length && (
        <Button
          size="small"
          aria-pressed={previousSession}
          disabled={backtesting || loading || changing}
          title="Plot all verified loaded trading sessions in the visible chart range; scroll or zoom to review older history"
          onClick={() => setPreviousSession((value) => !value)}
        >
          Visible history · {previousSession ? "ON" : "OFF"}
        </Button>
      )}
      {hybrid && !!enabled.length && (
        <Button
          size="small"
          aria-pressed={showHistory}
          disabled={backtesting || loading || changing}
          title="Latest session: active vs past references. Visible older sessions: compact per strategy vs every confirmed setup (zoom in when crowded)."
          onClick={() => setShowHistory((value) => !value)}
        >
          {showHistory ? "Past setups · ON" : "Active setups"}
        </Button>
      )}
      {!enabled.length && !watch && (
        <Button
          size="small"
          disabled={backtesting || loading}
          onClick={() => {
            setFeed("Checking");
            setBar(undefined);
            setWatch(true);
          }}
        >
          Watch candles
        </Button>
      )}
      {(enabled.length > 0 ||
        watch ||
        pending.size > 0 ||
        !!verified.current ||
        history.active) && (
        <>
          <Button
            size="small"
            disabled={backtesting || changing}
            onClick={() => {
              setWatch(false);
              setBar(undefined);
              void changeEnabled([]);
            }}
          >
            Stop live
          </Button>
          <span role="status" style={{ padding: "0 5px", fontSize: 11 }}>
            {enabled.length > 0 &&
              enabled.length +
                "/" +
                allLayers.length +
                " on · " +
                (hidden.length ? hidden.length + " hidden · " : "")}
            {feed}
            {bar && <Candle bar={bar} />}
          </span>
        </>
      )}
      {strategies.map(([group, label, , hint]) => {
        const on = enabled.includes(group),
          visible = on && !hidden.includes(group);
        const status = on
          ? group === "scalp" && paused
            ? " · 1m/5m"
            : !visible
              ? " · ON · Hidden"
              : failed.includes(group)
                ? " · Retry"
                : " · ON"
          : "";
        return (
          <div key={group} style={{ display: "flex", alignItems: "center" }}>
            <Button
              size="small"
              disabled={backtesting || changing || loading}
              aria-pressed={on}
              title={hint}
              style={
                on
                  ? { color: "var(--tv-accent)", borderColor: "currentColor" }
                  : undefined
              }
              onClick={() =>
                void changeEnabled(
                  on ? enabled.filter((g) => g !== group) : [...enabled, group],
                )
              }
            >
              {label}
              {group === "bigbar" && on && " + EMA 9/15"}
              {status}
            </Button>
            <Icon
              disabled={!on || backtesting || changing || loading}
              label={(visible ? "Hide " : "Show ") + label}
              onClick={() =>
                applySelection({
                  enabled,
                  hidden: visible
                    ? [...hidden, group]
                    : hidden.filter((g) => g !== group),
                })
              }
            >
              {visible ? <Eye /> : <EyeOff />}
            </Icon>
          </div>
        );
      })}
    </>
  );
}
export const modes = {
  smart: "Smart Auto",
  fixed: "Fixed Interval",
  manual: "Manual",
} as const;
export const ist = (date: number | null | undefined) =>
  date
    ? new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(date)
    : "—";
function Icon({
  label,
  children,
  onClick,
  disabled = false,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      title={label}
      aria-label={label}
      size="icon"
      variant="ghost"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
export function Workspace({
  state,
  frame,
  send,
  settings,
  premium,
  connectionError,
  onBacktestBusy,
}: {
  state: State;
  connectionError: string;
  frame: Frame | null;
  send: Send;
  settings: () => void;
  premium: () => void;
  onBacktestBusy: (busy: boolean) => void;
}) {
  const active = state.tabs.find((t) => t.id === state.active);
  const [indOpen, setIndOpen] = useState(false);
  const [backtestTab, setBacktestTab] = useState<string>();
  const [flashTabs, setFlashTabs] = useState<Record<string, FlashState>>({});
  const flash = isFlash(active?.url);
  const flashReport = isFlash(
    state.tabs.find((t) => t.id === backtestTab)?.url,
  );
  const [backtestScreen, setBacktestScreen] = useState<
    "chart" | "report" | "running"
  >("chart");
  const [backtestProgress, setBacktestProgress] = useState("");
  const backtestRunning = backtestScreen === "running";
  const reportVisible = backtestScreen === "report" && !!backtestTab;
  const backtesting = backtestScreen !== "chart";
  const prefs = state.workspace;
  const full = state.window.fullscreen;
  const [chartMax, setChartMax] = useState(false);
  const panelVisible =
    prefs.analysisVisible && !full && !chartMax && !backtestRunning;
  const [url, setURL] = useState(active?.url ?? "");
  useEffect(() => {
    for (const id of tabControls.keys())
      if (!state.tabs.some((t) => t.id === id && t.url === chartUrl))
        tabControls.delete(id);
  }, [state.tabs]);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const dragStart = useRef<{ x: number; width: number; latest: number } | null>(
    null,
  );
  const widthKey =
    prefs.mode === "chart"
      ? "chartWidth"
      : prefs.mode === "analysis"
        ? "focusedWidth"
        : "analysisWidth";
  const area = useRef<HTMLDivElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const lastBounds = useRef("");
  const sendRef = useRef(send);
  const revision = useRef(state.layoutRevision);
  const viewState = useRef({
    reportVisible,
    active,
    minimized: state.window.minimized,
  });
  const runningBacktest = useRef(false);
  const mounted = useRef(true);
  sendRef.current = send;
  revision.current = state.layoutRevision;
  viewState.current = {
    reportVisible,
    active,
    minimized: state.window.minimized,
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (runningBacktest.current) onBacktestBusy(false);
    };
  }, [onBacktestBusy]);
  const measureLayout = useCallback((): ChartLayout => {
    const view = viewState.current;
    const el = area.current;
    return {
      revision: revision.current,
      tab:
        mounted.current &&
        view.active &&
        (view.active.url === chartUrl || isFlash(view.active.url)) &&
        !view.active.loading
          ? view.active.id
          : null,
      bounds:
        !el || view.reportVisible || view.minimized
          ? null
          : chartBounds(
              el.getBoundingClientRect(),
              window.innerWidth,
              window.innerHeight,
            ),
    };
  }, []);
  const nextFrame = () =>
    new Promise<void>((resolve) => {
      // Bound the transition if a minimized window stops animation frames.
      const frame = requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      });
      const timer = window.setTimeout(() => {
        cancelAnimationFrame(frame);
        resolve();
      }, 150);
    });
  const runOnChart = async (request: ChartBacktestRequest) => {
    if (runningBacktest.current || !request.tab)
      return {
        ok: false as const,
        error: "Select the original chart and retry.",
      };
    runningBacktest.current = true;
    try {
      flushSync(() => {
        setBacktestProgress(
          request.clear
            ? "Clearing backtest markings…"
            : "Backtest running · Keep the chart, timeframe and window unchanged.",
        );
        setBacktestScreen("running");
        onBacktestBusy(true);
      });
      await restoreBacktestViewport(
        request.tab,
        measureLayout,
        (layout) =>
          sendRef.current({
            type: "bounds",
            bounds: layout.bounds,
            revision: layout.revision,
          }),
        nextFrame,
      );
      if (!mounted.current) throw Error("The chart workspace was closed.");
      return await sendRef.current(request);
    } catch (caught) {
      return {
        ok: false as const,
        error:
          caught instanceof Error
            ? caught.message
            : "Could not restore the chart for backtesting.",
      };
    } finally {
      runningBacktest.current = false;
      if (mounted.current) {
        setBacktestScreen("report");
        onBacktestBusy(false);
      }
    }
  };
  useEffect(() => setURL(active?.url ?? ""), [active?.id, active?.url]);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    let raf = 0;
    const publish = () => {
      const { bounds, revision: current } = measureLayout();
      const key = JSON.stringify([current, bounds]);
      if (key !== lastBounds.current) {
        lastBounds.current = key;
        void sendRef.current({ type: "bounds", bounds, revision: current });
      }
    };
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(publish);
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (workspace.current) observer.observe(workspace.current);
    window.addEventListener("resize", update);
    el.addEventListener("layout-sync", update);
    update();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", update);
      el.removeEventListener("layout-sync", update);
      lastBounds.current = "";
      void sendRef.current({
        type: "bounds",
        bounds: null,
        revision: revision.current,
      });
    };
  }, [measureLayout]);
  useLayoutEffect(() => {
    area.current?.dispatchEvent(new Event("layout-sync"));
  }, [
    state.layoutRevision,
    prefs.navCollapsed,
    prefs.mode,
    panelVisible,
    full,
    reportVisible,
    backtestRunning,
    state.window.minimized,
  ]);
  useLayoutEffect(() => {
    strip.current
      ?.querySelector<HTMLElement>('[data-active="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [state.active, state.layoutRevision, panelVisible]);
  useEffect(() => {
    const tabs = strip.current;
    if (!tabs) return;
    const scroll = (event: WheelEvent) => {
      if (
        !event.deltaX &&
        event.deltaY &&
        tabs.scrollWidth > tabs.clientWidth &&
        !event.ctrlKey
      ) {
        event.preventDefault();
        tabs.scrollLeft += event.deltaY;
      }
    };
    tabs.addEventListener("wheel", scroll, { passive: false });
    return () => tabs.removeEventListener("wheel", scroll);
  }, []);
  useEffect(() => {
    const shortcuts = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        backtesting ||
        event.repeat ||
        event.defaultPrevented ||
        event.altKey ||
        event.metaKey ||
        (target instanceof HTMLElement &&
          target.closest(
            "input,textarea,select,[contenteditable]:not([contenteditable=false])",
          ))
      )
        return;
      const key = event.key.toLowerCase();
      if (
        !event.ctrlKey &&
        !event.shiftKey &&
        (key === "f11" || (key === "escape" && full))
      ) {
        event.preventDefault();
        void sendRef.current({
          type: "displayMode",
          mode: full ? prefs.mode : "fullscreen",
        });
      } else if (event.ctrlKey && event.shiftKey && key === "a" && !full) {
        event.preventDefault();
        void sendRef.current({
          type: "workspace",
          changes: { analysisVisible: !prefs.analysisVisible },
        });
      } else if (event.ctrlKey && !event.shiftKey && key === "0" && active) {
        event.preventDefault();
        void sendRef.current({ type: "resetZoom" });
      }
    };
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [full, prefs.mode, prefs.analysisVisible, active?.id, backtesting]);
  const togglePanel = () =>
    void send({
      type: "workspace",
      changes: { analysisVisible: !panelVisible },
    });
  const clampWidth = (width: number) =>
    Math.min(
      analysisWidths.maximum,
      Math.max(analysisWidths.minimum, Math.round(width)),
    );
  const saveWidth = (width: number) =>
    void send({
      type: "workspace",
      changes: { [widthKey]: clampWidth(width) },
    });
  const shownWidth = dragWidth ?? preferredAnalysisWidth(prefs);
  const beginDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const width = workspace.current
      ?.querySelector(".analysis")
      ?.getBoundingClientRect().width;
    if (!width) return;
    dragStart.current = { x: event.clientX, width, latest: width };
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const updateDrag = (event: PointerEvent<HTMLDivElement>) => {
    const start = dragStart.current;
    if (!start) return;
    start.latest = clampWidth(start.width + start.x - event.clientX);
    setDragWidth(start.latest);
  };
  const endDrag = (commit: boolean) => {
    const start = dragStart.current;
    dragStart.current = null;
    if (commit && start && Math.abs(start.latest - start.width) >= 1)
      saveWidth(start.latest);
    setDragWidth(null);
  };
  const displayMode = full ? "fullscreen" : prefs.mode;
  const error =
    connectionError || state.error || state.scan.error || active?.error;
  const scan = state.scan;
  const scanning = scan.status === "running" || scan.status === "waiting";
  const canCapture = !!state.region && state.captureStatus.state !== "approved";
  return (
    <div
      className="work"
      data-full={full}
      data-chart-max={chartMax}
      data-backtest-screen={backtestScreen}
    >
      {backtestRunning && (
        <div className="backtest-run-header" role="status">
          {backtestProgress}
        </div>
      )}
      <div className="workspace-tools" inert={backtestRunning}>
        <div className="scanner-bar" aria-label="Scanner controls">
          <div
            className={"status-pill " + (scanning ? "positive" : "")}
            title={`Scanner ${scan.status}`}
          >
            <i />
            <span>{scan.status === "waiting" ? "Waiting" : scan.status}</span>
          </div>
          <Button
            size="small"
            variant="primary"
            title={
              scanning
                ? "Pause scanner"
                : scan.status === "paused"
                  ? "Resume scanner"
                  : "Start Scanner"
            }
            aria-label={
              scanning
                ? "Pause scanner"
                : scan.status === "paused"
                  ? "Resume scanner"
                  : "Start Scanner"
            }
            disabled={!canCapture || state.settings.scanner.mode === "manual"}
            onClick={() =>
              void send({
                type: scanning
                  ? "pause"
                  : scan.status === "paused"
                    ? "resume"
                    : "start",
              })
            }
          >
            {scanning ? <Pause size={14} /> : <Play size={14} />}{" "}
            <span>
              {scanning
                ? "Pause"
                : scan.status === "paused"
                  ? "Resume"
                  : "Start Scanner"}
            </span>
          </Button>
          <Icon
            label="Stop Scanner"
            disabled={scan.status === "stopped"}
            onClick={() => void send({ type: "stop" })}
          >
            <Square />
          </Icon>
          <span className="divider" />
          <Button
            size="small"
            disabled={!canCapture}
            title="Capture Now"
            aria-label="Capture Now"
            onClick={() => void send({ type: "capture" })}
          >
            <Camera size={15} /> <span>Capture Now</span>
          </Button>
          <Button
            size="small"
            disabled={!scan.last}
            title="Analyze Now"
            aria-label="Analyze Now"
            onClick={() => void send({ type: "analyze" })}
          >
            <ScanLine size={15} /> <span>Analyze Now</span>
          </Button>
          <Button
            size="small"
            disabled={!canCapture}
            title="Capture & Analyze"
            aria-label="Capture & Analyze"
            onClick={() => void send({ type: "both" })}
          >
            <WandSparkles size={15} /> <span>Capture &amp; Analyze</span>
          </Button>
          <span className="divider" />
          <Button
            size="small"
            title={canCapture ? "Change Region" : "Select Region"}
            aria-label={canCapture ? "Change Region" : "Select Region"}
            onClick={() => void send({ type: "select" })}
            disabled={!active?.url || active.loading}
          >
            <Crosshair size={15} />{" "}
            <span>{canCapture ? "Change Region" : "Select Region"}</span>
          </Button>
          {state.settings.scanner.allowFullTab && (
            <Icon
              label="Approve Full Tab"
              onClick={() => void send({ type: "fullTab" })}
            >
              <Maximize2 />
            </Icon>
          )}
          {canCapture && (
            <Icon
              label="Clear Region"
              onClick={() => void send({ type: "clearRegion" })}
            >
              <X />
            </Icon>
          )}
          <Icon label="Scanner Settings" onClick={settings}>
            <SlidersHorizontal />
          </Icon>
        </div>
        <div className="display-controls">
          <Button
            size="small"
            className="max-chart-btn"
            variant={chartMax ? "primary" : undefined}
            aria-pressed={chartMax}
            title={
              chartMax
                ? "Show tabs, address bar & telemetry"
                : "Maximize chart space (hide tabs, address bar & telemetry)"
            }
            onClick={() => setChartMax((v) => !v)}
          >
            <Maximize2 size={12} />
            <span>{chartMax ? "Exit Max" : "Max Chart"}</span>
          </Button>
          {!full && (
            <Icon
              label={
                panelVisible
                  ? "Hide AI analysis (Ctrl+Shift+A)"
                  : "Show AI analysis (Ctrl+Shift+A)"
              }
              onClick={togglePanel}
            >
              <PanelRightOpen />
            </Icon>
          )}
          <select
            aria-label="Workspace mode"
            value={displayMode}
            onChange={(e) =>
              void send({
                type: "displayMode",
                mode: e.target.value as DisplayMode,
              })
            }
          >
            <option value="standard">Standard Mode</option>
            <option value="chart">Chart Focus Mode</option>
            <option value="fullscreen">Full Screen Chart Mode</option>
            <option value="analysis">Analysis Focus Mode</option>
          </select>
        </div>
      </div>
      <div
        className="split"
        ref={workspace}
        style={
          panelVisible
            ? {
                gridTemplateColumns: `minmax(0,1fr) 7px min(${shownWidth}px, 48%)`,
              }
            : undefined
        }
      >
        <section className="browser" aria-label="Embedded browser">
          <div className="tabs-bar" inert={backtestRunning}>
            <div
              className="tab-strip"
              ref={strip}
              role="tablist"
              aria-label="Browser tabs"
            >
              {state.tabs.map((tab) => (
                <div
                  className="tab-wrap"
                  key={tab.id}
                  data-active={state.active === tab.id}
                >
                  <button
                    role="tab"
                    aria-selected={state.active === tab.id}
                    title={tab.title}
                    onClick={() => void send({ type: "switch", id: tab.id })}
                  >
                    <Globe2 size={14} />
                    <span>{tab.loading ? "Loading…" : tab.title}</span>
                  </button>
                  <Icon
                    label={`Close ${tab.title}`}
                    onClick={() => void send({ type: "close", id: tab.id })}
                  >
                    <X />
                  </Icon>
                </div>
              ))}
            </div>
            <Icon label="New tab" onClick={() => void send({ type: "new" })}>
              <Plus />
            </Icon>
          </div>
          <form
            className="address"
            inert={backtestRunning}
            onSubmit={(e) => {
              e.preventDefault();
              void send({ type: "navigate", url });
            }}
          >
            <Icon
              label="Back"
              disabled={!active?.back}
              onClick={() => void send({ type: "back" })}
            >
              <ArrowLeft />
            </Icon>
            <Icon
              label="Forward"
              disabled={!active?.forward}
              onClick={() => void send({ type: "forward" })}
            >
              <ArrowRight />
            </Icon>
            <Icon
              label={active?.loading ? "Stop loading" : "Refresh"}
              disabled={!active?.url}
              onClick={() =>
                void send({ type: active?.loading ? "stopLoad" : "refresh" })
              }
            >
              {active?.loading ? <X /> : <RotateCw />}
            </Icon>
            <label className="url">
              {active?.secure ? (
                <Lock size={14} aria-label="HTTPS connection" />
              ) : (
                <Globe2 size={14} />
              )}
              <input
                aria-label="Address bar"
                value={url}
                onChange={(e) => setURL(e.target.value)}
                placeholder="Enter an HTTPS address"
              />
            </label>
            <Button size="small" type="submit">
              Go
            </Button>
            <select
              aria-label="Browser zoom"
              value={active?.zoom ?? state.settings.browser.zoom}
              disabled={!active}
              onChange={(e) =>
                void send({ type: "zoom", zoom: Number(e.target.value) })
              }
            >
              {[
                ...new Set([
                  ...zoomOptions,
                  active?.zoom ?? state.settings.browser.zoom,
                ]),
              ]
                .sort((a, b) => a - b)
                .map((zoom) => (
                  <option key={zoom} value={zoom}>
                    {Math.round(zoom * 100)}%
                  </option>
                ))}
            </select>
            <Icon
              label="Reset browser zoom (Ctrl+0)"
              disabled={!active}
              onClick={() => void send({ type: "resetZoom" })}
            >
              <RotateCcw />
            </Icon>
            <Icon
              label="Open in Chrome"
              disabled={!active?.url.startsWith("https://")}
              onClick={() => void send({ type: "external" })}
            >
              <ExternalLink />
            </Icon>
          </form>
          <div
            className={flash ? "broker-row flash-row" : "broker-row"}
            inert={backtestRunning}
          >
            {state.offlineBrokerTest && (
              <strong style={{ color: "var(--tv-warning)" }}>
                OFFLINE TEST · No live prices
              </strong>
            )}
            <Button
              size="small"
              title="CE/PE strategy settings and backtests"
              onClick={premium}
            >
              <SlidersHorizontal size={13} /> Settings
            </Button>
            {active && (active.url === chartUrl || flash) && (
              <Button
                size="small"
                variant={backtesting ? "primary" : undefined}
                aria-expanded={reportVisible}
                disabled={backtestRunning || active.loading}
                onClick={() => {
                  setBacktestTab(active.id);
                  setBacktestScreen("report");
                }}
              >
                {backtestRunning ? "Backtest running…" : "Backtest"}
              </Button>
            )}
            {active && flash && (
              <FlashControls
                key={active.id}
                tab={active.id}
                send={send}
                paused={backtesting || active.loading}
                config={flashTabs[active.id] ?? flashDefaults}
                change={(patch) =>
                  setFlashTabs((tabs) => ({
                    ...tabs,
                    [active.id]: {
                      ...(tabs[active.id] ?? flashDefaults),
                      ...patch,
                    },
                  }))
                }
              />
            )}
            {active?.url === chartUrl && (
              <LiveControls
                key={active.id}
                id={active.id}
                backtesting={backtesting}
                state={state}
                send={send}
              />
            )}
            <Button
              size="small"
              aria-expanded={indOpen}
              onClick={() => setIndOpen(!indOpen)}
            >
              {indOpen ? "Close IND live" : "IND live"}
            </Button>
            {!flash && (
              <Button
                size="small"
                onClick={() =>
                  void send({
                    type: "new",
                    url: flashUrl,
                  })
                }
              >
                IND Flash
              </Button>
            )}
            {Object.entries(brokers).map(([name, target]) => (
              <Button
                size="small"
                className={
                  ["INDmoney", "Angel One", "Groww", "Zerodha"].includes(name)
                    ? "broker-primary"
                    : "broker-secondary"
                }
                key={name}
                title={
                  name === "INDmoney"
                    ? "Open INDmoney and select Login"
                    : undefined
                }
                onClick={() => void send({ type: "new", url: target })}
              >
                {name}
              </Button>
            ))}
            <select
              aria-label="Open broker shortcut"
              value=""
              onChange={(e) => {
                if (e.target.value)
                  void send({ type: "new", url: e.target.value });
              }}
            >
              <option value="">Brokers</option>
              {Object.entries(brokers).map(([name, target]) => (
                <option key={name} value={target}>
                  {name}
                </option>
              ))}
            </select>
            <Button
              size="small"
              className="custom-chart"
              title="Verify this HTTPS page as a Custom Chart"
              disabled={!active?.url.startsWith("https://") || active.loading}
              onClick={() => void send({ type: "customChart" })}
            >
              Custom Chart
            </Button>
          </div>
          {indOpen && !backtestRunning && (
            <IndWatch send={send} close={() => setIndOpen(false)} />
          )}
          <div className="viewport" ref={area} data-viewport>
            {!active?.url && (
              <div className="browser-home">
                <div className="home-icon">
                  <ChartCandlestick size={30} />
                </div>
                <h2>Open a chart to get started</h2>
                <p>
                  Choose a broker above or open the synthetic chart to try the
                  scanner.
                </p>
                <Button
                  variant="primary"
                  onClick={() => void send({ type: "fixture" })}
                >
                  <ChartCandlestick size={16} /> Open local chart
                </Button>
              </div>
            )}
          </div>
        </section>
        {panelVisible && (
          <>
            <div
              className="splitter"
              role="separator"
              aria-label="Resize analysis panel"
              aria-orientation="vertical"
              aria-valuemin={analysisWidths.minimum}
              aria-valuemax={analysisWidths.maximum}
              aria-valuenow={shownWidth}
              tabIndex={0}
              onPointerDown={beginDrag}
              onPointerMove={updateDrag}
              onPointerUp={(event) => {
                updateDrag(event);
                endDrag(true);
              }}
              onLostPointerCapture={() => endDrag(false)}
              onPointerCancel={() => endDrag(false)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  const width =
                    workspace.current
                      ?.querySelector(".analysis")
                      ?.getBoundingClientRect().width ?? shownWidth;
                  saveWidth(width + (e.key === "ArrowLeft" ? 16 : -16));
                }
              }}
            />
            <Analysis
              research={
                <Research
                  key={active?.id + "-" + active?.url}
                  tab={active?.id}
                  send={send}
                />
              }
              frame={frame}
              scan={state.scan}
              dailyLevels={state.dailyLevels}
              orb={state.orb}
              bigbar={state.bigbar}
              sweep={state.sweep}
              scalp={state.scalp}
              fvg={state.fvg}
              onCollapse={togglePanel}
            />
          </>
        )}
      </div>
      <div className="telemetry">
        {[state.bigbar, state.sweep, state.scalp, state.orb, state.fvg].map(
          (result) =>
            result?.state === "complete" && (
              <span key={result.filename} role="status" title={result.filename}>
                {result.detail}
              </span>
            ),
        )}
        {!panelVisible && state.dailyLevels?.state === "plotted" && (
          <span role="status">
            Daily levels plotted · {state.dailyLevels.levels.session}
          </span>
        )}
        <span
          className="capture-status"
          role="status"
          data-state={state.captureStatus.state}
          title={state.captureStatus.detail}
        >
          {captureLabels[state.captureStatus.state]}
        </span>
        <span role="alert" className="telemetry-error" title={error}>
          {error}
        </span>
        <span>
          Mode <b>{modes[state.settings.scanner.mode]}</b>
        </span>
        <label>
          Interval{" "}
          <input
            className="interval-inline"
            key={state.settings.scanner.interval}
            type="number"
            min={1}
            max={3600}
            aria-label="Capture interval in seconds"
            defaultValue={state.settings.scanner.interval}
            onBlur={(e) => {
              const interval = e.currentTarget.valueAsNumber;
              if (
                Number.isInteger(interval) &&
                interval >= 1 &&
                interval <= 3600 &&
                interval !== state.settings.scanner.interval
              )
                void send({
                  type: "settings",
                  settings: {
                    ...state.settings,
                    scanner: { ...state.settings.scanner, interval },
                  },
                });
              else
                e.currentTarget.value = String(state.settings.scanner.interval);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />{" "}
          s
        </label>
        <span title={active?.title}>
          Tab{" "}
          <b>
            {active?.url === fixture ? "Local Chart" : (active?.title ?? "—")}
          </b>
        </span>
        <span>
          Last <b>{ist(scan.last)}</b>
        </span>
        <span>
          Next <b>{ist(scan.next)}</b>
        </span>
        <span>
          Captured <b>{scan.total}</b>
        </span>
        <span>
          Skipped <b>{scan.skipped}</b>
        </span>
        <span>
          Processing{" "}
          <b>{scan.duration === null ? "—" : `${scan.duration} ms`}</b>
        </span>
      </div>
      {backtestTab && (
        <div
          className="backtest-screen"
          hidden={!reportVisible}
          inert={state.window.viewport !== null}
          data-backtest-report
        >
          <BacktestPanel
            key={backtestTab + (flashReport ? "-flash" : "-angel")}
            flash={flashReport}
            confirmOrb={flashReport && (flashTabs[backtestTab] ?? flashDefaults).confirmOrb}
            orbPro={flashReport ? (flashTabs[backtestTab] ?? flashDefaults).orbPro : undefined}
            bigBarEma={flashReport ? (flashTabs[backtestTab] ?? flashDefaults).bigBarEma : undefined}
            initialLayers={
              flashReport ? flashTabs[backtestTab]?.layers : undefined
            }
            tab={backtestTab}
            stopPoints={state.settings.trading.stop}
            settings={state.settings}
            send={send}
            runOnChart={runOnChart}
            onClose={() => setBacktestScreen("chart")}
          />
        </div>
      )}
    </div>
  );
}
