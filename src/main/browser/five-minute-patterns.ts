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
type Pattern = { gap: Gap; retest?: Bar; confirmation?: Bar };

const interval = 300;
const session = (time: number) => Math.floor((time + 19_800) / 86_400);

export function analyzeFiveMinuteBars(input: readonly Bar[], now: number) {
  const completed = new Map<number, Bar>();
  const conflicting = new Set<number>();
  for (const bar of input) {
    if (
      !bar ||
      !Number.isSafeInteger(bar.time) ||
      bar.time < now - 14 * 86_400 ||
      bar.time % interval !== 0 ||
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
  const latest = ordered.at(-1);
  if (!latest)
    throw Error("No completed NIFTY 5-minute candles are available.");
  const bars = ordered.filter(
    (bar) =>
      session(bar.time) === session(latest.time) && !conflicting.has(bar.time),
  );
  if (bars.length < 3)
    throw Error(
      "At least three completed 5-minute candles are needed in the same session.",
    );

  let active: Pattern[] = [];
  let detected = 0;
  for (let index = 2; index < bars.length; index++) {
    const first = bars[index - 2]!,
      middle = bars[index - 1]!,
      last = bars[index]!;
    if (
      middle.time - first.time !== interval ||
      last.time - middle.time !== interval
    ) {
      active = [];
      continue;
    }
    active = active.filter((pattern) => {
      const { gap, retest } = pattern;
      const bullish = gap.direction === "bullish";
      if (bullish ? last.close <= gap.low : last.close >= gap.high)
        return false;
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
    zones: recent.map((item) => item.gap),
    detected,
    activeCount: active.length,
  };
}

async function exportCandles(access: typeof chartAccess) {
  const { chart } = access();
  if (!chart.resolution || !chart.exportData || chart.chartType?.() !== 1)
    throw Error(
      "Use the regular Candles chart on Angel One to scan 5-minute patterns.",
    );
  if (
    chart.resolution() !== "5" &&
    (!chart.setResolution || !(await chart.setResolution("5")))
  )
    throw Error("TradeOne could not switch the NIFTY chart to 5 minutes.");
  if (chart.resolution() !== "5")
    throw Error("The NIFTY chart is not on 5 minutes.");
  const to = Math.floor(Date.now() / 1000);
  const { schema, data } = await chart.exportData({
    includeTime: true,
    includeSeries: true,
    includedStudies: [],
    from: to - 14 * 86_400,
    to,
  });
  const names = ["open", "high", "low", "close"] as const;
  const indices = [
    schema.findIndex((field) => field.type === "time"),
    ...names.map((name) =>
      schema.findIndex(
        (field) =>
          field.sourceType === "series" &&
          field.plotTitle?.toLowerCase() === name,
      ),
    ),
  ];
  if (indices.some((index) => index < 0) || data.length > 1500)
    throw Error("TradeOne did not return a recognized NIFTY candle export.");
  return data.map((row) => {
    const [time, open, high, low, close] = indices.map((index) => row[index]!);
    return { time, open, high, low, close };
  });
}

type Mark = {
  shape: "rectangle" | "text" | "arrow_up" | "arrow_down";
  points: { time: number; price: number }[];
  text: string;
  direction?: Direction;
};

async function plotPatternMark(access: typeof chartAccess, mark: Mark) {
  const { chart } = access();
  if (chart.resolution?.() !== "5" || chart.chartType?.() !== 1)
    throw Error("The NIFTY 5-minute chart changed. Retry the pattern scan.");
  const matches = (id: string, existing = false) => {
    const points = chart.getShapeById(id).getPoints();
    const samePrice = (a: number, b: number) => Math.abs(a - b) < 0.001;
    if (existing && mark.shape === "rectangle" && points.length === 2) {
      const [anchor, edge] = mark.points;
      return (
        !!anchor &&
        !!edge &&
        points.some(
          (plotted) =>
            plotted.time === anchor.time &&
            samePrice(plotted.price, anchor.price),
        ) &&
        points.some((plotted) => samePrice(plotted.price, edge.price))
      );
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
  const { shape, points, text, direction } = mark;
  const id =
    shape === "rectangle"
      ? await chart.createMultipointShape?.(points, {
          shape,
          text,
          disableSave: false,
          overrides: {
            color: direction === "bullish" ? "#008565" : "#c84250",
            backgroundColor:
              direction === "bullish"
                ? "rgba(0,133,101,0.22)"
                : "rgba(200,66,80,0.22)",
            fillBackground: true,
            showLabel: true,
          },
        })
      : await chart.createShape(points[0]!, {
          shape,
          text,
          disableSave: false,
        });
  if (!id || !matches(id))
    throw Error(`TradeOne could not verify the ${text} drawing.`);
}

export async function scanFiveMinute(capture: Capture) {
  const first = await capture.verify();
  if (first.source !== "angel-one")
    throw Error("Open the Angel One TradeOne NIFTY chart.");
  const access = chartAccess.toString();
  const raw: unknown = await first.wc.executeJavaScript(
    `(${exportCandles.toString()})(${access})`,
  );
  if (!Array.isArray(raw) || raw.length > 1500)
    throw Error("Invalid chart candle data.");
  const checked = await capture.verify();
  if (first.current !== checked.current || first.version !== checked.version)
    throw Error("The active chart changed. Retry the pattern scan.");
  const analysis = analyzeFiveMinuteBars(raw, Math.floor(Date.now() / 1000));
  const { bars, pattern, zones } = analysis;
  const marks: Mark[] = zones.map((gap) => ({
    shape: "rectangle",
    direction: gap.direction,
    points: [
      { time: gap.from, price: gap.low },
      { time: bars.at(-1)!.time, price: gap.high },
    ],
    text: `TV AI ${gap.direction} FVG`,
  }));
  if (pattern) {
    const { gap, retest, confirmation } = pattern;
    const bullish = gap.direction === "bullish";
    if (retest)
      marks.push({
        shape: "text",
        points: [
          { time: retest.time, price: bullish ? retest.low : retest.high },
        ],
        text: "TV AI FVG retest",
      });
    if (confirmation)
      marks.push({
        shape: bullish ? "arrow_up" : "arrow_down",
        points: [
          {
            time: confirmation.time,
            price: bullish ? confirmation.low : confirmation.high,
          },
        ],
        text: "TV AI retest setup",
      });
  }
  const markings: string[] = [];
  let plotError: string | undefined;
  try {
    for (const mark of marks) {
      const live = await capture.verify();
      if (
        checked.current !== live.current ||
        checked.version !== live.version ||
        checked.proof.stamp !== live.proof.stamp
      )
        throw Error("The active chart changed. Retry the pattern scan.");
      await live.wc.executeJavaScript(
        `(${plotPatternMark.toString()})(${access},${JSON.stringify(mark)})`,
      );
      markings.push(mark.text);
    }
  } catch (error) {
    plotError = error instanceof Error ? error.message : String(error);
  }
  return { ...analysis, markings, plotError };
}
