import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawFibV3, fibV3Marks } from "../src/main/browser/fib-v3";
import type { Capture } from "../src/main/capture/capture";
import {
  defaultFibV3 as enhancedFibV3,
  defaultFibPulse,
  fibV3ConfigSchema,
  pineFibV3,
  type FibV3Config,
} from "../src/shared/research/fib-v3-config";
import { runFibV3 as replayFibV3 } from "../src/shared/research/fib-v3";
import { dayOpen, type Candle } from "../src/shared/chart-strategies";

const step = 300;
const defaultFibV3: FibV3Config = {
  ...enhancedFibV3,
  morning: "0930-1130",
  sameLevelCooldown: false,
  emaPullbacks: "Legacy",
  enhanceFibRejection: false,
  pdlSetups: "Legacy",
};
const runFibV3 = (
  bars: Candle[],
  interval: number,
  tick: number,
  config = defaultFibV3,
) => replayFibV3(bars, interval, tick, config);
const day = dayOpen(Date.parse("2026-12-15T09:15:00+05:30") / 1000);
const previous = Array.from({ length: 75 }, (_, i) => {
  const open = 982 + i * 0.5;
  return {
    time: day - 86400 + i * step,
    open,
    low: open - 6,
    high: open + 8,
    close: open + 0.5,
  };
});
const session = [
  [1020, 1033, 1012, 1028],
  [1028, 1039, 1024, 1035],
  [1035, 1040, 1028, 1036],
  [1036, 1047, 1034, 1045],
  [1042, 1048, 1039, 1047],
  [1046, 1052, 1044, 1050],
].map(([open, high, low, close], index) => ({
  time: day + index * step,
  open: open!,
  high: high!,
  low: low!,
  close: close!,
}));
const tape = [...previous, ...session];
const prefix = tape.slice(0, -1);
const openingBars = tape.slice(0, previous.length + 3);
const next = (
  index: number,
  open: number,
  high: number,
  low: number,
  close: number,
): Candle => ({ time: day + index * step, open, high, low, close });

afterEach(() => vi.useRealTimers());

describe("Fib V3 Clean", () => {
  it("waits for the next confirmed close in Pine Clean and excludes enhanced signals", () => {
    const breakout = [...openingBars, next(3, 1039, 1048.3, 1038.8, 1048)];
    const config = {
      ...pineFibV3,
      fibMomentum: true,
      fibRejection: true,
      enableFibRetestFix: true,
    };
    expect(runFibV3(breakout, step, 0.05, config).trades).toEqual([]);
    expect(runFibV3(prefix, step, 0.05, config).trades).toEqual([]);
    const result = runFibV3(tape, step, 0.05, config);
    expect(result.trades).toMatchObject([
      { setup: "CE RET 1.0", confirmed: day + 6 * step },
    ]);
    expect(result.retestHandoffs).toBe(0);
    expect(result.ema[0]).toMatchObject({
      fast: tape[0]!.close,
      slow: tape[0]!.close,
    });
    expect(result.ema[1]!.fast).toBeCloseTo(982.6);
    expect(result.ema[1]!.slow).toBeCloseTo(982.5 + 0.5 / 11);
    const off = runFibV3(tape, step, 0.05, { ...config, showEMA: false });
    expect(off.trades).toEqual(result.trades);
    expect(off.ema).toEqual([]);
  });

  it("keeps the last 100 plans for display and preserves the original SL on grey labels", () => {
    expect(pineFibV3.history).toBe(100);
    expect(
      fibV3ConfigSchema.safeParse({ ...pineFibV3, history: 101 }).success,
    ).toBe(false);
    const trade = runFibV3(
      [
        ...tape,
        next(6, 1050, 1065, 1040, 1055),
        next(7, 1055, 1064, 1048, 1050),
      ],
      step,
      0.05,
      pineFibV3,
    ).trades[0]!;
    const trades = Array.from({ length: 101 }, (_, i) => ({
      ...trade,
      time: day + i * step,
      exit: { ...trade.exit!, time: day + (i + 2) * step },
    }));
    const marks = fibV3Marks(
      trades,
      { from: day, to: day + 105 * step },
      day + 105 * step,
      step,
      0.05,
      pineFibV3.history,
    );
    const labels = marks.filter((m) => m.shape === "text");
    expect(labels).toHaveLength(100);
    expect(labels[0]?.points[0]?.time).toBe(day + step);
    expect(labels[0]?.text).toContain("SL   1037.60");
    expect(labels[0]?.color).toBe("#566474");
  });

  it("isolates momentum before legacy retests and handoffs can enter", () => {
    for (const variant of ["FM-Base", "FM-1.5R", "FM-Trend"] as const) {
      const replay = replayFibV3(
        tape,
        step,
        0.05,
        {
          ...defaultFibV3,
          enableFibRetestFix: true,
        },
        variant,
      );
      expect(replay.trades).toEqual([]);
      expect(replay.retestHandoffs).toBe(0);
    }
  });

  it("holds the whole position past 1R only in the full-target replay", () => {
    const candles = [...openingBars, next(3, 1039, 1048.3, 1038.8, 1048)];
    const run = (variant: "FM-Base" | "FM-1.5R", ...more: Candle[]) =>
      replayFibV3([...candles, ...more], step, 0.05, defaultFibV3, variant)
        .trades[0]!;
    const base = run("FM-Base");
    const first = next(4, 1048, base.t1, 1047, base.t1);
    expect(run("FM-Base", first)).toMatchObject({
      bookedAt: first.time,
      stopMovedAt: first.time,
      stop: base.entry,
    });
    const full = run("FM-1.5R", first);
    expect(full.singleTarget).toBe(true);
    expect(full.exit).toBeUndefined();
    expect(full.bookedAt).toBeUndefined();
    expect(full.stopMovedAt).toBeUndefined();
    expect(full.stop).toBe(base.initialStop);
    expect(
      Math.abs(full.t2 - base.entry - 1.5 * (base.entry - base.initialStop)),
    ).toBeLessThan(0.025001);
    const closed = run(
      "FM-1.5R",
      first,
      next(5, base.t1, full.t2, 1047, full.t2),
    );
    expect(closed.exit?.reason).toBe("Target");
    expect(closed.exit?.points).toBeCloseTo(full.t2 - full.entry - 2);
  });

  it("applies the momentum day-open filter at confirmation for both sides", () => {
    const bars = [
      ...previous,
      next(0, 1040.5, 1066, 1000, 1028),
      ...session.slice(1, 3),
      next(3, 1036, 1037, 1030, 1032),
      next(4, 1032, 1040.6, 1032, 1040.5),
    ];
    for (const candles of [
      bars,
      bars.map((b) => ({
        ...b,
        open: 2100 - b.open,
        close: 2100 - b.close,
        high: 2100 - b.low,
        low: 2100 - b.high,
      })),
    ]) {
      const run = (variant: "FM-Base" | "FM-Trend") =>
        replayFibV3(candles, step, 0.05, defaultFibV3, variant);
      expect(run("FM-Base").trades).toHaveLength(1);
      expect(run("FM-Trend").trades).toHaveLength(0);
      expect(run("FM-Trend").skipped.at(-1)?.reason).toContain("day open");
    }
  });

  it("hands an internal Fib touch to a separate retest only when the flag is enabled", () => {
    const holding = [
      ...openingBars,
      next(3, 1036, 1037, 1025, 1030),
      next(4, 1031, 1039, 1030, 1037.5),
      next(5, 1037, 1038, 1033.9, 1036.9),
    ];
    const confirmation = next(6, 1036.6, 1044, 1035, 1042.6);
    const config = {
      ...defaultFibV3,
      fibRejection: false,
      enableFibRetestFix: true,
    };
    const confirmed = [...holding, confirmation];
    expect(
      runFibV3(confirmed, step, 0.05, { ...config, enableFibRetestFix: false })
        .trades,
    ).not.toContainEqual(expect.objectContaining({ kind: "retest" }));
    const pending = runFibV3(holding, step, 0.05, config);
    expect(pending.retestHandoffs).toBe(1);
    expect(pending.trades).toEqual([]);
    expect(runFibV3(confirmed, step, 0.05, config).trades).toMatchObject([
      {
        setup: "CE FIB RET 0.786",
        kind: "retest",
        confirmed: day + 7 * step,
      },
    ]);
    expect(
      runFibV3(
        [...holding, { ...confirmation, time: confirmation.time + step }],
        step,
        0.05,
        config,
      ).trades,
    ).not.toContainEqual(expect.objectContaining({ kind: "retest" }));
    const lost = [
      ...holding.slice(0, -1),
      next(5, 1037, 1038, 1031, 1032),
      confirmation,
    ];
    expect(runFibV3(lost, step, 0.05, config).retestHandoffs).toBe(0);
  });

  it("enforces the default morning buffer and permits a signal on the 09:45 close", () => {
    const early = [...openingBars, next(3, 1039, 1048.3, 1038.8, 1048)];
    expect(runFibV3(early, step, 0.05, enhancedFibV3).trades).toEqual([]);
    const allowed = [
      ...openingBars,
      next(3, 1036, 1038, 1033, 1036),
      next(4, 1036, 1038, 1033, 1036),
      next(5, 1039, 1048.3, 1038.8, 1048),
    ];
    expect(runFibV3(allowed, step, 0.05, enhancedFibV3).trades).toMatchObject([
      {
        setup: "CE FIB MOM 1",
        confirmed: day + 6 * step,
      },
    ]);
  });

  it("filters internal Fib rejection levels and checks the setup's own stop cap", () => {
    const config = {
      ...defaultFibV3,
      enhanceFibRejection: true,
      fibMomentum: false,
    };
    const internal = [
      ...openingBars,
      next(3, 1027, 1028, 1022.65, 1026.9),
      next(4, 1026.8, 1031.2, 1025, 1030.7),
    ];
    expect(runFibV3(internal, step, 0.05, config).trades).not.toContainEqual(
      expect.objectContaining({ kind: "rejection" }),
    );
    const golden = [
      ...openingBars,
      next(3, 1034, 1035, 1028.9, 1033.8),
      next(4, 1033.2, 1038.8, 1032.1, 1038.3),
    ];
    expect(runFibV3(golden, step, 0.05, config).trades).toContainEqual(
      expect.objectContaining({ setup: "CE FIB REJ 0.618" }),
    );
    const capped = runFibV3(golden, step, 0.05, {
      ...config,
      fibRejectionStop: 8,
    });
    expect(capped.trades).not.toContainEqual(
      expect.objectContaining({ kind: "rejection" }),
    );
    expect(capped.skipped).toContainEqual(
      expect.objectContaining({
        setup: "CE FIB REJ 0.618",
        reason: "Stop exceeds the configured risk cap",
      }),
    );
  });

  it("exits an enhanced PM EMA pullback in full at its configurable target without moving the stop", () => {
    const rise = Array.from({ length: 40 }, (_, i) => {
      const open = 1036 + i * 0.7;
      return next(i + 3, open, open + 6, open - 5, open + 0.7);
    });
    const candles = [
      ...openingBars,
      ...rise,
      next(43, 1063.9, 1066.8, 1061.25, 1066.5),
      next(44, 1065.5, 1070, 1064, 1068.5),
    ];
    const config: FibV3Config = {
      ...defaultFibV3,
      morning: "0930-0935",
      emaPullbacks: "Enhanced",
      fibMomentum: false,
      fibRejection: false,
      pdlSetups: "Off",
    };
    const trade = runFibV3(candles, step, 0.05, config).trades[0]!;
    expect(trade).toMatchObject({
      setup: "CE PM EMA9 PB",
      singleTarget: true,
      entry: 1068.5,
    });
    expect(trade.t2 - trade.entry).toBeCloseTo(
      1.5 * (trade.entry - trade.initialStop),
      1,
    );
    const target = next(45, 1070, trade.t2 + 1, 1066.5, trade.t2);
    const closed = runFibV3([...candles, target], step, 0.05, config)
      .trades[0]!;
    expect(closed.bookedAt).toBeUndefined();
    expect(closed.stopMovedAt).toBeUndefined();
    expect(closed.exit).toMatchObject({ reason: "Target", price: trade.t2 });
    expect(closed.exit?.points).toBeCloseTo(trade.t2 - trade.entry - 2);
    expect(
      runFibV3(candles, step, 0.05, { ...config, emaPullbackCutoff: "1255" })
        .trades,
    ).not.toContainEqual(expect.objectContaining({ setup: "CE PM EMA9 PB" }));
  });

  it("requires a PDL sweep in enhanced mode and applies the dedicated PDL stop cap", () => {
    const prior = previous.map((bar, index) => {
      const open = 1019 + index * 0.03;
      return {
        ...bar,
        open,
        high: open + 12,
        low: open - 1,
        close: open + 0.2,
      };
    });
    const base = [
      ...prior,
      next(0, 1020, 1022, 1019, 1021),
      next(1, 1021, 1024, 1020, 1023),
      next(2, 1023, 1025, 1021, 1024),
      next(3, 1024, 1026, 1020, 1024.2),
    ];
    const sweep = next(4, 1021.5, 1025, 1016, 1024.5);
    const confirmation = next(5, 1024.5, 1029, 1022, 1028.5);
    const config: FibV3Config = {
      ...defaultFibV3,
      fibMomentum: false,
      fibRejection: false,
      pdlSetups: "Enhanced",
    };
    const candles = [...base, sweep, confirmation];
    expect(runFibV3(candles, step, 0.05, config).trades).toContainEqual(
      expect.objectContaining({ setup: "CE PDL SWEEP", level: 1018 }),
    );
    const noSweep = [...base, { ...sweep, low: 1018.1 }, confirmation];
    expect(runFibV3(noSweep, step, 0.05, config).trades).not.toContainEqual(
      expect.objectContaining({ setup: "CE PDL SWEEP" }),
    );
    expect(
      runFibV3(candles, step, 0.05, { ...config, pdlSetups: "Off" }).trades,
    ).not.toContainEqual(expect.objectContaining({ setup: "CE PDL SWEEP" }));
    expect(
      runFibV3(candles, step, 0.05, { ...config, pdlStop: 10 }).skipped,
    ).toContainEqual(
      expect.objectContaining({
        setup: "CE PDL SWEEP",
        reason: "Stop exceeds the configured risk cap",
      }),
    );
  });

  it("confirms a lower Fib rejection even when its wick candle has an opposing body", () => {
    const rejection = next(3, 1027, 1028, 1022.65, 1026.9);
    const confirm = next(4, 1026.8, 1031.2, 1025, 1030.7);
    const before = [...openingBars, rejection];
    const candles = [...before, confirm];
    expect(runFibV3(before, step, 0.05).trades).toEqual([]);
    const result = runFibV3(candles, step, 0.05);
    expect(result.trades).toMatchObject([
      {
        setup: "CE FIB REJ 0.382",
        confirmed: day + 5 * step,
        entry: 1030.7,
      },
    ]);
    expect(result.trades[0]?.level).toBeCloseTo(1022.696);
    expect(
      runFibV3(candles, step, 0.05, { ...defaultFibV3, fibRejection: false })
        .trades,
    ).toEqual([]);
    const invalidated = runFibV3(
      [...before, { ...confirm, low: 1022 }],
      step,
      0.05,
    );
    expect(invalidated.trades).toEqual([]);
    expect(invalidated.skipped).toContainEqual(
      expect.objectContaining({
        setup: "CE FIB REJ 0.382",
        reason: "Confirmation broke the rejection wick",
      }),
    );
  });

  it("uses the previous completed session for Fib setups when selected", () => {
    const candles = [
      ...openingBars,
      next(3, 1030, 1031.2, 1026.9, 1030.1),
      next(4, 1030.8, 1035, 1029, 1034.7),
    ];
    const replay = runFibV3(candles, step, 0.05, {
      ...defaultFibV3,
      fibAnchor: "Previous day",
    });
    expect(replay.trades).toMatchObject([
      { kind: "rejection", setup: "CE FIB REJ 1", level: 1027 },
    ]);
  });

  it("takes a strong Fib breakout at its closed candle for either side", () => {
    const breakout = next(3, 1039, 1048.3, 1038.8, 1048);
    const candles = [...openingBars, breakout];
    expect(runFibV3(candles, step, 0.05).trades).toMatchObject([
      {
        setup: "CE FIB MOM 1",
        confirmed: day + 4 * step,
        entry: 1048,
        level: 1040,
      },
    ]);
    const mirrored = candles.map((b) => ({
      ...b,
      open: 2100 - b.open,
      high: 2100 - b.low,
      low: 2100 - b.high,
      close: 2100 - b.close,
    }));
    expect(runFibV3(mirrored, step, 0.05).trades).toMatchObject([
      {
        setup: "PE FIB MOM 0",
        confirmed: day + 4 * step,
        entry: 1052,
        level: 1060,
      },
    ]);
    expect(
      runFibV3(candles, step, 0.05, { ...defaultFibV3, fibMomentum: false })
        .trades,
    ).toEqual([]);
    const capped = runFibV3(candles, step, 0.05, {
      ...defaultFibV3,
      hardStop: 2,
    });
    expect(capped.trades).toEqual([]);
    expect(capped.skipped).toContainEqual(
      expect.objectContaining({
        setup: "CE FIB MOM 1",
        reason: "Stop exceeds the configured risk cap",
      }),
    );
  });

  it("takes a smaller break only if the next closed candle continues without a retest", () => {
    const before = [...openingBars, session[3]!];
    const follow = next(4, 1046, 1050, 1043, 1049.6);
    expect(runFibV3(before, step, 0.05).trades).toEqual([]);
    expect(runFibV3([...before, follow], step, 0.05).trades).toMatchObject([
      {
        setup: "CE FIB MOM 1",
        confirmed: day + 5 * step,
        entry: 1049.6,
      },
    ]);
    const retest = runFibV3([...before, { ...follow, low: 1040 }], step, 0.05);
    expect(retest.trades).toEqual([]);
    expect(retest.skipped).toContainEqual(
      expect.objectContaining({
        setup: "CE FIB MOM 1",
        reason: "Price retested the broken level",
      }),
    );
    expect(
      runFibV3([...before, { ...follow, time: follow.time + step }], step, 0.05)
        .trades,
    ).toEqual([]);
  });

  it("confirms a retest only on the next completed close and requires alignment", () => {
    expect(runFibV3(prefix, step, 0.05).trades).toEqual([]);
    const result = runFibV3(tape, step, 0.05);
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({
      setup: "CE RET 1.0",
      confirmed: day + 6 * step,
      entry: 1050,
      stop: 1037.6,
      t1: 1062.4,
      t2: 1074.8,
    });
    expect(
      runFibV3(
        [...prefix, { ...session[5]!, time: day + 6 * step }],
        step,
        0.05,
      ).trades,
    ).toEqual([]);
    expect(
      runFibV3(tape, step, 0.05, { ...defaultFibV3, vwap: "Required" }).trades,
    ).toEqual([]);
    expect(
      runFibV3(tape, step, 0.05, { ...defaultFibV3, ce: false }).trades,
    ).toEqual([]);
  });

  it("settles a same-bar stop/target conflict stop-first and applies breakeven on the next bar", () => {
    const ambiguous = next(6, 1050, 1082, 1030, 1070);
    const stopped = runFibV3([...tape, ambiguous], step, 0.05).trades[0]!;
    expect(stopped.bookedAt).toBeUndefined();
    expect(stopped.exit).toMatchObject({
      reason: "SL",
      conflict: true,
      points: -14.4,
    });

    const t1Bar = next(6, 1050, 1065, 1040, 1055);
    const breakeven = next(7, 1055, 1064, 1048, 1050);
    const settled = runFibV3([...tape, t1Bar, breakeven], step, 0.05)
      .trades[0]!;
    expect(settled.bookedAt).toBe(t1Bar.time);
    expect(settled.stopMovedAt).toBe(t1Bar.time);
    expect(settled.exit).toMatchObject({
      reason: "BE",
      price: 1050,
      points: 4.2,
    });
  });

  it("mirrors the retest and price levels on the PE side", () => {
    const bearish = tape.map((b) => ({
      ...b,
      open: 2100 - b.open,
      high: 2100 - b.low,
      low: 2100 - b.high,
      close: 2100 - b.close,
    }));
    expect(runFibV3(bearish, step, 0.05).trades).toMatchObject([
      {
        setup: "PE RET 1.0",
        confirmed: day + 6 * step,
        entry: 1050,
        stop: 1062.4,
        t1: 1037.6,
        t2: 1025.2,
      },
    ]);
  });

  it.each([
    ["ind-flash", "https://www.indmoney.com/indstocks/app/flash/nifty-50"],
    ["angel-one", "https://www.angelone.in/trade/tradeone/chart"],
  ])("uses the same verified drawing lifecycle on %s", async (source, url) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date((day + 6 * step + 8) * 1000));
    const shapes = new Map<
      string,
      { name: string; points: unknown[]; text?: string }
    >([["manual", { name: "trend_line", points: [] }]]);
    let nextId = 0;
    let exports = 0;
    let resolution = "5";
    const addShape = (
      points: unknown[],
      options: { shape: string; text: string },
    ) => {
      const id = "fib-" + ++nextId;
      shapes.set(id, { name: options.shape, points, text: options.text });
      return id;
    };
    const chart = {
      symbol: () => "NIFTY",
      resolution: () => resolution,
      chartType: () => 1,
      symbolExt: () => ({ minmov: 5, pricescale: 100 }),
      getVisibleRange: () => ({ from: day, to: day + 7 * step }),
      exportData: async () => {
        exports++;
        return {
          schema: [
            { type: "time" },
            ...["open", "high", "low", "close"].map((plotTitle) => ({
              type: "value",
              plotTitle,
              sourceType: "series",
            })),
          ],
          data: [...tape, next(6, 1050, 1082, 1030, 1070)].map((b) => [
            b.time,
            b.open,
            b.high,
            b.low,
            b.close,
          ]),
        };
      },
      getAllShapes: () =>
        [...shapes].map(([id, value]) => ({ id, name: value.name })),
      getShapeById: (id: string) => ({
        getPoints: () => shapes.get(id)?.points,
        setProperties: vi.fn(),
      }),
      createShape: (point: unknown, options: { shape: string; text: string }) =>
        addShape([point], options),
      createMultipointShape: addShape,
      removeEntity: (id: string) => shapes.delete(id),
    };
    const widget = { activeChart: () => chart };
    const frame = {
      id: "tradingview_fixture",
      contentDocument: { defaultView: { tradingViewApi: widget } },
      getBoundingClientRect: () => ({ width: 700 }),
    };
    const context = {
      Date,
      location: new URL(url),
      URLSearchParams,
      document: { querySelectorAll: () => [frame] },
      window: { setInterval: () => 1, clearInterval: vi.fn() },
    };
    const wc = {
      executeJavaScript: async (code: string) => runInNewContext(code, context),
    };
    const capture = {
      verify: async () => ({
        source,
        url,
        version: 1,
        wc,
        current: { tab: { id: "test" } },
      }),
    } as unknown as Capture;

    const notify = vi.fn();
    const result = await drawFibV3(
      capture,
      "test",
      false,
      defaultFibV3,
      notify,
    );
    expect(result?.latest).toMatchObject({
      setup: "CE RET 1.0",
      confirmed: day + 6 * step,
    });
    expect(result?.latest?.exit).toBeUndefined();
    expect(shapes.size).toBe(6);
    expect(
      [...shapes.values()].some((shape) =>
        shape.text?.includes("CE  ENTRY  1050.00"),
      ),
    ).toBe(true);
    await drawFibV3(capture, "test", false, defaultFibV3, notify);
    expect(exports).toBe(1);
    expect(notify).not.toHaveBeenCalled();
    vi.setSystemTime(new Date((day + 7 * step + 8) * 1000));
    await drawFibV3(capture, "test", false, defaultFibV3, notify);
    await drawFibV3(capture, "test", false, defaultFibV3, notify);
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      "NIFTY",
      expect.stringContaining("EXIT SL"),
    );
    const clean = await drawFibV3(capture, "test", false, pineFibV3, notify);
    expect(clean?.recent).toMatchObject([
      { setup: "CE RET 1.0", exit: { reason: "SL" } },
    ]);
    expect([...shapes.values()].filter((s) => s.name === "path")).toHaveLength(
      2,
    );
    await drawFibV3(
      capture,
      "test",
      false,
      { ...pineFibV3, showEMA: false },
      notify,
    );
    expect([...shapes.values()].some((s) => s.name === "path")).toBe(false);
    expect(shapes.size).toBe(6);

    notify.mockClear();
    const drawPulse = () =>
      drawFibV3(capture, "test", false, defaultFibPulse, notify);
    vi.setSystemTime(new Date((day + 2 * step + 8) * 1000));
    expect((await drawPulse())?.status).toBe("OPEN CE pending");
    expect(notify).not.toHaveBeenCalled();
    vi.setSystemTime(new Date((day + 3 * step + 8) * 1000));
    expect((await drawPulse())?.latest?.setup).toBe("OPEN CE");
    await drawPulse();
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      "NIFTY",
      expect.stringContaining("OPEN CE"),
    );
    expect(
      [...shapes.values()].filter((s) => s.name === "rectangle"),
    ).toHaveLength(2);
    resolution = "15";
    expect((await drawPulse())?.status).toContain("Select 5m");
    expect([...shapes.keys()]).toEqual(["manual"]);
    resolution = "5";
    await drawPulse();
    expect([...shapes.values()].some((s) => s.text === "OPEN CE")).toBe(true);
    expect(notify).toHaveBeenCalledTimes(1);
    await drawFibV3(capture, "test", true, defaultFibV3);
    expect([...shapes.keys()]).toEqual(["manual"]);
  });
});
