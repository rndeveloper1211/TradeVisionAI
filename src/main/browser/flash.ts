import { z } from "zod";
import type { Capture } from "../capture/capture";
import {
  dayOpen,
  compareBars,
  type Candle,
} from "../../shared/chart-strategies";
import type { FlashInsight, FlashPick } from "../../shared/research/flash";
import { sessionAverages, trendLines } from "../../shared/research/big-bar";
import {
  buildBigBarEmaMarks,
  runBigBarEmaStrategy,
  summarizeBigBarEmaBacktest,
  type BigBarEmaConfig,
} from "../../shared/research/big-bar-ema";
import {
  buildOrbProMarks,
  runOrbProStrategy,
  summarizeOrbProBacktest,
  type OrbProConfig,
} from "../../shared/research/orb-pro";
import { bigBarMarker } from "./price-action";
import type { IndexScanner } from "../indices/scanner";
import { flashReference } from "./toolbar-backtest";
import { rankedStructure } from "../../shared/research/chart-structure";
import { defaults } from "../../shared/research/config";
import { modules, type Signal } from "../../shared/research/engine";
import { cleanFlash, flashOrbChecks, isOrbMove } from "./flash-presentation";
import { identifyIndex, normalizeAngelBars } from "./angel-series";
import { chartAccess } from "./daily-levels";
import { syncLayer, chartWindow, type Mark } from "./five-minute-patterns";
import { bySession, toolbarRun } from "./viewport-history";
import { compactMarks, zoneColor } from "./chart-presentation";
import {
  tradeStrategies,
  settleSetup,
  type BigBarCheck,
  type TradeLayer,
} from "../../shared/research/toolbar-backtest";
import { drawings } from "./research";
import { orbBandFraction, type OrbCheck } from "./orb-reversals";
import type { Request } from "../../shared/research/request";

// Runs in the selected broker page. Only export the chart series, never DOM
// text, session storage, account data, order controls or study output.
async function readFlash(
  access: typeof chartAccess,
  windowInfo: typeof chartWindow,
  previous?: string,
) {
  const { chart } = access();
  const view = windowInfo(access);
  const size = () => {
    const rect = [...document.querySelectorAll<HTMLIFrameElement>("iframe")]
      .find(
        (f) =>
          /^tradingview_/i.test(f.id) && f.getBoundingClientRect().width > 0,
      )
      ?.getBoundingClientRect();
    return {
      width: Math.round(rect?.width || 1100),
      height: Math.round(rect?.height || 440),
    };
  };
  const key = (v: typeof view) =>
    JSON.stringify([
      v.symbol,
      v.resolution,
      v.from,
      Math.floor(v.to / 60),
      size(),
      Math.floor((Date.now() / 1000 - 2) / 60),
    ]);
  const stamp = key(view);
  if (stamp === previous) return { unchanged: true };
  // Wait until a drag/zoom settles before exporting the full series.
  await new Promise((resolve) => setTimeout(resolve, 140));
  if (stamp !== key(windowInfo(access))) return { moving: true };
  if (
    !chart.exportData ||
    !chart.getVisibleRange ||
    !chart.createMultipointShape
  )
    throw Error("Native chart API unavailable");
  const description = chart.symbolExt?.()?.description ?? view.symbol;
  const { schema, data } = await chart.exportData({
    includeTime: true,
    includeSeries: true,
    includedStudies: [],
    from: view.from - 7 * 86400,
    to: view.to,
  });
  const columns = [
    schema.findIndex((c) => c.type === "time"),
    ...["open", "high", "low", "close"].map((k) =>
      schema.findIndex(
        (c) => c.sourceType === "series" && c.plotTitle?.toLowerCase() === k,
      ),
    ),
  ];
  if (columns.includes(-1) || data.length > 15000)
    throw Error("Unsupported candle export");
  const rows = data.map((row) => columns.map((i) => row[i]));
  if (stamp !== key(windowInfo(access))) return { moving: true };
  return { view, description, rows, stamp, ...size() };
}
const snapshot = z.object({
  width: z.number().positive().max(32768).default(1100),
  height: z.number().positive().max(32768).default(440),
  view: z.object({
    symbol: z.string().min(1).max(120),
    resolution: z.enum(["1", "5", "15", "30", "60"]),
    from: z.number().int().positive(),
    to: z.number().int().positive(),
  }),
  description: z.string().max(150),
  rows: z
    .array(
      z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()]),
    )
    .max(15000),
});
export function flashMarks(
  input: unknown,
  now: number,
  stopPoints: number,
  layers: TradeLayer[] = tradeStrategies.map(([key]) => key),
  structure = true,
  clean = true,
  options: {
    confirmOrb?: boolean;
    orbPro?: OrbProConfig;
    bigBarEma?: BigBarEmaConfig;
    reference?: Candle[];
    problem?: string;
    focus?: string;
    zoom?: number;
  } = {},
) {
  const { view, rows, description, width, height } = snapshot.parse(input);
  const index = identifyIndex(description);
  const primary = Number(view.resolution),
    step = primary * 60;
  const tape = normalizeAngelBars(
    rows.map(([time, open, high, low, close]) => ({
      time,
      open,
      high,
      low,
      close,
    })),
    dayOpen(view.from) - 7 * 86400,
    now,
    step,
    "INDmoney Flash",
    true,
  );
  const visible = tape.filter((b) => b.time >= view.from && b.time <= view.to);
  if (!visible.length) throw Error("No closed INDmoney candles in view.");
  const marks: Mark[] = [];
  const signals: Signal[] = [];
  const picks: FlashPick[] = [];
  const latest = visible.at(-1)!;
  const insight: FlashInsight = {
    index,
    resolution: primary,
    source: options.problem
      ? "unavailable"
      : options.reference
        ? "rest"
        : "chart",
    verified: 0,
    excluded: 0,
    problem: options.problem,
    candles: 0,
    last: latest.time,
    close: latest.close,
    picks,
    levels: [],
  };
  const api = bySession(options.reference ?? []);
  const paths: Mark[] = [];
  const orbChecks: OrbCheck[] = [];
  let context: Candle[] = [];
  for (const [start, bars] of bySession(
    tape.filter((b) => b.time <= view.to),
  )) {
    const inView = bars.at(-1)!.time >= view.from;
    const reference =
      api.get(start)?.filter((b) => b.time <= bars.at(-1)!.time) ?? [];
    const check = compareBars(bars, reference);
    if (
      bars.some((b, i) => b.time !== start + i * step) ||
      (start < dayOpen(latest.time) &&
        bars.at(-1)!.time + step < start + 22500) ||
      options.problem ||
      (options.reference &&
        (check.different || check.unmatched || check.referenceOnly))
    ) {
      if (inView) insight.excluded++;
      context = [];
      continue;
    }
    const series = options.reference ? reference : bars;
    if (inView) {
      insight.candles += series.filter((b) => b.time >= view.from).length;
      if (options.reference) insight.verified++;
    }
    context.push(...bars);
    if (
      !layers.length ||
      (primary !== 1 && primary !== 5) ||
      bars.at(-1)!.time < view.from
    )
      continue;
    const request: Request = {
      type: "research",
      mode: "INDmoney",
      indices: [index],
      selected: [modules[0]!.name],
      settings: { ...defaults, primary },
      toolbar: true,
      showHistory: true,
      precisionSweep: true,
      confirmOrb: options.confirmOrb,
      draw: false,
      follow: false,
      layers,
      stopPoints,
    };
    const checks: BigBarCheck[] = [];
    const run = toolbarRun(series, start, request, index, checks, orbChecks);
    // Show only the latest session's opening bands, starting once the
    // opening range is known. Retain the historical signal markers.
    const orb = run.zones.find((z) => z.name === "ORB");
    if (
      orb &&
      layers.includes("orb") &&
      !options.orbPro?.enabled &&
      start === dayOpen(latest.time)
    ) {
      const first = visible.find((b) => b.time >= start + 900);
      const band = (orb.high - orb.low) * orbBandFraction;
      if (first && first.time < latest.time && band > 0) {
        for (const [text, direction, low, high] of [
          ["ORB support", "bullish", orb.low, orb.low + band],
          ["ORB resistance", "bearish", orb.high - band, orb.high],
        ] as const) {
          paths.push({
            group: "orb",
            shape: "rectangle",
            text,
            direction,
            points: [
              { time: first.time, price: low },
              { time: latest.time, price: high },
            ],
          });
        }
      }
    }
    const averages = sessionAverages(series, step);
    const shown = averages.filter((v) => v.time >= view.from);
    if (start === dayOpen(latest.time)) {
      const at = averages.at(-1)!;
      if (Number.isFinite(at.sma9)) insight.sma9 = at.sma9;
      if (Number.isFinite(at.ema9)) insight.ema9 = at.ema9;
      if (Number.isFinite(at.ema15)) insight.ema15 = at.ema15;
      insight.volume = series.at(-1)?.volume;
    }
    if (layers.includes("bigbar") && !options.bigBarEma?.enabled) {
      for (const check of checks) {
        if (
          check.setup < view.from &&
          (!check.confirmed || check.confirmed - step < view.from)
        ) continue;
        insight.lastBigBar = check;
        if (check.status === "rejected" || check.setup < view.from) continue;
        const setup = series[(check.setup - start) / step]!;
        paths.push(bigBarMarker(setup, check));
      }
      for (const [k, text, color] of trendLines) {
        const points = shown
          .filter((v) => Number.isFinite(v[k]))
          .map((v) => ({ time: v.time, price: Number(v[k].toFixed(2)) }));
        for (let i = 0; i + 1 < points.length; i += 200)
          paths.push({
            group: "bigbar",
            shape: "path",
            text,
            color,
            points: points.slice(i, i + 201),
          });
      }
    }
    const sessionSignals = run.signals.filter((s) => {
      if (
        layers.includes("bigbar") &&
        options.bigBarEma?.enabled &&
        s.strategy === "Big Bar"
      )
        return false;
      if (
        layers.includes("orb") &&
        options.orbPro?.enabled &&
        (s.strategy === "15m ORB" || s.strategy === "15m ORB Reversal")
      )
        return false;
      return true;
    });
    for (const s of sessionSignals) {
      const t = s.confirmed - step;
      if (t < view.from || t > view.to) continue;
      const { sma9, ema9, ema15 } = averages[(t - start) / step]!;
      const result = settleSetup(s, series, step, series.at(-1)!.time + step);
      picks.push({
        id: s.strategy + "/" + s.confirmed,
        strategy: s.strategy,
        side: s.side,
        confirmed: s.confirmed,
        entry: s.entry,
        stop: s.stop,
        target: s.target,
        outcome: result.outcome,
        exit: result.exit,
        exitBar: result.barTime,
        points: result.points,
        sma9: Number.isFinite(sma9) ? sma9 : undefined,
        ema9: Number.isFinite(ema9) ? ema9 : undefined,
        ema15: Number.isFinite(ema15) ? ema15 : undefined,
      });
    }
    signals.push(
      ...sessionSignals.filter(
        (s) => s.confirmed - step >= view.from && s.confirmed - step <= view.to,
      ),
    );
    if (clean) continue;
    const isLast = start === dayOpen(latest.time);
    // Preserve the full history of signal arrows. Limit the more detailed
    // entry/stop/target annotations to recent setups on the last visible day.
    const recent = isLast
      ? sessionSignals.filter((s) => s.confirmed - step >= view.from).slice(-3)
      : [];
    if (isLast) {
      const detail = drawings(
        { ...run, signals: recent },
        request,
        false,
        view,
        false,
        true,
      );
      for (const mark of detail) {
        if (mark.shape === "arrow_up" || mark.shape === "arrow_down") continue;
        if (mark.shape === "path") continue;
        if (mark.points.some((p) => p.time < view.from || p.time > view.to))
          continue;
        marks.push(mark);
      }
    }
    for (const s of sessionSignals) {
      const time = s.confirmed - step;
      if (time < view.from || time > view.to) continue;
      marks.push({
        shape: s.side === 1 ? "arrow_up" : "arrow_down",
        text: s.strategy,
        hideText: recent.includes(s),
        color: s.side === 1 ? "#1565cf" : "#bd3158",
        points: [{ time, price: s.entry }],
      });
    }
  }
  if (
    layers.includes("bigbar") &&
    options.bigBarEma?.enabled &&
    (primary === 1 || primary === 5) &&
    context.length
  ) {
    const emaResult = runBigBarEmaStrategy(context, step, options.bigBarEma);
    const activeDay = dayOpen(latest.time);
    const emaMarks = buildBigBarEmaMarks(
      context,
      emaResult,
      view.from,
      view.to,
      step,
      options.bigBarEma,
    );
    paths.push(...emaMarks);
    const latestEmaF = emaResult.emaFast.at(-1);
    const latestEmaS = emaResult.emaSlow.at(-1);
    if (Number.isFinite(latestEmaF)) insight.ema9 = latestEmaF;
    if (Number.isFinite(latestEmaS)) insight.ema15 = latestEmaS;
    insight.bigBarEmaSignals = emaResult.signals.filter(
      (s) => s.day === activeDay || s.entryBarTime >= view.from,
    );
    insight.bigBarEmaSetups = emaResult.setups.filter(
      (s) => s.day === activeDay,
    );
    insight.bigBarEmaSummary = summarizeBigBarEmaBacktest(
      insight.bigBarEmaSignals,
    );
    for (const s of emaResult.signals) {
      if (s.entryBarTime < view.from || s.entryBarTime > view.to) continue;
      picks.push({
        id: s.id,
        strategy: "Big Bar",
        side: s.side,
        confirmed: s.confirmed,
        entry: s.entry,
        stop: s.stop,
        target: s.target,
        outcome: s.settlement.outcome,
        exit: s.settlement.exitPrice,
        exitBar: s.settlement.exitTime,
        points: s.settlement.points,
        ema9: s.emaFast,
        ema15: s.emaSlow,
      });
    }
  }
  if (
    layers.includes("orb") &&
    options.orbPro?.enabled &&
    (primary === 1 || primary === 5) &&
    context.length
  ) {
    const orbResult = runOrbProStrategy(context, step, options.orbPro);
    const activeDay = dayOpen(latest.time);
    paths.push(
      ...buildOrbProMarks(
        context,
        orbResult,
        view.from,
        view.to,
        step,
        options.orbPro.showKeyLevels,
      ),
    );
    insight.orbProSignals = orbResult.signals.filter(
      (s) => s.day === activeDay || s.entryBarTime >= view.from,
    );
    insight.orbProRanges = orbResult.ranges.filter(
      (r) => r.day === activeDay || r.to >= view.from,
    );
    insight.orbProSummary = summarizeOrbProBacktest(
      insight.orbProSignals,
      orbResult.filterStats,
    );
    for (const s of orbResult.signals) {
      if (s.entryBarTime < view.from || s.entryBarTime > view.to) continue;
      picks.push({
        id: s.id,
        strategy: s.strategy,
        side: s.side,
        confirmed: s.confirmed,
        entry: s.entry,
        stop: s.stop,
        target: s.target,
        outcome: s.settlement.outcome,
        exit: s.settlement.exitPrice,
        exitBar: s.settlement.exitTime,
        points: s.settlement.points,
        ema9: s.emaFast,
        ema15: s.emaSlow,
      });
    }
  }
  if (!insight.candles && !insight.problem)
    insight.problem = options.reference
      ? "No matching sessions. Check the timeframe and API history."
      : "Incomplete candles. Zoom out to the session open.";
  const zones = structure ? rankedStructure(context, primary) : [];
  insight.levels = zones.map(({ name, low, high }) => ({ name, low, high }));
  const lastClose = signals.at(-1)?.confirmed;
  const move = signals.find((s) => s.confirmed === lastClose && isOrbMove(s));
  insight.selected =
    picks.find((p) => p.id === options.focus)?.id ??
    (move ? move.strategy + "/" + move.confirmed : picks.at(-1)?.id);
  const zoom = Math.min(1.5, Math.max(0.4, options.zoom ?? 1));
  const confirmation =
    layers.includes("orb") && options.orbPro?.enabled
      ? { marks: [] as Mark[], detail: "" }
      : flashOrbChecks(orbChecks, visible, step, clean);
  paths.push(...confirmation.marks);
  if (clean) {
    const presentation = cleanFlash(
      visible,
      signals,
      zones,
      step,
      width * zoom,
      height * zoom,
      insight.selected,
    );
    return {
      view,
      insight,
      signals: signals.length,
      ...presentation,
      detail: [confirmation.detail, presentation.detail].filter(Boolean).join(" · "),
      marks: [...paths, ...presentation.marks].map((m) =>
        m.shape === "text" ? { ...m, fontSize: Math.round(12 / zoom) } : m,
      ),
    };
  }
  for (const zone of zones) {
    const first = visible.find((b) => b.time >= zone.from);
    if (!first || first.time >= zone.to) continue;
    const color = zoneColor(zone.name);
    marks.push(
      {
        shape: zone.high === zone.low ? "trend_line" : "rectangle",
        text: zone.name,
        group: "structure",
        direction: zone.side === 1 ? "bullish" : "bearish",
        color,
        points: [
          { time: first.time, price: zone.low },
          { time: zone.to, price: zone.high },
        ],
      },
      {
        shape: "text",
        group: "structure",
        text: zone.label?.replace(/ · Angel$/, " · Flash") ?? zone.name,
        color,
        points: [{ time: zone.to, price: zone.high }],
      },
    );
  }
  // Collision filtering is for optional labels, never for setup candles.
  const compact = [...paths, ...compactMarks(marks, tape, step, view)];
  if (compact.length > 350) throw Error("Zoom in to reduce drawings.");
  return {
    view,
    insight,
    marks: compact.map((m) =>
      m.shape === "text" ? { ...m, fontSize: Math.round(11 / zoom) } : m,
    ),
    signals: signals.length,
    shown: signals.length,
    detail: confirmation.detail,
  };
}

type Display = { status: string; insight?: FlashInsight };
const lastDraw = new WeakMap<
  object,
  { key: string; stamp: string; until: number; display: Display }
>();

// Serialized into the verified Flash chart. Leave candles, studies and
// drawings in place. Older widgets only expose overrides on the widget.
export function enableCandleWicks(
  access: (
    readOnly: boolean,
    flash: boolean,
  ) => {
    chart: Pick<
      ReturnType<typeof chartAccess>["chart"],
      "chartType" | "dataReady"
    >;
    applyOverrides?: ReturnType<typeof chartAccess>["applyOverrides"];
  },
) {
  const { chart, applyOverrides } = access(true, true);
  if (chart.chartType?.() !== 1 || chart.dataReady?.(() => {}) === false)
    return "not-ready";
  if (!applyOverrides) return "unsupported";
  applyOverrides({
    "mainSeriesProperties.candleStyle.drawWick": true,
    "mainSeriesProperties.candleStyle.wickUpColor": "#008576",
    "mainSeriesProperties.candleStyle.wickDownColor": "#d13a53",
  });
  return "applied";
}

export function flashWickZoom(zoom: number, displayScale: number) {
  return zoom * displayScale < 1 ? Math.max(1, zoom) : zoom;
}

export async function showFlashWicks(capture: Capture, tab: string) {
  const live = await capture.verify();
  if (live.source !== "ind-flash" || live.current.tab.id !== tab)
    throw Error("Select the original INDmoney Flash chart.");
  const result = await live.wc
    .executeJavaScript(
      "(" + enableCandleWicks.toString() + ")(" + chartAccess.toString() + ")",
    )
    .catch(() => undefined);
  const after = await capture.verify();
  if (
    after.wc !== live.wc ||
    after.version !== live.version ||
    after.url !== live.url
  )
    throw Error("Flash chart changed. Retry on the selected chart.");
  if (result === "not-ready") throw Error("Wait for regular candles to load.");
  lastDraw.delete(live.wc);
  return result === "applied";
}

export async function drawFlash(
  capture: Capture,
  tab: string,
  clear: boolean,
  stop: number,
  layers?: TradeLayer[],
  structure?: boolean,
  clean = true,
  focus?: string,
  scanner?: Pick<IndexScanner, "researchHistory" | "flashSession">,
  confirmOrb = false,
  bigBarEma?: BigBarEmaConfig,
  orbPro?: OrbProConfig,
): Promise<Display | undefined> {
  let current: Awaited<ReturnType<Capture["verify"]>> | undefined;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      current = await capture.verify();
      break;
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      if (/chart page is unavailable/i.test(msg) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      throw e;
    }
  }
  if (!current) throw lastErr instanceof Error ? lastErr : Error("The chart page is unavailable.");
  if (current.source !== "ind-flash" || current.current.tab.id !== tab)
    throw Error("Select the original INDmoney Flash chart.");
  const access = "(()=>(" + chartAccess.toString() + ")(false,true))";
  const wc = current.wc;
  const revision = scanner?.flashSession;
  const zoom = wc.getZoomFactor?.() ?? 1;
  const key = JSON.stringify([
    current.url,
    current.version,
    tab,
    stop,
    layers,
    structure,
    clean,
    revision,
    confirmOrb,
    orbPro,
    bigBarEma,
    focus,
    zoom,
  ]);
  const prior = lastDraw.get(wc);
  const previous =
    prior?.key === key && prior.until > Date.now() ? prior : undefined;
  let stamp = "";
  if (clear) lastDraw.delete(wc);
  let plan: ReturnType<typeof flashMarks> | undefined;
  if (!clear) {
    let raw: unknown;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      raw = await Promise.race([
        wc.executeJavaScript(
          "(" +
            readFlash.toString() +
            ")(" +
            access +
            "," +
            chartWindow.toString() +
            "," +
            JSON.stringify(previous?.stamp ?? "") +
            ")",
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Error()), 5000);
        }),
      ]);
    } catch {
      throw Error(
        "Flash native export unavailable. Select a regular candle chart or use IND Chart.",
      );
    } finally {
      clearTimeout(timer);
    }
    if (raw && typeof raw === "object") {
      if ("unchanged" in raw && previous) return previous.display;
      if ("moving" in raw) return;
      if (
        "stamp" in raw &&
        typeof raw.stamp === "string" &&
        raw.stamp.length < 512
      )
        stamp = raw.stamp;
    }
    const parsed = snapshot.safeParse(raw);
    if (!parsed.success)
      throw Error("Unsupported Flash export. Choose 1m, 5m, 15m, 30m or 1H.");
    const now = Math.floor(Date.now() / 1000);
    let reference: Candle[] | undefined, problem: string | undefined;
    if (scanner && revision !== undefined) {
      const { view, description } = parsed.data;
      const from = dayOpen(view.from),
        to = dayOpen(view.to) + 22500;
      if (to - from > 30 * 86400)
        problem = "Zoom in to 30 days for INDstocks verification.";
      else
        try {
          reference = await flashReference(
            scanner,
            description,
            Number(view.resolution),
            { from, to },
            now,
          );
        } catch (e) {
          const message = e instanceof Error ? e.message : "";
          problem = /401|403/.test(message)
            ? "INDstocks rejected the API token. Reconnect."
            : /429|backoff/i.test(message)
              ? "INDstocks rate limit. Waiting to retry."
              : "INDstocks history unavailable. Check token and index access.";
        }
      if (scanner.flashSession !== revision) return;
    }
    plan = flashMarks(raw, now, stop, layers, structure, clean, {
      confirmOrb,
      orbPro,
      bigBarEma,
      zoom,
      reference,
      problem,
      focus,
    });
  }
  const checked = await capture.verify();
  if (
    checked.wc !== wc ||
    checked.url !== current.url ||
    checked.source !== "ind-flash"
  )
    throw Error("Flash tab changed.");
  const script =
    "(async(access,sync,plan)=>{const {chart}=access();const v=plan?.view;const r=chart.getVisibleRange?.();if(v&&(!r||Math.floor(r.from)!==v.from||Math.floor(Math.min(Math.ceil(r.to),Math.floor(Date.now()/1000))/60)!==Math.floor(v.to/60)))return false;await sync('structure',access,plan?.marks??[],v?.symbol??chart.symbol(),v?.resolution??chart.resolution(),v,true);return true;})";
  try {
    const applied = await wc.executeJavaScript(
      script +
        "(" +
        access +
        "," +
        syncLayer.toString() +
        "," +
        JSON.stringify(plan ?? null) +
        ")",
    );
    if (applied === false) return;
  } catch {
    throw Error(
      "Flash drawing or coordinate verification failed. Check the selected chart.",
    );
  }
  if (!plan) return { status: "Flash drawings cleared" };
  const status =
    plan.view.resolution +
    "m · " +
    (Number(plan.view.resolution) > 5
      ? "S/R only · signals require 1m/5m"
      : (clean
          ? plan.shown + "/" + plan.signals + " signals"
          : plan.signals + " signals · " + plan.marks.length + " objects") +
        (plan.detail ? " · " + plan.detail : ""));
  const display = { status, insight: plan.insight };
  if (stamp)
    lastDraw.set(wc, { key, stamp, until: Date.now() + 15000, display });
  return display;
}
