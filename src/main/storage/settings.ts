import { readFile, rename, mkdir, writeFile, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { defaultZoom } from "../../shared/constants/workspace";
import {
  defaults,
  settingsSchema,
  type Settings,
} from "../../shared/schemas/settings";
export class JsonStore<T> {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    private path: string,
    private schema: { parse(input: unknown): T },
    private fallback: T,
  ) {}
  async load(): Promise<T> {
    try {
      return this.schema.parse(JSON.parse(await readFile(this.path, "utf8")));
    } catch {
      return structuredClone(this.fallback);
    }
  }
  save(value: T) {
    const clean = this.schema.parse(value);
    const pending = this.queue.then(async () => {
      await mkdir(dirname(this.path), { recursive: true });
      const staged = this.path + ".tmp";
      try {
        await writeFile(staged, JSON.stringify(clean, null, 2), {
          mode: 0o600,
        });
        await rename(staged, this.path);
      } catch (error) {
        await unlink(staged).catch(() => undefined);
        throw error;
      }
    });
    this.queue = pending.catch(() => undefined);
    return pending;
  }
}
export class SettingsStore extends JsonStore<Settings> {
  constructor(path: string) {
    super(path, settingsSchema, defaults);
  }
  async load() {
    const settings = await super.load();
    if (settings.browser.zoom === 1 && !settings.browser.zoomConfigured)
      settings.browser.zoom = defaultZoom;
    return settings;
  }
}
