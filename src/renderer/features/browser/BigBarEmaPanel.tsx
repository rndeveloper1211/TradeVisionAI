import { type BigBarEmaSignal, type BigBarEmaSummary } from "../../../shared/research/big-bar-ema";

export function BigBarEmaSummaryView({
  summary,
  signals,
}: {
  summary: BigBarEmaSummary;
  signals: BigBarEmaSignal[];
}) {
  const fmt = (v: number | null | undefined, suffix = "") =>
    v === null || v === undefined ? "—" : `${v.toFixed(2)}${suffix}`;
  return (
    <details open>
      <summary>
        Big Bar + 9/15 EMA Report · {summary.totalTrades} trades · Win rate{" "}
        {fmt(summary.winRate, "%")} · P&amp;L {fmt(summary.totalPnl, " pts")} ·
        Max DD {fmt(summary.maxDrawdown, " pts")} · PF {fmt(summary.profitFactor)}
      </summary>
      <p>
        Resolved {summary.resolvedTrades} · Wins {summary.wins} · Losses{" "}
        {summary.losses} · Breakeven {summary.breakeven} · Avg R{" "}
        {fmt(summary.avgR, "R")} · High-Conviction ({summary.highConvictionTrades}
        ) Win rate {fmt(summary.highConvictionWinRate, "%")}
      </p>
      {summary.scalpMode && (
        <p>
          <strong>Scalp Premium (Δ-estimated):</strong>{" "}
          {summary.totalPremiumPoints !== undefined
            ? `${summary.totalPremiumPoints >= 0 ? "+" : ""}${summary.totalPremiumPoints.toFixed(2)} prem pts`
            : "—"}{" "}
          · Gross INR{" "}
          {summary.totalGrossInr !== undefined
            ? `₹${summary.totalGrossInr.toFixed(0)}`
            : "—"}{" "}
          · <strong>Net INR (after fees)</strong>{" "}
          {summary.totalNetInr !== undefined
            ? `₹${summary.totalNetInr.toFixed(0)}`
            : "—"}
        </p>
      )}
      {summary.filterStats && Object.keys(summary.filterStats).length > 0 && (
        <p>
          <strong>Fakeouts blocked:</strong>{" "}
          {Object.entries(summary.filterStats)
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => `${k}: ${v}`)
            .join(" · ")}
        </p>
      )}
      {signals.length > 0 && (
        <div className="backtest-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Confirmed (IST)",
                  "Side",
                  "Entry",
                  "SL",
                  "SL Source",
                  "Target",
                  "R:R",
                  "ADX",
                  "Tags",
                  "Grade",
                  "Outcome",
                  "Points",
                  ...(summary.scalpMode ? ["Prem Pts", "Net INR"] : []),
                  "R",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {signals.map((s) => (
                <tr key={s.id}>
                  <td>
                    {new Intl.DateTimeFormat("en-IN", {
                      timeZone: "Asia/Kolkata",
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                      hourCycle: "h23",
                    }).format(new Date(s.confirmed * 1000))}
                  </td>
                  <td>{s.side === 1 ? "BUY" : "SELL"}</td>
                  <td>{s.entry.toFixed(2)}</td>
                  <td>{s.stop.toFixed(2)}</td>
                  <td>{s.slSource}</td>
                  <td>{s.target.toFixed(2)}</td>
                  <td>1:{s.rewardRatio}</td>
                  <td>{s.adx !== undefined ? s.adx.toFixed(1) : "—"}</td>
                  <td>{s.tags.join(" · ")}</td>
                  <td>{s.grade}</td>
                  <td
                    className={
                      s.settlement.outcome === "target"
                        ? "backtest-target"
                        : s.settlement.outcome === "stop"
                          ? "backtest-stop"
                          : undefined
                    }
                  >
                    {s.settlement.partialBooked
                      ? s.settlement.outcome === "target"
                        ? "TARGET (1R+TGT)"
                        : s.settlement.outcome === "breakeven"
                          ? "WIN (1R→BE)"
                          : s.settlement.outcome.toUpperCase()
                      : (
                        <>
                          {s.settlement.outcome.toUpperCase()}
                          {s.settlement.trailedToBreakeven ? " (BE)" : ""}
                        </>
                      )}
                  </td>
                  <td>{fmt(s.settlement.points)}</td>
                  {summary.scalpMode && (
                    <>
                      <td>{fmt(s.settlement.premiumPoints)}</td>
                      <td
                        className={
                          (s.settlement.netInr ?? 0) > 0
                            ? "backtest-target"
                            : (s.settlement.netInr ?? 0) < 0
                              ? "backtest-stop"
                              : undefined
                        }
                      >
                        {s.settlement.netInr !== undefined
                          ? `₹${s.settlement.netInr.toFixed(0)}`
                          : "—"}
                      </td>
                    </>
                  )}
                  <td>{fmt(s.settlement.rMultiple, "R")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
