/**
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { extractFile } from "@electron/asar";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function readUpdateBuild(app: string): unknown {
  const resources = join(app, "Contents", "Resources");
  const archive = join(resources, "app.asar");
  const metadata = existsSync(archive)
    ? extractFile(archive, "dist/build-info.json").toString("utf8")
    : readFileSync(join(resources, "app", "dist", "build-info.json"), "utf8");
  return JSON.parse(metadata);
}
