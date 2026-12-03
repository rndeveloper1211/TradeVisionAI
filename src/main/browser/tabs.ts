import { randomUUID } from "node:crypto";
import type { Tab } from "../../shared/schemas/ipc";
export class Tabs<T> {
  readonly items = new Map<string, { tab: Tab; adapter: T }>();
  active: string | null = null;
  get current() {
    return this.active ? this.items.get(this.active) : undefined;
  }
  add(adapter: T, zoom = 1) {
    const tab = {
      id: randomUUID(),
      title: "New tab",
      url: "",
      loading: false,
      secure: false,
      zoom,
      back: false,
      forward: false,
      error: "",
    };
    this.items.set(tab.id, { tab, adapter });
    this.active = tab.id;
    return tab;
  }
  switch(id: string) {
    if (!this.items.has(id)) throw Error("This tab has already closed.");
    this.active = id;
  }
  close(id: string) {
    const keys = [...this.items.keys()],
      index = keys.indexOf(id),
      item = this.items.get(id);
    if (!item) return;
    this.items.delete(id);
    if (this.active === id)
      this.active = keys[index + 1] ?? keys[index - 1] ?? null;
    return item.adapter;
  }
}
