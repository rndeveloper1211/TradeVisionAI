import { z } from "zod";
import { analysisWidths } from "../constants/workspace";

export const displayModes = [
  "standard",
  "chart",
  "fullscreen",
  "analysis",
] as const;
export const displayModeSchema = z.enum(displayModes);
export type DisplayMode = (typeof displayModes)[number];
export const zoomSchema = z.number().min(0.5).max(2);

export const workspaceSchema = z.object({
  mode: z.enum(["standard", "chart", "analysis"]),
  navCollapsed: z.boolean(),
  analysisVisible: z.boolean(),
  analysisWidth: z
    .number()
    .int()
    .min(analysisWidths.minimum)
    .max(analysisWidths.maximum),
  chartWidth: z
    .number()
    .int()
    .min(analysisWidths.minimum)
    .max(analysisWidths.maximum),
  focusedWidth: z
    .number()
    .int()
    .min(analysisWidths.minimum)
    .max(analysisWidths.maximum),
});
export type WorkspacePreferences = z.infer<typeof workspaceSchema>;
export const workspaceDefaults: WorkspacePreferences = {
  mode: "standard",
  navCollapsed: true,
  analysisVisible: true,
  analysisWidth: analysisWidths.standard,
  chartWidth: analysisWidths.compact,
  focusedWidth: analysisWidths.focused,
};

export const workspaceUpdateSchema = workspaceSchema
  .omit({ mode: true })
  .partial()
  .strict();

export const windowBoundsSchema = z.object({
  x: z.number().int().min(-131072).max(131072),
  y: z.number().int().min(-131072).max(131072),
  width: z.number().int().min(1).max(32768),
  height: z.number().int().min(1).max(32768),
});
export type WindowBounds = z.infer<typeof windowBoundsSchema>;
export const layoutSchema = z.object({
  version: z.literal(1),
  workspace: workspaceSchema,
  windowBounds: windowBoundsSchema.nullable(),
  siteZoom: z.record(
    z.string().regex(/^https:\/\/[a-z0-9.-]+$|^tradevision-chart:\/\/local$/),
    zoomSchema,
  ),
});
export type LayoutPreferences = z.infer<typeof layoutSchema>;
export const layoutDefaults: LayoutPreferences = {
  version: 1,
  workspace: workspaceDefaults,
  windowBounds: null,
  siteZoom: {},
};

export function zoomSite(address: string) {
  try {
    const url = new URL(address);
    if (url.protocol === "https:" && /^[a-z0-9.-]+$/.test(url.hostname))
      return `https://${url.hostname}`;
    if (url.protocol === "tradevision-chart:" && url.hostname === "local")
      return "tradevision-chart://local";
  } catch {
    return null;
  }
  return null;
}
