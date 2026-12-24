import { z } from "zod";

const session = z
  .string()
  .regex(/^(?:[01]\d|2[0-3])[0-5]\d-(?:[01]\d|2[0-3])[0-5]\d$/);
const clock = z.string().regex(/^(?:[01]\d|2[0-3])[0-5]\d$/);
const setupMode = z.enum(["Off", "Legacy", "Enhanced"]);
const timeOfDay = (value: string) =>
  (60 * Number(value.slice(0, 2)) + Number(value.slice(2))) * 60;
export const fibV3ConfigSchema = z
  .object({
    mode: z.enum(["Balanced", "Selective", "Original"]).default("Balanced"),
    history: z.number().int().min(1).max(100).default(3),
    showEMA: z.boolean().optional(),
    pineClean: z.boolean().optional(),
    combo2Ema20: z.boolean().optional(),
    ce: z.boolean().default(true),
    pe: z.boolean().default(true),
    fibRejection: z.boolean().default(true),
    fibMomentum: z.boolean().default(true),
    enableFibRetestFix: z.boolean().default(false),
    sameLevelCooldown: z.boolean().default(true),
    levelChopMinutes: z.number().int().min(5).max(60).default(20),
    levelCooldownMinutes: z.number().int().min(5).max(120).default(30),
    emaPullbacks: setupMode.default("Enhanced"),
    emaPullbackCutoff: clock.default("1430"),
    emaPullbackSeparationAtr: z
      .number()
      .finite()
      .min(0.05)
      .max(2)
      .default(0.25),
    emaPullbackTargetR: z.number().finite().min(0.1).max(10).default(1.5),
    enhanceFibRejection: z.boolean().default(true),
    fibRejectionStop: z.number().finite().positive().default(30),
    fibRejectionStopAtr: z.number().finite().positive().default(1),
    fibRejectionWick: z.number().finite().min(0.35).max(0.9).default(0.4),
    fibRejectionConfirmBody: z.number().finite().min(0.42).max(1).default(0.55),
    pdlSetups: setupMode.default("Enhanced"),
    pdlStop: z.number().finite().positive().default(25),
    fibAnchor: z
      .enum(["Opening range", "Previous day"])
      .default("Opening range"),
    vwap: z.enum(["Auto", "Required", "Off"]).default("Auto"),
    levelA: z.number().finite().nonnegative().default(0),
    levelB: z.number().finite().nonnegative().default(0),
    opening: session.default("0915-0930"),
    morning: session.default("0945-1130"),
    pm: z.boolean().default(true),
    afternoon: session.default("1200-1500"),
    square: session.default("1515-1530"),
    capAtr: z.number().finite().min(0.1).default(1.5),
    hardStop: z.number().finite().nonnegative().default(0),
    t1R: z.number().finite().min(0.1).default(1),
    t2R: z.number().finite().min(0.1).default(2),
    book: z.number().int().min(0).max(95).default(50),
    cost: z.number().finite().nonnegative().default(2),
    minReward: z.number().finite().nonnegative().default(1),
    maxTrades: z.number().int().min(1).max(30).default(3),
    maxLosses: z.number().int().min(1).max(30).default(2),
    lossLimit: z.number().finite().nonnegative().default(0),
    cooldown: z.number().int().min(0).max(100).default(4),
  })
  .strict();

export type FibV3Config = z.output<typeof fibV3ConfigSchema>;
export const defaultFibV3 = fibV3ConfigSchema.parse({});

export const fibPulseConfigSchema = z
  .object({
    profile: z.enum(["pulse", "pulseReversal", "pulseCombined", "pulseV42"]),
    history: fibV3ConfigSchema.shape.history.default(100),
    useDrive: z.boolean().default(true),
    useOpenCeFollow: z.boolean().default(true),
    allowEarlyReversal: z.boolean().default(false),
    useEma: z.boolean().default(true),
    useFib: z.boolean().default(true),
    showFib: z.boolean().default(true),
    showRRBoxes: z.boolean().default(true),
    showLabels: z.boolean().default(false),
    showExits: z.boolean().default(true),
    mEndTime: z
      .number()
      .int()
      .min(920)
      .max(1030)
      .refine((t) => t % 100 < 60 && t % 5 === 0)
      .default(945),
    minBodyPct: z.number().min(0.1).max(0.9).default(0.45),
    maxExtATR: z.number().finite().min(0.8).default(1.8),
    maxTr: z.number().int().min(1).max(20).default(5),
    maxATR: z.number().finite().min(0.5).default(2),
    t2Mult: z.number().finite().min(1).default(2),
    cost: fibV3ConfigSchema.shape.cost,
  })
  .strict();
export type FibPulseConfig = z.output<typeof fibPulseConfigSchema>;
export type FibChartConfig = FibV3Config | FibPulseConfig;
export const defaultFibPulse = fibPulseConfigSchema.parse({ profile: "pulse" });
export const reversalFibPulse = fibPulseConfigSchema.parse({
  profile: "pulseReversal",
});
export const v42FibPulse = fibPulseConfigSchema.parse({
  profile: "pulseV42",
  useDrive: false,
  useOpenCeFollow: false,
  allowEarlyReversal: false,
});

export const combinedFibPulse = fibPulseConfigSchema.parse({
  profile: "pulseCombined",
  mEndTime: 1000,
  history: 100,
  minBodyPct: 0.45,
  maxExtATR: 1.8,
  maxTr: 3,
  maxATR: 2,
  t2Mult: 2,
  cost: 2,
  useDrive: true,
  useOpenCeFollow: true,
  useEma: true,
  useFib: true,
  showFib: true,
  showRRBoxes: true,
  showLabels: true,
  showExits: true,
  allowEarlyReversal: true,
});

// These are the setups in the supplied Pine study. The app's additional
// immediate momentum and rejection candidates must not compete with them.
export const pineCleanRules = {
  pineClean: true,
  fibMomentum: false,
  fibRejection: false,
  enhanceFibRejection: false,
  enableFibRetestFix: false,
  sameLevelCooldown: false,
  pdlSetups: "Legacy",
  emaPullbacks: "Legacy",
} as const;
export const pineFibV3 = fibV3ConfigSchema.parse({
  ...pineCleanRules,
  morning: "0930-1130",
  history: 100,
  showEMA: true,
});

// Validated spot preset. The original Pine Clean profile remains available for comparison.
export const combo2Rules = {
  warmupSessions: 4,
  afternoonStart: 12 * 3600,
} as const;
export const combo2FibV3 = fibV3ConfigSchema.parse({
  ...pineFibV3,
  combo2Ema20: true,
  ce: true,
  pe: true,
  pm: true,
  t1R: 1,
  t2R: 2,
  book: 50,
  square: "1515-1530",
  vwap: "Off",
});

export function fibV3Sessions(p: FibV3Config) {
  const times = (session: string) =>
    session.split("-").map(timeOfDay) as [number, number];
  const [orStart, orEnd] = times(p.opening);
  const [amStart, amEnd] = times(p.morning);
  const [pmStart, pmEnd] = times(p.afternoon);
  const [cut, end] = times(p.square);
  const emaCut = timeOfDay(p.emaPullbackCutoff);
  if (
    orStart >= orEnd ||
    orEnd >= amEnd ||
    amStart >= amEnd ||
    amEnd > cut ||
    cut >= end
  )
    throw Error("Check the Fib V3 session times (IST).");
  if (p.pm && (pmStart < amEnd || pmStart >= pmEnd || pmEnd > cut))
    throw Error("Check the Fib V3 afternoon session (IST).");
  if (p.t1R >= p.t2R) throw Error("T2 must be further from entry than T1.");
  return { orStart, orEnd, amStart, amEnd, pmStart, pmEnd, cut, end, emaCut };
}
