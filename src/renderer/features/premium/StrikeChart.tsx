import type { Bar } from "../../../shared/indices";
import type { Overlay } from "../../../shared/chain";
import { sessionEma } from "../../../shared/premium";
export const stamp = (time: number) =>
  new Date((time + 19800) * 1000).toISOString().slice(5, 16).replace("T", " ");
export function StrikeChart({
  bars,
  overlay,
  indexName,
}: {
  bars: Bar[];
  overlay?: Overlay;
  indexName?: string;
}) {
  if (!bars.length) return null;
  const trade = overlay?.trade;
  const levels = [
    ["Entry", trade?.entry, "primary"],
    ["SL", trade?.stop, "bearish"],
    ["T1", trade?.t1, "bullish"],
    ["T2", trade?.t2, "bullish"],
    ["Exit", trade?.exit, "warning"],
  ] as const;
  const values = levels.flatMap(([, price]) =>
    price === undefined ? [] : [price],
  );
  const lo = Math.min(...bars.map((b) => b.low), ...values);
  const hi = Math.max(...bars.map((b) => b.high), ...values);
  const y = (v: number) => 22 + (168 * (hi - v)) / (hi - lo || 1);
  const step = 830 / Math.max(25, bars.length);
  const latest = bars.at(-1)!;
  const averages = indexName
    ? ([9, 15] as const).map((period) => ({
        period,
        color: period === 9 ? "#2563eb" : "#f97316",
        points: sessionEma(bars, period),
      }))
    : [];
  const linked =
    overlay && bars.some((b) => b.time + 60 === overlay.signalTime);
  const annotations = levels
    .filter(([, v]) => v !== undefined)
    .sort((a, b) => b[1]! - a[1]!);
  let labelY = 0;
  return (
    <div className="strike-chart">
      <svg
        viewBox="0 0 1000 220"
        width="100%"
        role="img"
        aria-label={
          indexName
            ? indexName + " five-minute candles with EMA 9 and EMA 15"
            : "One-minute option premium candles and paper algo markings"
        }
      >
        {[hi, (hi + lo) / 2, lo].map((v, i) => (
          <g key={i}>
            <line
              x1={54}
              x2={890}
              y1={22 + 84 * i}
              y2={22 + 84 * i}
              stroke="var(--tv-border)"
            />
            <text y={26 + 84 * i} x={0} fill="var(--tv-muted)">
              {v.toFixed(2)}
            </text>
          </g>
        ))}
        {bars.map((b, i) => {
          const x = 887 - step * (bars.length - i - 0.5);
          const color =
            b.close >= b.open ? "var(--tv-bullish)" : "var(--tv-bearish)";
          const signal = overlay?.signalTime === b.time + 60;
          const entry = trade?.entryTime === b.time;
          const exit = trade?.exitTime === b.time + (trade?.exitAtOpen ? 0 : 60);
          return (
            <g key={b.time}>
              <title>
                {stamp(b.time)} IST · O {b.open} H {b.high} L {b.low} C{" "}
                {b.close}
              </title>
              {(signal || entry || exit) && (
                <rect
                  x={x - step / 2}
                  width={step}
                  y={18}
                  height={178}
                  fill="var(--tv-primary)"
                  opacity=".18"
                />
              )}
              <line x1={x} x2={x} y1={y(b.high)} y2={y(b.low)} stroke={color} />
              <rect
                x={x - step * 0.32}
                y={y(Math.max(b.open, b.close))}
                width={step * 0.64}
                height={Math.max(1, Math.abs(y(b.open) - y(b.close)))}
                fill={color}
              />
              {signal && (
                <text x={x} y={13} textAnchor="middle" fill="var(--tv-primary)">
                  {overlay.side}
                </text>
              )}
              {entry && (
                <circle
                  cx={x}
                  cy={y(trade.entry!)}
                  r={4}
                  fill="var(--tv-primary)"
                  stroke="var(--tv-background)"
                >
                  <title>Entry</title>
                </circle>
              )}
              {exit && (
                <circle
                  cx={x}
                  cy={y(trade.exit!)}
                  r={4}
                  fill="var(--tv-warning)"
                  stroke="var(--tv-background)"
                >
                  <title>Exit</title>
                </circle>
              )}
            </g>
          );
        })}
        {averages.map(
          ({ period, color, points }) =>
            points.length > 0 && (
              <g key={period} pointerEvents="none">
                <polyline
                  fill="none"
                  stroke={color}
                  strokeWidth={2}
                  points={points
                    .map((v, i) =>
                      [887 - step * (points.length - i - 0.5), y(v)].join(","),
                    )
                    .join(" ")}
                />
                <circle
                  cx={887 - step / 2}
                  cy={y(points.at(-1)!)}
                  r={3}
                  fill={color}
                />
              </g>
            ),
        )}
        {annotations.map(([name, v, token], i) => {
          const at = y(v!),
            color = "var(--tv-" + token + ")";
          labelY = Math.min(
            194 - (annotations.length - i - 1) * 17,
            Math.max(at, labelY + 17),
          );
          return (
            <g key={name}>
              <line
                x1={54}
                x2={890}
                y1={at}
                y2={at}
                stroke={color}
                strokeDasharray="5 4"
              />
              <line x1={890} x2={905} y1={at} y2={labelY} stroke={color} />
              <text x={909} y={labelY + 4} fill={color}>
                {name} {v!.toFixed(2)}
              </text>
            </g>
          );
        })}
        <text x={55} y={214} fill="var(--tv-muted)">
          {stamp(bars[0]!.time)}
        </text>
        <text x={890} y={214} textAnchor="end" fill="var(--tv-muted)">
          {stamp(latest.time)} IST
        </text>
      </svg>
      <div className="ix-line">
        <span>
          {indexName ? indexName + " · 5m · Last close " : "1m · Last close ₹"}
          {latest.close.toFixed(2)}
        </span>
        {averages.map(({ period, color, points }) => (
          <span key={period}>
            <b style={{ color }}>━</b> EMA {period} ·{" "}
            {points.at(-1)?.toFixed(2) ?? bars.length + "/" + period + " bars"}
          </span>
        ))}
        {overlay && (
          <b>
            {overlay.side} signal {stamp(overlay.signalTime)} IST{" "}
            {linked ? "" : "· Outside view"}
          </b>
        )}
        {trade && (
          <span>
            {trade.status}
            {trade.firstHit ? " · T1 hit" : ""}
          </span>
        )}
      </div>
    </div>
  );
}
