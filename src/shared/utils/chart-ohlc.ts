export type ChartOhlc = {
  open: number;
  high: number;
  low: number;
  close: number;
};

// Also serialized into the isolated chart probe. Keep the parser self-contained.
export function parseChartOhlc(text: string): ChartOhlc | undefined {
  if (text.length > 400) return;
  const tuple = text.match(
    /(?:^|\s)O(?:PEN)?\s*:?\s*(-?[\d,]+(?:\.\d+)?)\s*H(?:IGH)?\s*:?\s*(-?[\d,]+(?:\.\d+)?)\s*L(?:OW)?\s*:?\s*(-?[\d,]+(?:\.\d+)?)\s*C(?:LOSE)?\s*:?\s*(-?[\d,]+(?:\.\d+)?)(?![\d,.])/i,
  );
  if (!tuple) return;
  const prices = tuple.slice(1);
  const price =
    /^-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?$/;
  if (!prices.every((value) => price.test(value))) return;
  const values = prices.map((value) => Number(value.replaceAll(",", "")));
  const [open, high, low, close] = values;
  if (
    open === undefined ||
    high === undefined ||
    low === undefined ||
    close === undefined ||
    !values.every(Number.isFinite) ||
    high < Math.max(open, low, close) ||
    low > Math.min(open, close)
  )
    return;
  return { open, high, low, close };
}

export const candleMidpoint = ({ high, low }: ChartOhlc) => high / 2 + low / 2;
