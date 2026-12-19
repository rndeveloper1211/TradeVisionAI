import { dayOpen, type Candle } from "../../shared/chart-strategies";
import type { Signal } from "../../shared/research/engine";
import type { Zone } from "../../shared/research/model";
import {
  outcomeText,
  settleSetup,
} from "../../shared/research/toolbar-backtest";
import { palette, signalLayer, zoneColor } from "./chart-presentation";
import type { Mark } from "./five-minute-patterns";

type Entry = Pick<
  Signal,
  "strategy" | "side" | "entry" | "stop" | "target" | "confirmed"
>;
const names: Record<string, string> = {
  "15m ORB": "ORB",
  "Big Bar": "BB",
  "Liquidity Sweep": "Sweep",
  "Morning Scalp": "Scalp",
  FVG: "FVG",
};

// A chart compresses nights and weekends. Space markers by visible candle
// index, never by elapsed wall time or by changing a trade price.
export function cleanFlash(
  visible: Candle[],
  signals: Entry[],
  zones: Zone[],
  step: number,
  width: number,
  height: number,
  focus?:string,
) {
  const marks: Mark[] = [];
  const last = visible.at(-1)!;
  const positions = new Map(visible.map((b, i) => [b.time, i]));
  const span =
    Math.max(...visible.map((b) => b.high)) -
    Math.min(...visible.map((b) => b.low));
  const px = Math.max(span, 0.01) / Math.max(100, height - 105);
  const stride = Math.max(
    2,
    Math.ceil((100 * visible.length) / Math.max(240, width - 128)),
  );
  const groups: { signal: Entry; at: number; count: number }[] = [];
  const budget = Math.max(3, Math.min(10, Math.floor((width - 128) / 120)));
  const active=signals.find(s=>s.strategy+"/"+s.confirmed===focus);
  const ordered=[...signals].reverse();
  if(active)ordered.unshift(...ordered.splice(ordered.indexOf(active),1));
  for (const signal of ordered) {
    const at = positions.get(signal.confirmed - step);
    if (at === undefined) continue;
    const nearby = groups.find(
      (g) =>
        g.signal.side === signal.side &&
        Math.abs(g.at - at) < stride &&
        dayOpen(g.signal.confirmed - 1) === dayOpen(signal.confirmed - 1),
    );
    if (nearby) {
      if (nearby.signal.strategy === signal.strategy) nearby.count++;
      continue;
    }
    if (groups.length < budget) groups.push({ signal, at, count: 1 });
  }
  for (const { signal, at, count } of groups) {
    const up = signal.side === 1;
    const bar = visible[at]!;
    const radius = Math.ceil(stride / 2);
    const local = visible
      .slice(Math.max(0, at - radius), at + radius + 1)
      .filter((b) => dayOpen(b.time) === dayOpen(bar.time));
    const y = up
      ? Math.min(...local.map((b) => b.low)) - px * 17
      : Math.max(...local.map((b) => b.high)) + px * 17;
    const short = at < radius || at+radius>=visible.length;
    const selected=signal===active;
    const number=signals.indexOf(signal)+1;
    marks.push({
      shape: "text",
      group: signalLayer(signal.strategy),
      color: up ? "#008576" : "#d13a53",
      text:
        (up ? "▲" : "▼") + (focus?" #"+number:"") +
        (selected ? (up?" LONG":" SHORT") :
         short
          ? ""
          : " " + names[signal.strategy] + (count > 1 ? " ×" + count : "")),
      points: [{ time: bar.time, price: Math.max(0.01, Number(y.toFixed(2))) }],
    });
  }
  // Keep one non-overlapping reference per type. Their prices and start
  // times come from the same ranked levels used by the detailed view.
  const chosen: Zone[] = [];
  for (const z of zones) {
    const first = visible.find((b) => b.time >= z.from);
    if (
      !first ||
      first.time >= z.to ||
      chosen.some(
        (other) =>
          other.name === z.name ||
          Math.max(other.low, z.low) - Math.min(other.high, z.high) < px * 12,
      )
    )
      continue;
    chosen.push(z);
    marks.push({
      shape: z.low === z.high ? "trend_line" : "rectangle",
      text: z.name,
      group: "structure",
      direction: z.side === 1 ? "bullish" : "bearish",
      color: zoneColor(z.name),
      points: [
        { time: first.time, price: z.low },
        { time: z.to, price: z.high },
      ],
    });
    const firstIndex=positions.get(first.time)!;
    if(visible.length-firstIndex>stride*2){
      const point=visible.slice(firstIndex+Math.ceil(stride/2),-Math.ceil(stride/2)).find((b,i)=>{
        const pos=firstIndex+Math.ceil(stride/2)+i;
        return !groups.some(g=>Math.abs(g.at-pos)<stride) &&
          visible.slice(pos-Math.ceil(stride/2),pos+Math.ceil(stride/2)+1).every(c=>z.side===1?c.low>z.high+px*19:c.high<z.low-px*19);
      });
      if(point) marks.push({shape:"text",text:z.name,group:"structure",color:zoneColor(z.name),
        points:[{time:point.time,price:z.side===1?z.high:z.low}]});
    }
  }
  const newest = groups[0];
  let detail = "";
  if (newest) {
    const { signal: s, at } = newest;
    const start = visible[at]!;
    const bars = visible
      .slice(at)
      .filter((b) => dayOpen(b.time) === dayOpen(start.time));
    const result = settleSetup(s, bars, step, last.time + step);
    const end = result.barTime ?? bars.at(-1)!.time;
    if (
      end > start.time &&
      result.outcome !== "unavailable" &&
      result.outcome !== "no-entry"
    ) {
      for (const [text, price, color] of [
        ["Entry", s.entry, palette.entry],
        ["SL", s.stop, palette.stop],
        ["Target", s.target, palette.target],
      ] as const) {
        marks.push({
          shape: "trend_line",
          text,
          color,
          group: signalLayer(s.strategy),
          points: [
            { time: start.time, price },
            { time: end, price },
          ],
        });
      }
      if(result.exit!==undefined&&result.barTime!==undefined)marks.push({
        shape:"text",text:"◆",color:result.outcome==="target"?palette.target:result.outcome==="stop"?palette.stop:palette.warning,
        group:signalLayer(s.strategy),points:[{time:result.barTime,price:result.exit}]
      });
    }
    const time = new Date((s.confirmed + 19800) * 1000)
      .toISOString()
      .slice(5, 16)
      .replace("T", " ");
    detail = [
      time + " IST",
      s.strategy + (s.side === 1 ? " Long" : " Short"),
      "Entry " + s.entry.toFixed(2),
      "SL " + s.stop.toFixed(2),
      "Target " + s.target.toFixed(2),
      result.outcome === "active"
        ? "Open at view end"
        : outcomeText[result.outcome],
    ].join(" · ");
  }
  return { marks, detail, shown: groups.length };
}
