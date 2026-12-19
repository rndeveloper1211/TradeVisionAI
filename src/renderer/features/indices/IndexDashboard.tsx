import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import {
  indices,
  modes,
  executions,
  periods,
  selected,
  rules,
  prefix,
  configSchema,
  type Config,
  type Index,
  type IndexCommand,
  type Options,
  type Snapshot,
  type Signal,
} from "../../../shared/indices";
import type { Send } from "../../services/desktop";
import { InstrumentPicker } from "./InstrumentPicker";
import "./indices.css";

const india = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const date = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
});
function time(t?: number) {
  return t ? india.format(t * 1000) : "—";
}
function stamp(t?: number) {
  return t ? date.format(t * 1000) + " " + time(t) : "—";
}
function num(v?: number) {
  return v === undefined ? "—" : v.toFixed(2);
}
function Checks<T extends string | number>({
  items,
  value,
  onChange,
}: {
  items: readonly T[];
  value: T[];
  onChange: (v: T[]) => void;
}) {
  return (
    <>
      {items.map((i) => (
        <label key={i}>
          <input
            type="checkbox"
            checked={value.includes(i)}
            onChange={(e) =>
              onChange(
                e.target.checked ? [...value, i] : value.filter((k) => k !== i),
              )
            }
          />
          {typeof i === "number" ? i + "m" : i}
        </label>
      ))}
    </>
  );
}
function Choice<T extends string | number>({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <label>
      {label}
      <select
        value={value}
        onChange={(e) => onChange(items[e.target.selectedIndex]!)}
      >
        {items.map((i) => (
          <option key={i} value={i}>
            {typeof i === "number" ? i + "m" : i}
          </option>
        ))}
      </select>
    </label>
  );
}
function Flag({
  name,
  value,
  set,
}: {
  name: string;
  value: boolean;
  set: (v: boolean) => void;
}) {
  return (
    <label>
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
      {name}
    </label>
  );
}
function Editor({
  c,
  update,
  send,
  connected,
}: {
  c: Config;
  update: (patch: Partial<Config>) => void;
  send: Send;
  connected: boolean;
}) {
  const [id, choose] = useState(c.chart);
  const [o, edit] = useState(c.byIndex[id]);
  const [open, setOpen] = useState(false);
  const dirty = JSON.stringify(o) !== JSON.stringify(c.byIndex[id]);
  const set = (values: Partial<Options>) => edit({ ...o, ...values });
  const save = (all: boolean) => {
    const byIndex = { ...c.byIndex };
    for (const i of indices)
      if (i === id || all)
        byIndex[i] =
          i === id
            ? o
            : { ...o, rest: byIndex[i].rest, stream: byIndex[i].stream };
    update({ byIndex });
  };
  const valid = configSchema.safeParse({
    ...c,
    byIndex: { ...c.byIndex, [id]: o },
  }).success;
  return (
    <details
      className="ix-panel"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        Index settings · Instrument IDs, timeframes, rules & alerts
      </summary>
      <div className="ix-line">
        <Choice
          label="Configure"
          items={indices}
          value={id}
          onChange={(i) => {
            choose(i);
            edit(c.byIndex[i]);
          }}
        />
        <Flag
          name="Enabled"
          value={o.enabled}
          set={(enabled) => set({ enabled })}
        />
        {(["rest", "stream"] as const).map((k) => (
          <label key={k}>
            {k === "rest" ? "History" : "WebSocket"} {prefix(id)}
            {k === "rest" ? "_" : ":"}
            <input
              inputMode="numeric"
              placeholder="Token ID"
              value={o[k]}
              maxLength={12}
              onChange={(e) => set({ [k]: e.target.value.replace(/\D/g, "") })}
            />
          </label>
        ))}
      </div>
      {open && (
        <InstrumentPicker
          config={c}
          current={id}
          dirty={dirty}
          open={open}
          connected={connected}
          send={send}
          select={(index, patch) => {
            if (index !== id && dirty) return;
            choose(index);
            edit({ ...(index === id ? o : c.byIndex[index]), ...patch });
          }}
        />
      )}
      <p>
        With no stream ID, REST candles still work. Apply to all preserves each
        instrument’s IDs.
      </p>
      <div className="ix-line">
        <Choice
          label="Primary"
          items={periods}
          value={o.primary}
          onChange={(primary) => set({ primary })}
        />
        Confirm{" "}
        <Checks
          items={periods}
          value={o.confirm}
          onChange={(confirm) => set({ confirm })}
        />
        <Choice
          label="Higher"
          items={periods}
          value={o.higher}
          onChange={(higher) => set({ higher })}
        />
      </div>
      <div className="ix-line">
        Strategies{" "}
        <Checks
          items={rules}
          value={o.strategies}
          onChange={(strategies) => set({ strategies })}
        />
      </div>
      <div className="ix-line">
        <Choice
          label="Stop"
          items={["Swing", "Points"] as const}
          value={o.stop}
          onChange={(stop) => set({ stop })}
        />
        <Choice
          label="Target"
          items={["Ratio", "Points"] as const}
          value={o.target}
          onChange={(target) => set({ target })}
        />
        {(["stopPoints", "targetPoints", "rr"] as const)
          .filter(
            (k) =>
              k === "rr" ||
              (k === "stopPoints" ? o.stop : o.target) === "Points",
          )
          .map((k) => (
            <label key={k}>
              {k === "rr"
                ? "Min reward / risk"
                : k === "stopPoints"
                  ? "Stop points"
                  : "Target points"}
              <input
                type="number"
                min="0.01"
                step="0.1"
                value={o[k] || ""}
                onChange={(e) => set({ [k]: Number(e.target.value) })}
              />
            </label>
          ))}
      </div>
      <div className="ix-line">
        Scheduled session · IST{" "}
        {(["start", "end"] as const).map((k) => (
          <label key={k}>
            {k}
            <input
              type="time"
              value={o[k]}
              onChange={(e) => set({ [k]: e.target.value })}
            />
          </label>
        ))}
        <Flag
          name="Enable alerts"
          value={o.alerts}
          set={(alerts) => set({ alerts })}
        />
        <Flag name="Sound" value={o.sound} set={(sound) => set({ sound })} />
        <Flag
          name="Desktop"
          value={o.desktop}
          set={(desktop) => set({ desktop })}
        />
      </div>
      <div className="ix-line">
        Alert strategies{" "}
        <Checks
          items={rules}
          value={o.alertRules}
          onChange={(alertRules) => set({ alertRules })}
        />
      </div>
      <div className="ix-line">
        <Button variant="primary" disabled={!valid} onClick={() => save(false)}>
          Save {id}
        </Button>
        <Button disabled={!valid} onClick={() => save(true)}>
          Apply Settings to All Indices
        </Button>
        {!valid
          ? "Select confirmation periods, positive risk values and a session within 09:15–15:30."
          : JSON.stringify(o) === JSON.stringify(c.byIndex[id])
            ? "Saved"
            : "Unsaved changes · Save before switching indices"}
      </div>
    </details>
  );
}
function Plot({ data, highlight }: { data: Snapshot; highlight?: Signal }) {
  const { bars, config: c } = data;
  const id = c.chart;
  if (!bars.length)
    return (
      <div className="ix-empty">
        No closed candles for {id}. Configure IDs and connect, or import
        one-minute history.
      </div>
    );
  const first = bars[0]!,
    last = bars.at(-1)!;
  const row = data.rows.find((r) => r.index === id)!;
  const s =
    row.signals.find(
      (v) => v.time === highlight?.time && v.strategy === highlight.strategy,
    ) ?? row.signals[0];
  const levels = s
    ? ([
        ["Entry", s.entry, "primary"],
        ["Stop", s.stop, "bearish"],
        ["Target", s.target, "bullish"],
      ] as const)
    : [];
  const high = Math.max(
    ...bars.map((b) => b.high),
    ...levels.map((l) => l[1]),
    row.price ?? last.close,
  );
  const low = Math.min(
    ...bars.map((b) => b.low),
    ...levels.map((l) => l[1]),
    row.price ?? last.close,
  );
  const y = (v: number) => 14 + (148 * (high - v)) / (high - low || 1);
  const w = 875 / Math.max(24, bars.length);
  return (
    <>
      <svg
        viewBox="0 0 1000 192"
        role="img"
        aria-label={id + " closed candles"}
        width="100%"
      >
        {[0, 0.5, 1].map((n) => (
          <line
            key={n}
            x1="0"
            x2="880"
            y1={14 + 148 * n}
            y2={14 + 148 * n}
            stroke="var(--tv-border)"
          />
        ))}
        {bars.map((b, j) => {
          const color =
            b.close >= b.open ? "var(--tv-bullish)" : "var(--tv-bearish)";
          const x = 875 - w * (bars.length - j - 0.5);
          return (
            <g key={b.time}>
              <title>
                {stamp(b.time)} · O {b.open} H {b.high} L {b.low} C {b.close}
              </title>
              {s && b.time === s.time - s.minutes * 60 && (
                <rect
                  x={x - w / 2}
                  width={w}
                  height={168}
                  fill="var(--tv-warning)"
                  opacity=".32"
                />
              )}
              <line x1={x} x2={x} y1={y(b.high)} y2={y(b.low)} stroke={color} />
              <rect
                x={x - w * 0.32}
                width={w * 0.64}
                y={y(Math.max(b.open, b.close))}
                height={Math.max(1, Math.abs(y(b.open) - y(b.close)))}
                fill={color}
              />
            </g>
          );
        })}
        {levels.map(([name, v, color]) => (
          <g key={name} stroke={"var(--tv-" + color + ")"}>
            <title>{name + " " + num(v)}</title>
            <line x2="875" y1={y(v)} y2={y(v)} strokeDasharray="5 3" />
          </g>
        ))}
        {[high, (high + low) / 2, low].map((v, i) => (
          <text key={i} x="890" y={18 + i * 74} fill="var(--tv-muted)">
            {num(v)}
          </text>
        ))}
        {row.price !== undefined && (
          <circle cx="879" cy={y(row.price)} r="4" fill="var(--tv-primary)" />
        )}
        <text x="0" y="187" fill="var(--tv-muted)">
          {stamp(first.time)}
        </text>
        <text x="875" textAnchor="end" y="187" fill="var(--tv-muted)">
          {stamp(last.time)} IST
        </text>
      </svg>
      {s && (
        <div className="ix-line">
          <b>
            {s.strategy} · {s.direction}
          </b>
          {stamp(s.time)} · Entry {num(s.entry)} · Stop {num(s.stop)} · Target{" "}
          {num(s.target)} · 1:{num(s.ratio)} {s.historical ? "Historical" : ""}
        </div>
      )}
    </>
  );
}

export function IndexDashboard({
  send,
  now,
  browser,
}: {
  send: Send;
  now: number;
  browser: () => void;
}) {
  const [data, show] = useState<Snapshot>();
  const [highlight, focus] = useState<Signal>();
  const [error, warn] = useState("");
  const request = useRef(0);
  const command = useCallback(
    async (cmd: IndexCommand) => {
      const n = ++request.current;
      const r = await send(cmd);
      if (!r.ok) {
        warn(r.error);
        return;
      }
      if (n === request.current && r.indices) show(r.indices);
    },
    [send],
  );
  useEffect(() => {
    const poll = () =>
      void command({ type: "indexAction", action: "snapshot" });
    poll();
    const timer = setInterval(poll, 1000);
    return () => clearInterval(timer);
  }, [command]);
  if (!data)
    return <div className="page">{error || "Loading index settings…"}</div>;
  const c = data.config,
    group = selected(c),
    chart = c.chart,
    active = data.rows.find((r) => r.index === chart)!;
  const update = (patch: Partial<Config>) => {
    warn("");
    show({
      ...data,
      bars: patch.chart && patch.chart !== c.chart ? [] : data.bars,
      config: { ...c, ...patch },
    });
    void command({ type: "indexSettings", config: { ...c, ...patch } });
  };
  const act = (
    action: Extract<IndexCommand, { type: "indexAction" }>["action"],
  ) => {
    warn("");
    focus(undefined);
    void command({ type: "indexAction", action });
  };
  const open = (chart: Index, signal?: Signal) => {
    focus(signal);
    update({ chart });
    document
      .getElementById("index-chart")
      ?.scrollIntoView({ block: "nearest" });
  };
  const imported = data.imports.includes(chart);
  const age = (t?: number) =>
    !t
      ? "—"
      : now - t > 3600
        ? stamp(t)
        : Math.max(0, Math.floor(now - t)) + "s ago";
  return (
    <div className="page ix">
      <div className="ix-line">
        <h1>Multi-index scanner</h1>
        <Button
          size="small"
          onClick={() => {
            const el =
              document.querySelector<HTMLDetailsElement>(".ix details");
            if (el) {
              el.open = true;
              el.scrollIntoView({ block: "nearest" });
            }
          }}
        >
          Settings
        </Button>
        <b role="status">{data.state}</b>
        <span>{group.length} selected · Paper analysis only</span>
      </div>
      <section className="ix-panel">
        <div className="ix-line">
          {data.connected ? (
            <>
              <b>API token loaded</b>
              <Button onClick={() => act("resolveHistory")}>
                Fill missing history IDs
              </Button>
              <Button onClick={() => act("disconnect")}>Disconnect</Button>
            </>
          ) : (
            <form
              autoComplete="off"
              className="ix-line"
              onSubmit={(e) => {
                e.preventDefault();
                warn("");
                void command({
                  type: "indexConnect",
                  token: String(
                    new FormData(e.currentTarget).get("token"),
                  ).trim(),
                });
                e.currentTarget.reset();
              }}
            >
              <input
                name="token"
                required
                type="password"
                placeholder="INDstocks API token"
                aria-label="INDstocks API token"
                maxLength={8192}
              />
              <Button type="submit">Connect</Button>
              <Button
                onClick={() =>
                  void send({
                    type: "new",
                    url: "https://indstocks.com/app/api-trading/access-tokens",
                  }).then((r) => {
                    if (r.ok) browser();
                  })
                }
              >
                Get token in Trading Browser
              </Button>
            </form>
          )}
          <span>WebSocket · {data.socket} · INDmoney REST closed candles</span>
          {data.developing && (
            <span>
              Developing 1m · LTP {num(data.developing.close)} · H{" "}
              {num(data.developing.high)} L {num(data.developing.low)}
            </span>
          )}
          <span>Token stays in memory</span>
        </div>
        <div className="ix-line">
          <Choice
            label="Scan"
            items={modes}
            value={c.mode}
            onChange={(mode) => update({ mode })}
          />
          {!c.follow && c.mode === modes[0] && (
            <Choice
              label="Index"
              items={indices}
              value={c.single}
              onChange={(single) => update({ single })}
            />
          )}
          <Choice
            label="Execution"
            items={executions}
            value={c.execution}
            onChange={(execution) => update({ execution })}
          />
          <Flag
            name="Follow Active Chart"
            value={c.follow}
            set={(follow) => update({ follow })}
          />
        </div>
        {!c.follow && c.mode === modes[1] && (
          <div className="ix-line">
            <Checks
              items={indices}
              value={c.multiple}
              onChange={(multiple) => update({ multiple })}
            />
            <Button onClick={() => update({ multiple: [...indices] })}>
              Select All
            </Button>
            <Button onClick={() => update({ multiple: [] })}>Clear All</Button>
          </div>
        )}
        <div className="ix-line">
          <Button
            variant="primary"
            disabled={!group.length || data.run !== "Idle"}
            onClick={() => act("start")}
          >
            Start Scanner
          </Button>
          <Button
            disabled={data.run !== "Scanning"}
            onClick={() => act("pause")}
          >
            Pause Scanner
          </Button>
          <Button
            disabled={data.run !== "Paused"}
            onClick={() => act("resume")}
          >
            Resume Scanner
          </Button>
          <Button onClick={() => act("stop")}>Stop Scanner</Button>
          <Button disabled={!group.length} onClick={() => act("analyze")}>
            Analyze Now
          </Button>
          <Button onClick={() => act("refresh")}>Refresh Market Data</Button>
        </div>
        <p>
          {group.length
            ? "Analysis · " +
              group.map((i) => i + " " + c.byIndex[i].primary + "m").join(" / ")
            : "Select at least one enabled index."}{" "}
          {c.follow ? "· Following chart" : ""}
        </p>
        {error && (
          <span role="alert" className="error">
            {error}
          </span>
        )}
      </section>
      <Editor
        key={indices.map((i) => c.byIndex[i].rest).join("/")}
        c={c}
        update={update}
        send={send}
        connected={data.connected}
      />
      <details className="ix-panel">
        <summary>Watchlist, alerts & automation</summary>
        <div className="ix-line">
          Watchlist{" "}
          <Checks
            items={indices}
            value={c.watch}
            onChange={(watch) => update({ watch })}
          />
        </div>
        <div className="ix-line">
          <Flag
            name="Auto-start on API connection"
            value={c.autoStart}
            set={(autoStart) => update({ autoStart })}
          />
          {!c.follow && (
            <Flag
              name="Switch chart on confirmed setup"
              value={c.switchChart}
              set={(switchChart) => update({ switchChart })}
            />
          )}
          <Flag
            name="Alerts for all scanned indices"
            value={c.allAlerts}
            set={(allAlerts) => update({ allAlerts })}
          />
        </div>
        {!c.allAlerts && (
          <div className="ix-line">
            Alert selection{" "}
            <Checks
              items={indices}
              value={c.alertList}
              onChange={(alertList) => update({ alertList })}
            />
          </div>
        )}
        <p>
          Enable alerts and select strategies in each index’s settings.
          Historical and manual analyses are silent.
        </p>
      </details>
      <section className="ix-panel" id="index-chart">
        <div className="ix-line">
          <Choice
            label="Active chart"
            items={indices}
            value={chart}
            onChange={(i) => open(i)}
          />
          <b>
            {c.byIndex[chart].primary}m · {num(active.price)}
          </b>
          <span>
            {active.imported
              ? "Historical CSV"
              : active.tick && now - active.tick < 30
                ? "Live quote"
                : "Closed candles"}{" "}
            ·{" "}
            {stamp(
              active.imported
                ? active.asOf
                : Math.max(active.tick ?? 0, active.asOf ?? 0),
            )}
          </span>
          <label className="tv-btn">
            Import history
            <input
              hidden
              type="file"
              accept=".csv"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (file.size > 2000000) {
                  warn("CSV limit is 2 MB");
                  return;
                }
                warn("");
                focus(undefined);
                void command({
                  type: "indexImport",
                  index: chart,
                  csv: await file.text(),
                });
              }}
            />
          </label>
          {imported && (
            <Button onClick={() => act("removeImport")}>Remove CSV</Button>
          )}
        </div>
        <Plot
          data={data}
          highlight={highlight?.index === chart ? highlight : undefined}
        />
        <p>
          One-minute CSV · time,open,high,low,close · Unix seconds at candle
          open. Manual analysis uses imports for their assigned indices.
        </p>
      </section>
      <section className="ix-panel">
        <div className="ix-line">
          <h2>Scanner results</h2>
          <span>Click a row to open its chart · Times in IST</span>
        </div>
        <section className="ix-panel" aria-label="Daily Best Trade">
          <h2>Daily Best Trade · Paper only</h2>
          {data.dailyTrade ? (
            <>
              <b>
                {data.dailyTrade.index} · {data.dailyTrade.strategy} ·{" "}
                {data.dailyTrade.direction} · {data.dailyTrade.score}/100
              </b>
              <p>
                Entry {num(data.dailyTrade.entry)} · Stop{" "}
                {num(data.dailyTrade.stop)} · Target{" "}
                {num(data.dailyTrade.target)} · R:R 1:
                {num(data.dailyTrade.ratio)}
              </p>
              <small>
                {data.dailyTrade.source} · {data.dailyTrade.validation} ·{" "}
                {stamp(data.dailyTrade.time)} IST · v{data.dailyTrade.version} ·
                Locked for today
              </small>
              <p>
                {data.dailyTrade.confirmations.join(" + ")} ·{" "}
                {data.dailyTrade.evidence.join(" · ")}
              </p>
            </>
          ) : (
            (data.dailyIssue ??
            "No qualified setup · Minimum 70/100 · One selection per IST day")
          )}
        </section>
        <div className="ix-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Index",
                  "Price",
                  "Change",
                  "Setup status",
                  "Strategy",
                  "Trend",
                  "Structure",
                  "Entry",
                  "Stop",
                  "Target",
                  "R:R",
                  "Last analysis",
                  "Freshness",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) =>
                (r.signals.length ? r.signals : [undefined]).map((s) => (
                  <tr
                    key={r.index + s?.strategy}
                    data-selected={group.includes(r.index)}
                    onClick={() => open(r.index, s)}
                  >
                    <td>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          open(r.index, s);
                        }}
                      >
                        {r.index}
                      </button>
                    </td>
                    <td>{num(r.price)}</td>
                    <td>
                      {r.change === undefined ? "—" : num(r.change) + "%"}
                    </td>
                    <td>
                      {r.historical ? "Historical · " : ""}
                      {r.status}
                      {r.note && <small>{r.note}</small>}
                    </td>
                    <td>
                      {s
                        ? s.strategy + " · " + s.direction
                        : c.byIndex[r.index].strategies.join(", ") || "Off"}
                    </td>
                    <td>
                      {r.trend ?? "—"}
                      {r.liveBias && <small>{r.liveBias}</small>}
                    </td>
                    <td>{r.structure ?? "—"}</td>
                    <td>{num(s?.entry)}</td>
                    <td>{num(s?.stop)}</td>
                    <td>{num(s?.target)}</td>
                    <td>{s ? "1:" + num(s.ratio) : "—"}</td>
                    <td>{stamp(r.analyzed)}</td>
                    <td>
                      {r.tick
                        ? "Quote " + age(r.tick)
                        : r.imported
                          ? "CSV"
                          : "Quote unavailable"}
                      <small>Bar {age(r.asOf)}</small>
                    </td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </section>
      <section className="ix-panel">
        <div className="ix-line">
          <h2>Signal history · {data.history.length}</h2>
          <Button onClick={() => act("clear")}>Clear Signal History</Button>
        </div>
        {!data.history.length && <p>No confirmed setups recorded.</p>}
        {data.history.map((s, i) => (
          <div className="ix-line" key={i}>
            {stamp(s.time)} · {s.index} · {s.minutes}m · {s.strategy} ·{" "}
            {s.direction} · Entry {num(s.entry)} · Stop {num(s.stop)} · Target{" "}
            {num(s.target)} · 1:{num(s.ratio)}{" "}
            {s.historical ? "· Historical" : ""}
          </div>
        ))}
      </section>
    </div>
  );
}
