import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { build } from "esbuild";

const manifestPath = process.argv[2];
if (!manifestPath || process.argv.length !== 3) {
  console.error("Usage: node docs/risk/compare.mjs permitted-manifest.json");
  process.exitCode = 1;
} else {
  let temp;
  try {
    const absolute = resolve(manifestPath);
    const manifest = JSON.parse(await readFile(absolute, "utf8"));
    if (manifest.dataset?.permittedForThisUse !== true) {
      throw new Error("Explicit permittedForThisUse is required");
    }
    if (!Array.isArray(manifest.opportunities))
      throw new Error("opportunities must be an array");
    temp = await mkdtemp(join(tmpdir(), "tradevision-risk-"));
    const outfile = join(temp, "risk.mjs");
    const root = fileURLToPath(new URL("../../", import.meta.url));
    await build({
      entryPoints: [join(root, "src/shared/risk/index.ts")],
      bundle: true,
      platform: "node",
      format: "esm",
      outfile,
      logLevel: "silent",
    });
    const risk = await import(pathToFileURL(outfile).href);
    const checksums = [];
    const opportunities = [];
    for (const item of manifest.opportunities) {
      const bytes = await readFile(resolve(dirname(absolute), item.csvPath));
      checksums.push({
        opportunityId: item.id,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
      opportunities.push({
        id: item.id,
        contractId: item.contractId,
        signalCloseSec: item.signalCloseSec,
        unitsPerLot: item.unitsPerLot,
        exitBySec: item.exitBySec,
        candles: risk.parsePremiumCsv(
          bytes.toString("utf8"),
          item.contractId,
          item.durationSec,
        ),
      });
    }
    const variants =
      manifest.variants ??
      risk.standardRiskVariants({
        ...risk.defaultTradeConfig(1),
        ...manifest.management,
      });
    const report = risk.compareRiskVariants({
      dataset: manifest.dataset,
      opportunities,
      variants,
      startingCapitalPaise: manifest.startingCapitalPaise,
    });
    process.stdout.write(JSON.stringify({ checksums, report }, null, 2) + "\n");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true });
  }
}
