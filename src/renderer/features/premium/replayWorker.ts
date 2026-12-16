import { parsePremium, backtest } from "../../../shared/premium";
self.onmessage = async ({ data }) => {
  try {
    const now = Math.floor(Date.now() / 1000);
    const rows = parsePremium(await (data.file as File).text(), now);
    if (data.algo) {
      const seen = new Set<string>();
      for (const row of rows) {
        const id =
          row.time +
          "/" +
          row.side +
          (row.side === "INDEX" ? "" : "/" + row.strike);
        if (seen.has(id)) throw Error("Duplicate candle in CSV");
        seen.add(id);
      }
      self.postMessage({ rows });
    } else self.postMessage({ trades: backtest(rows, data.options, now) });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "Backtest failed",
    });
  }
};
