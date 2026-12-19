const plot = document.querySelector("#plot");
const origin = location.hostname;
const path = location.pathname;
const inside = window.parent !== window || path.includes("/charting_library/");
const chartiq = origin.includes("zerodha") || origin === "pro.upstox.com";
const useFrame =
  !inside && (origin === "www.angelone.in" || origin === "tv.dhan.co");
let revision = 0;
let canvas;

if (inside) {
  document.querySelector("header").remove();
  plot.style.height = "100%";
}
if (useFrame) {
  const frame = document.createElement("iframe");
  frame.id = "tradingview_fixture";
  frame.title = "Embedded fixture chart";
  if (origin === "www.angelone.in") {
    const chartDocument = document.documentElement.outerHTML;
    frame.src = "about:blank";
    frame.setAttribute("data-widget-options", "fixture");
    plot.append(frame);
    frame.contentDocument.open();
    frame.contentDocument.write(chartDocument);
    frame.contentDocument.close();
  } else {
    frame.src = "/charting_library/sameorigin.html";
    plot.append(frame);
  }
} else {
  if (chartiq) {
    plot.innerHTML =
      '<cq-context><div class="stx-chart"><div class="stx-holder"><canvas></canvas></div></div></cq-context>';
  } else if (inside && parent.location.hostname === "www.angelone.in") {
    plot.innerHTML = `<div class="chart-container complete-chart">
      <div data-name="chart-header" class="chart-header"><b>NIFTY 50</b> · 5m · O 101 H 106 L 99 C 104</div>
      <div class="pane"><canvas data-name="pane-canvas"></canvas></div>
      <div class="price-axis" data-name="price-axis">110.00<br>100.00</div>
      <div class="volume-panel" data-name="volume-panel">Volume 12K</div>
      <div class="time-axis" data-name="time-axis">09:15 · 09:20 · 09:25</div>
    </div>`;
  } else if (origin === "unverified.example.test") {
    plot.innerHTML = "<canvas></canvas>";
  } else {
    plot.innerHTML =
      '<div class="chart-container pane"><canvas data-name="pane-canvas"></canvas></div>';
  }
  canvas = plot.querySelector("canvas");
}

function paint() {
  if (!canvas) return;
  const width = (canvas.width = Math.max(160, canvas.clientWidth));
  const height = (canvas.height = Math.max(100, canvas.clientHeight));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#0e1824";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#263b4a";
  for (let row = 20; row < height; row += 30) ctx.fillRect(0, row, width, 1);
  for (let i = 0; i < width / 10; i++) {
    const y = height * 0.25 + 44 * Math.sin(i * 0.4 + revision);
    ctx.fillStyle = i % 3 === 0 ? "#f27a82" : "#49dfaf";
    ctx.fillRect(i * 10, y, 5, 17);
    ctx.fillRect(i * 10 + 2, y - 5, 1, 27);
  }
  ctx.fillStyle = "#3575b9";
  ctx.fillRect(25, 55, 48, 36);
}
function changePlot() {
  revision++;
  paint();
  plot.querySelector("iframe")?.contentWindow.changePlot?.();
}
function fixtureScreen(kind) {
  document.querySelector("#auth")?.remove();
  document.querySelector("#chart-controls")?.remove();
  if (kind === "none") return;
  if (kind === "tradeone-legend" || kind === "unrecognized-overlay") {
    const overlay = document.createElement("div");
    overlay.id = "chart-controls";
    overlay.style.cssText = `left:${Math.round(plot.clientWidth * 0.2) - 22}px;top:${Math.round(plot.clientHeight * 0.2) - 10}px;width:44px;height:20px;background:#263749`;
    if (kind === "tradeone-legend") {
      overlay.dataset.name = "legend-series-item-fixture";
      overlay.innerHTML =
        '<span class="titlesWrapper-fixture" data-name="legend-source-interval" style="display:block;height:100%">5m</span>';
    } else {
      overlay.className = "fixture-popover session-secret-fixture";
      overlay.textContent = "Mock overlay text";
    }
    plot.querySelector(".complete-chart").append(overlay);
    return;
  }
  if (kind === "overlap") {
    const control = document.createElement("button");
    control.id = "chart-controls";
    control.textContent = "Plot overlay";
    plot.append(control);
    return;
  }
  if (kind === "order-launcher" || kind === "order-form-open") {
    // A compact wrapper around a TradingView order shortcut is not itself
    // an order ticket. An actual input inside it must still block backtests.
    const wrapper = document.createElement("div");
    wrapper.id = "chart-controls";
    wrapper.dataset.name = "order-form";
    wrapper.style.cssText = "width:43px;height:45px;background:#682f35";
    wrapper.innerHTML =
      kind === "order-launcher"
        ? '<button aria-label="Open order form">Order</button>'
        : '<input name="quantity" type="number"><button>Buy</button>';
    plot.querySelector(".complete-chart").append(wrapper);
    return;
  }
  if (kind === "order") {
    const panel = document.createElement("aside");
    panel.id = "chart-controls";
    panel.className = "order-panel";
    panel.style.cssText = "width:90px;height:70px;background:#682f35";
    panel.textContent = "Mock order panel";
    plot.append(panel);
    return;
  }
  if (kind === "frame") {
    const frame = document.createElement("iframe");
    frame.id = "auth";
    frame.src =
      "https://unverified.example.test/charting_library/sameorigin.html";
    document.body.append(frame);
    return;
  }
  const overlay = document.createElement("section");
  overlay.id = "auth";
  if (kind === "otp")
    overlay.innerHTML =
      '<h2>Verification fixture</h2><input name="verification-code" autocomplete="one-time-code">';
  if (kind === "login")
    overlay.innerHTML =
      '<h2>Sign-in fixture</h2><form><input name="username"><input type="password"></form>';
  if (kind === "payment")
    overlay.innerHTML =
      '<div role="dialog"><input autocomplete="cc-number" aria-label="Card number"></div>';
  document.body.append(overlay);
}
window.fixtureScreen = fixtureScreen;
window.changePlot = changePlot;
document.querySelector("#shift")?.addEventListener("click", changePlot);
if (path.includes("/login")) fixtureScreen("login");
window.addEventListener("resize", paint);
paint();
