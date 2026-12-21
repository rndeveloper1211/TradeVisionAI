import { describe, expect, it } from "vitest";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
import {
  classifyMarketRegime,
  compareBacktestStrategies,
  dailyRoutineConfig,
  evaluateDailyRules,
  getSessionPhase,
  niftyPresetGuides,
} from "../src/shared/research/daily-playbook";
import {
  defaultOrbProConfig,
  orbProConfigSchema,
  type OrbProSignal,
} from "../src/shared/research/orb-pro";
import {
  bigBarEmaConfigSchema,
  defaultBigBarEmaConfig,
  type BigBarEmaSignal,
} from "../src/shared/research/big-bar-ema";

describe("getSessionPhase", () => {
  const open = dateOpen("2025-01-02");

  it("maps every IST market window accurately", () => {
    expect(getSessionPhase(open - 60).id).toBe("pre");
    expect(getSessionPhase(open + 300).id).toBe("opening"); // 09:20
    expect(getSessionPhase(open + 900).id).toBe("prime"); // 09:30
    expect(getSessionPhase(open + 9000).id).toBe("lunch"); // 11:45
    expect(getSessionPhase(open + 14400).id).toBe("afternoon"); // 13:15
    expect(getSessionPhase(open + 19800).id).toBe("closing"); // 14:45
    expect(getSessionPhase(open + 22500).id).toBe("closed"); // 15:30
  });
});

describe("classifyMarketRegime", () => {
  const open = dateOpen("2025-01-02");

  it("identifies opening wait, lunch chop, gap-exhausted, trending, range-trap, and balanced", () => {
    expect(classifyMarketRegime({ timeSec: open + 300 }).action).toBe("wait");
    expect(classifyMarketRegime({ timeSec: open + 9600 }).label).toBe("Lunch Chop");
    expect(
      classifyMarketRegime({
        timeSec: open + 1800,
        range: {
          day: open,
          from: open,
          to: open + 900,
          high: 24500,
          low: 24400,
          mid: 24450,
          width: 100,
          widthPct: 0.004,
          band: 5,
          gapDir: "up",
          status: "gap-exhausted",
        },
      }).label,
    ).toBe("Gap Exhausted");
    expect(
      classifyMarketRegime({
        timeSec: open + 1800,
        close: 24200,
        ema9: 24190,
        ema15: 24170,
        adx: 24,
      }).id,
    ).toBe("trending");
    expect(
      classifyMarketRegime({
        timeSec: open + 1800,
        adx: 12,
      }).id,
    ).toBe("range-trap");
    expect(
      classifyMarketRegime({
        timeSec: open + 1800,
        adx: 17,
        close: 24200,
        ema9: 24199,
        ema15: 24198,
      }).id,
    ).toBe("balanced");
  });
});

describe("evaluateDailyRules", () => {
  const open = dateOpen("2025-01-02");
  const mockOrb = (id: string, outcome: "target" | "stop", points: number) =>
    ({
      id,
      day: open,
      settlement: { outcome, points, trailedToBreakeven: false },
    }) as OrbProSignal;
  const mockBb = (id: string, outcome: "target" | "stop", points: number) =>
    ({
      id,
      day: open,
      settlement: { outcome, points, trailedToBreakeven: false },
    }) as BigBarEmaSignal;

  it("tracks ready, caution, daily cap, and stop-after-1-SL cleanly", () => {
    expect(evaluateDailyRules([], [], open, 2, true).status).toBe("active");
    expect(
      evaluateDailyRules([mockOrb("o1", "target", 25)], [], open, 2, true)
        .status,
    ).toBe("caution");
    expect(
      evaluateDailyRules(
        [mockOrb("o1", "target", 25)],
        [mockBb("b1", "target", 30)],
        open,
        2,
        true,
      ),
    ).toMatchObject({
      status: "limit",
      tradesToday: 2,
      winsToday: 2,
      pnlToday: 55,
    });
    expect(
      evaluateDailyRules([mockOrb("o1", "stop", -20)], [], open, 2, true),
    ).toMatchObject({
      status: "stopped-loss",
      lossesToday: 1,
      pnlToday: -20,
    });
  });
});

describe("compareBacktestStrategies", () => {
  const d1 = dateOpen("2025-01-01");
  const d2 = dateOpen("2025-01-02");

  it("groups ORB & ORB Reversal and computes Green/Red days, Max DD, PF", () => {
    const rows = compareBacktestStrategies([
      { strategy: "15m ORB", confirmed: d1 + 1200, points: 40 },
      { strategy: "15m ORB Reversal", confirmed: d2 + 1200, points: -20 },
      { strategy: "Big Bar", confirmed: d1 + 1500, points: 10 },
      { strategy: "Big Bar", confirmed: d2 + 1500, points: 20 },
    ]);
    const bb = rows.find((r) => r.key === "Big Bar")!;
    const orb = rows.find((r) => r.key === "15m ORB")!;
    expect(bb).toMatchObject({
      trades: 2,
      greenDays: 2,
      redDays: 0,
      pnl: 30,
      winRate: 100,
    });
    expect(orb).toMatchObject({
      label: "15m ORB (All)",
      trades: 2,
      greenDays: 1,
      redDays: 1,
      pnl: 20,
      maxDrawdown: 20,
      profitFactor: 2,
      winRate: 50,
    });
  });
});

describe("dailyRoutineConfig & niftyPresetGuides", () => {
  it("produces schema-valid configs matching the daily hard rules", () => {
    const routine = dailyRoutineConfig();
    expect(orbProConfigSchema.safeParse(routine.orbPro).success).toBe(true);
    expect(bigBarEmaConfigSchema.safeParse(routine.bigBarEma).success).toBe(
      true,
    );
    expect(routine.orbPro.maxSignalsPerDay).toBe(2);
    expect(routine.orbPro.stopDayAfterLoss).toBe(true);
    expect(routine.orbPro.skipLunchChop).toBe(true);
    expect(routine.bigBarEma.maxSignalsPerDay).toBe(2);
    expect(routine.bigBarEma.stopDayAfterLoss).toBe(true);
    expect(routine.bigBarEma.skipLunchChop).toBe(true);

    for (const guide of niftyPresetGuides) {
      if (guide.orbPatch) {
        expect(
          orbProConfigSchema.safeParse({
            ...defaultOrbProConfig,
            ...guide.orbPatch,
          }).success,
        ).toBe(true);
      }
      if (guide.bigBarPatch) {
        expect(
          bigBarEmaConfigSchema.safeParse({
            ...defaultBigBarEmaConfig,
            ...guide.bigBarPatch,
          }).success,
        ).toBe(true);
      }
    }
  });
});
