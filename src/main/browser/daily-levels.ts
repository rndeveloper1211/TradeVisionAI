import type { Capture } from "../capture/capture";
import type { DailyLevels } from "../../shared/schemas/ipc";

type DailyBar = { time: number; high: number; low: number; close: number };
type ShapeId = string;
type ShapePoint = { price: number; time?: number };
type Chart = {
  symbol(): string;
  symbolExt(): { name?: string; ticker?: string; description?: string };
  getAllShapes(): { id: ShapeId; name: string }[];
  getShapeById(id: ShapeId): { getPoints(): ShapePoint[] };
  resolution?(): string;
  setResolution?(resolution: string): Promise<boolean>;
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
      shape: "rectangle";
      text: string;
      disableSave: boolean;
      overrides: Record<string, string | boolean>;
    },
  ): ShapeId | Promise<ShapeId>;
  createShape(
    point: ShapePoint,
    options: {
      shape: "horizontal_line" | "text" | "arrow_up" | "arrow_down";
      text: string;
      disableSave: boolean;
      overrides?: { showLabel: boolean };
    },
  ): ShapeId | Promise<ShapeId>;
};
type SymbolInfo = { name: string; ticker?: string; description?: string };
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
export function chartAccess() {
  if (
    location.origin !== "https://www.angelone.in" ||
    !/^\/trade\/tradeone\/chart\/?$/.test(location.pathname)
  )
    throw Error("Open the Angel One TradeOne chart.");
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
  type Widget = { activeChart(): Chart };
  const child = frame.contentDocument?.defaultView as
    | (Window & { tradingViewApi?: Widget })
    | null;
  const parent = window as Window & { tvWidget?: Widget };
  const widget = child?.tradingViewApi ?? parent.tvWidget;
  const chart = widget?.activeChart?.();
  if (!chart?.createShape || !chart.getAllShapes || !chart.getShapeById)
    throw Error(
      "TradeOne has not exposed the native drawing API on this chart frame.",
    );
  const info = chart.symbolExt();
  const isNifty = (value?: string) =>
    /^(?:NSE:)?NIFTY(?: ?50)?$/i.test(value?.trim() ?? "");
  if (![info.name, info.ticker, chart.symbol(), info.description].some(isNifty))
    throw Error("Select the NIFTY cash index on the TradeOne chart.");
  const config = (window as unknown as Record<string, { datafeed?: Feed }>)[
    frame.id
  ];
  return { chart, feed: config?.datafeed, symbol: chart.symbol(), isNifty };
}

async function readDaily(access: typeof chartAccess) {
  const { feed, symbol, isNifty } = access();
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
      reject(Error("TradeOne could not supply NIFTY daily bars."));
    };
    feed.resolveSymbol(
      symbol,
      (info) => {
        if (![info.name, info.ticker, info.description].some(isNifty))
          return fail();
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
    throw Error("TradeOne returned no valid previous-session NIFTY daily bar.");
  const { time, high, low, close } = session;
  return { time, high, low, close };
}

async function plotOne(
  access: typeof chartAccess,
  price: number,
  label: string,
) {
  const { chart } = access();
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
}

export async function plotDailyLevels(capture: Capture): Promise<DailyLevels> {
  const start = await capture.verify();
  if (start.source !== "angel-one")
    throw Error("Open the Angel One TradeOne NIFTY chart.");
  const access = chartAccess.toString();
  const bar: DailyBar = await start.wc.executeJavaScript(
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
      `(${plotOne.toString()})(${access},${price},${JSON.stringify(label)})`,
    );
  }
  return {
    session: new Date(bar.time + 19800000).toISOString().slice(0, 10),
    high,
    low,
    close,
    midpoint,
  };
}
