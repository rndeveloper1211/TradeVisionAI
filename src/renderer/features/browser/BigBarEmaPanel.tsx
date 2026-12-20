import {
  bigBarEmaPresets,
  formatBigBarEmaLog,
  mapPremiumToIndex,
  type BigBarEmaConfig,
  type BigBarEmaPreset,
  type BigBarEmaSignal,
  type BigBarEmaSummary,
} from "../../../shared/research/big-bar-ema";

export function playBigBarAlertSound(side: 1 | -1) {
  try {
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = side === 1 ? 784 : 523.25;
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

export function notifyBigBarSignal(signal: BigBarEmaSignal) {
  try {
    if (typeof Notification === "undefined") return;
    const dir = signal.side === 1 ? "BUY" : "SELL";
    const body = `${dir} ${signal.entry.toFixed(2)} · SL ${signal.stop.toFixed(2)} · TGT ${signal.target.toFixed(2)} (1:${signal.rewardRatio})${signal.highConviction ? " ★HC" : ""}`;
    if (Notification.permission === "granted") {
      new Notification(`Big Bar + 9/15 EMA · ${dir}`, { body });
    } else if (Notification.permission === "default") {
      void Notification.requestPermission().then((p) => {
        if (p === "granted") {
          new Notification(`Big Bar + 9/15 EMA · ${dir}`, { body });
        }
      });
    }
  } catch {
    // Desktop notification unavailable.
  }
}

export function BigBarEmaSettings({
  config,
  onChange,
  signals,
  onClose,
}: {
  config: BigBarEmaConfig;
  onChange: (patch: Partial<BigBarEmaConfig>) => void;
  signals: BigBarEmaSignal[];
  onClose: () => void;
}) {
  const num = (value: string, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  return (
    <div
      className="bigbar-ema-popover"
      role="dialog"
      aria-label="Big Bar + 9/15 EMA settings"
    >
      <div className="bigbar-ema-head">
        <strong>Big Bar + 9/15 EMA Settings</strong>
        <button type="button" onClick={onClose} aria-label="Close settings">
          ×
        </button>
      </div>
      <div className="bigbar-ema-checks" role="group" aria-label="Big Bar presets">
        {(Object.keys(bigBarEmaPresets) as BigBarEmaPreset[]).map((key) => (
          <button
            key={key}
            type="button"
            className="month-pill"
            title={bigBarEmaPresets[key].description}
            onClick={() => onChange(bigBarEmaPresets[key].patch)}
          >
            {bigBarEmaPresets[key].label}
          </button>
        ))}
      </div>
      <div className="bigbar-ema-grid">
        <label>
          Body × Avg(10)
          <input
            type="number"
            step="0.1"
            min="1"
            max="5"
            value={config.bodyMultiplier}
            onChange={(e) =>
              onChange({
                bodyMultiplier: Math.min(5, Math.max(1, num(e.target.value, 1.5))),
              })
            }
          />
        </label>
        <label>
          ATR(14) ×
          <input
            type="number"
            step="0.1"
            min="0.5"
            max="5"
            value={config.atrMultiplier}
            onChange={(e) =>
              onChange({
                atrMultiplier: Math.min(5, Math.max(0.5, num(e.target.value, 1.2))),
              })
            }
          />
        </label>
        <label>
          Min Body %
          <input
            type="number"
            step="5"
            min="30"
            max="95"
            value={Math.round(config.minBodyRatio * 100)}
            onChange={(e) =>
              onChange({
                minBodyRatio:
                  Math.min(95, Math.max(30, num(e.target.value, 60))) / 100,
              })
            }
          />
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
                slType: e.target.value as "nearest" | "bigbar" | "ema15",
              })
            }
          >
            <option value="nearest">Nearest (Tight)</option>
            <option value="bigbar">Big Bar H/L</option>
            <option value="ema15">EMA 15</option>
          </select>
        </label>
        <label>
          Max Signals/Day
          <input
            type="number"
            step="1"
            min="1"
            max="10"
            value={config.maxSignalsPerDay}
            onChange={(e) =>
              onChange({
                maxSignalsPerDay: Math.min(
                  10,
                  Math.max(1, Math.round(num(e.target.value, 3))),
                ),
              })
            }
          />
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
            <option value="A+">A+ Only (Strictest)</option>
            <option value="A">A &amp; A+ (Best)</option>
            <option value="B">All (B, A, A+)</option>
          </select>
        </label>
        <label>
          Min ADX({config.adxPeriod})
          <input
            type="number"
            step="1"
            min="0"
            max="50"
            value={config.minAdx}
            onChange={(e) =>
              onChange({
                minAdx: Math.min(50, Math.max(0, num(e.target.value, 18))),
              })
            }
          />
        </label>
        <label>
          Max ADX
          <input
            type="number"
            step="5"
            min="0"
            max="100"
            value={config.maxAdx}
            onChange={(e) =>
              onChange({
                maxAdx: Math.min(100, Math.max(0, num(e.target.value, 50))),
              })
            }
          />
        </label>
        <label>
          Trend EMA
          <input
            type="number"
            step="5"
            min="20"
            max="200"
            value={config.emaTrendPeriod}
            onChange={(e) =>
              onChange({
                emaTrendPeriod: Math.min(
                  200,
                  Math.max(20, Math.round(num(e.target.value, 50))),
                ),
              })
            }
          />
        </label>
        <label>
          Fast EMA
          <input
            type="number"
            step="1"
            min="3"
            max="50"
            value={config.emaFastPeriod}
            onChange={(e) =>
              onChange({
                emaFastPeriod: Math.min(
                  50,
                  Math.max(3, Math.round(num(e.target.value, 9))),
                ),
              })
            }
          />
        </label>
        <label>
          Slow EMA
          <input
            type="number"
            step="1"
            min="5"
            max="100"
            value={config.emaSlowPeriod}
            onChange={(e) =>
              onChange({
                emaSlowPeriod: Math.min(
                  100,
                  Math.max(5, Math.round(num(e.target.value, 15))),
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
            checked={config.requireEmaTrend}
            onChange={(e) => onChange({ requireEmaTrend: e.target.checked })}
          />
          EMA {config.emaTrendPeriod} trend filter
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireSupertrend}
            onChange={(e) => onChange({ requireSupertrend: e.target.checked })}
          />
          Supertrend({config.supertrendPeriod},{config.supertrendMultiplier})
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireDiAlignment}
            onChange={(e) => onChange({ requireDiAlignment: e.target.checked })}
          />
          +DI / -DI align
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireStrongConfirm}
            onChange={(e) => onChange({ requireStrongConfirm: e.target.checked })}
          />
          Strong confirm candle
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.stopDayAfterLoss}
            onChange={(e) => onChange({ stopDayAfterLoss: e.target.checked })}
          />
          Stop day after 1 SL
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.stopDayAfterWin}
            onChange={(e) => onChange({ stopDayAfterWin: e.target.checked })}
          />
          Stop day after 1 Win
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.scalpMode}
            onChange={(e) => onChange({ scalpMode: e.target.checked })}
          />
          Scalp Mode (Prem SL/TGT on Spot)
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.partialBookAtOneR}
            onChange={(e) => onChange({ partialBookAtOneR: e.target.checked })}
          />
          Book 50% @ 1R + BE
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.skipLunchChop}
            onChange={(e) => onChange({ skipLunchChop: e.target.checked })}
          />
          Skip 11:45–13:15 chop
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.trailingToBreakeven}
            onChange={(e) => onChange({ trailingToBreakeven: e.target.checked })}
          />
          Trail SL → Entry at 1R
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.requireTrendSlope}
            onChange={(e) => onChange({ requireTrendSlope: e.target.checked })}
          />
          EMA Slope filter
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.skipExhaustion}
            onChange={(e) => onChange({ skipExhaustion: e.target.checked })}
          />
          Skip exhaustion runs
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.alertsEnabled}
            onChange={(e) => onChange({ alertsEnabled: e.target.checked })}
          />
          Desktop + Sound alert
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
              Prem SL (pts)
              <input
                type="number"
                step="1"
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
              Prem TGT (pts)
              <input
                type="number"
                step="1"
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
                step="1"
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
              Fee (₹/trade)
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
        <strong>Signal Log ({signals.length})</strong>
        {signals.length === 0 ? (
          <p>No confirmed Big Bar + 9/15 EMA signals in active session.</p>
        ) : (
          <ul>
            {[...signals].reverse().map((s) => (
              <li
                key={s.id}
                className={s.side === 1 ? "bigbar-log-buy" : "bigbar-log-sell"}
              >
                {formatBigBarEmaLog(s)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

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
