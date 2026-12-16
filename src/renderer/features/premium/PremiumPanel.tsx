import { useEffect, useRef, useState } from "react";
import { indices } from "../../../shared/indices";
import {
  initialPremium,
  premiumSettings,
  premiumFeed,
  backtest,
  summary,
  targets,
  csvHeader,
  type Trade,
  type PremiumSettings,
} from "../../../shared/premium";
import type { Send } from "../../services/desktop";
import { Button } from "../../components/ui/button";
import "../indices/indices.css";
import january from "../../../../docs/nifty-premium-jan2025.csv?raw";
const storage = "tradevision.premium.v1";
function load() {
  try {
    return premiumSettings.parse(
      JSON.parse(localStorage.getItem(storage) ?? "null"),
    );
  } catch {
    return initialPremium;
  }
}
const fmt = (v?: number) =>
  v === undefined
    ? "—"
    : v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const clock = (t?: number) =>
  t ? new Date((t + 19800) * 1000).toISOString().slice(11, 16) : "—";
const modes = [
  "15m premium scalp",
  "Opening 09:15–09:30",
  "Opening ₹ goal",
  "Opening ₹ stretch",
];
const examples = january
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => line.split(","));
function SampleReport() {
  return (
    <details className="ix-panel">
      <summary>
        Saved NIFTY 50 backtest · 1–30 January 2025 · 22 sessions
      </summary>
      <p>
        Fixed historical run, independent of current settings. Two lots, 75
        units per weekly lot and 25 per monthly lot, ₹60 estimated fees per
        trade and 0.10 points of slippage per fill. Every tested variant lost
        money overall.
      </p>
      <div className="ix-scroll">
        <table>
          <thead>
            <tr>
              {[
                "Strategy",
                "Strike",
                "Trades",
                "Wins",
                "≥ ₹1,000",
                "≥ ₹1,500",
                "Net ₹",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {["Scalp", "Opening", "Goal", "Stretch"].flatMap((name, j) =>
              ["ATM", "ITM"].map((strike) => {
                const nets = examples
                  .filter(
                    (row) => row[0] === name && row[1] === strike && row.at(-1),
                  )
                  .map((row) => Number(row.at(-1)));
                return (
                  <tr key={name + strike}>
                    <td>{modes[j]}</td>
                    <td>{strike}</td>
                    <td>{nets.length}</td>
                    <td>{nets.filter((n) => n > 0).length}</td>
                    <td>{nets.filter((n) => n >= 1000).length}</td>
                    <td>{nets.filter((n) => n >= 1500).length}</td>
                    <td>{fmt(nets.reduce((a, n) => a + n, 0))}</td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
      <p>
        Source · bsakash137 / india-index-options-1m, CC BY-NC 4.0. Third-party
        data, educational simulation. See docs/nifty-premium-jan2025.csv for
        every session.
      </p>
    </details>
  );
}
type Numeric = {
  [K in keyof PremiumSettings]: PremiumSettings[K] extends number ? K : never;
}[keyof PremiumSettings];
export function PremiumPanel({
  send,
  scanner,
}: {
  send: Send;
  scanner: () => void;
}) {
  const [o, set] = useState(load);
  const [file, pick] = useState<File>();
  const [message, status] = useState("");
  const [trades, results] = useState<Trade[]>([]);
  const [busy, working] = useState(false);
  const [watch, start] = useState(false);
  const [pair, assign] = useState({
    expiry: "",
    ce: "",
    pe: "",
    ceStrike: "",
    peStrike: "",
  });
  const worker = useRef<Worker | undefined>(undefined);
  const mode = o.goalMode ? (o.stretchMode ? 3 : 2) : o.opening ? 1 : 0;
  const valid = premiumSettings.safeParse(o).success;
  const stats = summary(trades, o);
  const levels = valid ? targets(o) : undefined;
  const request = premiumFeed.safeParse({
    type: "premiumFeed",
    index: o.index,
    expiry: pair.expiry,
    CE: { id: pair.ce, strike: Number(pair.ceStrike) },
    PE: { id: pair.pe, strike: Number(pair.peStrike) },
  });
  function reset() {
    results([]);
    status("");
  }
  function change(patch: Partial<PremiumSettings>) {
    set({ ...o, ...patch });
    reset();
  }
  useEffect(() => {
    if (valid) localStorage.setItem(storage, JSON.stringify(o));
  }, [valid, o]);
  useEffect(() => () => worker.current?.terminate(), []);
  useEffect(() => {
    if (!watch) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      if (!request.success) return;
      const response = await send(request.data);
      if (stopped) return;
      if (!response.ok || !response.premium?.length) {
        status(response.ok ? "Data unavailable" : response.error);
        results([]);
        start(false);
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      const current = backtest(response.premium!, o, now);
      results(current);
      status("Today’s paper replay · Checked " + clock(now) + " IST");
      const latest = current.at(-1);
      if (
        latest?.net !== undefined ||
        now % 86400 >= (o.opening ? 14400 : 36000) + 60
      )
        start(false);
      else timer = setTimeout(refresh, 15000);
    }
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [watch, o, send]);
  function run() {
    if (!valid || !file) return;
    reset();
    working(true);
    const w = (worker.current = new Worker(
      new URL("./replayWorker.ts", import.meta.url),
      { type: "module" },
    ));
    const done = () => {
      working(false);
      w.terminate();
    };
    w.onerror = () => {
      done();
      status("Cannot start backtest worker.");
    };
    w.onmessage = ({ data }) => {
      done();
      status(data.error ?? "Historical replay · " + file.name);
      results(data.trades ?? []);
    };
    w.postMessage({ options: o, file });
  }
  function field(k: Numeric, label: string) {
    return (
      <label>
        {label}
        <input
          type="number"
          min="0"
          step="any"
          placeholder={k === "lotSize" ? "Required" : undefined}
          value={k === "lotSize" && !o[k] ? "" : o[k]}
          onChange={(e) => change({ [k]: Number(e.target.value) })}
        />
      </label>
    );
  }
  return (
    <div className="page ix">
      <div className="ix-line">
        <h1>CE / PE premium</h1>
        <b>Paper trading only</b>
        <span>5m index direction · 1m option confirmation · IST</span>
      </div>
      <fieldset className="ix-panel" disabled={busy || watch}>
        <legend>Strategy settings</legend>
        <div className="ix-line">
          <label>
            Strategy
            <select
              value={mode}
              onChange={(e) => {
                const n = Number(e.target.value);
                change({
                  opening: n !== 0,
                  goalMode: n >= 2,
                  stretchMode: n === 3,
                  split: n === 0,
                  lots: 2,
                });
              }}
            >
              {modes.map((m, j) => (
                <option key={m} value={j}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label>
            Index
            <select
              value={o.index}
              onChange={(e) => {
                change({
                  index: indices[e.target.selectedIndex],
                  lotSize: 0,
                  step: 0,
                });
                pick(undefined);
                assign({
                  expiry: "",
                  ce: "",
                  pe: "",
                  ceStrike: "",
                  peStrike: "",
                });
              }}
            >
              {indices.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </label>
          <label>
            Strike
            <select
              value={Number(o.itm)}
              onChange={(e) => change({ itm: !!Number(e.target.value) })}
            >
              <option value="0">ATM</option>
              <option value="1">1 step ITM</option>
            </select>
          </label>
          {field("step", "Strike step")}
          {field("lotSize", "Units per lot")}
          {field("lots", "Lots")}
        </div>
        <div className="ix-line">
          {!o.goalMode && (
            <>
              {field("t1", "T1 points")}
              {field("t2", "T2 points")}
              <label>
                <input
                  type="checkbox"
                  checked={o.split}
                  onChange={(e) => change({ split: e.target.checked })}
                />
                Split lots at T1 / T2
              </label>
            </>
          )}
          {field("stop", "Stop points")}
          {field("hold", "Max hold (min)")}
          {field("fees", "Round trip ₹")}
          {field("slip", "Slippage / fill (pts)")}
        </div>
        <div className="ix-line">
          {field("goal", "Net goal ₹")}
          {field("stretch", "Stretch ₹")}
          {valid && levels ? (
            <b>
              {o.lotSize * o.lots} units ·{" "}
              {o.goalMode
                ? "Exit at +" +
                  fmt(o.stretchMode ? levels.second : levels.first) +
                  " points"
                : "T1 +" +
                  fmt(levels.first) +
                  " / T2 +" +
                  fmt(levels.second)}{" "}
              · Saved
            </b>
          ) : (
            <span className="error">
              Check lot size, strike step, targets and holding time (1–15).
              Split requires 2+ lots.
            </span>
          )}
        </div>
        <p>
          One trade per day. A green 5m index candle selects CE, red selects PE.
          The next bullish 1m option close above the previous high confirms
          entry at the following open.{" "}
          {o.opening ? "Exit by 09:30 IST." : "Exit by 15:30 IST."}{" "}
          {o.goalMode
            ? "Goal replaces the fixed targets and exits all lots."
            : "Without a split, T1 is a milestone and all lots exit at T2."}
        </p>
        <p>
          Costs are editable estimates. Verify strike interval and contract lot
          size for each expiry. Net goals are hypothetical.
        </p>
      </fieldset>
      <section className="ix-panel">
        <div className="ix-line">
          <h2>Historical backtest</h2>
          <input
            key={o.index}
            type="file"
            accept=".csv"
            aria-label="Index and premium CSV"
            disabled={busy || watch}
            onChange={(e) => {
              reset();
              const f = e.target.files?.[0];
              if (f && f.size > 40000000) {
                pick(undefined);
                status("CSV exceeds 40 MB");
                return;
              }
              pick(f);
            }}
          />
          <Button
            variant="primary"
            disabled={!file || !valid || watch || busy}
            onClick={run}
          >
            {busy ? "Testing…" : "Run backtest"}
          </Button>
        </div>
        <p>
          One-minute CSV · <code>{csvHeader}</code> · Unix seconds at open. Use
          INDEX with blank strike and expiry, plus CE and PE with strike and
          YYYY-MM-DD expiry. One expiry per day and one lot size per file.
        </p>
      </section>
      <details className="ix-panel">
        <summary>Today’s paper session · INDstocks</summary>
        <p>
          Connect and set the history ID in Index Scanner. Enter verified option
          IDs for the same underlying and expiry. Only the supplied ATM or ITM
          contracts are eligible. Replays closed bars from market open every 15
          seconds while this page stays open.
        </p>
        <div className="ix-line">
          <Button disabled={watch} onClick={scanner}>
            Index Scanner
          </Button>
          {(["expiry", "ce", "ceStrike", "pe", "peStrike"] as const).map(
            (k, j) => (
              <label key={k}>
                {["Expiry", "CE ID", "CE strike", "PE ID", "PE strike"][j]}
                <input
                  disabled={watch}
                  type={k === "expiry" ? "date" : "text"}
                  inputMode={k === "expiry" ? undefined : "numeric"}
                  value={pair[k]}
                  onChange={(e) => {
                    reset();
                    assign({ ...pair, [k]: e.target.value });
                  }}
                />
              </label>
            ),
          )}
          <Button
            disabled={busy || !valid || !request.success}
            onClick={() => {
              if (!watch) reset();
              start(!watch);
            }}
          >
            {watch ? "Stop paper replay" : "Start paper replay"}
          </Button>
        </div>
      </details>
      <SampleReport />
      <p role="status">{message}</p>
      {!!trades.length && (
        <section className="ix-panel">
          <div className="ix-line">
            <h2>
              {stats.sessions} sessions · {stats.trades} closed · {stats.wins}{" "}
              wins
            </h2>
            <b>Net ₹{fmt(stats.net)}</b>
            <span>
              ≥ ₹{fmt(o.goal)} on {stats.goal} days · ≥ ₹{fmt(o.stretch)} on{" "}
              {stats.stretch} days
            </span>
          </div>
          <div className="ix-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Session",
                    "Contract",
                    "Entry IST",
                    "Premium",
                    "Stop",
                    "T1 / Goal",
                    "T2",
                    "Exit by",
                    "Exit bar end",
                    "Final fill",
                    "Outcome",
                    "Net ₹",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {trades.map((t) => (
                  <tr key={t.day}>
                    <td>{t.day}</td>
                    <td>
                      {t.side
                        ? fmt(t.strike) + " " + t.side + " · " + t.expiry
                        : "—"}
                    </td>
                    <td>{clock(t.entryTime)}</td>
                    <td>{fmt(t.entry)}</td>
                    <td>{fmt(t.stop)}</td>
                    <td>{fmt(t.t1)}</td>
                    <td>{o.goalMode ? "—" : fmt(t.t2)}</td>
                    <td>{clock(t.deadline)}</td>
                    <td>{clock(t.exitTime)}</td>
                    <td>{fmt(t.exit)}</td>
                    <td>
                      {t.status}
                      {t.ambiguous ? " *" : ""}
                      {t.firstHit && o.split ? " · T1" : ""}
                    </td>
                    <td>{fmt(t.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            {stats.ambiguous} ambiguous bars (*) · Stops take priority if order
            is unknown. Missing exits are excluded. Historical results do not
            guarantee future earnings.
          </p>
        </section>
      )}
    </div>
  );
}
