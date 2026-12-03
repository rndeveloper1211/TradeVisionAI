import { describe, expect, it } from "vitest";
import { measureChartRegion } from "../src/main/capture/chart-region";
import { placeSelectionPanel } from "../src/shared/utils/selection";

const legend = { x: 10, y: 20, width: 380, height: 25 };
const plot = { x: 10, y: 45, width: 330, height: 200 };
const price = { x: 340, y: 45, width: 50, height: 240 };
const volume = { x: 10, y: 245, width: 330, height: 40 };
const time = { x: 10, y: 285, width: 380, height: 25 };
const parts = [legend, plot, price, volume, time];
const chart = { x: 10, y: 20, width: 380, height: 290 };
describe("complete verified chart regions", () => {
  it("auto-fits adjacent legend, plot, price axis, volume and time axis", () => {
    expect(measureChartRegion(parts, [], plot).region).toEqual(chart);
  });
  it("accepts manual regions beyond the candle plot including both axes", () => {
    const custom = { x: 200, y: 35, width: 175, height: 275 };
    expect(measureChartRegion(parts, [], plot, custom).region).toEqual(custom);
  });
  it("identifies the boundary and all crossed edges", () => {
    const result = measureChartRegion(parts, [], plot, {
      x: 0,
      y: 31,
      width: 410,
      height: 290,
    });
    expect(result.issue).toEqual({
      reason: "outside",
      boundary: chart,
      edges: ["left", "right", "bottom"],
    });
  });
  it("rejects an unverified gap inside the chart's bounding rectangle", () => {
    const result = measureChartRegion([plot, { ...price, x: 350 }], [], plot, {
      x: 300,
      y: 60,
      width: 70,
      height: 45,
    });
    expect(result.issue).toEqual({
      reason: "gap",
      boundary: { x: 340, y: 60, width: 10, height: 45 },
    });
  });
  it("uses the order panel's boundary and excludes it from Auto Fit", () => {
    const order = {
      reason: "order" as const,
      boundary: { x: 250, y: 70, width: 55, height: 100 },
    };
    expect(measureChartRegion(parts, [order], plot, chart).issue).toEqual(
      order,
    );
    const fitted = measureChartRegion(parts, [order], plot).region;
    expect(fitted).toEqual({ x: 10, y: 20, width: 240, height: 290 });
  });
  it("keeps adjacent components continuous at fractional zoom boundaries", () => {
    const plot = { x: 6.25, y: 18.75, width: 56.25, height: 75 };
    const axis = { x: 62.5, y: 18.75, width: 12.5, height: 75 };
    const crop = { x: 10, y: 22, width: 62, height: 60 };
    expect(measureChartRegion([plot, axis], [], plot, crop).region).toEqual(
      crop,
    );
  });
});
describe("selection panel placement", () => {
  it("places the dialog beside the selected rectangle when space is available", () => {
    const viewport = { x: 0, y: 0, width: 900, height: 560 };
    const region = { x: 0, y: 0, width: 540, height: 560 };
    expect(
      placeSelectionPanel(viewport, region, { width: 320, height: 180 }),
    ).toEqual({ x: 572, y: 8 });
  });
  it("keeps the dialog on-screen when the region fills the viewport", () => {
    const viewport = { x: 0, y: 0, width: 400, height: 230 };
    const panel = { width: 300, height: 210 };
    const pos = placeSelectionPanel(viewport, viewport, panel);
    expect(
      pos.x >= 0 &&
        pos.y >= 0 &&
        pos.x + panel.width <= viewport.width &&
        pos.y + panel.height <= viewport.height,
    ).toBe(true);
  });
});
