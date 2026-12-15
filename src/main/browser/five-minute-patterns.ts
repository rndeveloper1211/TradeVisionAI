import { priceNames, priceSignals, type PriceMode } from "./price-action";
import type { Capture } from "../capture/capture";
import { chartAccess } from "./daily-levels";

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
export function analyzeOpeningRanges(bars: readonly Bar[], now: number) {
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
    ranges.push(range);
  }
  return ranges;
}
export function analyzeOpeningRange(bars: readonly Bar[], now: number) {
  return analyzeOpeningRanges(bars, now).at(-1);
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
) {
  const view = windowInfo(access);
  const { chart, feed, symbol } = access();
  const start = (t: number) => Math.floor((t + 19800) / 86400) * 86400 + 13500;
  const from = start(view.from),
    to = Math.min(start(view.to) + 22500, Math.floor(Date.now() / 1000));
  const resolution = mode === "orb" ? "5" : view.resolution;
  if (to <= from) throw Error("No trading session in view.");
  if (to - from > 180 * 86400)
    throw Error("Zoom in to 180 days or less, then rescan.");
  const bars: Bar[] = [];
  if (chart.exportData && resolution === view.resolution) {
    try {
      const { schema, data } = await chart.exportData({
        includeTime: true,
        includeSeries: true,
        includedStudies: [],
        from,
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
      for (let cursor = from; cursor < to; cursor += 7 * 86400) {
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
  return { ...view, bars: bars.filter((b) => b.time >= from && b.time < to) };
}
type Mark = {
  shape: "rectangle" | "text" | "arrow_up" | "arrow_down" | "trend_line";
  points: { time: number; price: number }[];
  text: string;
  direction?: Direction;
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

// Runs inside the chart document. Reconcile only this symbol's temporary strategy layer.
async function syncLayer(
  layer: "fvg" | PriceMode,
  access: typeof chartAccess,
  marks: Mark[],
  symbol: string,
  resolution: string,
) {
  const { chart, fvg } = access();
  const check = () => {
    if (
      chart.symbol() !== symbol ||
      chart.resolution?.() !== resolution ||
      chart.chartType?.() !== 1
    )
      throw Error("Chart changed. Retry chart scan.");
  };
  check();
  const key = (m: Mark) =>
    JSON.stringify([resolution, m.shape, m.direction, m.points]);
  const wanted = new Set(marks.map(key));
  const existing = new Set<string>();
  const shapes = chart.getAllShapes();
  const ids = new Set(shapes.map((s) => s.id));
  for (const [id, record] of fvg) {
    if (record.layer !== layer) continue;
    if (!ids.has(id)) {
      fvg.delete(id);
      continue;
    }
    if (wanted.has(record.key)) {
      record.current = true;
      existing.add(record.key);
      chart.getShapeById(id).setProperties?.({ visible: true });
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
    const id =
      shape === "rectangle"
        ? await chart.createMultipointShape?.(points, {
            shape,
            text: "",
            disableSave: true,
            overrides: {
              color: up ? "#169579" : "#d45c65",
              backgroundColor: up
                ? "rgba(22,149,121,0.10)"
                : "rgba(212,92,101,0.10)",
              fillBackground: true,
              linewidth: 1,
              showLabel: false,
              extendRight: false,
              extendLeft: false,
            },
          })
        : shape === "arrow_up" || shape === "arrow_down"
          ? await chart.createShape(points[0]!, {
              shape,
              text: layer === "fvg" ? "" : mark.text,
              disableSave: true,
            })
          : undefined;
    if (!id) throw Error("Cannot draw FVG on this chart.");
    fvg.set(id, { layer, resolution, key: k, current: true });
    check();
    if (!chart.getShapeById(id).getPoints().length)
      throw Error("Cannot verify FVG drawing.");
  }
}

async function plotPatternMark(
  access: typeof chartAccess,
  mark: Mark,
  symbol: string,
  resolution: string,
) {
  const { chart } = access();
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
      : shape === "rectangle"
        ? undefined
        : await chart.createShape(points[0]!, {
            shape,
            text,
            disableSave: true,
          });
  if (!id || !matches(id))
    throw Error(`TradeOne could not verify the ${text} drawing.`);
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
      `(${exportCandles.toString()})(${access},${chartWindow.toString()},"${mode}")`,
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
  const bars = clean(raw.bars, now, mode === "orb" ? 300 : step);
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
    for (const s of signals.slice(-6)) {
      marks.push({
        shape: s.side === "Long" ? "arrow_up" : "arrow_down",
        points: [{ time: s.time - step, price: s.entry }],
        text: (mode === "bigbar" ? "BB " : "Sweep ") + s.side,
      });
    }
    const last = signals.at(-1);
    priceDetail = `${resolution}m ${label} · Simulation · ${signals.length} confirmed · ${last ? "Last " + events.at(-1) : "No setup"}`;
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
      const end = Math.min(
        time + step * 6,
        openingRangeStart(time) + 6300 - step,
        now,
      );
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
 try{await plot(access,mark,${JSON.stringify(symbol)},${JSON.stringify(resolution)});errors.push(null)}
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
  const detail =
    symbol +
    " · " +
    (priceDetail
      ? priceDetail
      : mode === "scalp"
        ? scalpDetail
        : mode === "orb"
          ? `15m ORB · ${openingRanges.length} sessions · ${count} entries${missing ? " · " + missing + " missing opening data" : ""}`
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
