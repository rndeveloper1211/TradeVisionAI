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
  const {
    detail,
    mode,
    symbol,
    resolution,
    openingRanges,
    bars,
    events,
    markings,
    plotError,
  } = result;
  const ist = (t: number) =>
    new Date(t * 1000 + istOffset).toISOString().slice(0, 19) + " IST";
  const contents = [
    detail,
    fixture ? "Offline fixture" : "Angel One TradeOne",
    "Instrument: " + symbol,
    "Timeframe: " + (mode === "orb" ? "5" : resolution) + "m",
    ...events,
    ...openingRanges.flatMap(({ from, low, high, breakout: b }) => [
      ist(from) + " · ORB " + low + "–" + high,
      b
        ? ist(b.time + 300) +
          " · " +
          b.direction +
          " entry " +
          b.entry +
          " · targets " +
          b.target10 +
          ", " +
          b.target15
        : "No confirmed breakout",
    ]),
    "Native drawings verified: " + markings.join(", "),
    plotError ? "Chart drawing error: " + plotError : "",
    "Candle time,Open,High,Low,Close",
    ...bars.map((b) => [ist(b.time), b.open, b.high, b.low, b.close].join(",")),
  ].join("\n");
  const filename = await writeReport(directory, mode, Date.now(), contents);
  return { detail, filename };
}
