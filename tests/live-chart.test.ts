import { expect, it } from "vitest";
import { liveKeys, liveWindow } from "../src/main/browser/live-chart";
import type { chartAccess } from "../src/main/browser/daily-levels";

const open = Date.UTC(2026, 11, 15, 3, 45) / 1000;
const view = {
  symbol: "NIFTY",
  resolution: "1",
  from: open,
  to: open + 900,
  last: open + 840,
  prices: [100],
};
it("refreshes on candle closes without panning and keeps daily levels stable", () => {
  const initial = liveKeys(view, open + 904);
  expect(liveKeys(view, open + 930)).toEqual(initial);
  const minute = liveKeys(view, open + 964);
  expect(minute.fvg).not.toBe(initial.fvg);
  expect(minute.scalp).not.toBe(initial.scalp);
  expect(minute.orb).toBe(initial.orb);
  const five = liveKeys(view, open + 1204);
  expect(five.orb).not.toBe(initial.orb);
  expect(five.levels).toBe(initial.levels);
  expect(
    liveKeys({ ...view, symbol: "BANKNIFTY" }, open + 904).levels,
  ).not.toBe(initial.levels);
  expect(liveKeys({ ...view, resolution: "15" }, open + 904).scalp).toBeNull();
});
it("ignores forming prices and detects late closed data", async () => {
  const now = Math.floor(Date.now() / 1000);
  const rows = [
    [now - 70, 100],
    [now - 10, 101],
  ];
  const access = (() => ({
    chart: {
      symbol: () => view.symbol,
      resolution: () => view.resolution,
      exportData: async () => ({
        schema: [{ type: "time" }, { sourceType: "series" }],
        data: rows,
      }),
    },
  })) as unknown as typeof chartAccess;
  const read = () => liveWindow(access, () => ({ ...view, to: now }));
  const before = await read();
  rows[1]![1] = 200;
  expect(await read()).toEqual(before);
  rows[0]![1] = 102;
  expect(liveKeys(await read(), now).fvg).not.toEqual(
    liveKeys(before, now).fvg,
  );
});
it("leaves old dates untouched until panned", () => {
  const now = open + 86400 + 900;
  expect(liveKeys(view, now)).toEqual(liveKeys(view, now + 600));
  expect(liveKeys({ ...view, from: open - 86400 }, now).orb).not.toBe(
    liveKeys(view, now).orb,
  );
});

it("does not classify an earlier viewport on the current session as latest when the tail export is unavailable", () => {
  const now = open + 3600 + 2;
  expect(liveKeys({ ...view, last: 0, prices: [] }, now).latestVisible).toBe(
    false,
  );
  expect(
    liveKeys({ ...view, to: now - 60, last: 0, prices: [] }, now).latestVisible,
  ).toBe(true);
});
