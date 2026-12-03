import { BrowserWindow, nativeImage } from "electron";
import { setTimeout as delay } from "node:timers/promises";
import { Browser } from "../browser/browser";
import type { Frame, Rect } from "../../shared/schemas/ipc";
import type { Settings } from "../../shared/schemas/settings";
import type { CaptureStatus } from "../../shared/types/capture";
import { captureRoute } from "./adapters";
import { chartProbe, probeSchema } from "./chart-probe";
import { blank, fits, signature, similarity } from "./image";

type Proof = { stamp: string; box: number[] };
type Approval = {
  tab: string;
  url: string;
  region: Rect;
  version: number;
  proof: Proof;
};
class CaptureGateError extends Error {
  constructor(
    readonly state: CaptureStatus["state"],
    detail: string,
  ) {
    super(detail);
  }
}
class CaptureSurfaceError extends Error {}
const matching = (a: Proof, b: Proof) =>
  a.stamp === b.stamp &&
  a.box.every(
    (value, index) => Math.abs(value - (b.box[index] ?? Infinity)) <= 0.5,
  );
const changed = () =>
  new CaptureGateError(
    "blocked",
    "The chart, authentication state, or visible plot changed. Inspect the page and approve the region again.",
  );

export class Capture {
  approval: Approval | null = null;
  status: CaptureStatus = {
    state: "unsupported",
    detail: "Open a broker chart or the local chart fixture.",
  };
  private reference?: Uint8Array;
  private previous?: Uint8Array;
  private version = 0;
  private busy = false;
  private polling = false;
  constructor(
    private browser: Browser,
    private win: BrowserWindow,
    private config: () => Settings["scanner"],
    private publish: (frame: Frame, jpeg: Buffer) => void,
    private showPreview: (frame: Frame) => void,
    private emit: () => void,
    private pause: () => void,
  ) {}
  private setStatus(state: CaptureStatus["state"], detail: string) {
    if (this.status.state === state && this.status.detail === detail) return;
    this.status = { state, detail };
    this.emit();
  }
  clear() {
    this.version++;
    this.approval = null;
    this.reference = undefined;
    this.previous = undefined;
    this.status = {
      state: "loading",
      detail: "Open the chart and approve its region.",
    };
  }
  selecting() {
    this.setStatus(
      "selecting",
      "Drag over the plotted chart, then approve the region.",
    );
  }
  private failure(error: unknown, approved?: Approval | null) {
    if (!(error instanceof CaptureGateError)) return;
    if (approved && this.approval === approved) {
      this.clear();
      this.pause();
    }
    this.setStatus(error.state, error.message);
  }
  async poll() {
    if (this.polling || this.busy) return;
    const version = this.version,
      approved = this.approval;
    this.polling = true;
    try {
      const verified = await this.verify(approved?.region);
      if (version !== this.version || this.approval !== approved) return;
      if (approved) {
        if (!matching(approved.proof, verified.proof)) throw changed();
        if (
          this.status.state !== "success" &&
          this.status.state !== "selecting" &&
          this.status.state !== "approved"
        )
          this.setStatus("ready", "Capture the approved chart region.");
      } else
        this.setStatus(
          "detected",
          `${verified.label} chart detected. Select the plotted region.`,
        );
    } catch (error) {
      if (version === this.version && this.approval === approved)
        this.failure(
          approved &&
            error instanceof CaptureGateError &&
            error.state === "selecting"
            ? changed()
            : error,
          approved,
        );
    } finally {
      this.polling = false;
    }
  }
  async verify(region?: Rect) {
    const current = this.browser.current,
      bounds = this.browser.bounds,
      version = this.version;
    if (!current?.tab.url)
      throw new CaptureGateError(
        "unsupported",
        "Open a broker chart or the local chart fixture.",
      );
    if (!bounds || !this.win.isVisible() || this.win.isMinimized())
      throw new CaptureGateError(
        "loading",
        "Restore the app and show the active chart.",
      );
    const wc = current.adapter.view.webContents;
    if (wc.isDestroyed() || wc.isCrashed() || current.tab.error)
      throw new CaptureGateError(
        "blocked",
        "The chart page is unavailable. Reload it or open the chart again.",
      );
    if (wc.isLoading())
      throw new CaptureGateError(
        "loading",
        "Wait for the chart to finish loading.",
      );
    const url = wc.getURL(),
      route = captureRoute(url, current.adapter.customURL === url);
    if (!("adapter" in route)) {
      if (route.kind === "blocked")
        throw new CaptureGateError(
          "blocked",
          "Close sign-in, verification, payment, or account screens and return to the plotted chart.",
        );
      throw new CaptureGateError(
        "unsupported",
        route.broker
          ? `Open the dedicated ${route.broker} chart page.`
          : "Open a supported broker chart or review an HTTPS chart page using Custom Chart.",
      );
    }
    if (region && !fits(region, bounds.width, bounds.height))
      throw new CaptureGateError(
        "selecting",
        "Draw a region at least 24 × 24 within the chart viewport.",
      );
    let raw: unknown;
    try {
      raw = await wc.executeJavaScriptInIsolatedWorld(1001, [
        { code: chartProbe(route.adapter, bounds, region) },
      ]);
    } catch {
      throw changed();
    }
    if (
      version !== this.version ||
      this.browser.current !== current ||
      wc.isDestroyed() ||
      wc.getURL() !== url ||
      wc.isLoading()
    )
      throw changed();
    const verified = probeSchema.safeParse(raw);
    if (!verified.success)
      throw new CaptureGateError(
        "blocked",
        "The chart safety check could not read the page. Reload the chart and try again.",
      );
    const result = verified.data;
    if (result.kind === "loading")
      throw new CaptureGateError(
        "loading",
        `Wait for the ${route.adapter.label} chart or embedded plot to finish loading.`,
      );
    if (result.kind === "blocked")
      throw new CaptureGateError(
        "blocked",
        "Close sign-in, order or payment dialogs and overlays. If the plot uses an uninspectable frame, open the broker’s dedicated chart page.",
      );
    if (result.kind === "outside")
      throw new CaptureGateError(
        "selecting",
        "Keep the rectangle entirely inside one chart plot. Exclude toolbars, inputs, order panels, and overlays.",
      );
    if (result.kind === "unverified" && route.adapter.id === "custom")
      throw new CaptureGateError(
        "unsupported",
        "Custom Chart requires a verifiable TradingView or ChartIQ plot. Open the dedicated chart workspace.",
      );
    if (result.kind !== "ready")
      throw new CaptureGateError(
        "loading",
        `A verified ${route.adapter.label} plot was not found. Open a candlestick chart and wait for it to render.`,
      );
    return {
      current,
      bounds,
      wc,
      url,
      version,
      label: route.adapter.label,
      proof: result,
    };
  }
  async startSelection() {
    const version = this.version;
    try {
      return await this.verify();
    } catch (error) {
      if (version === this.version) this.failure(error, this.approval);
      throw error;
    }
  }
  async approve(rect: Rect, valid = () => true) {
    const version = this.version;
    try {
      const { current, url, proof } = await this.verify(rect);
      if (!valid()) throw Error("The selector was closed before approval.");
      this.reference = undefined;
      this.previous = undefined;
      this.approval = {
        tab: current.tab.id,
        url,
        region: rect,
        version,
        proof,
      };
      this.setStatus(
        "approved",
        "Region approved. Preparing the cropped preview.",
      );
    } catch (error) {
      if (version === this.version)
        this.failure(
          error,
          error instanceof CaptureGateError && error.state !== "selecting"
            ? this.approval
            : null,
        );
      throw error;
    }
  }
  private async withImage<T>(
    valid: () => boolean,
    consume: (image: Electron.NativeImage) => T,
    settlingPreview = false,
  ) {
    if (this.busy) throw Error("A chart capture is already in progress.");
    const approved = this.approval;
    if (!approved) throw Error("Select and approve a chart region first.");
    this.busy = true;
    try {
      const ensureCurrent = (
        verified: Awaited<ReturnType<Capture["verify"]>>,
      ) => {
        if (
          !valid() ||
          approved !== this.approval ||
          approved.tab !== verified.current.tab.id ||
          approved.url !== verified.url ||
          approved.version !== this.version ||
          !matching(approved.proof, verified.proof) ||
          !this.win.isVisible() ||
          this.win.isMinimized()
        )
          throw changed();
      };
      const read = async () => {
        const before = await this.verify(approved.region);
        ensureCurrent(before);
        const image = await before.wc.capturePage(approved.region).catch(() => {
          throw new CaptureSurfaceError(
            "The chart surface is unavailable. Wait for it to render, then try again.",
          );
        });
        ensureCurrent(await this.verify(approved.region));
        if (image.isEmpty())
          throw new CaptureSurfaceError(
            "The selected chart produced a blank screenshot.",
          );
        return consume(image);
      };
      if (!settlingPreview) return await read();
      await delay(60);
      try {
        return await read();
      } catch (error) {
        if (!(error instanceof CaptureSurfaceError)) throw error;
        await delay(100);
        return await read();
      }
    } catch (error) {
      if (valid() && this.approval === approved) {
        const failure =
          error instanceof CaptureGateError && error.state === "selecting"
            ? changed()
            : error;
        this.failure(failure, approved);
        if (failure !== error) throw failure;
      }
      throw error;
    } finally {
      this.busy = false;
    }
  }
  private encode(image: Electron.NativeImage, time: number) {
    const cfg = this.config(),
      scaleFactor = Math.max(...image.getScaleFactors());
    const normalized =
      scaleFactor === 1
        ? image
        : nativeImage.createFromBuffer(image.toPNG({ scaleFactor }));
    const output =
      normalized.getSize().width > cfg.width
        ? normalized.resize({ width: cfg.width, quality: "good" })
        : normalized;
    const jpeg = output.toJPEG(cfg.quality);
    const frame = {
      url: `data:image/jpeg;base64,${jpeg.toString("base64")}`,
      time,
      ...output.getSize(),
    };
    return { frame, jpeg };
  }
  async preview() {
    const approved = this.approval;
    try {
      await this.withImage(
        () => true,
        (image) => {
          const sample = signature(
            image.resize({ width: 64, height: 40, quality: "good" }).toBitmap(),
          );
          if (blank(sample))
            throw new CaptureSurfaceError(
              "The selected chart produced a blank preview. Select a different part of the plot.",
            );
          this.showPreview(this.encode(image, Date.now()).frame);
          this.setStatus(
            "ready",
            "Cropped preview ready. Use Capture Now or start the scanner.",
          );
        },
        true,
      );
    } catch (error) {
      if (
        approved &&
        approved === this.approval &&
        this.status.state === "approved"
      ) {
        this.setStatus(
          "ready",
          "The preview is unavailable. Use Capture Now after the plot renders, or select another region.",
        );
      }
      throw error;
    }
  }
  async take(automatic: boolean, valid: () => boolean) {
    return this.withImage(valid, (image) => {
      const sample = signature(
        image.resize({ width: 64, height: 40, quality: "good" }).toBitmap(),
      );
      if (blank(sample))
        throw Error("The selected chart produced a blank screenshot.");
      const cfg = this.config(),
        meaningful =
          !this.reference ||
          similarity(this.reference, sample) < cfg.similarity,
        duplicate =
          automatic &&
          cfg.skipDuplicates &&
          (cfg.mode === "smart"
            ? !meaningful
            : !!this.previous && similarity(this.previous, sample) === 1),
        time = Date.now();
      if (!duplicate) {
        this.previous = sample;
        if (meaningful) this.reference = sample;
        const { frame, jpeg } = this.encode(image, time);
        this.publish(frame, jpeg);
        this.setStatus("success", "The approved chart region was captured.");
      }
      return { duplicate, meaningful, time };
    });
  }
}
