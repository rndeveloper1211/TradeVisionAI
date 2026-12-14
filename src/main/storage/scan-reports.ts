import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ScanReport } from "../scheduler/scanner";
import { candleMidpoint, type ChartOhlc } from "../../shared/utils/chart-ohlc";
import type { scanFiveMinute } from "../browser/five-minute-patterns";

const istOffset = 330 * 60_000;

async function writeReport(
  directory: string,
  prefix: string,
  time: number,
  contents: string,
) {
  const timestamp = new Date(time + istOffset)
    .toISOString()
    .slice(0, -1)
    .replaceAll(":", "-");
  await mkdir(directory, { recursive: true });
  const filename = `${prefix}-${timestamp}-IST-${randomUUID()}.txt`;
  await writeFile(join(directory, filename), contents, {
    encoding: "utf8",
    flag: "wx",
  });
  return filename;
}

export async function saveScanReport(
  directory: string,
  report: ScanReport,
  analysis: string,
  brokerFixture: boolean,
  ohlc?: ChartOhlc,
) {
  const { time, details } = report;
  const localTime = new Date(time + istOffset).toISOString().slice(0, -1);
  const source =
    details.source === "fixture"
      ? "Local demo chart"
      : brokerFixture
        ? `${details.broker} offline test fixture`
        : `Live ${details.broker} chart`;
  const { x, y, width, height } = details.region;
  const contents = [
    "TradeVision AI scan report",
    `Captured at: ${localTime}+05:30 (IST)`,
    `Source: ${source}`,
    `Origin: ${details.origin}`,
    `Browser zoom: ${Math.round(details.zoom * 100)}%`,
    `Approved region (DIP): x=${x}, y=${y}, width=${width}, height=${height}`,
    `Saved frame size: ${details.width} x ${details.height} px`,
    "Capture result: Chart screenshot captured",
    "",
    `Analysis response: ${analysis}`,
    `Open: ${ohlc?.open ?? "Not extracted"}`,
    `High: ${ohlc?.high ?? "Not extracted"}`,
    `Low: ${ohlc?.low ?? "Not extracted"}`,
    `Close: ${ohlc?.close ?? "Not extracted"}`,
    ...(ohlc
      ? [
          "Important levels (displayed candle):",
          `  Candle high: ${ohlc.high}`,
          `  Candle low: ${ohlc.low}`,
          `  Candle midpoint: ${candleMidpoint(ohlc)}`,
        ]
      : ["Important levels: Not extracted"]),
    "",
  ].join("\n");

  return join(directory, await writeReport(directory, "scan", time, contents));
}

export async function saveFiveMinuteReport(
  directory: string,
  result: Awaited<ReturnType<typeof scanFiveMinute>>,
  fixture: boolean,
) {
  const ist = (seconds: number) =>
    new Date(seconds * 1000 + istOffset).toISOString().slice(0, 19) + " IST";
  const { bars, pattern, markings, plotError, zones, detected, activeCount } =
    result;
  const last = bars.at(-1)!;
  const direction = pattern?.gap.direction;
  const detail = pattern
    ? `${activeCount} active FVG${activeCount === 1 ? "" : "s"} · ${plotError ? "drawing incomplete" : `${zones.length} marked`} · ${pattern.confirmation ? "retest setup detected" : pattern.retest ? "retested, awaiting confirmation" : "awaiting retest"}`
    : detected
      ? "No active FVG · all detected zones expired or became unverified"
      : "No FVG formed in the scanned candles";
  const contents = [
    "TradeVision AI 5-minute pattern scan",
    `Source: ${fixture ? "Angel One offline test fixture" : "Live Angel One TradeOne chart"}`,
    "Instrument: NIFTY",
    `Completed candle count: ${bars.length}`,
    `Last closed candle: ${ist(last.time)}`,
    `Result: ${detail}`,
    `FVGs detected: ${detected}. Still active at the end of the scan: ${activeCount}.`,
    ...zones.map(
      (zone) =>
        `${zone.direction} FVG: ${zone.low.toFixed(2)}–${zone.high.toFixed(2)} · formed ${ist(zone.formed)}`,
    ),
    ...(pattern
      ? [
          `FVG formed: ${ist(pattern.gap.formed)}`,
          `Retest: ${pattern.retest ? ist(pattern.retest.time) : "Not detected"}`,
          ...(pattern.confirmation && pattern.retest
            ? [
                `Setup confirmation candle: ${ist(pattern.confirmation.time)}`,
                `Reason: Price reached the FVG and closed back beyond its near edge. A later close (${pattern.confirmation.close}) broke the retest candle's ${direction === "bullish" ? `high (${pattern.retest.high})` : `low (${pattern.retest.low})`}.`,
              ]
            : []),
        ]
      : []),
    `Native drawings verified: ${markings.join(", ") || "None"}`,
    ...(plotError ? [`Chart drawing error: ${plotError}`] : []),
    "",
    "Candle time,Open,High,Low,Close",
    ...bars.map(
      (bar) =>
        `${ist(bar.time)},${bar.open},${bar.high},${bar.low},${bar.close}`,
    ),
    "",
  ].join("\n");
  const filename = await writeReport(
    directory,
    "nifty-5m",
    Date.now(),
    contents,
  );
  return { detail, filename };
}
