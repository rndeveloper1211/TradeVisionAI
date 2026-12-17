import { expect, it } from "vitest";
import { ResearchStream } from "../src/shared/research/intelligence";
import { defaults } from "../src/shared/research/config";
import { evaluate } from "../src/shared/research/engine";
import {
  validateHistory,
  validationDefaults,
} from "../src/shared/research/validation";
import { evaluatePremiumSession } from "../src/shared/strategy-optimization";
import {
  candidate,
  realFixture,
  baseCost,
  open,
  sessions,
} from "./strategy-optimization/fixtures";
const rows = realFixture().sessions[0]!.spot.slice();
function snapshot(n: number) {
  const asOf = open + 60 * n;
  return {
    index: "NIFTY 50" as const,
    asOf,
    run: evaluate(rows.slice(0, n), asOf, defaults),
  };
}
it("replays skipped boundaries exactly as sequential decisions without future candles", () => {
  const stream = new ResearchStream();
  for (let n = 5; n < 30; n += 5)
    stream.review(snapshot(n), defaults, rows.slice(0, n));
  const r = stream.review(snapshot(30), defaults, rows.slice(0, 30));
  expect(r).toEqual(new ResearchStream().review(snapshot(30), defaults, rows));
  expect(r?.selection.decision).toBe("NO_TRADE");
  expect(r?.dataQuality.sessionVolumeReliable).toBe(false);
  expect(r?.rejectedStrategies).toHaveLength(10);
  expect(stream.review(snapshot(30), defaults, rows)).toBe(r);
  expect(stream.review(snapshot(31), defaults, rows)?.dataQuality.status).toBe(
    "STALE_CANDLES",
  );
});
it("rechecks unavailable minute history during the fresh decision window", () => {
  const stream = new ResearchStream(),
    r = snapshot(15);
  const missing = stream.review({ ...r, minutes: rows.slice(0, 14) }, defaults);
  expect(missing?.dataQuality.status).toBe("STALE_CANDLES");
  const retried = stream.review(
    { ...r, asOf: r.asOf + 10, minutes: rows.slice(0, 15) },
    defaults,
  );
  expect(retried?.dataQuality.status).toBe("INSUFFICIENT_WARMUP");
});
it("withholds failed sources and conflicting minute data", () => {
  const stream = new ResearchStream();
  const r = snapshot(15);
  expect(stream.review({ ...r, issue: "Missing" }, defaults)).toBeUndefined();
  expect(() =>
    stream.review(
      {
        ...r,
        minutes: rows.slice(0, 15).map((b) => ({ ...b, high: b.high + 20 })),
      },
      defaults,
    ),
  ).toThrow(/disagree/);
  expect(
    stream
      .review(r, defaults)
      ?.dataQuality.timeframes.find((f) => f.minutes === 1)?.status,
  ).toBe("INSUFFICIENT_DATA");
});
it("uses the same fill-based five point stop as managed paper", () => {
  const d = realFixture();
  const s = d.sessions[0]!;
  const m = s.mappings[0]!;
  const candles = m.candles.map((c, i) =>
    i === 4 ? { ...c, lowPaise: 9505, highPaise: 10100 } : c,
  );
  const result = evaluatePremiumSession(
    d,
    [{ ...s, mappings: [{ ...m, candles, unitsPerLot: 75 }] }],
    {
      ...candidate,
      risk: {
        ...candidate.risk,
        distanceBasis: "FILL",
        management: {
          ...candidate.risk.management,
          lots: 2,
          roundTripFeesPaise: 6000,
          slipPerUnitPerFillPaise: 10,
        },
      },
    },
    baseCost,
    10000000,
  );
  expect(result.netPaise).toBe(-82500);
});
function history() {
  const d = realFixture(),
    first = d.sessions[0]!,
    m = first.mappings[0]!;
  return {
    ...d,
    instrumentId: "NIFTY 50",
    sessions: sessions(6).map(({ openSec }) => {
      const delta = openSec - open;
      return {
        openSec,
        spot: first.spot.map((b) => ({ ...b, time: b.time + delta })),
        mappings: [
          {
            ...m,
            instrumentId: "NIFTY 50",
            knownSec: m.knownSec + delta,
            confirmedSec: m.confirmedSec + delta,
            expirySec: m.expirySec + delta,
            candles: m.candles.map((c) => ({
              ...c,
              openSec: c.openSec + delta,
            })),
          },
        ],
      };
    }),
  };
}
const options = {
  ...validationDefaults,
  train: 2,
  holdout: 1,
  test: 1,
  warmup: 0,
  embargo: 1,
  minTrades: 1,
};
it("runs a synthetic chronological holdout, charging costs before reporting results", () => {
  const r = validateHistory(
    history(),
    open + 12 * 86400,
    candidate.settings,
    [candidate.strategy],
    options,
  );
  expect(r.scope).toEqual({
    mode: "INDEPENDENT_STRATEGY_PREMIUM_RESEARCH",
    marketSelectionApplied: false,
    managedPortfolioLimitsApplied: false,
  });
  expect(r.tested).toBe(1);
  expect(r.holdout?.trades).toBe(1);
  expect(r.holdout?.netPaise).toBe(8900);
  expect(r.stress?.netPaise).toBe(2800);
});
it("refuses unfinished sessions, missing permission and unreliable spot volume claims", () => {
  const d = history();
  for (const raw of [
    { ...d, reliableSpotVolume: true },
    { ...d, provenance: { ...d.provenance, permittedForThisUse: false } },
  ])
    expect(() =>
      validateHistory(
        raw,
        open + 12 * 86400,
        candidate.settings,
        [candidate.strategy],
        options,
      ),
    ).toThrow(/dataset/);
  expect(() =>
    validateHistory(d, open, candidate.settings, [candidate.strategy], options),
  ).toThrow(/completed/);
});
