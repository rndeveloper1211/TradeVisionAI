import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Scanner,
  nextOpening,
  sessionOpen,
  noChartOhlc,
  type ScanReport,
} from "../src/main/scheduler/scanner";
import { defaults } from "../src/shared/schemas/settings";
describe("scanner", () => {
  let cfg: typeof defaults.scanner, ready: boolean;
  const deliver = vi.fn<
    (
      automatic: boolean,
      valid: () => boolean,
    ) => Promise<{
      duplicate: boolean;
      meaningful: boolean;
      time: number;
      details?: ScanReport["details"];
    }>
  >(async () => ({ duplicate: false, meaningful: true, time: Date.now() }));
  let subject: Scanner;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T04:00:00Z"));
    cfg = structuredClone(defaults.scanner);
    ready = true;
    deliver.mockClear();
    subject = new Scanner(
      () => cfg,
      () => ready,
      deliver,
      vi.fn(),
    );
  });
  afterEach(() => vi.useRealTimers());
  it("runs Smart Auto at 3 seconds and requests analysis for meaningful changes", async () => {
    subject.control("start");
    expect(subject.state.next).toBe(Date.now() + 3000);
    await vi.advanceTimersByTimeAsync(3000);
    expect(deliver).toHaveBeenCalledWith(true, expect.any(Function));
    expect(subject.state.total).toBe(1);
    expect(subject.state.analysis).toBe(noChartOhlc);
  });
  it("counts skipped Smart Auto duplicates independently", async () => {
    deliver.mockResolvedValueOnce({
      duplicate: true,
      meaningful: false,
      time: 0,
    });
    subject.control("start");
    await vi.advanceTimersByTimeAsync(3000);
    expect(subject.state.skipped).toBe(1);
    expect(subject.state.last).toBeNull();
  });
  it("updates Fixed Interval live for a custom interval", async () => {
    cfg.mode = "fixed";
    cfg.interval = 17;
    subject.control("start");
    cfg.interval = 2;
    subject.resetSchedule();
    expect(subject.state.next).toBe(Date.now() + 2000);
    await vi.advanceTimersByTimeAsync(1999);
    expect(deliver).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(subject.state.total).toBe(1);
  });
  it("supports manual capture and refuses automatic start in Manual Mode", async () => {
    cfg.mode = "manual";
    expect(() => subject.control("start")).toThrow(/Manual|automatic/);
    await vi.advanceTimersByTimeAsync(10000);
    expect(deliver).not.toHaveBeenCalled();
    await subject.take(true);
    expect(deliver).toHaveBeenCalledWith(false, expect.any(Function));
    expect(subject.state.analysis).toBe(noChartOhlc);
  });
  it("reports the captured source before returning from Capture and Analyze", async () => {
    const saveReport = vi.fn(async () => {});
    const details = {
      source: "angel-one",
      broker: "Angel One",
      origin: "https://www.angelone.in",
      zoom: 0.85,
      region: { x: 0, y: 20, width: 500, height: 350 },
      width: 500,
      height: 350,
      ohlc: { open: 101, high: 106, low: 99, close: 104 },
    };
    const time = Date.now();
    deliver.mockResolvedValueOnce({
      duplicate: false,
      meaningful: true,
      time,
      details,
    });
    subject = new Scanner(
      () => cfg,
      () => ready,
      deliver,
      vi.fn(),
      saveReport,
    );
    await subject.take(true);
    expect(saveReport).toHaveBeenCalledExactlyOnceWith(
      { time, details },
      "Chart OHLC read",
      details.ohlc,
    );
    expect(subject.state.analysisData).toEqual(details.ohlc);

    deliver.mockResolvedValueOnce({
      duplicate: true,
      meaningful: false,
      time,
      details,
    });
    await subject.take(false, true);
    expect(saveReport).toHaveBeenCalledTimes(1);
  });
  it("allows an approved manual capture while the schedule is closed", async () => {
    cfg.session = { enabled: true, start: "15:00", stop: "15:01" };
    subject.control("start");
    expect(subject.state.status).toBe("waiting");
    deliver.mockImplementationOnce(async (automatic, valid) => {
      expect(automatic).toBe(false);
      expect(valid()).toBe(true);
      return { duplicate: false, meaningful: true, time: Date.now() };
    });
    await subject.take();
    expect(subject.state.total).toBe(1);
    expect(subject.state.status).toBe("waiting");
  });
  it("pauses, captures manually, resumes and stops", async () => {
    subject.control("start");
    subject.control("pause");
    await vi.advanceTimersByTimeAsync(4000);
    expect(deliver).not.toHaveBeenCalled();
    await subject.take();
    expect(subject.state.total).toBe(1);
    subject.control("resume");
    await vi.advanceTimersByTimeAsync(3000);
    expect(subject.state.total).toBe(2);
    subject.control("stop");
    await vi.advanceTimersByTimeAsync(3000);
    expect(subject.state.total).toBe(2);
  });
  it("rejects missing approval and locks concurrent captures", async () => {
    ready = false;
    await expect(subject.take()).rejects.toThrow(/region/);
    let complete: () => void = () => undefined;
    ready = true;
    deliver.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = () =>
            resolve({ duplicate: false, meaningful: true, time: 1 });
        }),
    );
    const capture = subject.take();
    await expect(subject.take()).rejects.toThrow("already in progress");
    complete();
    await capture;
  });
  it("drops a pending automatic frame on pause", async () => {
    let complete: () => void = () => undefined;
    deliver.mockImplementationOnce(
      (_automatic, valid) =>
        new Promise((resolve) => {
          complete = () => {
            expect(valid()).toBe(false);
            resolve({ duplicate: false, meaningful: true, time: 1 });
          };
        }),
    );
    subject.control("start");
    await vi.advanceTimersByTimeAsync(3000);
    subject.control("pause");
    complete();
    await vi.advanceTimersByTimeAsync(0);
    expect(subject.state.total).toBe(0);
  });
  it("waits for the configured IST opening and skips work after closing", async () => {
    cfg.session = { enabled: true, start: "09:15", stop: "11:00" };
    vi.setSystemTime(new Date("2026-12-03T03:44:58Z"));
    subject.control("start");
    expect(subject.state.status).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1999);
    expect(deliver).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(subject.state.total).toBe(1);
    subject.control("stop");
    vi.setSystemTime(new Date("2026-12-03T05:29:59Z"));
    subject.control("start");
    await vi.advanceTimersByTimeAsync(3000);
    expect(subject.state.total).toBe(1);
    expect(subject.state.status).toBe("waiting");
  });
});
describe("IST trading sessions", () => {
  it("uses inclusive opening and exclusive closing", () => {
    expect(
      sessionOpen(new Date("2026-12-03T03:45:00Z"), "09:15", "11:00"),
    ).toBe(true);
    expect(
      sessionOpen(new Date("2026-12-03T05:30:00Z"), "09:15", "11:00"),
    ).toBe(false);
  });
  it("supports sessions spanning midnight and an empty session", () => {
    const date = new Date("2026-12-03T19:30:00Z");
    expect(sessionOpen(date, "22:00", "02:00")).toBe(true);
    expect(sessionOpen(date, "22:00", "22:00")).toBe(false);
    expect(nextOpening(date.getTime(), "22:00", "22:00")).toBeNull();
    expect(
      new Date(
        nextOpening(date.getTime(), "09:15", "11:00") ?? 0,
      ).toISOString(),
    ).toBe("2026-12-04T03:45:00.000Z");
  });
});
