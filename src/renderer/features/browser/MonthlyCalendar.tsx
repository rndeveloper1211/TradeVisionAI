import { useMemo, useState } from "react";
import { dayOpen } from "../../../shared/chart-strategies";
import { sessionDate } from "../../../shared/research/toolbar-backtest";

export type MonthRange = {
  key: string; // YYYY-MM
  label: string; // e.g. "Nov 2026"
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
};

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return key;
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/**
 * Generates last `count` months (newest first) in IST, clamping the current
 * month's end date to the latest completed regular weekday.
 */
export function recentMonthRanges(
  count = 12,
  nowSec = Date.now() / 1000,
): MonthRange[] {
  const DAY = 86400;
  let lastDone = dayOpen(nowSec);
  if (nowSec < lastDone + 22502) lastDone -= DAY;
  while ([0, 6].includes(new Date(lastDone * 1000).getUTCDay())) {
    lastDone -= DAY;
  }
  const latestDate = sessionDate(lastDone);
  const [latestYear, latestMonth] = latestDate.split("-").map(Number);

  const out: MonthRange[] = [];
  for (let offset = 0; offset < count; offset++) {
    const dt = new Date(Date.UTC(latestYear!, latestMonth! - 1 - offset, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth(); // 0-based
    const mm = String(m + 1).padStart(2, "0");
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const from = `${y}-${mm}-01`;
    let to = `${y}-${mm}-${String(lastDay).padStart(2, "0")}`;
    if (to > latestDate) to = latestDate;
    if (from > to) continue;
    out.push({
      key: `${y}-${mm}`,
      label: `${MONTH_NAMES[m]} ${y}`,
      from,
      to,
    });
  }
  return out;
}

export type CalendarTradeRow = {
  confirmed: number;
  points?: number;
  netInr?: number;
};

export type DayStats = {
  date: string; // YYYY-MM-DD
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  pnl: number;
};

export type MonthStats = {
  key: string; // YYYY-MM
  label: string;
  trades: number;
  resolved: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number | null;
  pnl: number;
  maxDrawdown: number;
  profitFactor: number | null;
  days: Map<string, DayStats>;
};

export function groupTradesByMonth(
  trades: readonly CalendarTradeRow[],
  useInr = false,
): MonthStats[] {
  const ordered = [...trades].sort((a, b) => a.confirmed - b.confirmed);
  const map = new Map<
    string,
    {
      trades: number;
      resolved: number;
      wins: number;
      losses: number;
      breakeven: number;
      pnl: number;
      grossProfit: number;
      grossLoss: number;
      peak: number;
      maxDrawdown: number;
      days: Map<string, DayStats>;
    }
  >();

  for (const t of ordered) {
    const date = sessionDate(t.confirmed - 1);
    const key = date.slice(0, 7);
    let m = map.get(key);
    if (!m) {
      m = {
        trades: 0,
        resolved: 0,
        wins: 0,
        losses: 0,
        breakeven: 0,
        pnl: 0,
        grossProfit: 0,
        grossLoss: 0,
        peak: 0,
        maxDrawdown: 0,
        days: new Map(),
      };
      map.set(key, m);
    }
    let d = m.days.get(date);
    if (!d) {
      d = { date, trades: 0, wins: 0, losses: 0, breakeven: 0, pnl: 0 };
      m.days.set(date, d);
    }
    m.trades++;
    d.trades++;
    const val = useInr ? t.netInr : t.points;
    if (val === undefined || !Number.isFinite(val)) continue;
    m.resolved++;
    m.pnl += val;
    d.pnl += val;
    if (m.pnl > m.peak) m.peak = m.pnl;
    const dd = m.peak - m.pnl;
    if (dd > m.maxDrawdown) m.maxDrawdown = dd;
    if (val > 0) {
      m.wins++;
      d.wins++;
      m.grossProfit += val;
    } else if (val < 0) {
      m.losses++;
      d.losses++;
      m.grossLoss += Math.abs(val);
    } else {
      m.breakeven++;
      d.breakeven++;
    }
  }

  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, m]) => ({
      key,
      label: monthLabel(key),
      trades: m.trades,
      resolved: m.resolved,
      wins: m.wins,
      losses: m.losses,
      breakeven: m.breakeven,
      winRate: m.resolved ? (m.wins / m.resolved) * 100 : null,
      pnl: Number(m.pnl.toFixed(2)),
      maxDrawdown: Number(m.maxDrawdown.toFixed(2)),
      profitFactor:
        m.grossLoss > 0 ? Number((m.grossProfit / m.grossLoss).toFixed(2)) : null,
      days: m.days,
    }));
}

export function MonthPickerBar({
  from,
  to,
  disabled,
  onPick,
}: {
  from: string;
  to: string;
  disabled: boolean;
  onPick: (range: MonthRange) => void;
}) {
  const months = useMemo(() => recentMonthRanges(12), []);
  return (
    <div className="backtest-month-bar" role="group" aria-label="Quick month picker">
      <span className="backtest-month-title">Month-wise:</span>
      {months.map((m) => {
        const active = from === m.from && to === m.to;
        return (
          <button
            key={m.key}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            className={active ? "month-pill active" : "month-pill"}
            onClick={() => onPick(m)}
            title={`Run backtest for ${m.from} → ${m.to}`}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}

export function MonthlyBreakdownCalendar({
  trades,
  selectedDate,
  onSelectDate,
  useInr = false,
}: {
  trades: readonly CalendarTradeRow[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  useInr?: boolean;
}) {
  const months = useMemo(
    () => groupTradesByMonth(trades, useInr),
    [trades, useInr],
  );
  const [activeKey, setActiveKey] = useState<string>("");
  const current =
    months.find((m) => m.key === activeKey) ?? months.at(-1);

  if (!months.length || !current) return null;

  const [year, monthIdx] = current.key.split("-").map(Number);
  const firstDow = new Date(Date.UTC(year!, monthIdx! - 1, 1)).getUTCDay();
  const leadingBlanks = (firstDow + 6) % 7; // Mon=0 ... Sun=6
  const daysInMonth = new Date(Date.UTC(year!, monthIdx!, 0)).getUTCDate();
  const unit = useInr ? "₹" : " pts";
  const fmtVal = (v: number) =>
    useInr
      ? `${v >= 0 ? "+" : "-"}₹${Math.abs(v).toFixed(0)}`
      : `${v >= 0 ? "+" : ""}${v.toFixed(1)}`;

  return (
    <details open className="backtest-calendar-wrap">
      <summary>
        Month-wise P&amp;L &amp; Calendar ({months.length} month
        {months.length === 1 ? "" : "s"})
      </summary>
      <div className="backtest-scroll">
        <table>
          <thead>
            <tr>
              {[
                "Month",
                "Trades",
                "Wins",
                "Losses",
                "BE",
                "Win %",
                useInr ? "Net INR" : "Net Points",
                "Max DD",
                "PF",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((m) => {
              const selected = m.key === current.key;
              return (
                <tr
                  key={m.key}
                  className={selected ? "month-row-selected" : undefined}
                  onClick={() => setActiveKey(m.key)}
                  style={{ cursor: "pointer" }}
                >
                  <th>
                    {selected ? "▸ " : ""}
                    {m.label}
                  </th>
                  <td>{m.trades}</td>
                  <td className="backtest-target">{m.wins}</td>
                  <td className="backtest-stop">{m.losses}</td>
                  <td>{m.breakeven}</td>
                  <td>{m.winRate === null ? "—" : m.winRate.toFixed(1) + "%"}</td>
                  <td
                    className={
                      m.pnl > 0
                        ? "backtest-target"
                        : m.pnl < 0
                          ? "backtest-stop"
                          : undefined
                    }
                  >
                    {m.pnl >= 0 ? "+" : ""}
                    {m.pnl.toFixed(2)}
                    {unit}
                  </td>
                  <td>{m.maxDrawdown.toFixed(2)}</td>
                  <td>{m.profitFactor === null ? "—" : m.profitFactor.toFixed(2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="calendar-head">
        <strong>
          {current.label} ·{" "}
          <span
            className={
              current.pnl > 0
                ? "backtest-target"
                : current.pnl < 0
                  ? "backtest-stop"
                  : undefined
            }
          >
            {fmtVal(current.pnl)}
          </span>
        </strong>
        <span>
          {current.wins}W / {current.losses}L / {current.breakeven}BE · Win{" "}
          {current.winRate === null ? "—" : current.winRate.toFixed(1) + "%"}
          {selectedDate !== "all" && (
            <>
              {" "}
              ·{" "}
              <button
                type="button"
                className="calendar-reset"
                onClick={() => onSelectDate("all")}
              >
                Clear day filter ({selectedDate})
              </button>
            </>
          )}
        </span>
      </div>

      <div className="calendar-grid" role="grid" aria-label={`${current.label} P&L calendar`}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="calendar-dow">
            {d}
          </div>
        ))}
        {Array.from({ length: leadingBlanks }, (_, i) => (
          <div key={`blank-${i}`} className="calendar-cell empty" />
        ))}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const day = i + 1;
          const date = `${current.key}-${String(day).padStart(2, "0")}`;
          const info = current.days.get(date);
          const isSelected = selectedDate === date;
          const cls = [
            "calendar-cell",
            info
              ? info.pnl > 0
                ? "win"
                : info.pnl < 0
                  ? "loss"
                  : "flat"
              : "none",
            isSelected ? "selected" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={date}
              type="button"
              className={cls}
              disabled={!info}
              onClick={() => onSelectDate(isSelected ? "all" : date)}
              title={
                info
                  ? `${date} · ${info.trades} trade(s) · ${info.wins}W/${info.losses}L/${info.breakeven}BE · ${fmtVal(info.pnl)}`
                  : date
              }
            >
              <span className="calendar-day-num">{day}</span>
              {info && (
                <>
                  <span className="calendar-pnl">{fmtVal(info.pnl)}</span>
                  <span className="calendar-count">{info.trades}T</span>
                </>
              )}
            </button>
          );
        })}
      </div>
    </details>
  );
}
