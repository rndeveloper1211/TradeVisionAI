import { BigBarChecks } from "./BigBarChecks";
import { BigBarEmaSummaryView } from "./BigBarEmaPanel";
import { OrbProSummaryView } from "./OrbProPanel";
import { StrategyComparisonPanel } from "./DailyPlaybook";
import { BacktestAnalytics } from "./BacktestAnalytics";
import type { NiftyPresetGuide } from "../../../shared/research/daily-playbook";
import {
  MonthlyBreakdownCalendar,
  MonthPickerBar,
  type MonthRange,
} from "./MonthlyCalendar";
import {
  bigBarEmaPresets,
  defaultBigBarEmaConfig,
  mapPremiumToIndex,
  type BigBarEmaConfig,
  type BigBarEmaPreset,
} from "../../../shared/research/big-bar-ema";
import {
  defaultOrbProConfig,
  orbProPresets,
  type OrbProConfig,
  type OrbProPreset,
} from "../../../shared/research/orb-pro";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import type { Send } from "../../services/desktop";
import type { ChartBacktestRequest } from "../../../shared/research/request";
import type { Result } from "../../../shared/schemas/ipc";
import type { Settings } from "../../../shared/schemas/settings";
import {
  defaultBacktestRisk,
  backtestRiskSchema,
  type BacktestMode,
  type BacktestRisk,
} from "../../../shared/research/backtest-risk";
import {
  backtestBatches,
  backtestPresets,
  presetRange,
  type BacktestPreset,
  outcomeText,
  orbDescription,
  orbConfirmDescription,
  sessionDate,
  tradeStrategies,
  type BacktestReport,
  type BacktestFiles,
  type TradeLayer,
} from "../../../shared/research/toolbar-backtest";
import "./backtest.css";

const fmt = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : value.toFixed(2);
const timestamp = (time: number | undefined) =>
  time === undefined
    ? "—"
    : new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(time * 1000));

export function BacktestPanel({
  tab,
  flash = false,
  confirmOrb = false,
  orbPro,
  bigBarEma,
  initialLayers,
  stopPoints,
  send,
  onClose,
  runOnChart,
  settings,
}: {
  tab: string;
  flash?: boolean;
  confirmOrb?: boolean;
  orbPro?: OrbProConfig;
  bigBarEma?: BigBarEmaConfig;
  initialLayers?: TradeLayer[];
  stopPoints: number;
  send: Send;
  onClose: () => void;
  runOnChart: (request: ChartBacktestRequest) => Promise<Result>;
  settings: Settings;
}) {
  const today = sessionDate(Date.now() / 1000);
  const [from, setFrom] = useState(() => presetRange("7d").from);
  const [to, setTo] = useState(() => presetRange("7d").to);
  const [preset, setPreset] = useState<BacktestPreset | "custom" | "">("");
  const [layers, setLayers] = useState<TradeLayer[]>(
    () => initialLayers ?? tradeStrategies.map(([key]) => key),
  );
  const [history, setHistory] = useState<"chart" | "indstocks">("chart");
  const rest = flash && history === "indstocks";
  useEffect(() => {
    if (initialLayers) setLayers(initialLayers);
  }, [initialLayers]);
  const [draw, setDraw] = useState(true);
  const [mode, setMode] = useState<BacktestMode>("index");
  const [risk, setRisk] = useState<BacktestRisk>(() => ({
    ...defaultBacktestRisk,
    ...settings.backtestRisk,
  }));
  const [orbConfig, setOrbConfig] = useState<OrbProConfig>(
    () => orbPro ?? defaultOrbProConfig,
  );
  const [orbPreset, setOrbPreset] = useState<OrbProPreset>("allConfirm");
  useEffect(() => {
    if (orbPro) setOrbConfig(orbPro);
  }, [orbPro]);
  const [bbConfig, setBbConfig] = useState<BigBarEmaConfig>(
    () => bigBarEma ?? defaultBigBarEmaConfig,
  );
  const [bbPreset, setBbPreset] = useState<BigBarEmaPreset>("balanced");
  const [calendarStrategy, setCalendarStrategy] = useState<"all" | "Big Bar" | "15m ORB">("all");
  useEffect(() => {
    if (bigBarEma) setBbConfig(bigBarEma);
  }, [bigBarEma]);
  const [riskMessage, setRiskMessage] = useState("");
  const [savingRisk, setSavingRisk] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [health, setHealth] =
    useState<import("../../../shared/schemas/ipc").PremiumDiagnostics>();
  const [connecting, setConnecting] = useState(false);
  const needsConnection = rest || mode === "option-premium";
  const blocked =
    needsConnection &&
    (!health?.connected ||
      (mode === "option-premium" && !health.verified) ||
      health.testing ||
      connecting);
  useEffect(() => {
    if (!needsConnection) return;
    let active = true;
    const poll = async () => {
      try {
        const result = await send({ type: "premiumDiagnostics", test: false });
        if (active) setHealth(result.ok ? result.diagnostics : undefined);
      } catch {
        if (active) setHealth(undefined);
      }
    };
    void poll();
    const timer = setInterval(
      () => void poll(),
      busy || connecting ? 500 : 3000,
    );
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [needsConnection, send, busy, connecting]);
  async function connect(action: "connect" | "disconnect" | "test") {
    setConnecting(true);
    setError("");
    try {
      if (action !== "test") {
        const token = input.current?.value.trim() ?? "";
        if (input.current) input.current.value = "";
        if (action === "connect" && (!token || /\s/.test(token))) {
          setError("Enter the raw access token without a Bearer prefix.");
          return;
        }
        const result = await send(
          action === "connect"
            ? { type: "indexConnect", token }
            : { type: "indexAction", action: "disconnect" },
        );
        if (!result.ok) {
          setError(result.error);
          return;
        }
      }
      const response = await send({
        type: "premiumDiagnostics",
        test: action !== "disconnect",
      });
      if (response.ok) setHealth(response.diagnostics);
      else setError(response.error);
    } catch {
      setError("Could not check INDmoney. Retry the connection.");
    } finally {
      setConnecting(false);
    }
  }
  const running = useRef(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<BacktestReport>();
  const [files, setFiles] = useState<BacktestFiles>();
  const [fileIssue, setFileIssue] = useState("");
  const [filter, setFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("all");
  const [page, setPage] = useState(0);
  const pageSize = 100;
  const filteredTrades = useMemo(
    () =>
      (report?.premium?.trades ?? report?.trades ?? []).filter(
        (t) =>
          (filter === "all" || t.strategy === filter) &&
          (dateFilter === "all" || sessionDate(t.confirmed - 1) === dateFilter),
      ),
    [report, filter, dateFilter],
  );
  const analyticsTrades = useMemo(() => {
    const rawTrades = report?.premium?.trades ?? report?.trades ?? [];
    const orbKind = new Map(
      (report?.orbProSignals ?? []).map((s) => [
        `${s.strategy}/${s.confirmed}`,
        s.setupKind,
      ]),
    );
    return rawTrades.map((t) => ({
      strategy: t.strategy,
      setupKind: orbKind.get(`${t.strategy}/${t.confirmed}`),
      confirmed: t.confirmed,
      points: t.points,
      netInr: "netInr" in t ? t.netInr : undefined,
    }));
  }, [report]);
  const pageCount = Math.max(1, Math.ceil(filteredTrades.length / pageSize));
  async function run(
    range = { from, to },
    clear = false,
    plot = draw,
    bbOverride?: BigBarEmaConfig,
    orbOverride?: OrbProConfig,
    layersOverride?: TradeLayer[],
  ) {
    if (running.current || savingRisk || (!clear && blocked)) return;
    running.current = true;
    setBusy(true);
    setError("");
    const activeLayers = layersOverride ?? layers;
    try {
      if (!clear) {
        setReport(undefined);
        setFiles(undefined);
        setFileIssue("");
        if (!activeLayers.length) throw Error("Select at least one entry strategy.");
        backtestBatches(range.from, range.to);
        if (!backtestRiskSchema.safeParse(risk).success)
          throw Error(
            "Check the backtest risk settings: positive SL and R:R, valid lots and costs; slippage must be below SL.",
          );
      }
      const activeBb = bbOverride ?? bbConfig;
      const activeOrb = orbOverride ?? orbConfig;
      const result = await runOnChart({
        type: "chartBacktest",
        flashHistory: flash ? history : undefined,
        confirmOrb: confirmOrb && activeLayers.includes("orb"),
        orbPro: flash && activeLayers.includes("orb") ? activeOrb : undefined,
        bigBarEma:
          flash && activeLayers.includes("bigbar") ? activeBb : undefined,
        mode,
        risk: clear ? undefined : risk,
        precisionSweep: true,
        tab,
        from: clear ? today : range.from,
        to: clear ? today : range.to,
        layers: activeLayers,
        stopPoints,
        draw: mode === "index" && plot,
        clear,
      });
      if (!clear) {
        setFiles(result.backtestFiles);
        setFileIssue(result.backtestFileIssue ?? "");
      }
      if (!result.ok) throw Error(result.error);
      if (clear) {
        setReport((previous) =>
          previous
            ? { ...previous, markers: 0, markerIssue: undefined }
            : undefined,
        );
      } else {
        if (
          !result.chartBacktest ||
          (mode === "option-premium" && !result.chartBacktest.premium)
        )
          throw Error("Backtest result unavailable.");
        setReport(result.chartBacktest);
        setFilter("all");
        setDateFilter("all");
        setPage(0);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backtest failed.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function openReports() {
    const result = await send({ type: "openBacktestReports" });
    if (!result.ok) setFileIssue(result.error);
  }
  const updateRisk = (key: keyof BacktestRisk, value: number) => {
    setRisk((r) => ({ ...r, [key]: value }));
    setRiskMessage("");
  };
  async function saveRisk() {
    const checked = backtestRiskSchema.safeParse(risk);
    if (!checked.success) {
      setRiskMessage("Invalid risk settings. Check values and slippage.");
      return;
    }
    setSavingRisk(true);
    try {
      const r = await send({
        type: "settings",
        settings: { ...settings, backtestRisk: checked.data },
      });
      setRiskMessage(r.ok ? "Risk settings saved" : r.error);
    } finally {
      setSavingRisk(false);
    }
  }
  function choosePreset(value: BacktestPreset | "custom" | "") {
    setPreset(value);
    if (!value || value === "custom") return;
    const range = presetRange(value);
    setFrom(range.from);
    setTo(range.to);
    void run(range);
  }
  function chooseMonth(range: MonthRange) {
    setPreset("custom");
    setFrom(range.from);
    setTo(range.to);
    void run({ from: range.from, to: range.to });
  }
  function runGuide(guide: NiftyPresetGuide) {
    const nextLayers = [...guide.layers];
    const nextOrb = guide.orbPatch
      ? { ...orbConfig, ...guide.orbPatch, enabled: true }
      : orbConfig;
    const nextBb = guide.bigBarPatch
      ? { ...bbConfig, ...guide.bigBarPatch, enabled: true }
      : bbConfig;
    setLayers(nextLayers);
    setCalendarStrategy("all");
    if (guide.orbPatch) setOrbConfig(nextOrb);
    if (guide.bigBarPatch) setBbConfig(nextBb);
    if (guide.id === "orb-low-loss") setOrbPreset("lowLoss");
    else if (guide.id === "orb-only-5m") setOrbPreset("allConfirm");
    else if (guide.id === "orb-high-wr") setOrbPreset("highWinRate");
    else if (guide.id === "orb-scalp-10-20") setOrbPreset("scalp");
    if (guide.id === "bigbar-only-5m") setBbPreset("balanced");
    else if (guide.id === "bigbar-scalp-10-20") setBbPreset("scalp");
    if (from && to && !blocked && !busy && !savingRisk) {
      void run({ from, to }, false, draw, nextBb, nextOrb, nextLayers);
    }
  }
  const premium = report?.premium;
  const coverage = premium?.coverage ?? report?.coverage ?? [];
  const stats = premium?.stats ?? report?.stats ?? [];
  const trades = premium?.trades ?? report?.trades ?? [];
  const count = coverage.filter((d) => d.status === "verified").length;
  const incomplete = coverage.filter(
    (d) => !["verified", "weekend"].includes(d.status),
  );
  const total = stats.reduce((sum, s) => sum + s.setups, 0);
  const hasResult =
    count > 0 ||
    !!premium?.trades.some(
      (t) => t.outcome !== "unavailable" && t.outcome !== "active",
    );
  const reportRisk = premium?.risk ?? report?.risk;
  const won = stats.reduce((sum, s) => sum + s.wins, 0);
  const resolved = stats.reduce(
    (sum, s) => sum + s.wins + s.losses + s.breakeven,
    0,
  );
  return (
    <section className="backtest-page" aria-label="Strategy backtest">
      <header className="page-head">
        <div>
          <h1>Strategy Backtest</h1>
          <p>Paper only · {flash ? "INDmoney Flash" : "Angel One"} 1m/5m</p>
        </div>
        <div className="backtest-controls">
          <Button
            size="small"
            disabled={busy}
            onClick={() => void openReports()}
          >
            Open reports folder
          </Button>
          <Button size="small" disabled={busy} onClick={onClose}>
            Back to chart
          </Button>
        </div>
      </header>
      {flash && (
        <label className="backtest-controls">
          Verify Flash candles against
          <select
            aria-label="Flash history source"
            disabled={busy || connecting}
            value={history}
            onChange={(e) => {
              setHistory(e.target.value as typeof history);
              setReport(undefined);
              setFiles(undefined);
              setFileIssue("");
              setError("");
            }}
          >
            <option value="chart">Flash chart history API</option>
            <option value="indstocks">INDstocks REST · 1m candles</option>
          </select>
        </label>
      )}
      {needsConnection && (
        <section aria-label="INDmoney connection">
          <div className="backtest-controls">
            <strong>
              INDmoney ·{" "}
              {health?.verified
                ? "Connected"
                : health?.connected
                  ? "Unverified"
                  : "Disconnected"}
            </strong>
            <input
              type="password"
              ref={input}
              autoComplete="off"
              spellCheck={false}
              aria-label="INDmoney API token"
              placeholder="Access token"
              disabled={busy || connecting}
            />
            <Button
              type="button"
              size="small"
              disabled={busy || connecting}
              onClick={() => void connect("connect")}
            >
              Connect
            </Button>
            <Button
              type="button"
              size="small"
              disabled={busy || !health?.connected}
              onClick={() => void connect("disconnect")}
            >
              Disconnect
            </Button>
            <Button
              type="button"
              size="small"
              disabled={busy || connecting || !health?.connected}
              onClick={() => void connect("test")}
            >
              Test Historical API
            </Button>
          </div>
          <div role="status">{health?.progress}</div>
          {health?.connected && (
            <details open>
              <summary>NIFTY API checks · shared Index Scanner session</summary>
              <div>
                {health.checks.profile ??
                  "Test the API to verify authentication."}
              </div>
              <div>Index · {health.checks.index ?? "Unchecked"}</div>
              <div>
                Current options ·{" "}
                {[
                  health.checks.currentExpiry,
                  health.checks.currentContracts,
                  health.checks.currentCandles,
                ]
                  .map((v) => v ?? "Unchecked")
                  .join(" | ")}
              </div>
              <div>
                Expired options ·{" "}
                {[
                  health.checks.expiredExpiry,
                  health.checks.expiredContracts,
                  health.checks.expiredCandles,
                ]
                  .map((v) => v ?? "Unchecked")
                  .join(" | ")}
              </div>
            </details>
          )}
        </section>
      )}
      <form
        className="backtest-settings"
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <MonthPickerBar
          from={from}
          to={to}
          disabled={blocked || busy || savingRisk || !layers.length}
          onPick={chooseMonth}
        />
        <div className="backtest-controls">
          <label>
            Mode
            <select
              aria-label="Backtest mode"
              value={mode}
              disabled={busy || savingRisk}
              onChange={(e) => {
                setMode(e.target.value as BacktestMode);
                setReport(undefined);
                setFiles(undefined);
                setError("");
                setFileIssue("");
              }}
            >
              <option value="index">Index Backtest</option>
              <option value="option-premium">Option Premium Backtest</option>
            </select>
          </label>
          <label>
            Period{" "}
            <select
              aria-label="Backtest period"
              value={preset}
              disabled={blocked || busy || savingRisk || !layers.length}
              onChange={(e) =>
                choosePreset(e.target.value as BacktestPreset | "custom" | "")
              }
            >
              <option value="" disabled>
                Choose period
              </option>
              {backtestPresets.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
              <option value="custom">Custom range</option>
            </select>
          </label>
          <label>
            From{" "}
            <input
              aria-label="Backtest from date"
              type="date"
              value={from}
              max={to || today}
              required
              disabled={busy}
              onChange={(e) => {
                setPreset("custom");
                setFrom(e.target.value);
              }}
            />
          </label>
          <label>
            To{" "}
            <input
              aria-label="Backtest to date"
              type="date"
              value={to}
              min={from}
              max={today}
              required
              disabled={busy}
              onChange={(e) => {
                setPreset("custom");
                setTo(e.target.value);
              }}
            />
          </label>
          <Button
            type="submit"
            variant="primary"
            size="small"
            disabled={blocked || busy || savingRisk || !layers.length}
          >
            {busy ? "Working…" : "Run Backtest"}
          </Button>
          <Button
            size="small"
            disabled={blocked || busy || savingRisk || !layers.length}
            onClick={() => {
              setDraw(false);
              void run(undefined, false, false);
            }}
          >
            Run report only
          </Button>
          <label>
            <input
              type="checkbox"
              checked={mode === "index" && draw}
              disabled={busy || mode !== "index"}
              onChange={(e) => setDraw(e.target.checked)}
            />
            Plot outcomes
          </label>
          <Button
            size="small"
            type="button"
            disabled={busy}
            onClick={() => void run(undefined, true)}
          >
            Clear markings
          </Button>
        </div>
        <fieldset disabled={busy} className="backtest-controls">
          {tradeStrategies.map(([key, name]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={layers.includes(key)}
                onChange={(e) =>
                  setLayers((old) =>
                    e.target.checked
                      ? [...old, key]
                      : old.filter((v) => v !== key),
                  )
                }
              />
              {name}
            </label>
          ))}
        </fieldset>
        {layers.includes("orb") && !flash && (
          <small>
            {confirmOrb ? orbConfirmDescription : orbDescription} Backtest
            targets follow your risk settings. Reversals appear in a separate
            row when detected.
          </small>
        )}
        {flash && layers.includes("orb") && (
          <div className="backtest-month-bar" role="group" aria-label="15m ORB Pro mode presets">
            <span className="backtest-month-title">15m ORB Pro:</span>
            {(Object.keys(orbProPresets) as OrbProPreset[]).map((key) => {
              const p = orbProPresets[key];
              const active = orbPreset === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={blocked || busy || savingRisk}
                  aria-pressed={active}
                  className={active ? "month-pill active" : "month-pill"}
                  title={p.description}
                  onClick={() => {
                    const next = { ...orbConfig, ...p.patch, enabled: true };
                    setOrbPreset(key);
                    setOrbConfig(next);
                    if (from && to)
                      void run({ from, to }, false, draw, undefined, next);
                  }}
                >
                  {p.label}
                </button>
              );
            })}
            <small>
              {orbConfig.enabled
                ? orbConfig.scalpMode
                  ? (() => {
                      const m = mapPremiumToIndex(
                        orbConfig.premiumSlPoints,
                        orbConfig.premiumTargetPoints,
                        orbConfig.optionDelta,
                      );
                      return `SCALP ${orbConfig.premiumSlPoints}p/${orbConfig.premiumTargetPoints}p prem @ ${m.delta}Δ = ${m.spotSlPoints}/${m.spotTargetPoints} idx pts · ${orbConfig.lots}×${orbConfig.lotSize} qty`;
                    })()
                  : `${[
                      orbConfig.enableBreakout && "BRK",
                      orbConfig.enableRetest && "RETEST",
                      orbConfig.enableMomentum && "MOM",
                      orbConfig.enableReversal && "REV",
                    ]
                      .filter(Boolean)
                      .join("+")} · 1:${orbConfig.rewardRatio} · Grade ${orbConfig.minGrade}+ · max ${orbConfig.maxSignalsPerDay}/day${orbConfig.partialBookAtOneR ? " · 50% @ 1R" : ""}`
                : "Legacy 15m ORB v1"}
            </small>
          </div>
        )}
        {flash && layers.includes("bigbar") && (
          <div className="backtest-month-bar" role="group" aria-label="Big Bar mode presets">
            <span className="backtest-month-title">Big Bar Mode:</span>
            {(Object.keys(bigBarEmaPresets) as BigBarEmaPreset[]).map((key) => {
              const p = bigBarEmaPresets[key];
              const active = bbPreset === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={blocked || busy || savingRisk}
                  aria-pressed={active}
                  className={active ? "month-pill active" : "month-pill"}
                  title={p.description}
                  onClick={() => {
                    const next = { ...bbConfig, ...p.patch, enabled: true };
                    setBbPreset(key);
                    setBbConfig(next);
                    if (from && to) void run({ from, to }, false, draw, next);
                  }}
                >
                  {p.label}
                </button>
              );
            })}
            <small>
              {bbConfig.enabled
                ? bbConfig.scalpMode
                  ? (() => {
                      const m = mapPremiumToIndex(
                        bbConfig.premiumSlPoints,
                        bbConfig.premiumTargetPoints,
                        bbConfig.optionDelta,
                      );
                      return `SCALP ${bbConfig.premiumSlPoints}p/${bbConfig.premiumTargetPoints}p prem @ ${m.delta}Δ = ${m.spotSlPoints}/${m.spotTargetPoints} idx pts · ${bbConfig.lots}×${bbConfig.lotSize} qty`;
                    })()
                  : `EMA ${bbConfig.emaFastPeriod}/${bbConfig.emaSlowPeriod}${bbConfig.minAdx > 0 ? ` · ADX ${bbConfig.minAdx}${bbConfig.maxAdx > 0 ? `–${bbConfig.maxAdx}` : "+"}` : ""}${bbConfig.partialBookAtOneR ? " · 50% @ 1R" : ""} · 1:${bbConfig.rewardRatio} · Grade ${bbConfig.minGrade}+ · max ${bbConfig.maxSignalsPerDay}/day${bbConfig.stopDayAfterWin ? " · 1W stop" : ""}`
                : "Legacy Big Bar v1"}
            </small>
            {bbConfig.scalpMode && (() => {
              const m = mapPremiumToIndex(
                bbConfig.premiumSlPoints,
                bbConfig.premiumTargetPoints,
                bbConfig.optionDelta,
              );
              const qty = bbConfig.lotSize * bbConfig.lots;
              return (
                <div className="backtest-controls" style={{ width: "100%", marginTop: 4 }}>
                  <label>
                    Prem SL
                    <input
                      type="number"
                      min={2}
                      max={100}
                      step={1}
                      value={bbConfig.premiumSlPoints}
                      onChange={(e) =>
                        setBbConfig((c) => ({
                          ...c,
                          premiumSlPoints: Math.min(100, Math.max(2, Number(e.target.value) || 10)),
                        }))
                      }
                    />
                  </label>
                  <label>
                    Prem TGT
                    <input
                      type="number"
                      min={4}
                      max={200}
                      step={1}
                      value={bbConfig.premiumTargetPoints}
                      onChange={(e) =>
                        setBbConfig((c) => ({
                          ...c,
                          premiumTargetPoints: Math.min(200, Math.max(4, Number(e.target.value) || 20)),
                        }))
                      }
                    />
                  </label>
                  <label>
                    Delta (Δ)
                    <input
                      type="number"
                      min={0.2}
                      max={0.95}
                      step={0.05}
                      value={bbConfig.optionDelta}
                      onChange={(e) =>
                        setBbConfig((c) => ({
                          ...c,
                          optionDelta: Math.min(0.95, Math.max(0.2, Number(e.target.value) || 0.5)),
                        }))
                      }
                    />
                  </label>
                  <label>
                    Lot Size
                    <input
                      type="number"
                      min={1}
                      max={500}
                      step={5}
                      value={bbConfig.lotSize}
                      onChange={(e) =>
                        setBbConfig((c) => ({
                          ...c,
                          lotSize: Math.min(500, Math.max(1, Math.round(Number(e.target.value) || 65))),
                        }))
                      }
                    />
                  </label>
                  <label>
                    Lots
                    <input
                      type="number"
                      min={1}
                      max={50}
                      step={1}
                      value={bbConfig.lots}
                      onChange={(e) =>
                        setBbConfig((c) => ({
                          ...c,
                          lots: Math.min(50, Math.max(1, Math.round(Number(e.target.value) || 1))),
                        }))
                      }
                    />
                  </label>
                  <label>
                    Fee ₹
                    <input
                      type="number"
                      min={0}
                      max={500}
                      step={5}
                      value={bbConfig.roundTripFee}
                      onChange={(e) =>
                        setBbConfig((c) => ({
                          ...c,
                          roundTripFee: Math.min(500, Math.max(0, Number(e.target.value) || 40)),
                        }))
                      }
                    />
                  </label>
                  <small>
                    SL <b>{m.spotSlPoints} idx</b> (-₹{(bbConfig.premiumSlPoints * qty).toFixed(0)}) · TGT <b>{m.spotTargetPoints} idx</b> (+₹{(bbConfig.premiumTargetPoints * qty).toFixed(0)}) · Δ-estimated
                  </small>
                </div>
              );
            })()}
          </div>
        )}
        {layers.includes("sweep") && (
          <small>
            Liquidity Sweep · 15m direction at sweep · confirmed swings · CHoCH
            retest
          </small>
        )}
        <details className="backtest-risk" open>
          <summary>Risk management · Planned R:R 1:{risk.rewardRisk}</summary>
          <fieldset disabled={busy || savingRisk} className="backtest-controls">
            <label>
              Reward per 1 risk
              <input
                type="number"
                aria-label="Reward per 1 risk"
                min="0.1"
                max="10"
                step="0.01"
                list="backtest-ratios"
                value={risk.rewardRisk}
                onChange={(e) =>
                  updateRisk("rewardRisk", Number(e.target.value))
                }
              />
              <datalist id="backtest-ratios">
                <option value="1" />
                <option value="1.5" />
                <option value="2" />
                <option value="3" />
              </datalist>
            </label>
            {mode === "option-premium" && (
              <>
                {(
                  [
                    [
                      "premiumStopPoints",
                      "Premium SL points",
                      0.01,
                      100000,
                      0.01,
                    ],
                    ["lots", "Lots", 1, 100, 1],
                    ["roundTripFee", "Round-trip fee (₹)", 0, 100000, 0.01],
                    [
                      "slippagePerSide",
                      "Slippage per side (pts)",
                      0,
                      100000,
                      0.01,
                    ],
                  ] as const
                ).map(([key, label, min, max, step]) => (
                  <label key={key}>
                    {label}
                    <input
                      type="number"
                      aria-label={label}
                      min={min}
                      max={max}
                      step={step}
                      value={risk[key]}
                      onChange={(e) => updateRisk(key, Number(e.target.value))}
                    />
                  </label>
                ))}
              </>
            )}
            <Button
              size="small"
              onClick={() => void saveRisk()}
              disabled={busy || savingRisk}
            >
              Save risk settings
            </Button>
            {riskMessage && <span role="status">{riskMessage}</span>}
          </fieldset>
          <p>
            {mode === "option-premium"
              ? "Long CE/PE at the signal-date nearest expiry and nearest strike. INDstocks connection required. Entry at the next 1m premium open. Risk = premium SL distance × actual contract quantity; fees and slippage are modeled separately."
              : "Index entry and strategy stop remain on the spot price scale; target = entry ± stop distance × R:R."}
          </p>
        </details>
      </form>
      <p>
        Current {flash ? "INDmoney Flash" : "Angel One"} 1m/5m chart · up to 366
        calendar days (IST). Presets run automatically through the last
        completed weekday. Custom dates use Run Backtest. The full chart
        workspace is restored during history reads; this report opens
        automatically when the run finishes. Only completed, reconciled sessions
        count. Daily Levels and S/R are reference-only. Long reports plot
        outcomes for the final batch only. Report-only mode does not create or
        clear markings. Each run saves a local text report; verified data also
        produces CSV tables.
      </p>
      {error && (
        <p role="alert" className="backtest-warning">
          {error}
        </p>
      )}
      {fileIssue && (
        <p role="alert" className="backtest-warning">
          {fileIssue}
        </p>
      )}
      {files && (
        <p role="status" style={{ overflowWrap: "anywhere" }}>
          <b>{files.status} · Saved report:</b> {files.text}
          {files.summary && " · strategy-summary.csv"}
          {files.trades && " · trades.csv"}
          {files.coverage && " · coverage.csv"}
        </p>
      )}
      {report && (
        <>
          <p role="status">
            <b>
              {report.instrument} ({report.symbol}) · {report.resolution}m ·{" "}
              {report.from} → {report.to}
            </b>{" "}
            · {premium ? "Option premium result" : "Index points result"} ·{" "}
            {count} verified sessions · {total} setups · {report.markers} chart
            objects
            {reportRisk && " · R:R 1:" + reportRisk.rewardRisk}
          </p>
          {incomplete.length > 0 && (
            <p className="backtest-warning">
              {incomplete.length} date(s) excluded — partial coverage, not a
              full-range result.
            </p>
          )}
          {premium && (
            <p>
              Index sessions verified:{" "}
              {report.coverage.filter((d) => d.status === "verified").length} ·
              Premium missing setups:{" "}
              {premium.trades.filter((t) => t.outcome === "unavailable").length}{" "}
              · SL {premium.risk.premiumStopPoints} premium points ·{" "}
              {premium.risk.lots} lot(s) · ₹{premium.risk.roundTripFee}{" "}
              round-trip fee · {premium.risk.slippagePerSide} pts slippage per
              side
            </p>
          )}
          {premium?.issue && (
            <p className="backtest-warning" role="alert">
              {premium.issue}
            </p>
          )}
          {!hasResult && (
            <p className="backtest-warning">
              No verified {premium ? "premium" : "index"} result. Missing data
              is not zero performance.
              {!flash && " Angel One historical reconciliation failed — switch to the INDmoney Flash tab to run full month-wise backtests."}
            </p>
          )}
          {report.markerIssue && (
            <p className="backtest-warning">{report.markerIssue}</p>
          )}
          {hasResult && (
            <>
              {flash && (
                <p role="status">
                  <strong>
                    Win rate{" "}
                    {resolved ? fmt((100 * won) / resolved) + "%" : "—"}
                  </strong>
                  {" · "}
                  {won} wins in {resolved} resolved paper trades ·{" "}
                  {total - resolved} excluded
                  {" · "}
                  {rest ? "INDstocks REST" : "Flash chart history API"}
                </p>
              )}
              <div className="backtest-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Strategy",
                        "Setups",
                        "Target",
                        "SL",
                        "Time exit",
                        "Ambiguous",
                        "Other¹",
                        "Win %²",
                        premium ? "Net premium pts²" : "Net index pts²",
                        ...(premium ? ["Net INR²"] : []),
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {stats.map((s) => (
                      <tr key={s.strategy}>
                        <th>{s.strategy}</th>
                        <td>{s.setups}</td>
                        <td className="backtest-target">{s.target}</td>
                        <td className="backtest-stop">{s.stop}</td>
                        <td>{s.expired}</td>
                        <td>{s.ambiguous}</td>
                        <td>{s.active + s.unavailable + s.noEntry}</td>
                        <td>{fmt(s.winRate)}</td>
                        <td>{fmt(s.netPoints)}</td>
                        {premium && (
                          <td>
                            {fmt(
                              premium.stats.find(
                                (row) => row.strategy === s.strategy,
                              )?.netInr,
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                ¹ Active, missing data or no eligible entry. ² Resolved outcomes
                only, including timed exits.{" "}
                {premium
                  ? "Premium entry at next 1m open; win rate and net INR include configured costs. Ambiguous candles have no P&L. Independent paper setups, not a capital-constrained portfolio; gaps can exceed planned risk."
                  : "Index entries use the confirmation close. Gaps use the next candle open. Fees and slippage are excluded. Ambiguous candles do not count toward points or win rate."}
              </p>
            </>
          )}
          {report.bigBarChecks && <BigBarChecks checks={report.bigBarChecks} />}
          {report.orbProSummary && (
            <OrbProSummaryView
              summary={report.orbProSummary}
              signals={report.orbProSignals ?? []}
            />
          )}
          {report.bigBarEmaSummary && (
            <BigBarEmaSummaryView
              summary={report.bigBarEmaSummary}
              signals={report.bigBarEmaSignals ?? []}
            />
          )}
          <StrategyComparisonPanel
            trades={trades}
            useInr={Boolean(premium)}
            disabled={blocked || busy || savingRisk}
            onRunGuide={runGuide}
          />
          <BacktestAnalytics
            trades={analyticsTrades}
            useInr={Boolean(premium)}
          />
          {stats.length > 1 && (
            <div className="backtest-month-bar" role="group" aria-label="Calendar strategy filter">
              <span className="backtest-month-title">Calendar View:</span>
              <button
                type="button"
                className={calendarStrategy === "all" ? "month-pill active" : "month-pill"}
                onClick={() => setCalendarStrategy("all")}
              >
                All Strategies ({trades.length})
              </button>
              {stats.some((s) => s.strategy === "Big Bar") && (
                <button
                  type="button"
                  className={calendarStrategy === "Big Bar" ? "month-pill active" : "month-pill"}
                  onClick={() => setCalendarStrategy("Big Bar")}
                >
                  Big Bar Only ({trades.filter((t) => t.strategy === "Big Bar").length})
                </button>
              )}
              {stats.some((s) => s.strategy === "15m ORB" || s.strategy === "15m ORB Reversal") && (
                <button
                  type="button"
                  className={calendarStrategy === "15m ORB" ? "month-pill active" : "month-pill"}
                  onClick={() => setCalendarStrategy("15m ORB")}
                >
                  15m ORB Only ({trades.filter((t) => t.strategy === "15m ORB" || t.strategy === "15m ORB Reversal").length})
                </button>
              )}
            </div>
          )}
          <MonthlyBreakdownCalendar
            trades={
              calendarStrategy === "all"
                ? trades
                : calendarStrategy === "15m ORB"
                  ? trades.filter((t) => t.strategy === "15m ORB" || t.strategy === "15m ORB Reversal")
                  : trades.filter((t) => t.strategy === calendarStrategy)
            }
            selectedDate={dateFilter}
            onSelectDate={(date) => {
              setDateFilter(date);
              setPage(0);
            }}
            useInr={Boolean(premium)}
          />
          <details>
            <summary>Session coverage ({coverage.length} dates)</summary>
            <div className="backtest-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Date (IST)</th>
                    <th>Status</th>
                    {premium && (
                      <>
                        <th>Index status</th>
                        <th>Signals</th>
                        <th>Missing premium</th>
                        <th>Ambiguous</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {coverage.map((d) => (
                    <tr key={d.date}>
                      <td>{d.date}</td>
                      <td>
                        {d.status === "no-data"
                          ? "No data / possible holiday"
                          : d.status === "read-error"
                            ? "Read failed · not counted"
                            : d.status}
                      </td>
                      {premium && (
                        <>
                          <td>
                            {
                              report.coverage.find((row) => row.date === d.date)
                                ?.status
                            }
                          </td>
                          <td>
                            {
                              premium.coverage.find(
                                (row) => row.date === d.date,
                              )?.signals
                            }
                          </td>
                          <td>
                            {
                              premium.coverage.find(
                                (row) => row.date === d.date,
                              )?.unavailable
                            }
                          </td>
                          <td>
                            {
                              premium.coverage.find(
                                (row) => row.date === d.date,
                              )?.ambiguous
                            }
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <details>
            <summary>Trade details ({trades.length})</summary>
            <label>
              Strategy{" "}
              <select
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="all">All</option>
                {stats.map((s) => (
                  <option key={s.strategy}>{s.strategy}</option>
                ))}
              </select>
            </label>{" "}
            <label>
              Date{" "}
              <select
                aria-label="Trade details date"
                value={dateFilter}
                onChange={(e) => {
                  setDateFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="all">All dates</option>
                {report.coverage
                  .filter((d) => d.status === "verified")
                  .map((d) => (
                    <option key={d.date}>{d.date}</option>
                  ))}
              </select>
            </label>
            <div className="backtest-controls">
              <span>
                {filteredTrades.length ? page * pageSize + 1 : 0}–
                {Math.min((page + 1) * pageSize, filteredTrades.length)} of{" "}
                {filteredTrades.length} trades
              </span>
              <Button
                size="small"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <span>
                Page {page + 1} / {pageCount}
              </span>
              <Button
                size="small"
                disabled={page + 1 >= pageCount}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
            <div className="backtest-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "Strategy",
                      "Confirmed IST",
                      "Side",
                      ...(premium
                        ? [
                            "Index close",
                            "Contract",
                            "Expiry",
                            "Strike",
                            "Qty",
                            "Entry IST",
                          ]
                        : []),
                      premium ? "Premium entry" : "Index entry",
                      "SL",
                      "Target",
                      "Risk pts",
                      "R:R",
                      ...(premium ? ["Planned SL risk ₹"] : []),
                      "Outcome",
                      "Exit candle IST",
                      "Exit",
                      premium ? "Premium points" : "Index points",
                      ...(premium
                        ? [
                            "Net INR",
                            "Data note",
                            "1m entry OHLC",
                            "1m outcome OHLC",
                          ]
                        : []),
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredTrades
                    .slice(page * pageSize, (page + 1) * pageSize)
                    .map((t) => (
                      <tr key={t.strategy + "/" + t.confirmed}>
                        <td>{t.strategy}</td>
                        <td>{timestamp(t.confirmed)}</td>
                        <td>
                          {"optionSide" in t
                            ? "Buy " + t.optionSide
                            : t.side === 1
                              ? "Long"
                              : "Short"}
                        </td>
                        {"optionSide" in t && (
                          <>
                            <td>{fmt(t.spotPrice)}</td>
                            <td>{t.contract?.symbol ?? "—"}</td>
                            <td>{t.contract?.expiry ?? "—"}</td>
                            <td>{fmt(t.contract?.strike)}</td>
                            <td>{t.quantity ?? "—"}</td>
                            <td>{timestamp(t.entryTime)}</td>
                          </>
                        )}
                        <td>{fmt(t.entry)}</td>
                        <td>{fmt(t.stop)}</td>
                        <td>{fmt(t.target)}</td>
                        <td>
                          {fmt(
                            t.entry !== undefined && t.stop !== undefined
                              ? Math.abs(t.entry - t.stop)
                              : undefined,
                          )}
                        </td>
                        <td>
                          {t.entry !== undefined &&
                          t.stop !== undefined &&
                          t.target !== undefined &&
                          t.entry !== t.stop
                            ? "1:" +
                              fmt(
                                Math.abs(t.target - t.entry) /
                                  Math.abs(t.entry - t.stop),
                              )
                            : "—"}
                        </td>
                        {"optionSide" in t && <td>{fmt(t.riskInr)}</td>}
                        <td
                          className={
                            t.outcome === "target"
                              ? "backtest-target"
                              : t.outcome === "stop"
                                ? "backtest-stop"
                                : ""
                          }
                        >
                          {outcomeText[t.outcome]}
                        </td>
                        <td>{timestamp(t.barTime)}</td>
                        <td>{fmt(t.exit)}</td>
                        <td>{fmt(t.points)}</td>
                        {"optionSide" in t && (
                          <>
                            <td>{fmt(t.netInr)}</td>
                            <td>{t.reason ?? "—"}</td>
                            {[t.entryCandle, t.outcomeCandle].map((bar, i) => (
                              <td key={i}>
                                {bar
                                  ? [bar.open, bar.high, bar.low, bar.close]
                                      .map(fmt)
                                      .join(" / ")
                                  : "—"}
                              </td>
                            ))}
                          </>
                        )}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
