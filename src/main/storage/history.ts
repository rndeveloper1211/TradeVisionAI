import { randomUUID } from "node:crypto";
import {
  mkdir,
  readdir,
  lstat,
  unlink,
  writeFile,
  readFile,
  realpath,
} from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { Settings } from "../../shared/schemas/settings";
type Storage = Settings["scanner"]["storage"];
const owned = /^tv-\d{13}-[\da-f-]{36}\.jpg$/;
export class History {
  constructor(
    private settings: () => Storage,
    private defaultDirectory: string,
  ) {}
  private async dir() {
    const path = this.settings().directory || this.defaultDirectory;
    if (!isAbsolute(path) || path.startsWith("\\\\"))
      throw Error("Choose a local screenshot directory.");
    const actual = await realpath(
      await mkdir(path, { recursive: true }).then(() => path),
    );
    if (actual.startsWith("\\\\"))
      throw Error("Choose a local screenshot directory.");
    return actual;
  }
  private async entries(directory: string) {
    const names = await readdir(directory, { withFileTypes: true });
    const items = await Promise.all(
      names
        .filter((x) => x.isFile() && owned.test(x.name))
        .map(async (x) => {
          const stat = await lstat(join(directory, x.name));
          if (!stat.isFile() || stat.isSymbolicLink()) return null;
          return { name: x.name, bytes: stat.size, modified: stat.mtimeMs };
        }),
    );
    return items
      .filter((x) => x !== null)
      .sort((a, b) => b.modified - a.modified);
  }
  async list() {
    return this.entries(await this.dir());
  }
  async delete() {
    const dir = await this.dir();
    for (const item of await this.entries(dir))
      await unlink(join(dir, item.name));
  }
  async read(name: string) {
    if (!owned.test(name)) throw Error("Invalid screenshot name.");
    const dir = await this.dir(),
      item = (await this.entries(dir)).find((x) => x.name === name);
    if (!item || item.bytes > 32 * 1024 * 1024)
      throw Error("Screenshot is unavailable.");
    return {
      url:
        "data:image/jpeg;base64," +
        (await readFile(join(dir, name))).toString("base64"),
      time: item.modified,
      width: 0,
      height: 0,
    };
  }
  async prune() {
    const cfg = this.settings(),
      dir = await this.dir();
    let bytes = 0;
    for (const item of await this.entries(dir)) {
      if (
        item.modified < Date.now() - cfg.retention * 86_400_000 ||
        bytes + item.bytes > cfg.limitMB * 1024 ** 2
      )
        await unlink(join(dir, item.name));
      else bytes += item.bytes;
    }
  }
  async save(jpeg: Buffer, time: number) {
    if (!this.settings().enabled) return;
    const dir = await this.dir();
    await writeFile(join(dir, `tv-${time}-${randomUUID()}.jpg`), jpeg, {
      flag: "wx",
      mode: 0o600,
    });
    await this.prune();
  }
}
