import { BrowserWindow, WebContentsView } from "electron";
import {
  rectSchema,
  type Rect,
  type SelectionCommand,
  type SelectionResult,
} from "../../shared/schemas/ipc";
export class Selection {
  private view?: WebContentsView;
  private bounds?: Rect;
  private chartFrame?: Rect;
  private surface?: Rect;
  private busy = false;
  private initial: Rect | null = null;
  private suggested?: Rect;
  constructor(
    private window: BrowserWindow,
    private html: string,
    private preload: string,
    private approve: (rect: Rect, valid: () => boolean) => Promise<void>,
    private preview: () => Promise<void>,
    private detect: () => Promise<Rect>,
    private report: (error: unknown) => void,
  ) {}
  get contents() {
    return this.view?.webContents;
  }
  get url() {
    return this.html;
  }
  open(bounds: Rect, suggested: Rect, initial: Rect | null = null) {
    this.close();
    this.initial = initial;
    this.suggested = suggested;
    this.bounds = { x: 0, y: 0, width: bounds.width, height: bounds.height };
    this.chartFrame = bounds;
    const [width, height] = this.window.getContentSize();
    this.surface = {
      x: 0,
      y: 0,
      width: width ?? bounds.width,
      height: height ?? bounds.height,
    };
    const view = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: this.preload,
      },
    });
    this.view = view;
    view.setBackgroundColor("#00000000");
    view.setBounds(this.surface);
    view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    view.webContents.on("will-navigate", (event) => event.preventDefault());
    view.webContents.on("render-process-gone", () => this.close());
    this.window.contentView.addChildView(view);
    void view.webContents
      .loadURL(this.html)
      .then(() => {
        if (this.view === view) view.webContents.focus();
      })
      .catch((error) => {
        if (this.view === view) {
          this.close();
          this.report(error);
        }
      });
  }
  close() {
    const view = this.view;
    this.view = undefined;
    this.bounds = undefined;
    this.chartFrame = undefined;
    this.surface = undefined;
    this.initial = null;
    this.suggested = undefined;
    if (view) {
      this.window.contentView.removeChildView(view);
      view.webContents.close();
    }
  }
  async handle(command: SelectionCommand): Promise<SelectionResult> {
    const snapshot = () =>
      this.bounds && this.chartFrame && this.surface && this.suggested
        ? {
            bounds: this.bounds,
            chartFrame: this.chartFrame,
            surface: this.surface,
            initial: this.initial,
            suggested: this.suggested,
          }
        : null;
    if (command.type === "ready") return snapshot();
    if (command.type === "cancel") {
      this.close();
      return null;
    }
    if (this.busy || !this.view) return null;
    const view = this.view;
    this.busy = true;
    try {
      if (command.type === "autoFit") {
        const suggested = await this.detect();
        if (this.view !== view) return null;
        this.suggested = suggested;
        return snapshot();
      }
      if (command.type !== "approve") return null;
      await this.approve(command.rect, () => this.view === view);
      if (this.view === view) {
        this.close();
        void this.preview().catch(this.report);
      }
      return null;
    } catch (error) {
      const boundary = rectSchema.safeParse(
        error instanceof Error && "boundary" in error ? error.boundary : null,
      );
      return {
        error: error instanceof Error ? error.message : String(error),
        boundary: boundary.success ? boundary.data : undefined,
      };
    } finally {
      this.busy = false;
    }
  }
}
