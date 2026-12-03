import { describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  chartBounds,
  fitWindow,
  preferredAnalysisWidth,
} from "../src/shared/utils/geometry";
import {
  layoutDefaults,
  layoutSchema,
  workspaceDefaults,
  zoomSite,
} from "../src/shared/schemas/workspace";
import { defaultZoom } from "../src/shared/constants/workspace";
import { commandSchema } from "../src/shared/schemas/ipc";
import { defaults } from "../src/shared/schemas/settings";
import { JsonStore, SettingsStore } from "../src/main/storage/settings";

describe("workspace geometry", () => {
  it("fits restored windows to work areas, including monitors with negative coordinates", () => {
    expect(
      fitWindow(
        { x: 2700, y: -900, width: 1920, height: 1080 },
        { x: -1280, y: 0, width: 1280, height: 680 },
      ),
    ).toEqual({ x: -1280, y: 0, width: 1280, height: 680 });
    expect(
      fitWindow(
        { x: -1710, y: 80, width: 900, height: 550 },
        { x: -1920, y: 20, width: 1920, height: 1020 },
      ),
    ).toEqual({ x: -1710, y: 80, width: 900, height: 550 });
    expect(
      fitWindow(
        { x: 0, y: 0, width: 300, height: 200 },
        { x: 0, y: 0, width: 600, height: 360 },
      ),
    ).toEqual({ x: 0, y: 0, width: 600, height: 360 });
  });

  it("rounds inward in DIPs and clips measurements to the renderer client area", () => {
    expect(
      chartBounds(
        { left: 52.5, top: 88.25, right: 780.8, bottom: 549.9 },
        768,
        540,
      ),
    ).toEqual({ x: 53, y: 89, width: 715, height: 451 });
    expect(
      chartBounds({ left: 55, top: 70, right: 54, bottom: 72 }, 1280, 720),
    ).toBeNull();
  });

  it("keeps preferred sizes independent across the three split modes", () => {
    expect(preferredAnalysisWidth(workspaceDefaults)).toBe(280);
    expect(
      preferredAnalysisWidth({ ...workspaceDefaults, mode: "chart" }),
    ).toBe(220);
    expect(
      preferredAnalysisWidth({
        ...workspaceDefaults,
        mode: "analysis",
        focusedWidth: 510,
      }),
    ).toBe(510);
  });
});

describe("workspace persistence and validation", () => {
  it("names zoom by HTTPS host and keeps paths, queries and secrets out of the preference key", () => {
    expect(zoomSite("https://www.angelone.in/chart?discard=1#fragment")).toBe(
      "https://www.angelone.in",
    );
    expect(zoomSite("tradevision-chart://local/chart/detail")).toBe(
      "tradevision-chart://local",
    );
    expect(zoomSite("file:///C:/chart")).toBeNull();
    expect(
      commandSchema.safeParse({
        type: "workspace",
        changes: { analysisWidth: 5000 },
      }).success,
    ).toBe(false);
    expect(
      commandSchema.safeParse({ type: "bounds", bounds: null }).success,
    ).toBe(false);
  });

  it("persists workspace preferences independently and migrates only the old unmarked zoom default", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tradevision-layout-"));
    try {
      const layoutPath = join(directory, "workspace.json");
      const settingsPath = join(directory, "preferences.json");
      await writeFile(
        settingsPath,
        JSON.stringify({
          ...defaults,
          browser: { home: "", zoom: 1 },
          scanner: { ...defaults.scanner, interval: 47 },
        }),
      );
      const settingsStore = new SettingsStore(settingsPath);
      const settings = await settingsStore.load();
      expect(settings.browser.zoom).toBe(defaultZoom);
      expect(settings.scanner.interval).toBe(47);
      await settingsStore.save({
        ...settings,
        browser: { ...settings.browser, zoom: 1, zoomConfigured: true },
      });
      expect((await settingsStore.load()).browser.zoom).toBe(1);

      const layoutStore = new JsonStore(
        layoutPath,
        layoutSchema,
        layoutDefaults,
      );
      const layout = structuredClone(layoutDefaults);
      layout.workspace.navCollapsed = false;
      layout.workspace.analysisVisible = false;
      layout.workspace.analysisWidth = 325;
      layout.windowBounds = { x: -500, y: 90, width: 840, height: 645 };
      layout.siteZoom["https://www.angelone.in"] = 0.7;
      await layoutStore.save(layout);
      expect(
        await new JsonStore(layoutPath, layoutSchema, layoutDefaults).load(),
      ).toEqual(layout);
      expect((await settingsStore.load()).scanner.interval).toBe(47);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
