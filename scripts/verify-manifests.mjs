/**
 * Validates all Firefox extension manifests, referenced assets, and JS syntax.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const APPS_DIR = path.join(ROOT, "apps");

const apps = fs
  .readdirSync(APPS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

let errors = 0;

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  errors++;
}

function walkJs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(full, out);
    else if (entry.name.endsWith(".js") || entry.name.endsWith(".mjs")) out.push(full);
  }
  return out;
}

for (const app of apps) {
  const appDir = path.join(APPS_DIR, app);
  const manifestPath = path.join(appDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    fail(`${app}: missing manifest.json`);
    continue;
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (err) {
    fail(`${app}: invalid manifest.json (${err.message})`);
    continue;
  }

  if (manifest.manifest_version !== 3) fail(`${app}: manifest_version must be 3`);
  if (!manifest.browser_specific_settings?.gecko?.id) fail(`${app}: missing gecko.id`);
  if (!Array.isArray(manifest.permissions) || !manifest.permissions.includes("theme")) {
    fail(`${app}: missing "theme" permission for Firefox theme palette sync`);
  }

  const pathsToCheck = [
    ...(manifest.background?.scripts || []),
    manifest.action?.default_popup,
    manifest.options_ui?.page,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...(manifest.content_scripts || []).flatMap((cs) => cs.js || []),
  ].filter(Boolean);

  for (const rel of pathsToCheck) {
    const abs = path.join(appDir, rel);
    if (!fs.existsSync(abs)) {
      fail(`${app}: manifest references missing file "${rel}"`);
    }
  }

  // Syntax check all JS/MJS files using Node's --check
  for (const jsFile of walkJs(path.join(appDir, "src"))) {
    try {
      execFileSync(process.execPath, ["--check", jsFile], { stdio: "pipe" });
    } catch (err) {
      fail(`${app}: syntax error in ${path.relative(ROOT, jsFile)}: ${err.stderr?.toString() || err.message}`);
    }
  }
}

// Also syntax check server.mjs and scripts
for (const file of ["server.mjs", "scripts/sync.mjs", "scripts/verify-manifests.mjs"]) {
  const abs = path.join(ROOT, file);
  if (fs.existsSync(abs)) {
    try {
      execFileSync(process.execPath, ["--check", abs], { stdio: "pipe" });
    } catch (err) {
      fail(`Syntax error in ${file}: ${err.stderr?.toString() || err.message}`);
    }
  }
}

if (errors > 0) {
  console.error(`\nManifest & syntax verification failed with ${errors} error(s).`);
  process.exit(1);
}

console.log(`Verified ${apps.length} Firefox extensions (${apps.join(", ")}) — 0 errors.`);
