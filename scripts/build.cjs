/* eslint-disable @typescript-eslint/no-require-imports */
const { buildSync } = require("esbuild");
for (const name of ["main/main", "preload/index"]) {
  buildSync({
    entryPoints: [`src/${name}.ts`],
    outfile: `build/${name}.cjs`,
    platform: "node",
    target: "node20",
    bundle: true,
    external: ["electron"],
    format: "cjs",
  });
}
