import { BrowserWindow, WebContentsView } from "electron";
import type {
  Rect,
  SelectionCommand,
  SelectionResult,
} from "../../shared/schemas/ipc";
export class Selection {
  private view?: WebContentsView;
  private bounds?: Rect;
  private busy = false;
  private initial: Rect | null = null;
  constructor(
    private window: BrowserWindow,
    private html: string,
    private preload: string,
    private approve: (rect: Rect, valid: () => boolean) => Promise<void>,
    private preview: () => Promise<void>,
    private report: (error: unknown) => void,
  ) {}
  get contents() {
    return this.view?.webContents;
  }
  get url() {
    return this.html;
  }
  open(bounds: Rect, initial: Rect | null = null) {
    this.close();
    this.initial = initial;
    this.bounds = { x: 0, y: 0, width: bounds.width, height: bounds.height };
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
    view.setBounds(bounds);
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
    this.initial = null;
    if (view) {
      this.window.contentView.removeChildView(view);
      view.webContents.close();
    }
  }
  async handle(command: SelectionCommand): Promise<SelectionResult> {
    if (command.type === "ready")
      return this.bounds
        ? { bounds: this.bounds, initial: this.initial }
        : null;
    if (command.type === "cancel") {
      this.close();
      return null;
    }
    if (this.busy || !this.view) return null;
    const view = this.view;
    this.busy = true;
    try {
      await this.approve(command.rect, () => this.view === view);
      if (this.view === view) {
        this.close();
        void this.preview().catch(this.report);
      }
      return null;
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    } finally {
      this.busy = false;
    }
  }
}
