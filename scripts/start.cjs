/* eslint-disable @typescript-eslint/no-require-imports */
const { spawn } = require("node:child_process");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.TV_DESKTOP_TEST_PROFILE;
delete env.TV_DESKTOP_BROKER_FIXTURES;
const child = spawn(require("electron"), ["."], { env, stdio: "inherit" });
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
