import { fixture, fixtureDetail } from "../../shared/constants/catalog";

export type Library = "tradingview" | "chartiq" | "fixture";
export type ChartAdapter = {
  id: string;
  label: string;
  libraries: readonly Library[];
  embedded: boolean;
};
type Route = { origin: string; path: RegExp };
type BrokerAdapter = ChartAdapter & { routes: readonly Route[] };
const chart = /^\/(?:chart|charts)(?:\/[\w.:%-]+)*\/?$/i;
const chartWorkspace =
  /^\/(?:trade\/|terminal\/)?(?:chart|charts)(?:\/[\w.:%-]+)*\/?$/i;
export const brokerAdapters: readonly BrokerAdapter[] = [
  {
    id: "ind-flash",
    label: "INDmoney Flash",
    libraries: ["tradingview"],
    embedded: true,
    routes: [
      {
        origin: "https://www.indmoney.com",
        path: /^\/indstocks\/app\/flash\/(?:nifty-50|bank-nifty|nifty-bank|finnifty|midcpnifty|sensex|bankex)\/?$/i,
      },
    ],
  },
  {
    id: "angel-one",
    label: "Angel One",
    libraries: ["tradingview"],
    embedded: true,
    routes: [
      {
        origin: "https://www.angelone.in",
        path: /^\/trade\/tradeone\/chart(?:\/[\w.:%-]+)*\/?$/i,
      },
    ],
  },
  {
    id: "groww",
    label: "Groww",
    libraries: ["tradingview"],
    embedded: true,
    routes: [{ origin: "https://groww.in", path: chartWorkspace }],
  },
  {
    id: "dhan",
    label: "Dhan",
    libraries: ["tradingview"],
    embedded: true,
    routes: [
      {
        origin: "https://tv.dhan.co",
        path: /^\/$|^\/charts?(?:\/[\w.:%-]+)*\/?$/i,
      },
      { origin: "https://web.dhan.co", path: chartWorkspace },
    ],
  },
  {
    id: "zerodha",
    label: "Zerodha Kite",
    libraries: ["tradingview", "chartiq"],
    embedded: true,
    routes: [{ origin: "https://kite.zerodha.com", path: chart }],
  },
  {
    id: "upstox",
    label: "Upstox",
    libraries: ["tradingview", "chartiq"],
    embedded: true,
    routes: [
      {
        origin: "https://tv.upstox.com",
        path: /^\/$|^\/charts?(?:\/[\w.:%-]+)*\/?$/i,
      },
      { origin: "https://pro.upstox.com", path: chartWorkspace },
    ],
  },
  {
    id: "tradingview",
    label: "TradingView",
    libraries: ["tradingview"],
    embedded: true,
    routes: [
      {
        origin: "https://www.tradingview.com",
        path: /^\/chart\/(?:[\w-]+\/?)?$/,
      },
    ],
  },
];
const fixtureAdapter: ChartAdapter = {
  id: "fixture",
  label: "Local chart",
  libraries: ["fixture"],
  embedded: false,
};
const customAdapter: ChartAdapter = {
  id: "custom",
  label: "Custom Chart",
  libraries: ["tradingview", "chartiq"],
  embedded: true,
};
const sensitive =
  /(?:^|[\W_])(?:auth(?:entication)?|sign[\W_]*in|sign[\W_]*up|login|logout|register|account|profile|otp|totp|pin|password|passcode|verify|payment|checkout|funds|deposit|withdraw|kyc|onboard(?:ing)?)(?:$|[\W_])/i;

type CaptureRoute =
  | { adapter: ChartAdapter }
  | { kind: "unsupported" | "blocked"; broker?: string };
export function captureRoute(address: string, custom = false): CaptureRoute {
  if (address === fixture || address === fixtureDetail)
    return { adapter: fixtureAdapter } as const;
  try {
    const url = new URL(address);
    if (url.protocol !== "https:" || url.username || url.password)
      return { kind: "unsupported" } as const;
    const path = decodeURIComponent(url.pathname);
    const hashRoute = decodeURIComponent(url.hash.slice(1));
    if (
      sensitive.test(path) ||
      sensitive.test(hashRoute) ||
      [...url.searchParams].some(
        ([name, value]) =>
          sensitive.test(name) ||
          (/^(?:view|screen|page|action|step|mode)$/i.test(name) &&
            sensitive.test(value)),
      )
    )
      return { kind: "blocked" } as const;
    const broker = brokerAdapters.find((item) =>
      item.routes.some((route) => route.origin === url.origin),
    );
    if (
      broker?.routes.some(
        (route) => route.origin === url.origin && route.path.test(path),
      )
    )
      return { adapter: broker } as const;
    if (!broker && custom && chartWorkspace.test(path))
      return { adapter: customAdapter } as const;
    return { kind: "unsupported", broker: broker?.label } as const;
  } catch {
    return { kind: "unsupported" } as const;
  }
}
