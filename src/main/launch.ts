import { realpathSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { brokers, flashUrl } from "../shared/constants/catalog";
import { captureRoute } from "./capture/adapters";

// Resolve existing aliases (including Windows junctions), also when the
// final directory has not been created yet. Other filesystem errors fail closed.
function canonical(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync.native(absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const parent = dirname(absolute);
    if (parent === absolute) throw error;
    return join(canonical(parent), basename(absolute));
  }
}

function profilesOverlap(a: string, b: string) {
  const first = canonical(a).toLowerCase();
  const second = canonical(b).toLowerCase();
  const contains = (root: string, candidate: string) => {
    const path = relative(root, candidate);
    return (
      path === "" ||
      (!isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep))
    );
  };
  return contains(first, second) || contains(second, first);
}

export function isAngelChart(address: string) {
  const route = captureRoute(address);
  return "adapter" in route && route.adapter.id === "angel-one";
}

export function launchMode(
  packaged: boolean,
  args: string[],
  env: NodeJS.ProcessEnv,
  parent: number,
  userData: string,
) {
  if (packaged || !args.includes("--tradevision-desktop-test"))
    return {
      profile: undefined,
      fixtures: false,
      angel: args.includes("--angel-one"),
      flash: args.includes("--ind-flash") && !args.includes("--angel-one"),
    };
  const profile = env.TV_DESKTOP_TEST_PROFILE;
  if (
    !profile ||
    profilesOverlap(profile, userData) ||
    parent <= 1 ||
    env.TV_DESKTOP_RUNNER_PID !== String(parent) ||
    args.includes("--angel-one") ||
    args.includes("--ind-flash")
  )
    throw Error("Desktop tests require their own profile and test runner.");
  return {
    profile: resolve(profile),
    fixtures: env.TV_DESKTOP_BROKER_FIXTURES === "1",
    angel: false,
    flash: false,
  };
}

// Explicit real-chart smoke checks may never run in a synthetic or packaged launch.
export function realVerificationRequested(
  packaged: boolean,
  args: string[],
  mode: ReturnType<typeof launchMode>,
) {
  return (
    !packaged &&
    !mode.profile &&
    !mode.fixtures &&
    mode.angel &&
    args.includes("--verify-angel-one") &&
    !args.includes("--tradevision-desktop-test")
  );
}
export function startPage(mode: ReturnType<typeof launchMode>, home: string) {
  if (mode.profile) return home || undefined;
  if (mode.flash && !mode.angel) return flashUrl;
  return mode.angel || !home ? brokers["Angel One"] : home;
}

export function watchRunner(parent: number, exit: () => void) {
  const timer = setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ESRCH") {
        clearInterval(timer);
        exit();
      }
    }
  }, 1500);
  timer.unref();
  return timer;
}
