import { expect, it, vi } from "vitest";
import {
  isAngelChart,
  launchMode,
  realVerificationRequested,
  startPage,
  watchRunner,
} from "../src/main/launch";
import { brokers, flashUrl } from "../src/shared/constants/catalog";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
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
      launchMode(false, ["--ind-flash"], env, 42, "normal"),
      brokers.Dhan,
    ),
  ).toBe(flashUrl);
  expect(() =>
    launchMode(false, [flag, "--ind-flash"], env, 42, "normal"),
  ).toThrow();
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

it("keeps test profiles outside the real user-data tree, including junction and symlink aliases", () => {
  const root = mkdtempSync(join(tmpdir(), "tv-launch-"));
  try {
    const live = join(root, "normal");
    const alias = join(root, "alias");
    const isolated = join(root, "isolated");
    mkdirSync(live);
    mkdirSync(isolated);
    symlinkSync(live, alias, "junction");
    const launch = (profile: string) =>
      launchMode(
        false,
        [flag],
        { ...env, TV_DESKTOP_TEST_PROFILE: profile },
        42,
        live,
      );
    for (const path of [live, alias, join(alias, "nested"), root])
      expect(() => launch(path)).toThrow(/own profile/);
    expect(launch(isolated)).toMatchObject({
      profile: isolated,
      fixtures: true,
    });
    // A normal launch must not touch or resolve the stale test path.
    expect(
      launchMode(
        false,
        [],
        {
          ...env,
          TV_DESKTOP_TEST_PROFILE: alias,
        },
        42,
        live,
      ),
    ).toMatchObject({ fixtures: false, profile: undefined });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("reuses supported Angel One chart route variants without treating login or synthetic pages as charts", () => {
  const angel = brokers["Angel One"];
  for (const url of [
    angel,
    angel + "/",
    angel + "/NIFTY",
    angel + "?symbol=NIFTY",
  ])
    expect(isAngelChart(url)).toBe(true);
  for (const url of [
    angel + "?action=login",
    "https://www.angelone.in/login",
    "https://www.angelone.in.example.test/trade/tradeone/chart",
    "tradevision-chart://local/chart",
    brokers.INDmoney,
  ])
    expect(isAngelChart(url)).toBe(false);
});

it("only enables real chart verification with an explicit normal Angel One launch", () => {
  const args = ["--angel-one", "--verify-angel-one"];
  const launch = launchMode(false, args, env, 42, "normal");
  expect(realVerificationRequested(false, args, launch)).toBe(true);
  expect(realVerificationRequested(false, ["--angel-one"], launch)).toBe(false);
  expect(realVerificationRequested(true, args, launch)).toBe(false);
  expect(
    realVerificationRequested(false, args, { ...launch, fixtures: true }),
  ).toBe(false);
  expect(
    realVerificationRequested(false, args, { ...launch, profile: "isolated" }),
  ).toBe(false);
  expect(realVerificationRequested(false, [...args, flag], launch)).toBe(false);
  expect(
    realVerificationRequested(
      false,
      ["--verify-angel-one"],
      launchMode(false, ["--verify-angel-one"], env, 42, "normal"),
    ),
  ).toBe(false);
  const spawn = vi.fn(() => ({ on: vi.fn() }));
  runInNewContext(readFileSync("scripts/start.cjs", "utf8"), {
    process: { env: { ...env }, argv: ["node", "start", ...args] },
    require: (name: string) =>
      name === "electron" ? "electron.exe" : { spawn },
  });
  expect(spawn).toHaveBeenCalledWith("electron.exe", [".", ...args], {
    env: {},
    stdio: "inherit",
  });
});
