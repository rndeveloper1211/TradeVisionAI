import { useState } from "react";
import { Button } from "../../components/ui/button";
import type { Send } from "../../services/desktop";
import {
  backtestRange,
  outcomeText,
  sessionDate,
  tradeStrategies,
  type BacktestReport,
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
  const [from, setFrom] = useState(() =>
    sessionDate(Date.now() / 1000 - 6 * 86400),
  );
  const [to, setTo] = useState(today);
  const [layers, setLayers] = useState<TradeLayer[]>(() =>
    tradeStrategies.map(([key]) => key),
  );
  const [draw, setDraw] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<BacktestReport>();
  const [filter, setFilter] = useState("all");
  async function run(clear = false, close = false) {
    setBusy(true);
    setError("");
    try {
      if (!clear) {
        backtestRange(from, to);
        if (!layers.length) throw Error("Select at least one entry strategy.");
        setReport(undefined);
      }
      const result = await send({
        type: "chartBacktest",
        tab,
        from: clear ? today : from,
        to: clear ? today : to,
        layers,
        stopPoints,
        draw,
        clear,
      });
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
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backtest failed.");
    } finally {
      setBusy(false);
    }
  }
  const count =
    report?.coverage.filter((d) => d.status === "verified").length ?? 0;
  const incomplete =
    report?.coverage.filter(
      (d) => !["verified", "weekend"].includes(d.status),
    ) ?? [];
  const total = report?.stats.reduce((sum, s) => sum + s.setups, 0) ?? 0;
  return (
    <section className="toolbar-backtest" aria-label="Strategy backtest">
      <header>
        <strong>Strategy Backtest · Paper only</strong>
        <Button
          size="small"
          disabled={busy}
          onClick={() => void run(true, true)}
        >
          Close
        </Button>
      </header>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <div className="backtest-controls">
          <label>
            From{" "}
            <input
              aria-label="Backtest from date"
              type="date"
              value={from}
              max={to || today}
              required
              disabled={busy}
              onChange={(e) => setFrom(e.target.value)}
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
              onChange={(e) => setTo(e.target.value)}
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
            onClick={() => void run(true)}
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
        Current Angel One 1m/5m chart · up to 30 calendar days (IST). Runs on
        completed, reconciled sessions only; navigates to the selected dates.
        Toolbar auto-updates paused while open. Daily Levels and S/R are
        reference-only.
      </p>
      {error && (
        <p role="alert" className="backtest-warning">
          {error}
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
            only, including timed exits. Idealized entry at confirmation close;
            gaps at next candle open; no fees/slippage. Ambiguous candles
            excluded from points and win rate. Angel One chart + history only,
            not Hybrid-verified.
          </p>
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
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="all">All</option>
                {report.stats.map((s) => (
                  <option key={s.strategy}>{s.strategy}</option>
                ))}
              </select>
            </label>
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
                  {report.trades
                    .filter((t) => filter === "all" || t.strategy === filter)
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
