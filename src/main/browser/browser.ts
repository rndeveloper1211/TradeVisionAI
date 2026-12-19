import { BrowserWindow, WebContentsView, type Session } from "electron";
import { Tabs } from "./tabs";
import {
  allowsNavigation,
  chartRoute,
  displayURL,
  safeURL,
} from "../security/navigation";
import { zoomSite } from "../../shared/schemas/workspace";
import { sameBounds } from "../../shared/utils/geometry";
import type { Rect } from "../../shared/schemas/ipc";
type Adapter = { view: WebContentsView; fixture: boolean; customURL?: string };
export class Browser {
  readonly tabs = new Tabs<Adapter>();
  private attached?: WebContentsView;
  bounds: Rect | null = null;
  constructor(
    private window: BrowserWindow,
    private session: Session,
    private fixtureSession: Session,
    private emit: () => void,
    private invalidate: (reason?: "layout") => void,
    private zoomForSite: (site: string | null) => number,
  ) {}
  get viewport() {
    return this.attached?.getBounds() ?? null;
  }
  get current() {
    return this.tabs.current;
  }
  private sync() {
    const view = this.current?.adapter.view;
    const next =
      this.bounds &&
      this.current?.tab.url &&
      view &&
      !view.webContents.isDestroyed()
        ? view
        : undefined;
    if (next !== this.attached) {
      if (this.attached) this.window.contentView.removeChildView(this.attached);
      if (next) this.window.contentView.addChildView(next);
      this.attached = next;
    }
    if (next && this.bounds) next.setBounds(this.bounds);
  }
  layout(bounds: Rect | null) {
    if (sameBounds(bounds, this.bounds)) return;
    this.invalidate("layout");
    this.bounds = bounds;
    this.sync();
  }
  open(url: string | undefined, zoom: number, local = false) {
    if (this.tabs.items.size >= 20)
      throw Error("Close a tab before opening another one.");
    const target = url ? safeURL(url, local) : "";
    this.invalidate();
    const view = new WebContentsView({
      webPreferences: {
        session: local ? this.fixtureSession : this.session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        webviewTag: false,
      },
    });
    view.setBackgroundColor("#101923");
    const tab = this.tabs.add({ view, fixture: local }, zoom),
      wc = view.webContents;
    wc.setZoomFactor(zoom);
    const invalidate = () => {
      if (this.tabs.active === tab.id) this.invalidate();
    };
    const update = (url?: string) => {
      if (url !== undefined) tab.url = displayURL(url);
      tab.secure = tab.url.startsWith("https://") && !tab.error;
      tab.back = wc.navigationHistory.canGoBack();
      tab.forward = wc.navigationHistory.canGoForward();
      this.emit();
    };
    const guard = (
      event: Electron.Event & { isMainFrame: boolean },
      address: string,
    ) => {
      if (!local && flashLocalFrame(wc.getURL(), address, event.isMainFrame))
        return;
      if (
        !allowsNavigation(address, local) ||
        (local && chartRoute(address) !== "fixture")
      ) {
        event.preventDefault();
        if (
          !event.isMainFrame &&
          wc
            .getURL()
            .startsWith("https://www.indmoney.com/indstocks/app/flash/")
        )
          return;
        tab.error =
          "Navigation blocked. Enter an HTTPS address in a regular tab.";
        invalidate();
        update();
      }
    };
    wc.on("will-frame-navigate", (event) => guard(event, event.url));
    wc.on("will-redirect", (event) => guard(event, event.url));
    wc.on("will-attach-webview", (event) => event.preventDefault());
    wc.setWindowOpenHandler(() => {
      tab.error =
        "A pop-up was blocked. Open the site in Chrome if sign-in requires a pop-up.";
      update();
      return { action: "deny" };
    });
    wc.on("did-start-navigation", (event) => {
      if (event.isMainFrame) {
        const entry = this.tabs.items.get(tab.id);
        if (entry) delete entry.adapter.customURL;
        tab.error = "";
        invalidate();
      }
    });
    wc.on("did-navigate", (_event, address) => {
      invalidate();
      tab.zoom = this.zoomForSite(zoomSite(address));
      wc.setZoomFactor(tab.zoom);
      update(address);
    });
    wc.on("did-navigate-in-page", (_event, address, main) => {
      if (main) {
        const entry = this.tabs.items.get(tab.id);
        if (entry) delete entry.adapter.customURL;
        invalidate();
        update(address);
      }
    });
    wc.on("did-start-loading", () => {
      tab.loading = true;
      update();
    });
    wc.on("did-stop-loading", () => {
      tab.loading = false;
      update();
    });
    wc.on("page-title-updated", (_event, title) => {
      tab.title = title.slice(0, 140);
      update();
    });
    wc.on("did-fail-load", (_event, code, _desc, _url, main) => {
      if (code === -3 || !main) return;
      tab.error =
        "Page could not load. Check your connection or open the address in Chrome.";
      invalidate();
      update();
    });
    wc.on("render-process-gone", () => {
      tab.loading = false;
      tab.error = "The page process stopped. Reload or close the tab.";
      invalidate();
      this.emit();
    });
    wc.on("zoom-changed", () => {
      if (this.tabs.active === tab.id) this.invalidate("layout");
      tab.zoom = wc.getZoomFactor();
      this.emit();
    });
    this.sync();
    update();
    if (target) this.load(target);
  }
  load(url: string) {
    const target = safeURL(url, true),
      current = this.current;
    if (
      !current ||
      current.adapter.fixture !== (chartRoute(target) === "fixture")
    )
      throw Error("Open the local chart or a regular browser tab first.");
    this.invalidate();
    const wc = current.adapter.view.webContents;
    current.tab.url = displayURL(target);
    current.tab.error = "";
    this.sync();
    void wc.loadURL(target).catch(() => {
      /* did-fail-load publishes details */
    });
    this.emit();
  }
  switch(id: string) {
    if (id === this.tabs.active) return;
    this.tabs.switch(id);
    const current = this.current;
    if (current?.tab.url)
      this.applyZoom(this.zoomForSite(zoomSite(current.tab.url)));
    this.invalidate();
    this.sync();
    this.emit();
  }
  close(id: string) {
    if (id === this.tabs.active) this.invalidate();
    const item = this.tabs.close(id);
    this.sync();
    item?.view.webContents.close({ waitForBeforeUnload: false });
    this.emit();
  }
  closeAll() {
    for (const id of this.tabs.items.keys()) this.close(id);
  }
  action(action: "back" | "forward" | "refresh" | "stopLoad") {
    const wc = this.current?.adapter.view.webContents;
    if (!wc) return;
    if (action === "back" && wc.navigationHistory.canGoBack()) {
      this.invalidate();
      wc.navigationHistory.goBack();
    }
    if (action === "forward" && wc.navigationHistory.canGoForward()) {
      this.invalidate();
      wc.navigationHistory.goForward();
    }
    if (action === "refresh" && wc.getURL()) {
      this.invalidate();
      wc.reload();
    }
    if (action === "stopLoad") wc.stop();
  }
  approveCustomChart() {
    const current = this.current;
    const url = current?.adapter.view.webContents.getURL();
    if (!current || !url?.startsWith("https://"))
      throw Error(
        "Open the HTTPS chart website in this tab before using Custom Chart.",
      );
    current.adapter.customURL = url;
  }
  private applyZoom(factor: number) {
    const current = this.current;
    if (!current) return;
    current.adapter.view.webContents.setZoomFactor(factor);
    current.tab.zoom = factor;
  }

  zoom(factor: number) {
    const current = this.current;
    if (!current) throw Error("Open a browser tab first.");
    if (current.tab.zoom !== factor) {
      this.invalidate("layout");
      this.applyZoom(factor);
      this.emit();
    }
    return zoomSite(current.adapter.view.webContents.getURL());
  }
}
import { flashLocalFrame } from "../security/navigation";
