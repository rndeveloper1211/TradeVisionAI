import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { plotDailyLevels } from "../src/main/browser/daily-levels";
import type { Capture } from "../src/main/capture/capture";
import { Analysis } from "../src/renderer/features/analysis/Analysis";

const closeOfSession = {
  time: Date.UTC(2026, 11, 3),
  high: 25820,
  low: 25480.75,
  close: 25648.5,
};

function fixture() {
  const drawings = new Map([
    ["manual-pdh", { name: "horizontal_line", price: closeOfSession.high }],
    ["manual-other", { name: "horizontal_line", price: 25745.96 }],
  ]);
  const createShape = vi.fn(
    (point: { price: number }, options: { shape: string }) => {
      const id = `new-${drawings.size}`;
      drawings.set(id, { name: options.shape, price: point.price });
      return id;
    },
  );
  const chart = {
    symbol: () => "NSE:NIFTY",
    symbolExt: () => ({ name: "NIFTY" }),
    getAllShapes: () => [...drawings].map(([id, { name }]) => ({ id, name })),
    getShapeById: (id: string) => ({ getPoints: () => [drawings.get(id)] }),
    createShape,
  };
  const current = {};
  const wc = {
    executeJavaScript: async (code: string) =>
      runInNewContext(code, {
        location: {
          origin: "https://www.angelone.in",
          pathname: "/trade/tradeone/chart",
        },
        document: {
          querySelectorAll: () => [
            {
              id: "tradingview_fixture",
              getBoundingClientRect: () => ({ width: 600 }),
            },
          ],
        },
        window: {
          tvWidget: { activeChart: () => chart },
          tradingview_fixture: {
            datafeed: {
              resolveSymbol: (
                _symbol: string,
                success: (info: { name: string }) => void,
              ) => success({ name: "NIFTY" }),
              getBars: (
                _info: unknown,
                _resolution: string,
                _period: unknown,
                success: (bars: unknown[]) => void,
              ) => {
                success([
                  {
                    time: Date.UTC(2026, 11, 4),
                    high: 26000,
                    low: 25000,
                    close: 25800,
                  },
                  closeOfSession,
                  {
                    time: Date.UTC(2026, 11, 2),
                    high: 25700,
                    low: 25400,
                    close: 25500,
                  },
                ]);
              },
            },
          },
        },
        Date: { now: () => Date.UTC(2026, 11, 3, 19) }, // 4 December in IST
        setTimeout,
        clearTimeout,
      }),
  };
  const verify = vi.fn(async () => ({
    source: "angel-one",
    current,
    wc,
    version: 1,
    proof: { stamp: "chart" },
  }));
  return {
    capture: { verify } as unknown as Capture,
    verify,
    createShape,
    drawings,
  };
}

it("plots the previous IST session, keeps manual drawings, and avoids duplicates on retry", async () => {
  const { capture, createShape, drawings } = fixture();
  expect(await plotDailyLevels(capture)).toEqual({
    symbol: "NSE:NIFTY",
    session: "2026-12-03",
    high: 25820,
    low: 25480.75,
    close: 25648.5,
    midpoint: 25650.38,
  });
  expect(createShape.mock.calls.map(([point]) => point.price)).toEqual([
    25480.75, 25648.5, 25650.38,
  ]);
  expect(drawings.get("manual-other")?.price).toBe(25745.96);
  expect(drawings.has("manual-pdh")).toBe(true);
  await plotDailyLevels(capture);
  expect(createShape).toHaveBeenCalledTimes(3);
});

it("stops before drawing if the verified chart changes while daily bars load", async () => {
  const { capture, verify, createShape } = fixture();
  const initial = await verify();
  verify
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce({ ...initial, version: 2 });
  await expect(plotDailyLevels(capture)).rejects.toThrow(
    "The active chart changed",
  );
  expect(createShape).not.toHaveBeenCalled();
});

it("shows plotted prices and the session under Important levels", async () => {
  const { capture } = fixture();
  const levels = await plotDailyLevels(capture);
  const rendered = renderToStaticMarkup(
    createElement(Analysis, {
      frame: null,
      scan: {
        status: "stopped",
        next: null,
        last: null,
        total: 0,
        skipped: 0,
        duration: null,
        analysis: "Idle",
        error: "",
      },
      dailyLevels: { state: "plotted", levels },
    }),
  );
  expect(rendered).toContain("NIFTY · Session 2026-12-03 · Plotted");
  expect(rendered).toContain("Previous Day High</dt><dd>25820.00");
  expect(rendered).toContain("Previous Day Low</dt><dd>25480.75");
  expect(rendered).toContain("Previous Day Close</dt><dd>25648.50");
  expect(rendered).toContain("Previous Day Midpoint</dt><dd>25650.38");
});
