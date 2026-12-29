import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// `vp pack` rejects the workspace `vite` alias when `vite` resolves to the
// stable package instead of `@voidzero-dev/vite-plus-core`. The pack command
// itself works; call its entry point directly so builds do not depend on the
// `vp` wrapper's alias check.
const require = createRequire(import.meta.url);
const vitePlusEntry = require.resolve("vite-plus");
const packBin = join(dirname(vitePlusEntry), "pack-bin.js");

const result = spawnSync(
  process.execPath,
  [packBin, ...process.argv.slice(2)],
  { stdio: "inherit" },
);

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
