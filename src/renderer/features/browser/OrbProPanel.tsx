import {
  formatOrbProLog,
  mapPremiumToIndex,
  orbProPresets,
  type OrbProConfig,
  type OrbProPreset,
  type OrbProRangeInfo,
  type OrbProSignal,
  type OrbProSummary,
} from "../../../shared/research/orb-pro";

export function playOrbProAlertSound(side: 1 | -1) {
  try {
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = side === 1 ? 880 : 440;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
    osc.onended = () => void ctx.close();
  } catch {
    // AudioContext may be blocked if user has not interacted yet.
  }
}

export function notifyOrbProSignal(signal: OrbProSignal) {
  try {
    if (typeof Notification === "undefined") return;
    const dir = signal.side === 1 ? "BUY" : "SELL";
    const body = `ORB ${signal.setupKind.toUpperCase()} ${dir} ${signal.entry.toFixed(2)} · SL ${signal.stop.toFixed(2)} · TGT ${signal.target.toFixed(2)} (1:${signal.rewardRatio})${signal.highConviction ? " ★HC" : ""}`;
    if (Notification.permission === "granted") {
      new Notification(`15m ORB Pro · ${dir}`, { body });
    } else if (Notification.permission === "default") {
      void Notification.requestPermission().then((p) => {
        if (p === "granted") {
          new Notification(`15m ORB Pro · ${dir}`, { body });
        }
      });
    }
  } catch {
    // Desktop notification unavailable.
  }
}

export function OrbProSettings({
  config,
  onChange,
  signals,
  ranges,
  onClose,
}: {
  config: OrbProConfig;
  onChange: (patch: Partial<OrbProConfig>) => void;
  signals: OrbProSignal[];
  ranges: OrbProRangeInfo[];
  onClose: () => void;
}) {
  const num = (value: string, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const latestRange = ranges.at(-1);
  return (
    <div
      className="bigbar-ema-popover"
      role="dialog"
      aria-label="15m ORB Pro settings"
    >
      <div className="bigbar-ema-head">
        <strong>15m ORB Pro Settings</strong>
        <button type="button" onClick={onClose} aria-label="Close ORB settings">
          ×
        </button>
      </div>
      <div className="bigbar-ema-checks" role="group" aria-label="ORB Pro presets">
        {(Object.keys(orbProPresets) as OrbProPreset[]).map((key) => (
          <button
            key={key}
            type="button"
            className="month-pill"
            title={orbProPresets[key].description}
            onClick={() => onChange(orbProPresets[key].patch)}
          >
            {orbProPresets[key].label}
          </button>
        ))}
      </div>
      <div className="bigbar-ema-checks">
        <label>
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => onChange({ enabled: e.target.checked })}
          />
          ORB Pro Engine
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.enableBreakout}
            onChange={(e) => onChange({ enableBreakout: e.target.checked })}
          />
          Breakout
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.enableRetest}
            onChange={(e) => onChange({ enableRetest: e.target.checked })}
          />
          Retest
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.enableMomentum}
            onChange={(e) => onChange({ enableMomentum: e.target.checked })}
          />
          Momentum
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.enableReversal}
            onChange={(e) => onChange({ enableReversal: e.target.checked })}
          />
          Fakeout Reversal
        </label>
      </div>
      {latestRange && (
        <small style={{ display: "block", marginBottom: 6 }}>
          Range: <b>{latestRange.low.toFixed(2)} – {latestRange.high.toFixed(2)}</b> ({latestRange.width.toFixed(2)} pts / {(latestRange.widthPct * 100).toFixed(2)}%
          {latestRange.widthAtr !== undefined ? ` / ${latestRange.widthAtr.toFixed(2)}× ATR` : ""}) · Gap: <b>{latestRange.gapDir}</b> · Status: <b>{latestRange.status.toUpperCase()}</b>
          {latestRange.reason ? ` (${latestRange.reason})` : ""}
        </small>
      )}
      <div className="bigbar-ema-grid">
        <label>
          Range (min)
          <select
            value={config.rangeMinutes}
            onChange={(e) =>
              onChange({ rangeMinutes: Number(e.target.value) as 15 | 30 })
            }
          >
            <option value={15}>15m (09:15–09:30)</option>
            <option value={30}>30m (09:15–09:45)</option>
          </select>
        </label>
        <label>
          R:R Ratio
          <select
            value={config.rewardRatio}
            onChange={(e) =>
              onChange({
                rewardRatio: Number(e.target.value) as 1.5 | 2 | 3,
              })
            }
          >
            <option value={1.5}>1:1.5</option>
            <option value={2}>1:2</option>
            <option value={3}>1:3</option>
          </select>
        </label>
        <label>
          SL Type
          <select
            value={config.slType}
            onChange={(e) =>
              onChange({
                slType: e.target.value as OrbProConfig["slType"],
              })
            }
          >
            <option value="tight">Tight (Best)</option>
            <option value="edge">ORB Edge</option>
            <option value="mid">ORB Mid</option>
            <option value="opposite">Opposite Edge</option>
          </select>
        </label>
        <label>
          Min Grade
          <select
            value={config.minGrade}
            onChange={(e) =>
              onChange({
                minGrade: e.target.value as "B" | "A" | "A+",
              })
            }
          >
            <option value="A+">A+ Only</option>
            <option value="A">A &amp; A+</option>
            <option value="B">All (B, A, A+)</option>
          </select>
        </label>
        <label>
          Max Signals/Day
          <input
            type="number"
            min="1"
            max="10"
            value={config.maxSignalsPerDay}
            onChange={(e) =>
              onChange({
                maxSignalsPerDay: Math.min(10, Math.max(1, Math.round(num(e.target.value, 3)))),
              })
            }
          />
        </label>
        <label>
          Retest Wait
          <input
            type="number"
            min="1"
            max="12"
            value={config.retestWaitBars}
            onChange={(e) =>
              onChange({
                retestWaitBars: Math.min(12, Math.max(1, Math.round(num(e.target.value, 4)))),
              })
            }
          />
        </label>
        <label>
          Min Body %
          <input
            type="number"
            step="5"
            min="25"
            max="90"
            value={Math.round(config.minBodyRatio * 100)}
            onChange={(e) =>
              onChange({
                minBodyRatio: Math.min(90, Math.max(25, num(e.target.value, 45))) / 100,
              })
            }
          />
        </label>
        <label>
          Min ADX
          <input
            type="number"
            min="0"
            max="50"
            value={config.minAdx}
            onChange={(e) => {
              const v = Math.min(50, Math.max(0, num(e.target.value, 16)));
              onChange(
                config.maxAdx > 0 && v > config.maxAdx
                  ? { minAdx: v, maxAdx: v }
                  : { minAdx: v },
              );
            }}
          />
        </label>
        <label>
          Max ADX
          <input
            type="number"
            min="0"
            max="100"
            step="5"
            value={config.maxAdx}
            onChange={(e) => {
              const v = Math.min(100, Math.max(0, num(e.target.value, 55)));
              onChange(
                v > 0 && v < config.minAdx
                  ? { maxAdx: v, minAdx: v }
                  : { maxAdx: v },
              );
            }}
          />
        </label>
        <label>
          Trail @ R
          <input
            type="number"
            min="0.5"
            max="1.5"
            step="0.1"
            value={config.trailAtR}
            onChange={(e) =>
              onChange({
                trailAtR: Math.min(1.5, Math.max(0.5, num(e.target.value, 1.0))),
              })
            }
          />
        </label>
        <label>
          Max Chase ×ORB
          <input
            type="number"
            min="0.25"
            max="5"
            step="0.25"
            value={config.maxChaseRangeMultiple}
            onChange={(e) =>
              onChange({
                maxChaseRangeMultiple: Math.min(
                  5,
                  Math.max(0.25, num(e.target.value, 1.3)),
                ),
              })
            }
          />
        </label>
      </div>
      <div className="bigbar-ema-checks">
        <label>
          <input
            type="checkbox"
            checked={config.requireStrongCandle}
            onChange={(e) => onChange({ requireStrongCandle: e.target.checked })}
          />
          Strong candle
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireEmaAlignment}
            onChange={(e) => onChange({ requireEmaAlignment: e.target.checked })}
          />
          EMA {config.emaFastPeriod}/{config.emaSlowPeriod} align
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireEmaSlope}
            onChange={(e) => onChange({ requireEmaSlope: e.target.checked })}
          />
          EMA slope
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireEmaTrend}
            onChange={(e) => onChange({ requireEmaTrend: e.target.checked })}
          />
          EMA {config.emaTrendPeriod} trend
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireDiAlignment}
            onChange={(e) => onChange({ requireDiAlignment: e.target.checked })}
          />
          +DI/-DI align
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireSupertrend}
            onChange={(e) => onChange({ requireSupertrend: e.target.checked })}
          />
          Supertrend
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireHtfTrend}
            onChange={(e) => onChange({ requireHtfTrend: e.target.checked })}
          />
          15m HTF trend
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.skipExhaustedBreakout}
            onChange={(e) => onChange({ skipExhaustedBreakout: e.target.checked })}
          />
          No exhaustion bar
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.skipExtendedFromOrb}
            onChange={(e) => onChange({ skipExtendedFromOrb: e.target.checked })}
          />
          No chasing ORB
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireReversalSweep}
            onChange={(e) => onChange({ requireReversalSweep: e.target.checked })}
          />
          Sweep req (Rev)
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.skipLateFirstTrade}
            onChange={(e) => onChange({ skipLateFirstTrade: e.target.checked })}
          />
          No 1st after 14:00
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.disableFailedBreakoutRev}
            onChange={(e) =>
              onChange({ disableFailedBreakoutRev: e.target.checked })
            }
          />
          Skip Failed Brk Rev
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.showKeyLevels}
            onChange={(e) => onChange({ showKeyLevels: e.target.checked })}
          />
          PDH/PDL + Psych Lines
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.enablePsychConfluence}
            onChange={(e) =>
              onChange({ enablePsychConfluence: e.target.checked })
            }
          />
          Psych / ★SUPER Boost
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.enablePdhPdlSweep}
            onChange={(e) => onChange({ enablePdhPdlSweep: e.target.checked })}
          />
          PDH/PDL Sweep Setup
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireSuperLevel}
            onChange={(e) => onChange({ requireSuperLevel: e.target.checked })}
          />
          ★SUPER Level Only
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.skipGapExhaustion}
            onChange={(e) => onChange({ skipGapExhaustion: e.target.checked })}
          />
          Skip huge gap
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireGapAlignment}
            onChange={(e) => onChange({ requireGapAlignment: e.target.checked })}
          />
          Gap align
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requirePdhPdlConfluence}
            onChange={(e) => onChange({ requirePdhPdlConfluence: e.target.checked })}
          />
          PDH/PDL only
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.skipLunchChop}
            onChange={(e) => onChange({ skipLunchChop: e.target.checked })}
          />
          Skip 11:45–13:15
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.stopDayAfterLoss}
            onChange={(e) => onChange({ stopDayAfterLoss: e.target.checked })}
          />
          Stop after 1 SL
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.stopDayAfterWin}
            onChange={(e) => onChange({ stopDayAfterWin: e.target.checked })}
          />
          Stop after 1 Win
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.trailingToBreakeven}
            onChange={(e) => onChange({ trailingToBreakeven: e.target.checked })}
          />
          Trail SL→BE @ 1R
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.partialBookAtOneR}
            onChange={(e) => onChange({ partialBookAtOneR: e.target.checked })}
          />
          Book 50% @ 1R
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.scalpMode}
            onChange={(e) => onChange({ scalpMode: e.target.checked })}
          />
          Scalp (Prem SL/TGT)
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.alertsEnabled}
            onChange={(e) => onChange({ alertsEnabled: e.target.checked })}
          />
          Alerts
        </label>
      </div>
      {config.scalpMode && (() => {
        const mapped = mapPremiumToIndex(
          config.premiumSlPoints,
          config.premiumTargetPoints,
          config.optionDelta,
        );
        const qty = config.lotSize * config.lots;
        return (
          <div className="bigbar-ema-grid">
            <label>
              Prem SL
              <input
                type="number"
                min="2"
                max="100"
                value={config.premiumSlPoints}
                onChange={(e) =>
                  onChange({
                    premiumSlPoints: Math.min(100, Math.max(2, num(e.target.value, 10))),
                  })
                }
              />
            </label>
            <label>
              Prem TGT
              <input
                type="number"
                min="4"
                max="200"
                value={config.premiumTargetPoints}
                onChange={(e) =>
                  onChange({
                    premiumTargetPoints: Math.min(200, Math.max(4, num(e.target.value, 20))),
                  })
                }
              />
            </label>
            <label>
              Delta (Δ)
              <input
                type="number"
                step="0.05"
                min="0.2"
                max="0.95"
                value={config.optionDelta}
                onChange={(e) =>
                  onChange({
                    optionDelta: Math.min(0.95, Math.max(0.2, num(e.target.value, 0.5))),
                  })
                }
              />
            </label>
            <label>
              Lot Size
              <input
                type="number"
                step="5"
                min="1"
                max="500"
                value={config.lotSize}
                onChange={(e) =>
                  onChange({
                    lotSize: Math.min(500, Math.max(1, Math.round(num(e.target.value, 65)))),
                  })
                }
              />
            </label>
            <label>
              Lots
              <input
                type="number"
                min="1"
                max="50"
                value={config.lots}
                onChange={(e) =>
                  onChange({
                    lots: Math.min(50, Math.max(1, Math.round(num(e.target.value, 1)))),
                  })
                }
              />
            </label>
            <label>
              Fee (₹)
              <input
                type="number"
                step="5"
                min="0"
                max="500"
                value={config.roundTripFee}
                onChange={(e) =>
                  onChange({
                    roundTripFee: Math.min(500, Math.max(0, num(e.target.value, 40))),
                  })
                }
              />
            </label>
            <small>
              Spot SL: <b>{mapped.spotSlPoints} pts</b> (-₹{(config.premiumSlPoints * qty).toFixed(0)}) · Spot TGT: <b>{mapped.spotTargetPoints} pts</b> (+₹{(config.premiumTargetPoints * qty).toFixed(0)}) · Δ-estimated
            </small>
          </div>
        );
      })()}
      <div className="bigbar-ema-log">
        <strong>ORB Pro Signal Log ({signals.length})</strong>
        {signals.length === 0 ? (
          <p>No confirmed 15m ORB Pro signals in active session.</p>
        ) : (
          <ul>
            {[...signals].reverse().map((s) => (
              <li
                key={s.id}
                className={s.side === 1 ? "bigbar-log-buy" : "bigbar-log-sell"}
              >
                {formatOrbProLog(s)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function OrbProSummaryView({
  summary,
  signals,
}: {
  summary: OrbProSummary;
  signals: OrbProSignal[];
}) {
  const fmt = (v: number | null | undefined, suffix = "") =>
    v === null || v === undefined ? "—" : `${v.toFixed(2)}${suffix}`;
  return (
    <details open>
      <summary>
        15m ORB Pro Report · {summary.totalTrades} trades · Win rate{" "}
        {fmt(summary.winRate, "%")} · P&amp;L {fmt(summary.totalPnl, " pts")} ·
        Max DD {fmt(summary.maxDrawdown, " pts")} · PF {fmt(summary.profitFactor)}
      </summary>
      <p>
        Resolved {summary.resolvedTrades} · Wins {summary.wins} · Losses{" "}
        {summary.losses} · BE {summary.breakeven} · Avg R {fmt(summary.avgR, "R")}{" "}
        · HC ({summary.highConvictionTrades}) Win rate{" "}
        {fmt(summary.highConvictionWinRate, "%")}
      </p>
      <p>
        <strong>By Setup:</strong>{" "}
        {(Object.entries(summary.bySetup) as [string, { trades: number; wins: number; pnl: number }][])
          .map(
            ([k, v]) =>
              `${k}: ${v.trades}T (${v.wins}W, ${v.pnl >= 0 ? "+" : ""}${v.pnl.toFixed(1)} pts)`,
          )
          .join(" · ")}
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
                  "Setup",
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
                  <td>{s.setupKind}</td>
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
