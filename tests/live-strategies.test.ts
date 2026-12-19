import { expect, it } from "vitest";
import { liveKeys } from "../src/main/browser/live-chart";
import {
  allLayers,
  scanEnabled,
  selectionChange,
  visibleLayers,
  type VisibilityJob,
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
it("runs all seven tools in sequence and refreshes only due layers", async () => {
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
    "scanStructure",
  ]);
  calls.length = 0;
  await run(
    liveKeys({ ...view, last: start + 720, to: start + 810 }, start + 810),
  );
  expect(calls).toEqual([
    "scanFvg",
    "scanBigBar",
    "scanSweep",
    "scanScalp",
    "scanStructure",
  ]);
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
  expect(calls).toHaveLength(6);
  await scanEnabled(allLayers, current, previous, send, () => false);
  expect(calls.slice(6)).toEqual(["plotDailyLevels"]);
  await scanEnabled(allLayers, keys, previous, send, () => false);
  expect(calls.slice(7)).toEqual(["scanScalp"]);
  await scanEnabled(allLayers, keys, {}, send, () => calls.length >= 9);
  expect(calls.slice(8)).toEqual(["plotDailyLevels"]);
});

it("queues all seven independent layer visibility transitions and cancels stale hybrid hides on show", () => {
  for (const hybrid of [true, false]) {
    const pending = new Map<string, VisibilityJob>();
    const all = { enabled: allLayers, hidden: [] };
    const hidden = { enabled: allLayers, hidden: [...allLayers] };
    selectionChange(all, hidden, hybrid, pending);
    expect(visibleLayers(hidden)).toEqual([]);
    expect(
      [...pending.values()].map(({ group, visible }) => [group, visible]),
    ).toEqual(allLayers.map((group) => [group, false]));
    selectionChange(hidden, all, hybrid, pending);
    if (hybrid) expect(pending.size).toBe(0);
    else
      expect([...pending.values()].every(({ visible }) => visible)).toBe(true);
    selectionChange(all, { enabled: [], hidden: [] }, hybrid, pending);
    expect(pending.size).toBe(7);
    expect([...pending.values()].every(({ visible }) => !visible)).toBe(true);
  }
});
