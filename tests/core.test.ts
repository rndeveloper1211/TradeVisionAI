import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Tabs } from "../src/main/browser/tabs";
import {
  blank,
  contains,
  fits,
  signature,
  similarity,
} from "../src/main/capture/image";
import {
  safeURL,
  allowsNavigation,
  chartRoute,
} from "../src/main/security/navigation";
import { trustedFrame } from "../src/main/ipc/trust";
import { SettingsStore } from "../src/main/storage/settings";
import { History } from "../src/main/storage/history";
import { defaults, settingsSchema } from "../src/shared/schemas/settings";
import { commandSchema, selectionSchema } from "../src/shared/schemas/ipc";
import { fixture } from "../src/shared/constants/catalog";
describe("tabs", () => {
  it("opens, switches and closes tabs, choosing an adjacent tab", () => {
    const tabs = new Tabs<string>(),
      a = tabs.add("A"),
      b = tabs.add("B"),
      c = tabs.add("C");
    expect(tabs.active).toBe(c.id);
    tabs.switch(b.id);
    expect(tabs.current?.adapter).toBe("B");
    expect(tabs.close(b.id)).toBe("B");
    expect(tabs.active).toBe(c.id);
    tabs.close(c.id);
    expect(tabs.active).toBe(a.id);
    tabs.close(a.id);
    expect(tabs.active).toBeNull();
    expect(() => tabs.switch(c.id)).toThrow(/closed/);
  });
});
describe("capture geometry and image similarity", () => {
  const rect = { x: 10, y: 20, width: 100, height: 130 };
  it("accepts viewport-local bounds and rejects overflow and undersized selections", () => {
    expect(fits(rect, 110, 150)).toBe(true);
    expect(fits(rect, 109, 150)).toBe(false);
    expect(fits({ ...rect, width: 5 }, 110, 150)).toBe(false);
    expect(fits({ ...rect, x: -1 }, 110, 150)).toBe(false);
    expect(fits({ ...rect, y: 0.5 }, 110, 150)).toBe(false);
    expect(contains(rect, { x: 11, y: 21, width: 90, height: 120 })).toBe(true);
  });
  it("detects exact duplicates, near duplicates, meaningful changes and blank frames", () => {
    const base = signature(
      Uint8Array.from([0, 0, 0, 255, 128, 128, 128, 255, 220, 220, 220, 255]),
    );
    expect(similarity(base, base)).toBe(1);
    expect(similarity(base, Uint8Array.from([1, 129, 221]))).toBeGreaterThan(
      0.985,
    );
    expect(similarity(base, Uint8Array.from([80, 50, 220]))).toBeLessThan(
      0.985,
    );
    expect(blank(base)).toBe(false);
    expect(blank(Uint8Array.from([5, 5, 6]))).toBe(true);
  });
});
describe("navigation and IPC", () => {
  it("allows HTTPS, rejects unsafe or credential-bearing navigation and segregates fixture", () => {
    expect(safeURL(" groww.in ")).toBe("https://groww.in/");
    for (const url of [
      "http://example.com",
      "file:///C:/hello",
      "data:text/html,hi",
      "javascript:alert(1)",
      "https://u:p@example.com",
      "https://example.com\\other",
    ])
      expect(allowsNavigation(url, false)).toBe(false);
    expect(allowsNavigation(fixture, false)).toBe(false);
    expect(allowsNavigation(fixture, true)).toBe(true);
    expect(chartRoute("https://www.tradingview.com/chart/chartId/")).toBe(
      "tradingview",
    );
    expect(
      chartRoute("https://www.tradingview.com/accounts/signin/"),
    ).toBeNull();
    expect(
      chartRoute("https://www.tradingview.com.example.com/chart/"),
    ).toBeNull();
  });
  it("rejects untrusted frames and malformed commands", () => {
    expect(
      trustedFrame(3, 3, "file:///index.html", "file:///index.html", true),
    ).toBe(true);
    expect(
      trustedFrame(3, 3, "file:///index.html", "file:///index.html", false),
    ).toBe(false);
    expect(
      trustedFrame(3, 4, "file:///index.html", "file:///index.html", true),
    ).toBe(false);
    expect(
      commandSchema.safeParse({ type: "capture", url: "https://example.com" })
        .success,
    ).toBe(false);
    expect(
      commandSchema.safeParse({ type: "historyItem", name: "../../.jpg" })
        .success,
    ).toBe(false);
    expect(
      selectionSchema.safeParse({
        type: "approve",
        rect: { x: 0, y: -1, width: 10, height: 20 },
      }).success,
    ).toBe(false);
    for (const interval of [0, 1.5, 3601])
      expect(
        settingsSchema.safeParse({
          ...defaults,
          scanner: { ...defaults.scanner, interval },
        }).success,
      ).toBe(false);
    expect(
      settingsSchema.safeParse({
        ...defaults,
        scanner: { ...defaults.scanner, interval: 3600 },
      }).success,
    ).toBe(true);
  });
});
describe("local persistence", () => {
  const directories: string[] = [];
  async function directory() {
    const path = await mkdtemp(join(tmpdir(), "tradevision-test-"));
    directories.push(path);
    return path;
  }
  afterEach(async () => {
    for (const path of directories.splice(0))
      await rm(path, { recursive: true, force: true });
  });
  it("round trips settings, orders writes and restores defaults on corruption", async () => {
    const path = join(await directory(), "preferences.json"),
      store = new SettingsStore(path);
    expect(await store.load()).toEqual(defaults);
    await Promise.all([
      store.save({ ...defaults, theme: "light" }),
      store.save({
        ...defaults,
        scanner: { ...defaults.scanner, interval: 17 },
      }),
    ]);
    expect((await new SettingsStore(path).load()).scanner.interval).toBe(17);
    await writeFile(path, "{corrupted");
    expect(await store.load()).toEqual(defaults);
  });
  it("keeps memory-only mode by default and restricts history to managed files", async () => {
    const dir = await directory(),
      storage = { ...defaults.scanner.storage };
    const history = new History(() => storage, dir),
      image = Buffer.from("chart");
    await history.save(image, Date.now());
    expect(await history.list()).toEqual([]);
    storage.enabled = true;
    await writeFile(join(dir, "unrelated.jpg"), image);
    await history.save(image, Date.now());
    const items = await history.list();
    expect(items).toHaveLength(1);
    expect((await history.read(items[0]!.name)).url).toContain(
      image.toString("base64"),
    );
    await expect(history.read("unrelated.jpg")).rejects.toThrow();
    await history.delete();
    expect(await history.list()).toEqual([]);
  });
});
