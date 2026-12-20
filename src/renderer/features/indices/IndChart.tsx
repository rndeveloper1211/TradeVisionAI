import { useEffect, useMemo, useState, useRef } from "react";
import {
  sessionAverages,
  trendDirection,
  trendLines,
} from "../../../shared/research/big-bar";
import { BigBarChecks } from "../browser/BigBarChecks";
import { indices } from "../../../shared/indices";
import type {
  IndSnapshot,
  IndRequest,
} from "../../../shared/research/ind-chart";
import type { BacktestRisk } from "../../../shared/research/backtest-risk";
import {
  bigBarLabels,
  bigBarStatus,
  tradeStrategies,
  orbDescription,
  sessionDate,
} from "../../../shared/research/toolbar-backtest";
import type { Send } from "../../services/desktop";
import "./ind-chart.css";

export function IndChart({
  send,
  connect,
  risk,
}: {
  send: Send;
  connect: () => void;
  risk: BacktestRisk;
}) {
  const [q, set] = useState<IndRequest>({
    type: "indChart",
    index: indices[0],
    interval: 5,
    layers: tradeStrategies.map(([k]) => k),
  });
  const [levels, toggle] = useState(true),
    [data, show] = useState<IndSnapshot>(),
    [problem, error] = useState(""),
    [busy, wait] = useState(false);
  const [from, start] = useState(sessionDate(Date.now() / 1000 - 6 * 86400)),
    [to, finish] = useState(sessionDate(Date.now() / 1000));
  const [mode, select] = useState<"index" | "option-premium">("index");
  const [rr, reward] = useState(risk.rewardRisk);
  const [reload, refresh] = useState(0);
  useEffect(() => {
    let cancel = false,
      timer: ReturnType<typeof setTimeout>;
    show(undefined);
    async function read() {
      wait(true);
      try {
        const result = await send(q);
        if (cancel) return;
        if (!result.ok || !result.indChart)
          throw Error(result.ok ? "Chart response unavailable" : result.error);
        show(result.indChart);
        error("");
      } catch (e) {
        if (!cancel)
          error(e instanceof Error ? e.message : "History unavailable");
      } finally {
        if (!cancel) {
          wait(false);
          if (!q.range) {
            // Align polling with the two-second closed-candle safety margin.
            const untilClose = 60000 - ((Date.now() - 2000) % 60000);
            timer = setTimeout(read, Math.min(15000, untilClose));
          }
        }
      }
    }
    void read();
    return () => {
      cancel = true;
      clearTimeout(timer);
    };
  }, [send, q, reload]);
  const report = data?.report,
    premium = report?.premium;
  const coverage = report?.coverage ?? [];
  const verified = coverage.filter((c) => c.status === "verified").length;
  const excluded = coverage.filter(
    (c) => !["verified", "weekend"].includes(c.status),
  ).length;
  const latest = data?.bars.at(-1);
  return (
    <div className="page ind-chart">
      <div className="ic-row">
        <h2>IND Chart</h2>
        <b>INDmoney · Paper only</b>
        <button onClick={connect}>Index Scanner / Connect</button>
        <button disabled={busy} onClick={() => refresh((v) => v + 1)}>
          Refresh
        </button>
        <span role="status">
          {busy
            ? "Loading candles…"
            : q.range
              ? "Historical"
              : "REST · 15s refresh · Socket " + (data?.socket ?? "—")}
        </span>
      </div>
      {problem && (
        <p role="alert">
          {problem} {data ? "Showing previous snapshot." : ""}
        </p>
      )}
      <div className="ic-row">
        <select
          aria-label="Index"
          disabled={busy}
          value={q.index}
          onChange={(e) =>
            set({
              ...q,
              index: e.target.value as IndRequest["index"],
              replay: undefined,
            })
          }
        >
          {indices.map((i) => (
            <option key={i}>{i}</option>
          ))}
        </select>
        {([1, 5, 15, 30, 60] as const).map((interval) => (
          <button
            key={interval}
            disabled={busy}
            aria-pressed={q.interval === interval}
            onClick={() => set({ ...q, interval, replay: undefined })}
          >
            {interval === 60 ? "1H" : interval + "m"}
          </button>
        ))}
        <button
          disabled={busy}
          aria-pressed={!q.range}
          onClick={() => set({ ...q, range: undefined, replay: undefined })}
        >
          Live
        </button>
        <input
          type="date"
          aria-label="From IST"
          value={from}
          onChange={(e) => start(e.target.value)}
        />{" "}
        –{" "}
        <input
          type="date"
          aria-label="To IST"
          value={to}
          onChange={(e) => finish(e.target.value)}
        />
        <button
          disabled={busy}
          onClick={() => set({ ...q, range: { from, to }, replay: undefined })}
        >
          Load history
        </button>
      </div>
      <div className="ic-row">
        <button aria-pressed={levels} onClick={() => toggle(!levels)}>
          S/R & zones
        </button>
        {tradeStrategies.map(([k, name]) => (
          <button
            key={k}
            title={k === "orb" ? orbDescription : undefined}
            disabled={busy}
            aria-pressed={q.layers.includes(k)}
            onClick={() =>
              set({
                ...q,
                replay: undefined,
                layers: q.layers.includes(k)
                  ? q.layers.filter((v) => v !== k)
                  : [...q.layers, k],
              })
            }
          >
            {name}
          </button>
        ))}
        <small>Signals · {q.interval === 1 ? 1 : 5}m closed candles</small>
      </div>
      {data && report && (
        <>
          <div className="ic-row">
            {report.from} – {report.to} · {data.bars.length} closed candles ·
            Last {latest ? stamp(latest.time) + " IST" : "—"} · {verified}{" "}
            complete sessions · {excluded} unfinished or missing
          </div>
          <Plot data={data} interval={q.interval} levels={levels} />
          {report.bigBarChecks && <BigBarChecks checks={report.bigBarChecks} />}
          <details>
            <summary>
              Closed signals · {data.signals.length} · ▲ Long / ▼ Short
            </summary>
            {[...data.signals].reverse().map((s, i) => (
              <div key={i}>
                {stamp(s.confirmed)} IST · {s.strategy} ·{" "}
                {s.side === 1 ? "Long" : "Short"} · Index {fmt(s.entry)} · SL{" "}
                {fmt(s.stop)} · Target {fmt(s.target)}
              </div>
            ))}
          </details>
          {levels && (
            <details>
              <summary>Latest levels · {data.zones.length}</summary>
              {data.zones.map((z, i) => (
                <div key={i}>
                  {fmt(z.low)} – {fmt(z.high)}　{z.label}
                </div>
              ))}
            </details>
          )}
          <details>
            <summary>Session coverage · IST</summary>
            {coverage.map((c) => (
              <div key={c.date}>
                {c.date} · {c.status}
              </div>
            ))}
          </details>
        </>
      )}
      <div className="ic-row">
        <b>Paper backtest</b>
        <select
          aria-label="Backtest mode"
          value={mode}
          onChange={(e) => select(e.target.value as typeof mode)}
        >
          <option value="index">Index points</option>
          <option value="option-premium">Option premium</option>
        </select>
        R:R 1 /{" "}
        <input
          aria-label="Reward per risk"
          type="number"
          min=".1"
          max="10"
          step=".1"
          style={{ width: 68 }}
          value={rr}
          onChange={(e) => reward(Number(e.target.value))}
        />
        <button
          disabled={busy || !q.layers.length || rr < 0.1 || rr > 10}
          onClick={() =>
            set({
              ...q,
              range: { from, to },
              replay: { mode, risk: { ...risk, rewardRisk: rr } },
            })
          }
        >
          Run backtest
        </button>
        <small>
          Selected dates · up to 30 calendar days · completed sessions only
        </small>
      </div>
      {mode === "option-premium" && (
        <small>
          Next 1m premium open · SL {risk.premiumStopPoints} pts · {risk.lots}{" "}
          lots · fee ₹{risk.roundTripFee} · slippage {risk.slippagePerSide}{" "}
          pts/side
        </small>
      )}
      {q.replay && report && (
        <section>
          <h3>
            {!verified
              ? "No complete sessions"
              : excluded
                ? "Partial coverage"
                : "Complete sessions"}{" "}
            · {report.from} – {report.to} · {report.resolution}m ·{" "}
            {q.replay.mode} · 1/{q.replay.risk.rewardRisk}
          </h3>
          {premium?.issue && <p role="alert">{premium.issue}</p>}
          {verified > 0 && (q.replay.mode === "index" || premium) && (
            <>
              <p>
                {premium
                  ? "Option results include configured fees and slippage."
                  : "Index entries at confirmation close, before costs."}{" "}
                Win rate includes timed exits. Ambiguous results excluded.
              </p>
              <table>
                <thead>
                  <tr>
                    {[
                      "Strategy",
                      "Setups",
                      "Target",
                      "SL",
                      "Timed",
                      "Ambiguous",
                      "Other",
                      "Win %",
                      premium ? "Net ₹" : "Net pts",
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(premium?.stats ?? report.stats).map((s) => (
                    <tr key={s.strategy}>
                      <td>{s.strategy}</td>
                      <td>{s.setups}</td>
                      <td>{s.target}</td>
                      <td>{s.stop}</td>
                      <td>{s.expired}</td>
                      <td>{s.ambiguous}</td>
                      <td>{s.unavailable + s.noEntry + s.active}</td>
                      <td>{fmt(s.winRate)}</td>
                      <td>
                        {fmt(
                          "netInr" in s ? (s.netInr as number) : s.netPoints,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <details>
                <summary>Trade details</summary>
                {(premium?.trades ?? report.trades).map((t, i) => (
                  <div key={i}>
                    {stamp(t.confirmed)} · {t.strategy} ·{" "}
                    {t.side === 1 ? "Long" : "Short"} · Entry {fmt(t.entry)} ·
                    SL {fmt(t.stop)} · Target {fmt(t.target)} · {t.outcome}{" "}
                    {"reason" in t ? t.reason : ""}
                  </div>
                ))}
              </details>
            </>
          )}
        </section>
      )}
    </div>
  );
}

const stamp = (t: number) =>
  new Date((t + 19800) * 1000).toISOString().slice(5, 16).replace("T", " ");
const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2));
export function Plot({
  data,
  interval,
  levels,
}: {
  data: IndSnapshot;
  interval: number;
  levels: boolean;
}) {
  const [count, zoom] = useState(110),
    [skip, pan] = useState(0),
    [cursor, hover] = useState<{ x: number; y: number }>();
  const drag = useRef<{ x: number; offset: number } | undefined>(undefined);
  const checks = data.report.bigBarChecks;
  const showTrend = !!checks && interval === Number(data.report.resolution);
  const averages = useMemo(
    () => (showTrend ? sessionAverages(data.bars, interval * 60) : []),
    [showTrend, data.bars, interval],
  );
  const all = data.developing ? [...data.bars, data.developing] : data.bars;
  if (!all.length)
    return (
      <p>Waiting for a complete, continuous session. Check coverage below.</p>
    );
  const max = Math.max(0, all.length - count),
    offset = Math.min(max, skip),
    end = all.length - offset;
  const start = Math.max(0, end - count);
  const bars = all.slice(start, end);
  const visible = averages.slice(start, end);
  const values = visible
    .flatMap((a) => trendLines.map(([key]) => a[key]))
    .filter(Number.isFinite);
  const width = 1100,
    height = 425,
    dx = width / bars.length;
  const hi = Math.max(...bars.map((b) => b.high), ...values),
    lo = Math.min(...bars.map((b) => b.low), ...values),
    pad = Math.max((hi - lo) * 0.09, 0.1);
  const price = (y: number) => hi + pad - (y / height) * (hi - lo + 2 * pad);
  const y = (p: number) => ((hi + pad - p) / (hi - lo + 2 * pad)) * height;
  const x = (i: number) => (i + 0.5) * dx;
  const last = bars.at(-1)!;
  const selected = cursor ? (bars[Math.floor(cursor.x / dx)] ?? last) : last;
  const at = visible[bars.indexOf(selected)];
  const check = checks?.find(
    (c) =>
      c.setup === selected.time ||
      (selected === data.developing &&
        c.status === "pending" &&
        c.setupClose === selected.time),
  );
  const occupied: number[] = [];
  const resize = (n: number) =>
    zoom(Math.min(400, Math.max(20, Math.round(n))));
  return (
    <>
      <div className="ic-row">
        <b>{stamp(selected.time)} IST</b> O {fmt(selected.open)}　H{" "}
        {fmt(selected.high)}　L {fmt(selected.low)}　C {fmt(selected.close)}{" "}
        {selected === data.developing ? "· Forming" : ""}
        <button onClick={() => resize(count * 1.3)}>−</button>
        <button onClick={() => resize(count * 0.75)}>+</button>
        <button onClick={() => pan(0)}>Latest</button>
      </div>
      {checks &&
        (showTrend ? (
          <div className="ic-row">
            {trendLines.map(([key, name, color]) => (
              <span key={key} style={{ color }}>
                {name}{" "}
                {fmt(at && Number.isFinite(at[key]) ? at[key] : undefined)}
              </span>
            ))}
            <b>{at ? "MA " + trendDirection(at) : "Forming"}</b>
            {check ? (
              <span>
                <b>
                  {bigBarLabels[check.status]}{" "}
                  {check.side === 1 ? "Long" : "Short"}
                </b>
                {" · "}Setup close {stamp(check.setupClose)} IST ·{" "}
                {fmt(check.close)} · {bigBarStatus(check)}
                {check.confirmed &&
                  " " + stamp(check.confirmed).slice(-5) + " IST"}{" "}
                · Prior MA {check.priorTrend} · {fmt(check.rangeMultiple)}×
                median · {fmt(check.bodyPercent)}% body
              </span>
            ) : (
              <small>
                BB? setup at close · BB confirmed · BB× expired · Arrows mark
                confirmation
              </small>
            )}
          </div>
        ) : (
          <small>
            Switch to {data.report.resolution}m to see individual Big Bar
            candles and moving averages.
          </small>
        ))}
      <svg
        aria-label="INDmoney price candles"
        viewBox="0 0 1200 460"
        preserveAspectRatio="none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, offset };
        }}
        onPointerUp={() => (drag.current = undefined)}
        onPointerCancel={() => (drag.current = undefined)}
        onPointerLeave={() => hover(undefined)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) * 1200) / r.width,
            py = ((e.clientY - r.top) * 460) / r.height;
          if (drag.current)
            pan(
              Math.max(
                0,
                Math.min(
                  max,
                  drag.current.offset +
                    Math.round(
                      ((e.clientX - drag.current.x) * 1200) / r.width / dx,
                    ),
                ),
              ),
            );
          hover(
            px >= 0 && px < width && py >= 0 && py < height
              ? { x: px, y: py }
              : undefined,
          );
        }}
      >
        {Array.from({ length: 9 }, (_, i) => {
          const line = 12 + i * 50;
          return (
            <g key={i}>
              <path d={`M0 ${line} H1100`} stroke="#e8eef4" />
              <text x={1110} y={line + 4}>
                {fmt(price(line))}
              </text>
            </g>
          );
        })}
        {levels &&
          data.zones.map((z, i) => {
            const start = bars.findIndex((b) => b.time >= z.from);
            if (
              start < 0 ||
              z.to < bars[0]!.time ||
              z.high < price(height) ||
              z.low > price(0)
            )
              return null;
            const color = z.side === 1 ? "#08795f" : "#bd3857",
              top = y(z.high),
              pos = Math.max(14, top - 4);
            const label = !occupied.some((p) => Math.abs(p - pos) < 17);
            if (label) occupied.push(pos);
            return (
              <g key={i}>
                <title>{z.label}</title>
                <rect
                  x={x(start)}
                  y={Math.max(0, top)}
                  width={width - x(start)}
                  height={Math.max(
                    1,
                    Math.min(height, y(z.low)) - Math.max(0, top),
                  )}
                  fill={color}
                  fillOpacity={z.high === z.low ? 1 : 0.12}
                  stroke={color}
                />
                {label && (
                  <text x={1094} y={pos} textAnchor="end" fill={color}>
                    {z.name} · {z.label?.split(" · ")[1]} · {fmt(z.low)}
                  </text>
                )}
              </g>
            );
          })}
        {bars.map((b, i) => {
          const color = b.close >= b.open ? "#009785" : "#e04452",
            w = Math.min(20, dx * 0.68);
          return (
            <g key={b.time} opacity={b === data.developing ? 0.65 : 1}>
              {i % Math.ceil(bars.length / 8) === 0 && (
                <>
                  <path d={`M${x(i)} 0 V425`} stroke="#eef2f6" />
                  <text x={Math.max(4, x(i) - 30)} y={448}>
                    {stamp(b.time)}
                  </text>
                </>
              )}
              <path d={`M${x(i)} ${y(b.high)} V${y(b.low)}`} stroke={color} />
              <rect
                x={x(i) - w / 2}
                y={y(Math.max(b.open, b.close))}
                width={w}
                height={Math.max(1, Math.abs(y(b.open) - y(b.close)))}
                fill={color}
              />
            </g>
          );
        })}
        {showTrend &&
          trendLines.map(([key, name, color]) => {
            const d = visible
              .map((point, i) => {
                if (!Number.isFinite(point[key])) return "";
                const prev = visible[i - 1];
                const connect =
                  prev &&
                  Number.isFinite(prev[key]) &&
                  point.time - prev.time === interval * 60;
                return (connect ? "L" : "M") + x(i) + " " + y(point[key]);
              })
              .join("");
            return (
              d && (
                <path
                  key={key}
                  aria-label={name}
                  stroke={color}
                  strokeWidth={1.7}
                  fill="none"
                  pointerEvents="none"
                  d={d}
                />
              )
            );
          })}
        {showTrend &&
          bars.map((bar, i) => {
            const bb = checks.find(
              (c) => c.setup === bar.time && c.status !== "rejected",
            );
            if (!bb) return null;
            const long = bb.side === 1;
            return (
              <text
                key={bb.setup}
                data-setup={bb.setup}
                x={x(i)}
                y={long ? y(bar.high) - 6 : y(bar.low) + 15}
                textAnchor="middle"
                fontWeight="bold"
                fill={
                  bb.status === "pending"
                    ? "#b45309"
                    : bb.status === "expired"
                      ? "#64748b"
                      : long
                        ? "#007568"
                        : "#b12e4c"
                }
                stroke="white"
                strokeWidth={3}
                paintOrder="stroke"
              >
                <title>{`Big Bar · Setup close ${stamp(bb.setupClose)} IST · ${bigBarStatus(bb)}${bb.confirmed ? " " + stamp(bb.confirmed) + " IST" : ""}`}</title>
                {bigBarLabels[bb.status]}
              </text>
            );
          })}
        {data.signals.map((s, k) => {
          const i = bars.findIndex(
            (b) =>
              s.confirmed > b.time && s.confirmed <= b.time + interval * 60,
          );
          if (i < 0) return null;
          const b = bars[i]!;
          return (
            <text
              key={k}
              x={x(i)}
              y={s.side === 1 ? y(b.low) + 14 : y(b.high) - 5}
              textAnchor="middle"
              fill={s.side === 1 ? "#0064ce" : "#ab2e62"}
            >
              <title>
                {s.strategy + " · " + stamp(s.confirmed) + " · " + fmt(s.entry)}
              </title>
              {s.side === 1 ? "▲" : "▼"}
            </text>
          );
        })}
        <path
          d={`M0 ${y(last.close)} H1100`}
          stroke="#098477"
          strokeDasharray="4 4"
        />
        <rect
          x="1100"
          y={y(last.close) - 10}
          width="100"
          height="20"
          fill="#098477"
        />
        <text x="1107" y={y(last.close) + 4} fill="white">
          {fmt(last.close)}
        </text>
        {cursor && (
          <>
            <path
              d={`M${cursor.x} 0 V425 M0 ${cursor.y} H1100`}
              stroke="#516680"
              strokeDasharray="4 4"
            />
            <text x={1107} y={cursor.y} fill="#263750">
              {fmt(price(cursor.y))}
            </text>
          </>
        )}
      </svg>
    </>
  );
}
