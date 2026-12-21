import { useMemo } from "react";
import {
  buildEquityCurve,
  buildHourHeatmap,
  type AnalyticsTradeRow,
} from "../../../shared/research/backtest-analytics";

const formatHour = (h: number) => `${String(h).padStart(2, "0")}:00`;

export function BacktestAnalytics({
  trades,
  useInr = false,
}: {
  trades: readonly AnalyticsTradeRow[];
  useInr?: boolean;
}) {
  const curve = useMemo(
    () => buildEquityCurve(trades, useInr),
    [trades, useInr],
  );
  const heatmap = useMemo(
    () => buildHourHeatmap(trades, useInr),
    [trades, useInr],
  );

  if (curve.points.length === 0) return null;

  const unit = useInr ? "₹" : " pts";
  const fmt = (v: number) =>
    useInr
      ? `${v >= 0 ? "+" : "-"}₹${Math.abs(v).toFixed(0)}`
      : `${v >= 0 ? "+" : ""}${v.toFixed(1)}`;

  // Responsive SVG geometry for Equity Curve
  const W = 720;
  const H = 165;
  const padX = 48;
  const padY = 18;
  const plotW = W - padX * 2;
  const plotH = H - padY * 2;
  const lo = Math.min(0, curve.minEquity);
  const hi = Math.max(0, curve.maxEquity);
  const span = Math.max(1, hi - lo);
  const toX = (i: number) =>
    curve.points.length === 1
      ? padX + plotW / 2
      : padX + (i / (curve.points.length - 1)) * plotW;
  const toY = (v: number) => padY + ((hi - v) / span) * plotH;
  const zeroY = toY(0);
  const linePath = curve.points
    .map((p, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p.equity).toFixed(1)}`)
    .join(" ");
  const areaPath =
    `${linePath} L${toX(curve.points.length - 1).toFixed(1)},${zeroY.toFixed(1)} ` +
    `L${toX(0).toFixed(1)},${zeroY.toFixed(1)} Z`;
  const positive = curve.finalPnl >= 0;
  const strokeColor = positive ? "#34d399" : "#fb7185";
  const fillColor = positive ? "rgba(52, 211, 153, 0.16)" : "rgba(251, 113, 133, 0.16)";

  const cellStyle = (pnl: number) => {
    const strength =
      heatmap.maxAbsPnl > 0
        ? Math.min(0.42, 0.12 + (Math.abs(pnl) / heatmap.maxAbsPnl) * 0.3)
        : 0.12;
    if (pnl > 0) {
      return {
        background: `rgba(52, 211, 153, ${strength.toFixed(2)})`,
        color: "#6ee7b7",
      };
    }
    if (pnl < 0) {
      return {
        background: `rgba(251, 113, 133, ${strength.toFixed(2)})`,
        color: "#fda4af",
      };
    }
    return undefined;
  };

  return (
    <details open className="analytics-box">
      <summary>
        Equity Curve &amp; Setup × Hour Heatmap ({curve.points.length} resolved
        trades)
      </summary>

      <div className="analytics-grid">
        <div className="analytics-card">
          <div className="analytics-head">
            <strong>Cumulative Equity Curve</strong>
            <span className={positive ? "backtest-target" : "backtest-stop"}>
              {fmt(curve.finalPnl)}
              {unit} · Max DD {curve.maxDrawdown.toFixed(2)}
              {unit}
            </span>
          </div>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="equity-svg"
            role="img"
            aria-label="Cumulative equity curve"
          >
            <line
              x1={padX}
              y1={zeroY}
              x2={W - padX}
              y2={zeroY}
              stroke="var(--tv-border)"
              strokeDasharray="4 4"
            />
            <text x={padX - 6} y={zeroY + 4} textAnchor="end" className="equity-axis">
              0
            </text>
            <text x={padX - 6} y={padY + 4} textAnchor="end" className="equity-axis">
              {hi.toFixed(0)}
            </text>
            {lo < 0 && (
              <text x={padX - 6} y={H - padY + 4} textAnchor="end" className="equity-axis">
                {lo.toFixed(0)}
              </text>
            )}
            <path d={areaPath} fill={fillColor} />
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {curve.points.length <= 45 &&
              curve.points.map((p, i) => (
                <circle
                  key={p.index}
                  cx={toX(i)}
                  cy={toY(p.equity)}
                  r="2.5"
                  fill={p.tradePnl >= 0 ? "#34d399" : "#fb7185"}
                >
                  <title>{`#${p.index} · Trade ${fmt(p.tradePnl)} · Equity ${fmt(p.equity)} · DD ${p.drawdown.toFixed(1)}`}</title>
                </circle>
              ))}
          </svg>
        </div>

        <div className="analytics-card">
          <div className="analytics-head">
            <strong>Setup × IST Hour Heatmap</strong>
            <span>
              {heatmap.bestHour && (
                <>
                  Best:{" "}
                  <b className="backtest-target">
                    {formatHour(heatmap.bestHour.hour)} ({fmt(heatmap.bestHour.pnl)})
                  </b>
                </>
              )}
              {heatmap.worstHour && heatmap.worstHour.pnl < 0 && (
                <>
                  {" · "}Worst:{" "}
                  <b className="backtest-stop">
                    {formatHour(heatmap.worstHour.hour)} ({fmt(heatmap.worstHour.pnl)})
                  </b>
                </>
              )}
            </span>
          </div>
          <div className="backtest-scroll" style={{ margin: 0, padding: 6 }}>
            <table className="heatmap-table">
              <thead>
                <tr>
                  <th>Strategy / Setup</th>
                  {heatmap.hours.map((h) => (
                    <th key={h}>{formatHour(h)}</th>
                  ))}
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {heatmap.rows.map((row) => (
                  <tr key={row.label}>
                    <th>{row.label}</th>
                    {heatmap.hours.map((h) => {
                      const c = row.cells[h];
                      if (!c) return <td key={h} className="heatmap-empty">—</td>;
                      return (
                        <td
                          key={h}
                          style={cellStyle(c.pnl)}
                          title={`${row.label} @ ${formatHour(h)} IST · ${c.trades}T · ${c.wins}W/${c.losses}L · Win ${c.winRate ?? 0}%`}
                        >
                          <div className="heatmap-val">{fmt(c.pnl)}</div>
                          <div className="heatmap-sub">
                            {c.trades}T · {c.winRate?.toFixed(0)}%
                          </div>
                        </td>
                      );
                    })}
                    <td
                      className={
                        row.totalPnl > 0
                          ? "backtest-target"
                          : row.totalPnl < 0
                            ? "backtest-stop"
                            : undefined
                      }
                    >
                      <b>{fmt(row.totalPnl)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th>All Setups</th>
                  {heatmap.hours.map((h) => {
                    const tot = heatmap.hourTotals[h];
                    if (!tot || tot.trades === 0) {
                      return <td key={h} className="heatmap-empty">—</td>;
                    }
                    return (
                      <td
                        key={h}
                        className={
                          tot.pnl > 0
                            ? "backtest-target"
                            : tot.pnl < 0
                              ? "backtest-stop"
                              : undefined
                        }
                      >
                        <b>{fmt(tot.pnl)}</b>
                      </td>
                    );
                  })}
                  <td
                    className={
                      curve.finalPnl >= 0 ? "backtest-target" : "backtest-stop"
                    }
                  >
                    <b>{fmt(curve.finalPnl)}</b>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <small style={{ color: "var(--tv-muted)" }}>
            Heatmap se seedha dikhta hai kaunse IST ghante aur setup me paisa ban
            raha hai (green) aur kahan fakeout losses aa rahe hain (red) — losing
            hours skip karke drawdown kam karo.
          </small>
        </div>
      </div>
    </details>
  );
}
