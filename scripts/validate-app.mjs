#!/usr/bin/env node
/**
 * Per-app static validation: manifest references, module imports resolve,
 * JSON databases parse, no leftover placeholders.
 * Usage: node scripts/validate-app.mjs apps/j-flag
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const syntaxDir = mkdtempSync(join(tmpdir(), "jt-syntax-"));

const appDir = resolve(process.argv[2] || ".");
if (!existsSync(join(appDir, "manifest.json"))) {
  console.error("manifest.json not found in", appDir);
  process.exit(1);
}
const errors = [];
const warnings = [];

const manifest = JSON.parse(readFileSync(join(appDir, "manifest.json"), "utf8"));
if (manifest.manifest_version !== 3) errors.push("manifest_version must be 3");
if (!manifest.browser_specific_settings?.gecko?.id) errors.push("missing gecko id");
if (manifest.browser_specific_settings?.gecko?.strict_min_version !== "140.0") {
  warnings.push("strict_min_version is not 140.0");
}
if (manifest.background?.type !== "module") errors.push("background.type must be module");
if (!manifest.permissions.includes("storage")) errors.push("storage permission missing");

/** Collect every JS/CSS/HTML/JSON file of the app to validate imports. */
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
const files = walk(join(appDir, "src"));

// manifest references exist
const refs = [
  ...(manifest.background?.scripts || []),
  manifest.action?.default_popup,
  manifest.options_ui?.page,
  ...(manifest.content_scripts || []).flatMap((cs) => cs.js || []),
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {}),
];
for (const ref of refs) {
  if (!existsSync(join(appDir, ref))) errors.push(`manifest reference missing: ${ref}`);
}
for (const war of manifest.web_accessible_resources || []) {
  for (const resource of war.resources || []) {
    const base = resource.replace(/\/\*$/, "");
    if (!existsSync(join(appDir, base))) errors.push(`web_accessible_resource missing: ${resource}`);
  }
}

// ES module imports resolve on disk
const importRe = /(?:^|\n)\s*(?:import|export)\s+(?:[\s\S]*?from\s+)?["']([^"']+)["']/g;
for (const file of files.filter((f) => f.endsWith(".js"))) {
  const text = readFileSync(file, "utf8");
  try {
    const probe = join(syntaxDir, relative(appDir, file).replace(/[\\/]/g, "_") + ".mjs");
    writeFileSync(probe, text);
    execFileSync(process.execPath, ["--check", probe], { stdio: "pipe" });
  } catch (err) {
    errors.push(`${relative(appDir, file)}: syntax error — ${String(err.stderr || "").split("\n")[0]}`);
    continue;
  }
  let match;
  while ((match = importRe.exec(text))) {
    const spec = match[1];
    if (!spec.startsWith(".")) continue;
    const target = resolve(dirname(file), spec);
    const candidates = [target, `${target}.js`, join(target, "index.js")];
    if (!candidates.some((c) => existsSync(c) && statSync(c).isFile())) {
      errors.push(`${relative(appDir, file)}: unresolved import ${spec}`);
    }
  }
  // leftover placeholders
  if (/TODO|FIXME|XXX|PLACEHOLDER/.test(text) && !file.includes("test")) {
    warnings.push(`${relative(appDir, file)}: contains TODO/FIXME marker`);
  }
}

// JSON databases parse
for (const file of files.filter((f) => f.endsWith(".json"))) {
  try {
    JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    errors.push(`${relative(appDir, file)}: invalid JSON (${err.message})`);
  }
}

try {
  rmSync(syntaxDir, { recursive: true, force: true });
} catch {
  /* ignore */
}

if (errors.length) {
  console.error(`✖ ${relative(resolve(dirname(fileURLToPath(import.meta.url)), ".."), appDir)}`);
  for (const error of errors) console.error("  ERROR:", error);
  process.exit(1);
}
console.log(`✔ ${relative(process.cwd(), appDir)}: manifest, imports, JSON OK (${warnings.length} warnings)`);
for (const warning of warnings) console.log("  warn:", warning);
