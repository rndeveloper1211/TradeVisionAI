import type { Bridge, Rect } from "../../../shared/schemas/ipc";
import {
  editRegion,
  type DragMode,
  type Point,
} from "../../../shared/utils/selection";
import "./selector.css";

const bridge = (window as Window & { tradevision: Bridge }).tradevision;
const surface = document.querySelector<HTMLDivElement>("#selector")!;
surface.innerHTML = `
  <div id="rect" data-drag="move">
    <output id="dimensions"></output>
    <div class="handle" data-drag="nw"></div><div class="handle" data-drag="ne"></div>
    <div class="handle" data-drag="sw"></div><div class="handle" data-drag="se"></div>
  </div>
  <div id="controls">
    <strong>Select chart region</strong>
    <span>Drag over the plot. Move the rectangle or drag a corner to resize it.</span>
    <div class="fields">
      <label>X<input type="number" min="0" value="0"></label><label>Y<input type="number" min="0" value="0"></label>
      <label>Width<input type="number" min="24" value="0"></label><label>Height<input type="number" min="24" value="0"></label>
    </div>
    <div id="selection-error" role="alert"></div>
    <div class="actions"><button id="cancel">Cancel</button><button id="approve" disabled>Approve region</button></div>
  </div>`;
const box = surface.querySelector<HTMLDivElement>("#rect")!;
const dimensions = surface.querySelector<HTMLOutputElement>("#dimensions")!;
const message = surface.querySelector<HTMLDivElement>("#selection-error")!;
const approve = surface.querySelector<HTMLButtonElement>("#approve")!;
const inputs = [...surface.querySelectorAll("input")];

let bounds: Rect | null = null;
let gesture: {
  anchor: Point;
  initial: Rect;
  mode: DragMode;
  pointer: number;
} | null = null;
let region: Rect = { x: 0, y: 0, width: 0, height: 0 };
let pending = false;
void bridge.selection({ type: "ready" }).then((result) => {
  if (!result || !("bounds" in result)) return;
  bounds = result.bounds;
  if (result.initial) region = result.initial;
  draw(true);
});

function draw(sync: boolean) {
  const { x, y, width, height } = region;
  if (sync)
    [x, y, width, height].forEach((value, i) => {
      const field = inputs[i];
      if (field) field.value = String(value);
    });
  const positive =
    width > 0 && height > 0 && Number.isFinite(x) && Number.isFinite(y);
  box.style.cssText = `left:${x}px;top:${y}px;width:${width}px;height:${height}px;display:${positive ? "block" : "none"}`;
  dimensions.value = `${width} × ${height}`;
  approve.disabled =
    pending ||
    !bounds ||
    ![x, y, width, height].every(Number.isInteger) ||
    x < 0 ||
    y < 0 ||
    width < 24 ||
    height < 24 ||
    x + width > bounds.width ||
    y + height > bounds.height;
}
for (const field of inputs)
  field.addEventListener("input", () => {
    const [x = 0, y = 0, width = 0, height = 0] = inputs.map((input) =>
      Number(input.value),
    );
    region = { x, y, width, height };
    message.textContent = "";
    draw(false);
  });
function point(event: PointerEvent): Point {
  return {
    x: Math.round(Math.max(0, Math.min(bounds?.width ?? 0, event.clientX))),
    y: Math.round(Math.max(0, Math.min(bounds?.height ?? 0, event.clientY))),
  };
}
surface.addEventListener("pointerdown", (event) => {
  if (
    !bounds ||
    pending ||
    event.button !== 0 ||
    !(event.target instanceof HTMLElement) ||
    event.target.closest("#controls")
  )
    return;
  const raw = event.target.closest<HTMLElement>("[data-drag]")?.dataset.drag;
  const usable = region.width >= 24 && region.height >= 24 && !approve.disabled;
  const mode = usable ? ((raw as DragMode | undefined) ?? "draw") : "draw";
  const anchor = point(event);
  gesture = { anchor, mode, initial: { ...region }, pointer: event.pointerId };
  event.preventDefault();
  if (event.isTrusted) surface.setPointerCapture(event.pointerId);
  message.textContent = "";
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
});
surface.addEventListener("lostpointercapture", () => {
  gesture = null;
});
surface.addEventListener("pointercancel", () => {
  gesture = null;
});
const cancel = () => void bridge.selection({ type: "cancel" });
surface.querySelector("#cancel")?.addEventListener("click", cancel);
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") cancel();
});
approve.addEventListener("click", async () => {
  if (approve.disabled || pending) return;
  pending = true;
  message.textContent = "";
  draw(false);
  for (const input of inputs) input.disabled = true;
  try {
    const result = await bridge.selection({ type: "approve", rect: region });
    if (result && "error" in result) message.textContent = result.error;
  } catch {
    message.textContent =
      "Could not approve the region. Cancel and select it again.";
  } finally {
    pending = false;
    for (const input of inputs) input.disabled = false;
    draw(false);
  }
});
