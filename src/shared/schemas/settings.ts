import { z } from "zod";
import { defaultZoom } from "../constants/workspace";
import { strategies } from "../constants/catalog";
import {
  backtestRiskSchema,
  defaultBacktestRisk,
} from "../research/backtest-risk";
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const positive = z.number().finite().positive();
const shortcut = z.string().regex(/^F(?:[1-9]|1[0-2])$/);
const strategy = z.object({
  enabled: z.boolean(),
  parameters: z.record(
    z.string().min(1).max(60),
    z.union([z.number().finite(), z.string().max(120), z.boolean()]),
  ),
});
export const settingsSchema = z.object({
  version: z.literal(1),
  theme: z.enum(["dark", "light"]),
  browser: z.object({
    home: z.string().max(2048),
    zoom: z.number().min(0.5).max(2),
    zoomConfigured: z.boolean().optional(),
  }),
  scanner: z.object({
    mode: z.enum(["smart", "fixed", "manual"]),
    interval: z.number().int().min(1).max(3600),
    analysis: z.enum(["every", "meaningful", "manual"]),
    skipDuplicates: z.boolean(),
    similarity: z.number().min(0.8).max(1),
    width: z.number().int().min(320).max(3840),
    quality: z.number().int().min(10).max(100),
    allowFullTab: z.boolean(),
    session: z.object({ enabled: z.boolean(), start: time, stop: time }),
    storage: z.object({
      enabled: z.boolean(),
      directory: z.string().max(1024),
      retention: z.number().int().min(1).max(365),
      limitMB: z.number().int().min(1).max(4096),
    }),
    alerts: z.object({
      sound: z.boolean(),
      desktop: z.boolean(),
      tone: z.enum(["system", "soft", "bright"]),
    }),
  }),
  shortcuts: z
    .object({
      toggle: shortcut,
      capture: shortcut,
      both: shortcut,
      stop: shortcut,
    })
    .refine(
      (x) => new Set(Object.values(x)).size === 4,
      "Shortcuts must be unique",
    ),
  trading: z.object({
    instrument: z.string().trim().min(1).max(60),
    primary: positive,
    confirmation: z.array(positive).min(1).max(8),
    higher: positive,
    target: positive,
    stop: positive,
    capital: positive,
  }),
  backtestRisk: backtestRiskSchema.default(defaultBacktestRisk),
  strategies: z.object(
    Object.fromEntries(strategies.map((name) => [name, strategy])) as Record<
      (typeof strategies)[number],
      typeof strategy
    >,
  ),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaults: Settings = {
  version: 1,
  theme: "dark",
  browser: { home: "", zoom: defaultZoom },
  scanner: {
    mode: "smart",
    interval: 3,
    analysis: "meaningful",
    skipDuplicates: true,
    similarity: 0.985,
    width: 1280,
    quality: 88,
    allowFullTab: false,
    session: { enabled: false, start: "09:15", stop: "11:00" },
    storage: { enabled: false, directory: "", retention: 7, limitMB: 250 },
    alerts: { sound: false, desktop: false, tone: "system" },
  },
  shortcuts: { toggle: "F6", capture: "F7", both: "F8", stop: "F9" },
  trading: {
    instrument: "NIFTY 50",
    primary: 5,
    confirmation: [1, 3],
    higher: 15,
    target: 16,
    stop: 8,
    capital: 25000,
  },
  backtestRisk: defaultBacktestRisk,
  strategies: Object.fromEntries(
    strategies.map((name) => [name, { enabled: false, parameters: {} }]),
  ) as Settings["strategies"],
};
