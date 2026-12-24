import { z } from "zod";
import { drawOrbWeeks, orbProWeeklyTrades, summarizeOrbWeeks } from "../../shared/research/orb-weekly";
import {
  buildAutoFibMarks,
  fibConfluenceLabel,
  runAutoFibStrategy,
} from "../../shared/research/auto-fib";
import type { Capture } from "../capture/capture";
import {
  dayOpen,
  compareBars,
  type Candle,
} from "../../shared/chart-strategies";
import type { FlashInsight, FlashPick } from "../../shared/research/flash";
import {
  buildOrbProMarks,
  mergeFilterStats,
  runOrbProStrategy,
  summarizeOrbProBacktest,
  type OrbProConfig,
  type OrbProRangeInfo,
  type OrbProSignal,
  type OrbProSkippedSetup,
} from "../../shared/research/orb-pro";
import type { IndexScanner } from "../indices/scanner";
import { flashReference } from "./toolbar-backtest";
import { defaults } from "../../shared/research/config";
import { modules, type Signal } from "../../shared/research/engine";
import { cleanFlash, flashOrbChecks, isOrbMove } from "./flash-presentation";
import { identifyIndex, normalizeAngelBars } from "./angel-series";
import { chartAccess } from "./daily-levels";
import { syncLayer, chartWindow, type Mark } from "./five-minute-patterns";
import { bySession, toolbarRun } from "./viewport-history";
import { compactMarks } from "./chart-presentation";
import {
  orbReversal,
  settleSetup,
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
    // Keep the first history session whole even if the viewport starts at noon.
    from: Math.floor((view.from + 19800) / 86400) * 86400 + 13500 - 7 * 86400,
    // Earlier viewports can end before the historical exit candle.
    to: Math.max(view.to, Math.min(
      Math.floor(Date.now() / 1000),
      Math.floor((view.to + 19800) / 86400) * 86400 + 13500 + 22500,
    )),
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
  const volumeColumn = schema.findIndex(
    (c) => c.sourceType === "series" && c.plotTitle?.toLowerCase() === "volume",
  );
  const rows = data.map((row) => {
    const ohlc = columns.map((i) => row[i]);
    const volume = row[volumeColumn];
    if (typeof volume === "number" && Number.isFinite(volume) && volume >= 0)
      ohlc.push(volume);
    return ohlc;
  });
  if (stamp !== key(windowInfo(access))) return { moving: true };
  return { view, description, rows, stamp, ...size() };
}
const FLASH_MARK_LIMIT = 350;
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
      z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()])
        .rest(z.number().finite().nonnegative())
        .refine((row) => row.length <= 6, "Unexpected candle fields"),
    )
    .max(15000),
});
export function flashMarks(
  input: unknown,
  now: number,
  stopPoints: number,
  layers: readonly "orb"[] = ["orb"],
  clean = true,
  options: {
    confirmOrb?: boolean;
    autoFib?: boolean;
    orbPro?: OrbProConfig;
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
    rows.map(([time, open, high, low, close, volume]) => ({
      time,
      open,
      high,
      low,
      close,
      volume,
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
  };
  const api = bySession(options.reference ?? []);
  const paths: Mark[] = [];
  const orbChecks: OrbCheck[] = [];
  const orbEnabled = layers.includes("orb") && options.orbPro?.enabled &&
    (primary === 1 || primary === 5);
  const autoBacktest = orbEnabled && options.orbPro?.autoBacktest;
  const historyMarks: Mark[][] = [];
  let orbCount = 0;
  let hiddenSignals = 0;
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
      continue;
    }
    const series = options.reference ? reference : bars;
    if (inView) {
      insight.candles += series.filter((b) => b.time >= view.from).length;
      if (options.reference) insight.verified++;
    }
    if (
      !layers.includes("orb") ||
      orbEnabled ||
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
      confirmOrb: options.confirmOrb,
      draw: false,
      follow: false,
      layers: ["orb"],
      stopPoints,
    };
    const run = toolbarRun(series, start, request, index, undefined, orbChecks);
    // Show only the latest session's opening bands, starting once the
    // opening range is known. Retain the historical signal markers.
    const orb = run.zones.find((z) => z.name === "ORB");
    if (
      orb && start === dayOpen(latest.time)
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
    const sessionSignals = run.signals.filter(
      (signal) => signal.strategy === "15m ORB" || signal.strategy === orbReversal,
    );
    for (const s of sessionSignals) {
      const t = s.confirmed - step;
      if (t < view.from || t > view.to) continue;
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
        { ...run, zones: orb ? [orb] : [], signals: recent },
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
  if (orbEnabled && options.orbPro && !options.problem) {
    const activeDay = dayOpen(latest.time);
    const viewDayEnd = dayOpen(view.to) + 22500;
    const orbThrough = autoBacktest && now - 2 >= viewDayEnd
      ? Math.max(view.to, viewDayEnd)
      : view.to;
    const orbGroups: Candle[][] = [];
    let orbContext: Candle[] = [];
    let skipped = 0;
    for (const [day, session] of bySession(tape.filter((bar) => bar.time <= orbThrough))) {
      const last = session.at(-1)!;
      const finished = day + 22500 <= now - 2;
      const reference = api.get(day)?.filter((bar) => bar.time <= last.time) ?? [];
      const check = compareBars(session, reference);
      if (
        session.some((bar, i) => bar.time !== day + i * step) ||
        ((day < activeDay || (autoBacktest && finished)) && last.time + step !== day + 22500) ||
        (options.reference && (check.different || check.unmatched || check.referenceOnly))
      ) {
        if (autoBacktest && orbContext.length) orbGroups.push(orbContext);
        if (finished) skipped++;
        orbContext = [];
        continue;
      }
      orbContext.push(...(options.reference
        ? session.map((bar, i) =>
            bar.volume === reference[i]?.volume ? bar : { ...bar, volume: undefined },
          )
        : session));
    }
    if (orbContext.length) orbGroups.push(orbContext);
    const days: number[] = [];
    const missingPdl: number[] = [];
    const filters: Record<number, Record<string, number>> = {};
    const historySignals: OrbProSignal[] = [];
    const historySkipped: OrbProSkippedSetup[] = [];
    const historyRanges: OrbProRangeInfo[] = [];
    const visibleSignals: OrbProSignal[] = [];
    for (const group of orbGroups) {
      const result = runOrbProStrategy(group, step, { ...options.orbPro, rangeMinutes: 15 });
      for (const [day, session] of bySession(group)) {
        const last = session.at(-1)!;
        const complete = last.time + step === day + 22500;
        const current = day === activeDay;
        if (!current && !autoBacktest) continue;
        const signalsForDay = result.signals.filter((s) => s.day === day);
        const range = result.ranges.find((r) => r.day === day);
        const skippedSetups = result.skippedSetups.filter((setup) => setup.day === day);
        if (current) {
          insight.orbProSignals = signalsForDay;
          insight.orbProSkippedSetups = skippedSetups;
          insight.orbProVwap = result.vwapByTime.get(latest.time);
          insight.orbProRanges = range ? [range] : [];
          insight.orbProSummary = summarizeOrbProBacktest(
            signalsForDay, result.filterStatsByDay[day],
          );
        }
        if (autoBacktest && complete) {
          days.push(day);
          if (range?.pdl === undefined) missingPdl.push(day);
          filters[day] = result.filterStatsByDay[day] ?? {};
          historySignals.push(...signalsForDay);
          historySkipped.push(...skippedSetups);
          if (range) historyRanges.push(range);
        }
        if (last.time < view.from) continue;
        const dayMarks = buildOrbProMarks(
          session, result, view.from, view.to, options.orbPro.showKeyLevels, current,
        );
        if (current) paths.push(...dayMarks);
        else if (dayMarks.length) historyMarks.push(dayMarks);
        visibleSignals.push(...signalsForDay);
      }
    }
    if (autoBacktest) {
      const weeks = summarizeOrbWeeks(days, orbProWeeklyTrades(historySignals));
      if (options.orbPro.showWeeklyOnChart) paths.push(...drawOrbWeeks(weeks, visible));
      insight.orbAutoBacktest = {
        weeks,
        index, resolution: primary, source: options.reference ? "rest" : "chart",
        days, missingPdl, skipped, hiddenDays: 0, filters, signals: historySignals,
        skippedSetups: historySkipped, ranges: historyRanges,
        summary: summarizeOrbProBacktest(
          historySignals, mergeFilterStats(...Object.values(filters)),
        ),
      };
    }
    for (const s of visibleSignals) {
      if (s.entryBarTime < view.from || s.entryBarTime > view.to) continue;
      orbCount++;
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
  if (options.autoFib && !options.problem && (primary === 1 || primary === 5) && tape.length) {
    const activeDay = dayOpen(latest.time);
    const fibResult = runAutoFibStrategy(tape, activeDay, step);
    insight.autoFib = fibResult;
    if (fibResult.fib) {
      paths.push(
        ...buildAutoFibMarks(tape, fibResult, view.from, view.to, step),
      );
      if (insight.orbProSignals) {
        for (const s of insight.orbProSignals) {
          const hit = fibConfluenceLabel(s.entry, fibResult.fib);
          if (hit && !s.tags.includes(hit)) s.tags.push(hit);
        }
      }
    }
  }
  if (!insight.candles && !insight.problem)
    insight.problem = options.reference
      ? "No matching sessions. Check the timeframe and API history."
      : "Incomplete candles. Zoom out to the session open.";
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
  // Keep the newest sessions together. Old drawings can be restored by panning.
  let drawingNotice = "";
  const withHistory = (base: Mark[]) => {
    const available = base.length + historyMarks.reduce((count, day) => count + day.length, 0);
    if (available <= FLASH_MARK_LIMIT) return [...base, ...historyMarks.reverse().flat()];

    const isArrow = (mark: Mark) => mark.shape === "arrow_up" || mark.shape === "arrow_down";
    const orb = base.filter((mark) => mark.group === "orb");
    const other = base.filter((mark) => mark.group !== "orb");
    const kept = orb.slice(0, FLASH_MARK_LIMIT);
    hiddenSignals += orb.slice(FLASH_MARK_LIMIT).filter(isArrow).length;
    for (const dayMarks of historyMarks.reverse()) {
      if (kept.length + dayMarks.length <= FLASH_MARK_LIMIT) kept.push(...dayMarks);
      else if (insight.orbAutoBacktest) {
        insight.orbAutoBacktest.hiddenDays++;
        hiddenSignals += dayMarks.filter(isArrow).length;
      }
    }
    const remaining = FLASH_MARK_LIMIT - kept.length;
    const ordered = [...other.filter(isArrow), ...other.filter((mark) => !isArrow(mark))];
    hiddenSignals += ordered.slice(remaining).filter(isArrow).length;
    kept.push(...ordered.slice(0, remaining));
    drawingNotice = `${available - kept.length} drawings hidden at this zoom`;
    return kept;
  };
  if (clean) {
    const presentation = cleanFlash(
      visible,
      signals,
      step,
      width * zoom,
      height * zoom,
      insight.selected,
    );
    const combined = withHistory([...paths, ...presentation.marks]);
    return {
      view,
      insight,
      signals: signals.length + orbCount,
      ...presentation,
      shown: Math.max(0, presentation.shown + orbCount - hiddenSignals),
      detail: [confirmation.detail, presentation.detail, drawingNotice].filter(Boolean).join(" · "),
      marks: combined.map((m) =>
        m.shape === "text" ? { ...m, fontSize: Math.round(12 / zoom) } : m,
      ),
    };
  }
  // Collision filtering is for optional labels, never for setup candles.
  const compact = withHistory([...paths, ...compactMarks(marks, tape, step, view)]);
  return {
    view,
    insight,
    marks: compact.map((m) =>
      m.shape === "text" ? { ...m, fontSize: Math.round(11 / zoom) } : m,
    ),
    signals: signals.length + orbCount,
    shown: signals.length + orbCount - hiddenSignals,
    detail: [confirmation.detail, drawingNotice].filter(Boolean).join(" · "),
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
  layers?: "orb"[],
  clean = true,
  focus?: string,
  scanner?: Pick<IndexScanner, "researchHistory" | "flashSession">,
  confirmOrb = false,
  orbPro?: OrbProConfig,
  autoFib = false,
  fibOnly = false,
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
    clean,
    revision,
    confirmOrb,
    orbPro,
    autoFib,
    fibOnly,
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
    plan = flashMarks(raw, now, stop, layers, clean, {
      confirmOrb,
      orbPro,
      autoFib,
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
  // Keep Flash analysis and alerts running. Only its own structure layer
  // is hidden while the NIFTY 5m FibPulse risk/reward view is active.
  const hideFlash = fibOnly && clean && plan?.view.resolution === "5";
  const script =
    "(async(access,sync,plan)=>{const {chart}=access();const v=plan?.view;const r=chart.getVisibleRange?.();if(v&&(!r||Math.floor(r.from)!==v.from||Math.floor(Math.min(Math.ceil(r.to),Math.floor(Date.now()/1000))/60)!==Math.floor(v.to/60)))return false;return await sync('structure',access,plan?.marks??[],v?.symbol??chart.symbol(),v?.resolution??chart.resolution(),v,true,true);})";
  let missed = { drawings: 0, arrows: 0 };
  try {
    const applied = await wc.executeJavaScript(
      script +
        "(" +
        access +
        "," +
        syncLayer.toString() +
        "," +
        JSON.stringify(plan ? { view: plan.view, marks: hideFlash ? [] : plan.marks } : null) +
        ")",
    );
    if (applied === false) return;
    if (applied && typeof applied === "object") missed = applied;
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
      ? "15m ORB requires a 1m or 5m chart"
      : (clean
          ? Math.max(0, plan.shown - missed.arrows) + "/" + plan.signals + " signals"
          : plan.signals + " signals · " + (plan.marks.length - missed.drawings) + " objects") +
        (plan.detail ? " · " + plan.detail : "")) +
    (missed.drawings ? ` · ${missed.drawings} drawings could not be verified` : "");
  const display = {
    status: hideFlash ? "5m · FibPulse only · Detail shows Flash drawings" : status,
    insight: plan.insight,
  };
  if (stamp)
    lastDraw.set(wc, { key, stamp, until: Date.now() + 15000, display });
  return display;
}
