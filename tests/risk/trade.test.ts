import { describe, expect, it } from "vitest";
import {
  advancePaperTrade,
  closePaperTradeAtQuote,
  defaultTradeConfig,
  openPaperTrade,
  tradeExposure,
  type TradeConfig,
  type PaperTradeState,
} from "../../src/shared/risk";
import { at, candle, contractId, history } from "./fixtures";
const open = (patch: Partial<TradeConfig> = {}, stop?: number) =>
  openPaperTrade({
    tradeId: "one",
    contractId,
    entrySec: at,
    durationSec: 60,
    entryPaise: 10000,
    config: { ...defaultTradeConfig(10), ...patch },
    initialStopPaise: stop,
    history,
  });
const advance = (
  t: PaperTradeState,
  i: number,
  o: number,
  h: number,
  l: number,
  c: number,
) => advancePaperTrade(t, candle(i, o, h, l, c), at + (i + 1) * 60);

describe("multi-lot paper trade", () => {
  it("uses configurable research defaults", () => {
    const state = open();
    expect(state).toMatchObject({
      remainingLots: 2,
      stopPaise: 9500,
      target1Paise: 10700,
      target2Paise: 11500,
    });
    expect(
      open(
        {
          lots: 3,
          target1Lots: 2,
          target1DistancePaise: 900,
          target2DistancePaise: 1800,
        },
        9300,
      ),
    ).toMatchObject({
      remainingLots: 3,
      stopPaise: 9300,
      target1Paise: 10900,
      target2Paise: 11800,
    });
  });
  it("books a partial once and remaining lot at T2 with fixed fees and per-unit per-fill slip", () => {
    const start = open({
      slipPerUnitPerFillPaise: 10,
      roundTripFeesPaise: 100,
    });
    expect(tradeExposure(start)).toEqual({
      remainingLots: 2,
      realizedNetPaise: -100,
      unrealizedNetPaise: -400,
      reservedRiskPaise: 10400,
      reservedCashPaise: 200200,
    });
    const first = advance(start, 0, 10000, 10800, 9900, 10700);
    expect(first).toMatchObject({
      remainingLots: 1,
      target1Hit: true,
      realizedNetPaise: 6700,
      stopPaise: 9500,
    });
    const second = advance(first, 1, 10700, 11000, 10600, 10800);
    expect(second.exits).toHaveLength(1);
    const end = advance(second, 2, 10800, 11500, 10700, 11500);
    expect(end).toMatchObject({ remainingLots: 0, realizedNetPaise: 21500 });
    expect(end.exits.map((e) => [e.reason, e.lots, e.fillPaise])).toEqual([
      ["TARGET_1", 1, 10690],
      ["TARGET_2", 1, 11490],
    ]);
    expect(tradeExposure(end)).toMatchObject({
      reservedRiskPaise: 0,
      reservedCashPaise: 0,
      unrealizedNetPaise: 0,
    });
    expect(start.remainingLots).toBe(2);
  });
  it("allows one lot and disables partial booking", () => {
    const end = advance(
      open({ lots: 1, target1Lots: 0 }),
      0,
      10000,
      11500,
      9900,
      11000,
    );
    expect(end.exits.map((e) => e.reason)).toEqual(["TARGET_2"]);
    expect(end.realizedNetPaise).toBe(15000);
  });
  it("stop first when an intrabar target and stop both touch", () => {
    const end = advance(open(), 0, 10000, 11600, 9500, 11000);
    expect(end.ambiguousBars).toBe(1);
    expect(end.exits).toMatchObject([
      { reason: "STOP", lots: 2, referencePaise: 9500 },
    ]);
    expect(end.realizedNetPaise).toBe(-10000);
  });
  it("gap down fills at worse open; target gap is capped and partial guaranteed", () => {
    const first = advance(open(), 0, 10000, 10500, 9600, 10000);
    const down = advance(first, 1, 9200, 11600, 9100, 10000);
    expect(down.exits).toMatchObject([
      { reason: "STOP", lots: 2, referencePaise: 9200, atOpen: true },
    ]);
    expect(down.realizedNetPaise).toBe(-16000);
    const up = advance(first, 1, 12000, 12200, 9000, 9100);
    expect(up.exits.map((e) => [e.reason, e.referencePaise, e.atOpen])).toEqual(
      [
        ["TARGET_1", 10700, true],
        ["TARGET_2", 11500, true],
      ],
    );
  });
  it("opening T1 occurs before intrabar stop for remaining lot", () => {
    const first = advance(open(), 0, 10000, 10500, 9600, 10000);
    const end = advance(first, 1, 10800, 11600, 9300, 9600);
    expect(end.exits.map((e) => [e.reason, e.lots, e.atOpen])).toEqual([
      ["TARGET_1", 1, true],
      ["STOP", 1, false],
    ]);
    expect(end.ambiguousBars).toBe(1);
  });
  it("activates break-even next candle, never retrospectively", () => {
    const start = open({
      breakEvenAfterTarget1: true,
      slipPerUnitPerFillPaise: 10,
      breakEvenOffsetPaise: 20,
    });
    const first = advance(start, 0, 10000, 10800, 9600, 10600);
    expect(first.remainingLots).toBe(1);
    expect(first.stopPaise).toBe(10030);
    const end = advance(first, 1, 10600, 10900, 10030, 10200);
    expect(end.exits[1]).toMatchObject({
      reason: "STOP",
      referencePaise: 10030,
      fillPaise: 10020,
    });
  });
  it("trails after T1 and never loosens next-bar stop", () => {
    const start = open({
      trailAfterTarget1: { method: { kind: "FIXED", distancePaise: 500 } },
    });
    const pre = advance(start, 0, 10000, 10600, 9700, 10400);
    expect(pre.stopPaise).toBe(9500);
    const first = advance(pre, 1, 10400, 11000, 10000, 10800);
    expect(first.stopPaise).toBe(10500);
    expect(first.remainingLots).toBe(1);
    const next = advance(first, 2, 10800, 11100, 10700, 10900);
    expect(next.stopPaise).toBe(10600);
    const end = advance(next, 3, 10400, 11300, 10300, 10900);
    expect(end.exits[1]).toMatchObject({
      reason: "STOP",
      referencePaise: 10400,
      atOpen: true,
    });
  });
  it("exits exactly at configured time, after earlier protective triggers", () => {
    const start = open({ maxHoldSec: 60 });
    const end = advance(start, 0, 10000, 10600, 9600, 10300);
    expect(end.exits).toMatchObject([
      { reason: "TIME", lots: 2, referencePaise: 10300, observedSec: at + 60 },
    ]);
    const stopped = advance(start, 0, 10000, 10600, 9500, 10300);
    expect(stopped.exits[0]?.reason).toBe("STOP");
    expect(
      advancePaperTrade(end, candle(1, 10000, 10000, 10000, 10000), at + 120),
    ).toBe(end);
  });
  it("rejects incomplete, duplicate, missing, mismatched and wrong entry candles", () => {
    const s = open();
    expect(() =>
      advancePaperTrade(s, candle(0, 10000, 10600, 9600, 10300), at + 59),
    ).toThrow(RangeError);
    expect(() => advance(s, 1, 10000, 10600, 9600, 10300)).toThrow(RangeError);
    expect(() => advance(s, 0, 10001, 10600, 9600, 10300)).toThrow(RangeError);
    expect(() =>
      advancePaperTrade(
        s,
        candle(0, 10000, 10600, 9600, 10300, "wrong"),
        at + 60,
      ),
    ).toThrow(RangeError);
    const next = advance(s, 0, 10000, 10600, 9600, 10300);
    expect(() => advance(next, 0, 10000, 10600, 9600, 10300)).toThrow(
      RangeError,
    );
  });
  it.each([
    { lots: 0 },
    { lots: 1, target1Lots: 1 },
    { target1DistancePaise: 1500 },
    { unitsPerLot: 0 },
    { initialStopDistancePaise: 10000 },
    { maxHoldSec: 61 },
    { slipPerUnitPerFillPaise: -1 },
    { roundTripFeesPaise: 0.5 },
    { unitsPerLot: Number.MAX_SAFE_INTEGER },
  ])("rejects invalid config %j", (patch) =>
    expect(() => open(patch)).toThrow(RangeError),
  );
  it("adverse sell slippage floors at zero", () => {
    const s = open({ slipPerUnitPerFillPaise: 100 });
    const first = advance(s, 0, 10000, 10500, 9600, 10000);
    const end = advance(first, 1, 50, 90, 10, 60);
    expect(end.exits[0]?.fillPaise).toBe(0);
  });
});

describe("explicit protective exit and session deadline", () => {
  it("liquidates on a fresh premium quote even after a missing bar, never reconstructing candles", () => {
    const opened = advance(
      open({ roundTripFeesPaise: 100, slipPerUnitPerFillPaise: 10 }),
      0,
      10000,
      10500,
      9600,
      10000,
    );
    const quote = {
      kind: "OPTION_PREMIUM",
      contractId,
      quoteSec: at + 180,
      nowSec: at + 185,
      premiumPaise: 9200,
      maxQuoteAgeSec: 5,
    } as const;
    const end = closePaperTradeAtQuote(opened, quote);
    expect(end.remainingLots).toBe(0);
    expect(end.realizedNetPaise).toBe(-16500);
    expect(end.exits[0]).toMatchObject({
      reason: "PROTECTIVE",
      referencePaise: 9200,
      observedSec: at + 185,
      quoteSec: at + 180,
    });
    expect(end.history).toEqual(opened.history);
    expect(closePaperTradeAtQuote(end, quote)).toBe(end);
    for (const invalid of [
      { quoteSec: at + 179 },
      { quoteSec: at + 186 },
      { quoteSec: at },
      { contractId: "wrong" },
      { premiumPaise: 0 },
    ]) {
      expect(() =>
        closePaperTradeAtQuote(opened, { ...quote, ...invalid }),
      ).toThrow(RangeError);
    }
  });
  it("uses an earlier aligned absolute session deadline", () => {
    const state = openPaperTrade({
      tradeId: "one",
      contractId,
      entrySec: at,
      durationSec: 60,
      entryPaise: 10000,
      config: defaultTradeConfig(10),
      exitBySec: at + 60,
    });
    expect(state.deadlineSec).toBe(at + 60);
    expect(advance(state, 0, 10000, 10600, 9600, 10300).exits[0]?.reason).toBe(
      "TIME",
    );
    expect(() =>
      openPaperTrade({
        tradeId: "one",
        contractId,
        entrySec: at,
        durationSec: 60,
        entryPaise: 10000,
        config: defaultTradeConfig(10),
        exitBySec: at + 1,
      }),
    ).toThrow(RangeError);
  });
});

describe("observation timing and slippage-aware triggers", () => {
  it("does not treat an adverse entry fill as an observed premium high", () => {
    const state = open({
      slipPerUnitPerFillPaise: 1000,
      trailFromEntry: { method: { kind: "FIXED", distancePaise: 500 } },
    });
    const next = advance(state, 0, 10000, 10400, 9600, 10200);
    expect(next.highWaterPaise).toBe(10400);
    expect(next.stopPaise).toBe(9500);
  });
  it("separates modeled opening event from when a completed candle is observed", () => {
    const first = advancePaperTrade(
      open(),
      candle(0, 10000, 10500, 9600, 10000),
      at + 120,
    );
    expect(() =>
      advancePaperTrade(first, candle(1, 9200, 9300, 9100, 9200), at + 119),
    ).toThrow(RangeError);
    const end = advancePaperTrade(
      first,
      candle(1, 9200, 9300, 9100, 9200),
      at + 180,
    );
    expect(end.exits[0]).toMatchObject({
      reason: "STOP",
      atOpen: true,
      eventSec: at + 60,
      observedSec: at + 180,
    });
  });
});
