import {
  bigBarStatus,
  type BigBarCheck,
} from "../../../shared/research/toolbar-backtest";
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

export function BigBarChecks({ checks }: { checks: BigBarCheck[] }) {
  return (
    <details>
      <summary>
        Big Bar trend checks ·{" "}
        {checks.filter((b) => b.status !== "rejected").length} early setups
        {" · "}
        {checks.filter((b) => b.status === "confirmed").length} confirmed
        {" · "}
        {checks.length} breakouts
      </summary>
      <p>
        BB? appears at the setup close. The next candle can confirm (BB) or
        invalidate it (BB×). Only confirmed signals enter the paper replay.
        Range must reach 1.8 times the median of the prior ten ranges, with at
        least 70% body. Both 9-period averages must already be above EMA 15 for
        longs or below for shorts. All three must move with the setup and
        confirmation. Values below are at the setup close.
      </p>
      <div className="backtest-scroll">
        <table>
          <thead>
            <tr>
              {[
                "Candle start IST",
                "Setup close IST",
                "Confirmation close IST",
                "Side",
                "Prior trend",
                "Range / median",
                "Body",
                "Close",
                "SMA 9",
                "EMA 9",
                "EMA 15",
                "Status",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {checks.map((b) => (
              <tr key={b.setup}>
                <td>{timestamp(b.setup)}</td>
                <td>{timestamp(b.setupClose)}</td>
                <td>{timestamp(b.confirmed)}</td>
                <td>{b.side === 1 ? "Long" : "Short"}</td>
                <td>{b.priorTrend}</td>
                <td>{fmt(b.rangeMultiple)}×</td>
                <td>{fmt(b.bodyPercent)}%</td>
                <td>{fmt(b.close)}</td>
                <td>{fmt(b.sma9)}</td>
                <td>{fmt(b.ema9)}</td>
                <td>{fmt(b.ema15)}</td>
                <td
                  className={
                    b.reason
                      ? "backtest-stop"
                      : b.confirmed
                        ? "backtest-target"
                        : undefined
                  }
                >
                  {bigBarStatus(b)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
