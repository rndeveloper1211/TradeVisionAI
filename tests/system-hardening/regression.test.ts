import { describe, expect, it } from "vitest";
import {
  reservePaperEntry,
  createDailyRiskState,
  updateRiskPosition,
  setRiskHalt,
  type DailyLimits,
  type EntryRequest,
} from "../../src/shared/risk";
import { evaluateMarketIntelligence } from "../../src/shared/market-intelligence";
import {
  open,
  spot,
  sideways,
  bullishBreak,
  breakAt,
  breakoutCfg,
  attempt,
  signal,
  candle,
} from "../market-intelligence/fixtures";
import { AlgoSession, algoModes } from "../../src/shared/algo";
import { ManagedPaper, riskDefaults } from "../../src/shared/managed-paper";
import {
  initialPremium,
  parsePremium,
  csvHeader,
  type PremiumBar,
} from "../../src/shared/premium";
import {
  livePaperRecord,
  readLivePaperRecord,
  resumeLivePaper,
} from "../../src/shared/paper-recovery";
import type { Pair } from "../../src/shared/chain";
import {
  parameterSensitivity,
  summarize,
} from "../../src/shared/strategy-optimization";
import {
  candidate,
  objective,
  row,
  sessions,
} from "../strategy-optimization/fixtures";
import {
  simulateReferenceReport,
  referenceStatistics,
  walkForwardReferences,
  simulateReferences,
} from "../../src/shared/research/performance";
import { defaults } from "../../src/shared/research/config";
const baseRows = [...sideways(20), bullishBreak];
const reference = signal(
  "Intraday Momentum Breakout",
  1,
  breakAt,
  1004,
  attempt,
);
const decision = (
  rows = baseRows,
  previous?: ReturnType<typeof evaluateMarketIntelligence>["nextState"],
  asOfSec = breakAt,
  signals = [reference],
  config = breakoutCfg,
) =>
  evaluateMarketIntelligence({
    spot: spot(rows),
    asOfSec,
    signals,
    config,
    previous,
  });

describe("marked loss risk budget", () => {
  const limits: DailyLimits = {
    riskBps: 100,
    dailyLossLimitPaise: 30000,
    maxTrades: 5,
    maxConsecutiveLosses: 3,
    maxQuoteAgeSec: 10,
    cooldownSec: 60,
  };
  const req: EntryRequest = {
    tradeId: "a",
    contractId: "OPT",
    nowSec: open,
    quoteSec: open,
    capitalPaise: 2000000,
    cashBeforeReservationsPaise: 1000000,
    entryPaise: 10000,
    stopPaise: 9500,
    slipPerUnitPerFillPaise: 10,
    roundTripFeesPaise: 100,
    unitsPerLot: 10,
    maxLots: 2,
  };
  const marked = (mark: number) => {
    const first = reservePaperEntry(createDailyRiskState(open), req, limits);
    if (!first.allowed) throw Error("fixture");
    return updateRiskPosition(
      first.state,
      "a",
      1,
      {
        remainingLots: 2,
        realizedNetPaise: 0,
        unrealizedNetPaise: mark,
        reservedRiskPaise: 10500,
        reservedCashPaise: 200300,
      },
      open,
      limits,
    );
  };
  it("rejects 29000 marked loss + 10500 requested risk against 30000 cap", () =>
    expect(
      reservePaperEntry(marked(-29000), { ...req, tradeId: "b" }, limits),
    ).toMatchObject({ allowed: false, reason: "RISK_BUDGET" }));
  it("sizes with worse exposure but does not double count mark and reserved risk", () =>
    expect(
      reservePaperEntry(marked(-15000), { ...req, tradeId: "b" }, limits),
    ).toMatchObject({ allowed: true, lots: 2, modeledRiskPaise: 10500 }));
  it("gains do not erase reserved stop risk", () =>
    expect(
      reservePaperEntry(
        marked(10000),
        { ...req, tradeId: "b" },
        { ...limits, dailyLossLimitPaise: 15000 },
      ),
    ).toMatchObject({ allowed: false }));
  it("exact marked exposure at limit vetoes entry", () =>
    expect(
      reservePaperEntry(marked(-30000), { ...req, tradeId: "b" }, limits),
    ).toMatchObject({ allowed: false, reason: "DAILY_LOSS" }));
});
describe("causal market decisions", () => {
  it("recovers missing candle in same decision instead of sealing unknown", () => {
    const initial = decision(baseRows.slice(0, -1), undefined, breakAt, []);
    expect(initial.dataQuality.status).toBe("STALE_CANDLES");
    const recovered = decision(baseRows, initial.nextState);
    expect(recovered).toEqual(decision());
    expect(recovered.selection.decision).toBe("SELECT");
  });
  it("recovers the exact previous ready-state hysteresis path", () => {
    const earlier = decision(
      baseRows.slice(0, -1),
      undefined,
      breakAt - 60,
      [],
    );
    const missing = decision(
      baseRows.slice(0, -1),
      earlier.nextState,
      breakAt,
      [],
    );
    expect(decision(baseRows, missing.nextState)).toEqual(
      decision(baseRows, earlier.nextState),
    );
  });
  it("rejects a different candle's valid breakout evidence for direct momentum", () => {
    const bars = [...baseRows, candle(21, 1004, 1007, 1003, 1005)];
    const next = signal(
      "Intraday Momentum Breakout",
      1,
      breakAt + 60,
      1005,
      attempt,
    );
    const r = decision(bars, undefined, breakAt + 60, [next]);
    expect(r.selection.decision).toBe("NO_TRADE");
    expect(r.selection.candidates[0]?.reasons).toContain(
      "BREAKOUT_EVIDENCE_MISMATCH",
    );
  });
  it("reconfirms only engine-stored pending setup using current entry and original stop/target", () => {
    const config = {
      ...breakoutCfg,
      selection: { ...breakoutCfg.selection, allowPendingTransition: true },
      breakout: {
        ...breakoutCfg.breakout,
        followThroughBars: 1,
        minFollowThroughAtr: 0.1,
      },
    };
    const origin = { ...reference, stop: 1002, target: 1010 };
    const first = decision(baseRows, undefined, breakAt, [origin], config);
    expect(first.selection.decision).toBe("NO_TRADE");
    expect(first.selection.candidates[0]?.breakout?.status).toBe("PENDING");
    expect(first.nextState.selection?.pendingBreakouts).toHaveLength(1);
    const rows = [...baseRows, candle(21, 1004, 1007, 1003, 1005)];
    const r = decision(rows, first.nextState, breakAt + 60, [], config);
    expect(r.selection.decision).toBe("SELECT");
    expect(r.selection.selected).toMatchObject({
      originalConfirmed: breakAt,
      signal: {
        confirmed: breakAt + 60,
        entry: 1005,
        stop: 1002,
        target: 1010,
      },
      breakout: { status: "PASS" },
    });
    expect(r.nextState.selection?.pendingBreakouts).toHaveLength(0);
    expect(
      decision(rows, r.nextState, breakAt + 60, [], config).selection.decision,
    ).toBe("NO_TRADE");
    expect(
      decision(rows, undefined, breakAt + 60, [origin], config).selection
        .candidates[0]?.reasons,
    ).toContain("INVALID_OR_STALE_SIGNAL_REFERENCE");
  });
  it("does not re-enter deferred setup after old stop or target was breached", () => {
    const config = {
      ...breakoutCfg,
      selection: { ...breakoutCfg.selection, allowPendingTransition: true },
      breakout: {
        ...breakoutCfg.breakout,
        followThroughBars: 1,
        minFollowThroughAtr: 0,
      },
    };
    const first = decision(baseRows, undefined, breakAt, [reference], config);
    const bars = [...baseRows, candle(21, 1004, 1007, 1003, 1005)];
    const r = decision(bars, first.nextState, breakAt + 60, [], config);
    expect(r.selection.decision).toBe("NO_TRADE");
    expect(r.selection.candidates[0]?.reasons).toContain(
      "DEFERRED_SETUP_LEVEL_BREACHED",
    );
    expect(r.nextState.selection?.pendingBreakouts).toEqual([]);
  });
});
const day = "2025-01-02",
  at = (i: number) => open + 60 * i;
const options = {
  ...initialPremium,
  lotSize: 75,
  stop: 5,
  t1: 7,
  t2: 15,
  split: true,
};
const bar = (i: number, price = 100): PremiumBar => ({
  time: at(i),
  side: "CE",
  strike: 24000,
  expiry: day,
  open: price,
  high: price + 2,
  low: price - 1,
  close: price + 1,
});
const pair: Pair = {
  type: "premiumFeed",
  index: options.index,
  expiry: day,
  CE: { id: "123", strike: 24000 },
  PE: { id: "456", strike: 24000 },
};
function openManaged(live = false) {
  const manager = new ManagedPaper(riskDefaults, createDailyRiskState(open));
  const s = new AlgoSession(algoModes[0], options, day, live, manager);
  s.ingest(live ? [bar(0), bar(1), bar(2)] : [bar(0), bar(1)]);
  s.advance(at(1));
  s.buy(s.view.choices[0]!, at(1));
  s.advance(live ? at(3) : at(2));
  expect(s.view.phase).toBe("Open");
  return { s, manager };
}
describe("managed position recovery and live timestamp", () => {
  it("missing premium candle cannot orphan a managed position; exact missing bar can resume", () => {
    const { s, manager } = openManaged();
    s.advance(at(3));
    expect(s.view.phase).toBe("Data unavailable");
    expect(() => s.stop()).toThrow(/Unresolved/);
    expect(() => s.abandon()).toThrow(/Unresolved/);
    expect(manager.ledger.positions).toHaveLength(1);
    s.ingest([bar(2)]);
    s.advance(at(3));
    expect(s.view.phase).toBe("Open");
    s.exit(at(3));
    expect(manager.ledger.positions).toHaveLength(0);
  });
  it("explicit protective quote reconciliation remains available in halt, with missing path labeled", () => {
    const { s, manager } = openManaged();
    manager.ledger = setRiskHalt(manager.ledger, true, at(2));
    s.ingest([bar(3, 102)]);
    s.advance(at(4));
    expect(s.view.phase).toBe("Data unavailable");
    s.reconcileAtFreshQuote(at(4));
    expect(s.view.trade?.status).toContain("Protective quote exit");
    expect(manager.ledger.positions).toHaveLength(0);
    expect(manager.ledger.halted).toBe(true);
  });
  it("allows identified protective quote after opening-only cutoff without extending normal simulation", () => {
    const s = new AlgoSession(
      algoModes[0],
      { ...options, opening: true },
      day,
      true,
      new ManagedPaper(riskDefaults, createDailyRiskState(open)),
    );
    s.ingest([bar(0), bar(1), bar(2)]);
    s.advance(at(1));
    s.buy(s.view.choices[0]!, at(1));
    s.advance(at(3));
    expect(s.view.phase).toBe("Open");
    s.advance(at(15));
    expect(s.view.phase).toBe("Data unavailable");
    s.ingest([bar(16, 102)]);
    s.reconcileAtFreshQuote(at(17));
    expect(s.view.trade?.status).toContain("Protective quote exit");
    expect(s.risk?.ledger.positions).toHaveLength(0);
  });
  it("no stale or absent quote liquidation", () => {
    const { s, manager } = openManaged();
    s.advance(at(5));
    expect(() => s.reconcileAtFreshQuote(at(5))).toThrow(/Fresh/);
    expect(manager.ledger.positions).toHaveLength(1);
  });
  it("serializes same-day live position and restores exact reserved exposure; missing candle can continue", () => {
    const { s, manager } = openManaged(true);
    const saved = readLivePaperRecord(
      JSON.stringify(livePaperRecord(s, pair)),
      at(3),
    );
    const restored = resumeLivePaper(saved, at(3)).session;
    expect(restored.risk?.ledger).toEqual(manager.ledger);
    expect(restored.view.phase).toBe("Data unavailable");
    restored.ingest([bar(3)]);
    restored.advance(at(4));
    expect(restored.view.phase).toBe("Open");
    expect(restored.view.trade?.net).toBeUndefined();
    expect(restored.risk?.ledger.tradesToday).toBe(1);
  });
  it("rejects tampered recovery state and wrong feed identity", () => {
    const { s } = openManaged(true);
    const saved = livePaperRecord(s, pair);
    expect(() =>
      resumeLivePaper(
        { ...saved, pair: { ...pair, CE: { ...pair.CE, strike: 24050 } } },
        at(3),
      ),
    ).toThrow();
    const corrupt = structuredClone(saved);
    const changed = {
      ...corrupt,
      checkpoint: {
        ...corrupt.checkpoint!,
        risk: {
          ...corrupt.checkpoint!.risk,
          position: { ...corrupt.checkpoint!.risk.position, stopPaise: 1 },
        },
      },
    };
    expect(() => resumeLivePaper(changed, at(3))).toThrow(/reconciliation/);
  });
  it("rollover preserves unresolved risk and refuses blind restart; clean legacy ledger rolls", () => {
    const { s, manager } = openManaged(true);
    const tomorrow = open + 86400;
    const record = readLivePaperRecord(
      JSON.stringify(livePaperRecord(s, pair)),
      tomorrow,
    );
    expect(record.ledger.positions).toHaveLength(1);
    expect(() => resumeLivePaper(record, tomorrow)).toThrow(/prior-day/);
    expect(
      readLivePaperRecord(JSON.stringify(manager.ledger), tomorrow).ledger
        .positions,
    ).toHaveLength(1);
    expect(
      readLivePaperRecord(JSON.stringify(createDailyRiskState(open)), tomorrow)
        .ledger.sessionDay,
    ).toBe("2025-01-03");
  });
  it("live click exactly at a minute boundary queues strictly later open; replay keeps exact reference open", () => {
    for (const live of [false, true]) {
      const s = new AlgoSession(algoModes[0], options, day, live);
      s.ingest([bar(0)]);
      s.advance(at(1), at(1));
      s.buy(s.view.choices[0]!, at(1));
      expect(s.view.at).toBe(live ? at(2) : at(1));
    }
  });
});
describe("duplicate candle integrity", () => {
  const csv = (a: number, b: number) =>
    [
      csvHeader,
      [open, "CE", 24000, day, a, a + 1, a - 1, a].join(","),
      [open, "CE", 24000, day, b, b + 1, b - 1, b].join(","),
    ].join("\n");
  it("rejects conflicting CSV both row orders", () => {
    expect(() => parsePremium(csv(100, 200), at(1))).toThrow(
      /Conflicting duplicate/,
    );
    expect(() => parsePremium(csv(200, 100), at(1))).toThrow(
      /Conflicting duplicate/,
    );
  });
  it("idempotent identical CSV rows accepted once", () =>
    expect(parsePremium(csv(100, 100), at(1))).toHaveLength(1));
  it("ingest refuses conflicting batch atomically and across historical chunks", () => {
    const s = new AlgoSession(algoModes[0], options, day);
    expect(() => s.ingest([bar(0), bar(0, 200)])).toThrow(/Conflicting/);
    s.advance(at(1));
    expect(s.view.choices).toEqual([]);
    s.ingest([bar(0)]);
    expect(() => s.ingest([bar(0, 200)])).toThrow(/Conflicting/);
    s.advance(at(1));
    expect(s.view.choices[0]?.price).toBe(101);
  });
});
describe("research statistics and sensitivity", () => {
  const days = sessions(3);
  const metrics = summarize(
    days.map((d) => row(d, 100)),
    objective,
  );
  const good = {
    ...candidate,
    id: "good",
    settings: { ...candidate.settings, atr: 3 },
    coordinates: { atr: 3 },
  };
  const mixed = {
    ...good,
    id: "mixed",
    settings: { ...good.settings, targetR: 5 },
  };
  const riskChanged = {
    ...good,
    id: "risk",
    risk: {
      ...good.risk,
      management: { ...good.risk.management, roundTripFeesPaise: 111 },
    },
  };
  it("only compares real single-setting changes and unchanged risk configuration", () => {
    const candidates = [
      candidate,
      good,
      mixed,
      riskChanged,
      { ...good, id: "bad", settings: candidate.settings },
    ];
    expect(
      parameterSensitivity(
        candidates,
        candidates.map((c) => ({ candidateId: c.id, metrics })),
        "a",
      ).map((x) => x.candidateId),
    ).toEqual(["good"]);
  });
  it("reports missing and skipped references, withholds misleading win/net aggregates", () => {
    const a = {
      strategy: "A",
      version: "1",
      detected: open + 60,
      confirmed: open + 60,
      side: 1 as const,
      entry: 100,
      stop: 95,
      target: 105,
      execution: { time: open + 60, price: 100 },
    };
    const b = {
      ...a,
      strategy: "B",
      confirmed: open + 120,
      execution: { time: open + 120, price: 100 },
    };
    const outcomes = simulateReferenceReport(
      [a, b],
      [{ time: open + 120, open: 100, high: 106, low: 99, close: 105 }],
      defaults,
    );
    expect(outcomes.map((o) => o.status)).toEqual(["MISSING_ENTRY", "CLOSED"]);
    const s = referenceStatistics(outcomes);
    expect(s.coverage).toMatchObject({
      complete: false,
      references: 2,
      missingEntry: 1,
    });
    expect(s.win).toBeUndefined();
    expect(s.net).toBeUndefined();
    expect(s.n).toBe(1);
    expect(
      simulateReferences(
        [b],
        [{ time: open + 120, open: 100, high: 106, low: 99, close: 105 }],
        defaults,
      ),
    ).toHaveLength(1);
  });
  it("labels incomplete exit and complete no-eligible fill separately", () => {
    const s = {
      strategy: "A",
      version: "1",
      detected: open,
      confirmed: open + 60,
      side: 1 as const,
      entry: 100,
      stop: 95,
      target: 105,
      execution: { time: open + 60, price: 100 },
    };
    const o = simulateReferenceReport(
      [s, { ...s, strategy: "B", execution: undefined }],
      [{ time: open + 60, open: 100, high: 101, low: 99, close: 100 }],
      defaults,
    );
    expect(o.map((x) => x.status)).toEqual([
      "INCOMPLETE_EXIT",
      "NO_ELIGIBLE_FILL",
    ]);
    expect(referenceStatistics(o).coverage).toMatchObject({
      complete: false,
      incompleteExit: 1,
      noEligibleFill: 1,
    });
    expect(
      walkForwardReferences(o, [open - 86400, open], 1)[0]?.coverage.complete,
    ).toBe(false);
  });
});
