import { expect, it, vi } from "vitest";
import { captureRoute } from "../src/main/capture/adapters";
import { flashLocalFrame } from "../src/main/security/navigation";
import {
  enableCandleWicks,
  flashMarks,
  flashWickZoom,
  showFlashWicks,
} from "../src/main/browser/flash";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
import { flashReference } from "../src/main/browser/toolbar-backtest";
import { cleanFlash } from "../src/main/browser/flash-presentation";
import { commandSchema } from "../src/shared/schemas/ipc";
const url = "https://www.indmoney.com/indstocks/app/flash/nifty-50";
it("restores only the three wick settings on regular Flash candles", () => {
  const applyOverrides = vi.fn();
  const chart = { chartType: () => 1, dataReady: () => true };
  const access = vi.fn(() => ({ chart, applyOverrides }));
  expect(enableCandleWicks(access)).toBe("applied");
  expect(access).toHaveBeenCalledWith(true, true);
  expect(applyOverrides).toHaveBeenCalledWith({
    "mainSeriesProperties.candleStyle.drawWick": true,
    "mainSeriesProperties.candleStyle.wickUpColor": "#008576",
    "mainSeriesProperties.candleStyle.wickDownColor": "#d13a53",
  });
  expect(enableCandleWicks(() => ({ chart }))).toBe("unsupported");
  chart.chartType = () => 3;
  expect(enableCandleWicks(access)).toBe("not-ready");
  expect(applyOverrides).toHaveBeenCalledTimes(1);
});

it("uses 100% for subpixel wicks and preserves readable zoom", () => {
  expect(flashWickZoom(0.6, 1)).toBe(1);
  expect(flashWickZoom(0.6, 2)).toBe(0.6);
  expect(flashWickZoom(0.8, 1.25)).toBe(0.8);
  expect(flashWickZoom(1.25, 1)).toBe(1.25);
});

it("limits wick updates to the selected Flash tab and accepts no custom script", async () => {
  const tab = "d795c33d-bc31-4fbb-a83e-70f0163de41c";
  const cmd = { type: "flashWicks", tab };
  expect(commandSchema.safeParse(cmd).success).toBe(true);
  expect(commandSchema.safeParse({ ...cmd, overrides: {} }).success).toBe(
    false,
  );
  const executeJavaScript = vi.fn().mockResolvedValue("applied");
  const live = {
    source: "ind-flash",
    current: { tab: { id: tab } },
    wc: { executeJavaScript },
    version: 1,
    url,
  };
  const verify = vi.fn().mockResolvedValue(live);
  const capture = { verify } as unknown as Parameters<typeof showFlashWicks>[0];
  await expect(showFlashWicks(capture, "different")).rejects.toThrow(
    /original/,
  );
  verify.mockResolvedValueOnce({ ...live, source: "angel-one" });
  await expect(showFlashWicks(capture, tab)).rejects.toThrow(/original/);
  expect(executeJavaScript).not.toHaveBeenCalled();
  await expect(showFlashWicks(capture, tab)).resolves.toBe(true);
  verify
    .mockResolvedValueOnce(live)
    .mockResolvedValueOnce({ ...live, version: 2 });
  await expect(showFlashWicks(capture, tab)).rejects.toThrow(/changed/);
});
it("groups same-direction labels by candle spacing while preserving trade coordinates", () => {
  const start = dateOpen("2025-01-02");
  const bars = Array.from({ length: 75 }, (_, i) => ({
    time: start + i * 300,
    open: 100,
    high: 102,
    low: 98,
    close: 101,
  }));
  const signals = [10, 11, 12, 13, 14].map((i) => ({
    strategy: "FVG",
    side: 1 as const,
    entry: 101,
    stop: 95,
    target: 110,
    confirmed: start + (i + 1) * 300,
  }));
  const zones = [94, 94.01, 93].map((low) => ({
    name: "Support",
    low,
    high: low,
    side: 1 as const,
    from: start,
    to: bars.at(-1)!.time,
  }));
  const plan = cleanFlash(bars, signals, zones, 300, 840, 400);
  expect(plan.shown).toBe(1);
  const structure = plan.marks.filter((m) => m.group === "structure");
  expect(structure.filter((m) => m.shape === "trend_line")).toHaveLength(1);
  expect(structure.filter((m) => m.shape === "text").map((m) => m.text))
    .toEqual(["Support"]);
  const label = plan.marks.find((m) => m.shape === "text")!;
  expect(label.text).toBe("▲ FVG ×5");
  expect(label.points[0]!.price).toBeLessThan(98);
  expect(plan.marks.find((m) => m.text === "Entry")!.points[0]).toEqual({
    time: start + 14 * 300,
    price: 101,
  });
  expect(
    cleanFlash(bars.slice(0, 20), signals, [], 300, 1500, 400).shown,
  ).toBeGreaterThan(plan.shown);
  expect(signals).toHaveLength(5);
});
it("limits local widget navigation to Flash child frames", () => {
  expect(captureRoute(url)).toMatchObject({ adapter: { id: "ind-flash" } });
  expect(captureRoute(url + "?screen=otp")).toEqual({ kind: "blocked" });
  expect(flashLocalFrame(url, "about:blank", false)).toBe(true);
  expect(
    flashLocalFrame(
      url,
      "blob:https://www.indmoney.com/00000000-1111-2222-3333-444444444444",
      false,
    ),
  ).toBe(true);
  expect(flashLocalFrame(url, "about:blank", true)).toBe(false);
  expect(flashLocalFrame(url + "/login", "about:blank", false)).toBe(false);
  expect(
    flashLocalFrame(
      url,
      "blob:https://example.com/00000000-1111-2222-3333-444444444444",
      false,
    ),
  ).toBe(false);
  expect(flashLocalFrame(url, "file:///chart", false)).toBe(false);
});
it("anchors native signals and levels to the Flash chart export", () => {
  const open = dateOpen("2025-01-02");
  const rows = Array.from({ length: 75 }, (_, i) => [
    open + i * 300,
    ...(i === 3
      ? [100, 105, 100, 104]
      : i === 4
        ? [104, 120, 103, 115]
        : [100, 102, i === 12 ? 95 : 98, 100]),
  ]);
  const snapshot = {
    view: { symbol: "NIFTY", resolution: "5", from: open, to: open + 22500 },
    description: "NIFTY 50",
    rows,
  };
  const { marks } = flashMarks(
    snapshot,
    open + 22502,
    8,
    undefined,
    true,
    false,
  );
  const orb = flashMarks(snapshot, open + 22502, 8, ["orb"], false, false);
  const clean = flashMarks(snapshot, open + 22502, 8, ["orb"], false);
  expect(clean.signals).toBe(orb.signals);
  expect(clean.marks.some((m) => m.shape.startsWith("arrow"))).toBe(false);
  expect(clean.marks.find((m) => m.text === "Entry")?.points[0]).toEqual({
    time: open + 900,
    price: 104,
  });
  expect(clean.detail).toContain("15m ORB Long");
  expect(clean.detail).toContain("TARGET HIT");
  expect(
    orb.marks.filter((m) => m.shape === "trend_line").map((m) => m.text),
  ).toEqual(
    expect.arrayContaining([
      "ORB H",
      "ORB L",
      "15m ORB L entry ref",
      "SL",
      "Target",
    ]),
  );
  expect(orb.marks.some((m) => m.group === "structure")).toBe(false);
  expect(flashMarks(snapshot, open + 22502, 8, [], false).marks).toHaveLength(
    0,
  );
  expect(flashMarks(snapshot, open + 1201, 8, ["orb"], false).signals).toBe(0);
  expect(marks).toContainEqual(
    expect.objectContaining({
      shape: "arrow_up",
      text: "15m ORB",
      points: [{ time: open + 900, price: 104 }],
    }),
  );
  expect(
    marks.some((m) => m.group === "structure" && m.points[0]?.price === 95),
  ).toBe(true);
  expect(() =>
    flashMarks({ ...snapshot, description: "Other" }, open + 22502, 8),
  ).toThrow();
  expect(() =>
    flashMarks(
      { ...snapshot, rows: [...rows, [open, 100, 105, 98, 102]] },
      open + 22502,
      8,
    ),
  ).toThrow();
});

it("validates selected Flash layers before drawing", () => {
  const cmd = {
    type: "flashDraw",
    tab: "d795c33d-bc31-4fbb-a83e-70f0163de41c",
    clear: false,
    structure: false,
  };
  expect(
    commandSchema.safeParse({ ...cmd, layers: ["orb", "fvg"] }).success,
  ).toBe(true);
  expect(commandSchema.safeParse({ ...cmd, layers: ["other"] }).success).toBe(
    false,
  );
});

it("reads bounded INDstocks minute batches and never fills a gap in Flash references", async () => {
  const from = dateOpen("2025-01-02"),
    to = from + 86400 + 22500;
  const rows = Array.from({ length: 15 }, (_, i) => ({
    time: from + 60 * i,
    open: 100,
    high: 110,
    low: 90,
    close: 102,
  })).filter((_, i) => i !== 7);
  let calls = 0;
  const reference = await flashReference(
    {
      researchHistory: async (wanted, _now, range) => {
        expect(wanted).toEqual(["NIFTY 50"]);
        expect(range!.to - range!.from).toBeLessThan(7 * 86400);
        calls++;
        return new Map([["NIFTY 50", rows]]);
      },
    },
    "NIFTY",
    5,
    { from, to },
    to + 2,
  );
  expect(calls).toBe(2);
  expect(reference.map((b) => b.time)).toEqual([from, from + 600]);
});
