import {
  bigBarCandles,
  priceNames,
  priceSignals,
  type PriceMode,
} from "./price-action";
import type { Capture } from "../capture/capture";
import { chartAccess } from "./daily-levels";
import type { ToolbarLayer } from "../../shared/research/request";
import { orbConfirmations, orbReversals, type OrbCheck, type OrbReversal } from "./orb-reversals";

export type Bar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};
type Direction = "bullish" | "bearish";
type Gap = {
  direction: Direction;
  low: number;
  high: number;
  from: number;
  formed: number;
};
type Pattern = { end?: number; gap: Gap; retest?: Bar; confirmation?: Bar };
export type OpeningRange = {
  reversals?: OrbReversal[];
  high: number;
  low: number;
  from: number;
  to: number;
  breakout?: {
    direction: Direction;
    time: number;
    entry: number;
    target10: number;
    target15: number;
  };
};

const interval = 300;
const session = (time: number) => Math.floor((time + 19_800) / 86_400);
const openingRangeStart = (time: number) =>
  session(time) * 86_400 - 19_800 + 9 * 3600 + 15 * 60;

// Some TradeOne reports include a flat 15:35 IST row outside the session.
// Keep other anomalies visible to the strict research validator.
export function withoutSettlement<T extends Bar>(rows: T[]) {
  return rows.filter(
    (b) =>
      !(
        b.time - openingRangeStart(b.time) === 380 * 60 &&
        b.open === b.high &&
        b.high === b.low &&
        b.low === b.close
      ),
  );
}

export function scalpLineEnd(time: number, step: number, now: number) {
  const limit = Math.min(
    time + step * 6,
    openingRangeStart(time) + 6300 - step,
    now,
  );
  return time + Math.floor((limit - time) / step) * step;
}

function clean(input: readonly Bar[], now: number, interval: number) {
  const completed = new Map<number, Bar>();
  const conflicting = new Set<number>();
  for (const bar of input) {
    if (
      !bar ||
      !Number.isSafeInteger(bar.time) ||
      bar.time <= 0 ||
      bar.time % 60 !== 0 ||
      bar.time + interval > now ||
      ![bar.open, bar.high, bar.low, bar.close].every(
        (price) => Number.isFinite(price) && price > 0,
      ) ||
      bar.high < Math.max(bar.open, bar.close) ||
      bar.low > Math.min(bar.open, bar.close)
    )
      continue;
    const prior = completed.get(bar.time);
    if (
      prior &&
      (prior.open !== bar.open ||
        prior.high !== bar.high ||
        prior.low !== bar.low ||
        prior.close !== bar.close)
    ) {
      conflicting.add(bar.time);
    }
    completed.set(bar.time, bar);
  }
  const ordered = [...completed.values()].sort((a, b) => a.time - b.time);

  return ordered.filter((bar) => !conflicting.has(bar.time));
}
export function analyzeOpeningRanges(bars: readonly Bar[], now: number, checks?: OrbCheck[]) {
  const sessions = new Map<number, Bar[]>();
  for (const bar of clean(bars, now, interval)) {
    const from = openingRangeStart(bar.time);
    if (bar.time < from || bar.time >= from + 375 * 60 || bar.time % interval)
      continue;
    const group = sessions.get(from) ?? [];
    group.push(bar);
    sessions.set(from, group);
  }
  const ranges: OpeningRange[] = [];
  for (const [from, group] of sessions) {
    const rangeBars = group.slice(0, 3);
    if (
      rangeBars.length !== 3 ||
      rangeBars.some((bar, i) => bar.time !== from + i * interval)
    )
      continue;
    const high = Math.max(...rangeBars.map((b) => b.high)),
      low = Math.min(...rangeBars.map((b) => b.low));
    const range: OpeningRange = { from, to: from + 900, high, low };
    for (let i = 3; i < group.length; i++) {
      const bar = group[i]!;
      if (bar.time !== from + i * interval) break;
      const sign = bar.close > high ? 1 : bar.close < low ? -1 : 0;
      if (!sign) continue;
      range.breakout = {
        direction: sign > 0 ? "bullish" : "bearish",
        time: bar.time,
        entry: bar.close,
        target10: bar.close + 10 * sign,
        target15: bar.close + 15 * sign,
      };
      break;
    }
    const attempts = checks ? orbConfirmations(range, group) : undefined;
    if (attempts) checks?.push(...attempts);
    const reversals = orbReversals(range, group, attempts);
    if (reversals.length) range.reversals = reversals;
    ranges.push(range);
  }
  return ranges;
}
export function analyzeOpeningRange(bars: readonly Bar[], now: number, checks?: OrbCheck[]) {
  return analyzeOpeningRanges(bars, now, checks).at(-1);
}

export function analyzeFiveMinuteBars(
  input: readonly Bar[],
  now: number,
  interval = 300,
) {
  const bars = clean(input, now, interval);
  const patterns: Pattern[] = [];
  const ends = new Map<number, number>();
  for (const b of bars) ends.set(session(b.time), b.time);
  let active: Pattern[] = [];
  let detected = 0;
  for (let index = 2; index < bars.length; index++) {
    const first = bars[index - 2]!,
      middle = bars[index - 1]!,
      last = bars[index]!;
    if (
      session(first.time) !== session(last.time) ||
      middle.time - first.time !== interval ||
      last.time - middle.time !== interval
    ) {
      for (const p of active) p.end = middle.time;
      active = [];
      continue;
    }
    active = active.filter((pattern) => {
      const { gap, retest } = pattern;
      const bullish = gap.direction === "bullish";
      if (bullish ? last.close <= gap.low : last.close >= gap.high) {
        pattern.end = last.time;
        return false;
      }
      if (
        retest &&
        !pattern.confirmation &&
        (bullish ? last.close > retest.high : last.close < retest.low)
      )
        pattern.confirmation = last;
      else if (
        !retest &&
        (bullish
          ? last.low <= gap.high && last.close > gap.high
          : last.high >= gap.low && last.close < gap.low)
      )
        pattern.retest = last;
      return true;
    });
    if (last.low > first.high && middle.close > middle.open)
      active.push({
        gap: {
          direction: "bullish",
          low: first.high,
          high: last.low,
          from: first.time,
          formed: last.time,
        },
      });
    else if (last.high < first.low && middle.close < middle.open)
      active.push({
        gap: {
          direction: "bearish",
          low: last.high,
          high: first.low,
          from: first.time,
          formed: last.time,
        },
      });
    else continue;
    patterns.push(active.at(-1)!);
    detected++;
  }
  const recent = active.slice(-4);
  const pattern =
    recent.filter((item) => item.confirmation).at(-1) ??
    recent.filter((item) => item.retest).at(-1) ??
    recent.at(-1);
  return {
    bars,
    pattern,
    patterns,
    ends,
    zones: recent.map((item) => item.gap),
    detected,
    activeCount: active.length,
  };
}

// Signal reference is the confirmation close. Only subsequent bars can hit a level.
export function morningScalps(
  input: readonly Bar[],
  now: number,
  step: number,
  stopPoints = 8,
) {
  if (step !== 60 && step !== 300)
    throw Error("Select 1m or 5m for Morning Scalp.");
  if (!Number.isFinite(stopPoints) || stopPoints <= 0)
    throw Error("Invalid stop distance.");
  const { bars, patterns } = analyzeFiveMinuteBars(input, now, step);
  const byTime = new Map(bars.map((b) => [b.time, b]));
  const taken = new Set<number>();
  const trades = [];
  for (const { gap, retest, confirmation: c } of patterns
    .filter((p) => p.confirmation)
    .sort((a, b) => a.confirmation!.time - b.confirmation!.time)) {
    if (!c || !retest) continue;
    const start = openingRangeStart(c.time),
      cutoff = start + 105 * 60;
    const time = c.time + step;
    if (
      taken.has(start) ||
      gap.from < start ||
      time <= start + 900 ||
      time >= cutoff ||
      c.time - retest.time > 3 * step ||
      retest.time - gap.formed > 8 * step
    )
      continue;
    const sign = gap.direction === "bullish" ? 1 : -1;
    if ((c.close - c.open) * sign < (c.high - c.low) * 0.5 || c.high === c.low)
      continue;
    const history = [];
    for (let t = start; t < time; t += step) {
      const bar = byTime.get(t);
      if (!bar) break;
      history.push(bar);
    }
    if (history.length * step !== time - start) continue;
    const opening = history.slice(0, 900 / step);
    const mid =
      (Math.max(...opening.map((b) => b.high)) +
        Math.min(...opening.map((b) => b.low))) /
      2;
    if ((c.close - mid) * sign <= 0) continue;
    taken.add(start);
    const entry = c.close;
    const price = (distance: number) =>
      Number((entry + distance * sign).toFixed(6));
    const stop = price(-stopPoints),
      t1 = price(10),
      t2 = price(15);
    const outcome = (target: number) => {
      for (let t = time; t < cutoff; t += step) {
        const b = byTime.get(t);
        if (!b) return t + step > now ? "pending" : "missing";
        const hit = sign > 0 ? b.high >= target : b.low <= target;
        const stopped = sign > 0 ? b.low <= stop : b.high >= stop;
        if (hit && stopped) return "ambiguous";
        if (stopped) return "stop";
        if (hit) return "hit";
      }
      return "expired";
    };
    trades.push({
      time,
      entry,
      stop,
      t1,
      t2,
      side: sign > 0 ? "Long" : "Short",
      first: outcome(t1),
      second: outcome(t2),
    });
  }
  return trades;
}

export type Strategy = "orb" | "fvg" | "scalp" | PriceMode;
export function chartWindow(access: typeof chartAccess) {
  const { chart, symbol } = access();
  const resolution = chart.resolution?.() ?? "";
  const view = chart.getVisibleRange?.();
  const now = Math.floor(Date.now() / 1000);
  const from = Math.floor(view?.from ?? now - 86400);
  const to = Math.min(now, Math.ceil(view?.to ?? now));
  if (
    !symbol ||
    !/^\d+$/.test(resolution) ||
    Number(resolution) < 1 ||
    Number(resolution) > 1440 ||
    chart.chartType?.() !== 1
  )
    throw Error("Select a regular intraday candle chart.");
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to)
    throw Error("Wait for the chart to load.");
  return { symbol, resolution, from, to };
}
async function exportCandles(
  access: typeof chartAccess,
  windowInfo: typeof chartWindow,
  mode: Strategy,
  plotEma?: typeof plotBigBarEma,
) {
  const view = windowInfo(access);
  const { chart, feed, symbol } = access();
  const missingEma = plotEma
    ? await plotEma(access, symbol, view.resolution).catch(() => [9, 15])
    : [];
  const start = (t: number) => Math.floor((t + 19800) / 86400) * 86400 + 13500;
  const from = start(view.from),
    to = Math.min(start(view.to) + 22500, Math.floor(Date.now() / 1000));
  const resolution = mode === "orb" ? "5" : view.resolution;
  if (to <= from) throw Error("No trading session in view.");
  if (to - from > 180 * 86400)
    throw Error("Zoom in to 180 days or less, then rescan.");
  const historyFrom = mode === "bigbar" ? from - 5 * 86400 : from;
  const bars: Bar[] = [];
  if (chart.exportData && resolution === view.resolution) {
    try {
      const { schema, data } = await chart.exportData({
        includeTime: true,
        includeSeries: true,
        includedStudies: [],
        from: historyFrom,
        to,
      });
      const indices = [
        schema.findIndex((f) => f.type === "time"),
        ...["open", "high", "low", "close"].map((name) =>
          schema.findIndex(
            (f) =>
              f.sourceType === "series" && f.plotTitle?.toLowerCase() === name,
          ),
        ),
      ];
      if (!indices.includes(-1))
        for (const row of data) {
          const [time, open, high, low, close] = indices.map((i) => row[i]!);
          bars.push({
            time: time!,
            open: open!,
            high: high!,
            low: low!,
            close: close!,
          });
        }
    } catch (error) {
      if (!feed?.getBars) throw error;
    }
  }
  // Request the full first session even when the viewport starts at noon.
  if (
    feed?.resolveSymbol &&
    feed.getBars &&
    (mode === "orb" || !bars.length || bars[0]!.time > from)
  ) {
    const rows: Bar[] = [];
    try {
      for (let cursor = historyFrom; cursor < to; cursor += 7 * 86400) {
        const end = Math.min(cursor + 7 * 86400, to);
        const batch = await new Promise<Bar[]>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(Error("TradeOne history timed out.")),
            15000,
          );
          const fail = () => {
            clearTimeout(timer);
            reject(Error("TradeOne history unavailable."));
          };
          feed.resolveSymbol(
            symbol,
            (info) => {
              try {
                feed.getBars(
                  info,
                  resolution,
                  {
                    from: cursor,
                    to: end,
                    countBack:
                      Math.ceil((end - cursor) / 86400) *
                      Math.ceil(375 / Number(resolution)),
                    firstDataRequest: false,
                  },
                  (data) => {
                    clearTimeout(timer);
                    resolve(
                      data
                        .map((b) => ({
                          time: b.time > 1e11 ? b.time / 1000 : b.time,
                          open: b.open!,
                          high: b.high,
                          low: b.low,
                          close: b.close,
                        }))
                        .filter((b) => b.time >= cursor && b.time < end),
                    );
                  },
                  fail,
                );
              } catch {
                fail();
              }
            },
            fail,
          );
        });
        rows.push(...batch);
      }
      const seen = new Set(bars.map((b) => b.time));
      for (const row of rows) if (!seen.has(row.time)) bars.push(row);
    } catch (error) {
      if (!bars.length) throw error;
    }
  }
  if (!bars.length)
    throw Error(
      mode === "orb"
        ? "No 5m history available. Open the 5m chart and retry."
        : "No candles for the selected timeframe.",
    );
  if (access().symbol !== symbol || chart.resolution?.() !== view.resolution)
    throw Error("Chart changed during history load.");
  return {
    ...view,
    missingEma,
    bars: bars.filter((b) => b.time >= historyFrom && b.time < to),
  };
}
export type Mark = {
  shape:
    | "rectangle"
    | "text"
    | "arrow_up"
    | "arrow_down"
    | "trend_line"
    | "path";
  points: { time: number; price: number }[];
  text: string;
  direction?: Direction;
  color?: string;
  hideText?: boolean;
  fontSize?: number;
  fillOpacity?: number;
  dashed?: boolean;
  extendRight?: boolean;
  group?: ToolbarLayer;
};

export function compactFvg(
  patterns: Pattern[],
  ends: Map<number, number>,
  step: number,
  from: number,
  to: number,
) {
  const marks: Mark[] = [];
  const selected: Pattern[] = [];
  const perDay = new Map<number, number>();
  for (const p of [...patterns].reverse()) {
    const { gap, confirmation, end } = p;
    const day = session(gap.from);
    if (
      gap.formed < from ||
      gap.formed > to ||
      (end && !confirmation && end < ends.get(day)!)
    )
      continue;
    if ((perDay.get(day) ?? 0) >= 3) continue;
    if (
      selected.some(
        ({ gap: g }) =>
          session(g.from) === day &&
          (Math.abs(g.formed - gap.formed) < step * 5 ||
            (gap.low < g.high && gap.high > g.low)),
      )
    )
      continue;
    selected.push(p);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    if (selected.length === 6) break;
  }
  const arrows = new Set<number>();
  for (const { gap, retest, confirmation, end } of selected) {
    const right = Math.min(
      gap.formed + step * 8,
      ends.get(session(gap.from))!,
      retest?.time ?? Infinity,
      end ?? Infinity,
    );
    marks.push({
      shape: "rectangle",
      direction: gap.direction,
      points: [
        { time: gap.from, price: gap.low },
        { time: right, price: gap.high },
      ],
      text: "TV AI " + gap.direction + " FVG " + step / 60 + "m",
    });
    if (
      confirmation &&
      confirmation.time <= to &&
      !arrows.has(confirmation.time)
    ) {
      arrows.add(confirmation.time);
      const up = gap.direction === "bullish";
      marks.push({
        shape: up ? "arrow_up" : "arrow_down",
        points: [
          {
            time: confirmation.time,
            price: up ? confirmation.low : confirmation.high,
          },
        ],
        text: "TV AI retest setup",
      });
    }
  }
  return marks;
}

// Serialized into the chart document. Native studies update on every price tick.
async function plotBigBarEma(
  access: typeof chartAccess,
  symbol: string,
  resolution: string,
) {
  const { chart, ema } = access();
  if (!chart.createStudy || !chart.getAllStudies || !chart.getStudyById)
    return [9, 15];
  const studies = chart.getAllStudies();
  for (const id of ema.owned.keys())
    if (!studies.some((s) => s.id === id)) ema.owned.delete(id);
  const lengthInput = (id: string) => {
    const inputs = chart.getStudyById!(id).getInputValues?.() ?? [];
    return (
      inputs.find((i) => i.id.toLowerCase() === "length") ??
      inputs.find((i) => i.id === "in_0")
    );
  };
  const failed: number[] = [];
  for (const length of [9, 15]) {
    if (chart.symbol() !== symbol || chart.resolution?.() !== resolution)
      throw Error("Chart changed. Retry chart scan.");
    let created: string | null = null;
    try {
      const existing = studies.find(({ id, name }) => {
        if (ema.owned.get(id) === length) return true;
        if (
          !/^(Moving Average Exponential|EMA)$/i.test(name) ||
          ema.owned.has(id)
        )
          return false;
        return (
          chart.getStudyById!(id).isVisible?.() !== false &&
          Number(lengthInput(id)?.value) === length
        );
      });
      if (existing && !ema.owned.has(existing.id)) continue;
      if (!existing) {
        const style = {
          "plot.color": length === 9 ? "#2563eb" : "#f97316",
          "plot.linewidth": 2,
        };
        try {
          created = await chart.createStudy(
            "Moving Average Exponential",
            true,
            false,
            { length },
            style,
          );
        } catch {
          // Older embedded chart versions accept positional inputs.
          created = await chart.createStudy(
            "Moving Average Exponential",
            true,
            false,
            [length],
            style,
          );
        }
        if (!created) throw Error("Indicator unavailable");
        ema.owned.set(created, length);
      }
      const id = existing?.id ?? created!;
      const study = chart.getStudyById(id);
      const input = lengthInput(id);
      if (input && Number(input.value) !== length) {
        if (!study.setInputValues) throw Error("Cannot configure EMA");
        await study.setInputValues([{ id: input.id, value: length }]);
        if (Number(lengthInput(id)?.value) !== length)
          throw Error("EMA period unavailable");
      }
      if (study.isVisible?.() !== ema.visible) study.setVisible(ema.visible);
    } catch {
      if (created && chart.removeEntity) {
        chart.removeEntity(created);
        ema.owned.delete(created);
      }
      failed.push(length);
    }
  }
  return failed;
}

function emaPaths(
  bars: Bar[],
  period: number,
  from: number,
  until: number,
  step: number,
): Mark[] {
  const points: Mark["points"] = [];
  let value = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    if (b.time + step > until) break;
    if (i < period) {
      value += b.close;
      if (i + 1 < period) continue;
      value /= period;
    } else value += ((b.close - value) * 2) / (period + 1);
    if (b.time >= from) points.push({ time: b.time, price: value });
  }
  const paths: Mark[] = [];
  for (let i = 0; i + 1 < points.length; i += 200)
    paths.push({
      shape: "path",
      points: points.slice(i, i + 201),
      text: "EMA " + period,
    });
  return paths;
}

// Runs inside the chart document. Reconcile only this symbol's temporary strategy layer.
export async function syncLayer(
  layer:
    | "fvg"
    | "research"
    | "history"
    | "backtest"
    | "smoke"
    | "structure"
    | "fib-v3"
    | PriceMode,
  access: typeof chartAccess,
  marks: Mark[],
  symbol: string,
  resolution: string,
  viewport?: { from: number; to: number },
  flash = false,
  keepVerifiedMarks = false,
) {
  const { chart, fvg } = access();
  const failed = { drawings: 0, arrows: 0 };
  const verifyGeometry =
    layer === "research" ||
    layer === "structure" ||
    layer === "history" ||
    layer === "backtest" ||
    layer === "smoke" ||
    layer === "fib-v3";
  const check = (checkView = true) => {
    if (
      chart.symbol() !== symbol ||
      chart.resolution?.() !== resolution ||
      chart.chartType?.() !== 1
    )
      throw Error("Chart changed. Retry chart scan.");
    if (checkView && viewport) {
      const current = chart.getVisibleRange?.();
      const day = (t: number) => Math.floor((t + 19800) / 86400);
      if (
        !current ||
        day(current.from) !== day(viewport.from) ||
        day(Math.min(current.to, Math.floor(Date.now() / 1000))) !==
          day(viewport.to)
      )
        throw Error("Chart viewport changed. Retry history.");
    }
  };
  check();
  if (verifyGeometry) {
    const registry = fvg as typeof fvg & {
      watch?: number;
      structureWatch?: number;
      historyWatch?: number;
      backtestWatch?: number;
      smokeWatch?: number;
      fibV3Watch?: number;
    };
    const timer =
      layer === "research"
        ? "watch"
        : layer === "history"
          ? "historyWatch"
          : layer === "backtest"
            ? "backtestWatch"
            : layer === "smoke"
              ? "smokeWatch"
              : layer === "fib-v3" ? "fibV3Watch" : "structureWatch";
    window.clearInterval(registry[timer]);
    if (marks.length) {
      registry[timer] = window.setInterval(() => {
        try {
          check(false);
          if (access().symbol === symbol) return;
        } catch {
          // A replaced chart frame may already have released its drawings.
        }
        window.clearInterval(registry[timer]);
        for (const [id, record] of registry) {
          if (record.layer !== layer) continue;
          try {
            chart.getShapeById(id).setProperties?.({ visible: false });
          } catch {
            // A symbol change may detach these IDs until the symbol returns.
          }
          record.current = false;
        }
      }, 500);
    }
  }
  const key = (m: Mark) =>
    JSON.stringify([
      resolution,
      m.shape,
      m.direction,
      m.color,
      m.hideText,
      m.fontSize,
      m.fillOpacity,
      m.dashed,
      m.extendRight,
      m.group,
      m.points,
      m.shape === "path" || verifyGeometry ? m.text : undefined,
    ]);
  const aligned = (id: string, mark: Mark) => {
    const actual = chart.getShapeById(id).getPoints();
    return (
      actual.length === mark.points.length &&
      mark.points.every(
        (point, i) =>
          point.time === actual[i]?.time &&
          Number.isFinite(actual[i]?.price) &&
          Math.abs(point.price - actual[i]!.price) <= 0.005,
      )
    );
  };
  const wanted = new Map(marks.map((mark) => [key(mark), mark]));
  const existing = new Set<string>();
  const shapes = chart.getAllShapes();
  const ids = new Set(shapes.map((s) => s.id));
  for (const [id, record] of fvg) {
    if (record.layer !== layer) continue;
    if (!ids.has(id)) {
      fvg.delete(id);
      continue;
    }
    const mark = wanted.get(record.key);
    if (
      mark &&
      !existing.has(record.key) &&
      (!verifyGeometry || aligned(id, mark))
    ) {
      if (!flash || !record.current)
        chart.getShapeById(id).setProperties?.({ visible: true });
      record.current = true;
      existing.add(record.key);
    } else if (chart.removeEntity) {
      chart.removeEntity(id);
      ids.delete(id);
      fvg.delete(id);
    } else {
      record.current = false;
      chart.getShapeById(id).setProperties?.({ visible: false });
    }
  }
  for (const { id } of shapes) {
    if (layer !== "fvg" || !ids.has(id) || fvg.has(id)) continue;
    const drawing = chart.getShapeById(id);
    const text = drawing.getProperties?.()?.text ?? "";
    if (
      /^TV AI (?:(?:bullish|bearish) FVG(?: \d+m)?|FVG retest|retest setup)$/.test(
        text,
      )
    )
      drawing.setProperties?.({ visible: false });
  }
  for (const mark of marks) {
    check();
    const k = key(mark);
    if (existing.has(k)) continue;
    const { points, shape, direction } = mark;
    const up = direction === "bullish";
    let id: string | undefined;
    try {
      id =
        shape === "path" || (shape === "trend_line" && verifyGeometry)
          ? await chart.createMultipointShape?.(points, {
              shape,
              text: "",
              disableSave: true,
              overrides: {
                linecolor:
                  mark.color ??
                  (mark.text === "EMA 9" || mark.text === "Fast EMA"
                    ? "#2563eb"
                    : shape === "trend_line"
                      ? "#9673cb"
                      : "#f97316"),
                linewidth: flash ? 1 : 2,
                linestyle: mark.dashed ? 2 : 0,
                extendRight: Boolean(mark.extendRight),
                showLabel: false,
              },
            })
          : shape === "rectangle"
            ? await chart.createMultipointShape?.(points, {
                shape,
                text: "",
                disableSave: true,
                overrides: {
                  color: mark.color ?? (up ? "#169579" : "#d45c65"),
                  backgroundColor: mark.color
                    ? "rgba(" +
                      [1, 3, 5]
                        .map((i) => parseInt(mark.color!.slice(i, i + 2), 16))
                        .join(",") +
                      (mark.fillOpacity !== undefined
                        ? "," + mark.fillOpacity + ")"
                        : flash ? ",0.055)" : ",0.10)")
                    : up
                      ? "rgba(22,149,121,0.10)"
                      : "rgba(212,92,101,0.10)",
                  fillBackground: true,
                  linewidth: 1,
                  showLabel: false,
                  extendRight: false,
                  extendLeft: false,
                },
              })
            : shape === "text"
              ? await chart.createShape(points[0]!, {
                  shape,
                  text: mark.text,
                  disableSave: true,
                  overrides: {
                    color: mark.color ?? "#c47c12",
                      fontsize: mark.fontSize ?? 10,
                    bold: true,
                  },
                })
              : shape === "arrow_up" || shape === "arrow_down"
                ? await chart.createShape(points[0]!, {
                    shape,
                    text: layer === "fvg" || mark.hideText ? "" : mark.text,
                    disableSave: true,
                    ...(mark.color ? { overrides: { color: mark.color } } : {}),
                  })
                : undefined;
    } catch (error) {
      if (!keepVerifiedMarks) throw error;
    }
    if (!id) {
      if (!keepVerifiedMarks) throw Error("Cannot draw " + layer + " on this chart.");
      failed.drawings++;
      if (shape === "arrow_up" || shape === "arrow_down") failed.arrows++;
      continue;
    }
    fvg.set(id, {
      layer,
      group: mark.group,
      resolution,
      key: k,
      current: true,
    });
    check();
    try {
      const actual = chart.getShapeById(id).getPoints();
      if (!actual.length) throw Error("Cannot verify " + layer + " drawing.");
      if (verifyGeometry && !aligned(id, mark))
        throw Error("Chart drawing coordinates do not match the reference.");
    } catch (error) {
      fvg.get(id)!.key = "misaligned";
      if (chart.removeEntity) {
        chart.removeEntity(id);
        fvg.delete(id);
      } else {
        chart.getShapeById(id).setProperties?.({ visible: false });
      }
      if (!keepVerifiedMarks) throw error;
      failed.drawings++;
      if (shape === "arrow_up" || shape === "arrow_down") failed.arrows++;
      continue;
    }
    existing.add(k);
  }
  return failed;
}

async function plotPatternMark(
  access: typeof chartAccess,
  mark: Mark,
  symbol: string,
  resolution: string,
  group: "orb" | "scalp",
) {
  const { chart, fvg } = access();
  if (
    chart.symbol() !== symbol ||
    chart.resolution?.() !== resolution ||
    chart.chartType?.() !== 1
  )
    throw Error("The active chart changed. Retry the pattern scan.");
  const matches = (id: string, existing = false) => {
    const points = chart.getShapeById(id).getPoints();
    const samePrice = (a: number, b: number) => Math.abs(a - b) < 0.001;
    if (existing && points.length === 2 && mark.shape === "trend_line") {
      const drawing = chart.getShapeById(id);
      if (
        drawing.getProperties?.()?.text === mark.text &&
        points[0]?.time === mark.points[0]?.time &&
        points.every((p, i) => samePrice(p.price, mark.points[i]!.price))
      ) {
        if (points[1]?.time !== mark.points[1]?.time)
          drawing.setPoints?.(mark.points);
        return true;
      }
    }
    return (
      points.length === mark.points.length &&
      mark.points.every((point) =>
        points.some(
          (plotted) =>
            plotted.time === point.time &&
            samePrice(plotted.price, point.price),
        ),
      )
    );
  };
  if (
    chart
      .getAllShapes()
      .some((shape) => shape.name === mark.shape && matches(shape.id, true))
  )
    return;
  const { shape, points, text } = mark;
  const id =
    shape === "trend_line"
      ? await chart.createMultipointShape?.(points, {
          shape,
          text,
          disableSave: true,
          overrides: {
            extendLeft: false,
            extendRight: false,
            linecolor: text.endsWith(" SL")
              ? "#dc4757"
              : text.includes("Target")
                ? "#a17b22"
                : "#347ee9",
            linewidth: 1,
            showLabel: false,
          },
        })
      : shape === "rectangle" || shape === "path"
        ? undefined
        : await chart.createShape(points[0]!, {
            shape,
            text,
            disableSave: true,
          });
  if (!id || !matches(id))
    throw Error(`TradeOne could not verify the ${text} drawing.`);
  fvg.set(id, {
    layer: group,
    resolution,
    key: JSON.stringify(mark),
    current: true,
  });
}

export async function scanFiveMinute(
  capture: Capture,
  mode: Strategy,
  stopPoints = 8,
) {
  const first = await capture.verify();
  if (first.source !== "angel-one")
    throw Error("Open an Angel One TradeOne chart.");
  const access = chartAccess.toString();
  const raw: Awaited<ReturnType<typeof exportCandles>> =
    await first.wc.executeJavaScript(
      `(${exportCandles.toString()})(${access},${chartWindow.toString()},"${mode}",${mode === "bigbar" ? plotBigBarEma.toString() : "undefined"})`,
    );
  if (
    !raw ||
    !Array.isArray(raw.bars) ||
    raw.bars.length > 100000 ||
    typeof raw.symbol !== "string" ||
    raw.symbol.length > 150 ||
    !/^\d{1,4}$/.test(raw.resolution) ||
    !Number(raw.resolution)
  )
    throw Error("Invalid chart data.");
  const { symbol, resolution } = raw;
  const now = Math.floor(Date.now() / 1000);
  const step = Number(resolution) * 60;
  const bars = withoutSettlement(
    clean(raw.bars, now, mode === "orb" ? 300 : step),
  );
  if (!bars.length) throw Error("No completed candles available.");
  const openingRanges = mode === "orb" ? analyzeOpeningRanges(bars, now) : [];
  const days = new Set(bars.map((b) => session(b.time)));
  const missing = days.size - openingRanges.length;
  const marks: Mark[] = [];
  const events: string[] = [];
  let priceDetail = "";
  if (mode === "bigbar" || mode === "sweep") {
    const label = priceNames[mode];
    const until = Math.min(now, raw.to);
    const signals = priceSignals(mode, bars, step, until, stopPoints).filter(
      (s) => s.time - step >= raw.from,
    );
    const format = (t: number) =>
      new Date((t + 19800) * 1000).toISOString().slice(0, 16).replace("T", " ");
    events.push(
      "Simulation · confirmation close reference · no fills, fees or slippage",
    );
    for (const s of signals) {
      events.push(
        `${format(s.time)} IST · ${s.side} ${s.entry} · SL ${s.stop} · T1 ${s.t1} (${s.first}) · T2 ${s.t2} (${s.second})`,
      );
    }
    let sizeDetail = "";
    if (mode === "bigbar") {
      const candles = bigBarCandles(bars, step, raw.from, until);
      sizeDetail = candles.length + " large candles · ";
      events.unshift(
        "BB = size only · range ≥ 1.8× previous 10 median · body ≥ 70% · arrows require breakout and next close",
      );
      for (const b of candles) {
        const offset = (b.high - b.low) * 0.08;
        marks.push({
          shape: "text",
          text: "BB",
          points: [
            {
              time: b.time,
              price:
                b.close > b.open
                  ? Math.max(b.low - offset, b.low * 0.99)
                  : b.high + offset,
            },
          ],
        });
      }
    }
    for (const s of mode === "bigbar" ? signals : signals.slice(-6)) {
      marks.push({
        shape: s.side === "Long" ? "arrow_up" : "arrow_down",
        points: [{ time: s.time - step, price: s.entry }],
        text: (mode === "bigbar" ? "BB " : "Sweep ") + s.side,
      });
    }
    const last = signals.at(-1);
    if (mode === "bigbar" && marks.length > 300) {
      marks.sort((a, b) => a.points[0]!.time - b.points[0]!.time);
      marks.splice(0, marks.length - 300);
      sizeDetail += "Latest 300 marks shown · zoom in for earlier bars · ";
    }
    priceDetail = `${resolution}m ${label} · ${sizeDetail}Simulation · ${signals.length} confirmed · ${last ? "Last " + events.at(-1) : "No confirmed setup"}`;
  }
  let scalpDetail = "";
  if (mode === "scalp") {
    const trades = morningScalps(bars, now, step, stopPoints);
    for (const trade of trades) {
      const { time, entry, stop, t1, t2, first, second, side } = trade;
      const stamp = new Date((time + 19800) * 1000)
        .toISOString()
        .slice(0, 16)
        .replace("T", " ");
      events.push(
        `${stamp} IST · ${side} ${entry} · SL ${stop} · T1 ${t1} (${first}) · T2 ${t2} (${second})`,
      );
      marks.push({
        shape: side === "Long" ? "arrow_up" : "arrow_down",
        points: [{ time: time - step, price: entry }],
        text: "TV AI Scalp " + resolution + "m " + side,
      });
      const end = scalpLineEnd(time, step, now);
      for (const [price, name] of [
        [stop, "SL"],
        [t1, "Target 10"],
        [t2, "Target 15"],
      ] as const)
        if (end > time - step)
          marks.push({
            shape: "trend_line",
            text: "TV AI Scalp " + resolution + "m " + name,
            points: [
              { time: time - step, price },
              { time: end, price },
            ],
          });
    }
    const latest = trades.at(-1);
    const summary =
      latest && session(latest.time) === session(bars.at(-1)!.time)
        ? events.at(-1)
        : "No confirmed setup in latest session";
    scalpDetail =
      resolution +
      "m Morning Scalp · " +
      trades.length +
      " setups · T1 hits " +
      trades.filter((t) => t.first === "hit").length +
      " · T2 hits " +
      trades.filter((t) => t.second === "hit").length +
      " · " +
      summary;
    events.unshift(
      "09:30–11:00 IST · confirmation close reference · stop " +
        stopPoints +
        " points · independent 10/15 point outcomes · no fees or slippage",
    );
  }

  for (const range of openingRanges) {
    const { from, high, low, breakout } = range;
    const snap = (t: number) => from + Math.floor((t - from) / step) * step;
    const end = snap(Math.min(from + 22499, now));
    const line = (start: number, price: number, label: string) => {
      if (start >= end) return;
      marks.push({
        shape: "trend_line",
        text: "TV AI ORB " + label,
        points: [
          { time: start, price },
          { time: end, price },
        ],
      });
    };
    if (breakout) {
      const time = snap(breakout.time);
      marks.push({
        shape: breakout.direction === "bullish" ? "arrow_up" : "arrow_down",
        points: [{ time, price: breakout.entry }],
        text:
          "TV AI ORB " + breakout.direction + " " + breakout.entry.toFixed(2),
      });
      line(time, breakout.target10, "Target 10");
      line(time, breakout.target15, "Target 15");
    }
    for (const r of range.reversals ?? []) {
      const label = r.side === 1 ? "Support long" : "Resistance short";
      const text = label + " · " + r.pattern + " · Entry " + r.entry.toFixed(2) +
        " · SL " + r.stop.toFixed(2) + " · Target " + r.target.toFixed(2);
      marks.push({
        shape: r.side === 1 ? "arrow_up" : "arrow_down",
        points: [{ time: snap(r.time), price: r.entry }],
        text: "TV AI ORB " + text,
      });
      const close = new Date((r.time + 300 + 19800) * 1000).toISOString();
      events.push(close.slice(0, 16) + " IST · ORB reversal · " + text);
    }
    line(from, high, "High");
    line(from, low, "Low");
  }
  if (mode === "fvg") {
    const { patterns, ends } = analyzeFiveMinuteBars(bars, now, step);
    marks.push(...compactFvg(patterns, ends, step, raw.from, raw.to));
    for (const { gap } of patterns) {
      events.push(
        `${gap.direction} FVG ${gap.low}–${gap.high} · ${new Date((gap.formed + 19800) * 1000).toISOString().slice(0, 16)} IST`,
      );
    }
  }
  const markings: string[] = [];
  let plotError: string | undefined;
  if (mode === "fvg" || mode === "bigbar" || mode === "sweep") {
    const live = await capture.verify();
    if (
      first.current !== live.current ||
      first.version !== live.version ||
      first.proof.stamp !== live.proof.stamp
    )
      throw Error("Chart changed. Retry chart scan.");
    if (mode === "bigbar") {
      const missing = [9, 15].filter(
        (n) => Array.isArray(raw.missingEma) && raw.missingEma.includes(n),
      );
      const pending: number[] = [];
      for (const period of missing) {
        const paths = emaPaths(
          bars,
          period,
          raw.from,
          Math.min(now, raw.to),
          step,
        );
        if (!paths.length) pending.push(period);
        marks.push(...paths);
      }
      const ema = pending.length
        ? "Need more candles for EMA " + pending.join("/")
        : missing.length
          ? "EMA 9/15 (closed bars)"
          : "EMA 9/15";
      priceDetail = ema + " · " + priceDetail;
    }
    await live.wc.executeJavaScript(
      `(${syncLayer.toString()})("${mode}",${access},${JSON.stringify(marks)},${JSON.stringify(symbol)},${JSON.stringify(resolution)})`,
    );
    markings.push(...marks.map((mark) => mark.text));
  } else
    for (let i = 0; i < marks.length; i += 20) {
      const batch = marks.slice(i, i + 20);
      try {
        const live = await capture.verify();
        if (
          first.current !== live.current ||
          first.version !== live.version ||
          first.proof.stamp !== live.proof.stamp
        )
          throw Error("Chart changed. Retry scan.");
        const errors: unknown = await live.wc.executeJavaScript(`(async()=>{
 const plot=${plotPatternMark.toString()}
 const access=${access}
 const errors=[]
 for(const mark of ${JSON.stringify(batch)}){
 try{await plot(access,mark,${JSON.stringify(symbol)},${JSON.stringify(resolution)},${JSON.stringify(mode)});errors.push(null)}
 catch(e){errors.push(String(e).slice(0,160))}
 }
 return errors
 })()`);
        if (!Array.isArray(errors) || errors.length !== batch.length)
          throw Error("Missing chart confirmation.");
        for (const [j, mark] of batch.entries()) {
          if (errors[j] === null) markings.push(mark.text);
          else plotError ??= String(errors[j]);
        }
      } catch (error) {
        plotError = error instanceof Error ? error.message : String(error);
        break;
      }
    }
  const count = openingRanges.filter((r) => r.breakout).length;
  const reversals = openingRanges.reduce((n, r) => n + (r.reversals?.length ?? 0), 0);
  const detail =
    symbol +
    " · " +
    (priceDetail
      ? priceDetail
      : mode === "scalp"
        ? scalpDetail
        : mode === "orb"
          ? `15m ORB · ${openingRanges.length} sessions · ${count + reversals} entries · ${reversals} reversals${missing ? " · " + missing + " missing opening data" : ""}`
          : `${resolution}m FVG · ${marks.filter((m) => m.shape === "rectangle").length} shown · ${events.length} detected`) +
    (plotError ? " · drawing incomplete: " + plotError : "");
  return {
    mode,
    symbol,
    resolution,
    bars,
    openingRanges,
    events,
    markings,
    plotError,
    detail,
  };
}
