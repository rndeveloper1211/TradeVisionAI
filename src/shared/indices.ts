import { z } from "zod";
export const indices = [
  "NIFTY 50",
  "BANK NIFTY",
  "FINNIFTY",
  "MIDCPNIFTY",
  "SENSEX",
  "BANKEX",
] as const;
export const rules = ["Big Bar", "Liquidity Sweep", "Range breakout"] as const;
export const periods = [1, 3, 5, 15, 30, 60] as const;
const period = z.number().refine((n) => periods.some((t) => t === n));
const index = z.enum(indices);
const list = z.array(index).max(6);
const time = z
  .string()
  .regex(/^(09:[1-5]\d|1[0-5]:[0-5]\d)$/)
  .refine((v) => v >= "09:15" && v <= "15:30");
const mapping = z.string().regex(/^\d{0,12}$/);
const settings = z
  .object({
    enabled: z.boolean(),
    primary: period,
    confirm: z.array(period).min(1).max(6),
    higher: period,
    strategies: z.array(z.enum(rules)).max(3),
    stop: z.enum(["Swing", "Points"]),
    target: z.enum(["Ratio", "Points"]),
    stopPoints: z.number().positive().max(1e6),
    targetPoints: z.number().positive().max(1e6),
    rr: z.number().positive().max(100),
    start: time,
    end: time,
    alerts: z.boolean(),
    sound: z.boolean(),
    desktop: z.boolean(),
    alertRules: z.array(z.enum(rules)).max(3),
    rest: mapping,
    stream: mapping,
  })
  .refine((v) => v.start < v.end);
export const modes = [
  "Manual Single Index",
  "Manual Multiple Indices",
  "Automatic All Indices",
] as const;
export const executions = [
  "Continuous Live Analysis",
  "Analyze on Candle Close",
  "Scheduled Session Analysis",
] as const;
export const configSchema = z.object({
  chart: index,
  single: index,
  multiple: list,
  mode: z.enum(modes),
  execution: z.enum(executions),
  follow: z.boolean(),
  switchChart: z.boolean(),
  autoStart: z.boolean(),
  watch: list,
  allAlerts: z.boolean(),
  alertList: list,
  byIndex: z
    .record(index, settings)
    .refine((r) => indices.every((i) => r[i]))
    .transform((r) => r as Record<Index, Options>),
});
export type Index = z.infer<typeof index>;
export type Options = z.infer<typeof settings>;
export type Config = z.infer<typeof configSchema>;
export const defaults: Config = configSchema.parse({
  chart: indices[0],
  single: indices[0],
  multiple: [],
  mode: modes[0],
  execution: executions[1],
  follow: false,
  switchChart: false,
  autoStart: false,
  watch: [],
  allAlerts: true,
  alertList: [],
  byIndex: Object.fromEntries(
    indices.map((i) => [
      i,
      {
        enabled: true,
        primary: 5,
        confirm: [1, 3],
        higher: 15,
        strategies: [...rules],
        stop: "Swing",
        target: "Ratio",
        stopPoints: 10,
        targetPoints: 20,
        rr: 2,
        start: "09:15",
        end: "11:00",
        alerts: false,
        sound: true,
        desktop: false,
        alertRules: [...rules],
        rest: "",
        stream: "",
      },
    ]),
  ),
});
export function selected(c: Config) {
  const group = c.follow
    ? [c.chart]
    : c.mode === modes[0]
      ? [c.single]
      : c.mode === modes[1]
        ? c.multiple
        : indices;
  return indices.filter((i) => group.includes(i) && c.byIndex[i].enabled);
}
export function instruments(c: Config, running: boolean) {
  return [...new Set([c.chart, ...c.watch, ...(running ? selected(c) : [])])];
}
export function prefix(i: Index) {
  return i === "SENSEX" || i === "BANKEX" ? "BIDX" : "NIDX";
}
export type IndexMasterRow = { index: Index; rest: string };
export const indexInstrumentsRequest = z
  .object({ type: z.literal("indexInstruments") })
  .strict();

// The index master verifies REST IDs only. Stream IDs come exclusively from
// the existing user-configured mappings, never from REST or documentation examples.
export function findIndexInstruments(
  config: Config,
  master: readonly IndexMasterRow[],
  query: string,
) {
  const normalize = (value: string) => value.toUpperCase().replace(/\s+/g, "");
  const search = normalize(query);
  return indices
    .map((index) => {
      const rest = master.find((row) => row.index === index)?.rest;
      const saved = config.byIndex[index].stream;
      const stream =
        /^[1-9]\d{0,11}$/.test(saved) &&
        !indices.some(
          (other) =>
            other !== index &&
            prefix(other) === prefix(index) &&
            config.byIndex[other].stream === saved,
        )
          ? saved
          : undefined;
      return { index, rest, stream };
    })
    .filter(({ index, rest, stream }) =>
      [
        index,
        `${prefix(index)}_${rest ?? ""}`,
        `${prefix(index)}:${stream ?? ""}`,
      ].some((value) => normalize(value).includes(search)),
    );
}
export const indexCommand = z.discriminatedUnion("type", [
  z.object({ type: z.literal("indexSettings"), config: configSchema }),
  z.object({
    type: z.literal("indexConnect"),
    token: z.string().regex(/^[!-~]{1,8192}$/),
  }),
  z.object({
    type: z.literal("indexImport"),
    index,
    csv: z.string().max(2_000_000),
  }),
  z.object({
    type: z.literal("indexAction"),
    action: z.enum([
      "snapshot",
      "start",
      "pause",
      "resume",
      "stop",
      "analyze",
      "refresh",
      "resolveHistory",
      "clear",
      "disconnect",
      "removeImport",
    ]),
  }),
]);
export type IndexCommand = z.infer<typeof indexCommand>;
export type Bar = {
  volume?: number;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};
export type Signal = {
  index: Index;
  time: number;
  strategy: (typeof rules)[number];
  entry: number;
  stop: number;
  target: number;
  ratio: number;
  direction: "Long" | "Short";
  historical: boolean;
  minutes: number;
};
export type Row = {
  index: Index;
  price?: number;
  change?: number;
  tick?: number;
  asOf?: number;
  analyzed?: number;
  trend?: string;
  structure?: string;
  signals: Signal[];
  status: string;
  note?: string;
  historical?: boolean;
  imported?: boolean;
  liveBias?: string;
};
export type Snapshot = {
  config: Config;
  rows: Row[];
  bars: Bar[];
  history: Signal[];
  connected: boolean;
  socket: string;
  state: string;
  imports: Index[];
  run: "Idle" | "Paused" | "Scanning";
  dailyTrade?: import("./daily-trade").DailyTrade;
  developing?: Bar;
  dailyIssue?: string;
};
