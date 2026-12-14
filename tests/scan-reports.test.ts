import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, it } from "vitest";
import {
  saveFiveMinuteReport,
  saveScanReport,
} from "../src/main/storage/scan-reports";
import { noChartOhlc } from "../src/main/scheduler/scanner";

it("saves distinct IST-dated reports and identifies live and fixture sources", async () => {
  const root = await mkdtemp(join(tmpdir(), "tradevision-"));
  try {
    const directory = join(root, "scan-reports");
    const details = {
      source: "angel-one",
      broker: "Angel One",
      origin: "https://www.angelone.in",
      zoom: 0.85,
      region: { x: 10, y: 20, width: 500, height: 350 },
      width: 500,
      height: 350,
    };
    const report = { time: Date.UTC(2026, 11, 3, 20, 30), details };
    const live = await saveScanReport(
      directory,
      report,
      "Chart OHLC read",
      false,
      { open: 101, high: 106, low: 99, close: 104 },
    );
    const fixture = await saveScanReport(directory, report, noChartOhlc, true);
    const demo = await saveScanReport(
      directory,
      {
        ...report,
        details: {
          ...details,
          source: "fixture",
          origin: "tradevision-chart://local",
        },
      },
      "Analysis not requested",
      false,
    );
    expect(basename(live)).toMatch(
      /^scan-2026-12-04T02-00-00\.000-IST-.+\.txt$/,
    );
    expect(new Set([live, fixture, demo]).size).toBe(3);
    const text = await readFile(live, "utf8");
    expect(text).toContain("Source: Live Angel One chart");
    expect(text).toContain("Analysis response: Chart OHLC read");
    expect(text).toContain("Close: 104");
    expect(text).toContain("Candle midpoint: 102.5");
    expect(await readFile(fixture, "utf8")).toContain("Close: Not extracted");
    expect(await readFile(fixture, "utf8")).toContain(
      "Source: Angel One offline test fixture",
    );
    expect(await readFile(demo, "utf8")).toContain("Source: Local demo chart");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("preserves the 5m setup evidence and reports an incomplete plot accurately", async () => {
  const root = await mkdtemp(join(tmpdir(), "tradevision-5m-"));
  try {
    const time = Date.UTC(2026, 11, 4, 4) / 1000;
    const retest = { time, open: 102, high: 104, low: 100, close: 103 };
    const confirmation = {
      time: time + 300,
      open: 103,
      high: 108,
      low: 103,
      close: 107,
    };
    const { filename, detail } = await saveFiveMinuteReport(
      root,
      {
        bars: [retest, confirmation],
        zones: [
          {
            direction: "bullish",
            low: 99,
            high: 101,
            from: time - 900,
            formed: time - 300,
          },
        ],
        detected: 1,
        activeCount: 1,
        pattern: {
          gap: {
            direction: "bullish",
            low: 99,
            high: 101,
            from: time - 900,
            formed: time - 300,
          },
          retest,
          confirmation,
        },
        markings: ["TV AI bullish FVG"],
        plotError: "Chart changed",
      },
      true,
    );
    const report = await readFile(join(root, filename), "utf8");
    expect(detail).toContain("drawing incomplete");
    expect(report).toContain(
      "A later close (107) broke the retest candle's high (104)",
    );
    expect(report).toContain("Native drawings verified: TV AI bullish FVG");
    expect(report).toContain("Chart drawing error: Chart changed");
    expect(report).toContain("2026-12-04T09:35:00 IST,103,108,103,107");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
