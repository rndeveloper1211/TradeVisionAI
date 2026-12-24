import { z } from "zod";
import { dayOpen, type Candle } from "../../shared/chart-strategies";
import type { WebContents } from "electron";
import {
  fibV3Sessions,
  type FibChartConfig,
  type FibPulseConfig,
} from "../../shared/research/fib-v3-config";
import {
  runFibV3,
  type FibV3ChartResult,
  type FibV3Trade,
} from "../../shared/research/fib-v3";
import { runCombinedFib } from "../../shared/research/fib-combined";
import { runFibPulse } from "../../shared/research/fib-pulse";
import type { Capture } from "../capture/capture";
import { normalizeAngelBars } from "./angel-series";
import { chartAccess } from "./daily-levels";
import { chartWindow, syncLayer, type Mark } from "./five-minute-patterns";

const seriesSchema = z.object({
  view: z.object({
    symbol: z.string().min(1).max(120),
    resolution: z.string().regex(/^\d{1,4}$/),
    from: z.number().int().positive(),
    to: z.number().int().positive(),
  }),
  tick: z.number().finite().positive().max(1000),
  bars: z
    .array(
      z.object({
        time: z.number(),
        open: z.number(),
        high: z.number(),
        low: z.number(),
        close: z.number(),
        volume: z.number().optional(),
      }),
    )
    .max(15000),
  stamp: z.string().max(512),
});

function exportSettings(config: FibChartConfig) {
  if ("profile" in config)
    return {
      pulse: true,
      combined: config.profile === "pulseCombined",
      end: 55800,
    };
  const { orStart, orEnd, end } = fibV3Sessions(config);
  return {
    opening: orEnd - orStart,
    end,
    combo: config.combo2Ema20,
    combined: false,
  };
}

// Executed in the broker chart. Only the main candle series and tick size cross IPC.
async function exportFibCandles(
  access: typeof chartAccess,
  readView: typeof chartWindow,
  sessions: ReturnType<typeof exportSettings>,
  previousStamp?: string,
) {
  const view = readView(access);
  const step = Number(view.resolution) * 60;
  if (sessions.pulse && step !== 300)
    return { issue: "Select 5m regular candles for FibPulse Pro.", view };
  if (sessions.combo && step !== 300)
    return { issue: "Select 5m regular candles for Combo 2.", view };
  if (sessions.opening && sessions.opening % step)
    return {
      issue: "Use regular candles aligned with the opening range. Try 5m.",
      view,
    };
  const { chart, feed, symbol } = access();
  const start = (time: number) =>
    Math.floor((time + 19800) / 86400) * 86400 - 19800;
  const now = Math.floor(Date.now() / 1000);
  const from = start(view.from) - (sessions.combo || sessions.combined ? 10 : 7) * 86400;
  const to = Math.min(now, start(view.to) + Math.max(55800, sessions.end));
  if (((to - from) / 86400) * Math.ceil(22500 / step) > 15000)
    return {
      issue: "Zoom in to load fewer candles for the Fib overlay.",
      view,
    };
  const key = (v: typeof view) =>
    JSON.stringify([
      v.symbol,
      v.resolution,
      v.from,
      Math.floor(v.to / 60),
      Math.floor((Date.now() / 1000 - 2) / 15),
    ]);
  const stamp = key(view);
  if (stamp === previousStamp) return { unchanged: true };

  const increment = (info?: { minmov?: number; pricescale?: number }) =>
    info?.minmov && info.pricescale ? info.minmov / info.pricescale : undefined;
  const tick =
    increment(chart.symbolExt?.()) ??
    (feed?.resolveSymbol
      ? await new Promise<number | undefined>((resolve) => {
          const timer = setTimeout(() => resolve(undefined), 1500);
          const done = (value?: number) => {
            clearTimeout(timer);
            resolve(value);
          };
          feed.resolveSymbol(
            symbol,
            (info) => done(increment(info)),
            () => done(),
          );
        })
      : undefined);
  if (!tick || !Number.isFinite(tick))
    return {
      issue: "The broker chart has not supplied a tick size for this symbol.",
      view,
    };
  if (!chart.exportData)
    throw Error("The broker chart has not exposed OHLC export.");
  const { schema, data } = await chart.exportData({
    includeTime: true,
    includeSeries: true,
    includedStudies: [],
    from,
    to,
  });
  const cols = [
    schema.findIndex((c) => c.type === "time"),
    ...["open", "high", "low", "close", "volume"].map((name) =>
      schema.findIndex(
        (c) => c.sourceType === "series" && c.plotTitle?.toLowerCase() === name,
      ),
    ),
  ];
  if (data.length > 15000 || cols.slice(0, 5).includes(-1))
    throw Error("The chart does not provide a supported candle export.");
  const bars = data.flatMap((row) => {
    const [time, open, high, low, close, volume] = cols.map(
      (index) => row[index],
    );
    return [time, open, high, low, close].every(
      (value) => typeof value === "number",
    )
      ? [
          {
            time,
            open,
            high,
            low,
            close,
            volume: typeof volume === "number" ? volume : undefined,
          },
        ]
      : [];
  });
  const latest = readView(access);
  if (
    latest.symbol !== view.symbol ||
    latest.resolution !== view.resolution ||
    latest.from !== view.from ||
    Math.floor(latest.to / 60) !== Math.floor(view.to / 60)
  )
    return { moved: true };
  return { view, tick, bars, stamp };
}

// The same chart datafeed supplies 1m candles. Read in bounded pages and let
// the engine reconcile the OHLC of each held 5m bar before using its minutes.
async function exportFibMinutes(
  access: typeof chartAccess,
  expected: string,
  spans: [number, number][],
) {
  const { feed, symbol } = access();
  if (symbol !== expected || !feed?.getBars || !feed.resolveSymbol) return [];
  return new Promise<unknown[][]>((resolve) => {
    const pages: unknown[][] = [];
    let next = 0,
      pending = 0,
      finished = false;
    const finish = () => {
      finished = true;
      clearTimeout(timer);
      resolve(pages);
    };
    const timer = setTimeout(finish, 4500);
    feed.resolveSymbol(
      symbol,
      (info) => {
        const schedule = () => {
          if (finished) return;
          if (next === spans.length && !pending) finish();
          while (pending < 2 && next < spans.length) {
            const [from, to] = spans[next++]!;
            pending++;
            const done = () => {
              pending--;
              schedule();
            };
            try {
              feed.getBars(
                info,
                "1",
                {
                  from,
                  to,
                  countBack: Math.ceil((to - from) / 86400) * 375,
                  firstDataRequest: false,
                },
                (rows) => {
                  if (finished) return;
                  if (Array.isArray(rows) && rows.length <= 3000)
                    pages.push(rows);
                  done();
                },
                done,
              );
            } catch {
              done();
            }
          }
        };
        schedule();
      },
      finish,
    );
  });
}

const brokerMinutes = new WeakMap<
  WebContents,
  {
    key: string;
    days: Map<number, { bars: Candle[]; covers: number; retryAfter: number }>;
  }
>();

async function readFibMinutes(
  wc: WebContents,
  access: string,
  key: string,
  symbol: string,
  dates: number[],
  now: number,
  lastClose: number,
) {
  let cached = brokerMinutes.get(wc);
  if (cached?.key !== key) {
    cached = { key, days: new Map() };
    brokerMinutes.set(wc, cached);
  }
  const { days } = cached;
  for (const day of days.keys()) if (!dates.includes(day)) days.delete(day);
  const end = (day: number) => Math.min(day + 22500, lastClose);
  const needed = dates.filter((day) => {
    const existing = days.get(day);
    return (
      !existing || (existing.covers < end(day) && existing.retryAfter <= now)
    );
  });
  const spans: [number, number][] = [];
  for (const day of needed) {
    const last = spans.at(-1);
    if (last && day < last[0] + 7 * 86400) last[1] = end(day);
    else spans.push([day, end(day)]);
  }
  if (spans.length) {
    const daySet = new Set(needed);
    const found = new Map<number, Candle[]>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const raw = await Promise.race([
        wc.executeJavaScript(
          "(" +
            exportFibMinutes.toString() +
            ")(" +
            access +
            "," +
            JSON.stringify(symbol) +
            "," +
            JSON.stringify(spans) +
            ")",
        ),
        new Promise<unknown>((resolve) => {
          timer = setTimeout(() => resolve([]), 5000);
        }),
      ]);
      const pageSchema = z.array(seriesSchema.shape.bars.element).max(3000);
      if (Array.isArray(raw))
        for (const page of raw) {
          const parsed = pageSchema.safeParse(page);
          if (!parsed.success) continue;
          try {
            for (const bar of normalizeAngelBars(
              parsed.data,
              needed[0]!,
              now,
              60,
              "Fib V3 1m",
              true,
            )) {
              const day = dayOpen(bar.time);
              if (!daySet.has(day) || bar.time >= end(day)) continue;
              const rows = found.get(day) ?? [];
              rows.push(bar);
              found.set(day, rows);
            }
          } catch {
            // An invalid page must not affect the primary chart results.
          }
        }
    } catch {
      // The chart can still use its 5m exit model without broker minutes.
    } finally {
      clearTimeout(timer);
    }
    for (const day of needed) {
      const existing = days.get(day);
      const bars = found.get(day);
      const verified =
        !!bars &&
        bars.length === (end(day) - day) / 60 &&
        bars.every((bar, idx) => bar.time === day + idx * 60);
      days.set(day, {
        bars:
          bars && bars.length >= (existing?.bars.length ?? 0)
            ? bars
            : (existing?.bars ?? []),
        covers: verified ? end(day) : (existing?.covers ?? day),
        retryAfter: verified ? now : now + 60,
      });
    }
  }
  return new Map(
    [...days.values()].flatMap(({ bars }) => bars.map((b) => [b.time, b])),
  );
}

function pointsText(trade: FibV3Trade, tick: number, pulse = false) {
  const decimals = (String(tick).split(".")[1] ?? "").length;
  const px = (n: number) =>
    (pulse ? Math.round(n / tick) * tick : n).toFixed(decimals);
  const { entry, stop, initialStop, t1, t2, exit } = trade;
  return (
    (pulse ? trade.setup : trade.side === 1 ? "CE" : "PE") +
    "  ENTRY  " +
    px(entry) +
    "\nSL   " +
    px(pulse || exit ? initialStop : stop) +
    (trade.singleTarget
      ? "\nTARGET   " + px(t2)
      : "\nT1   " + px(t1) + "\nT2   " + px(t2)) +
    (pulse && trade.sources && trade.sources.length > 1
      ? "\n" + trade.sources.join(" + ")
      : "") +
    (trade.kind ? "\n" + trade.setup + " @ " + px(trade.level) : "")
  );
}

export function fibV3Marks(
  trades: FibV3Trade[],
  view: { from: number; to: number },
  latest: number,
  step: number,
  tick: number,
  history: number,
  ema: ReturnType<typeof runFibV3>["ema"] = [],
  pulse?: {
    config: FibPulseConfig;
    levels: ReturnType<typeof runFibPulse>["levels"];
  },
) {
  const marks: Mark[] = [];
  // Use the engine's actual closed-candle values. This also keeps the two
  // lines independent from manual studies and the Big Bar EMA 9/15 layer.
  const visible = ema.filter(
    (p) => p.time >= view.from - step && p.time <= view.to,
  );
  for (const [key, text, color] of [
    ["fast", "EMA 9", "#FF9800"],
    ["slow", "EMA 21", "#9C27B0"],
  ] as const) {
    for (let i = 0; i + 1 < visible.length; i += 200) {
      marks.push({
        shape: "path",
        text,
        color,
        points: visible
          .slice(i, i + 201)
          .map((p) => ({ time: p.time, price: p[key] })),
      });
    }
  }
  if (pulse?.config.showFib) {
    for (const { from, to, high, low, fib236 } of pulse.levels) {
      if (to < view.from || from > view.to) continue;
      for (const [price, text, color] of [
        [high, "Morning High", "#808080"],
        [low, "Morning Low", "#808080"],
        [fib236, "Fib 0.236", "#D12442"],
      ] as const) {
        marks.push({
          shape: "trend_line",
          text,
          color,
          points: [
            { time: from, price },
            { time: Math.max(to, from + step), price },
          ],
        });
      }
    }
  }
  for (const trade of trades.slice(-history)) {
    const {
      time,
      exit,
      entry,
      initialStop,
      stopMovedAt,
      stop,
      t1,
      t2,
      bookedAt,
    } = trade;
    const end =
      exit?.time ?? (pulse ? Math.max(time + step, latest) : latest + 2 * step);
    if (end < view.from || time > view.to) continue;
    const line = (
      price: number,
      from: number,
      to: number,
      color: string,
      dashed = false,
    ) => {
      if (to <= from || to < view.from || from > view.to) return;
      marks.push({
        shape: "trend_line",
        text: "",
        color,
        dashed,
        points: [
          { time: from, price },
          { time: to, price },
        ],
      });
    };
    if (pulse) {
      const { showLabels, showRRBoxes, showExits } = pulse.config;
      marks.push({
        shape: "text",
        text: showLabels
          ? pointsText(trade, tick, true)
          : pulse.config.profile === "pulseCombined" &&
              view.to - view.from > 86400
            ? trade.side === 1
              ? "CE"
              : "PE"
            : trade.setup,
        fontSize: 11,
        color: trade.side === 1 ? "#00775D" : "#B32E45",
        points: [{ time, price: trade.labelPrice }],
      });
      if (showExits && exit) {
        marks.push({
          shape: "text",
          text:
            pulse.config.profile === "pulseCombined" &&
            view.to - view.from > 86400
              ? exit.reason
              : exit.reason + " " + exit.points.toFixed(1),
          color: exit.points > 0 ? "#00775D" : "#566474",
          points: [{ time: exit.time, price: exit.labelPrice ?? exit.price }],
        });
      }
      if (showRRBoxes) {
        // Pine keeps the original risk zone aligned with the reward zone.
        // Only the live stop line moves to entry after the first target.
        for (const [price, color] of [
          [initialStop, "#E53935"],
          [t2, "#149447"],
        ] as const)
          marks.push({
            shape: "rectangle",
            text: "",
            color,
            fillOpacity: 0.18,
            points: [
              { time, price: Math.max(price, entry) },
              { time: end, price: Math.min(price, entry) },
            ],
          });
        line(stop, time, end, "#E53935");
        line(t1, time, end, "#008567", true);
        line(t2, time, end, "#149447");
      }
      continue;
    }
    line(entry, time, end, "#2962D8");
    line(initialStop, time, stopMovedAt ?? end, "#D12442");
    if (stopMovedAt !== undefined)
      line(stop, stopMovedAt, end, "#D12442", true);
    if (!trade.singleTarget) line(t1, time, bookedAt ?? end, "#008567", true);
    line(t2, time, end, "#008567");
    marks.push({
      shape: "text",
      text: pointsText(trade, tick),
      fontSize: 11,
      color: exit ? "#566474" : trade.side === 1 ? "#00775D" : "#B32E45",
      points: [{ time, price: trade.labelPrice }],
    });
  }
  return marks;
}

const cached = new WeakMap<
  object,
  { key: string; stamp: string; result: FibV3ChartResult }
>();
const alerted = new WeakMap<object, { key: string; close: number }>();

export async function drawFibV3(
  capture: Capture,
  tab: string,
  clear: boolean,
  config: FibChartConfig,
  notify?: (symbol: string, message: string) => void,
): Promise<FibV3ChartResult | undefined> {
  const live = await capture.verify();
  const flash = live.source === "ind-flash";
  if (live.current.tab.id !== tab || (!flash && live.source !== "angel-one"))
    throw Error("Select the INDmoney Flash or Angel One TradeOne chart.");
  const { wc } = live;
  const access = "(()=>(" + chartAccess.toString() + ")(false," + flash + "))";
  const key = JSON.stringify([tab, live.url, live.version, config]);
  const previous = cached.get(wc);
  const observeClose = (scan: FibV3ChartResult) => {
    const { lastClose, symbol, resolution, events } = scan;
    if (!notify || !symbol || lastClose === undefined) {
      alerted.delete(wc);
      return;
    }
    const alertKey = JSON.stringify([key, symbol, resolution]);
    const previousClose = alerted.get(wc);
    if (previousClose?.key !== alertKey || lastClose > previousClose.close)
      alerted.set(wc, { key: alertKey, close: lastClose });
    if (
      previousClose?.key === alertKey &&
      lastClose > previousClose.close &&
      lastClose - previousClose.close <= Number(resolution) * 60 &&
      Math.abs(Date.now() / 1000 - lastClose) <= 75
    ) {
      for (const event of events ?? []) notify(symbol, event.message);
    }
  };
  let plan:
    | { view: z.infer<typeof seriesSchema>["view"]; marks: Mark[] }
    | undefined;
  let result: FibV3ChartResult = { status: "Fib overlay cleared" };
  let stamp: string | undefined;

  if (clear) {
    cached.delete(wc);
    brokerMinutes.delete(wc);
  } else {
    const sessions = exportSettings(config);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const raw: unknown = await Promise.race([
      wc.executeJavaScript(
        "(" +
          exportFibCandles.toString() +
          ")(" +
          access +
          "," +
          chartWindow.toString() +
          "," +
          JSON.stringify(sessions) +
          "," +
          JSON.stringify(previous?.key === key ? previous.stamp : "") +
          ")",
      ),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(Error("Fib candle export timed out.")),
          5000,
        );
      }),
    ]).finally(() => clearTimeout(timer));
    if (raw && typeof raw === "object") {
      if ("moved" in raw) return;
      if ("unchanged" in raw && previous?.key === key) {
        observeClose(previous.result);
        return previous.result;
      }
    }
    const issue = z
      .object({ issue: z.string().max(150), view: seriesSchema.shape.view })
      .safeParse(raw);
    if (issue.success) {
      result = { status: issue.data.issue };
      plan = { view: issue.data.view, marks: [] };
    } else {
      const { view, bars, tick, stamp: exportStamp } = seriesSchema.parse(raw);
      const now = Math.floor(Date.now() / 1000),
        step = Number(view.resolution) * 60;
      const tape = normalizeAngelBars(
        bars,
        dayOpen(view.from) - (sessions.combo || sessions.combined ? 10 : 7) * 86400,
        now,
        step,
        "profile" in config ? "FibPulse Pro" : "Fib V3",
        true,
      );
      let scan:
        | ReturnType<typeof runFibPulse>
        | ReturnType<typeof runCombinedFib>
        | ReturnType<typeof runFibV3>;
      let status: string;
      if ("profile" in config) {
        scan =
          config.profile === "pulseCombined"
            ? runCombinedFib(tape, step, tick, config)
            : runFibPulse(tape, step, tick, config);
        status = scan.status;
      } else {
        scan = runFibV3(tape, step, tick, config);
        if (sessions.combo && scan.comboMinuteFallbacks) {
          // A session's first entry is independent of subsequent fill ordering.
          // Load the entire date so changed fills can also change later entries.
          const dates = [
            ...new Set(
              scan.trades.flatMap((trade) => [
                dayOpen(trade.time),
                ...(trade.exit ? [dayOpen(trade.exit.time)] : []),
              ]),
            ),
          ].sort((a, b) => a - b);
          const minutes = await readFibMinutes(
            wc,
            access,
            JSON.stringify([tab, live.url, live.version, view.symbol]),
            view.symbol,
            dates,
            now,
            scan.lastClose,
          );
          scan = runFibV3(tape, step, tick, config, undefined, minutes);
        }
        status = scan.comboWarmup
          ? "Scroll left to load 4 complete prior sessions for Combo 2."
          : !scan.openingSessions
            ? "Waiting for a complete opening range in the loaded candles."
            : config.fibAnchor === "Previous day" &&
                (config.fibRejection || config.fibMomentum) &&
                !scan.previousDayReady
              ? "Load the previous complete session for Fib rejection and momentum."
              : scan.trades.length
                ? scan.metrics.closed +
                  " closed" +
                  (scan.trades.at(-1)?.exit ? "" : " · 1 open")
                : "No confirmed CE/PE in loaded candles.";
        if (scan.comboMinuteFallbacks)
          status +=
            " · " + scan.comboMinuteFallbacks + " held bars used 5m fills";
      }
      const latest = scan.trades.at(-1);
      const closeInView = Number.isFinite(scan.lastClose)
        ? scan.lastClose
        : undefined;
      plan = {
        view,
        marks: fibV3Marks(
          scan.trades,
          view,
          scan.lastBar,
          step,
          tick,
          config.history,
          scan.ema,
          "profile" in config && "levels" in scan
            ? { config, levels: scan.levels }
            : undefined,
        ),
      };
      result = {
        status,
        symbol: view.symbol,
        resolution: view.resolution,
        lastClose: closeInView,
        tick,
        latest,
        recent: scan.trades.slice(-config.history).reverse(),
        skipped: "skipped" in scan ? scan.skipped : undefined,
        metrics: scan.metrics,
        events: scan.events,
      };
      stamp = exportStamp;
    }
  }

  const checked = await capture.verify();
  if (
    checked.wc !== wc ||
    checked.version !== live.version ||
    checked.url !== live.url ||
    checked.current.tab.id !== tab
  )
    throw Error("The chart changed. Retry the Fib overlay.");
  const apply = async (
    access: typeof chartAccess,
    sync: typeof syncLayer,
    plan?: {
      view: { symbol: string; resolution: string; from: number; to: number };
      marks: Mark[];
    },
  ) => {
    const { chart } = access();
    const view = plan?.view;
    if (view) {
      const current = chart.getVisibleRange?.();
      if (
        !current ||
        Math.floor(current.from) !== view.from ||
        Math.floor(Math.min(Math.ceil(current.to), Date.now() / 1000) / 60) !==
          Math.floor(view.to / 60)
      )
        return false;
    }
    return sync(
      "fib-v3",
      access,
      plan?.marks ?? [],
      view?.symbol ?? chart.symbol(),
      view?.resolution ?? chart.resolution?.() ?? "",
      view,
      false,
      true,
    );
  };
  const applied = await wc.executeJavaScript(
    "(" +
      apply.toString() +
      ")(" +
      access +
      "," +
      syncLayer.toString() +
      "," +
      (plan ? JSON.stringify(plan) : "undefined") +
      ")",
  );
  if (applied === false) return;
  // A timeframe warning clears the drawings. Returning to 5m within the
  // same cache interval must redraw them even when the bars are unchanged.
  if (!stamp || applied?.drawings) cached.delete(wc);
  else cached.set(wc, { key, stamp, result });
  if (applied?.drawings)
    result.status +=
      " · " + applied.drawings + " drawings could not be verified";
  observeClose(result);
  return result;
}
