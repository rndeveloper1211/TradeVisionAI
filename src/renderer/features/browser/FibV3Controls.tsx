import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Button } from "../../components/ui/button";
import type { Send } from "../../services/desktop";
import {
  defaultFibV3,
  combo2FibV3,
  pineFibV3,
  pineCleanRules,
  fibV3ConfigSchema,
  fibV3Sessions,
  defaultFibPulse,
  combinedFibPulse,
  reversalFibPulse,
  v42FibPulse,
  fibPulseConfigSchema,
  type FibChartConfig,
} from "../../../shared/research/fib-v3-config";
import { dayOpen } from "../../../shared/chart-strategies";
import type { FibV3ChartResult } from "../../../shared/research/fib-v3";

const storageKey = "tradevision.fibV3";
const niftyEnabledKey = storageKey + ".nifty50.v2.enabled";
const profileKey = (nifty: boolean) =>
  storageKey + (nifty ? ".nifty50.v2.profile" : ".profile");
const profile = (config: FibChartConfig) =>
  "profile" in config
    ? config.profile
    : config.combo2Ema20
      ? "combo2"
      : config.pineClean
        ? "pine"
        : "enhanced";
const settingsKey = (name: string) =>
  name === "enhanced" ? storageKey : storageKey + "." + name;
function initialConfig(nifty: boolean) {
  try {
    const name = localStorage.getItem(profileKey(nifty));
    if (
      nifty &&
      ![
        "pulse",
        "pulseReversal",
        "pulseCombined",
        "pulseV42",
        "combo2",
        "pine",
        "enhanced",
      ].includes(name ?? "")
    )
      return readConfig("pulseCombined");
    return readConfig(name);
  } catch {
    return nifty ? combinedFibPulse : combo2FibV3;
  }
}

function niftyOverlayEnabled() {
  try {
    return localStorage.getItem(niftyEnabledKey) !== "off";
  } catch {
    return true;
  }
}
const pulseNumbers = [
  ["history", "Recent plans", 1, 100, 1],
  ["minBodyPct", "Min body ratio", 0.1, 0.9, 0.05],
  ["maxExtATR", "Max EMA21 distance (ATR)", 0.8, undefined, 0.1],
  ["maxTr", "Max entries per day", 1, 20, 1],
  ["maxATR", "Max stop (ATR)", 0.5, undefined, 0.1],
  ["t2Mult", "T2 (R)", 1, undefined, 0.5],
  ["cost", "Cost and slippage (pts)", 0, undefined, 0.5],
] as const;
const pulseFlags = [
  ["useDrive", "Opening drive"],
  ["useOpenCeFollow", "OPEN CE with two rising green candles"],
  ["useEma", "EMA 9/21 setups"],
  ["useFib", "Morning Fib setups"],
  ["showFib", "Morning Fib lines"],
  ["showRRBoxes", "Risk/reward boxes"],
  ["showLabels", "Entry details"],
  ["showExits", "Exit labels"],
] as const;
const numericFields = [
  ["history", "Recent plans", 1, 100, 1],
  ["levelA", "Extra level A (0 off)", 0, undefined, "any"],
  ["levelB", "Extra level B (0 off)", 0, undefined, "any"],
  ["capAtr", "Max stop in ATR", 0.1, undefined, 0.1],
  ["hardStop", "Hard stop (pts, 0 off)", 0, undefined, "any"],
  ["t1R", "T1 (R)", 0.1, undefined, "any"],
  ["t2R", "T2 (R)", 0.1, undefined, "any"],
  ["book", "Book at T1 (%)", 0, 95, 1],
  ["cost", "Cost and slippage (pts)", 0, undefined, "any"],
  ["minReward", "Min net reward / risk", 0, undefined, "any"],
  ["maxTrades", "Max entries per day", 1, 30, 1],
  ["maxLosses", "Max daily losses", 1, 30, 1],
  ["lossLimit", "Daily loss limit (pts, 0 off)", 0, undefined, "any"],
  ["cooldown", "Wait bars after exit", 0, 100, 1],
] as const;
const extraNumbers = [
  ["levelChopMinutes", "Opposite Fib skips window (min)", 5, 60, 1],
  ["levelCooldownMinutes", "Fib level cooldown (min)", 5, 120, 1],
  ["emaPullbackSeparationAtr", "EMA separation (ATR)", 0.05, 2, 0.05],
  ["emaPullbackTargetR", "EMA pullback full exit (R)", 0.1, 10, "any"],
  ["fibRejectionStop", "Fib rejection max stop (pts)", 0.01, undefined, "any"],
  [
    "fibRejectionStopAtr",
    "Fib rejection max stop (ATR)",
    0.01,
    undefined,
    "any",
  ],
  ["fibRejectionWick", "Fib rejection wick fraction", 0.35, 0.9, 0.01],
  [
    "fibRejectionConfirmBody",
    "Fib rejection confirmation body fraction",
    0.42,
    1,
    0.01,
  ],
  ["pdlStop", "PDL max stop (pts)", 0.01, undefined, "any"],
] as const;
const sessionFields = [
  ["opening", "Opening range"],
  ["morning", "Morning entries"],
  ["afternoon", "Afternoon entries"],
  ["square", "Square-off window"],
] as const;
const checkboxFields = [
  ["ce", "CE"],
  ["pe", "PE"],
  ["pm", "PM trend"],
  ["showEMA", "Show EMA 9 / 21"],
] as const;
const extraFlags = [
  ["fibRejection", "Fib rejection"],
  ["fibMomentum", "Fib momentum"],
  ["sameLevelCooldown", "Same-level cooldown"],
  ["enhanceFibRejection", "Enhanced Fib rejection"],
  ["enableFibRetestFix", "Fib momentum-to-retest handoff"],
] as const;
const istDate = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});
const istTime = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

function readConfig(name: string | null): FibChartConfig {
  if (
    name === "pulse" ||
    name === "pulseReversal" ||
    name === "pulseCombined" ||
    name === "pulseV42"
  ) {
    const defaults =
      name === "pulseCombined"
        ? combinedFibPulse
        : name === "pulseV42"
          ? v42FibPulse
          : name === "pulse"
            ? defaultFibPulse
            : reversalFibPulse;
    try {
      const saved = localStorage.getItem(settingsKey(name));
      if (!saved) return defaults;
      const parsed = fibPulseConfigSchema.parse(JSON.parse(saved));
      return parsed.profile === name ? parsed : defaults;
    } catch {
      return defaults;
    }
  }
  const combo = name === "combo2" || name === null;
  const pine = name !== "enhanced";
  try {
    const saved = localStorage.getItem(
      settingsKey(combo ? "combo2" : pine ? "pine" : "enhanced"),
    );
    if (saved) {
      const raw: unknown = JSON.parse(saved);
      const config = fibV3ConfigSchema.parse(raw);
      if (combo)
        return {
          ...combo2FibV3,
          history: config.history,
          cost: config.cost,
          showEMA: config.showEMA,
        };
      if (
        !pine &&
        raw &&
        typeof raw === "object" &&
        !("sameLevelCooldown" in raw) &&
        config.morning === "0930-1130"
      )
        config.morning = defaultFibV3.morning;
      fibV3Sessions(config);
      return pine ? { ...config, ...pineCleanRules } : config;
    }
  } catch {
    // Use the selected profile defaults if preferences are unavailable.
  }
  return combo ? combo2FibV3 : pine ? pineFibV3 : defaultFibV3;
}

function FibSettings({
  config,
  save,
  close,
}: {
  config: FibChartConfig;
  save: (config: FibChartConfig) => void;
  close: () => void;
}) {
  const [error, setError] = useState("");
  const pulse = "profile" in config;
  const numbers = pulse
    ? pulseNumbers
    : config.combo2Ema20
      ? numericFields.filter(([key]) => key === "history" || key === "cost")
      : config.pineClean
        ? numericFields
        : [...numericFields, ...extraNumbers];
  const flags = pulse
    ? config.profile === "pulseV42"
      ? pulseFlags.filter(
          ([key]) => key !== "useDrive" && key !== "useOpenCeFollow",
        )
      : config.profile === "pulseReversal" ||
          config.profile === "pulseCombined"
        ? [
            ...pulseFlags,
            [
              "allowEarlyReversal",
              "Allow REV CE on PE stop bar or next 3 bars (experimental)",
            ] as const,
          ]
        : pulseFlags
    : config.combo2Ema20
      ? checkboxFields.filter(([key]) => key === "showEMA")
      : config.pineClean
        ? checkboxFields
        : [...checkboxFields, ...extraFlags];
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = Object.fromEntries(form);
    const values = {
      ...config,
      ...fields,
      ...Object.fromEntries(
        numbers.map(([key]) => [key, Number(form.get(key))]),
      ),
      ...Object.fromEntries(flags.map(([key]) => [key, form.has(key)])),
    };
    try {
      if (pulse) {
        save(
          fibPulseConfigSchema.parse({
            ...values,
            mEndTime: Number(form.get("mEndTime")),
          }),
        );
        return;
      }
      const valid = fibV3ConfigSchema.parse(values);
      fibV3Sessions(valid);
      save(valid);
    } catch (e) {
      setError(
        e instanceof Error && e.name !== "ZodError"
          ? e.message
          : "Check the Fib settings and session times.",
      );
    }
  };
  const defaults: Record<string, unknown> = config;
  return (
    <form className="fib-v3-settings" onSubmit={submit}>
      {pulse && config.profile !== "pulseV42" && (
        <p>
          5m · Confirm on the next close · 50% at 1R, then move SL to entry ·
          Time exit on the 15:10 IST candle.
        </p>
      )}
      {pulse && config.profile === "pulseV42" && (
        <p>
          5m · V4.2 EMA + Fib Enhanced · Enters on the signal bar close after
          Morning end · 50% at 1R, then move SL to entry · Time exit on 15:10 IST.
        </p>
      )}
      {pulse && config.profile === "pulseCombined" && (
        <p>
          Paper · Combines V4.2 EMA+Fib, FibPulse 9/21 &amp; REV CE, Fib V3
          (Combo 2), 15m ORB Pro + 5 level setups, Auto Fib and Big Bar + 9/15
          EMA on the 5m close. Skips stops below 30 pts (or 10× cost). Flash drawings and
          separate ORB alerts pause in this profile.
        </p>
      )}
      {pulse && config.profile === "pulseReversal" && (
        <p>
          Paper study · Morning Fib takes PE only. REV CE requires a green
          recovery and a bullish EMA crossover within 60 minutes of a PE stop.
          The normal cooldown applies unless you enable early entry.
        </p>
      )}
      {!pulse && config.combo2Ema20 && (
        <p>
          5m candles · 15m EMA20 filter · 1 trade per session · 50% at 1R, 50%
          at 2R · Breakeven after a favorable T1 close. Load at least 4 prior
          sessions.
        </p>
      )}
      <div className="fib-v3-fields">
        {pulse ? (
          <label>
            Morning end (IST)
            <select name="mEndTime" defaultValue={config.mEndTime}>
              {Array.from({ length: 15 }, (_, i) => {
                const minutes = 560 + 5 * i;
                const hour = Math.floor(minutes / 60);
                const minute = minutes % 60;
                return (
                  <option key={minutes} value={hour * 100 + minute}>
                    {String(hour).padStart(2, "0")}:
                    {String(minute).padStart(2, "0")}
                  </option>
                );
              })}
            </select>
          </label>
        ) : (
          !config.combo2Ema20 && (
            <>
              <label>
                Confirmation
                <select name="mode" defaultValue={config.mode}>
                  <option>Balanced</option>
                  <option>Selective</option>
                  <option>Original</option>
                </select>
              </label>
              <label>
                VWAP
                <select name="vwap" defaultValue={config.vwap}>
                  <option>Auto</option>
                  <option>Required</option>
                  <option>Off</option>
                </select>
              </label>
              {!config.pineClean && (
                <>
                  <label>
                    Rejection and momentum levels
                    <select name="fibAnchor" defaultValue={config.fibAnchor}>
                      <option>Opening range</option>
                      <option>Previous day</option>
                    </select>
                  </label>
                  <label>
                    EMA pullbacks
                    <select
                      name="emaPullbacks"
                      defaultValue={config.emaPullbacks}
                    >
                      <option>Enhanced</option>
                      <option>Legacy</option>
                      <option>Off</option>
                    </select>
                  </label>
                  <label>
                    PDL setups
                    <select name="pdlSetups" defaultValue={config.pdlSetups}>
                      <option>Enhanced</option>
                      <option>Legacy</option>
                      <option>Off</option>
                    </select>
                  </label>
                  <label>
                    EMA pullback cutoff (IST)
                    <input
                      name="emaPullbackCutoff"
                      pattern="[0-9]{4}"
                      title="HHMM in IST"
                      defaultValue={config.emaPullbackCutoff}
                      required
                    />
                  </label>
                </>
              )}
              {sessionFields.map(([key, label]) => (
                <label key={key}>
                  {label} (IST)
                  <input
                    name={key}
                    pattern="[0-9]{4}-[0-9]{4}"
                    title="HHMM-HHMM in IST"
                    defaultValue={config[key]}
                    required
                  />
                </label>
              ))}
            </>
          )
        )}
        {numbers.map(([key, label, min, max, step]) => (
          <label key={key}>
            {label}
            <input
              name={key}
              type="number"
              min={min}
              max={max}
              step={step}
              defaultValue={Number(defaults[key])}
              required
            />
          </label>
        ))}
      </div>
      <div className="fib-v3-row">
        {flags.map(([key, label]) => (
          <label key={key}>
            <input
              name={key}
              type="checkbox"
              defaultChecked={Boolean(defaults[key])}
            />{" "}
            {pulse && config.profile === "pulseCombined" && key === "showFib"
              ? "Morning Fib lines and EMA 9/21"
              : label}
          </label>
        ))}
        <Button size="small" variant="primary" type="submit">
          Apply
        </Button>
        <Button size="small" type="button" onClick={close}>
          Cancel
        </Button>
        {error && <span role="alert">{error}</span>}
      </div>
    </form>
  );
}

function formatPrice(value: number, tick?: number) {
  return tick
    ? (Math.round(value / tick) * tick).toFixed(
        (String(tick).split(".")[1] ?? "").length,
      )
    : value;
}

export function ReversalPlan({ result }: { result: FibV3ChartResult }) {
  const { latest: trade, lastClose, tick } = result;
  if (!trade || !lastClose || dayOpen(trade.time) !== dayOpen(lastClose - 1))
    return null;
  const px = (value: number) => formatPrice(value, tick);
  return (
    <div className="fib-v3-row fib-v3-plan" aria-label="Latest paper setup">
      <strong>
        Paper · {trade.setup}
        {trade.sources && trade.sources.length > 1
          ? ` (${trade.sources.join(" + ")})`
          : ""}{" "}
        · {istDate.format(trade.confirmed * 1000)} IST
      </strong>
      <span>Entry {px(trade.entry)}</span>
      <span className="fib-risk" title={"Initial SL " + px(trade.initialStop)}>
        SL {px(trade.stop)}
        {trade.stopMovedAt !== undefined && " (entry)"}
      </span>
      <span
        className="fib-reward"
        title={
          trade.bookedAt !== undefined
            ? "50% booked on " +
              istTime.format(trade.bookedAt * 1000) +
              " bar IST"
            : "First target · dashed line"
        }
      >
        T1 {px(trade.t1)}
        {trade.bookedAt !== undefined && " ✓ 50%"}
      </span>
      <span className="fib-reward">T2 {px(trade.t2)}</span>
      {trade.exit && (
        <strong>
          {trade.exit.reason} @ {px(trade.exit.price)} ·{" "}
          {trade.exit.points.toFixed(1)} pts
        </strong>
      )}
    </div>
  );
}

export function FibV3Controls({
  tab,
  niftyFlash,
  onReversalTab,
  onCombinedTab,
  flash = niftyFlash,
  enabled: tabEnabled,
  setEnabled: setTabEnabled,
  paused,
  send,
}: {
  tab: string;
  niftyFlash: boolean;
  onReversalTab?: (tab: string | undefined) => void;
  onCombinedTab?: (tab: string | undefined) => void;
  flash?: boolean;
  enabled: boolean | undefined;
  setEnabled: (enabled: boolean) => void;
  paused: boolean;
  send: Send;
}) {
  const [config, setConfig] = useState(() => initialConfig(niftyFlash));
  const [initialEnabled] = useState(() =>
    niftyFlash ? niftyOverlayEnabled() : undefined,
  );
  const enabled = tabEnabled ?? initialEnabled;
  const setEnabled = (value: boolean) => {
    setTabEnabled(value);
    if (!niftyFlash) return;
    try {
      localStorage.setItem(niftyEnabledKey, value ? "on" : "off");
    } catch {
      // Keep the tab setting for this session.
    }
  };
  const [settings, setSettings] = useState(false);
  const [audit, setAudit] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const [status, setStatus] = useState("");
  const [result, setResult] = useState<FibV3ChartResult>();
  const pending = useRef(false);
  const combined = "profile" in config && config.profile === "pulseCombined";
  const combineFlash = !!enabled && flash && combined;
  useLayoutEffect(() => {
    if (!combineFlash || !onCombinedTab) return;
    onCombinedTab(tab);
    return () => onCombinedTab(undefined);
  }, [combineFlash, onCombinedTab, tab]);

  useEffect(() => {
    if (enabled === undefined || paused) return;
    let clearFlash = combineFlash;
    let cancelled = false,
      cleared = false;
    const draw = async () => {
      if (pending.current || cancelled || cleared) return;
      pending.current = true;
      try {
        if (clearFlash) {
          const old = await send({ type: "flashDraw", tab, clear: true });
          if (cancelled) return;
          if (!old.ok) {
            if (!old.error.includes("Chart busy")) setStatus(old.error);
            return;
          }
          clearFlash = false;
        }
        const response = await send({
          type: "fibV3Draw",
          tab,
          clear: !enabled,
          alerts,
          config,
        });
        if (cancelled) return;
        if (!response.ok) {
          if (!response.error.includes("Chart busy")) {
            setResult(undefined);
            setStatus(response.error);
          }
          return;
        }
        const scan = response.fibV3;
        if (!scan) return;
        if (!enabled) cleared = true;
        setResult(enabled ? scan : undefined);
        setStatus(enabled ? scan.status : "");
      } catch (e) {
        if (!cancelled) {
          setResult(undefined);
          setStatus(e instanceof Error ? e.message : "Fib chart check failed.");
        }
      } finally {
        pending.current = false;
      }
    };
    void draw();
    const timer = window.setInterval(() => void draw(), 4700);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [alerts, combineFlash, config, enabled, paused, send, tab]);

  const save = (valid: FibChartConfig) => {
    setConfig(valid);
    if (("profile" in valid || valid.combo2Ema20) && !enabled) setEnabled(true);
    setResult(undefined);
    setStatus("");
    setSettings(false);
    try {
      localStorage.setItem(settingsKey(profile(valid)), JSON.stringify(valid));
      localStorage.setItem(profileKey(niftyFlash), profile(valid));
    } catch {
      // The chart can use the session settings without local storage.
    }
  };
  const pulse = "profile" in config;
  const reversalVisible =
    niftyFlash &&
    enabled &&
    pulse &&
    config.profile === "pulseReversal" &&
    config.showRRBoxes &&
    result?.resolution === "5";
  useEffect(() => {
    if (!reversalVisible || !onReversalTab) return;
    onReversalTab(tab);
    return () => onReversalTab(undefined);
  }, [reversalVisible, onReversalTab, tab]);

  const study = combined
    ? "Combined Fib"
    : pulse
      ? config.profile === "pulseReversal"
        ? "FibPulse Reversal"
        : config.profile === "pulseV42"
          ? "V4.2 EMA + Fib"
          : "FibPulse Pro"
      : "Fib V3 Clean";
  const trade = result?.latest;
  const metrics = result?.metrics;
  const price = (value: number) =>
    formatPrice(value, pulse ? result?.tick : undefined);
  const format = (value?: number) =>
    value === undefined ? "—" : Number(value.toFixed(2)).toString();
  return (
    <section className="fib-v3-controls" aria-label={study}>
      <div className="fib-v3-row">
        <Button
          size="small"
          variant={enabled ? "primary" : undefined}
          aria-pressed={!!enabled}
          disabled={paused}
          onClick={() => {
            setResult(undefined);
            setStatus(
              enabled ? "Clearing Fib overlay…" : "Checking closed candles…",
            );
            setEnabled(!enabled);
          }}
        >
          {study}
        </Button>
        <select
          aria-label="Fib V3 rules"
          title="Select a Fib study. FibPulse, V4.2, Combined Fib and Combo 2 require regular 5m candles."
          disabled={paused}
          value={profile(config)}
          onChange={(e) => save(readConfig(e.target.value))}
        >
          <option value="pulseCombined">
            Combined Fib · V4.2 + All (paper) · 5m
          </option>
          <option value="pulseV42">V4.2 EMA + Fib Enhanced · 5m</option>
          <option value="combo2">Combo 2 · Split + 15m EMA20</option>
          <option value="pulse">FibPulse Pro 9/21 · 5m</option>
          <option value="pulseReversal">
            FibPulse · CE Reversal (paper) · 5m
          </option>
          <option value="pine">Pine Clean (Original)</option>
          <option value="enhanced">Enhanced</option>
        </select>
        <Button
          size="small"
          aria-expanded={settings}
          disabled={paused}
          onClick={() => setSettings(!settings)}
        >
          Fib settings
        </Button>
        {enabled && (
          <>
            <Button
              size="small"
              aria-pressed={alerts}
              onClick={() => setAlerts(!alerts)}
            >
              Fib alerts
            </Button>
            <Button
              size="small"
              aria-expanded={audit}
              onClick={() => setAudit(!audit)}
            >
              Fib summary
            </Button>
          </>
        )}
        {status && <span role="status">{status}</span>}
        {pulse && enabled && metrics && (
          <span>
            Trades {metrics.closed} · Win{" "}
            {metrics.winPercent === undefined
              ? "—"
              : Math.round(metrics.winPercent) + "%"}{" "}
            · Net {metrics.net.toFixed(1)} pts
          </span>
        )}
      </div>
      {enabled &&
        !paused &&
        pulse &&
        (combined ||
          config.profile === "pulseReversal" ||
          config.profile === "pulseV42") &&
        result && <ReversalPlan result={result} />}
      {settings && !paused && (
        <FibSettings
          key={profile(config)}
          config={config}
          save={save}
          close={() => setSettings(false)}
        />
      )}
      {!!enabled && audit && (
        <div className="fib-v3-audit">
          <div className="fib-v3-row">
            {metrics && (
              <span>
                Loaded candles · Net {format(metrics.net)} pts · Wins{" "}
                {metrics.winPercent === undefined
                  ? "—"
                  : format(metrics.winPercent) + "%"}
                {" · PF " +
                  format(metrics.profitFactor) +
                  " · Drawdown " +
                  format(metrics.drawdown) +
                  " pts"}
              </span>
            )}
            {trade && (
              <span>
                {trade.setup} · Entry {price(trade.entry)} · SL{" "}
                {price(trade.stop)}
                {trade.singleTarget
                  ? " · Target " + price(trade.t2)
                  : " · T1 " + price(trade.t1) + " · T2 " + price(trade.t2)}
                {trade.exit &&
                  " · " +
                    trade.exit.reason +
                    " @ " +
                    price(trade.exit.price) +
                    " · " +
                    format(trade.exit.points) +
                    " pts" +
                    (trade.exit.conflict ? " · stop first" : "")}
              </span>
            )}
          </div>
          {!!result?.recent?.length && (
            <details className="fib-v3-skipped">
              <summary>Recent plans · {result.recent.length}</summary>
              <ul>
                {result.recent.map((t) => (
                  <li key={t.confirmed}>
                    {istDate.format(t.confirmed * 1000)} IST · {t.setup}
                    {t.sources && " (" + t.sources.join(" + ") + ")"} · Entry{" "}
                    {price(t.entry)} · SL {price(t.initialStop)}
                    {t.singleTarget
                      ? " · Target " + price(t.t2)
                      : " · T1 " + price(t.t1) + " · T2 " + price(t.t2)}
                    {t.stopMovedAt && " · Updated SL " + price(t.stop)}
                    {t.exit
                      ? " · " +
                        t.exit.reason +
                        " @ " +
                        price(t.exit.price) +
                        " · " +
                        format(t.exit.points) +
                        " pts" +
                        (t.exit.conflict ? " · stop first" : "")
                      : " · Open"}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!!result?.skipped?.length && (
            <details className="fib-v3-skipped">
              <summary>Skipped Fib setups · {result.skipped.length}</summary>
              <ul>
                {[...result.skipped].reverse().map((check, i) => (
                  <li key={i}>
                    {istTime.format(check.time * 1000)} IST · {check.setup} ·{" "}
                    {check.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
