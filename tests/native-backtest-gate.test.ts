import { describe, expect, it } from "vitest";
import {
  nativeOrderShortcut,
  chartProbe,
} from "../src/main/capture/chart-probe";
import { brokerAdapters } from "../src/main/capture/adapters";

const shortcut = {
  width: 26,
  height: 27,
  marker: true,
  unsafeTree: false,
  buttons: 1,
  iconTrigger: false,
  label: "Order",
};

describe("native backtest order shortcut eligibility", () => {
  it("allows a compact proven order launcher, including an explicitly labelled icon", () => {
    expect(nativeOrderShortcut(shortcut)).toBe(true);
    expect(
      nativeOrderShortcut({
        ...shortcut,
        buttons: 0,
        iconTrigger: true,
        label: "",
      }),
    ).toBe(true);
  });
  it.each([
    { unsafeTree: true },
    { marker: false },
    { width: 65 },
    { height: 65 },
    { width: NaN },
    { height: 0 },
    { buttons: 2 },
    { buttons: 0 },
    { label: "Quantity 25" },
    { label: "Price 25728.55" },
    { label: "Account balance" },
    { label: "Unknown order panel" },
  ])("fails closed for %j", (change) => {
    expect(nativeOrderShortcut({ ...shortcut, ...change })).toBe(false);
  });
  it("limits the serialized exception to explicit Angel One native operations, never a requested pixel crop", () => {
    const angel = brokerAdapters.find((a) => a.id === "angel-one")!;
    const groww = brokerAdapters.find((a) => a.id === "groww")!;
    const bounds = { x: 0, y: 0, width: 720, height: 360 };
    expect(chartProbe(angel, bounds, 0.6, undefined, false, true)).toContain(
      '"nativeBacktest":true',
    );
    expect(chartProbe(angel, bounds, 0.6)).toContain('"nativeBacktest":false');
    expect(chartProbe(angel, bounds, 0.6, bounds, false, true)).toContain(
      '"nativeBacktest":false',
    );
    expect(chartProbe(groww, bounds, 0.6, undefined, false, true)).toContain(
      '"nativeBacktest":false',
    );
  });
});
