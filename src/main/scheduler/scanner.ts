import type { Rect, Scan } from "../../shared/schemas/ipc";
import type { Settings } from "../../shared/schemas/settings";
import type { ChartOhlc } from "../../shared/utils/chart-ohlc";

export const noChartOhlc = "OHLC not found in the approved chart region";
const chartAnalysisComplete = "Chart OHLC read";
export function sessionOpen(date: Date, start: string, stop: string) {
  const ist = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return start < stop
    ? ist >= start && ist < stop
    : start > stop && (ist >= start || ist < stop);
}
export function nextOpening(now: number, start: string, stop: string) {
  if (start === stop) return null;
  const [hour, minute] = start.split(":").map(Number);
  const offset = 330 * 60_000;
  const localMidnight =
    Math.floor((now + offset) / 86_400_000) * 86_400_000 - offset;
  const today = localMidnight + ((hour ?? 0) * 60 + (minute ?? 0)) * 60_000;
  return today > now ? today : today + 86_400_000;
}
export type ScanReport = {
  time: number;
  details: {
    source: string;
    broker: string;
    origin: string;
    zoom: number;
    region: Rect;
    width: number;
    height: number;
    ohlc?: ChartOhlc;
  };
};
type CaptureResult = {
  duplicate: boolean;
  meaningful: boolean;
  time: number;
  details?: ScanReport["details"];
};
export class Scanner {
  readonly state: Scan = {
    status: "stopped",
    next: null,
    last: null,
    total: 0,
    skipped: 0,
    duration: null,
    analysis: "Idle",
    error: "",
  };
  private timer?: ReturnType<typeof setTimeout>;
  private capturing = false;
  private analyzing = false;
  private epoch = 0;
  private lastReport?: ScanReport;
  constructor(
    private settings: () => Settings["scanner"],
    private ready: () => boolean,
    private capture: (
      automatic: boolean,
      valid: () => boolean,
    ) => Promise<CaptureResult>,
    private emit: () => void,
    private saveReport?: (
      report: ScanReport,
      analysis: string,
      ohlc?: ChartOhlc,
    ) => Promise<void>,
  ) {}
  resetSchedule() {
    clearTimeout(this.timer);
    this.epoch++;
    this.state.next = null;
    if (this.state.status !== "running" && this.state.status !== "waiting") {
      this.emit();
      return;
    }
    const cfg = this.settings();
    if (!this.ready() || cfg.mode === "manual") {
      this.state.status = "stopped";
      this.emit();
      return;
    }
    const now = Date.now();
    const inSession =
      !cfg.session.enabled ||
      sessionOpen(new Date(now), cfg.session.start, cfg.session.stop);
    this.state.status = inSession ? "running" : "waiting";
    const next = inSession
      ? now + cfg.interval * 1000
      : nextOpening(now, cfg.session.start, cfg.session.stop);
    this.state.next = next;
    if (next !== null) {
      const generation = this.epoch;
      this.timer = setTimeout(
        () => void this.tick(generation),
        Math.max(0, next - now),
      );
    }
    this.emit();
  }
  private async tick(generation: number) {
    if (generation !== this.epoch) return;
    const cfg = this.settings();
    if (
      !cfg.session.enabled ||
      sessionOpen(new Date(), cfg.session.start, cfg.session.stop)
    ) {
      if (!this.capturing) {
        try {
          await this.take(false, true);
        } catch {
          /* take records the readable error */
        }
      }
    }
    if (generation === this.epoch) this.resetSchedule();
  }
  control(action: "start" | "pause" | "resume" | "stop") {
    if (action === "start" || action === "resume") {
      if (action === "resume" && this.state.status !== "paused")
        throw Error("Pause the scanner before resuming it.");
      if (!this.ready())
        throw Error(
          "Approve a chart region before starting automatic capture.",
        );
      if (this.settings().mode === "manual")
        throw Error(
          "Select Smart Auto or Fixed Interval to start automatic capture.",
        );
      this.state.status = "running";
    } else if (action === "pause") {
      if (this.state.status === "running" || this.state.status === "waiting")
        this.state.status = "paused";
    } else this.state.status = "stopped";
    this.state.error = "";
    this.resetSchedule();
  }
  async take(analyze = false, automatic = false) {
    if (this.capturing) throw Error("A capture is already in progress.");
    if (!this.ready()) throw Error("Approve a valid chart region first.");
    this.capturing = true;
    this.state.error = "";
    const start = performance.now(),
      epoch = this.epoch;
    const valid = () => {
      const session = this.settings().session;
      return (
        !automatic ||
        (epoch === this.epoch &&
          (!session.enabled ||
            sessionOpen(new Date(), session.start, session.stop)))
      );
    };
    try {
      const result = await this.capture(automatic, valid);
      if (!valid()) return;
      if (result.duplicate) this.state.skipped++;
      else {
        this.state.total++;
        this.state.last = result.time;
        const report = result.details
          ? { time: result.time, details: result.details }
          : undefined;
        this.lastReport = report;
        const frequency = this.settings().analysis;
        const analysisRequested =
          analyze ||
          (automatic &&
            (frequency === "every" ||
              (frequency === "meaningful" && result.meaningful)));
        const ohlc = analysisRequested ? report?.details.ohlc : undefined;
        this.state.analysisData = ohlc;
        this.state.analysis = analysisRequested
          ? ohlc
            ? chartAnalysisComplete
            : noChartOhlc
          : "Analysis not requested";
        if (report) await this.exportReport(report, this.state.analysis, ohlc);
      }
    } catch (error) {
      if (valid())
        this.state.error =
          error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      this.state.duration = Math.round(performance.now() - start);
      this.capturing = false;
      this.emit();
    }
  }
  private async exportReport(
    report: ScanReport,
    analysis: string,
    ohlc?: ChartOhlc,
  ) {
    try {
      await this.saveReport?.(report, analysis, ohlc);
    } catch {
      this.state.error =
        "Chart captured, but the scan report could not be saved. Check folder access.";
    }
  }
  async analyze() {
    if (this.analyzing) return;
    if (this.state.last === null)
      throw Error("Capture a screenshot before analyzing.");
    this.analyzing = true;
    try {
      const report = this.lastReport;
      const ohlc = report?.details.ohlc;
      this.state.analysisData = ohlc;
      this.state.analysis = ohlc ? chartAnalysisComplete : noChartOhlc;
      if (report) await this.exportReport(report, this.state.analysis, ohlc);
      this.emit();
    } finally {
      this.analyzing = false;
    }
  }
}
