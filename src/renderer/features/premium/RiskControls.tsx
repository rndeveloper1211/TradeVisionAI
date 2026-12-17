import type { RiskSettings } from "../../../shared/managed-paper";
import { dailyExposure, type DailyRiskState } from "../../../shared/risk";
import { Button } from "../../components/ui/button";
export function RiskControls({
  value,
  change,
  enabled,
  enable,
  disabled,
  halted,
  toggle,
  ledger,
  live,
}: {
  value: RiskSettings;
  change: (v: RiskSettings) => void;
  enabled: boolean;
  enable: (b: boolean) => void;
  disabled: boolean;
  halted: boolean;
  toggle: () => void;
  ledger?: DailyRiskState;
  live: boolean;
}) {
  const field = (k: keyof RiskSettings, label: string, step = 1) => (
    <label>
      {label}{" "}
      <input
        type="number"
        disabled={disabled}
        step={step}
        style={{ width: "8em" }}
        value={value[k] as number}
        onChange={(e) => change({ ...value, [k]: Number(e.target.value) })}
      />
    </label>
  );
  const atr =
    value.stop === "ATR" ||
    value.stop === "VOLATILITY" ||
    value.trail === "ATR";
  return (
    <section className="ix-panel">
      <div className="ix-line">
        <label>
          <input
            type="checkbox"
            checked={enabled}
            disabled={disabled}
            onChange={(e) => enable(e.target.checked)}
          />{" "}
          Managed paper risk
        </label>
        <Button variant={halted ? "primary" : "danger"} onClick={toggle}>
          {halted ? "Resume entries" : "Halt new entries"}
        </Button>
        {halted && <b>Entries paused · Existing exits stay active</b>}
      </div>
      {enabled && (
        <>
          <p>
            {live
              ? "Live paper limits use this device’s IST day."
              : "Each CSV replay starts with a fresh ledger."}{" "}
            Point targets only. Configured lots are the maximum.
          </p>
          <div className="ix-line">
            {field("capital", "Capital ₹")}
            {field("percent", "Risk %", 0.01)}
            {field("dailyLoss", "Daily loss ₹")}
            {field("trades", "Trades/day")}
            {field("streak", "Loss streak")}
            {field("cooldown", "Cooldown min")}
          </div>
          <div className="ix-line">
            {(["stop", "trail"] as const).map((k) => (
              <label key={k}>
                {k === "stop" ? "Initial stop" : "Trail after T1"}{" "}
                <select
                  disabled={disabled}
                  value={value[k]}
                  onChange={(e) => change({ ...value, [k]: e.target.value })}
                >
                  {(k === "stop"
                    ? ["FIXED", "SWING", "ATR", "VOLATILITY"]
                    : ["OFF", "FIXED", "STEP", "ATR"]
                  ).map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            ))}
            {atr && field("period", "ATR bars")}
            {(value.stop === "ATR" || value.trail === "ATR") &&
              field("multiplier", "ATR multiple", 0.01)}
            {value.stop === "VOLATILITY" &&
              field("referenceAtr", "Reference ATR", 0.01)}
            {value.stop === "SWING" && (
              <>
                {field("pivot", "Pivot bars/side")}
                {field("buffer", "Buffer pts", 0.01)}
              </>
            )}
            {["STEP", "FIXED"].includes(value.trail) &&
              field("distance", "Trail pts", 0.01)}
            <label>
              <input
                type="checkbox"
                disabled={disabled}
                checked={value.breakEven}
                onChange={(e) =>
                  change({ ...value, breakEven: e.target.checked })
                }
              />{" "}
              Break even after T1 (before fees)
            </label>
          </div>
          {ledger && (
            <p>
              {ledger.sessionDay} · {ledger.tradesToday} trades · Realized ₹
              {ledger.realizedNetPaise / 100} · Reserved risk ₹
              {dailyExposure(ledger).reservedRiskPaise / 100} · Consecutive
              losses {ledger.consecutiveLosses}
              {ledger.cooldownUntilSec > ledger.nowSec &&
                " · Cooldown until " +
                  new Date(ledger.cooldownUntilSec * 1000).toLocaleTimeString(
                    "en-IN",
                    { timeZone: "Asia/Kolkata" },
                  ) +
                  " IST"}
            </p>
          )}
        </>
      )}
    </section>
  );
}
