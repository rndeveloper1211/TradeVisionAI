import { validateBars } from "../chart-strategies";
export function readReplay(csv: string, now = Math.floor(Date.now() / 1000)) {
  const [heading, ...lines] = csv.trim().split(/\r?\n/);
  if (
    !/^time,open,high,low,close(,volume)?$/i.test(heading!.trim()) ||
    !lines.length ||
    lines.length > 50000
  )
    throw Error(
      "Expected up to 50,000 one-minute rows: time,open,high,low,close[,volume]",
    );
  const fields = heading!.split(",").length;
  const rows = lines.map((line, i) => {
    const cells = line.split(",");
    if (
      cells.length !== fields ||
      cells.some((v) => !v.trim() || !Number.isFinite(Number(v)))
    )
      throw Error("Invalid row " + (i + 2));
    const [time, open, high, low, close, volume] = cells.map(Number);
    if (volume !== undefined && volume < 0) throw Error("Negative volume");
    return {
      time: time!,
      open: open!,
      high: high!,
      low: low!,
      close: close!,
      volume,
    };
  });
  const validated = validateBars(rows, now, 60);
  if (rows.length !== validated.length)
    throw Error("Replay contains an unfinished candle.");
  return validated;
}
