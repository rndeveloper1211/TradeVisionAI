export const strategies = [
  "15-minute ORB breakout",
  "Breakout and retest",
  "Liquidity sweep reversal",
  "Stop-loss hunt reversal",
  "FVG entry",
  "Order block retest",
  "BOS and CHoCH",
  "Supply and demand",
  "Big Bar momentum",
  "9/15 EMA",
  "VWAP confirmation",
  "Mirror Market Concept",
  "Previous day levels",
  "Automatic strategy discovery",
] as const;
export const brokers = {
  Groww: "https://groww.in/",
  Dhan: "https://dhan.co/",
  "Angel One": "https://www.angelone.in/",
  Zerodha: "https://kite.zerodha.com/",
  Upstox: "https://upstox.com/",
  TradingView: "https://www.tradingview.com/chart/",
} as const;
export const intervals = [1, 3, 5, 10, 15, 30, 60] as const;
export const fixture = "tradevision-chart://local/chart";
export const fixtureDetail = "tradevision-chart://local/chart/detail";
export const analysisUnavailable = "Analysis Engine Not Connected";
