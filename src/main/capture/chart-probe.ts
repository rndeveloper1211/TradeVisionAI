import { z } from "zod";
import type { Rect } from "../../shared/schemas/ipc";
import type { ChartAdapter, Library } from "./adapters";

const proof = z.object({
  kind: z.literal("ready"),
  stamp: z.string().max(200),
  box: z.array(z.number().finite()).length(4),
});
export const probeSchema = z.union([
  proof,
  z.object({ kind: z.enum(["loading", "blocked", "unverified", "outside"]) }),
]);
type ProbeOptions = {
  libraries: readonly Library[];
  embedded: boolean;
  region?: Rect;
  viewport: Rect;
};
type Evidence = {
  elements: WeakMap<Element, number>;
  next: number;
  id: string;
  risk: number;
  watched: WeakSet<Document>;
};

// This function is serialized into an isolated Chromium world. It reads layout
// and structural attributes only, and returns no text, input values, or URLs.
function inspectChart(options: ProbeOptions) {
  const wc = window as Window & { tradeVisionChartEvidence?: Evidence };
  const evidence = (wc.tradeVisionChartEvidence ??= {
    elements: new WeakMap<Element, number>(),
    next: 0,
    id: crypto.randomUUID(),
    risk: 0,
    watched: new WeakSet<Document>(),
  });
  const sensitive =
    /(?:^|[\W_])(?:auth(?:entication)?|username|credential|mobile|phone|login|sign[\W_]*in|sign[\W_]*up|register|otp|totp|pin|password|passcode|verify|payment|checkout|deposit|withdraw|funds|kyc|onboard(?:ing)?|account[\W_]*(?:detail|profile|modal)|bank[\W_]*(?:detail|account)|order[\W_]*(?:form|ticket|modal))(?:$|[\W_])/i;
  const dialogs =
    '[role="dialog"],[role="alertdialog"],dialog[open],[aria-modal="true"]';
  const controls =
    'input,textarea,select,form,[contenteditable="true"],[role="textbox"]';
  const markers =
    "[id],[name],[aria-label],[data-name],[data-testid],[autocomplete],[action]";
  const fieldRisk = (el: Element) => {
    if (el.matches('a,button,[role="button"]') && !el.matches(dialogs))
      return false;
    if (
      el.matches('form:not([role="search"])') &&
      el.querySelector(
        'input:not([type="hidden"],[type="search"]),textarea,[contenteditable="true"]',
      )
    )
      return true;
    if (
      el.matches(
        'input[type="password"],input[type="tel"],input[type="email"],input[autocomplete="one-time-code"],input[autocomplete^="cc-"],input[autocomplete^="billing"],input[maxlength="1"]:not([type="hidden"]),input[inputmode="numeric"][maxlength="6"]',
      )
    )
      return true;
    return [
      "id",
      "name",
      "aria-label",
      "placeholder",
      "data-name",
      "data-testid",
      "autocomplete",
      "action",
    ].some((attr) => sensitive.test(el.getAttribute(attr) ?? ""));
  };
  const rect = (el: Element) => el.getBoundingClientRect();
  const visible = (el: Element, doc: Document) => {
    const win = doc.defaultView;
    if (!win) return false;
    const r = rect(el);
    if (
      r.width < 1 ||
      r.height < 1 ||
      r.right <= 0 ||
      r.bottom <= 0 ||
      r.left >= win.innerWidth ||
      r.top >= win.innerHeight
    )
      return false;
    if (win.getComputedStyle(el).visibility !== "visible") return false;
    for (let node: Element | null = el; node; node = node.parentElement) {
      const s = win.getComputedStyle(node);
      if (
        s.display === "none" ||
        Number(s.opacity) === 0 ||
        s.contentVisibility === "hidden"
      )
        return false;
    }
    return true;
  };
  const hardBlock = (doc: Document) =>
    [...doc.querySelectorAll(dialogs + "," + controls + "," + markers)].some(
      (el) => (el.matches(dialogs) || fieldRisk(el)) && visible(el, doc),
    );
  const watch = (doc: Document) => {
    if (evidence.watched.has(doc)) return;
    evidence.watched.add(doc);
    const addedRisk = (node: Node) => {
      if (node.nodeType !== 1) return false;
      const el = node as Element;
      return (
        el.matches(dialogs) ||
        fieldRisk(el) ||
        [...el.querySelectorAll(dialogs + "," + controls)].some(
          (child) => child.matches(dialogs) || fieldRisk(child),
        )
      );
    };
    const observer = new MutationObserver((records) => {
      // Latch structural authentication changes between the before/after probes.
      if (
        records.some((record) =>
          record.type === "childList"
            ? [...record.addedNodes, ...record.removedNodes].some(addedRisk)
            : record.target.nodeType === 1 &&
              ((record.target as Element).matches(dialogs) ||
                fieldRisk(record.target as Element)) &&
              visible(record.target as Element, doc),
        )
      )
        evidence.risk++;
    });
    observer.observe(doc.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "open",
        "aria-modal",
        "role",
        "type",
        "autocomplete",
        "placeholder",
        "aria-label",
        "hidden",
        "class",
        "style",
      ],
    });
  };

  type Box = { x: number; y: number; width: number; height: number };
  type Layer = {
    doc: Document;
    x: number;
    y: number;
    width: number;
    height: number;
    frame?: HTMLIFrameElement;
  };
  const contains = (a: Box, b: Box) =>
    b.x >= a.x &&
    b.y >= a.y &&
    b.x + b.width <= a.x + a.width &&
    b.y + b.height <= a.y + a.height;
  const overlaps = (a: Box, b: Box) =>
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y;
  const pointInside = (b: Box, x: number, y: number) =>
    x >= b.x && y >= b.y && x < b.x + b.width && y < b.y + b.height;
  const positioned = (r: DOMRect, layer: Layer): Box => ({
    x: layer.x + r.left,
    y: layer.y + r.top,
    width: r.width,
    height: r.height,
  });
  const clip = (a: Box, b: Box): Box => {
    const x = Math.max(a.x, b.x),
      y = Math.max(a.y, b.y);
    return {
      x,
      y,
      width: Math.min(a.x + a.width, b.x + b.width) - x,
      height: Math.min(a.y + a.height, b.y + b.height) - y,
    };
  };
  const loading = (doc: Document) => doc.readyState === "loading" || !doc.body;
  if (
    loading(document) ||
    document.visibilityState !== "visible" ||
    innerWidth < 24 ||
    innerHeight < 24
  )
    return { kind: "loading" };
  const root: Layer = {
    doc: document,
    x: 0,
    y: 0,
    width: innerWidth,
    height: innerHeight,
  };
  const scope: Layer[] = [root];
  for (const frame of document.querySelectorAll("iframe")) {
    if (!visible(frame, document)) continue;
    if (!options.embedded) return { kind: "blocked" };
    try {
      const child = frame.contentDocument,
        childWindow = child?.defaultView;
      const address = childWindow?.location.href;
      const source = frame.getAttribute("src");
      if (
        !child ||
        !childWindow ||
        !address ||
        !source ||
        frame.hasAttribute("srcdoc")
      )
        return { kind: "blocked" };
      const initial = new URL(source, location.href);
      const committed = new URL(address);
      const widget =
        /^tradingview_/i.test(frame.id) &&
        frame.hasAttribute("data-widget-options");
      const compatibility =
        widget &&
        initial.href === "about:blank" &&
        (committed.href === "about:blank" || committed.href === location.href);
      const libraryDocument =
        initial.origin === location.origin &&
        committed.origin === location.origin &&
        (/\/charting_library\//i.test(committed.pathname) ||
          (widget && committed.protocol === "blob:"));
      if (!compatibility && !libraryDocument) return { kind: "blocked" };
      if (loading(child)) return { kind: "loading" };
      const r = rect(frame),
        s = getComputedStyle(frame);
      if (
        s.transform !== "none" ||
        Math.abs(r.width - frame.offsetWidth) > 1 ||
        Math.abs(r.height - frame.offsetHeight) > 1 ||
        [...child.querySelectorAll("iframe")].some((n) => visible(n, child))
      )
        return { kind: "blocked" };
      scope.push({
        doc: child,
        x: r.x + frame.clientLeft,
        y: r.y + frame.clientTop,
        width: Math.min(frame.clientWidth, childWindow.innerWidth),
        height: Math.min(frame.clientHeight, childWindow.innerHeight),
        frame,
      });
    } catch {
      return { kind: "blocked" };
    }
  }
  for (const layer of scope) {
    if (hardBlock(layer.doc)) return { kind: "blocked" };
    watch(layer.doc);
  }
  const sx = innerWidth / options.viewport.width,
    sy = innerHeight / options.viewport.height;
  const approved = options.region;
  const crop = approved
    ? {
        x: approved.x * sx,
        y: approved.y * sy,
        width: approved.width * sx,
        height: approved.height * sy,
      }
    : undefined;
  const fixture = options.libraries.includes("fixture");
  if (
    fixture &&
    crop &&
    crop.x === 0 &&
    crop.y === 0 &&
    crop.width === innerWidth &&
    crop.height === innerHeight
  ) {
    const canvas = document.querySelector(
      'canvas[aria-label="Synthetic candlestick chart"]',
    );
    if (canvas && visible(canvas, document))
      return {
        kind: "ready",
        stamp: `${evidence.id}:${evidence.risk}:full`,
        box: [0, 0, innerWidth, innerHeight],
      };
  }
  let candidateFound = false;
  for (const layer of scope) {
    const guards = [
      ...layer.doc.querySelectorAll(
        controls +
          ',button,a,[role="button"],[role="menu"],[role="listbox"],[role="alert"],[data-name*="order" i],[data-name*="position" i]',
      ),
    ]
      .filter((el) => visible(el, layer.doc))
      .map((el) => positioned(rect(el), layer));
    const topGuards =
      layer.frame && crop
        ? [
            ...document.querySelectorAll(
              controls + ',button,a,[role="menu"],[role="alert"]',
            ),
          ]
            .filter((el) => visible(el, document))
            .map((el) => positioned(rect(el), root))
        : [];
    for (const canvas of layer.doc.querySelectorAll("canvas")) {
      if (
        !visible(canvas, layer.doc) ||
        canvas.width < 160 ||
        canvas.height < 100
      )
        continue;
      const tv =
        options.libraries.includes("tradingview") &&
        canvas.closest(
          '.chart-markup-table,.chart-container,.chart-widget,.tv-lightweight-charts,[data-name="chart-container"]',
        );
      const ciq =
        options.libraries.includes("chartiq") &&
        canvas.closest(
          "cq-context .stx-chart,cq-context .stx-holder,.stx-chart-panel .stx-holder,.chartContainer .stx-holder",
        );
      const local =
        fixture &&
        canvas.getAttribute("aria-label") === "Synthetic candlestick chart";
      const tvProof =
        tv &&
        (tv.matches(".chart-markup-table,.tv-lightweight-charts") ||
          !!tv.querySelector(
            '.chart-markup-table,.pane,.chart-pane,.chart-price-axis,[data-name="pane"],[data-name="legend"]',
          ) ||
          (canvas.hasAttribute("data-name") &&
            /(?:pane|chart)[-_\w]*canvas/i.test(
              canvas.getAttribute("data-name") ?? "",
            )));
      const host = local ? canvas : ciq || (tvProof && tv);
      if (!host) continue;
      const box = clip(clip(positioned(rect(canvas), layer), layer), root);
      if (box.width < 120 || box.height < 80) continue;
      candidateFound = true;
      if (crop && !contains(box, crop)) continue;
      if (
        crop &&
        [...guards, ...topGuards].some((blocker) => overlaps(crop, blocker))
      )
        continue;
      const area = crop ?? box;
      let clear = true;
      const points = crop ? [0.02, 0.25, 0.5, 0.75, 0.98] : [0.3, 0.5, 0.7];
      for (const x of points)
        for (const y of points) {
          const px = area.x + x * area.width,
            py = area.y + y * area.height;
          if (
            !pointInside(root, px, py) ||
            (layer.frame && document.elementFromPoint(px, py) !== layer.frame)
          ) {
            clear = false;
            continue;
          }
          const front = layer.doc.elementFromPoint(px - layer.x, py - layer.y);
          if (
            !front ||
            !(
              front === host ||
              front === canvas ||
              front.contains(canvas) ||
              (front.localName === "canvas" && host.contains(front))
            ) ||
            front.closest(controls + "," + dialogs)
          )
            clear = false;
        }
      if (!clear) continue;
      let key = evidence.elements.get(canvas);
      if (key === undefined) {
        key = ++evidence.next;
        evidence.elements.set(canvas, key);
      }
      return {
        kind: "ready",
        stamp: `${evidence.id}:${evidence.risk}:${key}`,
        box: [box.x, box.y, box.width, box.height],
      };
    }
  }
  return {
    kind: candidateFound ? (crop ? "outside" : "blocked") : "unverified",
  };
}
export function chartProbe(
  adapter: ChartAdapter,
  viewport: Rect,
  region?: Rect,
) {
  return `(${inspectChart.toString()})(${JSON.stringify({ libraries: adapter.libraries, embedded: adapter.embedded, viewport, region })})`;
}
