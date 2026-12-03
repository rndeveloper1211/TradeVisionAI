import type {
  Bridge,
  Rect,
  SelectionResult,
} from "../../../shared/schemas/ipc";
import {
  editRegion,
  placeSelectionPanel,
  type DragMode,
  type Point,
} from "../../../shared/utils/selection";
import "./selector.css";

const bridge = (window as Window & { tradevision: Bridge }).tradevision;
const surface = document.querySelector<HTMLDivElement>("#selector")!;
surface.innerHTML = `
  <div id="shade" aria-hidden="true"></div>
  <div id="boundary" aria-hidden="true"></div>
  <div id="rect" data-drag="move">
    <output id="dimensions"></output>
    <div class="handle" data-drag="nw"></div><div class="handle" data-drag="ne"></div>
    <div class="handle" data-drag="sw"></div><div class="handle" data-drag="se"></div>
  </div>
  <section id="controls" aria-label="Chart region selector">
    <label class="mode">Region selection mode
      <select id="mode"><option value="auto">Auto Detect Chart</option><option value="manual">Manual Custom Region</option></select>
    </label>
    <span id="mode-help">Review the detected chart, then approve it.</span>
    <div class="fields">
      <label>X<input type="number" min="0" value="0"></label><label>Y<input type="number" min="0" value="0"></label>
      <label>Width<input type="number" min="24" value="0"></label><label>Height<input type="number" min="24" value="0"></label>
    </div>
    <div id="selection-error" role="alert"></div>
    <div class="actions">
      <button id="fit">Auto Fit Chart</button><button id="reset">Reset Region</button>
      <button id="cancel">Cancel</button><button id="approve" disabled>Approve Region</button>
    </div>
  </section>`;
const box = surface.querySelector<HTMLDivElement>("#rect")!;
const shade = surface.querySelector<HTMLDivElement>("#shade")!;
const boundary = surface.querySelector<HTMLDivElement>("#boundary")!;
const dimensions = surface.querySelector<HTMLOutputElement>("#dimensions")!;
const controls = surface.querySelector<HTMLElement>("#controls")!;
const mode = surface.querySelector<HTMLSelectElement>("#mode")!;
const hint = surface.querySelector<HTMLElement>("#mode-help")!;
const message = surface.querySelector<HTMLDivElement>("#selection-error")!;
const approve = surface.querySelector<HTMLButtonElement>("#approve")!;
const fit = surface.querySelector<HTMLButtonElement>("#fit")!;
const reset = surface.querySelector<HTMLButtonElement>("#reset")!;
const inputs = [...surface.querySelectorAll("input")];

const empty = (): Rect => ({ x: 0, y: 0, width: 0, height: 0 });
let bounds: Rect | null = null,
  chartFrame: Rect | null = null,
  windowSurface: Rect | null = null,
  suggested: Rect | null = null,
  region = empty();
let gesture: {
  anchor: Point;
  initial: Rect;
  mode: DragMode;
  pointer: number;
} | null = null;
let pending = false,
  offending: Rect | undefined,
  issue = "";
const setMode = (value: "auto" | "manual") => {
  mode.value = value;
  hint.textContent =
    value === "auto"
      ? "Review the detected chart, then approve it."
      : "Draw over the chart. Drag the rectangle or a corner to adjust it.";
};
function positionControls() {
  if (!windowSurface || !chartFrame || gesture) return;
  const { width, height } = controls.getBoundingClientRect();
  const pos = placeSelectionPanel(
    windowSurface,
    { ...region, x: region.x + chartFrame.x, y: region.y + chartFrame.y },
    { width, height },
  );
  controls.style.left = `${pos.x}px`;
  controls.style.top = `${pos.y}px`;
}
new ResizeObserver(positionControls).observe(controls);
function showRect(el: HTMLElement, r: Rect | undefined) {
  el.style.cssText =
    r && chartFrame && r.width > 0 && r.height > 0
      ? `left:${r.x + chartFrame.x}px;top:${r.y + chartFrame.y}px;width:${r.width}px;height:${r.height}px;display:block`
      : "display:none";
}
function draw(sync: boolean) {
  const { x, y, width, height } = region;
  if (sync)
    [x, y, width, height].forEach((value, index) => {
      const field = inputs[index];
      if (field) field.value = String(value);
    });
  const validNumbers = [x, y, width, height].every(Number.isInteger);
  showRect(box, validNumbers ? region : undefined);
  dimensions.value = `${width} × ${height}`;
  let validation = issue;
  let marked = offending;
  if (!validNumbers && !validation)
    validation =
      "Enter whole numbers for the region coordinates and dimensions.";
  if (bounds && validNumbers && !validation && width > 0 && height > 0) {
    const edges = [
      ...(x < 0 ? ["left"] : []),
      ...(y < 0 ? ["top"] : []),
      ...(x + width > bounds.width ? ["right"] : []),
      ...(y + height > bounds.height ? ["bottom"] : []),
    ];
    if (edges.length) {
      validation = `The selection crosses the ${edges.join(" and ")} edge of the viewport. Viewport boundary: x 0–${bounds.width}, y 0–${bounds.height}.`;
      marked = bounds;
    } else if (width < 24 || height < 24) {
      validation = `The selection is ${width} × ${height}. The minimum is 24 × 24.`;
      marked = region;
    }
  }
  message.textContent = validation;
  showRect(boundary, marked);
  approve.disabled =
    pending ||
    !bounds ||
    !validNumbers ||
    x < 0 ||
    y < 0 ||
    width < 24 ||
    height < 24 ||
    x + width > bounds.width ||
    y + height > bounds.height;
  mode.disabled = fit.disabled = reset.disabled = pending || !bounds;
  inputs.forEach((input) => (input.disabled = pending || !bounds));
  positionControls();
}
function accept(result: SelectionResult, restoreInitial = false) {
  if (!result) return;
  if ("error" in result) {
    issue = result.error;
    offending = result.boundary;
    draw(false);
    return;
  }
  bounds = result.bounds;
  chartFrame = result.chartFrame;
  windowSurface = result.surface;
  showRect(shade, bounds);
  suggested = result.suggested;
  region = (restoreInitial ? result.initial : null) ?? suggested;
  setMode(restoreInitial && result.initial ? "manual" : "auto");
  draw(true);
}
function clearIssue() {
  issue = "";
  offending = undefined;
}
void bridge.selection({ type: "ready" }).then((result) => accept(result, true));
fit.addEventListener("click", async () => {
  if (pending) return;
  pending = true;
  clearIssue();
  draw(false);
  try {
    accept(await bridge.selection({ type: "autoFit" }));
  } catch {
    issue =
      "Auto Fit Chart could not verify the chart. Reopen the selector and try again.";
  } finally {
    pending = false;
    draw(false);
  }
});
reset.addEventListener("click", () => {
  clearIssue();
  setMode("manual");
  region = empty();
  draw(true);
});
mode.addEventListener("change", () => {
  clearIssue();
  const isAuto = mode.value === "auto";
  if (isAuto && suggested) region = suggested;
  if (!isAuto) region = empty();
  setMode(isAuto ? "auto" : "manual");
  draw(true);
});
for (const field of inputs)
  field.addEventListener("input", () => {
    const [x = 0, y = 0, width = 0, height = 0] = inputs.map((input) =>
      Number(input.value),
    );
    region = { x, y, width, height };
    clearIssue();
    setMode("manual");
    draw(false);
  });
function point(event: PointerEvent): Point {
  return {
    x: Math.round(
      Math.max(
        0,
        Math.min(bounds?.width ?? 0, event.clientX - (chartFrame?.x ?? 0)),
      ),
    ),
    y: Math.round(
      Math.max(
        0,
        Math.min(bounds?.height ?? 0, event.clientY - (chartFrame?.y ?? 0)),
      ),
    ),
  };
}
surface.addEventListener("pointerdown", (event) => {
  if (
    !bounds ||
    !chartFrame ||
    pending ||
    event.button !== 0 ||
    !(event.target instanceof HTMLElement) ||
    event.target.closest("#controls")
  )
    return;
  if (
    !event.target.closest("#rect") &&
    (event.clientX < chartFrame.x ||
      event.clientY < chartFrame.y ||
      event.clientX >= chartFrame.x + chartFrame.width ||
      event.clientY >= chartFrame.y + chartFrame.height)
  )
    return;
  const raw = event.target.closest<HTMLElement>("[data-drag]")?.dataset.drag;
  const usable = region.width >= 24 && region.height >= 24 && !approve.disabled;
  gesture = {
    anchor: point(event),
    mode: usable ? ((raw as DragMode | undefined) ?? "draw") : "draw",
    initial: { ...region },
    pointer: event.pointerId,
  };
  event.preventDefault();
  if (event.isTrusted) surface.setPointerCapture(event.pointerId);
  clearIssue();
  setMode("manual");
  update(event);
});
function update(event: PointerEvent) {
  if (!gesture || !bounds || event.pointerId !== gesture.pointer) return;
  region = editRegion(
    bounds,
    gesture.initial,
    gesture.anchor,
    point(event),
    gesture.mode,
  );
  draw(true);
}
surface.addEventListener("pointermove", update);
surface.addEventListener("pointerup", (event) => {
  if (gesture?.pointer !== event.pointerId) return;
  update(event);
  gesture = null;
  positionControls();
});
const endGesture = () => {
  gesture = null;
  positionControls();
};
surface.addEventListener("lostpointercapture", endGesture);
surface.addEventListener("pointercancel", endGesture);
const cancel = () => void bridge.selection({ type: "cancel" });
surface.querySelector("#cancel")?.addEventListener("click", cancel);
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") cancel();
});
approve.addEventListener("click", async () => {
  if (approve.disabled || pending) return;
  pending = true;
  clearIssue();
  draw(false);
  try {
    accept(await bridge.selection({ type: "approve", rect: region }));
  } catch {
    issue = "Could not approve the region. Cancel and select it again.";
  } finally {
    pending = false;
    draw(false);
  }
});
