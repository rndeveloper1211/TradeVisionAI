/* eslint-disable @typescript-eslint/no-require-imports */
const { spawn } = require("node:child_process");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.TV_DESKTOP_TEST_PROFILE;
delete env.TV_DESKTOP_BROKER_FIXTURES;
delete env.TV_DESKTOP_RUNNER_PID;
const args = ["."];
if (process.argv.includes("--angel-one")) {
  args.push("--angel-one");
  if (process.argv.includes("--verify-angel-one"))
    args.push("--verify-angel-one");
} else if (process.argv.includes("--ind-flash")) args.push("--ind-flash");
const child = spawn(require("electron"), args, { env, stdio: "inherit" });
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
