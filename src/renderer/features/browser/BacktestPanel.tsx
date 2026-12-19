import { useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import type { Send } from "../../services/desktop";
import {
  backtestBatches,
  backtestPresets,
  presetRange,
  type BacktestPreset,
  outcomeText,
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
  stopPoints,
  send,
  onClose,
}: {
  tab: string;
  stopPoints: number;
  send: Send;
  onClose: () => void;
}) {
  const today = sessionDate(Date.now() / 1000);
  const [from, setFrom] = useState(() => presetRange("7d").from);
  const [to, setTo] = useState(() => presetRange("7d").to);
  const [preset, setPreset] = useState<BacktestPreset | "custom" | "">("");
  const [layers, setLayers] = useState<TradeLayer[]>(() =>
    tradeStrategies.map(([key]) => key),
  );
  const [draw, setDraw] = useState(true);
  const [busy, setBusy] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const [busyHeight, setBusyHeight] = useState<number>();
  const running = useRef(false);
  const [batchCount, setBatchCount] = useState(0);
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
      (report?.trades ?? []).filter(
        (t) =>
          (filter === "all" || t.strategy === filter) &&
          (dateFilter === "all" || sessionDate(t.confirmed - 1) === dateFilter),
      ),
    [report, filter, dateFilter],
  );
  const pageCount = Math.max(1, Math.ceil(filteredTrades.length / pageSize));
  async function run(
    range = { from, to },
    clear = false,
    close = false,
    plot = draw,
  ) {
    if (running.current) return;
    running.current = true;
    // Preserve the Electron chart viewport while replacing an old report with
    // progress text. A layout resize invalidates an in-flight verified read.
    setBusyHeight(panel.current?.getBoundingClientRect().height);
    setBusy(true);
    setBatchCount(0);
    setError("");
    try {
      if (!clear) {
        setReport(undefined);
        setFiles(undefined);
        setFileIssue("");
        if (!layers.length) throw Error("Select at least one entry strategy.");
        setBatchCount(backtestBatches(range.from, range.to).length);
      }
      const result = await send({
        type: "chartBacktest",
        tab,
        from: clear ? today : range.from,
        to: clear ? today : range.to,
        layers,
        stopPoints,
        draw: plot,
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
        if (close) onClose();
      } else {
        if (!result.chartBacktest) throw Error("Backtest result unavailable.");
        setReport(result.chartBacktest);
        setFilter("all");
        setDateFilter("all");
        setPage(0);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backtest failed.");
    } finally {
      running.current = false;
      setBusyHeight(undefined);
      setBusy(false);
      setBatchCount(0);
    }
  }
  async function openReports() {
    const result = await send({ type: "openBacktestReports" });
    if (!result.ok) setFileIssue(result.error);
  }
  function choosePreset(value: BacktestPreset | "custom" | "") {
    setPreset(value);
    if (!value || value === "custom") return;
    const range = presetRange(value);
    setFrom(range.from);
    setTo(range.to);
    void run(range);
  }
  const count =
    report?.coverage.filter((d) => d.status === "verified").length ?? 0;
  const incomplete =
    report?.coverage.filter(
      (d) => !["verified", "weekend"].includes(d.status),
    ) ?? [];
  const total = report?.stats.reduce((sum, s) => sum + s.setups, 0) ?? 0;
  return (
    <section
      ref={panel}
      className="toolbar-backtest"
      aria-label="Strategy backtest"
      style={
        busyHeight ? { height: busyHeight, boxSizing: "border-box" } : undefined
      }
    >
      <header>
        <strong>Strategy Backtest · Paper only</strong>
        <div className="backtest-controls">
          <Button
            size="small"
            disabled={busy}
            onClick={() => void openReports()}
          >
            Open reports folder
          </Button>
          <Button
            size="small"
            disabled={busy}
            onClick={() => void run(undefined, true, true)}
          >
            Close
          </Button>
        </div>
      </header>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <div className="backtest-controls">
          <label>
            Period{" "}
            <select
              aria-label="Backtest period"
              value={preset}
              disabled={busy || !layers.length}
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
            disabled={busy || !layers.length}
          >
            {busy ? "Working…" : "Run Backtest"}
          </Button>
          <Button
            size="small"
            disabled={busy || !layers.length}
            onClick={() => {
              setDraw(false);
              void run(undefined, false, false, false);
            }}
          >
            Run report only
          </Button>
          <label>
            <input
              type="checkbox"
              checked={draw}
              disabled={busy}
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
      </form>
      <p>
        Current Angel One 1m/5m chart · up to 366 calendar days (IST). Presets
        run automatically through the last completed weekday. Custom dates use
        Run Backtest. Only completed, reconciled sessions count. Toolbar
        auto-updates paused while open. Daily Levels and S/R are reference-only.
        Long reports plot outcomes for the final batch only. Each run saves a
        local text report; verified data also produces CSV tables. Report-only
        mode reads data without creating or clearing chart markings.
      </p>
      {busy && batchCount > 0 && (
        <p role="status">
          Reading and verifying {batchCount} date{" "}
          {batchCount === 1 ? "batch" : "batches"}. Keep the same chart,
          timeframe and window visible until the report completes.
        </p>
      )}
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
            · {count} verified sessions · {total} setups · {report.markers}{" "}
            chart objects
          </p>
          {incomplete.length > 0 && (
            <p className="backtest-warning">
              {incomplete.length} date(s) excluded — partial coverage, not a
              full-range result.
            </p>
          )}
          {count === 0 && (
            <p className="backtest-warning">
              No verified sessions. Load the selected dates on the broker chart
              and retry.
            </p>
          )}
          {report.markerIssue && (
            <p className="backtest-warning">{report.markerIssue}</p>
          )}
          {count > 0 && (
            <>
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
                        "Net pts²",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.stats.map((s) => (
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
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                ¹ Active, missing data or no eligible entry. ² Resolved outcomes
                only, including timed exits. Idealized entry at confirmation
                close; gaps at next candle open; no fees/slippage. Ambiguous
                candles excluded from points and win rate. Angel One chart +
                history only, not Hybrid-verified.
              </p>
            </>
          )}
          <details>
            <summary>Session coverage ({report.coverage.length} dates)</summary>
            <div className="backtest-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Date (IST)</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {report.coverage.map((d) => (
                    <tr key={d.date}>
                      <td>{d.date}</td>
                      <td>
                        {d.status === "no-data"
                          ? "No data / possible holiday"
                          : d.status === "read-error"
                            ? "Read failed · not counted"
                            : d.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <details>
            <summary>Trade details ({report.trades.length})</summary>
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
                {report.stats.map((s) => (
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
                      "Entry",
                      "SL",
                      "Target",
                      "Outcome",
                      "Exit candle IST",
                      "Exit",
                      "Points",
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
                        <td>{t.side === 1 ? "Long" : "Short"}</td>
                        <td>{fmt(t.entry)}</td>
                        <td>{fmt(t.stop)}</td>
                        <td>{fmt(t.target)}</td>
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
