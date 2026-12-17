/* eslint-disable @typescript-eslint/no-require-imports */
// Offline only. Use the shared TS engine without running Electron.
const fs = require("node:fs");
const { buildSync } = require("esbuild");
const { join } = require("node:path");
const dir = join(process.cwd(), ".tools", "research");
fs.mkdirSync(dir, { recursive: true });
const file = join(dir, "engine.cjs");
buildSync({
  stdin: {
    contents: ["config", "engine", "performance", "replay"]
      .map((n) => 'export * from "./src/shared/research/' + n + '"')
      .join(";"),
    resolveDir: process.cwd(),
  },
  platform: "node",
  bundle: true,
  outfile: file,
});
const {
  readReplay,
  defaults,
  parameters,
  evaluate,
  referenceStatistics,
  walkForwardReferences,
  simulateReferenceReport,
  modules,
} = require(file);
const [input, config] = process.argv
  .slice(2)
  .filter((arg) => arg !== "--check-prefixes");
if (!input)
  throw Error(
    "Supply a one-minute spot CSV and optionally a JSON settings file.",
  );
const p = parameters.parse({
  ...defaults,
  ...(config ? JSON.parse(fs.readFileSync(config, "utf8")) : {}),
});
const rows = readReplay(fs.readFileSync(input, "utf8"));
const run = evaluate(rows, rows.at(-1).time + 60, p);
const trades = simulateReferenceReport(run.signals, rows, p);
const days = [
  ...new Set(
    rows.map((r) => Math.floor((r.time + 19800) / 86400) * 86400 + 13500),
  ),
];
if (days.length < 2) throw Error("Two or more sessions required.");
const split = Math.floor(days.length / 2);
// Classification is retrospective and is never passed to any strategy.
const regimes = {
  bullish: 0,
  bearish: 0,
  sideways: 0,
  gapUp: 0,
  gapDown: 0,
  fakeBreakout: 0,
};
let prior;
for (const day of days) {
  const session = rows.filter((r) => r.time >= day && r.time < day + 22500);
  if (session.length !== 375) {
    prior = undefined;
    continue;
  }
  const first = session[0].open,
    last = session.at(-1).close;
  const move = (last - first) / first;
  regimes[move > 0.002 ? "bullish" : move < -0.002 ? "bearish" : "sideways"]++;
  if (prior && first > prior.high) regimes.gapUp++;
  if (prior && first < prior.low) regimes.gapDown++;
  const opening = session.slice(0, 15);
  const high = Math.max(...opening.map((r) => r.high)),
    low = Math.min(...opening.map((r) => r.low));
  if (
    run.bars.some(
      (b) =>
        b.time >= day + 900 &&
        b.time < day + 22500 &&
        (b.high > high || b.low < low) &&
        b.close < high &&
        b.close > low,
    )
  )
    regimes.fakeBreakout++;
  prior = {
    high: Math.max(...session.map((r) => r.high)),
    low: Math.min(...session.map((r) => r.low)),
  };
}
const checks = new Set();
if (process.argv.includes("--check-prefixes")) {
  const withoutFills = (signals) =>
    signals.map((s) => ({ ...s, execution: undefined }));
  const assert = require("node:assert/strict");
  for (const s of run.signals) {
    if (checks.has(s.confirmed)) continue;
    const prefix = evaluate(
      rows.filter((r) => r.time + 60 <= s.confirmed),
      s.confirmed,
      p,
    );
    assert.deepEqual(
      withoutFills(prefix.signals),
      withoutFills(run.signals.filter((r) => r.confirmed <= s.confirmed)),
    );
    checks.add(s.confirmed);
  }
}
const results = modules.map(({ name, version }) => {
  const all = trades.filter((t) => t.strategy === name);
  return {
    name,
    version,
    references: run.signals.filter((s) => s.strategy === name).length,
    all: referenceStatistics(all),
    outOfSample: referenceStatistics(all.filter((t) => t.time >= days[split])),
    folds: walkForwardReferences(all, days, split),
  };
});
console.log(
  JSON.stringify(
    {
      first: days[0],
      last: days.at(-1),
      days: days.length,
      split: days[split],
      minutes: rows.length,
      regimes,
      checkedPrefixes: checks.size,
      settings: p,
      results,
    },
    null,
    2,
  ),
);
