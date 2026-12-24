import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  FibV3Controls,
  ReversalPlan,
} from "../src/renderer/features/browser/FibV3Controls";
import { runFibPulse } from "../src/shared/research/fib-pulse";
import { runCombinedFib } from "../src/shared/research/fib-combined";
import {
  combinedFibPulse,
  defaultFibPulse,
  reversalFibPulse,
  v42FibPulse,
  fibPulseConfigSchema,
  type FibPulseConfig,
} from "../src/shared/research/fib-v3-config";
import { fibV3Marks } from "../src/main/browser/fib-v3";
import { commandSchema } from "../src/shared/schemas/ipc";
import type { Candle } from "../src/shared/chart-strategies";

const day = Date.parse("2026-12-15T09:15:00+05:30") / 1000;
const bar = (
  i: number,
  open: number,
  high: number,
  low: number,
  close: number,
): Candle => ({ time: day + i * 300, open, high, low, close });
const drive = [
  bar(0, 100, 105, 95, 102),
  bar(1, 102, 111, 101, 110),
  bar(2, 110, 114, 109, 113),
];
const reverse = (b: Candle) => ({
  ...b,
  open: 200 - b.open,
  high: 200 - b.low,
  low: 200 - b.high,
  close: 200 - b.close,
});
const replay = (bars: Candle[], p: Partial<FibPulseConfig> = {}) =>
  runFibPulse(bars, 300, 0.05, { ...defaultFibPulse, ...p });
const range = Array.from({ length: 20 }, (_, i) =>
  bar(i, 100, 105, 95, i % 2 ? 102 : 98),
);
const breakout = [
  ...range,
  bar(20, 101, 110, 100, 109),
  bar(21, 109, 112, 108, 110),
];

describe("FibPulse CE Reversal paper profile", () => {
  const beforeExit = breakout.map(reverse);
  const reversal = (wait: number, stopNow = true) => [
    ...beforeExit,
    bar(22, 92, stopNow ? 104 : 101, 91, 98),
    ...Array.from({ length: wait }, (_, j) => bar(23 + j, 98, 102, 94, 98)),
    bar(23 + wait, 98, 100, 97, 99),
    bar(24 + wait, 100, 114, 99, 113),
  ];
  const early = { ...reversalFibPulse, allowEarlyReversal: true };
  it("starts NIFTY Flash in paper mode, respects a saved choice and keeps other charts independent", () => {
    const saved = new Map([["tradevision.fibV3.profile", "pulse"]]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => saved.get(key) ?? null,
    });
    const render = (niftyFlash: boolean, enabled?: boolean) =>
      renderToStaticMarkup(
        createElement(FibV3Controls, {
          tab: "chart",
          niftyFlash,
          enabled,
          setEnabled: vi.fn(),
          paused: false,
          send: vi.fn(),
        }),
      );
    try {
      expect(render(true)).toContain('aria-label="Combined Fib"');
      expect(render(true)).toContain("Fib alerts");
      expect(render(true, false)).not.toContain("Fib alerts");
      expect(render(false)).toContain('aria-label="FibPulse Pro"');
      expect(render(false)).not.toContain("Fib alerts");
      saved.set("tradevision.fibV3.nifty50.v2.enabled", "off");
      saved.set("tradevision.fibV3.nifty50.v2.profile", "combo2");
      expect(render(true)).toContain('aria-label="Fib V3 Clean"');
      expect(render(true)).not.toContain("Fib alerts");
      expect(render(false)).toContain('aria-label="FibPulse Pro"');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps full-width Pine risk and reward boxes after T1 and moves the SL line to entry", () => {
    const bars = [
      ...reversal(2),
      bar(27, 113, 129, 111, 125),
      bar(28, 125, 130, 120, 129),
    ];
    const scan = replay(bars, reversalFibPulse);
    const latest = scan.trades.at(-1)!;
    const marks = (overrides: Partial<FibPulseConfig> = {}) =>
      fibV3Marks(
        scan.trades,
        { from: day, to: scan.lastBar },
        scan.lastBar,
        300,
        0.05,
        100,
        [],
        { config: { ...reversalFibPulse, ...overrides }, levels: scan.levels },
      );
    expect(
      marks()
        .filter((m) => m.shape === "text")
        .map((m) => m.text),
    ).toEqual(["FIB PE", expect.stringMatching(/^SL -/), "REV CE"]);
    const put = scan.trades[0]!;
    const boxes = marks().filter((m) => m.shape === "rectangle");
    expect(boxes).toHaveLength(4);
    expect(boxes.map((m) => m.fillOpacity)).toEqual([0.18, 0.18, 0.18, 0.18]);
    expect(boxes.map((m) => m.points)).toEqual([
      [
        { time: put.time, price: put.initialStop },
        { time: put.exit!.time, price: put.entry },
      ],
      [
        { time: put.time, price: put.entry },
        { time: put.exit!.time, price: put.t2 },
      ],
      [
        { time: latest.time, price: latest.entry },
        { time: scan.lastBar, price: latest.initialStop },
      ],
      [
        { time: latest.time, price: latest.t2 },
        { time: scan.lastBar, price: latest.entry },
      ],
    ]);
    expect(marks()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          shape: "trend_line",
          dashed: true,
          points: [
            { time: latest.time, price: latest.t1 },
            { time: scan.lastBar, price: latest.t1 },
          ],
        }),
        expect.objectContaining({
          shape: "trend_line",
          dashed: false,
          color: "#E53935",
          points: [
            { time: latest.time, price: latest.entry },
            { time: scan.lastBar, price: latest.entry },
          ],
        }),
      ]),
    );
    expect(
      marks({ showExits: false, showRRBoxes: false, showFib: false }).map(
        (m) => m.text,
      ),
    ).toEqual(["FIB PE", "REV CE"]);
    const plan = (lastClose: number) =>
      renderToStaticMarkup(
        createElement(ReversalPlan, {
          result: { status: scan.status, latest, lastClose, tick: 0.05 },
        }),
      );
    expect(plan(scan.lastClose)).toContain("50% booked on 11:30 bar");
    expect(plan(scan.lastClose)).toContain("Initial SL 98.95");
    expect(plan(scan.lastClose)).toContain("SL 113.00 (entry)");
    expect(plan(scan.lastClose + 86400)).toBe("");
  });

  it("does not show a stop move when the first target candle exits directly at T2", () => {
    const scan = replay(
      [...reversal(2), bar(27, 113, 150, 111, 145)],
      reversalFibPulse,
    );
    const latest = scan.trades.at(-1)!;
    expect(latest.exit?.reason).toBe("T2");
    const plan = renderToStaticMarkup(
      createElement(ReversalPlan, {
        result: {
          status: scan.status,
          latest,
          lastClose: scan.lastClose,
          tick: 0.05,
        },
      }),
    );
    expect(plan).toContain("T2 @");
    expect(plan).not.toContain("(entry)");
  });
  it("keeps old settings isolated and restricts morning FIB to PE while allowing independent EMA CE", () => {
    expect(fibPulseConfigSchema.parse({ profile: "pulse" })).toEqual(
      defaultFibPulse,
    );
    expect(fibPulseConfigSchema.parse({ profile: "pulseReversal" })).toEqual(
      reversalFibPulse,
    );
    expect(reversalFibPulse.allowEarlyReversal).toBe(false);
    expect(replay(breakout, reversalFibPulse).trades[0]?.setup).toBe("EMA CE");
    expect(replay(beforeExit, reversalFibPulse).trades[0]?.setup).toBe(
      "FIB PE",
    );
    expect(replay(reversal(2)).trades.map((t) => t.setup)).toEqual(["FIB PE"]);
  });
  it("shows the recovery before confirming and uses the completed breakout low for the stop", () => {
    const bars = reversal(2);
    const watch = replay(bars.slice(0, -1), reversalFibPulse);
    expect(watch.status).toContain("REV CE watch");
    expect(watch.events).toEqual([]);
    const entry = replay(bars, reversalFibPulse);
    expect(entry.trades).toMatchObject([
      { setup: "FIB PE", exit: { reason: "SL" } },
      { setup: "REV CE", confirmed: day + 27 * 300, entry: 113, stop: 98.95 },
    ]);
    expect(entry.events).toEqual([
      { time: day + 27 * 300, message: expect.stringContaining("REV CE") },
    ]);
    const held = replay(
      [...bars, bar(27, 113, 129, 111, 125)],
      reversalFibPulse,
    );
    expect(held.trades[1]).toMatchObject({
      stop: 113,
      initialStop: 98.95,
      bookedAt: day + 27 * 300,
    });
    expect(held.events).toEqual([]);
  });
  it("requires explicit early entry for a stop on the breakout bar or within the cooldown", () => {
    for (const bars of [reversal(0), reversal(0, false), reversal(1)]) {
      expect(replay(bars, reversalFibPulse).trades).toHaveLength(1);
      expect(replay(bars, early).trades[1]?.setup).toBe("REV CE");
    }
    const booked = reversal(0, false);
    booked[22] = bar(22, 90, 100, 77, 98);
    expect(replay(booked, early).trades).toMatchObject([
      { exit: { reason: "Cost SL" } },
    ]);
  });
  it("expires after 60 minutes and enforces continuity, daily cap, breakout quality and risk", () => {
    expect(replay(reversal(10), reversalFibPulse).trades).toHaveLength(2);
    expect(replay(reversal(11), early).trades).toHaveLength(1);
    expect(
      replay(
        reversal(2).filter((_, i) => i !== 23),
        early,
      ).trades,
    ).toHaveLength(1);
    expect(replay(reversal(2), { ...early, maxTr: 1 }).trades).toHaveLength(1);
    const prefix = reversal(2).slice(0, -1);
    for (const b of [
      bar(26, 110, 114, 99, 113),
      bar(26, 100, 115, 88, 114),
      bar(26, 100, 125, 99, 113),
    ]) {
      expect(replay([...prefix, b], early).trades).toHaveLength(1);
    }
  });
});

describe("FibPulse historical variations", () => {
  it("disables setups before ranking and preserves independent EMA entries", () => {
    const pe = { setups: "openEmaPe" } as const;
    const noFibCe = { setups: "noFibCe" } as const;
    const check = (bars: Candle[], options: typeof pe | typeof noFibCe) =>
      runFibPulse(bars, 300, 0.05, defaultFibPulse, options).trades[0]?.setup;
    expect(check(breakout, pe)).toBeUndefined();
    expect(check(breakout.map(reverse), pe)).toBe("EMA PE");
    expect(check(drive.map(reverse), pe)).toBe("OPEN PE");
    expect(check(breakout, noFibCe)).toBe("EMA CE");
    expect(check(breakout.map(reverse), noFibCe)).toBe("FIB PE");
  });

  it("compares the confirmed risk to an inclusive cap without moving the stop", () => {
    const capped = (maxStop: number) =>
      runFibPulse(drive, 300, 0.05, defaultFibPulse, { maxStop }).trades;
    expect(capped(14)).toEqual(replay(drive).trades);
    expect(capped(13.99)).toEqual([]);
  });

  it("uses only the last fully closed 15m EMA20 at confirmation", () => {
    const filtered = (bars: Candle[]) =>
      runFibPulse(bars, 300, 0.05, defaultFibPulse, { ema20On15m: true })
        .trades;
    // A first 15m close seeds EMA20 to that same price. Equality must fail.
    expect(filtered(drive)).toEqual([]);
    expect(filtered([bar(-214, 100, 105, 95, 100), ...drive])).toEqual([]);
    const prior = (c: number) =>
      [-216, -215, -214].map((i) => bar(i, c, c + 2, c - 2, c));
    const accepted = [...prior(95), ...drive];
    expect(filtered(accepted)).toHaveLength(1);
    expect(filtered([...prior(120), ...drive])).toEqual([]);
    expect(filtered([...accepted, bar(3, 113, 116, 110, 115)])[0]).toEqual(
      filtered(accepted)[0],
    );
  });

  it("closes the full position at 1R and still checks a simultaneous stop first", () => {
    const full = (b: Candle) =>
      replay([...drive, b], { t2Mult: 1 }).trades[0]?.exit;
    expect(full(bar(3, 113, 127, 110, 117))).toMatchObject({
      price: 127,
      points: 12,
    });
    expect(full(bar(3, 113, 127, 98, 117))).toMatchObject({
      reason: "SL",
      points: -16,
    });
  });
});

describe("FibPulse Pro 9/21", () => {
  it("accepts only validated, distinct profile settings and regular 5m bars", () => {
    const command = {
      type: "fibV3Draw",
      tab: "00000000-0000-4000-8000-000000000000",
      clear: false,
      config: { profile: "pulse" },
    };
    expect(commandSchema.parse(command)).toMatchObject({
      config: defaultFibPulse,
    });
    for (const invalid of [
      { mEndTime: 960 },
      { mEndTime: 943 },
      { maxTr: 21 },
      { combo2Ema20: true },
      { t2Mult: 0.9 },
    ])
      expect(
        fibPulseConfigSchema.safeParse({ ...defaultFibPulse, ...invalid })
          .success,
      ).toBe(false);
    expect(() => runFibPulse(drive, 60, 0.05)).toThrow(/5m/);
  });

  it("waits one close, keeps the original stop, and ignores the overnight gap for OPEN", () => {
    expect(replay(drive.slice(0, 2))).toMatchObject({
      status: "OPEN CE pending",
      trades: [],
      events: [],
    });
    const scan = replay([bar(-214, 2000, 2010, 1990, 2000), ...drive]);
    expect(scan.trades).toMatchObject([
      {
        setup: "OPEN CE",
        entry: 113,
        stop: 99,
        t1: 127,
        t2: 141,
        confirmed: day + 900,
      },
    ]);
    expect(scan.status).toBe("CE open");
    expect(scan.events).toMatchObject([
      { time: day + 900, message: expect.stringContaining("OPEN CE") },
    ]);
    expect(replay(drive.map(reverse)).trades).toMatchObject([
      { setup: "OPEN PE", entry: 87, stop: 101, t1: 73, t2: 59 },
    ]);
    expect(replay(drive, { useDrive: false }).trades).toHaveLength(0);
    expect(replay(drive, { maxATR: 1.5 }).trades).toHaveLength(0);
  });

  it("allows the stepped CE pattern only when enabled", () => {
    const rising = [
      bar(0, 98, 105, 95, 103),
      bar(1, 104, 110, 100, 108),
      bar(2, 108, 111, 107, 110),
    ];
    expect(replay(rising).trades[0]?.setup).toBe("OPEN CE");
    expect(replay(rising, { useOpenCeFollow: false }).trades).toEqual([]);
  });

  it("rejects a stop touch, a missed confirmation and gaps until the next 09:15", () => {
    const prefix = drive.slice(0, 2);
    expect(replay([...prefix, bar(2, 110, 114, 99, 113)]).trades).toEqual([]);
    expect(
      replay([
        ...prefix,
        bar(2, 110, 111, 108, 109),
        bar(3, 109, 114, 109, 113),
      ]).trades,
    ).toEqual([]);
    const gap = [
      ...prefix,
      bar(3, 110, 114, 109, 113),
      bar(4, 113, 118, 112, 117),
    ];
    expect(replay(gap)).toMatchObject({
      trades: [],
      status: expect.stringContaining("09:15"),
    });
    expect(
      replay([...gap, ...drive.map((b) => ({ ...b, time: b.time + 86400 }))])
        .trades,
    ).toHaveLength(1);
    expect(replay(drive.slice(1)).trades).toEqual([]);
  });

  it("gives FIB priority, supports EMA alone, and filters stretched or weak signals", () => {
    expect(replay(breakout.slice(0, -1)).status).toBe("FIB CE pending");
    expect(replay(breakout).trades).toMatchObject([
      { setup: "FIB CE", level: 105, entry: 110, stop: 98 },
    ]);
    expect(replay(breakout.map(reverse)).trades).toMatchObject([
      { setup: "FIB PE", level: 95, entry: 90, stop: 102 },
    ]);
    expect(replay(breakout, { useFib: false }).trades).toMatchObject([
      { setup: "EMA CE", stop: 93 },
    ]);
    expect(
      replay(breakout.map(reverse), { useFib: false }).trades,
    ).toMatchObject([{ setup: "EMA PE", stop: 107 }]);
    for (const config of [
      { useFib: false, useEma: false },
      { minBodyPct: 0.9 },
      { maxExtATR: 0.8 },
    ])
      expect(replay(breakout, config).trades).toEqual([]);
  });

  it("respects the daily entry limit and only takes one FIB per side", () => {
    const tape = [
      ...breakout,
      bar(22, 110, 111, 97, 98),
      ...Array.from({ length: 27 }, (_, i) =>
        bar(23 + i, 100, 105, 95, i % 2 ? 98 : 102),
      ),
      bar(50, 101, 113, 100, 112),
      bar(51, 112, 116, 103, 113),
    ];
    expect(replay(tape).trades.map((t) => t.setup)).toEqual([
      "FIB CE",
      "EMA CE",
    ]);
    expect(replay(tape, { maxTr: 1 }).trades).toHaveLength(1);
    expect(replay(tape, { useEma: false }).trades).toHaveLength(1);
  });

  it("accepts the last 14:50 setup but cannot arm another at 14:55", () => {
    const late = (index: number) => [
      ...Array.from({ length: index }, (_, i) =>
        bar(i, 100, 105, 95, i % 2 ? 102 : 98),
      ),
      bar(index, 101, 110, 100, 109),
      bar(index + 1, 109, 112, 108, 110),
    ];
    expect(replay(late(67)).trades).toMatchObject([
      { confirmed: day + 69 * 300 },
    ]);
    expect(replay(late(68).slice(0, -1)).status).toBe("Waiting for signal");
    expect(replay(late(68)).trades).toEqual([]);
  });

  it("checks the stop before targets, including a worse opening fill", () => {
    const scan = replay([...drive, bar(3, 97, 143, 95, 120)]);
    expect(scan.trades[0]?.exit).toMatchObject({
      price: 97,
      reason: "SL",
      conflict: true,
      points: -18,
    });
    expect(scan.metrics).toMatchObject({
      closed: 1,
      winPercent: 0,
      net: -18,
      drawdown: 18,
    });
    expect(scan.events).toEqual([]);
  });

  it("books half at T1, moves the stop for later bars, and charges cost once", () => {
    const first = [...drive, bar(3, 113, 128, 105, 125)];
    expect(replay(first).trades[0]).toMatchObject({
      stop: 113,
      initialStop: 99,
      bookedAt: day + 900,
    });
    expect(
      replay([...first, bar(4, 125, 126, 110, 111)]).trades[0]?.exit,
    ).toMatchObject({ reason: "Cost SL", price: 113, points: 5 });
    const direct = [...drive, bar(3, 113, 143, 111, 140)];
    expect(replay(direct).metrics).toMatchObject({
      closed: 1,
      net: 19,
      winPercent: 100,
    });
    expect(replay(direct.map(reverse)).trades[0]?.exit).toMatchObject({
      reason: "T2",
      price: 59,
      points: 19,
    });
    expect(replay(direct, { cost: 0, t2Mult: 1 }).metrics.net).toBe(14);
  });

  it("uses the 15:10 candle close before a first T1 touch, or next session open for late exits", () => {
    expect(
      replay([...drive, bar(71, 113, 128, 110, 115)]).trades[0]?.exit,
    ).toMatchObject({ reason: "Time", price: 115, points: 0 });
    expect(
      replay([...drive, bar(288, 120, 145, 90, 115)]).trades[0]?.exit,
    ).toMatchObject({ reason: "Late exit", price: 120, points: 5 });
  });

  it("draws morning lines, boxes and labels independently from signal generation", () => {
    const tape = [...drive, bar(3, 113, 143, 111, 140), ...range.slice(4, 9)];
    const scan = replay(tape);
    expect(scan.levels).toMatchObject([
      {
        from: day + 1800,
        to: day + 2400,
        low: 95,
        high: 143,
        fib236: 95 + 48 * 0.236,
      },
    ]);
    const marks = (p: Partial<FibPulseConfig>) =>
      fibV3Marks(
        scan.trades,
        { from: day, to: day + 2400 },
        scan.lastBar,
        300,
        0.05,
        100,
        scan.ema,
        { config: { ...defaultFibPulse, ...p }, levels: scan.levels },
      );
    expect(marks({}).filter((m) => m.shape === "rectangle")).toHaveLength(2);
    expect(marks({}).map((m) => m.text)).toEqual(
      expect.arrayContaining([
        "EMA 9",
        "EMA 21",
        "Morning High",
        "Morning Low",
        "Fib 0.236",
        "OPEN CE",
        "T2 19.0",
      ]),
    );
    expect(
      marks({
        showLabels: true,
        showExits: false,
        showFib: false,
        showRRBoxes: false,
      }).map((m) => m.text),
    ).toEqual(["EMA 9", "EMA 21", expect.stringContaining("SL   99.00")]);
  });
});

describe("V4.2 EMA + Fib Enhanced & Combined Fib", () => {
  it("preserves exact user defaults for Combined Fib and V4.2 without clamping maxTr", () => {
    expect(combinedFibPulse).toMatchObject({
      profile: "pulseCombined",
      mEndTime: 1000,
      history: 100,
      minBodyPct: 0.45,
      maxExtATR: 1.8,
      maxTr: 3,
      maxATR: 2,
      t2Mult: 2,
      cost: 2,
      useDrive: true,
      useOpenCeFollow: true,
      useEma: true,
      useFib: true,
      showFib: true,
      showRRBoxes: true,
      showLabels: true,
      showExits: true,
      allowEarlyReversal: true,
    });
    expect(
      fibPulseConfigSchema.parse({ profile: "pulseCombined", maxTr: 7 }).maxTr,
    ).toBe(7);
    expect(v42FibPulse).toMatchObject({
      profile: "pulseV42",
      mEndTime: 945,
      minBodyPct: 0.45,
      maxExtATR: 1.8,
      maxTr: 5,
      maxATR: 2,
      t2Mult: 2,
      cost: 2,
      useDrive: false,
      useEma: true,
      useFib: true,
      showFib: true,
      showRRBoxes: true,
      showExits: true,
    });
  });

  it("executes V4.2 immediately on signal close after mEndTime without opening drive", () => {
    // Drive bars before 09:45 do NOT enter in V4.2, whereas the breakout bar at 10:55 enters immediately.
    const noDrive = runFibPulse(drive, 300, 0.05, v42FibPulse);
    expect(noDrive.trades).toEqual([]);

    const setupOnly = breakout.slice(0, -1); // bar(20) breaks mHigh=105 at 10:55
    const v42Immediate = runFibPulse(setupOnly, 300, 0.05, v42FibPulse);
    expect(v42Immediate.trades).toMatchObject([
      {
        setup: "FIB CE",
        time: day + 20 * 300,
        confirmed: day + 21 * 300,
        entry: 109,
      },
    ]);
    // FibPulse Pro waits one extra confirmation candle on the same tape.
    expect(runFibPulse(setupOnly, 300, 0.05, defaultFibPulse).trades).toEqual([]);
  });

  it("honors V4.2 mEndTime=1030, FIB CE/PE one-per-side limit, and exit management", () => {
    // Make morning range up to 10:30 (bars 0..14), then break above high on bar 15.
    const morning = Array.from({ length: 15 }, (_, i) =>
      bar(i, 100, 105, 95, i % 2 ? 102 : 98),
    );
    const earlyBreak = [
      ...morning.slice(0, 10),
      bar(10, 101, 110, 100, 109),
      ...morning.slice(11),
    ];
    // At mEndTime=1030, bar 10 (10:05) merely expands mHigh to 110 and does not trigger FIB CE.
    const holdRange = runFibPulse(earlyBreak, 300, 0.05, {
      ...v42FibPulse,
      mEndTime: 1030,
    });
    expect(holdRange.trades).toEqual([]);

    const postBreak = [
      ...morning,
      bar(15, 102, 111, 101, 110),
      bar(16, 110, 138, 109, 135),
    ];
    const done = runFibPulse(postBreak, 300, 0.05, {
      ...v42FibPulse,
      mEndTime: 1030,
      cost: 2,
    });
    expect(done.trades[0]).toMatchObject({
      setup: "FIB CE",
      entry: 110,
      exit: { reason: "T2" },
    });
  });

  it("requires 2+ confirming indicators for non-Pulse confluence and renders confluence labels", () => {
    // Realistic NIFTY-scale 2-session tape so AutoFib, BigBar, ORB, V3, V4.2, and Pulse run together.
    const prevDay = day - 86400;
    const prevSession = Array.from({ length: 75 }, (_, i) => {
      const open = 25000 + i * 2;
      return {
        time: prevDay + i * 300,
        open,
        high: open + 18,
        low: open - 12,
        close: open + 4,
      };
    });
    const todaySession = [
      ...Array.from({ length: 15 }, (_, i) =>
        bar(i, 25200, 25235, 25175, i % 2 ? 25215 : 25190),
      ),
      // Strong bullish morning breakout + EMA alignment
      bar(15, 25205, 25285, 25200, 25280),
      bar(16, 25280, 25320, 25270, 25310),
      bar(17, 25310, 25410, 25300, 25395),
    ];
    const tape = [...prevSession, ...todaySession];
    const full = runCombinedFib(tape, 300, 0.05, combinedFibPulse);
    expect(full.ema.length).toBe(tape.length);
    expect(full.levels.length).toBeGreaterThan(0);
    // Any skipped solo candidate carries an explicit diagnostic reason.
    expect(
      full.skipped.every((s) => typeof s.reason === "string" && s.reason.length > 0),
    ).toBe(true);

    // Prefix invariance: truncated prefix must produce identical confirmed entries up to that close.
    for (let k = prevSession.length + 3; k < tape.length; k++) {
      const prefixRun = runCombinedFib(
        tape.slice(0, k),
        300,
        0.05,
        combinedFibPulse,
      );
      const prefixClose = tape[k - 1]!.time + 300;
      const expected = full.trades
        .filter((t) => t.confirmed <= prefixClose)
        .map(({ confirmed, side, setup, entry, initialStop }) => ({
          confirmed,
          side,
          setup,
          entry,
          initialStop,
        }));
      const actual = prefixRun.trades.map(
        ({ confirmed, side, setup, entry, initialStop }) => ({
          confirmed,
          side,
          setup,
          entry,
          initialStop,
        }),
      );
      expect(actual).toEqual(expected);
    }

    // Multi-source chart label formatting when showLabels is enabled.
    const marks = fibV3Marks(
      [
        {
          side: 1,
          setup: "EMA CE",
          sources: ["EMA", "V4.2 EMA", "Combo2"],
          level: 25250,
          time: todaySession[15]!.time,
          confirmed: todaySession[15]!.time + 300,
          entry: 25280,
          initialStop: 25230,
          stop: 25230,
          t1: 25330,
          t2: 25380,
          labelPrice: 25200,
        },
      ],
      { from: day, to: day + 22500 },
      todaySession[17]!.time,
      300,
      0.05,
      100,
      full.ema,
      { config: combinedFibPulse, levels: full.levels },
    );
    const labelMark = marks.find((m) => m.shape === "text");
    expect(labelMark?.text).toContain("EMA CE  ENTRY  25280.00");
    expect(labelMark?.text).toContain("EMA + V4.2 EMA + Combo2");
    expect(
      full.trades.every((t) => Math.abs(t.entry - t.initialStop) >= 30 - 1e-8),
    ).toBe(true);
  });

  it("skips Combined Fib entries whose stop risk is below 30 points at cost=2", () => {
    const prevDay = day - 86400;
    const prevTiny = Array.from({ length: 75 }, (_, i) =>
      ({
        time: prevDay + i * 300,
        open: 25000 + i * 0.5,
        high: 25005 + i * 0.5,
        low: 24995 + i * 0.5,
        close: 25002 + i * 0.5,
      }),
    );
    const tinyMorning = Array.from({ length: 15 }, (_, i) =>
      bar(i, 25050, 25056, 25044, i % 2 ? 25053 : 25047),
    );
    const tightBreak = [
      ...prevTiny,
      ...tinyMorning,
      bar(15, 25050, 25063, 25049, 25062),
      bar(16, 25062, 25072, 25060, 25070),
    ];
    expect(runCombinedFib(tightBreak, 300, 0.05, combinedFibPulse).trades).toEqual([]);
  });

  it("allows strong confluence breakouts up to 3.5 ATR / 78 RSI while capping pullbacks at maxExtATR", () => {
    const prevDay = day - 86400;
    const prevFlat = Array.from({ length: 75 }, (_, i) => ({
      time: prevDay + i * 300,
      open: 25015,
      high: i === 0 ? 25085 : 25045,
      low: i === 0 ? 24940 : 25005,
      close: i % 2 ? 25035 : 25010,
    }));
    const morningFlat = Array.from({ length: 12 }, (_, i) =>
      bar(i, 25015, 25045, 25005, i % 2 ? 25035 : 25012),
    );
    // Bar 12 (10:15) stays <= pdHigh (25085) within 1.8 ATR;
    // Bar 13 (10:20) triggers AutoFib BRK + PulseFibCe at 1.88 ATR (Hybrid allows up to 3.5 ATR).
    const hybridTape = [
      ...prevFlat,
      ...morningFlat,
      bar(12, 25045, 25084, 25044, 25082),
      bar(13, 25082, 25115, 25080, 25112),
    ];
    const out = runCombinedFib(hybridTape, 300, 0.05, combinedFibPulse);
    expect(out.trades).toHaveLength(1);
    expect(out.trades[0]).toMatchObject({ side: 1 });
    expect(out.trades[0]!.sources).toEqual(expect.arrayContaining(["BRK", "FIB"]));
  });

  it("renders Combined Fib and V4.2 EMA + Fib Enhanced profiles in FibV3Controls", () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    try {
      const markup = renderToStaticMarkup(
        createElement(FibV3Controls, {
          tab: "chart",
          niftyFlash: true,
          enabled: true,
          setEnabled: vi.fn(),
          paused: false,
          send: vi.fn(),
        }),
      );
      expect(markup).toContain("pulseCombined");
      expect(markup).toContain("pulseV42");
      expect(markup).toContain("V4.2 EMA + Fib Enhanced");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
