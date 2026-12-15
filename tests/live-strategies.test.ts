import { expect, it } from "vitest";
import { liveKeys } from "../src/main/browser/live-chart";
import {
  allLayers,
  scanEnabled,
} from "../src/renderer/features/browser/live-strategies";
import type { Send } from "../src/renderer/services/desktop";

const start = Date.UTC(2026, 11, 15, 3, 45) / 1000;
const view = {
  from: start,
  to: start + 750,
  resolution: "1",
  symbol: "NIFTY",
  last: start + 660,
  prices: [100],
};
const keys = liveKeys(view, start + 750);
it("runs six tools in sequence and refreshes only due layers", async () => {
  const calls: string[] = [];
  const previous = {};
  let pending = false;
  const send: Send = async (c) => {
    expect(pending).toBe(false);
    pending = true;
    calls.push(c.type);
    await Promise.resolve();
    pending = false;
    return { ok: true };
  };
  const run = (current = keys) =>
    scanEnabled(allLayers, current, previous, send, () => false);
  await run();
  await run();
  expect(calls).toEqual([
    "plotDailyLevels",
    "scanOrb",
    "scanFvg",
    "scanBigBar",
    "scanSweep",
    "scanScalp",
  ]);
  calls.length = 0;
  await run(
    liveKeys({ ...view, last: start + 720, to: start + 810 }, start + 810),
  );
  expect(calls).toEqual(["scanFvg", "scanBigBar", "scanSweep", "scanScalp"]);
});
it("retries only failed layers, skips incompatible scalp and stops queued work", async () => {
  const calls: string[] = [];
  const previous = {};
  const send: Send = async (c) => {
    calls.push(c.type);
    return calls.length === 1
      ? { ok: false, error: "No daily feed" }
      : { ok: true };
  };
  const current = { ...keys, scalp: null };
  expect(
    await scanEnabled(allLayers, current, previous, send, () => false),
  ).toEqual(["levels"]);
  expect(calls).toHaveLength(5);
  await scanEnabled(allLayers, current, previous, send, () => false);
  expect(calls.slice(5)).toEqual(["plotDailyLevels"]);
  await scanEnabled(allLayers, keys, previous, send, () => false);
  expect(calls.slice(6)).toEqual(["scanScalp"]);
  await scanEnabled(allLayers, keys, {}, send, () => calls.length >= 8);
  expect(calls.slice(7)).toEqual(["plotDailyLevels"]);
});
