import { useMemo } from "react";
import { compareBacktestStrategies, niftyPresetGuides, type NiftyPresetGuide } from "../../../shared/research/daily-playbook";

export function StrategyComparisonPanel({
  trades,
  useInr,
  disabled,
  onRunGuide,
  orbOnly = false,
}: {
  trades: readonly {
    strategy: string;
    confirmed: number;
    points?: number;
    netInr?: number;
  }[];
  useInr: boolean;
  orbOnly?: boolean;
  disabled: boolean;
  onRunGuide: (guide: NiftyPresetGuide) => void;
}) {
  const rows = useMemo(
    () => compareBacktestStrategies(trades, useInr),
    [trades, useInr],
  );
  const guides = orbOnly
    ? niftyPresetGuides.filter((guide) => guide.layers.every((layer) => layer === "orb"))
    : niftyPresetGuides;
  const unit = useInr ? "₹" : " pts";
  const fmt = (v: number | null, suffix = "") =>
    v === null ? "—" : `${v.toFixed(v % 1 === 0 ? 0 : 1)}${suffix}`;

  return (
    <details open className="playbook-compare-box">
      <summary>
        Daily Consistency Compare · Green/Red Days &amp; NIFTY 50 Presets
      </summary>

      <div className="backtest-month-bar" role="group" aria-label="NIFTY 50 preset comparison">
        <span className="backtest-month-title">Quick Compare (1-click):</span>
        {guides.map((guide) => (
          <button
            key={guide.id}
            type="button"
            className="month-pill"
            disabled={disabled}
            title={`${guide.timeframe} · ${guide.settings}`}
            onClick={() => onRunGuide(guide)}
          >
            {guide.label}
          </button>
        ))}
      </div>

      {rows.length > 0 && (
        <div className="backtest-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Strategy",
                  "Trades",
                  "Green Days",
                  "Red Days",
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
              {rows.map((r) => (
                <tr key={r.key}>
                  <th>{r.label}</th>
                  <td>{r.trades}</td>
                  <td className="backtest-target">{r.greenDays}</td>
                  <td className="backtest-stop">{r.redDays}</td>
                  <td>{fmt(r.winRate, "%")}</td>
                  <td
                    className={
                      r.pnl > 0
                        ? "backtest-target"
                        : r.pnl < 0
                          ? "backtest-stop"
                          : undefined
                    }
                  >
                    {r.pnl >= 0 ? "+" : ""}
                    {r.pnl.toFixed(2)}
                    {unit}
                  </td>
                  <td>{r.maxDrawdown.toFixed(2)}</td>
                  <td>{r.profitFactor === null ? "—" : r.profitFactor.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="playbook-scroll">
        <table className="playbook-table">
          <thead>
            <tr>
              <th>Preset (NIFTY 50)</th>
              <th>TF</th>
              <th>Exact Settings</th>
              <th>Best For</th>
            </tr>
          </thead>
          <tbody>
            {guides.map((g) => (
              <tr key={g.id}>
                <td>
                  <strong>{g.label}</strong>
                </td>
                <td>{g.timeframe}</td>
                <td>{g.settings}</td>
                <td>{g.focus}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        Tip: 3–6 months backtest run karke <b>Green vs Red days</b>, <b>Max DD</b>{" "}
        aur <b>Profit Factor</b> compare karo — sirf 1 din ke result se strategy judge mat karo.
      </small>
    </details>
  );
}
