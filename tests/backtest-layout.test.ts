import { describe, expect, it, vi } from "vitest";
import type { Result } from "../src/shared/schemas/ipc";
import {
  restoreBacktestViewport,
  type ChartLayout,
} from "../src/renderer/features/browser/backtest-layout";

const tab = "verified-tab";
const layout: ChartLayout = {
  tab,
  revision: 3,
  bounds: { x: 52, y: 35, width: 1200, height: 700 },
};
const nextFrame = async () => {};
const acknowledge = (request: ChartLayout): Result => ({
  ok: true,
  layoutAck: {
    revision: request.revision,
    active: request.tab,
    viewport: request.bounds,
  },
});

describe("separate backtest page native chart restore", () => {
  it("waits for the native acknowledgement and a stable chart measurement before history reads", async () => {
    const readHistory = vi.fn();
    let finish!: (response: Result) => void;
    const started = vi.fn();
    const publish = vi.fn((request: ChartLayout) => {
      expect(request).toEqual(layout);
      started();
      return new Promise<Result>((resolve) => {
        finish = resolve;
      });
    });
    const run = restoreBacktestViewport(
      tab,
      () => layout,
      publish,
      nextFrame,
    ).then(readHistory);
    await Promise.resolve();
    expect(started).toHaveBeenCalledOnce();
    expect(readHistory).not.toHaveBeenCalled();
    finish(acknowledge(layout));
    await run;
    expect(readHistory).toHaveBeenCalledOnce();
  });

  it("retries a stale revision after a layout change instead of using the old native size", async () => {
    let current = { ...layout };
    const publish = vi.fn(async (request: ChartLayout) => {
      if (request.revision === 3) {
        current = {
          ...layout,
          revision: 4,
          bounds: { x: 0, y: 35, width: 1250, height: 720 },
        };
      }
      return acknowledge(request);
    });
    await restoreBacktestViewport(tab, () => current, publish, nextFrame);
    expect(publish.mock.calls.map(([r]) => r.revision)).toEqual([3, 4]);
  });

  it("does not accept an acknowledged but still detached or wrong-sized native view", async () => {
    const publish = vi.fn(
      async (): Promise<Result> => ({
        ok: true,
        layoutAck: { revision: 3, active: tab, viewport: null },
      }),
    );
    const readHistory = vi.fn();
    await expect(
      restoreBacktestViewport(tab, () => layout, publish, nextFrame).then(
        readHistory,
      ),
    ).rejects.toThrow(/viewport could not be restored/);
    expect(publish).toHaveBeenCalledTimes(5);
    expect(readHistory).not.toHaveBeenCalled();
  });

  it("waits for the chart placeholder to become measurable rather than publishing a hidden view", async () => {
    const measure = vi
      .fn()
      .mockReturnValueOnce({ ...layout, bounds: null })
      .mockReturnValue(layout);
    const publish = vi.fn(async (request: ChartLayout) => acknowledge(request));
    await restoreBacktestViewport(tab, measure, publish, nextFrame);
    expect(publish).toHaveBeenCalledExactlyOnceWith(layout);
  });

  it("rejects a tab or route change during restoration", async () => {
    const publish = vi.fn(async (request: ChartLayout) => acknowledge(request));
    const measure = vi
      .fn()
      .mockReturnValueOnce(layout)
      .mockReturnValue({ ...layout, tab: null });
    await expect(
      restoreBacktestViewport(tab, measure, publish, nextFrame),
    ).rejects.toThrow(/chart changed/);
    expect(publish).toHaveBeenCalledOnce();
  });

  it("rejects an acknowledgement for another active tab", async () => {
    const publish = vi.fn(
      async (): Promise<Result> => ({
        ok: true,
        layoutAck: {
          revision: 3,
          active: "different-tab",
          viewport: layout.bounds,
        },
      }),
    );
    await expect(
      restoreBacktestViewport(tab, () => layout, publish, nextFrame),
    ).rejects.toThrow(/viewport could not be restored/);
    expect(publish).toHaveBeenCalledTimes(5);
  });

  it("fails closed when the workspace stays hidden or minimized", async () => {
    const publish = vi.fn();
    await expect(
      restoreBacktestViewport(
        tab,
        () => ({ ...layout, bounds: null }),
        publish,
        nextFrame,
      ),
    ).rejects.toThrow(/viewport could not be restored/);
    expect(publish).not.toHaveBeenCalled();
  });

  it("propagates a layout IPC failure without starting a historical read", async () => {
    const publish = vi.fn(
      async (): Promise<Result> => ({
        ok: false,
        error: "Desktop connection interrupted",
      }),
    );
    await expect(
      restoreBacktestViewport(tab, () => layout, publish, nextFrame),
    ).rejects.toThrow(/connection interrupted/);
    expect(publish).toHaveBeenCalledOnce();
  });
});
