import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const out = join(import.meta.dir, "dist");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const result = await Bun.build({
  entrypoints: [join(import.meta.dir, "src/comparison.tsx")],
  outdir: out,
  target: "browser",
  format: "iife",
  naming: "[name].[ext]",
  minify: false
});
if (!result.success) throw new AggregateError(result.logs, "Tauri UI build failed");
copyFileSync(join(import.meta.dir, "src/index.html"), join(out, "index.html"));
