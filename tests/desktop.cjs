/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const WebSocket = require("ws");
const { spawn } = require("node:child_process");
const {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  writeFile,
} = require("node:fs/promises");
const { createServer } = require("node:net");
const { resolve, join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const fixture = "tradevision-chart://local/chart";
const sockets = new Set();
let app;
let endpoint;
async function waitFor(check, description, timeout = 18000) {
  const end = Date.now() + timeout;
  let error;
  while (Date.now() < end) {
    try {
      const result = await check();
      if (result) return result;
    } catch (caught) {
      error = caught;
    }
    await delay(120);
  }
  throw Error(
    `Timed out: ${description}${error ? " (" + error.message + ")" : ""}`,
  );
}
async function launch(profile, useBrokerFixtures = false) {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  endpoint = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    TV_DESKTOP_TEST_PROFILE: profile,
    TV_DESKTOP_RUNNER_PID: String(process.pid),
    TV_DESKTOP_BROKER_FIXTURES: useBrokerFixtures ? "1" : "0",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  app = spawn(
    require("electron"),
    [
      ".",
      "--tradevision-desktop-test",
      // Keep the fixture rendering when another Windows app covers the test window.
      "--disable-features=CalculateNativeWinOcclusion",
      `--remote-debugging-port=${port}`,
      "--remote-debugging-address=127.0.0.1",
    ],
    { env, stdio: ["ignore", "ignore", "inherit"] },
  );
  return connect(
    await target(
      (t) => t.url === "tradevision-app://desktop/index.html",
      "desktop shell",
    ),
  );
}
async function target(match, description) {
  return waitFor(async () => {
    if (app.exitCode !== null) throw Error(`Electron exited ${app.exitCode}`);
    const response = await fetch(endpoint + "/json/list", {
      signal: AbortSignal.timeout(1000),
    });
    return (await response.json()).find(match);
  }, description);
}
async function connect(info) {
  const socket = new WebSocket(info.webSocketDebuggerUrl);
  sockets.add(socket);
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const pending = new Map();
  let sequence = 0;
  socket.on("message", (data) => {
    const message = JSON.parse(data);
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.error) entry.reject(Error(message.error.message));
    else entry.resolve(message.result);
  });
  const command = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error(`CDP timeout: ${method}`));
      }, 5000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return {
    command,
    async eval(expression) {
      const value = await command("Runtime.evaluate", {
        expression,
        userGesture: true,
        awaitPromise: true,
        returnByValue: true,
      });
      if (value.exceptionDetails)
        throw Error(
          value.exceptionDetails.exception?.description ??
            value.exceptionDetails.text,
        );
      return value.result.value;
    },
  };
}
async function close() {
  for (const socket of sockets) socket.close();
  sockets.clear();
  if (!app || app.exitCode !== null || app.signalCode) return;
  const exited = new Promise((resolve) => app.once("exit", resolve));
  app.kill();
  await exited;
}
async function main() {
  const scratch = resolve(".tools/desktop");
  await mkdir(scratch, { recursive: true });
  const profile = await mkdtemp(join(scratch, "profile-"));
  const ui = await launch(profile);
  const cmd = (command) =>
    ui.eval(`window.tradevision.command(${JSON.stringify(command)})`);
  const state = async () => (await cmd({ type: "state" })).state;
  const call = async (command) => {
    const result = await cmd(command);
    assert.equal(result.ok, true, result.error);
    return result;
  };
  await waitFor(
    () => ui.eval("!!document.querySelector('[data-viewport]')"),
    "workspace rendered",
  );
  await waitFor(
    async () => (await state()).window.maximized,
    "default maximized window",
  );
  assert.equal((await state()).workspace.navCollapsed, true);
  const setMode = (mode) => call({ type: "displayMode", mode });
  const layoutMetrics = () =>
    ui.eval(`new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const box = s => document.querySelector(s)?.getBoundingClientRect();
    const view = box("[data-viewport]");
    const terminal = box(".terminal");
    const main = box(".main");
    const assertable = [...document.querySelectorAll(".workspace-tools button, .workspace-tools select, .address button, .address select, .address input, .broker-row button, .broker-row select, .tabs-bar > button")].filter(e=>e.getClientRects().length);
    resolve({
      navToggleVisible:getComputedStyle(document.querySelector(".nav-toggle")).visibility === "visible",
      rootOverflow:document.documentElement.scrollWidth>innerWidth || document.body.scrollWidth>innerWidth || terminal.right>innerWidth+1,
      clipped:assertable.filter(e=>{const r=e.getBoundingClientRect();return r.left<main.left-1||r.right>main.right+1||r.top<0||r.bottom>innerHeight+1||r.width<=0}).map(e=>e.getAttribute("aria-label")||e.textContent),
      viewport:{left:view.left,top:view.top,right:view.right,bottom:view.bottom,width:view.width,height:view.height},
      panel:box(".split .analysis")?.width||0,
      width:innerWidth,height:innerHeight,dpr:devicePixelRatio,
    });
  })))`);
  const hostMetrics = await layoutMetrics();
  const matrix = [];
  for (const [width, height] of [
    [1280, 720],
    [1366, 768],
    [1600, 900],
    [1920, 1080],
  ]) {
    for (const scale of [1, 1.25, 1.5]) {
      const logical = {
        width: Math.floor(width / scale),
        height: Math.floor(height / scale),
      };
      await ui.command("Emulation.setDeviceMetricsOverride", {
        ...logical,
        deviceScaleFactor: scale,
        mobile: false,
      });
      const row = { width, height, scale, modes: {} };
      for (const mode of ["standard", "chart", "analysis"]) {
        await setMode(mode);
        await call({
          type: "workspace",
          changes: {
            navCollapsed: mode === "standard" ? false : true,
            analysisVisible: true,
          },
        });
        const measured = await layoutMetrics();
        const context = `${width}×${height} @ ${scale} ${mode}`;
        assert.ok(Math.abs(measured.width - logical.width) <= 1, context);
        assert.ok(Math.abs(measured.height - logical.height) <= 1, context);
        assert.ok(Math.abs(measured.dpr - scale) < 0.01, context);
        assert.equal(measured.rootOverflow, false, context);
        assert.equal(measured.navToggleVisible, true, context);
        assert.deepEqual(measured.clipped, [], context);
        assert.ok(measured.viewport.width >= logical.width * 0.4, context);
        assert.ok(measured.viewport.height >= logical.height - 145, context);
        row.modes[mode] = {
          chartWidth: measured.viewport.width,
          chartHeight: measured.viewport.height,
          panel: measured.panel,
        };
      }
      matrix.push(row);
    }
  }
  await writeFile(
    join(scratch, "layout-matrix.json"),
    JSON.stringify({ hostMetrics, matrix }, null, 2),
  );
  await ui.command("Emulation.clearDeviceMetricsOverride");
  await setMode("standard");
  await call({
    type: "workspace",
    changes: { navCollapsed: true, analysisVisible: true },
  });
  const key = (key, options = {}) =>
    ui.eval(
      `document.body.dispatchEvent(new KeyboardEvent("keydown",${JSON.stringify({ key, bubbles: true, cancelable: true, ...options })}))`,
    );
  await ui.eval("document.querySelector('.nav-toggle').click()");
  await waitFor(
    async () => !(await state()).workspace.navCollapsed,
    "visible sidebar toggle expands navigation",
  );
  await key("b", { ctrlKey: true });
  await waitFor(
    async () => (await state()).workspace.navCollapsed,
    "Ctrl+B collapses navigation",
  );
  await key("A", { ctrlKey: true, shiftKey: true });
  await waitFor(
    async () => !(await state()).workspace.analysisVisible,
    "Ctrl+Shift+A collapses analysis",
  );
  await key("A", { ctrlKey: true, shiftKey: true });
  await waitFor(
    async () => (await state()).workspace.analysisVisible,
    "Ctrl+Shift+A restores analysis",
  );
  await ui.eval(
    `document.querySelector(".splitter").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",bubbles:true,cancelable:true}))`,
  );
  await waitFor(
    async () => (await state()).workspace.analysisWidth === 296,
    "analysis panel keyboard resize",
  );
  await waitFor(
    async () => Math.abs((await layoutMetrics()).panel - 296) < 2,
    "keyboard resize rendered before pointer drag",
  );
  const handlePoint = await ui.eval(`(() => {
    const box=document.querySelector(".splitter").getBoundingClientRect();
    return {x:Math.floor(box.left+box.width/2),y:Math.floor(box.top+35)};
  })()`);
  await ui.command("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    ...handlePoint,
  });
  await ui.command("Input.dispatchMouseEvent", {
    type: "mousePressed",
    button: "left",
    buttons: 1,
    clickCount: 1,
    ...handlePoint,
  });
  await ui.command("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    button: "left",
    buttons: 1,
    x: handlePoint.x - 30,
    y: handlePoint.y,
  });
  await ui.command("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    button: "left",
    buttons: 0,
    clickCount: 1,
    x: handlePoint.x - 30,
    y: handlePoint.y,
  });
  await waitFor(
    async () => (await state()).workspace.analysisWidth >= 320,
    "analysis panel pointer drag persists width",
  );
  await call({ type: "workspace", changes: { analysisWidth: 280 } });

  const home = await ui.command("Page.captureScreenshot");
  await writeFile(
    join(scratch, "workspace.png"),
    Buffer.from(home.data, "base64"),
  );
  await ui.eval(
    "[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Open local chart')).click()",
  );
  const local = await connect(
    await target((t) => t.url === fixture, "local Chromium chart"),
  );
  await waitFor(
    () =>
      local.eval(
        "document.querySelector('canvas')?.width>100 && typeof document.querySelector('button')?.onclick !== 'undefined'",
      ),
    "chart rendered",
  );
  const nativeFit = async () => {
    const viewport = await ui.eval(`(() => {
      const {left,right,top,bottom}=document.querySelector("[data-viewport]").getBoundingClientRect();
      return {left,right,top,bottom};
    })()`);
    const bounds = (await state()).window.viewport;
    return (
      bounds &&
      bounds.x === Math.ceil(viewport.left) &&
      bounds.y === Math.ceil(viewport.top) &&
      bounds.width === Math.floor(viewport.right) - Math.ceil(viewport.left) &&
      bounds.height === Math.floor(viewport.bottom) - Math.ceil(viewport.top)
    );
  };
  await waitFor(nativeFit, "native view matches the shell viewport");
  assert.equal((await state()).tabs.find((t) => t.url === fixture)?.zoom, 0.85);
  const remoteIsolation = await local.eval(
    "({node:typeof require, process:typeof process, bridge:typeof window.tradevision, secure:isSecureContext})",
  );
  assert.deepEqual(remoteIsolation, {
    node: "undefined",
    process: "undefined",
    bridge: "undefined",
    secure: true,
  });
  await waitFor(async () => {
    const saved = await state();
    return saved.tabs.find(
      (tab) => tab.id === saved.active && tab.url === fixture && !tab.loading,
    );
  }, "fixture navigation");
  assert.equal(
    (await cmd({ type: "navigate", url: "file:///C:/Windows/win.ini" })).ok,
    false,
  );
  assert.equal((await cmd({ type: "capture" })).ok, false);
  assert.equal(
    (await cmd({ type: "settings", settings: { version: 99 } })).ok,
    false,
  );
  const chart = await local.command("Page.captureScreenshot");
  await writeFile(
    join(scratch, "fixture.png"),
    Buffer.from(chart.data, "base64"),
  );
  async function approve() {
    await call({ type: "select" });
    const overlay = await waitFor(
      async () =>
        connect(
          await target(
            (t) => t.url === "tradevision-app://desktop/selection.html",
            "native selection overlay",
          ),
        ),
      "selection DevTools target ready",
    );
    await waitFor(
      () => overlay.eval("!!document.querySelector('#approve')"),
      "selector rendered",
    );
    await overlay.eval(`
      [...document.querySelectorAll('input')].forEach((input,index)=>{
        input.value=[20,77,300,183][index];
        input.dispatchEvent(new Event('input'));
      });
    `);
    assert.equal(
      await overlay.eval("document.querySelector('#approve').disabled"),
      false,
    );
    await overlay.eval(
      "setTimeout(() => document.querySelector('#approve').click(), 100); true",
    );
    const approved = await waitFor(
      async () => (await state()).region,
      "chart approval",
    );
    assert.deepEqual(approved, { x: 20, y: 77, width: 300, height: 183 });
    await waitFor(
      async () => (await state()).captureStatus.state === "ready",
      "approved region cropped preview",
    );
  }
  await approve();
  await call({ type: "both" });
  await waitFor(
    () => ui.eval("document.querySelector('.preview img')?.naturalWidth>0"),
    "visible screenshot preview",
  );
  const preview = await ui.eval(
    "({url:document.querySelector('.preview img').src,width:document.querySelector('.preview img').naturalWidth})",
  );
  assert.ok(preview.url.startsWith("data:image/jpeg;base64,"));
  assert.ok(
    preview.width >= 300 && preview.width <= 900,
    "crop must be sized to region and display scale",
  );
  await writeFile(
    join(scratch, "region.jpg"),
    Buffer.from(preview.url.split(",")[1], "base64"),
  );
  const screenshot = await ui.command("Page.captureScreenshot");
  await writeFile(
    join(scratch, "scanner-preview.png"),
    Buffer.from(screenshot.data, "base64"),
  );

  const settings = (await state()).settings;
  settings.scanner.interval = 1;
  await call({ type: "settings", settings });
  await call({ type: "start" });
  await waitFor(
    async () => (await state()).scan.skipped > 0,
    "Smart Auto duplicate skip",
  );
  await local.eval("document.querySelector('#update').click()");
  await waitFor(
    async () => (await state()).scan.total === 2,
    "Smart Auto meaningful change",
  );

  await call({ type: "pause" });
  const before = (await state()).scan.total;
  await delay(1200);
  assert.equal((await state()).scan.total, before);
  await call({ type: "capture" });
  assert.equal((await state()).scan.total, before + 1);
  settings.scanner.mode = "fixed";
  settings.scanner.skipDuplicates = false;
  await call({ type: "settings", settings });
  await call({ type: "resume" });
  await waitFor(async () => {
    const current = await state();
    if (current.scan.total > before + 1) return true;
    throw Error(
      JSON.stringify({
        scan: current.scan,
        capture: current.captureStatus,
        region: current.region,
      }),
    );
  }, "Fixed Interval capture");
  await call({ type: "stop" });

  settings.scanner.interval = 30;
  await call({ type: "settings", settings });
  await call({ type: "start" });
  const standardWidth = (await layoutMetrics()).viewport.width;
  await key("A", { ctrlKey: true, shiftKey: true });
  await waitFor(async () => {
    const current = await state();
    return (
      current.scan.status === "paused" &&
      current.region === null &&
      !current.workspace.analysisVisible
    );
  }, "hiding analysis pauses and invalidates capture");
  assert.equal((await cmd({ type: "capture" })).ok, false);
  await waitFor(nativeFit, "native bounds grow after panel collapse");
  assert.ok((await layoutMetrics()).viewport.width > standardWidth + 180);
  await key("A", { ctrlKey: true, shiftKey: true });
  await waitFor(nativeFit, "native bounds shrink after panel restore");
  await key("F11");
  await waitFor(
    async () => (await state()).window.fullscreen && (await nativeFit()),
    "F11 enters native chart fullscreen",
  );
  const fullMode = await ui.command("Page.captureScreenshot");
  await writeFile(
    join(scratch, "fullscreen-layout.png"),
    Buffer.from(fullMode.data, "base64"),
  );
  assert.equal(
    await ui.eval(
      "document.querySelector('.sidebar') === null && document.querySelector('.split .analysis') === null",
    ),
    true,
  );
  await key("F11");
  await waitFor(
    async () => !(await state()).window.fullscreen && (await nativeFit()),
    "F11 exits native chart fullscreen",
  );
  await approve();
  await call({ type: "stop" });

  settings.scanner.mode = "manual";
  settings.theme = "light";
  await call({ type: "settings", settings });
  assert.equal((await cmd({ type: "start" })).ok, false);
  await call({ type: "capture" });
  assert.equal((await state()).scan.status, "stopped");
  await call({ type: "zoom", zoom: 1.25 });
  assert.equal((await state()).region, null);
  await approve();
  await call({ type: "capture" });
  await key("0", { ctrlKey: true });
  await waitFor(
    async () =>
      (await state()).tabs.find((t) => t.url === fixture)?.zoom === 0.85,
    "Ctrl+0 resets site zoom",
  );
  await call({ type: "zoom", zoom: 1.25 });
  await call({ type: "refresh" });
  await waitFor(
    async () => (await state()).region === null,
    "region invalidated on navigation",
  );
  await waitFor(async () => {
    const snapshot = await state();
    return snapshot.tabs.some(
      (tab) =>
        tab.id === snapshot.active && !tab.loading && tab.url === fixture,
    );
  }, "fixture refresh");
  const detail = fixture + "/detail";
  await local.eval(
    `setTimeout(() => location.href = ${JSON.stringify(detail)}, 100); true`,
  );
  const locationMatches = async (url, availability) => {
    const snapshot = await state();
    return snapshot.tabs.some(
      (tab) =>
        tab.id === snapshot.active &&
        !tab.loading &&
        tab.url === url &&
        tab[availability],
    );
  };
  await waitFor(async () => {
    const match = await locationMatches(detail, "back");
    if (!match) {
      const snapshot = await state();
      const tab = snapshot.tabs.find((tab) => tab.id === snapshot.active);
      throw Error(
        JSON.stringify({
          url: tab?.url,
          back: tab?.back,
          error: tab?.error,
          actual: await local.eval("location.href"),
        }),
      );
    }
    return true;
  }, "Chromium back history");
  await call({ type: "back" });
  await waitFor(() => locationMatches(fixture, "forward"), "back navigation");
  await call({ type: "forward" });
  await waitFor(() => locationMatches(detail, "back"), "forward navigation");
  const fixtureId = (await state()).active;
  await call({ type: "new" });
  assert.notEqual((await state()).active, fixtureId);
  const blankId = (await state()).active;
  await call({ type: "switch", id: fixtureId });
  assert.equal((await state()).active, fixtureId);
  await call({ type: "close", id: blankId });
  assert.ok(!(await state()).tabs.some((tab) => tab.id === blankId));
  await ui.command("Emulation.setDeviceMetricsOverride", {
    width: 800,
    height: 520,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const initialTab = (await state()).active;
  for (let index = 0; index < 6; index++) await call({ type: "new" });
  await waitFor(
    () =>
      ui.eval(`(() => {
    const strip=document.querySelector(".tab-strip");
    const active=strip.querySelector('[data-active="true"]');
    const visible=strip.getBoundingClientRect();
    const tab=active.getBoundingClientRect();
    return strip.scrollWidth>strip.clientWidth && strip.scrollLeft>0 &&
      getComputedStyle(strip).scrollbarWidth==="none" && tab.right<=visible.right+1 && tab.left>=visible.left-1;
  })()`),
    "active tab scrolls into view without a track",
  );
  await call({ type: "switch", id: initialTab });
  for (const tab of (await state()).tabs)
    if (tab.id !== initialTab) await call({ type: "close", id: tab.id });
  await ui.command("Emulation.clearDeviceMetricsOverride");
  await call({
    type: "workspace",
    changes: {
      navCollapsed: false,
      analysisVisible: false,
      analysisWidth: 325,
    },
  });
  await close();

  const reopened = await launch(profile);
  const restored = await waitFor(
    async () =>
      (await reopened.eval("window.tradevision?.command({type:'state'})"))
        ?.state,
    "settings restored on relaunch",
  );
  assert.equal(restored.settings.theme, "light");
  assert.equal(restored.settings.scanner.mode, "manual");
  assert.equal(restored.scan.status, "stopped");
  assert.equal(restored.region, null);
  assert.equal(restored.workspace.navCollapsed, false);
  assert.equal(restored.workspace.analysisVisible, false);
  assert.equal(restored.workspace.analysisWidth, 325);
  await reopened.eval("window.tradevision.command({type:'fixture'})");
  await waitFor(async () => {
    const snapshot = (
      await reopened.eval("window.tradevision.command({type:'state'})")
    ).state;
    return snapshot.tabs.some(
      (tab) => tab.url === fixture && !tab.loading && tab.zoom === 1.25,
    );
  }, "saved site zoom restored after relaunch");
  console.log(
    "Responsive matrix:",
    matrix.length,
    "resolution/DPI combinations × 3 split modes. Native display DPR:",
    hostMetrics.dpr,
  );
  console.log(
    "Desktop checks passed: workspace, Chromium fixture, isolation, IPC, region approval, cropped preview, all capture modes, scanner controls, zoom/navigation invalidation, tabs, workspace shortcuts and fullscreen, native chart bounds, restart persistence.",
  );
  console.log("Visual artifacts:", scratch);
  await close();
  await brokerChecks(scratch);
}
async function brokerChecks(scratch) {
  const profile = await mkdtemp(join(scratch, "broker-fixtures-"));
  const ui = await launch(profile, true);
  const cmd = (command) =>
    ui.eval(`window.tradevision.command(${JSON.stringify(command)})`);
  const state = async () => (await cmd({ type: "state" })).state;
  const call = async (command) => {
    const result = await cmd(command);
    assert.equal(result.ok, true, result.error);
    return result;
  };
  const status = (name) =>
    waitFor(async () => {
      const current = await state();
      if (current.captureStatus.state === name) return true;
      throw Error(
        JSON.stringify({
          capture: current.captureStatus,
          scan: current.scan,
          region: current.region,
          error: current.error,
        }),
      );
    }, `capture status ${name}`);
  const cases = [
    ["Angel One", "https://www.angelone.in/trade/tradeone/chart"],
    ["Groww", "https://groww.in/charts"],
    ["Dhan", "https://tv.dhan.co/"],
    ["Zerodha Kite", "https://kite.zerodha.com/chart/ext/ciq/NSE/DEMO/123"],
    ["Upstox", "https://pro.upstox.com/charts"],
    ["TradingView", "https://www.tradingview.com/chart/Demo/"],
  ];
  await waitFor(
    () => ui.eval("!!document.querySelector('[data-viewport]')"),
    "broker test workspace",
  );
  const settings = (await state()).settings;
  settings.scanner.interval = 1;
  settings.scanner.storage.enabled = true;
  await call({ type: "settings", settings });
  async function page(url) {
    await call({ type: "navigate", url });
    const local = await connect(
      await target((t) => t.url === url, `local fixture target ${url}`),
    );
    await waitFor(
      () => local.eval("typeof window.fixtureScreen==='function'"),
      "fixture script loaded",
    );
    return local;
  }
  async function blocked(command, label) {
    const result = await cmd(command);
    assert.equal(result.ok, false, label);
    assert.equal((await state()).region, null, label);
    return result;
  }
  async function selector() {
    const modal = await waitFor(
      async () =>
        connect(
          await target(
            (t) => t.url === "tradevision-app://desktop/selection.html",
            "broker region overlay",
          ),
        ),
      "region overlay available",
    );
    await waitFor(
      () =>
        modal.eval(
          "!!document.querySelector('#approve') && !document.querySelector('#mode').disabled && Number(document.querySelector('.fields input[min=\"24\"]').value)>0",
        ),
      "region overlay rendered",
    );
    return modal;
  }
  const selectorRegion = (modal) =>
    modal.eval(
      "[...document.querySelectorAll('.fields input')].map(field=>Number(field.value))",
    );
  const fillRegion = (modal, region) =>
    modal.eval(`
    [...document.querySelectorAll('.fields input')].forEach((field,index)=>{
      field.value=${JSON.stringify(region)}[index];
      field.dispatchEvent(new Event('input'));
    });
  `);
  const approveSelector = (modal) =>
    modal.eval(
      "setTimeout(()=>document.querySelector('#approve').click(),75);true",
    );
  async function selectChart() {
    await waitFor(async () => {
      const snapshot = await state();
      if (
        !snapshot.window.viewport ||
        snapshot.captureStatus.state === "loading"
      )
        return false;
      const result = await cmd({ type: "select" });
      if (result.ok) return true;
      if (/restore the app|wait for .*finish loading/i.test(result.error))
        return false;
      throw Error(result.error);
    }, "visible, settled chart viewport");
  }
  async function approveRegion(usePointer) {
    const modal = await selector();
    if (usePointer) {
      const rect = await modal.eval(`(() => {
        const surface=document.querySelector("#selector");
        const frame=document.querySelector("#shade").getBoundingClientRect();
        const dispatch=(type,x,y,target=surface)=>target.dispatchEvent(new PointerEvent(type,{
          bubbles:true,cancelable:true,button:0,pointerId:1,clientX:x+frame.x,clientY:y+frame.y
        }));
        dispatch("pointerdown",25,80);
        dispatch("pointermove",320,245);
        dispatch("pointerup",320,245);
        const selected=document.querySelector("#rect");
        dispatch("pointerdown",36,93,selected);
        dispatch("pointermove",46,103);
        dispatch("pointerup",46,103);
        dispatch("pointerdown",330,255,selected.querySelector('[data-drag="se"]'));
        dispatch("pointermove",345,268);
        dispatch("pointerup",345,268);
        return [...document.querySelectorAll(".fields input")].map(input=>Number(input.value));
      })()`);
      assert.deepEqual(
        rect,
        [35, 90, 310, 178],
        "drag, move, and corner resize preserve local coordinates",
      );
      assert.equal(
        await modal.eval("document.querySelector('#dimensions').value"),
        "310 × 178",
      );
    } else {
      await modal.eval(`
        [...document.querySelectorAll("input")].forEach((input,index)=>{
          input.value=[20,77,300,183][index];
          input.dispatchEvent(new Event("input"));
        });
      `);
    }
    assert.equal(
      await modal.eval("document.querySelector('#approve').disabled"),
      false,
    );
    await approveSelector(modal);
    try {
      await status("ready");
    } catch (error) {
      const overlayError = await modal
        .eval("document.querySelector('#selection-error')?.textContent")
        .catch(() => null);
      if (overlayError)
        console.error("Selector did not approve the fixture:", overlayError);
      throw error;
    }
    const result = await state();
    assert.deepEqual(
      result.region,
      usePointer
        ? { x: 35, y: 90, width: 310, height: 178 }
        : { x: 20, y: 77, width: 300, height: 183 },
    );
    const image = await ui.eval(
      "({width:document.querySelector('.preview img')?.naturalWidth,height:document.querySelector('.preview img')?.naturalHeight})",
    );
    assert.ok(image.width > 0 && image.height > 0);
    assert.ok(
      Math.abs(
        image.width / image.height - result.region.width / result.region.height,
      ) < 0.03,
    );
  }
  async function completeAngelChart(local) {
    const zooms = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.25, 1.5];
    const surfacePoints = () =>
      local.eval(`(() => {
      const frame=document.querySelector('iframe');
      const parent=frame.getBoundingClientRect();
      return ['.chart-header','.price-axis','.time-axis','.volume-panel'].map(selector=>{
        const box=frame.contentDocument.querySelector(selector).getBoundingClientRect();
        return {x:parent.left+box.right-8,y:parent.top+box.top+8};
      });
    })()`);
    const sampleSurface = (points, rect) =>
      ui.eval(`(() => {
      const preview=document.querySelector('.preview img'),canvas=document.createElement('canvas');
      canvas.width=preview.naturalWidth;canvas.height=preview.naturalHeight;
      const context=canvas.getContext('2d'); context.drawImage(preview,0,0);
      const rect=${JSON.stringify(rect)};
      return ${JSON.stringify(points)}.map(({x,y})=>[...context.getImageData(
        Math.floor((x-rect.x)*canvas.width/rect.width),Math.floor((y-rect.y)*canvas.height/rect.height),1,1).data].slice(0,3));
    })()`);
    const expected = [
      [112, 43, 149],
      [169, 99, 33],
      [33, 109, 97],
      [73, 59, 124],
    ];
    const assertPixels = async (zoom, rect) => {
      const points = (await surfacePoints()).map(({ x, y }) => ({
        x: x * zoom,
        y: y * zoom,
      }));
      for (const { x, y } of points)
        assert.ok(
          x >= rect.x &&
            x < rect.x + rect.width &&
            y >= rect.y &&
            y < rect.y + rect.height,
          `all chart components at ${zoom}, point ${JSON.stringify({ x, y })}, crop ${JSON.stringify(rect)}`,
        );
      const actual = await sampleSurface(points, rect);
      actual.forEach((rgb, index) =>
        rgb.forEach((value, channel) =>
          assert.ok(
            Math.abs(value - expected[index][channel]) < 15,
            `chart component ${index} at ${zoom}, sampled ${rgb}`,
          ),
        ),
      );
    };

    for (const zoom of zooms) {
      await call({ type: "zoom", zoom });
      await status("detected");
      await selectChart();
      const modal = await selector();
      assert.equal(
        await modal.eval("document.querySelector('#mode').value"),
        "auto",
      );
      const expectedRegion = await selectorRegion(modal);
      await approveSelector(modal);
      await status("ready");
      const approved = (await state()).region;
      assert.deepEqual(Object.values(approved), expectedRegion);
      assert.equal(
        await ui.eval(
          "document.querySelector('button[aria-label=\"Capture Now\"]').disabled",
        ),
        false,
      );
      await assertPixels(zoom, approved);
    }
    console.log("Angel One chart and axes passed at all 11 zoom presets.");
    await call({ type: "zoom", zoom: 0.85 });
    await status("detected");
    await selectChart();
    const analysisRegion = await selector();
    await approveSelector(analysisRegion);
    await status("ready");
    await call({ type: "both" });
    assert.deepEqual((await state()).scan.analysisData, {
      open: 101,
      high: 106,
      low: 99,
      close: 104,
    });
    await selectChart();
    const modal = await selector();
    const [x, y, width, height] = await selectorRegion(modal);
    await modal.eval("document.querySelector('#reset').click()");
    assert.deepEqual(await selectorRegion(modal), [0, 0, 0, 0]);
    assert.equal(
      await modal.eval("document.querySelector('#mode').value"),
      "manual",
    );
    await modal.eval("document.querySelector('#fit').click()");
    await waitFor(
      () =>
        modal.eval(
          "document.querySelector('#mode').value==='auto' && !document.querySelector('#approve').disabled",
        ),
      "auto fit after reset",
    );
    assert.deepEqual(await selectorRegion(modal), [x, y, width, height]);
    await fillRegion(modal, [x, 0, width, y + height]);
    await modal.eval("document.querySelector('#approve').click()");
    await waitFor(
      () =>
        modal.eval(
          "document.querySelector('#selection-error').textContent.includes('top edge') && document.querySelector('#boundary').style.display==='block'",
        ),
      "offending chart boundary shown",
    );
    await local.eval(
      "document.querySelector('iframe').contentWindow.fixtureScreen('order')",
    );
    await fillRegion(modal, [x, y, width, height]);
    await modal.eval("document.querySelector('#approve').click()");
    await waitFor(
      () =>
        modal.eval(
          "document.querySelector('#selection-error').textContent.includes('order control or panel') && document.querySelector('#boundary').style.display==='block'",
        ),
      "order panel exact boundary shown",
    );
    await local.eval(
      "document.querySelector('iframe').contentWindow.fixtureScreen('none')",
    );
    await fillRegion(modal, [x + 2, y + 2, width - 4, height - 4]);
    assert.equal(
      await modal.eval("document.querySelector('#mode').value"),
      "manual",
    );
    await approveSelector(modal);
    await status("ready");
    const manual = (await state()).region;
    await assertPixels(0.85, manual);

    settings.scanner.session = { enabled: true, start: "00:00", stop: "00:00" };
    await call({ type: "settings", settings });
    await call({ type: "start" });
    assert.equal((await state()).scan.status, "waiting");
    const beforeManual = (await state()).scan.total;
    await call({ type: "capture" });
    await status("success");
    const afterManual = await state();
    assert.equal(afterManual.scan.total, beforeManual + 1);
    assert.equal(afterManual.scan.status, "waiting");
    await assertPixels(0.85, manual);
    await call({ type: "stop" });
    settings.scanner.session.enabled = false;
    await call({ type: "settings", settings });
  }
  async function tradeOneOverlay(local) {
    const setOverlay = (kind) =>
      local.eval(
        `document.querySelector('iframe').contentWindow.fixtureScreen(${JSON.stringify(kind)})`,
      );
    const diagnostic = (reason) =>
      waitFor(async () => {
        const record = JSON.parse(
          await readFile(
            join(profile, "chart-overlay-diagnostic.json"),
            "utf8",
          ),
        );
        return record.reason === reason && record;
      }, reason);

    await call({ type: "clearRegion" });
    await selectChart();
    const clean = await selector();
    const full = await selectorRegion(clean);
    await clean.eval(
      "setTimeout(()=>document.querySelector('#cancel').click(),50);true",
    );
    await status("detected");

    await setOverlay("tradeone-legend");
    await selectChart();
    const legend = await selector();
    assert.deepEqual(
      await selectorRegion(legend),
      full,
      "passive TradeOne legend interval preserves full chart selection",
    );
    const accepted = await diagnostic("verified passive legend label");
    assert.equal(accepted.tag, "span");
    assert.equal(accepted.frame, "verified chart iframe");
    await approveSelector(legend);
    await status("ready");
    await call({ type: "capture" });

    await call({ type: "clearRegion" });
    await setOverlay("unrecognized-overlay");
    await selectChart();
    const unknown = await selector();
    const fitted = await selectorRegion(unknown);
    assert.notDeepEqual(fitted, full, "auto fit excludes the unknown overlay");
    const blockedOverlay = await diagnostic("unrecognized chart element");
    assert.equal(blockedOverlay.className, "fixture-popover");
    assert.equal(blockedOverlay.coordinateSpace, "viewport-relative DIP");
    const { x, y, width, height } = blockedOverlay.boundary;
    const [a, b, w, h] = fitted;
    assert.ok(a + w <= x || x + width <= a || b + h <= y || y + height <= b);
    await fillRegion(unknown, full);
    await unknown.eval("document.querySelector('#approve').click()");
    await waitFor(
      () =>
        unknown.eval(
          "document.querySelector('#selection-error').textContent.includes('overlay obscures')",
        ),
      "manual crop cannot include unknown overlay",
    );
    assert.equal((await state()).region, null);
    await fillRegion(unknown, fitted);
    await approveSelector(unknown);
    await status("ready");
    await call({ type: "capture" });
    await setOverlay("none");
    console.log(
      "TradeOne passive legend, unknown overlay exclusion, and safe diagnostics passed.",
    );
  }
  async function nativeBacktestGate(local) {
    const setOverlay = (kind) =>
      local.eval(
        `document.querySelector('iframe').contentWindow.fixtureScreen(${JSON.stringify(kind)})`,
      );
    await call({ type: "clearRegion" });
    await call({ type: "zoom", zoom: 0.6 });
    await status("detected");
    // Stub only the native chart drawing methods used by a backtest clear.
    // The fixture has no broker account, trading functions or network data.
    await local.eval(`(() => {
      const chart = {
        symbol: () => "NIFTY",
        resolution: () => "5",
        chartType: () => 1,
        getAllShapes: () => [],
        getShapeById: () => { throw Error("Unexpected drawing access"); },
        createShape: () => { throw Error("Unexpected drawing creation"); },
      };
      window.tvWidget = {activeChart: () => chart};
      return true;
    })()`);
    const request = {
      type: "chartBacktest",
      tab: (await state()).active,
      from: "2025-01-02",
      to: "2025-01-02",
      layers: ["orb"],
      draw: false,
      clear: true,
    };
    try {
      await call(request);
      await setOverlay("order-launcher");
      // Capture's strict pixel gate remains blocked, but native-only
      // backtest operations may exclude a verified launcher rectangle.
      await status("blocked");
      assert.equal((await cmd({ type: "capture" })).ok, false);
      assert.equal((await cmd(request)).ok, true, "native shortcut exclusion");
      for (const screen of ["order-form-open", "order", "otp", "payment"]) {
        await setOverlay(screen);
        const result = await cmd(request);
        assert.equal(result.ok, false, `native backtest blocks ${screen}`);
        assert.equal((await state()).region, null);
      }
      // Exercise the actual toolbar route and native view lifecycle. Keep the
      // genuine mock order panel open: report-only must still fail closed,
      // but it must read the restored chart rather than a detached view.
      await setOverlay("order");
      await status("blocked");
      const original = (await state()).window.viewport;
      assert.ok(original);
      const button = (label, root) =>
        ui.eval(
          `[...document.querySelectorAll(${JSON.stringify(root + " button")})].find(b=>b.textContent.trim()===${JSON.stringify(label)}).click();true`,
        );
      const reportReady = async () =>
        (await state()).window.viewport === null &&
        (await ui.eval(`(() => {
          const page = document.querySelector("[data-backtest-report]");
          return !!page && !page.hidden && !page.inert &&
            !document.querySelector(".browser").getClientRects().length &&
            !document.querySelector(".browser .backtest-page");
        })()`));
      await button("Backtest", ".broker-row");
      await waitFor(
        reportReady,
        "dedicated backtest page with native view detached",
      );
      await ui.eval(`(() => {
        const work = document.querySelector(".work");
        window.backtestRunningLayout = null;
        const observer = new MutationObserver(() => {
          if (work.dataset.backtestScreen !== "running") return;
          const rect = document.querySelector("[data-viewport]").getBoundingClientRect();
          window.backtestRunningLayout = {
            width: rect.width, height: rect.height,
            reportHidden: document.querySelector("[data-backtest-report]").hidden,
            analysisHidden: !document.querySelector(".analysis"),
            headerVisible: !!document.querySelector(".backtest-run-header")?.getClientRects().length,
          };
          observer.disconnect();
        });
        observer.observe(work, {attributes:true,attributeFilter:["data-backtest-screen"]});
        return true;
      })()`);
      await button("Run report only", "[data-backtest-report]");
      await waitFor(
        async () =>
          (await reportReady()) &&
          (await ui.eval(
            `document.querySelector("[data-backtest-report]").innerText.includes("FAILED · Saved report:")`,
          )),
        "failed attempt returns to the dedicated report page with TXT diagnostic",
      );
      const runningLayout = await ui.eval("window.backtestRunningLayout");
      assert.ok(runningLayout, "chart workspace shown during history request");
      assert.ok(
        runningLayout.height > original.height,
        "report and toolbar do not consume chart height during read",
      );
      assert.ok(
        runningLayout.width >= original.width - 2,
        "full chart width restored",
      );
      assert.equal(runningLayout.reportHidden, true);
      assert.equal(runningLayout.analysisHidden, true);
      assert.equal(runningLayout.headerVisible, true);
      const reportRoot = join(profile, "backtest-reports");
      const runs = await readdir(reportRoot);
      assert.equal(runs.length, 1);
      const diagnostic = await readFile(
        join(reportRoot, runs[0], "report.txt"),
        "utf8",
      );
      assert.match(diagnostic, /Status: FAILED/);
      assert.match(diagnostic, /chart-safety.*failed.*chart-safety-order/);
      assert.doesNotMatch(diagnostic, /STRATEGY SUMMARY/);
      await button("Back to chart", "[data-backtest-report]");
      await waitFor(async () => {
        const view = (await state()).window.viewport;
        return (
          view &&
          view.width === original.width &&
          view.height === original.height
        );
      }, "normal chart layout restored after leaving report");
      await button("Backtest", ".broker-row");
      await waitFor(reportReady, "backtest report reopened");
      assert.ok(
        await ui.eval(
          `document.querySelector("[data-backtest-report]").innerText.includes("FAILED · Saved report:")`,
        ),
        "previous report retained without rerunning or clearing markings",
      );
      await button("Back to chart", "[data-backtest-report]");
      await waitFor(
        async () => !!(await state()).window.viewport,
        "chart reattached",
      );
      await setOverlay("none");
      await call(request);
    } finally {
      await setOverlay("none");
      await local.eval("delete window.tvWidget");
      await call({ type: "zoom", zoom: 0.85 });
    }
    await status("detected");
    console.log(
      "Native backtest shortcut exclusion and unchanged sensitive-screen guards passed.",
    );
  }
  for (const [label, url] of cases) {
    console.log("Checking offline broker fixture:", label);
    const local = await page(url);
    assert.deepEqual(
      await local.eval(
        "[typeof require,typeof process,typeof window.tradevision]",
      ),
      ["undefined", "undefined", "undefined"],
    );
    await status("detected");
    if (label === "Angel One") {
      if (process.argv.includes("--overlay-only")) {
        await tradeOneOverlay(local);
        await nativeBacktestGate(local);
        return;
      }
      await completeAngelChart(local);
      await tradeOneOverlay(local);
      await nativeBacktestGate(local);
    }
    const baseline = (await state()).scan.total;
    await selectChart();
    await approveRegion(label === "Angel One");
    assert.equal(
      (await state()).scan.total,
      baseline,
      "preview is not counted or stored",
    );
    await call({ type: label === "Angel One" ? "both" : "capture" });
    await status("success");
    assert.equal((await state()).scan.total, baseline + 1);
    if (label === "Angel One") {
      assert.equal(
        (await state()).scan.analysis,
        "OHLC not found in the approved chart region",
      );
      const preview = await ui.eval(
        "document.querySelector('.preview img').src",
      );
      await writeFile(
        join(scratch, "angel-one-fixture-region.jpg"),
        Buffer.from(preview.split(",")[1], "base64"),
      );
      const cropPixels = await ui.eval(`(() => {
        const img=document.querySelector(".preview img");
        const canvas=document.createElement("canvas");
        canvas.width=img.naturalWidth;
        canvas.height=img.naturalHeight;
        const context=canvas.getContext("2d");
        context.drawImage(img,0,0);
        const read=(x,y)=>[...context.getImageData(Math.round(canvas.width*x/310),Math.round(canvas.height*y/178),1,1).data];
        return {marker:read(14,24),outside:read(48,24)};
      })()`);
      assert.ok(
        cropPixels.marker[2] > 130 &&
          cropPixels.marker[2] > cropPixels.marker[0] + 70,
        "crop contains the known blue plot marker at its expected offset",
      );
      assert.ok(
        cropPixels.outside[2] < 100,
        "crop excludes blue beyond the expected marker edge",
      );
      await call({ type: "start" });
      await waitFor(async () => {
        const current = await state();
        if (current.scan.skipped > 0) return true;
        throw Error(
          JSON.stringify({
            scan: current.scan,
            capture: current.captureStatus,
            region: current.region,
          }),
        );
      }, "Angel One fixture suppresses identical frames");
      await local.eval("window.changePlot()");
      await waitFor(async () => {
        const snapshot = await state();
        if (snapshot.scan.total > baseline + 1) return true;
        throw Error(
          JSON.stringify({
            scan: snapshot.scan,
            capture: snapshot.captureStatus,
            region: snapshot.region,
          }),
        );
      }, "Angel One fixture captures changed plot automatically");
      // The modal is on the same chart URL: a URL-only gate would miss it.
      await local.eval(
        "document.querySelector('iframe').contentWindow.fixtureScreen('otp')",
      );
      await waitFor(async () => {
        const snapshot = await state();
        if (
          snapshot.scan.status === "paused" &&
          snapshot.region === null &&
          snapshot.captureStatus.state === "blocked"
        )
          return true;
        throw Error(
          JSON.stringify({
            scan: snapshot.scan,
            capture: snapshot.captureStatus,
            region: snapshot.region,
            error: snapshot.error,
          }),
        );
      }, "OTP invalidates automatic capture");
      await blocked(
        { type: "capture" },
        "paused embedded OTP capture rejected",
      );
      await local.eval(
        "document.querySelector('iframe').contentWindow.fixtureScreen('none')",
      );
      const history = await call({ type: "history" });
      assert.ok(history.history.length >= 2);
      assert.ok(
        (
          await call({ type: "historyItem", name: history.history[0].name })
        ).frame.url.startsWith("data:image/jpeg;base64,"),
      );
    }
    for (const screen of ["login", "otp", "payment"]) {
      await local.eval(`window.fixtureScreen(${JSON.stringify(screen)})`);
      await blocked({ type: "select" }, `${label} ${screen} rejected`);
      await status("blocked");
    }
    await local.eval("window.fixtureScreen('none')");
    await status("detected");
    if (label === "Angel One") {
      await local.eval("window.fixtureScreen('frame')");
      await blocked({ type: "select" }, "cross-origin frame rejected");
      await status("blocked");
      await local.eval("window.fixtureScreen('none')");
      await status("detected");
      await selectChart();
      await approveRegion(false);
      settings.scanner.mode = "fixed";
      settings.scanner.skipDuplicates = false;
      await call({ type: "settings", settings });
      const count = (await state()).scan.total;
      await call({ type: "resume" });
      await waitFor(
        async () => (await state()).scan.total > count,
        "fixed interval capture on Angel One fixture",
      );
      await call({ type: "stop" });
      await call({ type: "zoom", zoom: 1.25 });
      assert.equal(
        (await state()).region,
        null,
        "broker zoom invalidates approval",
      );
      await status("detected");
      await selectChart();
      await approveRegion(false);
      await call({ type: "capture" });
    }
  }
  await page("https://mychart.example.test/chart");
  await status("unsupported");
  await call({ type: "customChart" });
  await approveRegion(false);
  await call({ type: "capture" });
  await status("success");
  await page("https://unverified.example.test/chart");
  await blocked(
    { type: "customChart" },
    "unrecognized canvas cannot become a custom chart",
  );
  console.log(
    "Offline broker fixture checks passed: Angel One, Groww, Dhan, Kite, Upstox, TradingView and guarded Custom Chart. No live broker endpoints were contacted.",
  );
}
async function indexChecks() {
  const folder = resolve(".tools/desktop");
  await mkdir(folder, { recursive: true });
  const profile = await mkdtemp(join(folder, "indices-"));
  const load = async () => {
    const ui = await launch(profile);
    await waitFor(
      () => ui.eval(`!!document.querySelector('[aria-label="Index Scanner"]')`),
      "index navigation",
    );
    await ui.eval(
      `document.querySelector('[aria-label="Index Scanner"]').click()`,
    );
    await waitFor(
      () => ui.eval("document.querySelectorAll('.ix tbody tr').length===6"),
      "index dashboard",
    );
    return ui;
  };
  let ui = await load();
  const click = (label) =>
    ui.eval(
      `[...document.querySelectorAll('.ix button')].find(b=>b.textContent===${JSON.stringify(label)}).click()`,
    );
  const cmd = (command) =>
    ui.eval(`window.tradevision.command(${JSON.stringify(command)})`);
  const read = async () =>
    (await cmd({ type: "indexAction", action: "snapshot" })).indices;
  await ui.eval(`document.querySelector('.ix details > summary').click()`);
  await waitFor(
    () =>
      ui.eval(
        `document.querySelectorAll('.ix-instrument-picker tbody tr').length === 6`,
      ),
    "instrument ID picker lists supported indices",
  );
  await ui.eval(`(()=>{
    const input=document.querySelector('.ix-instrument-picker input[type=search]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'bank nifty');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await waitFor(
    () =>
      ui.eval(
        `document.querySelectorAll('.ix-instrument-picker tbody tr').length === 1 && document.querySelector('.ix-instrument-picker tbody tr').textContent.includes('BANK NIFTY')`,
      ),
    "instrument search narrows to BANK NIFTY",
  );
  await ui.eval(
    `document.querySelector('.ix-instrument-picker tbody button').click()`,
  );
  await waitFor(
    () =>
      ui.eval(
        `document.querySelector('.ix details select').value === 'BANK NIFTY'`,
      ),
    "instrument choice selects the correct settings draft",
  );
  assert.equal((await read()).config.byIndex["BANK NIFTY"].stream, "");
  await ui.eval(`document.querySelector('.ix details > summary').click()`);
  await waitFor(
    () => ui.eval(`document.querySelectorAll('.ix tbody tr').length === 6`),
    "instrument picker closed before existing scanner checks",
  );
  const start = Date.UTC(2025, 2, 4, 3, 45) / 1000;
  const csv = [
    "time,open,high,low,close",
    ...Array.from({ length: 60 }, (_, j) =>
      [start + 60 * j, 100 + j, 101 + j, 99 + j, 100.9 + j].join(","),
    ),
  ].join("\n");
  for (const index of Object.keys((await read()).config.byIndex))
    assert.equal((await cmd({ type: "indexImport", index, csv })).ok, true);
  await ui.eval(
    `const mode=document.querySelector('.ix select');mode.selectedIndex=1;mode.dispatchEvent(new Event('change',{bubbles:true}))`,
  );
  await waitFor(
    () =>
      ui.eval(
        "document.querySelector('.ix').textContent.includes('Select All')",
      ),
    "multi mode",
  );
  await click("Select All");
  await waitFor(
    async () => (await read()).config.multiple.length === 6,
    "all six selected",
  );
  await click("Analyze Now");
  await waitFor(
    () =>
      ui.eval(
        `[...document.querySelectorAll('.ix tbody tr')].every(r=>r.textContent.includes('Historical')&&r.textContent.includes('Setup Detected'))`,
      ),
    "six historical setups",
  );
  await click("BANKEX");
  await waitFor(
    () =>
      ui.eval(
        `!!document.querySelector('.ix svg[aria-label^=BANKEX] rect[opacity]')`,
      ),
    "highlighted BANKEX chart",
  );
  assert.equal((await read()).state, "Idle");
  await waitFor(
    async () =>
      JSON.parse(await readFile(join(profile, "indices.json"), "utf8"))
        .chart === "BANKEX",
    "saved settings",
  );
  await close();
  ui = await load();
  const s = await read();
  assert.equal(s.config.chart, "BANKEX");
  assert.equal(s.config.multiple.length, 6);
  assert.equal(s.history.length, 0);
  assert.equal(s.connected, false);
  console.log(
    "Index dashboard, manual analysis, highlighting and restart checks passed.",
  );
}
async function premiumChecks() {
  const folder = resolve(".tools/desktop");
  await mkdir(folder, { recursive: true });
  const profile = await mkdtemp(join(folder, "premium-"));
  const ui = await launch(profile);
  // A rebuild may remove old hashed worker assets while the window is open.
  await ui.command("Network.enable");
  await ui.command("Network.setBlockedURLs", { urls: ["*replayWorker*.js"] });
  await waitFor(
    () => ui.eval("!!document.querySelector('.broker-row button')"),
    "toolbar",
  );
  await ui.eval(
    `document.querySelector('.broker-row button[title*="CE/PE"]').click()`,
  );
  await waitFor(
    () => ui.eval("!!document.querySelector('.ix fieldset')"),
    "settings",
  );
  const start = Date.UTC(2025, 0, 2, 3, 45) / 1000;
  const csv = [
    "time,side,strike,expiry,open,high,low,close",
    ...Array.from({ length: 15 }, (_, j) => [
      start + j * 60 + ",INDEX,,,24000,24005,23999,24001",
      start +
        j * 60 +
        ",CE,24000,2025-01-02,98," +
        (j === 6 ? 112 : j === 5 ? 100 : 99) +
        ",97," +
        (j === 5 ? 100 : 98),
    ]).flat(),
  ].join("\n");
  await ui.eval(`(()=>{
 const size=document.querySelector('.ix input[placeholder="Required"]');
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(size,"75");
 size.dispatchEvent(new Event("input",{bubbles:true}));
 const file=document.querySelector(".ix input[type=file]");
 const transfer=new DataTransfer();
 transfer.items.add(new File([${JSON.stringify(csv)}],"fixture.csv"));
 file.files=transfer.files;
 file.dispatchEvent(new Event("change",{bubbles:true}));
 })()`);
  await waitFor(
    () =>
      ui.eval(
        `[...document.querySelectorAll('.ix button')].some(b=>b.textContent==="Run backtest"&&!b.disabled)`,
      ),
    "ready",
  );
  await ui.eval(
    `[...document.querySelectorAll('.ix button')].find(b=>b.textContent==="Run backtest").click()`,
  );
  await waitFor(
    () =>
      ui.eval(
        `document.querySelector(".ix section tbody")?.textContent.includes("975")`,
      ),
    "premium result",
  );
  console.log("Premium toolbar, CSV worker and two-lot result passed.");
  await ui.eval(
    `document.querySelector('[aria-label="Paper Trading"]').click()`,
  );
  await waitFor(
    () => ui.eval("!!document.querySelector('.algo input[type=file]')"),
    "algo page",
  );
  const press = async (label) => {
    const find = `[...document.querySelectorAll('.algo button')].find(b=>b.textContent.startsWith(${JSON.stringify(label)})&&!b.disabled)`;
    await waitFor(() => ui.eval("!!" + find), label);
    await ui.eval(find + ".click()");
  };
  await ui.eval(`(()=>{
    const file=document.querySelector('.algo input[type=file]');
    const transfer=new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(csv)}],"fixture.csv"));
    file.files=transfer.files;
    file.dispatchEvent(new Event("change",{bubbles:true}));
  })()`);
  await press("Start session");
  await waitFor(
    () =>
      ui.eval(
        `document.querySelector('[aria-label="Premium preview"]')?.value==="CE/24000" && document.querySelector(".algo .strike-chart")?.textContent.includes("98.00")`,
      ),
    "closed premium preview before manual entry",
  );
  await press("Buy 24000 CE");
  await press("Next minute");
  await press("Exit virtual position");
  await press("Semi-Auto Algo");
  await press("Start session");
  await press("Confirm entry");
  await waitFor(
    () => ui.eval("document.querySelectorAll('.algo tbody tr').length===2"),
    "confirmed entry",
  );
  await press("Fully Automatic Algo");
  await press("Start session");
  await waitFor(
    () => ui.eval("document.querySelectorAll('.algo tbody tr').length===3"),
    "automatic exit",
  );
  assert.ok(
    await ui.eval(
      "document.querySelector('.algo tbody tr').textContent.includes('975')",
    ),
  );
  assert.ok(
    await ui.eval(
      `document.querySelector('.algo svg')?.textContent.includes("Entry")&&document.querySelector('.algo svg')?.textContent.includes("SL")&&document.querySelector('.algo svg')?.textContent.includes("T2")`,
    ),
  );
  await ui.eval(
    `document.querySelector('[aria-label="Option Chain"]').click()`,
  );
  await waitFor(
    () =>
      ui.eval(
        `document.querySelector('.chain [role="alert"]')?.textContent.includes("Connect INDstocks")`,
      ),
    "disconnected chain",
  );
  assert.equal(
    await ui.eval("document.querySelectorAll('.chain tbody tr').length"),
    0,
  );
  console.log(
    "All three virtual algo modes, annotated strike chart, disconnected option chain and trade journal passed.",
  );
  await ui.eval(
    `document.querySelector('[aria-label="Paper Trading"]').click()`,
  );
  await press("Paper Algo");
  await press("Strategy settings");
  await waitFor(
    () =>
      ui.eval(
        `[...document.querySelectorAll('.ix button')].some(b=>b.textContent.startsWith("Use Big Bar"))`,
      ),
    "Big Bar preset",
  );
  await ui.eval(
    `[...document.querySelectorAll('.ix button')].find(b=>b.textContent.startsWith("Use Big Bar")).click()`,
  );
  await waitFor(
    () =>
      ui.eval(
        `document.body.textContent.includes("Big Bar EMA 9/15 selected")`,
      ),
    "saved strategy",
  );
  await ui.eval(
    `document.querySelector('[aria-label="Paper Trading"]').click()`,
  );
  await waitFor(
    () => ui.eval(`!!document.querySelector('.algo input[type=file]')`),
    "replay source",
  );
  const extended =
    csv +
    "\n" +
    Array.from(
      { length: 65 },
      (_, i) => start + (15 + i) * 60 + ",INDEX,,,24000,24005,23999,24001",
    ).join("\n");
  await ui.eval(`(()=>{
    const file=document.querySelector('.algo input[type=file]');
    const transfer=new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(extended)}],"index.csv"));
    file.files=transfer.files;
    file.dispatchEvent(new Event("change",{bubbles:true}));
  })()`);
  await press("Start session");
  await waitFor(
    () =>
      ui.eval(
        `[...document.querySelectorAll('.algo button')].some(b=>b.textContent==="Next minute")`,
      ),
    "manual replay",
  );
  await ui.eval(`(()=>{
    const step=[...document.querySelectorAll('.algo button')].find(b=>b.textContent==="Next minute");
    for(let i=1;i<80;i++) step.click();
  })()`);
  await waitFor(
    () =>
      ui.eval(
        `[...document.querySelectorAll('.algo .strike-chart polyline')].map(p=>p.points.length).join(",")==="8,2"`,
      ),
    "EMA points on 16 closed index candles",
  );
  console.log("Big Bar EMA 9 and 15 plotted on five-minute replay.");
}
const run = process.argv.includes("--premium-only")
  ? premiumChecks
  : process.argv.includes("--indices-only")
    ? indexChecks
    : process.argv.includes("--brokers-only") ||
        process.argv.includes("--overlay-only")
      ? async () => {
          const directory = resolve(".tools/desktop");
          await mkdir(directory, { recursive: true });
          await brokerChecks(directory);
        }
      : main;
run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(close);
