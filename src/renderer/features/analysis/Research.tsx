import { useEffect, useRef, useState } from "react";
import { indices, type Index } from "../../../shared/indices";
import {
  defaults,
  parameters,
  type Settings,
} from "../../../shared/research/config";
import { modules, evaluate } from "../../../shared/research/engine";
import {
  simulateReferenceReport,
  referenceStatistics,
} from "../../../shared/research/performance";
import { readReplay } from "../../../shared/research/replay";
import type { Request, Report } from "../../../shared/research/request";
import type { Send } from "../../services/desktop";
import type { Candle } from "../../../shared/chart-strategies";
import "./research.css";
import {
  ResearchStream,
  type Review,
} from "../../../shared/research/intelligence";
import { Validation } from "./Validation";
type Reviewed = Report & { review?: Review; reviewError?: string };
const names = modules.map((m) => m.name);
const clock = (t: number) =>
  new Date((t + 19800) * 1000).toISOString().slice(5, 16).replace("T", " ");
const key = "research-settings-v1";
function load() {
  try {
    return parameters.parse(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return defaults;
  }
}
function toggle<T>(items: T[], item: T) {
  return items.includes(item)
    ? items.filter((x) => x !== item)
    : [...items, item];
}
function Result({
  report: r,
  settings: p,
  replay,
}: {
  report: Reviewed;
  settings: Settings;
  replay?: Candle[];
}) {
  const run = r.run,
    last = run?.bars.at(-1);
  const trades =
    run && replay ? simulateReferenceReport(run.signals, replay, p) : [];
  return (
    <section>
      <strong>
        {r.index} · {p.primary}m
      </strong>{" "}
      {clock(r.asOf)} IST
      {r.source && (
        <p>
          {r.source} ·{" "}
          {r.issue ? "Unverified" : r.hybrid ? "OHLC matched" : "Single source"}{" "}
          {r.socket && " · WebSocket " + r.socket + " · REST candles"}{" "}
          {r.liveBar && " · LTP " + r.liveBar.close}{" "}
          {last &&
            " · " +
              (r.asOf - last.time - p.primary * 60) +
              "s since close at scan"}
        </p>
      )}
      {r.symbol && (
        <p>
          {r.symbol} · {r.visible} visible closed bars
        </p>
      )}
      {r.issue && <p role="alert">{r.issue} · Signals withheld</p>}
      {r.legend && (
        <p>
          Untimed legend · O {r.legend.open} H {r.legend.high} L {r.legend.low}{" "}
          C {r.legend.close} · Display only
        </p>
      )}
      {[r.comparison, r.hybrid].map(
        (m, i) =>
          m && (
            <p key={i}>
              {i ? "Hybrid" : "Chart vs feed"} · {m.matched} matched times ·{" "}
              {m.unmatched} missing · {m.different} OHLC differences · max Δ{" "}
              {m.maxDeviation.toFixed(4)}
            </p>
          ),
      )}
      {last && (
        <p>
          {clock(last.time)} closed bar · O {last.open} H {last.high} L{" "}
          {last.low} C {last.close} ·{" "}
          {last.close === last.open
            ? "Flat"
            : last.close > last.open
              ? "Bullish"
              : "Bearish"}{" "}
          · Reported volume (unverified) {last.volume ?? "N/A"}
        </p>
      )}
      {r.developing && (
        <p>
          Developing · {clock(r.developing.time)} · Last {r.developing.close} ·
          Excluded
        </p>
      )}
      {r.overlay && <p>{r.overlay}</p>}
      {r.reviewError && <p role="alert">NO TRADE · {r.reviewError}</p>}
      {r.review && run && (
        <MarketReview
          result={r.review}
          selected={run.status.map((s) => s.strategy)}
        />
      )}
      {run && <b>Raw strategy references · Before market filters</b>}
      {run?.status.map((s) => {
        const stats = referenceStatistics(
          trades.filter((t) => t.strategy === s.strategy),
        );
        const ref = s.signal;
        return (
          <div className="research-row" key={s.strategy}>
            <b>{s.strategy}</b>
            <span>
              {ref
                ? (ref.side === 1 ? "Bullish" : "Bearish") +
                  " · " +
                  clock(ref.confirmed)
                : s.reason === "No Valid Setup" ||
                    s.reason.startsWith("Invalid stop") ||
                    s.reason.startsWith("Ambiguous") ||
                    s.reason.startsWith("Outside")
                  ? s.reason
                  : "Insufficient Data · " + s.reason}
            </span>
            {ref && (
              <p>
                Reference {ref.entry} · Stop {ref.stop.toFixed(2)} · Target{" "}
                {ref.target.toFixed(2)}
                {ref.audit &&
                  " · " +
                    ref.audit.rewardRisk.toFixed(2) +
                    "R · Prior ATR " +
                    ref.audit.priorAtr.toFixed(2)}
                {ref.breakout &&
                  " · Level " +
                    ref.breakout.level.price.toFixed(2) +
                    " known " +
                    clock(ref.breakout.level.knownSec) +
                    " IST"}
              </p>
            )}
            {replay && (
              <span>
                {stats.n} closed simulations · {stats.coverage.references}{" "}
                references{" "}
                {!stats.coverage.complete &&
                  `· Performance withheld: ${stats.coverage.missingEntry} missing entries, ${stats.coverage.incompleteExit} incomplete exits`}
                {stats.coverage.skippedOverlap > 0 &&
                  ` · ${stats.coverage.skippedOverlap} overlapping references skipped`}
                {stats.win !== undefined &&
                  " · " +
                    (stats.win * 100).toFixed(1) +
                    "% wins · Net " +
                    stats.net!.toFixed(2) +
                    " pts · Max DD " +
                    stats.drawdown!.toFixed(2) +
                    " · 95% CI " +
                    stats
                      .interval!.map((v) => (100 * v).toFixed(1) + "%")
                      .join("–") +
                    " · PF " +
                    (stats.profitFactor?.toFixed(2) ?? "N/A") +
                    " · Expectancy " +
                    stats.expectancy!.toFixed(2) +
                    " pts"}
              </span>
            )}
          </div>
        );
      })}
      {!!run?.signals.length && (
        <details>
          <summary>Last 20 references · {run.signals.length} total</summary>
          {run.signals
            .slice(-20)
            .reverse()
            .map((s) => (
              <p key={s.strategy + s.confirmed}>
                {s.strategy} · {s.side === 1 ? "Long" : "Short"} {s.note} ·
                Detected {clock(s.detected)} · Confirmed {clock(s.confirmed)} @{" "}
                {s.entry} · Stop {s.stop.toFixed(2)} ·{" "}
                {s.t1 !== undefined && "T1 " + s.t1.toFixed(2) + " · "}Target{" "}
                {s.target.toFixed(2)} ·{" "}
                {s.execution
                  ? "Simulated " +
                    clock(s.execution.time) +
                    " @ " +
                    s.execution.price.toFixed(2)
                  : "No eligible fill"}
              </p>
            ))}
        </details>
      )}
    </section>
  );
}
function MarketReview({
  result: m,
  selected,
}: {
  result: Review;
  selected: string[];
}) {
  const choice = m.selection.selected;
  return (
    <div className="research-row">
      <b>Market intelligence · {clock(m.decisionSec)} IST</b>
      <p>
        {m.marketRegime} · {m.bias} · {m.volatility} · ADX{" "}
        {m.trendStrength?.toFixed(1) ?? "—"}
      </p>
      <strong>
        {choice
          ? choice.strategy +
            " · " +
            (choice.side === 1 ? "Bullish" : "Bearish") +
            " · Quality " +
            choice.score +
            "/100"
          : "NO TRADE"}
      </strong>
      <p>
        {[
          ...new Set([
            m.dataQuality.status,
            ...m.dataQuality.reasons,
            ...m.noTradeReasons,
          ]),
        ].join(" · ")}
      </p>
      <p>
        Regime eligible ·{" "}
        {m.eligibleStrategies.filter((x) => selected.includes(x)).join(", ") ||
          "None"}
      </p>
      <details>
        <summary>Ranking, timeframes and rejection reasons</summary>
        <p>Research score only · No win probability or order</p>
        {m.dataQuality.timeframes.map((f) => (
          <p key={f.minutes}>
            {f.minutes}m · {f.status} · {f.bias}
          </p>
        ))}
        {m.selection.ranking.map((x) => (
          <p key={x.signalKey}>
            {x.strategy} · {x.score}/100
          </p>
        ))}
        {m.rejectedStrategies
          .filter((x) => selected.includes(x.strategy))
          .map((x) => (
            <p key={x.strategy}>
              {x.strategy} · {x.reasons.join(", ")}
            </p>
          ))}
      </details>
    </div>
  );
}
export function Research({ send, tab }: { send: Send; tab?: string }) {
  const [settings, set] = useState(load);
  const [mode, source] = useState<Request["mode"] | "Replay">("INDmoney");
  const [follow, track] = useState(true),
    [wanted, choose] = useState<Index[]>([indices[0]]);
  const [selected, pick] = useState(names);
  const [chartRules, useChartRules] = useState(false);
  const [draw, mark] = useState(true),
    [closeOnly, atClose] = useState(true);
  const [phase, change] = useState<"Idle" | "Running" | "Paused">("Idle");
  const streams = useRef(new Map<Index, ResearchStream>());
  function review(r: Report, history?: Candle[]): Reviewed {
    const stream = streams.current.get(r.index) ?? new ResearchStream();
    streams.current.set(r.index, stream);
    try {
      return { ...r, review: stream.review(r, settings, history) };
    } catch (e) {
      return { ...r, reviewError: (e as Error).message };
    }
  }
  const [reports, show] = useState<Reviewed[]>([]),
    [issue, warn] = useState("");
  const [rows, store] = useState<Candle[]>([]),
    [cursor, seek] = useState(0);
  const [busy, reading] = useState(false);
  const generation = useRef(0),
    locked = useRef(false),
    position = useRef(0);
  const valid = parameters.safeParse(settings);
  const replay = mode === "Replay",
    angel = !replay && mode !== "INDmoney";
  const disabled =
    !valid.success ||
    !selected.length ||
    (!wanted.length && !(angel && follow)) ||
    (replay && !rows.length);
  useEffect(() => {
    if (parameters.safeParse(settings).success)
      localStorage.setItem(key, JSON.stringify(settings));
  }, [settings]);
  function request(): Request {
    return {
      type: "research",
      mode: mode === "Replay" ? "Angel One" : mode,
      settings,
      tab,
      indices: wanted.length ? wanted : [indices[0]],
      follow: angel && follow,
      paper: phase === "Running",
      layers:
        chartRules && (settings.primary === 1 || settings.primary === 5)
          ? ["levels", "orb", "bigbar", "scalp", "fvg", "sweep"]
          : undefined,
      selected,
      draw,
    };
  }
  const clearPending = useRef(false);
  async function scan(next = position.current) {
    if (locked.current || disabled) return;
    const id = generation.current;
    locked.current = true;
    reading(true);
    warn("");
    try {
      if (replay) {
        const n = Math.max(1, Math.min(next, rows.length)),
          asOf = rows[n - 1]!.time + 60;
        const run = evaluate(
          rows.slice(0, n),
          asOf,
          settings,
          selected,
          1,
          undefined,
          { instrumentId: wanted[0]! },
        );
        position.current = n;
        seek(n);
        show([review({ index: wanted[0]!, run, asOf }, rows.slice(0, n))]);
        if (n === rows.length) change("Idle");
      } else {
        const result = await send(request());
        if (generation.current !== id) return;
        if (!result.ok) throw Error(result.error);
        show((result.research ?? []).map((r) => review(r)));
      }
    } catch (e) {
      show([]);
      warn((e as Error).message);
    } finally {
      if (clearPending.current) {
        clearPending.current = false;
        await send({ ...request(), clear: true });
      }
      locked.current = false;
      reading(false);
    }
  }
  useEffect(() => {
    if (phase !== "Running") return;
    let timer: ReturnType<typeof setTimeout>,
      cancel = false;
    async function tick() {
      await scan(replay ? position.current + 1 : 0);
      if (cancel) return;
      const step = settings.primary * 60000;
      const wait = replay
        ? 1000
        : closeOnly
          ? step - ((Date.now() - 4000) % step)
          : 12000;
      timer = setTimeout(tick, wait);
    }
    void tick();
    return () => {
      cancel = true;
      clearTimeout(timer);
      generation.current++;
    };
  }, [phase]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function stop() {
    streams.current.clear();
    generation.current++;
    change("Idle");
    show([]);
    warn("");
    if (angel && tab && draw && !disabled) {
      if (locked.current) clearPending.current = true;
      else void send({ ...request(), clear: true });
    }
  }
  const inactive = phase === "Idle" && !busy;
  return (
    <details className="research">
      <summary>Strategy lab · 10 rules</summary>
      <p>Spot research · IST · Simulation only</p>
      <fieldset
        disabled={!inactive}
        onClick={(e) => {
          if ((e.target as HTMLElement).tagName === "BUTTON") show([]);
        }}
        onChange={() => {
          streams.current.clear();
          show([]);
          warn("");
        }}
      >
        <select
          aria-label="Data source"
          value={mode}
          onChange={(e) => {
            source(e.target.value as typeof mode);
            if (e.target.value === "Replay") choose([wanted[0] ?? indices[0]]);
          }}
        >
          <option>Angel One</option>
          <option>Replay</option>
          <option>INDmoney</option>
          <option>Hybrid</option>
        </select>
        {!replay && (settings.primary === 1 || settings.primary === 5) && (
          <label>
            <input
              type="checkbox"
              checked={chartRules}
              onChange={(e) => useChartRules(e.target.checked)}
            />{" "}
            Include chart strategies · ORB, levels, Big Bar, sweep, FVG and
            Morning Scalp
          </label>
        )}
        {angel && (
          <>
            <label>
              <input
                type="checkbox"
                checked={follow}
                onChange={() => track(!follow)}
              />{" "}
              Follow active chart
            </label>
            <label>
              <input
                type="checkbox"
                checked={draw}
                onChange={() => mark(!draw)}
              />{" "}
              Draw on verified chart
            </label>
            <p>
              One visible Angel One chart at a time. Use regular{" "}
              {settings.primary}m candles.
            </p>
          </>
        )}
        {!(angel && follow) && (
          <details>
            <summary>{wanted.join(", ") || "Select indices"}</summary>
            {!replay && (
              <>
                <button onClick={() => choose([...indices])}>All six</button>{" "}
                <button onClick={() => choose([])}>Clear</button>
              </>
            )}
            {indices.map((i) => (
              <label key={i}>
                <input
                  type={replay ? "radio" : "checkbox"}
                  checked={wanted.includes(i)}
                  onChange={() => choose(replay ? [i] : toggle(wanted, i))}
                />
                {i}
              </label>
            ))}
          </details>
        )}
        <details>
          <summary>{selected.length} of 10 strategies</summary>
          <button onClick={() => pick(names)}>All ten</button>{" "}
          <button onClick={() => pick([])}>Clear</button>
          {modules.map((m) => (
            <label key={m.name}>
              <input
                type="checkbox"
                checked={selected.includes(m.name)}
                onChange={() => pick(toggle(selected, m.name))}
              />
              {m.name} · v{m.version}
            </label>
          ))}
        </details>
        <details>
          <summary>Research parameters</summary>
          <button onClick={() => set(defaults)}>Reset defaults</button>
          {Object.entries(settings).map(([k, v]) => (
            <label key={k}>
              {k.replace(/[A-Z]/g, (m) => " " + m.toLowerCase())}
              <input
                aria-label={k}
                type={
                  typeof v === "boolean"
                    ? "checkbox"
                    : typeof v === "number"
                      ? "number"
                      : "time"
                }
                step={typeof v === "number" ? "any" : undefined}
                checked={typeof v === "boolean" ? v : undefined}
                value={
                  typeof v === "boolean" ? undefined : Number.isNaN(v) ? "" : v
                }
                onChange={(e) =>
                  set({
                    ...settings,
                    [k]:
                      typeof v === "boolean"
                        ? e.target.checked
                        : typeof v === "number"
                          ? e.target.valueAsNumber
                          : e.target.value,
                  })
                }
              />
            </label>
          ))}
        </details>
        {replay ? (
          <>
            <p>
              One-minute CSV · Unix seconds
              <br />
              time,open,high,low,close[,volume]
            </p>
            <input
              type="file"
              accept=".csv"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                store([]);
                position.current = 0;
                seek(0);
                if (!file) return;
                try {
                  if (file.size > 6000000) throw Error("CSV exceeds 6 MB");
                  store(readReplay(await file.text()));
                } catch (err) {
                  warn((err as Error).message);
                }
              }}
            />
          </>
        ) : (
          <select
            aria-label="Scan timing"
            value={closeOnly ? "close" : "live"}
            onChange={(e) => atClose(e.target.value === "close")}
          >
            <option value="close">Candle close</option>
            <option value="live">Continuous · 12s</option>
          </select>
        )}
      </fieldset>
      {!valid.success && (
        <p role="alert">
          {valid.error.issues[0]?.path.join(".")} ·{" "}
          {valid.error.issues[0]?.message}
        </p>
      )}
      <div className="research-actions">
        <button disabled={!inactive || disabled} onClick={() => void scan()}>
          Analyze now
        </button>
        <button
          disabled={!inactive || disabled}
          onClick={() => change("Running")}
        >
          Start
        </button>
        <button
          disabled={phase === "Idle"}
          onClick={() => change(phase === "Running" ? "Paused" : "Running")}
        >
          {phase === "Paused" ? "Resume" : "Pause"}
        </button>
        <button onClick={stop}>Stop</button>
      </div>
      {replay && rows.length > 0 && (
        <>
          <input
            type="range"
            aria-label="Replay through minute"
            min={1}
            max={rows.length}
            value={cursor || 1}
            disabled={phase === "Running" || disabled}
            onChange={(e) => void scan(Number(e.target.value))}
          />
          <button
            disabled={disabled || phase === "Running" || cursor >= rows.length}
            onClick={() => void scan(cursor + 1)}
          >
            Next minute
          </button>{" "}
          <button
            disabled={disabled || phase === "Running"}
            onClick={() => void scan(rows.length)}
          >
            Backtest all
          </button>{" "}
          {cursor}/{rows.length}
        </>
      )}
      <p role="status">
        {busy ? "Reading…" : phase} · {settings.costPoints} pts costs ·{" "}
        {settings.slippagePoints} pts slippage/fill
      </p>
      {issue && <p role="alert">{issue}</p>}
      {reports[0]?.pick && (
        <p>
          Daily Best Trade · {reports[0].pick.index} ·{" "}
          {reports[0].pick.strategy} · {reports[0].pick.direction} ·{" "}
          {reports[0].pick.score}/100
        </p>
      )}
      {reports[0]?.dailyIssue && <p role="alert">{reports[0].dailyIssue}</p>}
      <Validation settings={settings} selected={selected} />
      {reports.map((r) => (
        <Result
          key={r.index}
          report={r}
          settings={settings}
          replay={replay ? rows.slice(0, cursor) : undefined}
        />
      ))}
    </details>
  );
}
