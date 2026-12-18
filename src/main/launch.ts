import { resolve } from "node:path";
import { brokers } from "../shared/constants/catalog";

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
    };
  const profile = env.TV_DESKTOP_TEST_PROFILE;
  if (
    !profile ||
    resolve(profile).toLowerCase() === resolve(userData).toLowerCase() ||
    parent <= 1 ||
    env.TV_DESKTOP_RUNNER_PID !== String(parent) ||
    args.includes("--angel-one")
  )
    throw Error("Desktop tests require their own profile and test runner.");
  return {
    profile: resolve(profile),
    fixtures: env.TV_DESKTOP_BROKER_FIXTURES === "1",
    angel: false,
  };
}

export function startPage(mode: ReturnType<typeof launchMode>, home: string) {
  if (mode.profile) return home || undefined;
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
