import { z } from "zod";
const n = z.number().finite().min(0).max(100);
const count = z.number().int().min(1).max(500);
const fraction = n.max(1);
const time = z.string().regex(/^(09|1[0-5]):[0-5]\d$/);
export const parameters = z
  .object({
    primary: z.union([z.literal(1), z.literal(3), z.literal(5), z.literal(15)]),
    confirmation: z.union([z.literal(1), z.literal(3)]),
    higher: z.union([
      z.literal(3),
      z.literal(5),
      z.literal(15),
      z.literal(25),
      z.literal(75),
    ]),
    start: time,
    end: time,
    atr: count,
    targetR: n.positive(),
    minimumR: n.positive(),
    openingMinutes: count,
    retestTolerance: n,
    retestWait: count,
    buffer: n,
    directOrb: z.boolean(),
    momentumFast: count,
    momentumSlow: count,
    rangeLookback: count,
    momentumBody: fraction,
    momentumMin: n,
    momentumMax: n,
    momentumSwing: z.boolean(),
    pivot: count,
    equalTolerance: n,
    penetration: n,
    chochWait: count,
    chochRetest: z.boolean(),
    sweepHigher: z.boolean().optional(),
    liquidityTarget: z.boolean(),
    bigFast: count,
    bigSlow: count,
    bigMin: n,
    bigMax: n,
    bigBody: fraction,
    bigWait: count,
    maxExtension: n,
    bigSwing: z.boolean(),
    bandPeriod: count,
    bandMultiplier: n.positive(),
    bandHistory: count,
    percentile: fraction,
    compressionBars: count,
    expansion: n,
    compressionWait: count,
    compressionStopATR: n,
    fakeWait: count,
    trendEma: count,
    pullbackTolerance: n,
    displacement: n,
    displacementBody: fraction,
    gapSize: n,
    blockLookback: count,
    zoneExpiry: count,
    adxPeriod: count,
    adxLimit: n,
    deviations: n.positive(),
    costPoints: n,
    slippagePoints: n,
  })
  .strict()
  .refine(
    (p) =>
      p.start >= "09:15" &&
      p.end <= "15:30" &&
      p.start < p.end &&
      p.minimumR <= p.targetR &&
      p.openingMinutes % p.primary === 0 &&
      p.openingMinutes < 375 &&
      p.higher > p.primary &&
      p.higher % p.primary === 0 &&
      p.confirmation <= p.primary &&
      p.bigFast < p.bigSlow &&
      p.momentumFast < p.momentumSlow &&
      p.momentumMin <= p.momentumMax &&
      p.bigMin <= p.bigMax,
    "Check session, timeframes, range, EMA and R limits.",
  );
export type Settings = z.infer<typeof parameters>;
export const defaults: Settings = {
  primary: 5,
  confirmation: 1,
  higher: 15,
  start: "09:15",
  end: "11:00",
  atr: 14,
  targetR: 2,
  minimumR: 1.5,
  openingMinutes: 15,
  retestTolerance: 0.15,
  retestWait: 5,
  buffer: 0.1,
  directOrb: false,
  momentumFast: 20,
  momentumSlow: 50,
  rangeLookback: 10,
  momentumBody: 0.65,
  momentumMin: 1.2,
  momentumMax: 3,
  momentumSwing: false,
  pivot: 3,
  equalTolerance: 0.15,
  penetration: 0.05,
  chochWait: 10,
  chochRetest: false,
  liquidityTarget: false,
  bigFast: 9,
  bigSlow: 15,
  bigMin: 1.5,
  bigMax: 3,
  bigBody: 0.7,
  bigWait: 3,
  maxExtension: 1,
  bigSwing: false,
  bandPeriod: 20,
  bandMultiplier: 2,
  bandHistory: 100,
  percentile: 0.2,
  compressionBars: 5,
  expansion: 1.2,
  compressionWait: 5,
  compressionStopATR: 0,
  fakeWait: 5,
  trendEma: 20,
  pullbackTolerance: 0.2,
  displacement: 1.5,
  displacementBody: 0.7,
  gapSize: 0.1,
  blockLookback: 5,
  zoneExpiry: 20,
  adxPeriod: 14,
  adxLimit: 20,
  deviations: 2,
  costPoints: 0,
  slippagePoints: 0,
};
// Shared by toolbar chart and paper replay.
export const precisionDefaults: Settings = {
  ...defaults,
  end: "15:29",
  sweepHigher: true,
  penetration: 0.1,
  chochRetest: true,
  liquidityTarget: true,
};
export const minutes = (v: string) =>
  Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) - 555;
