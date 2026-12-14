#!/usr/bin/env node
/**
 * Sync the shared kernel (_shared/) into every app source tree, then verify
 * that all copies are byte-identical. Run before lint/build/test.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { resolve, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SHARED = join(ROOT, "_shared");
const APPS = join(ROOT, "apps");

const MAPPING = [
  { from: "core/storage/db.js", to: "src/core/storage/db.js" },
  { from: "core/storage/kv.js", to: "src/core/storage/kv.js" },
  { from: "core/storage/repository.js", to: "src/core/storage/repository.js" },
  { from: "core/utils/domain.js", to: "src/core/utils/domain.js" },
  { from: "core/utils/ip.js", to: "src/core/utils/ip.js" },
  { from: "core/utils/id.js", to: "src/core/utils/id.js" },
  { from: "shared/ui.css", to: "src/shared/ui.css" },
  { from: "shared/ui.js", to: "src/shared/ui.js" },
  { from: "shared/i18n.js", to: "src/shared/i18n.js" },
  { from: "shared/options.css", to: "src/shared/options.css" },
];

const apps = readdirSync(APPS).filter((name) => statSync(join(APPS, name)).isDirectory());
if (!apps.length) {
  console.error("No apps found under apps/");
  process.exit(1);
}

let copied = 0;
for (const app of apps) {
  for (const entry of MAPPING) {
    const source = join(SHARED, entry.from);
    const target = join(APPS, app, entry.to);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(source));
    copied++;
  }
}

// Verify copies match the source.
let mismatch = 0;
for (const app of apps) {
  for (const entry of MAPPING) {
    const source = readFileSync(join(SHARED, entry.from));
    const target = readFileSync(join(APPS, app, entry.to));
    if (!source.equals(target)) {
      console.error(`MISMATCH: apps/${app}/${entry.to}`);
      mismatch++;
    }
  }
}
if (mismatch) process.exit(1);
console.log(`Synced ${copied} files into ${apps.length} apps: ${apps.join(", ")}`);
