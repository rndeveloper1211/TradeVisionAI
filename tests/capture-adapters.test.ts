import { describe, expect, it } from "vitest";
import { captureRoute } from "../src/main/capture/adapters";
import { fixture } from "../src/shared/constants/catalog";
import { editRegion } from "../src/shared/utils/selection";
import { visibleWindowInsets } from "../src/shared/utils/geometry";

const routes = [
  ["angel-one", "https://www.angelone.in/trade/tradeone/chart"],
  ["groww", "https://groww.in/charts"],
  ["dhan", "https://tv.dhan.co/"],
  ["zerodha", "https://kite.zerodha.com/chart/ext/ciq/NSE/DEMO/123"],
  ["upstox", "https://pro.upstox.com/charts"],
  ["tradingview", "https://www.tradingview.com/chart/Demo/"],
  ["fixture", fixture],
] as const;
describe("chart route eligibility", () => {
  it.each(routes)(
    "%s has a chart adapter for its selected route",
    (id, url) => {
      expect(captureRoute(url)).toMatchObject({ adapter: { id } });
    },
  );
  it.each(routes.slice(0, 6))(
    "%s rejects credential, OTP and payment routes",
    (_id, url) => {
      const origin = new URL(url).origin;
      expect(captureRoute(origin + "/login")).toEqual({ kind: "blocked" });
      expect(captureRoute(url + "?screen=otp")).toEqual({ kind: "blocked" });
      expect(captureRoute(origin + "/payment", true)).toEqual({
        kind: "blocked",
      });
    },
  );
  it("requires a dedicated route on broker origins and exact hosts", () => {
    expect(captureRoute("https://www.angelone.in/trade", true)).toEqual({
      kind: "unsupported",
      broker: "Angel One",
    });
    expect(
      captureRoute("https://www.angelone.in.example.test/trade/tradeone/chart"),
    ).toMatchObject({ kind: "unsupported" });
    expect(
      captureRoute("https://www.angelone.in:8443/trade/tradeone/chart"),
    ).toMatchObject({ kind: "unsupported" });
  });
  it("requires a chart route and explicit Custom Chart review", () => {
    expect(captureRoute("https://mychart.example.test/chart")).toMatchObject({
      kind: "unsupported",
    });
    expect(
      captureRoute("https://mychart.example.test/chart", true),
    ).toMatchObject({
      adapter: { id: "custom", libraries: ["tradingview", "chartiq"] },
    });
    expect(
      captureRoute("https://mychart.example.test/home", true),
    ).toMatchObject({ kind: "unsupported" });
    expect(
      captureRoute("https://mychart.example.test/chart/#/verify/otp", true),
    ).toMatchObject({ kind: "blocked" });
    expect(
      captureRoute("http://mychart.example.test/chart", true),
    ).toMatchObject({ kind: "unsupported" });
  });
});
describe("selector viewport geometry", () => {
  const bounds = { x: 0, y: 0, width: 450, height: 330 },
    r = { x: 25, y: 40, width: 300, height: 180 };
  it("draws in either direction, moves inside the viewport and resizes by corner", () => {
    expect(
      editRegion(bounds, r, { x: 325, y: 220 }, { x: 25, y: 40 }, "draw"),
    ).toEqual(r);
    expect(
      editRegion(bounds, r, { x: 100, y: 100 }, { x: 450, y: 330 }, "move"),
    ).toEqual({ x: 150, y: 150, width: 300, height: 180 });
    expect(
      editRegion(bounds, r, { x: 325, y: 220 }, { x: 350, y: 235 }, "se"),
    ).toEqual({ x: 25, y: 40, width: 325, height: 195 });
    expect(
      editRegion(bounds, r, { x: 25, y: 40 }, { x: 440, y: 315 }, "nw"),
    ).toEqual({ x: 301, y: 196, width: 24, height: 24 });
  });
  it("pads the shell if maximized client coordinates overlap a monitor edge", () => {
    expect(
      visibleWindowInsets(
        { x: -7, y: -3, width: 1610, height: 910 },
        { x: 0, y: 0, width: 1600, height: 900 },
      ),
    ).toEqual({ left: 7, top: 3, right: 3, bottom: 7 });
    expect(
      visibleWindowInsets(
        { x: 10, y: 10, width: 1400, height: 800 },
        { x: 0, y: 0, width: 1600, height: 900 },
      ),
    ).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
  });
});
