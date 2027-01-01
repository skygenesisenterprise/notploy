#!/usr/bin/env node
/**
 * Regenerate Notploy badge PNG assets from the canonical SVG files.
 *
 * Usage:
 *   node web/apps/website/scripts/generate-badges.mjs
 *
 * Requires: sharp (already a devDependency of the website).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const badgesDir = path.join(root, "public", "badges");

const variants = ["dark", "brand", "transparent"];
// Canonical SVG is 220x72 (lg). Export PNG at 2x for crisp raster use.
const width = 440;
const height = 144;

async function main() {
  let sharp;
  try {
    sharp = (await import("sharp")).default;
  } catch {
    // fall back to local node_modules resolution when run from repo root
    const local = path.join(root, "node_modules", "sharp", "lib", "index.js");
    sharp = (await import(local)).default;
  }

  for (const variant of variants) {
    const svgPath = path.join(badgesDir, `powered-by-${variant}.svg`);
    const pngPath = path.join(badgesDir, `powered-by-${variant}.png`);
    const svg = fs.readFileSync(svgPath);
    await sharp(svg, { density: 192 }).resize(width, height).png().toFile(pngPath);
    const stat = fs.statSync(pngPath);
    console.log(`generated ${path.relative(root, pngPath)} (${stat.size} bytes)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
