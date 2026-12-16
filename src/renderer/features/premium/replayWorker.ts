import { parsePremium, backtest } from "../../../shared/premium";
self.onmessage = async ({ data }) => {
  try {
    const now = Math.floor(Date.now() / 1000);
    const rows = parsePremium(await (data.file as File).text(), now);
    self.postMessage({ trades: backtest(rows, data.options, now) });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "Backtest failed",
    });
  }
};
