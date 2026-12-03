const canvas = document.querySelector("canvas");
const context = canvas.getContext("2d");
let revision = 0;
function draw() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const scale = window.devicePixelRatio;
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  context.scale(scale, scale);
  context.fillStyle = "#0e1824";
  context.fillRect(0, 0, width, height);
  const plot = width - 62;
  context.font = "11px system-ui";
  for (let i = 1; i < 8; i++) {
    const y = (i * height) / 8;
    context.fillStyle = "#203246";
    context.fillRect(0, y, plot, 1);
    context.fillStyle = "#8fa3b6";
    context.fillText(String(24080 - i * 20), plot + 8, y + 3);
  }
  const count = 43;
  const step = Math.max(1, (plot - 18) / count);
  const point = (i) =>
    height *
    (0.53 -
      i * 0.004 +
      0.13 * Math.sin(i * 0.24 + revision * 0.85) +
      0.05 * Math.cos(i * 0.97));
  for (let i = 0; i < count; i++) {
    const x = 10 + i * step;
    const a = point(i - 1);
    const b = point(i);
    context.fillStyle = b < a ? "#44dbad" : "#ed717e";
    context.fillRect(x, Math.min(a, b) - 7, 1, Math.abs(a - b) + 14);
    context.fillRect(
      x - step * 0.25,
      Math.min(a, b),
      Math.max(1, step * 0.52),
      Math.max(2, Math.abs(a - b)),
    );
    context.globalAlpha = 0.24;
    const volume = 8 + 25 * Math.abs(Math.sin(i * 0.53 + revision));
    context.fillRect(
      x - step * 0.25,
      height - 25 - volume,
      Math.max(1, step * 0.52),
      volume,
    );
    context.globalAlpha = 1;
    if (i % 8 === 0) {
      context.fillStyle = "#8fa3b6";
      context.fillText("10:" + String(i + 10).padStart(2, "0"), x, height - 7);
    }
  }
}
document.getElementById("update").addEventListener("click", () => {
  revision++;
  draw();
});
window.addEventListener("resize", draw);
draw();
