import { expect, it } from "vitest";
import {
  planAngelVerification,
  recentCompletedRange,
} from "../src/main/browser/angel-verification";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
const open = dateOpen("2025-01-02");
const at = (date: string, time: string) =>
  Date.parse(date + "T" + time + "+05:30") / 1000;
it("chooses the latest fully completed IST weekday, including weekend and pre-close time", () => {
  expect(recentCompletedRange(at("2025-01-04", "10:00:00"))).toEqual({
    from: "2024-12-28",
    to: "2025-01-03",
  });
  expect(recentCompletedRange(at("2025-01-06", "15:30:01")).to).toBe(
    "2025-01-03",
  );
  expect(recentCompletedRange(at("2025-01-06", "15:30:02")).to).toBe(
    "2025-01-06",
  );
});
it("does not invent outcomes or mark missing/mismatched sessions as verified", () => {
  const bars = Array.from({ length: 75 }, (_, i) => ({
    time: open + i * 300,
    open: 100,
    high: 102,
    low: 98,
    close: 100,
  }));
  const asOf = open + 86400 + 22502;
  const series: Parameters<typeof planAngelVerification>[0] = {
    symbol: "NIFTY",
    description: "NIFTY",
    view: { resolution: "5", from: open, to: asOf },
    bars,
    reference: bars,
    minutes: undefined,
    comparison: undefined,
    developing: undefined,
    legend: undefined,
    asOf,
    tab: "tab",
  };
  const range = { from: "2025-01-02", to: "2025-01-03" };
  const plan = planAngelVerification(series, range, 8);
  expect(plan.verified).toEqual([{ date: "2025-01-02", status: "verified" }]);
  expect(plan.excluded).toEqual([{ date: "2025-01-03", status: "no-data" }]);
  expect(plan.report.trades).toEqual([]);
  expect(plan.referenceMarks).toBeGreaterThan(0);
  expect(plan.targetMarks).toBe(0);
  expect(plan.stopMarks).toBe(0);
  const mismatch = planAngelVerification(
    { ...series, reference: bars.map((b) => ({ ...b, high: b.high + 1 })) },
    range,
    8,
  );
  expect(mismatch.verified).toEqual([]);
  expect(mismatch.marks).toEqual([]);
  expect(mismatch.excluded[0]?.status).toBe("mismatch");
});
