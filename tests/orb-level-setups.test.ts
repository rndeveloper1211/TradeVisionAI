import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OrbProSettings } from "../src/renderer/features/browser/OrbProPanel";
import type { Candle } from "../src/shared/chart-strategies";
import { backtestPlan } from "../src/main/browser/toolbar-backtest";
import { flashMarks } from "../src/main/browser/flash";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
import {
  drawOrbWeeks,
  summarizeOrbWeeks,
} from "../src/shared/research/orb-weekly";
import { levelSetupNames } from "../src/shared/research/orb-level-setups";
import {
  orbProConfigSchema,
  orbProPresets,
  runOrbProStrategy,
} from "../src/shared/research/orb-pro";

const day = dateOpen("2025-01-02");
const protectedPreset = orbProConfigSchema.parse(orbProPresets.intraday.patch);
// Existing geometry fixtures check the original entry candle.
const config = {
  ...protectedPreset,
  minLevelRewardRisk: 0,
  confirmLevelNextCandle: false,
};

function session(step = 300) {
  const prior = Array.from({ length: 22500 / step }, (_, i) => ({
    time: day - 86400 + i * step,
    open: 24020,
    high: 24030,
    low: 23970,
    close: 24020,
  }));
  const opening = Array.from({ length: 900 / step }, (_, i) => ({
    time: day + i * step,
    open: 24060,
    high: 24100,
    low: 24000,
    close: 24020,
  }));
  const rows: [number, number, number, number][] = [
    [24020, 24021, 23989, 23990], // breakdown
    [23990, 23995, 23975, 23976],
    [23976, 24010, 23976, 24008], // reclaim
    [24008, 24052, 24006, 24049],
    [24049, 24051, 24025, 24027], // midpoint rejection
    [24027, 24028, 24000, 24009],
    [24009, 24014, 24002, 24005],
    [24005, 24012, 23999, 24010],
    [24010, 24011, 24001, 24004],
    [24004, 24005, 23991, 23994], // second breakdown
    [23976, 23986, 23964, 23983], // PDL bounce
    [23983, 24000, 23980, 24000],
  ];
  const post: Candle[] = rows.map(([open, high, low, close], i) => ({
    time: day + 900 + i * step,
    open,
    high,
    low,
    close,
  }));
  return { prior, opening, post, bars: [...prior, ...opening, ...post] };
}

describe("level entry protection", () => {
  it("blocks a late confirmation when the remaining target reward is below 1R", () => {
    const { prior, opening, post } = session();
    const partial = [...prior, ...opening, ...post.slice(0, 2)];
    const options = {
      ...protectedPreset,
      levelSetups: ["1st ORB L Breakdown"] as const,
    };
    const guarded = { ...options, levelSetups: [...options.levelSetups] };
    const result = runOrbProStrategy(partial, 300, guarded);
    expect(result.signals).toEqual([]);
    expect(result.filterStats.lowLevelRewardRisk).toBe(1);
    expect(result.skippedSetups.at(-1)).toMatchObject({
      candleTime: post[1]!.time,
      reason: "lowLevelRewardRisk",
    });
  });

  it("uses the next closed candle for entry and rejects a trade touched by its stop first", () => {
    const { prior, opening, post } = session();
    const tape = [
      ...prior.map((bar) => ({ ...bar, low: 23950 })),
      ...opening,
      post[0]!,
      post[1]!,
    ];
    const options = orbProConfigSchema.parse({
      ...protectedPreset,
      levelSetups: ["1st ORB L Breakdown"],
    });
    expect(runOrbProStrategy(tape.slice(0, -1), 300, options).signals).toEqual(
      [],
    );
    const { signals } = runOrbProStrategy(tape, 300, options);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({
      entryBarTime: post[1]!.time,
      confirmed: post[1]!.time + 300,
      entry: post[1]!.close,
      target: 23950,
    });

    tape[tape.length - 1] = { ...post[1]!, high: 24002 };
    const invalidated = runOrbProStrategy(tape, 300, options);
    expect(invalidated.signals).toEqual([]);
    expect(invalidated.skippedSetups.at(-1)?.reason).toBe(
      "levelInvalidatedBeforeConfirmation",
    );
  });
});

describe("ORB VWAP confirmation", () => {
  it("uses same-session weighted prices and plots only the confirmed VWAP", () => {
    const { prior, opening, post } = session();
    const bars = [...prior, ...opening, ...post.slice(0, 1)].map((bar) => ({
      ...bar,
      volume: 10,
    }));
    const expected =
      [...opening, post[0]!].reduce(
        (sum, bar) => sum + (bar.high + bar.low + bar.close) / 3,
        0,
      ) / 4;
    const plan = flashMarks(
      {
        view: { symbol: "NIFTY", resolution: "5", from: day, to: day + 1200 },
        description: "NIFTY 50",
        rows: bars.map((b) => [
          b.time,
          b.open,
          b.high,
          b.low,
          b.close,
          b.volume,
        ]),
      },
      day + 1202,
      10,
      ["orb"],
      true,
      {
        orbPro: { ...config, rangeMinutes: 30, vwapConfirmation: "required" },
      },
    );
    expect(plan.insight.orbProVwap).toBeCloseTo(expected, 8);
    expect(plan.insight.orbProSignals?.[0]).toMatchObject({
      setupKind: "1st ORB L Breakdown",
      vwap: Math.round(expected * 100) / 100,
    });
    expect(plan.marks.some((mark) => mark.text === "Session VWAP")).toBe(true);
  });

  it("blocks an opposing close and never treats missing volume as confirmation", () => {
    const { bars, opening, post } = session();
    const reclaim = {
      ...config,
      levelSetups: ["ORB L Reclaim"] as ["ORB L Reclaim"],
    };
    const tape = bars.filter((bar) => bar.time <= post[2]!.time);
    const weighted = tape.map((bar) => ({
      ...bar,
      volume: bar.time === opening[0]!.time ? 1000 : 1,
    }));
    const opposed = runOrbProStrategy(weighted, 300, {
      ...reclaim,
      vwapConfirmation: "required",
    });
    expect(opposed.signals).toHaveLength(0);
    expect(opposed.filterStats.vwapMismatch).toBe(1);
    const withoutVolume = weighted.map((bar) =>
      bar.time === opening[1]!.time ? { ...bar, volume: undefined } : bar,
    );
    const required = runOrbProStrategy(withoutVolume, 300, {
      ...reclaim,
      vwapConfirmation: "required",
    });
    expect(required.signals).toHaveLength(0);
    expect(required.filterStats.vwapUnavailable).toBe(1);
    const optional = runOrbProStrategy(withoutVolume, 300, {
      ...reclaim,
      vwapConfirmation: "whenAvailable",
    });
    expect(optional.signals).toHaveLength(1);
    expect(optional.signals[0]?.vwap).toBeUndefined();
    expect(optional.signals[0]?.tags).toContain("VWAP unavailable");
  });
});

it("counts weekly exit types independently and keeps dates aligned to Monday IST", () => {
  const monday = dateOpen("2026-12-28");
  const followingMonday = dateOpen("2027-01-04");
  const friday = dateOpen("2027-01-01");
  const weeks = summarizeOrbWeeks(
    [friday, followingMonday, monday, monday],
    [
      { day: monday, outcome: "target", points: 15 },
      { day: monday, outcome: "stop", points: -10 },
      { day: friday, outcome: "breakeven", points: 0 },
      { day: friday, outcome: "breakeven", partialBooked: true, points: 5 },
      { day: friday, outcome: "expired", points: -1.25 },
      { day: friday, outcome: "ambiguous" },
      { day: friday, outcome: "no-entry" },
      { day: monday - 86400, outcome: "stop", points: -50 },
    ],
  );
  expect(weeks).toEqual([
    expect.objectContaining({
      monday,
      sessions: 2,
      trades: 6,
      targets: 1,
      stops: 1,
      breakeven: 1,
      partialBreakeven: 1,
      timeExits: 1,
      unresolved: 1,
      netPoints: 8.75,
    }),
    expect.objectContaining({
      monday: followingMonday,
      sessions: 1,
      trades: 0,
      netPoints: 0,
    }),
  ]);
  const bar = { time: friday, open: 100, high: 103, low: 99, close: 102 };
  const [mark] = drawOrbWeeks(weeks, [bar]);
  expect(mark?.text).toContain("6 trades · TGT 1 · SL 1");
  expect(mark?.points[0]).toMatchObject({ time: bar.time });
});

describe("automatic ORB history", () => {
  function replay(step = 300) {
    const { bars, opening, post } = session(step);
    for (
      let time = bars.at(-1)!.time + step;
      time < day + 22500;
      time += step
    ) {
      bars.push({ time, open: 24000, high: 24003, low: 23998, close: 24000 });
    }
    const next = day + 86400;
    bars.push(
      ...[...opening, post[0]!].map((b) => ({ ...b, time: b.time + 86400 })),
    );
    function plan(
      from = day,
      clean = true,
      autoBacktest = true,
      reference?: Candle[],
      to = bars.at(-1)!.time,
    ) {
      return flashMarks(
        {
          view: {
            symbol: "NIFTY",
            resolution: String(step / 60),
            from,
            to,
          },
          description: "NIFTY 50",
          rows: bars.map((b) => [b.time, b.open, b.high, b.low, b.close]),
        },
        next + 900 + step + 2,
        10,
        ["orb"],
        clean,
        {
          orbPro: { ...config, autoBacktest },
          reference,
        },
      );
    }
    return { bars, next, plan };
  }

  it.each([60, 300])(
    "separates complete sessions from live trades and draws past signals at %is",
    (step) => {
      const { next, plan } = replay(step);
      for (const clean of [true, false]) {
        const { insight, marks } = plan(day, clean);
        const history = insight.orbAutoBacktest!;
        expect(history.weeks[0]).toMatchObject({
          trades: 5,
          targets: 4,
          stops: 1,
        });
        expect(marks.some((m) => m.text.startsWith("ORB week "))).toBe(true);
        expect(history.days).toEqual([day - 86400, day]);
        expect(history.missingPdl).toEqual([day - 86400]);
        expect(history.signals.map((s) => s.setupKind)).toEqual(
          levelSetupNames,
        );
        expect(history.summary).toMatchObject({
          totalTrades: 5,
          wins: 4,
          losses: 1,
          active: 0,
        });
        expect(insight.orbProSignals?.map((s) => s.day)).toEqual([next]);
        expect(insight.orbProSummary?.active).toBe(1);
        const past = marks.filter((m) => m.points[0]!.time < next);
        expect(
          past
            .filter((m) => m.shape.startsWith("arrow"))
            .map((m) => m.points[0]!.time),
        ).toEqual(history.signals.map((s) => s.entryBarTime));
        expect(past.filter((m) => m.text === "Target Hit")).toHaveLength(4);
        expect(past.filter((m) => m.text === "SL Hit")).toHaveLength(1);
        expect(
          past.every((m) => m.points.every((p) => p.time < day + 22500)),
        ).toBe(true);
        expect(
          past.find((m) => m.text.startsWith("ORB Low"))?.points[1]?.time,
        ).toBe(day + 22500 - step);
      }
    },
  );

  it("completes historical backtests beyond the viewport without drawing future markers", () => {
    const { plan } = replay();
    const endOfView = day + 900;
    const { insight, marks } = plan(day, true, true, undefined, endOfView);
    expect(insight.orbAutoBacktest?.days).toContain(day);
    expect(insight.orbAutoBacktest?.summary).toMatchObject({
      totalTrades: 5,
      wins: 4,
      losses: 1,
      active: 0,
    });
    expect(marks.some((mark) => mark.shape === "arrow_down")).toBe(true);
    expect(
      marks.every((mark) =>
        mark.points.every((point) => point.time <= endOfView),
      ),
    ).toBe(true);
  });

  it("keeps SL, target and exit visible if the entry candle is off-screen", () => {
    const { plan } = replay();
    const result = plan(day + 1200);
    const first = result.insight.orbAutoBacktest!.signals[0]!;
    expect(
      result.marks.some(
        (mark) =>
          mark.shape === "arrow_down" &&
          mark.points[0]?.time === first.entryBarTime,
      ),
    ).toBe(false);
    expect(result.marks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          text: "SL Hit",
          points: [{ time: first.settlement.exitTime, price: first.stop }],
        }),
        expect.objectContaining({
          text: `SL ${first.stop.toFixed(2)}`,
          points: [
            { time: day + 1200, price: first.stop },
            {
              time: first.settlement.exitTime,
              price: first.stop,
            },
          ],
        }),
      ]),
    );
  });

  it("draws the newest closed entry without anchoring marks to a future candle", () => {
    const { next, plan } = replay();
    const { insight, marks } = plan(next);
    const trade = insight.orbProSignals![0]!;
    expect(trade.entryBarTime).toBe(insight.last);
    expect(
      marks.some((mark) =>
        mark.text.startsWith(`Entry ${trade.entry.toFixed(2)}`),
      ),
    ).toBe(true);
    expect(
      marks.some((mark) => mark.text === `SL ${trade.stop.toFixed(2)}`),
    ).toBe(true);
    expect(
      marks.every((mark) =>
        mark.points.every((point) => point.time <= insight.last),
      ),
    ).toBe(true);
  });

  it("reports the first failed filter for a skipped candidate", () => {
    const { bars, post } = session();
    const result = runOrbProStrategy(bars, 300, {
      ...config,
      requireBreakoutMarginPct: 0.001,
    });
    expect(result.skippedSetups).toContainEqual({
      day,
      candleTime: post[0]!.time,
      setupKind: "1st ORB L Breakdown",
      reason: "weakBreakMargin",
    });
    expect(
      result.signals.some((s) => s.setupKind === "1st ORB L Breakdown"),
    ).toBe(false);
  });

  it("shows loaded days in the report when only the live session is visible", () => {
    const { plan, next } = replay();
    const { insight, marks } = plan(next);
    expect(marks.every((m) => m.points[0]!.time >= next)).toBe(true);
    const html = renderToStaticMarkup(
      createElement(OrbProSettings, {
        config,
        signals: insight.orbProSignals!,
        ranges: insight.orbProRanges!,
        history: insight.orbAutoBacktest,
        onChange: () => {},
        onClose: () => {},
      }),
    );
    expect(html).toContain("2025-01-02");
    expect(html).toContain("Chart data only");
    expect(html).toContain("Entry candle (IST)");
    expect(html).toContain("Week-wise ORB backtest");
    expect(html).toContain("Target hits");
    expect(html).toContain("09:30");
    expect(html).toContain("09:35");
    expect(html).toContain("4W / 1L");
  });

  it("can switch off automatic history without losing the latest session", () => {
    const { plan, next } = replay();
    const { insight, marks } = plan(day, true, false);
    expect(insight.orbAutoBacktest).toBeUndefined();
    expect(insight.orbProSignals).toHaveLength(1);
    expect(marks.every((m) => m.points[0]!.time >= next)).toBe(true);
  });

  it("excludes mismatches and preserves valid days across data gaps", () => {
    const { plan, bars, next } = replay();
    const ref = bars.map((b) =>
      b.time === day ? { ...b, high: b.high + 10 } : b,
    );
    const mismatch = plan(day, true, true, ref).insight.orbAutoBacktest!;
    expect(mismatch.source).toBe("rest");
    expect(mismatch.days).toEqual([day - 86400]);
    expect(mismatch.signals).toEqual([]);
    expect(mismatch.skipped).toBe(1);
    bars.splice(
      bars.findIndex((b) => b.time === next + 300),
      1,
    );
    const broken = plan();
    expect(broken.insight.orbAutoBacktest?.summary.totalTrades).toBe(5);
    expect(broken.insight.orbProSignals).toBeUndefined();
  });
});

describe("5 Intraday Setups", () => {
  it.each([60, 300])(
    "uses actual levels for all five entries on %is bars",
    (step) => {
      const { bars } = session(step);
      const { signals, summary } = runOrbProStrategy(bars, step, config);
      expect(signals.map((s) => s.setupKind)).toEqual(levelSetupNames);
      expect(
        signals.map((s) => [
          s.side,
          s.entry,
          s.stop,
          s.target,
          s.settlement.outcome,
        ]),
      ).toEqual([
        [-1, 23990, 24001, 23970, "stop"],
        [1, 24008, 23974, 24050, "target"],
        [-1, 24027, 24053, 24000, "target"],
        [-1, 23994, 24015, 23970, "target"],
        [1, 23983, 23963, 24000, "target"],
      ]);
      for (const s of signals) {
        expect(s.slSource).toBe("level");
        expect(s.rewardRatio).toBeCloseTo(
          Math.abs(s.entry - s.target) / s.risk,
          2,
        );
        expect(summary.bySetup[s.setupKind].trades).toBe(1);
        const prefix = bars.filter((bar) => bar.time < s.confirmed);
        const atEntry = runOrbProStrategy(prefix, step, config).signals.at(-1);
        expect(atEntry).toMatchObject({
          id: s.id,
          stop: s.stop,
          target: s.target,
          settlement: { outcome: "active" },
        });
      }
    },
  );

  it.each(levelSetupNames)("detects %s independently", (kind) => {
    const { bars } = session();
    const { signals } = runOrbProStrategy(bars, 300, {
      ...config,
      levelSetups: [kind],
    });
    expect(signals.map((s) => s.setupKind)).toEqual([kind]);
  });

  it("shows the preset and individual switches in Flash settings", () => {
    const html = renderToStaticMarkup(
      createElement(OrbProSettings, {
        config,
        signals: [],
        ranges: [],
        onChange: () => {},
        onClose: () => {},
      }),
    );
    expect(html).toContain("5 Intraday Setups");
    expect(html).toContain("Max ORB / ATR");
    expect(config).toMatchObject({
      requireGapAlignment: false,
      requirePdhPdlConfluence: false,
      requireSuperLevel: false,
    });
    for (const kind of levelSetupNames) expect(html).toContain(kind);
    for (const [key, preset] of Object.entries(orbProPresets)) {
      if (key !== "intraday") expect(preset.patch.levelSetups).toEqual([]);
    }
  });

  it("allows one reclaim per session and resets for the next day", () => {
    const { opening, post } = session();
    const rows = [...opening, ...post, ...post.slice(0, 4)].map((bar, i) => ({
      ...bar,
      time: day + i * 300,
    }));
    const nextDay = rows.map((bar) => ({ ...bar, time: bar.time + 86400 }));
    const result = runOrbProStrategy([...rows, ...nextDay], 300, {
      ...config,
      levelSetups: ["ORB L Reclaim"],
    });
    expect(result.signals.map((s) => s.day)).toEqual([day, day + 86400]);
  });

  it("does not invent PDL or trade across gaps", () => {
    const { opening, post } = session();
    const run = (bars: Candle[]) =>
      runOrbProStrategy([...opening, ...bars], 300, config);
    expect(run(post).signals.map((s) => s.setupKind)).toEqual([
      "ORB L Reclaim",
      "Mid-Range Rejection",
    ]);
    expect(run(post.slice(1)).signals).toHaveLength(0);
  });

  it("requires a tight base, a rejection wick and unspent downside to PDL", () => {
    const { bars, post } = session();
    post[7]!.high = 24040;
    post[10]!.open = 23965;
    const run = () =>
      runOrbProStrategy(bars, 300, config).signals.map((s) => s.setupKind);
    expect(run()).toEqual(levelSetupNames.slice(0, 3));
    post[0]!.close = 23968;
    post[0]!.low = 23967;
    expect(run()).not.toContain("1st ORB L Breakdown");
  });

  it("honours the daily stop and risk cap even when using level targets", () => {
    const { bars } = session();
    const stopped = runOrbProStrategy(bars, 300, {
      ...config,
      stopDayAfterLoss: true,
    });
    expect(stopped.signals).toHaveLength(1);
    expect(stopped.filterStats.stopAfterLoss).toBeGreaterThan(0);
    const capped = runOrbProStrategy(bars, 300, {
      ...config,
      maxRiskPct: 0.0005,
    });
    expect(capped.signals).toHaveLength(1);
    expect(capped.filterStats.riskCap).toBeGreaterThan(0);
  });

  it("keeps the chart entries and exits in the verified toolbar backtest", () => {
    const { bars } = session();
    const end = day + 22500;
    for (let time = bars.at(-1)!.time + 300; time < end; time += 300) {
      bars.push({ time, open: 24000, high: 24003, low: 23998, close: 24000 });
    }
    const { report, marks } = backtestPlan(
      {
        type: "chartBacktest",
        tab: "test",
        flashHistory: "chart",
        draw: true,
        from: "2025-01-02",
        to: "2025-01-02",
        layers: ["orb", "bigbar", "fvg", "scalp", "sweep"],
        orbPro: config,
      },
      {
        symbol: "NIFTY",
        description: "NIFTY 50",
        tab: "test",
        view: { resolution: "5", from: day, to: end },
        bars,
        reference: bars,
        asOf: end + 2,
        minutes: undefined,
        developing: undefined,
        comparison: undefined,
        legend: undefined,
      },
    );
    expect(report.orbProSignals?.map((s) => s.setupKind)).toEqual(
      levelSetupNames,
    );
    expect(report.trades.map((t) => [t.stop, t.target])).toEqual(
      runOrbProStrategy(bars, 300, config).signals.map((s) => [
        s.stop,
        s.target,
      ]),
    );
    expect(marks.filter((m) => m.shape.startsWith("arrow"))).toHaveLength(5);
    expect(marks.every((mark) => mark.group === "orb")).toBe(true);
  });

  it("draws named Flash arrows and avoids duplicate generic entries", () => {
    const { bars } = session();
    const plan = flashMarks(
      {
        view: {
          symbol: "NIFTY",
          resolution: "5",
          from: day,
          to: bars.at(-1)!.time,
        },
        description: "NIFTY 50",
        rows: bars.map((b) => [b.time, b.open, b.high, b.low, b.close]),
      },
      day + 22500,
      10,
      ["orb"],
      false,
      {
        orbPro: { ...config, enableBreakout: true },
      },
    );
    expect(plan.insight.orbProSummary?.totalTrades).toBe(5);
    for (const kind of levelSetupNames) {
      expect(plan.marks.some((m) => m.text.startsWith(kind))).toBe(true);
    }
  });
});
