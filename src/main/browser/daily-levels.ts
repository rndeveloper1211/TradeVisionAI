import type { Capture } from "../capture/capture";
import type { DailyLevels } from "../../shared/schemas/ipc";

type DailyBar = {
  volume?: number;
  open?: number;
  time: number;
  high: number;
  low: number;
  close: number;
};
type ShapeId = string;
type ShapePoint = { price: number; time?: number };
type Chart = {
  applyOverrides?(values: Record<string, boolean | string>): void;
  createStudy?(
    name: string,
    overlay: boolean,
    locked: boolean,
    inputs: { length: number } | number[],
    overrides: Record<string, string | number>,
  ): ShapeId | null | Promise<ShapeId | null>;
  getAllStudies?(): { id: ShapeId; name: string }[];
  getStudyById?(id: ShapeId): {
    getInputValues?(): { id: string; value: unknown }[];
    setInputValues?(values: { id: string; value: number }[]): void;
    isVisible?(): boolean;
    setVisible(visible: boolean): void;
  };
  removeEntity?(id: ShapeId): void;
  symbol(): string;
  symbolExt(): { name?: string; ticker?: string; description?: string; minmov?: number; pricescale?: number };
  getAllShapes(): { id: ShapeId; name: string }[];
  getShapeById(id: ShapeId): {
    setPoints?(points: ShapePoint[]): void;
    getPoints(): ShapePoint[];
    getProperties?(): { text?: string };
    setProperties?(properties: { visible: boolean }): void;
  };
  resolution?(): string;
  getVisibleRange?(): { from: number; to: number };
  setVisibleRange?(
    range: { from: number; to: number },
    options?: { rejectByTimeout: number },
  ): Promise<void>;
  resetData?(): void;
  dataReady?(callback: () => void): boolean;
  chartType?(): number;
  exportData?(options: {
    includeTime: boolean;
    includeSeries: boolean;
    includedStudies: string[];
    from: number;
    to: number;
  }): Promise<{
    schema: readonly {
      type: string;
      sourceType?: string;
      plotTitle?: string;
    }[];
    data: readonly ArrayLike<number>[];
  }>;
  createMultipointShape?(
    points: ShapePoint[],
    options: {
      shape: "rectangle" | "trend_line" | "path";
      text: string;
      disableSave: boolean;
      overrides: Record<string, string | boolean | number>;
    },
  ): ShapeId | Promise<ShapeId>;
  createShape(
    point: ShapePoint,
    options: {
      shape: "horizontal_line" | "text" | "arrow_up" | "arrow_down";
      text: string;
      disableSave: boolean;
      overrides?: {
        showLabel?: boolean;
        color?: string;
        fontsize?: number;
        bold?: boolean;
      };
    },
  ): ShapeId | Promise<ShapeId>;
};

export type DrawingGroup =
  | "research"
  | "history"
  | "backtest"
  | "smoke"
  | "levels"
  | "orb"
  | "fvg"
  | "scalp"
  | "bigbar"
  | "sweep"
  | "fib-v3"
  | "structure";

// This function is serialized into the broker chart's isolated document.
// Only drawings created by TradeVision AI, plus its previous-day labels, match.
export function setDrawingVisibility(
  access: typeof chartAccess,
  group: DrawingGroup,
  visible: boolean,
  researchOnly = false,
) {
  const { chart, fvg, ema } = access();
  const matches = (text: string) => {
    if (group === "scalp") return text.startsWith("TV AI Scalp ");
    if (group === "levels") return /^(?:PDH|PDL|PDC|PD Mid)$/i.test(text);
    if (group === "orb") return /TV AI .*ORB/i.test(text);
    return (
      group === "fvg" &&
      !visible &&
      /^TV AI (?:(?:bullish|bearish) FVG(?: \d+m)?|FVG retest|retest setup)$/.test(
        text,
      )
    );
  };
  let changed = 0;
  if (group === "bigbar" && !researchOnly) {
    ema.visible = visible;
    for (const { id } of chart.getAllStudies?.() ?? []) {
      if (!ema.owned.has(id)) continue;
      chart.getStudyById?.(id).setVisible(visible);
      changed++;
    }
  }
  for (const shape of chart.getAllShapes()) {
    const drawing = chart.getShapeById(shape.id);
    const text = drawing.getProperties?.()?.text ?? "";
    const record = fvg.get(shape.id);
    const current =
      (record?.layer === "history" || record?.layer === "backtest"
        ? group === record.group
        : researchOnly
          ? record?.layer === "research" && group === record.group
          : group === record?.layer) &&
      record?.current &&
      (!visible ||
        record?.layer === "levels" ||
        record?.resolution === chart.resolution?.());
    if (
      (current || (!record && !researchOnly && matches(text))) &&
      drawing.setProperties
    ) {
      drawing.setProperties({ visible });
      changed++;
    }
  }
  return changed;
}
type SymbolInfo = { name: string; ticker?: string; description?: string; minmov?: number; pricescale?: number };
type Feed = {
  resolveSymbol(
    symbol: string,
    success: (info: SymbolInfo) => void,
    failure: () => void,
  ): void;
  getBars(
    info: SymbolInfo,
    resolution: string,
    period: {
      from: number;
      to: number;
      countBack: number;
      firstDataRequest: boolean;
    },
    success: (bars: DailyBar[]) => void,
    failure: () => void,
  ): void;
};

// Both functions execute in the chart document. Only validated daily prices
// cross the process boundary. The broker page receives no application bridge.
export function chartAccess(readOnly = false, flash = false) {
  const sensitive =
    /(?:^|[\W_])(?:auth(?:entication)?|sign[\W_]*in|sign[\W_]*up|login|logout|register|account|profile|otp|totp|pin|password|passcode|verify|payment|checkout|funds|deposit|withdraw|kyc|onboard(?:ing)?)(?:$|[\W_])/i;
  const path = decodeURIComponent(location.pathname);
  if (
    (flash
      ? location.origin !== "https://www.indmoney.com" ||
        !/^\/indstocks\/app\/flash\/(?:nifty-50|bank-nifty|nifty-bank|finnifty|midcpnifty|sensex|bankex)\/?$/i.test(
          path,
        )
      : location.origin !== "https://www.angelone.in" ||
        !/^\/trade\/tradeone\/chart(?:\/[\w.:%-]+)*\/?$/i.test(path)) ||
    sensitive.test(path) ||
    sensitive.test(decodeURIComponent(location.hash ?? "")) ||
    (location.search &&
      [...new URLSearchParams(location.search)].some(
        ([name, value]) =>
          sensitive.test(name) ||
          (/^(?:view|screen|page|action|step|mode)$/i.test(name) &&
            sensitive.test(value)),
      ))
  )
    throw Error(
      flash
        ? "Open an INDmoney Flash index chart."
        : "Open the Angel One TradeOne chart.",
    );
  const frames = [
    ...document.querySelectorAll<HTMLIFrameElement>("iframe"),
  ].filter(
    (frame) =>
      /^tradingview_/i.test(frame.id) &&
      frame.getBoundingClientRect().width > 0,
  );
  if (frames.length !== 1)
    throw Error("A single active TradingView chart frame is required.");
  const frame = frames[0]!;
  type Widget = { activeChart(): Chart; applyOverrides?: Chart["applyOverrides"] };
  const child = frame.contentDocument?.defaultView as
    | (Window & { tradingViewApi?: Widget })
    | null;
  const parent = window as Window & { tvWidget?: Widget };
  const widget = child?.tradingViewApi ?? parent.tvWidget;
  const chart = widget?.activeChart?.();
  if (
    !chart ||
    (readOnly
      ? typeof chart.exportData !== "function" ||
        typeof chart.symbol !== "function"
      : !chart.createShape || !chart.getAllShapes || !chart.getShapeById)
  )
    throw Error(
      flash
        ? "INDmoney has not exposed a compatible TradingView widget."
        : readOnly
          ? "TradeOne has not exposed the native candle export API on this chart frame."
          : "TradeOne has not exposed the native drawing API on this chart frame.",
    );
  const config = (window as unknown as Record<string, { datafeed?: Feed }>)[
    frame.id
  ];
  // Native FVG drawings have no visible text. Keep their IDs on the chart
  // widget so a rescan or eye click never has to guess ownership by price.
  type Registry = Map<
    string,
    Map<
      string,
      {
        resolution: string;
        key: string;
        layer: DrawingGroup;
        group?: Exclude<
          DrawingGroup,
          "research" | "history" | "backtest" | "smoke"
        >;
        current: boolean;
      }
    >
  >;
  const host = widget as Widget & {
    tradeVisionFvg?: Registry;
    tradeVisionEma?: { owned: Map<string, number>; visible: boolean };
  };
  // Studies follow the chart across symbols and resolutions.
  const emptyEma = () => ({ owned: new Map<string, number>(), visible: true });
  const ema = readOnly ? emptyEma() : (host.tradeVisionEma ??= emptyEma());
  const registry: Registry = readOnly
    ? new Map()
    : (host.tradeVisionFvg ??= new Map());
  const symbol = chart.symbol();
  if (!registry.has(symbol)) registry.set(symbol, new Map());
  return {
    chart,
    applyOverrides: chart.applyOverrides?.bind(chart) ?? widget?.applyOverrides?.bind(widget),
    feed: config?.datafeed,
    symbol,
    fvg: registry.get(symbol)!,
    ema,
  };
}

async function readDaily(access: typeof chartAccess) {
  const { feed, symbol } = access();
  if (!feed?.resolveSymbol || !feed.getBars)
    throw Error("TradeOne has not exposed its daily chart data feed.");
  const now = Date.now();
  const bars = await new Promise<DailyBar[]>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("TradeOne's daily data request timed out.")),
      15000,
    );
    const fail = () => {
      clearTimeout(timer);
      reject(Error("TradeOne could not supply daily bars."));
    };
    feed.resolveSymbol(
      symbol,
      (info) => {
        const to = Math.floor(now / 1000);
        try {
          feed.getBars(
            info,
            "1D",
            {
              from: to - 30 * 86400,
              to,
              countBack: 10,
              firstDataRequest: false,
            },
            (rows) => {
              clearTimeout(timer);
              resolve(rows);
            },
            fail,
          );
        } catch {
          fail();
        }
      },
      fail,
    );
  });
  const istDay = (ms: number) => Math.floor((ms + 19800000) / 86400000);
  const session = bars
    .filter(
      (b) => b.time >= now - 30 * 86400000 && istDay(b.time) < istDay(now),
    )
    .sort((a, b) => b.time - a.time)[0];
  if (
    !session ||
    ![session.high, session.low, session.close].every(
      (n) => Number.isFinite(n) && n > 0,
    ) ||
    session.low > session.close ||
    session.close > session.high
  )
    throw Error("TradeOne returned no valid previous-session daily bar.");
  const { time, high, low, close } = session;
  return { time, high, low, close, symbol };
}

async function plotOne(
  access: typeof chartAccess,
  price: number,
  label: string,
  symbol: string,
) {
  const { chart, fvg } = access();
  if (chart.symbol() !== symbol) throw Error("Chart symbol changed.");
  const matches = (id: string) => {
    const point = chart.getShapeById(id).getPoints()[0];
    return !!point && Math.abs(price - point.price) < 0.000001;
  };
  if (
    chart
      .getAllShapes()
      .some((shape) => shape.name === "horizontal_line" && matches(shape.id))
  )
    return;
  const id = await chart.createShape(
    { price },
    {
      shape: "horizontal_line",
      text: label,
      disableSave: false,
      overrides: { showLabel: true },
    },
  );
  if (!id || !matches(id))
    throw Error(
      "TradeOne did not confirm the requested horizontal-line price.",
    );
  fvg.set(id, {
    layer: "levels",
    resolution: chart.resolution?.() ?? "",
    key: label + "/" + price,
    current: true,
  });
}

export async function plotDailyLevels(capture: Capture): Promise<DailyLevels> {
  const start = await capture.verify();
  if (start.source !== "angel-one")
    throw Error("Open the Angel One TradeOne chart.");
  const access = chartAccess.toString();
  const bar: DailyBar & { symbol: string } = await start.wc.executeJavaScript(
    `(${readDaily.toString()})(${access})`,
  );
  const { high, low, close } = bar;
  const midpoint = Math.round((high + low) * 50) / 100;
  for (const [label, price] of [
    ["PDH", high],
    ["PDL", low],
    ["PDC", close],
    ["PD Mid", midpoint],
  ] as const) {
    const live = await capture.verify();
    if (
      live.current !== start.current ||
      live.version !== start.version ||
      live.proof.stamp !== start.proof.stamp
    )
      throw Error("The active chart changed. Retry Plot Daily Levels.");
    if (
      !Number.isFinite(price) ||
      price <= 0 ||
      !Number.isSafeInteger(bar.time)
    )
      throw Error("Invalid chart data.");
    await live.wc.executeJavaScript(
      `(${plotOne.toString()})(${access},${price},${JSON.stringify(label)},${JSON.stringify(bar.symbol)})`,
    );
  }
  return {
    symbol: bar.symbol,
    session: new Date(bar.time + 19800000).toISOString().slice(0, 10),
    high,
    low,
    close,
    midpoint,
  };
}
