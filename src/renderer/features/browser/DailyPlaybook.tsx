import { useMemo } from "react";
import { dayOpen } from "../../../shared/chart-strategies";
import type { BigBarEmaConfig, BigBarEmaSignal } from "../../../shared/research/big-bar-ema";
import type { OrbProConfig, OrbProRangeInfo, OrbProSignal } from "../../../shared/research/orb-pro";
import {
  classifyMarketRegime,
  compareBacktestStrategies,
  dailyRoutineConfig,
  dailyRoutineSteps,
  evaluateDailyRules,
  getSessionPhase,
  niftyPresetGuides,
  strategyPlaybookRows,
  type NiftyPresetGuide,
} from "../../../shared/research/daily-playbook";
import type { TradeLayer } from "../../../shared/research/toolbar-backtest";

export function DailyPlaybookPopover({
  orbSignals,
  orbRanges,
  bbSignals,
  ema9,
  ema15,
  close,
  onApplyRoutine,
  onClose,
}: {
  orbSignals: OrbProSignal[];
  orbRanges: OrbProRangeInfo[];
  bbSignals: BigBarEmaSignal[];
  ema9?: number;
  ema15?: number;
  close?: number;
  onApplyRoutine: (next: {
    layers: TradeLayer[];
    orbPro: OrbProConfig;
    bigBarEma: BigBarEmaConfig;
  }) => void;
  onClose: () => void;
}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const today = dayOpen(nowSec);
  const phase = getSessionPhase(nowSec);
  const todayRange = orbRanges.find((r) => r.day === today) ?? orbRanges.at(-1);
  const latestAdx =
    bbSignals.at(-1)?.adx ?? orbSignals.at(-1)?.adx ?? undefined;
  const hasReversal = orbSignals.some(
    (s) => s.day === today && s.setupKind === "Reversal",
  );
  const regime = classifyMarketRegime({
    timeSec: nowSec,
    range: todayRange,
    close,
    ema9,
    ema15,
    adx: latestAdx,
    hasReversal,
  });
  const rules = evaluateDailyRules(orbSignals, bbSignals, today, 2, true);

  return (
    <div
      className="bigbar-ema-popover playbook-popover"
      role="dialog"
      aria-label="Daily trading playbook and regime guide"
    >
      <div className="bigbar-ema-head">
        <strong>Daily Playbook &amp; Market Regime</strong>
        <div className="playbook-head-actions">
          <button
            type="button"
            className="month-pill active"
            onClick={() => onApplyRoutine(dailyRoutineConfig())}
            title="Enable Lunch skip, Stop after 1 SL, max 2 trades/day, Grade A+ on both ORB Pro & Big Bar Pro"
          >
            Apply Daily Pro Routine
          </button>
          <button type="button" onClick={onClose} aria-label="Close playbook">
            ×
          </button>
        </div>
      </div>

      <div className="playbook-cards">
        <div className={`playbook-card playbook-${phase.action}`}>
          <small>IST Window · {phase.window}</small>
          <strong>{phase.label}</strong>
          <span>{phase.headline}</span>
        </div>
        <div className={`playbook-card playbook-${regime.action}`}>
          <small>Live Market Regime</small>
          <strong>{regime.label}</strong>
          <span>
            <b>Use:</b> {regime.primaryStrategy} · <b>Avoid:</b> {regime.avoidStrategy}
          </span>
        </div>
        <div className={`playbook-card playbook-rule-${rules.status}`}>
          <small>Daily Hard Rule (Max 2 · 1 SL Stop)</small>
          <strong>
            {rules.tradesToday}/{rules.maxTrades} trades ·{" "}
            {rules.pnlToday >= 0 ? "+" : ""}
            {rules.pnlToday.toFixed(1)} pts
          </strong>
          <span>{rules.message}</span>
        </div>
      </div>

      <div className="playbook-scroll">
        <table className="playbook-table">
          <thead>
            <tr>
              <th>Strategy</th>
              <th>Best Market Type</th>
              <th>Kab Skip Karein</th>
              <th>Preset</th>
            </tr>
          </thead>
          <tbody>
            {strategyPlaybookRows.map((row) => (
              <tr key={row.id}>
                <td>
                  <strong>{row.strategy}</strong>
                </td>
                <td>{row.bestMarket}</td>
                <td>{row.whenToSkip}</td>
                <td>{row.presetHint}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="playbook-routine">
        <strong>Daily Routine Checklist</strong>
        <div className="playbook-routine-grid">
          {dailyRoutineSteps.map((step) => (
            <div key={step.window} className="playbook-step">
              <span className="playbook-step-time">{step.window}</span>
              <b>{step.title}</b>
              <small>{step.detail}</small>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function StrategyComparisonPanel({
  trades,
  useInr,
  disabled,
  onRunGuide,
}: {
  trades: readonly {
    strategy: string;
    confirmed: number;
    points?: number;
    netInr?: number;
  }[];
  useInr: boolean;
  disabled: boolean;
  onRunGuide: (guide: NiftyPresetGuide) => void;
}) {
  const rows = useMemo(
    () => compareBacktestStrategies(trades, useInr),
    [trades, useInr],
  );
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
        {niftyPresetGuides.map((guide) => (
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
            {niftyPresetGuides.map((g) => (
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
