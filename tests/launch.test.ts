import { expect, it, vi } from "vitest";
import { launchMode, startPage, watchRunner } from "../src/main/launch";
import { brokers } from "../src/shared/constants/catalog";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const env = {
  TV_DESKTOP_TEST_PROFILE: "test-profile",
  TV_DESKTOP_BROKER_FIXTURES: "1",
  TV_DESKTOP_RUNNER_PID: "42",
};
const flag = "--tradevision-desktop-test";
it("normal startup ignores test environment and respects explicit home pages", () => {
  const normal = launchMode(false, [], env, 42, "normal");
  expect(normal.fixtures).toBe(false);
  expect(normal.profile).toBeUndefined();
  expect(startPage(normal, "")).toBe(brokers["Angel One"]);
  expect(startPage(normal, brokers.Dhan)).toBe(brokers.Dhan);
  expect(
    startPage(
      launchMode(false, ["--angel-one"], env, 42, "normal"),
      brokers.Dhan,
    ),
  ).toBe(brokers["Angel One"]);
  expect(launchMode(true, [flag], env, 42, "normal").fixtures).toBe(false);
});
it("isolates the synthetic broker and rejects stale or mixed test launches", () => {
  const mode = launchMode(false, [flag], env, 42, "normal");
  expect(mode.fixtures).toBe(true);
  expect(startPage(mode, "")).toBeUndefined();
  expect(() => launchMode(false, [flag], env, 43, "normal")).toThrow();
  expect(() =>
    launchMode(false, [flag, "--angel-one"], env, 42, "normal"),
  ).toThrow();
  expect(() => launchMode(false, [flag], env, 42, "test-profile")).toThrow();
});
it("only forwards the supported live flag from the normal launcher", () => {
  const spawn = vi.fn(() => ({ on: vi.fn() }));
  runInNewContext(readFileSync("scripts/start.cjs", "utf8"), {
    process: {
      env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
      argv: ["node", "start", flag, "--angel-one"],
    },
    require: (name: string) =>
      name === "electron" ? "electron.exe" : { spawn },
  });
  expect(spawn).toHaveBeenCalledWith("electron.exe", [".", "--angel-one"], {
    env: {},
    stdio: "inherit",
  });
});
it("exits a stranded test window when the runner disappears", () => {
  vi.useFakeTimers();
  try {
    const probe = vi.spyOn(process, "kill").mockReturnValue(true);
    const exit = vi.fn();
    watchRunner(42, exit);
    vi.advanceTimersByTime(1500);
    expect(probe).toHaveBeenCalledWith(42, 0);
    expect(exit).not.toHaveBeenCalled();
    probe.mockImplementation(() => {
      throw Object.assign(Error(), { code: "ESRCH" });
    });
    vi.advanceTimersByTime(4500);
    expect(exit).toHaveBeenCalledOnce();
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});
