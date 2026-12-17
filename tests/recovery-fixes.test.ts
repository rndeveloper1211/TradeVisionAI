import { it, expect } from "vitest";
import { AlgoSession, algoModes } from "../src/shared/algo";
import { initialPremium, type Side } from "../src/shared/premium";
import { ManagedPaper, riskDefaults } from "../src/shared/managed-paper";
import { createDailyRiskState } from "../src/shared/risk";
import { livePaperRecord, resumeLivePaper } from "../src/shared/paper-recovery";
const day = "2025-01-02",
  at = (i: number) => Date.parse(day + "T09:15:00+05:30") / 1000 + i * 60;
const pair = {
  type: "premiumFeed" as const,
  index: initialPremium.index,
  expiry: day,
  CE: { id: "123", strike: 24000 },
  PE: { id: "456", strike: 24000 },
};
function bar(i: number, side: Side = "CE") {
  return {
    time: at(i),
    side,
    strike: 24000,
    expiry: day,
    open: 100,
    high: 102,
    low: 99,
    close: 101,
  };
}
function opened(side: Side = "CE") {
  const s = new AlgoSession(
    algoModes[0],
    { ...initialPremium, lotSize: 75, stop: 5, t1: 7, t2: 15 },
    day,
    true,
    new ManagedPaper(riskDefaults, createDailyRiskState(at(0))),
  );
  s.ingest([0, 1, 2].map((i) => bar(i, side)));
  s.advance(at(1));
  s.buy(s.view.choices[0]!, at(1));
  s.advance(at(3));
  s.exit(at(3) + 3);
  return s;
}
const save = (s: AlgoSession): ReturnType<typeof livePaperRecord> =>
  JSON.parse(JSON.stringify(livePaperRecord(s, pair)));
it("keeps a manual exit across two restarts and books it once", () => {
  const original = opened();
  const first = resumeLivePaper(save(original), at(3) + 5).session;
  expect(first.view.exitAt).toBe(at(4));
  first.ingest([bar(3)]);
  first.advance(at(4), at(4) + 2);
  const restored = resumeLivePaper(save(first), at(4) + 3).session;
  for (const s of [restored, original]) {
    s.ingest([bar(3), bar(4)]);
    s.advance(at(5), at(5) + 2);
    s.advance(at(6));
    expect(s.view.trade).toMatchObject({
      status: "Manual exit",
      exitTime: at(4),
    });
    expect(s.risk!.ledger.positions).toHaveLength(0);
  }
  expect(restored.risk!.ledger).toEqual(original.risk!.ledger);
});
it.each(["CE", "PE"] as const)("rejects changed %s IDs and swaps", (side) => {
  const saved = save(opened(side));
  expect(resumeLivePaper(saved, at(3) + 4).pair).toEqual(pair);
  for (const other of [
    { ...pair, [side]: { ...pair[side], id: "999" } },
    { ...pair, CE: pair.PE, PE: pair.CE },
  ]) {
    expect(() => resumeLivePaper({ ...saved, pair: other }, at(3) + 5)).toThrow(
      /feed|contract/i,
    );
  }
  expect(saved.ledger.positions).toHaveLength(1);
});
it("expires stale queued requests without a made-up exit", () => {
  const s = resumeLivePaper(save(opened()), at(5) + 35).session;
  s.ingest([bar(3), bar(4)]);
  s.advance(at(5), at(5) + 35);
  expect(s.view.note).toMatch(/stale/i);
  expect(s.view.phase).toBe("Open");
});
it("resolves stops before a recovered exit even after missing history", () => {
  const s = resumeLivePaper(save(opened()), at(3) + 5).session;
  s.ingest([bar(4)]);
  s.advance(at(5), at(5) + 2);
  expect(s.view.phase).toBe("Data unavailable");
  s.ingest([{ ...bar(3), low: 94 }]);
  s.advance(at(5), at(5) + 4);
  expect(s.view.trade?.status).toBe("Stop");
});
it("blocks unbound legacy feeds and invalid exit times without releasing risk", () => {
  const record = save(opened()),
    c = record.checkpoint!;
  for (const patch of [
    { feed: undefined },
    { pendingExit: { requestedAt: at(3) + 3, eligibleAt: at(5) } },
    { pendingExit: { requestedAt: at(3) + 40, eligibleAt: at(4) } },
  ]) {
    expect(() =>
      resumeLivePaper({ ...record, checkpoint: { ...c, ...patch } }, at(3) + 5),
    ).toThrow(/reconciliation/i);
  }
  expect(record.ledger.positions).toHaveLength(1);
});
it("rejects a different ID before a resumed position can consume another poll", () => {
  const s = resumeLivePaper(save(opened()), at(3) + 4).session;
  expect(() => s.bindFeed({ ...pair, CE: { ...pair.CE, id: "999" } })).toThrow(
    /contract/,
  );
  expect(s.view.phase).toBe("Data unavailable");
});
