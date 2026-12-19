import { z } from "zod";
import { rectSchema, type Rect } from "../../shared/schemas/ipc";
import {
  measureChartRegion,
  type Exclusion,
  type OverlayDiagnostic,
  type RegionReason,
} from "./chart-region";
import type { ChartAdapter, Library } from "./adapters";
import { parseChartOhlc, type ChartOhlc } from "../../shared/utils/chart-ohlc";

const overlaySchema = z.object({
  tag: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/),
  className: z
    .string()
    .max(160)
    .regex(/^[\w -]*$/),
  boundary: rectSchema,
  frame: z.enum(["top document", "verified chart iframe"]),
  coordinateSpace: z.literal("viewport-relative DIP"),
  reason: z.enum([
    "unrecognized chart element",
    "element in front of chart iframe",
    "verified passive legend label",
  ]),
});
const proof = z.object({
  kind: z.literal("ready"),
  stamp: z.string().max(200),
  box: z.array(z.number().finite()).length(4),
  region: rectSchema,
  overlay: overlaySchema.optional(),
  ohlc: z
    .object({
      open: z.number().finite(),
      high: z.number().finite(),
      low: z.number().finite(),
      close: z.number().finite(),
    })
    .optional(),
});
export const probeSchema = z.union([
  proof,
  z.object({
    kind: z.enum(["loading", "blocked", "unverified", "outside"]),
    issue: z
      .object({
        reason: z.enum([
          "outside",
          "gap",
          "overlay",
          "control",
          "login",
          "payment",
          "account",
          "order",
          "dialog",
          "frame",
        ]),
        boundary: rectSchema,
        overlay: overlaySchema.optional(),
        edges: z.array(z.enum(["left", "top", "right", "bottom"])).optional(),
      })
      .optional(),
  }),
]);
type ProbeOptions = {
  libraries: readonly Library[];
  embedded: boolean;
  region?: Rect;
  viewport: Rect;
  zoom: number;
  angelOne: boolean;
  readOhlc: boolean;
  nativeBacktest: boolean;
};
type Evidence = {
  elements: WeakMap<Element, number>;
  next: number;
  id: string;
  risk: number;
  watched: WeakSet<Document>;
  overlays: WeakMap<Element, Set<Element>>;
};

// This decision is serialized with the probe. Evidence is local DOM structure,
// never broker text sent over IPC. Unknown or actual ticket content fails closed.
export function nativeOrderShortcut(e: {
  width: number;
  height: number;
  marker: boolean;
  unsafeTree: boolean;
  buttons: number;
  iconTrigger: boolean;
  label: string;
}) {
  return (
    Number.isFinite(e.width) &&
    Number.isFinite(e.height) &&
    e.width > 0 &&
    e.width <= 64 &&
    e.height > 0 &&
    e.height <= 64 &&
    e.marker &&
    !e.unsafeTree &&
    (e.buttons === 1 || (e.buttons === 0 && e.iconTrigger)) &&
    (!e.label ||
      /^(?:open |show |new )?(?:order(?: form| ticket| modal)?|buy|sell)(?: button)?$/i.test(
        e.label,
      ))
  );
}

// The isolated probe can return verified numeric OHLC, never raw page text.
function inspectChart(
  options: ProbeOptions,
  measure: typeof measureChartRegion,
  parseOhlc: typeof parseChartOhlc,
  orderShortcut: typeof nativeOrderShortcut,
) {
  const wc = window as Window & { tradeVisionChartEvidence?: Evidence };
  const evidence = (wc.tradeVisionChartEvidence ??= {
    elements: new WeakMap<Element, number>(),
    next: 0,
    id: crypto.randomUUID(),
    risk: 0,
    watched: new WeakSet<Document>(),
    overlays: new WeakMap<Element, Set<Element>>(),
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
    if (
      el.matches('a,button,[role="button"]') &&
      !el.matches(controls + "," + dialogs)
    )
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
    width: Math.min(innerWidth, options.viewport.width / options.zoom),
    height: Math.min(innerHeight, options.viewport.height / options.zoom),
  };
  const viewportTolerance = Math.max(2, 2 / options.zoom);
  if (
    Math.abs(innerWidth - options.viewport.width / options.zoom) >
      viewportTolerance ||
    Math.abs(innerHeight - options.viewport.height / options.zoom) >
      viewportTolerance ||
    (visualViewport && visualViewport.scale !== 1)
  )
    return { kind: "loading" };
  const snap = (value: number) =>
    Math.round(value * options.zoom * 1000) / 1000;
  const dips = (b: Box): Box => {
    const x = snap(b.x),
      y = snap(b.y);
    return {
      x,
      y,
      width: snap(b.x + b.width) - x,
      height: snap(b.y + b.height) - y,
    };
  };
  const pixels = (b: Box, inward: boolean): Box => {
    const x = (inward ? Math.ceil : Math.floor)(b.x),
      y = (inward ? Math.ceil : Math.floor)(b.y);
    return {
      x,
      y,
      width: (inward ? Math.floor : Math.ceil)(b.x + b.width) - x,
      height: (inward ? Math.floor : Math.ceil)(b.y + b.height) - y,
    };
  };
  const locate = (el: Element, layer: Layer) =>
    dips(clip(clip(positioned(rect(el), layer), layer), root));
  const issueAt = (reason: RegionReason, el: Element, layer: Layer) => {
    const boundary = pixels(locate(el, layer), false);
    return boundary.width > 0 && boundary.height > 0
      ? { reason, boundary }
      : undefined;
  };
  const overlayAt = (el: Element, layer: Layer, crossesFrame = false) => {
    const bounds = rect(el);
    // Inline content can paint and hit-test outside the element's own box.
    const contents = layer.doc.createRange();
    contents.selectNodeContents(el);
    const ink = contents.getBoundingClientRect();
    const hasInk = ink.width > 0 && ink.height > 0;
    const left = hasInk ? Math.min(bounds.left, ink.left) : bounds.left;
    const top = hasInk ? Math.min(bounds.top, ink.top) : bounds.top;
    const right = hasInk ? Math.max(bounds.right, ink.right) : bounds.right;
    const bottom = hasInk ? Math.max(bounds.bottom, ink.bottom) : bounds.bottom;
    const boundary = pixels(
      dips(
        clip(
          clip(
            {
              x: layer.x + left,
              y: layer.y + top,
              width: right - left,
              height: bottom - top,
            },
            layer,
          ),
          root,
        ),
      ),
      false,
    );
    if (boundary.width <= 0 || boundary.height <= 0) return;
    const tag = /^[a-z][a-z0-9-]{0,30}$/.test(el.localName)
      ? el.localName
      : "redacted";
    const className = [...el.classList]
      .filter(
        (token) =>
          /^[a-zA-Z_-][\w-]{0,47}$/.test(token) &&
          !/account|client|customer|user|session|secret|token|email|mobile|phone|\d{5}/i.test(
            token,
          ),
      )
      .slice(0, 4)
      .join(" ")
      .slice(0, 160);
    const overlay: OverlayDiagnostic = {
      tag,
      className,
      boundary,
      frame: layer.frame ? "verified chart iframe" : "top document",
      coordinateSpace: "viewport-relative DIP",
      reason: crossesFrame
        ? "element in front of chart iframe"
        : "unrecognized chart element",
    };
    return { reason: "overlay" as const, boundary, overlay };
  };
  const category = (el: Element): RegionReason => {
    const label = [
      "id",
      "class",
      "data-name",
      "data-testid",
      "name",
      "autocomplete",
      "aria-label",
      "type",
      "action",
    ]
      .map((key) => el.getAttribute(key) ?? "")
      .join(" ");
    if (/payment|checkout|billing|cc-|deposit|bank/i.test(label))
      return "payment";
    const words = label.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
    if (
      /(?:^|[\W_])(?:orders?(?:[\W_]*(?:form|ticket|modal|panel|entry))?|buy[\W_]*sell|trade[\W_]*ticket)(?=$|[\W_])/i.test(
        words,
      )
    )
      return "order";
    if (/account|position|balance|portfolio|holding/i.test(label))
      return "account";
    if (fieldRisk(el)) return "login";
    return el.matches(dialogs) ? "dialog" : "control";
  };
  // Native historical analysis never captures screen pixels or actuates a
  // control. An order-form *launcher* in the verified TradingView frame can
  // have a sensitive marker on its wrapper even when no order form is open.
  // Treat only a structurally proven, compact launcher as an exclusion, not a
  // global block. Keep ambiguous widgets and all actual forms/dialogs blocked.
  const nativeOrderLaunchers = new Set<Element>();
  const compactOrderLauncher = (el: Element, layer: Layer) => {
    if (!options.nativeBacktest || !options.angelOne || !layer.frame)
      return false;
    if (!el.matches("div,span") || el.closest(controls + "," + dialogs))
      return false;
    const r = rect(el);
    const width = r.width * options.zoom,
      height = r.height * options.zoom;
    // Do not traverse a large ticket or panel tree as a possible launcher.
    if (width > 64 || height > 64 || width <= 0 || height <= 0) return false;
    const attrs = ["id", "name", "aria-label", "data-name", "data-testid"];
    const orderMarker =
      /(?:^|[\W_])order[\W_]*(?:form|ticket|modal)(?:$|[\W_])/i;
    const marker = attrs.some((attr) =>
      orderMarker.test(el.getAttribute(attr) ?? ""),
    );
    if (!marker) return false;
    const fieldOrPanel =
      controls +
      "," +
      dialogs +
      ',[role="combobox"],[role="spinbutton"],[role="menu"],[role="listbox"],[role="tooltip"],[contenteditable],[class*="order-panel" i],[class*="order-entry" i],[class*="positions-panel" i],[class*="account-summary" i],[class*="balance-panel" i]';
    const nodes = [el, ...el.querySelectorAll("*")];
    const unsafeTree =
      el.matches(fieldOrPanel) ||
      !!el.querySelector(fieldOrPanel) ||
      nodes.length > 32 ||
      nodes.some(
        (node) =>
          !node.matches(
            "div,span,button,svg,path,g,use,circle,rect,line,polyline,polygon,title",
          ) ||
          [...attrs, "autocomplete", "placeholder", "action", "class"].some(
            (attr) => {
              const other = (node.getAttribute(attr) ?? "").replace(
                new RegExp(orderMarker.source, "gi"),
                " ",
              );
              return (
                sensitive.test(other) ||
                /(?:^|[\W_])(?:account|position|balance|portfolio|holding|quantity|qty|price|margin|funds)(?=$|[\W_])/i.test(
                  other.replace(/([a-z0-9])([A-Z])/g, "$1 $2"),
                )
              );
            },
          ),
      );
    if (unsafeTree) return false;
    return orderShortcut({
      width,
      height,
      marker,
      unsafeTree,
      buttons: nodes.filter((node) => node.matches('button,[role="button"]'))
        .length,
      iconTrigger:
        el.matches("[tabindex],[aria-label]") && !!el.querySelector("svg"),
      label: (el.textContent ?? "").trim().replace(/\s+/g, " "),
    });
  };
  const hardBlock = (layer: Layer) =>
    [
      ...layer.doc.querySelectorAll(dialogs + "," + controls + "," + markers),
    ].find((el) => {
      if (!(el.matches(dialogs) || fieldRisk(el)) || !visible(el, layer.doc))
        return false;
      if (compactOrderLauncher(el, layer)) {
        nativeOrderLaunchers.add(el);
        return false;
      }
      return true;
    });
  // A read-only request must not run on an actual open order/positions panel,
  // even when the panel is outside the chart's auto-fit rectangle.
  const nativePanel =
    '[class*="order-panel" i],[class*="order-entry" i],[class*="orders-panel" i],[class*="positions-panel" i],[class*="account-info" i],[class*="account-summary" i],[class*="balance-panel" i],[class*="portfolio-panel" i],[data-name="order-panel" i],[data-name="order-ticket" i],[data-name="order-form" i]';
  const scope: Layer[] = [root];
  for (const frame of document.querySelectorAll("iframe")) {
    if (!visible(frame, document)) continue;
    if (!options.embedded)
      return { kind: "blocked", issue: issueAt("frame", frame, root) };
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
        return { kind: "blocked", issue: issueAt("frame", frame, root) };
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
      if (!compatibility && !libraryDocument)
        return { kind: "blocked", issue: issueAt("frame", frame, root) };
      if (loading(child)) return { kind: "loading" };
      const r = rect(frame),
        s = getComputedStyle(frame);
      if (
        s.transform !== "none" ||
        Math.abs(r.width - frame.offsetWidth) > 1 ||
        Math.abs(r.height - frame.offsetHeight) > 1 ||
        [...child.querySelectorAll("iframe")].some((n) => visible(n, child))
      )
        return { kind: "blocked", issue: issueAt("frame", frame, root) };
      scope.push({
        doc: child,
        x: r.x + frame.clientLeft,
        y: r.y + frame.clientTop,
        width: Math.min(frame.clientWidth, childWindow.innerWidth),
        height: Math.min(frame.clientHeight, childWindow.innerHeight),
        frame,
      });
    } catch {
      return { kind: "blocked", issue: issueAt("frame", frame, root) };
    }
  }
  for (const layer of scope) {
    const blocker =
      hardBlock(layer) ??
      (options.nativeBacktest
        ? [...layer.doc.querySelectorAll(nativePanel)].find(
            (el) =>
              visible(el, layer.doc) &&
              !nativeOrderLaunchers.has(el) &&
              !el.matches('button,a,[role="button"]') &&
              ["order", "account", "payment"].includes(category(el)),
          )
        : undefined);
    if (blocker) {
      const reason = category(blocker);
      const issue = issueAt(reason, blocker, layer);
      return {
        kind: "blocked",
        issue:
          issue && reason === "order"
            ? { ...issue, overlay: overlayAt(blocker, layer)?.overlay }
            : issue,
      };
    }
    watch(layer.doc);
  }
  const crop = options.region;
  const fixture = options.libraries.includes("fixture");
  if (
    fixture &&
    crop &&
    crop.x === 0 &&
    crop.y === 0 &&
    crop.width === options.viewport.width &&
    crop.height === options.viewport.height
  ) {
    const canvas = document.querySelector(
      'canvas[aria-label="Synthetic candlestick chart"]',
    );
    if (canvas && visible(canvas, document))
      return {
        kind: "ready",
        stamp: `${evidence.id}:${evidence.risk}:full`,
        box: [0, 0, crop.width, crop.height],
        region: crop,
      };
  }

  const chartRoots =
    '.chart-container,[data-name="chart-container"],.tv-lightweight-charts,.chart-widget';
  const axes =
    '.price-axis,.time-axis,.chart-price-axis,.chart-time-axis,.stx-xaxis,.stx-yaxis,td.price-axis,td.time-axis,[data-name="price-axis"],[data-name="time-axis"],[data-name="price-scale"],[data-name="time-scale"]';
  const metadata =
    '.chart-header,.chart-legend,.legend,.stx-legend,cq-chart-title,[data-name="chart-header"],[data-name="legend"],[data-name="series-legend"],[data-name="legend-source-title"],[data-name="legend-source-item"],[data-name="ohlc"],[data-name="chart-timeframe"],[data-name="chart-instrument"]';
  const volume =
    '.volume-pane,.chart-volume,.stx-volume,[data-name="volume-pane"],[data-name="volume-panel"]';
  const information = axes + "," + metadata + "," + volume;
  const safeAction =
    '[data-name="chart-timeframe"],[data-name="chart-instrument"],[data-name="legend-source-title"],[data-name="header-toolbar-symbol-search"],[data-name="header-toolbar-intervals"]';
  const pane = 'table.chart-markup-table,.pane,.chart-pane,[data-name="pane"]';
  const widgets =
    'button,a,[role="button"],[role="menu"],[role="listbox"],[role="alert"],aside,nav';
  const sensitiveParts =
    '[data-name*="order" i],[data-name*="position" i],[data-name*="account" i],[data-name*="balance" i],[data-testid*="order" i],[data-testid*="position" i],[data-testid*="account" i],[class*="order-panel" i],[class*="order-ticket" i],[class*="order-entry" i],[class*="orders-panel" i],[class*="positions-panel" i],[class*="account-info" i],[class*="account-summary" i],[class*="balance-panel" i],[class*="portfolio-panel" i]';
  const unsafe = controls + "," + dialogs + "," + sensitiveParts;
  const legendLabel = (el: Element, host: Element, layer: Layer) => {
    if (!options.angelOne || !layer.frame || el.closest(unsafe + "," + widgets))
      return false;
    const title = el.closest(
      '[data-name="legend-source-interval"],[class|="titlesWrapper"]',
    );
    const value = el.closest('[class~="valueValue-l31H9iuA"]');
    const label = title ?? value;
    const series = title
      ? title.closest('[data-name|="legend-series-item"]')
      : value?.closest(
          '[data-name|="legend-series-item"],[data-name="legend-source-item"]',
        );
    const inline = "div,span,b,strong,small,em";
    return !!(
      label &&
      series &&
      host.contains(series) &&
      label.matches(inline) &&
      [label, ...label.querySelectorAll("*")].every(
        (node) =>
          node.matches(inline) &&
          !fieldRisk(node) &&
          !node.matches(
            unsafe +
              "," +
              widgets +
              ',[role="tooltip"],[tabindex],[contenteditable],[onclick]',
          ),
      )
    );
  };
  const chartOhlc = (host: Element, layer: Layer, region: Rect) => {
    const read = (node: Element) => {
      if (
        !visible(node, layer.doc) ||
        node.closest(unsafe) ||
        node.querySelector(unsafe + "," + widgets) ||
        fieldRisk(node)
      )
        return "";
      const text = layer.doc.createRange();
      text.selectNodeContents(node);
      const { x, y, width, height } = dips(
        positioned(text.getBoundingClientRect(), layer),
      );
      if (
        width <= 0 ||
        height <= 0 ||
        x < region.x ||
        y < region.y ||
        x + width > region.x + region.width ||
        y + height > region.y + region.height
      )
        return "";
      const px = (x + width / 2) / options.zoom;
      const py = (y + height / 2) / options.zoom;
      if (layer.frame && document.elementFromPoint(px, py) !== layer.frame)
        return "";
      const front = layer.doc.elementFromPoint(px - layer.x, py - layer.y);
      return front && node.contains(front)
        ? (node as HTMLElement).innerText || ""
        : "";
    };
    const matches = new Map<string, ChartOhlc>();
    const record = (text: string) => {
      const price = parseOhlc(text);
      if (price) matches.set(JSON.stringify(price), price);
    };
    for (const node of host.querySelectorAll(
      '[data-name="chart-header"],[data-name="ohlc"]',
    ))
      record(read(node));
    for (const source of host.querySelectorAll(
      '[data-name|="legend-series-item"],[data-name="legend-source-item"]',
    )) {
      const entries = new Map<string, string>();
      const ambiguous = new Set<string>();
      for (const row of source.querySelectorAll('[class*="valueItem-"]')) {
        const title = row.querySelector('[class*="valueTitle-"]');
        const value = row.querySelector('[class*="valueValue-"]');
        if (!title || !value) continue;
        const key = read(title).trim().toUpperCase();
        if (!/^(O|OPEN|H|HIGH|L|LOW|C|CLOSE)$/.test(key)) continue;
        const letter = key.charAt(0);
        if (entries.has(letter)) ambiguous.add(letter);
        entries.set(letter, read(value).trim());
      }
      if (!ambiguous.size && entries.size === 4)
        record(
          ["O", "H", "L", "C"]
            .map((key) => `${key} ${entries.get(key)}`)
            .join(" "),
        );
    }
    return matches.size === 1 ? matches.values().next().value : undefined;
  };
  type Piece = { el: Element; box: Box; layout: boolean };
  let candidateFound = false;
  let closestIssue: ReturnType<typeof measure>["issue"];
  let best:
    | {
        kind: "ready";
        stamp: string;
        box: number[];
        region: Rect;
        overlay?: OverlayDiagnostic;
      }
    | undefined;
  const blockersFor = (layer: Layer, host: Element) =>
    [
      ...layer.doc.querySelectorAll(
        controls + "," + widgets + "," + sensitiveParts,
      ),
    ]
      .filter((el) => {
        if (!visible(el, layer.doc)) return false;
        // Only the known chart symbol and timeframe controls are capture content.
        const action = el.closest(safeAction);
        return !(
          action &&
          host.contains(action) &&
          !el.matches(controls + "," + sensitiveParts) &&
          el.matches('button,[role="button"]') &&
          !el.matches("a") &&
          !fieldRisk(el)
        );
      })
      .map((el) => {
        const reason = category(el);
        return {
          boundary: locate(el, layer),
          reason,
          ...(options.nativeBacktest && reason === "order"
            ? { overlay: overlayAt(el, layer)?.overlay }
            : {}),
        };
      })
      .filter((entry) => entry.boundary.width > 0 && entry.boundary.height > 0);
  for (const layer of scope) {
    const visited = new Set<Element>();
    for (const canvas of layer.doc.querySelectorAll("canvas")) {
      if (
        !visible(canvas, layer.doc) ||
        canvas.width < 160 ||
        canvas.height < 100 ||
        canvas.closest(axes + "," + volume)
      )
        continue;
      const tv =
        options.libraries.includes("tradingview") &&
        (canvas.closest(
          '.chart-container,[data-name="chart-container"],.tv-lightweight-charts',
        ) ??
          canvas.closest("table.chart-markup-table,.chart-widget"));
      const ciq =
        options.libraries.includes("chartiq") &&
        canvas.closest("cq-context,.stx-chart-panel,.chartContainer");
      const local =
        fixture &&
        canvas.getAttribute("aria-label") === "Synthetic candlestick chart";
      const tvProof =
        tv &&
        (tv.matches("table.chart-markup-table,.tv-lightweight-charts") ||
          !!tv.querySelector(pane + "," + information) ||
          /(?:pane|chart)[-_\\w]*canvas/i.test(
            canvas.getAttribute("data-name") ?? "",
          ));
      const host = local ? canvas : ciq || (tvProof && tv);
      if (!host || visited.has(host)) continue;
      visited.add(host);
      const hostBoundary = locate(host, layer);
      const plot = clip(locate(canvas, layer), hostBoundary);
      if (plot.width < 24 || plot.height < 24) continue;
      candidateFound = true;
      const pieces: Piece[] = [{ el: canvas, box: plot, layout: false }];
      if (!local) {
        const elements = [
          ...host.querySelectorAll(information + ",table.chart-markup-table"),
        ];
        if (host.matches("table.chart-markup-table")) elements.unshift(host);
        for (const el of elements) {
          const nearestRoot = el.closest(chartRoots);
          if (nearestRoot && nearestRoot !== host && host.contains(nearestRoot))
            continue;
          if (!visible(el, layer.doc)) continue;
          const box = clip(locate(el, layer), hostBoundary);
          if (box.width > 0 && box.height > 0)
            pieces.push({
              el,
              box,
              layout: el.matches("table.chart-markup-table"),
            });
        }
      }
      if (pieces.length > 64) continue;
      const guards: Exclusion[] = blockersFor(layer, host);
      if (layer.frame) guards.push(...blockersFor(root, host));
      // Even native-only launchers cannot contribute to a verified safe
      // region; continue to use the ordinary rectangle and hit-test checks.
      for (const el of nativeOrderLaunchers)
        if (el.ownerDocument === layer.doc) {
          const boundary = locate(el, layer);
          if (boundary.width > 0 && boundary.height > 0)
            guards.push({ reason: "order", boundary });
        }
      const cached = evidence.overlays.get(host) ?? new Set<Element>();
      const excludeOverlay = (element: Element, from: Layer) => {
        const issue = overlayAt(element, from, from !== layer);
        if (!issue || (cached.size >= 8 && !cached.has(element))) return;
        cached.add(element);
        evidence.overlays.set(host, cached);
        guards.push(issue);
        return issue;
      };
      if (options.angelOne)
        for (const element of cached) {
          const from = element.ownerDocument === layer.doc ? layer : root;
          if (
            !element.isConnected ||
            !visible(element, from.doc) ||
            legendLabel(element, host, from)
          ) {
            cached.delete(element);
          } else {
            excludeOverlay(element, from);
          }
        }
      // Only pieces of this verified chart can contribute to the region.
      const measureHost = (zones: Piece[]) =>
        measure(
          zones.map((piece) => piece.box),
          guards,
          plot,
          crop,
        );
      let measured = measureHost(pieces);
      let verifiedLabel: OverlayDiagnostic | undefined;
      type HitIssue = NonNullable<ReturnType<typeof measure>["issue"]> & {
        element?: Element;
        from?: Layer;
      };
      const checkHit = (region: Rect, known: Piece[]): HitIssue | undefined => {
        const samples = crop
          ? [0.02, 0.25, 0.5, 0.75, 0.98]
          : [0.02, 0.2, 0.5, 0.8, 0.98];
        for (const x of samples)
          for (const y of samples) {
            const dx = region.x + x * region.width,
              dy = region.y + y * region.height;
            const px = dx / options.zoom,
              py = dy / options.zoom;
            const external = layer.frame
              ? document.elementFromPoint(px, py)
              : null;
            if (layer.frame && external !== layer.frame)
              return external
                ? {
                    ...(overlayAt(external, root, true) ?? {
                      reason: "overlay" as const,
                      boundary: region,
                    }),
                    element: external,
                    from: root,
                  }
                : { reason: "overlay" as const, boundary: region };
            const front = layer.doc.elementFromPoint(
              px - layer.x,
              py - layer.y,
            );
            const safe =
              front &&
              !front.closest(unsafe) &&
              known.some((piece) => {
                // Chromium hit-tests rasterized edges. A neighboring verified
                // component may win within one DIP of a shared boundary.
                const { x, y, width, height } = piece.box;
                if (
                  !pointInside(
                    {
                      x: x - 1,
                      y: y - 1,
                      width: width + 2,
                      height: height + 2,
                    },
                    dx,
                    dy,
                  )
                )
                  return false;
                if (piece.el === front) return true;
                if (piece.layout)
                  return (
                    piece.el.contains(front) &&
                    front.matches(
                      "canvas,table,tbody,tr,td,.pane,.chart-pane,[data-name=pane]",
                    )
                  );
                if (piece.el === canvas)
                  return (
                    (front.contains(canvas) && host.contains(front)) ||
                    (front.localName === "canvas" && host.contains(front))
                  );
                return (
                  piece.el.contains(front) ||
                  (front.contains(piece.el) && host.contains(front))
                );
              });
            if (!safe && front && legendLabel(front, host, layer)) {
              const detail = overlayAt(front, layer)?.overlay;
              if (detail && !verifiedLabel)
                verifiedLabel = {
                  ...detail,
                  reason: "verified passive legend label",
                };
              continue;
            }
            if (!safe)
              return front
                ? {
                    ...(overlayAt(front, layer) ?? {
                      reason: "overlay" as const,
                      boundary: region,
                    }),
                    element: front,
                    from: layer,
                  }
                : { reason: "overlay" as const, boundary: region };
          }
      };
      let region = measured.region && (crop ?? pixels(measured.region, true));
      let obscured = region && checkHit(region, pieces);
      if (options.angelOne) {
        // Keep opaque or unknown elements excluded; refit around them instead of
        // making the entire chart ineligible. Reuse their live bounds on approval.
        for (
          let attempt = 0;
          obscured?.element && obscured.from && attempt < 8;
          attempt++
        ) {
          if (
            cached.has(obscured.element) ||
            !excludeOverlay(obscured.element, obscured.from) ||
            crop
          )
            break;
          measured = measureHost(pieces);
          region = measured.region && pixels(measured.region, true);
          obscured = region && checkHit(region, pieces);
        }
      }
      if (!crop && obscured) {
        const fallback = measure([plot], guards, plot).region;
        region = fallback && pixels(fallback, true);
        obscured = region && checkHit(region, pieces);
      }
      if (!region || region.width < 24 || region.height < 24 || obscured) {
        const issue = obscured || measured.issue;
        if (issue && (!closestIssue || closestIssue.reason === "outside")) {
          const boundary = pixels(issue.boundary, issue.reason === "outside");
          if (boundary.width > 0 && boundary.height > 0)
            closestIssue = {
              reason: issue.reason,
              edges: issue.edges,
              overlay: issue.overlay,
              boundary,
            };
        }
        continue;
      }
      let key = evidence.elements.get(canvas);
      if (key === undefined) {
        key = ++evidence.next;
        evidence.elements.set(canvas, key);
      }
      const result = {
        kind: "ready" as const,
        stamp: `${evidence.id}:${evidence.risk}:${key}`,
        box: [
          measured.boundary.x,
          measured.boundary.y,
          measured.boundary.width,
          measured.boundary.height,
        ],
        region,
        overlay:
          guards.find((guard) => guard.overlay)?.overlay ?? verifiedLabel,
        ohlc:
          crop && options.readOhlc ? chartOhlc(host, layer, region) : undefined,
      };
      if (crop) return result;
      if (
        !best ||
        region.width * region.height > best.region.width * best.region.height
      )
        best = result;
    }
  }
  return (
    best ?? {
      kind: candidateFound ? (crop ? "outside" : "blocked") : "unverified",
      issue: closestIssue,
    }
  );
}
export function chartProbe(
  adapter: ChartAdapter,
  viewport: Rect,
  zoom: number,
  region?: Rect,
  readOhlc = false,
  nativeBacktest = false,
) {
  return `(${inspectChart.toString()})(${JSON.stringify({ libraries: adapter.libraries, embedded: adapter.embedded, angelOne: adapter.id === "angel-one", viewport, zoom, region, readOhlc, nativeBacktest: nativeBacktest && adapter.id === "angel-one" && !region })},${measureChartRegion.toString()},${parseChartOhlc.toString()},${nativeOrderShortcut.toString()})`;
}
