/**
 * Synchronize `_shared/core`, `_shared/shared`, fonts (Vazirmatn + Dastkhat),
 * country flags, and the local CSP-safe Vidstack Player bundle into all extensions under `apps/`.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const APPS_DIR = path.join(ROOT, "apps");
const SHARED_CORE = path.join(ROOT, "_shared", "core");
const SHARED_UI = path.join(ROOT, "_shared", "shared");
const SHARED_FONTS = path.join(ROOT, "_assets", "fonts");
const SHARED_FLAGS = path.join(ROOT, "_assets", "flags");

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

/**
 * Compile `node_modules/media-icons/dist/icons/*.js` into a single offline,
 * MV3 CSP-compliant `<media-icon>` custom element module with zero remote CDN fetches.
 */
function buildLocalMediaIconsModule(destFile) {
  const iconsDir = path.join(ROOT, "node_modules", "media-icons", "dist", "icons");
  const pathsMap = {};
  if (fs.existsSync(iconsDir)) {
    for (const file of fs.readdirSync(iconsDir).sort()) {
      if (!file.endsWith(".js")) continue;
      const name = file.slice(0, -3);
      const code = fs.readFileSync(path.join(iconsDir, file), "utf8");
      const match = code.match(/`([\s\S]*?)`/);
      if (match) pathsMap[name] = match[1].trim();
    }
  }

  const moduleSource = `/**
 * Local offline <media-icon> Web Component compiled from \`media-icons\` for Firefox MV3 CSP compliance.
 */
const ICON_PATHS = ${JSON.stringify(pathsMap)};

if (typeof window !== "undefined" && !customElements.get("media-icon")) {
  const parser = new DOMParser();
  class MediaIconElement extends HTMLElement {
    static get observedAttributes() {
      return ["type", "aria-label"];
    }
    connectedCallback() {
      this._render();
    }
    attributeChangedCallback() {
      this._render();
    }
    _render() {
      const type = this.getAttribute("type") || "";
      const inner = ICON_PATHS[type];
      if (!inner) return;
      const svgMarkup = \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" aria-hidden="true" part="svg">\${inner}</svg>\`;
      const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
      const svg = doc.documentElement;
      if (svg && svg.tagName.toLowerCase() === "svg") {
        this.replaceChildren(document.importNode(svg, true));
      }
    }
  }
  customElements.define("media-icon", MediaIconElement);
}
`;
  fs.mkdirSync(path.dirname(destFile), { recursive: true });
  fs.writeFileSync(destFile, moduleSource, "utf8");
}

/**
 * Bundle Vidstack (`node_modules/vidstack/cdn/with-layouts`) + `media-captions` + local `media-icons`
 * into `apps/j-social/src/vendor/vidstack/` and rewrite all jsDelivr CDN imports to local relative paths.
 */
function syncVidstackVendor(jSocialSrcDir) {
  const vidstackSrc = path.join(ROOT, "node_modules", "vidstack", "cdn", "with-layouts");
  const vidstackStyles = path.join(ROOT, "node_modules", "vidstack", "player", "styles", "default");
  const captionsSrc = path.join(ROOT, "node_modules", "media-captions", "dist");
  const destDir = path.join(jSocialSrcDir, "vendor", "vidstack");

  if (!fs.existsSync(vidstackSrc)) {
    console.warn("Warning: node_modules/vidstack not found; skipping Vidstack vendor sync.");
    return;
  }

  fs.mkdirSync(destDir, { recursive: true });

  // Copy core Vidstack ESM entry, chunks, and providers
  fs.copyFileSync(path.join(vidstackSrc, "vidstack.js"), path.join(destDir, "vidstack.js"));
  copyRecursive(path.join(vidstackSrc, "chunks"), path.join(destDir, "chunks"));
  copyRecursive(path.join(vidstackSrc, "providers"), path.join(destDir, "providers"));

  // Copy official default Vidstack theme & layout CSS
  if (fs.existsSync(vidstackStyles)) {
    fs.copyFileSync(path.join(vidstackStyles, "theme.css"), path.join(destDir, "theme.css"));
    copyRecursive(path.join(vidstackStyles, "layouts"), path.join(destDir, "layouts"));
  } else if (fs.existsSync(path.join(vidstackSrc, "theme.css"))) {
    fs.copyFileSync(path.join(vidstackSrc, "theme.css"), path.join(destDir, "theme.css"));
  }

  // Copy local media-captions ESM production bundle
  if (fs.existsSync(captionsSrc)) {
    const capDest = path.join(destDir, "media-captions");
    fs.mkdirSync(capDest, { recursive: true });
    if (fs.existsSync(path.join(captionsSrc, "prod.js"))) {
      fs.copyFileSync(path.join(captionsSrc, "prod.js"), path.join(capDest, "prod.js"));
    }
    copyRecursive(path.join(captionsSrc, "prod"), path.join(capDest, "prod"));
  }

  // Build single local CSP-safe media-icons.js custom element module
  buildLocalMediaIconsModule(path.join(destDir, "media-icons.js"));

  // Rewrite remote jsDelivr ESM imports in vidstack.js and chunks/*.js to local paths
  const rewriteFile = (filePath, prefix) => {
    if (!fs.existsSync(filePath)) return;
    let code = fs.readFileSync(filePath, "utf8");
    const updated = code
      .replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/media-icons@[^"'`]+\/dist\/cdn\.js\/\+esm/g, `${prefix}media-icons.js`)
      .replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/media-captions@[^"'`]+\/dist\/prod\.js\/\+esm/g, `${prefix}media-captions/prod.js`);
    if (updated !== code) {
      fs.writeFileSync(filePath, updated, "utf8");
    }
  };

  rewriteFile(path.join(destDir, "vidstack.js"), "./");
  const chunksDir = path.join(destDir, "chunks");
  if (fs.existsSync(chunksDir)) {
    for (const file of fs.readdirSync(chunksDir)) {
      if (file.endsWith(".js")) rewriteFile(path.join(chunksDir, file), "../");
    }
  }
}

const apps = fs
  .readdirSync(APPS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

for (const app of apps) {
  const srcDir = path.join(APPS_DIR, app, "src");
  copyRecursive(SHARED_CORE, path.join(srcDir, "core"));
  copyRecursive(SHARED_UI, path.join(srcDir, "shared"));

  // Ensure Vazirmatn fonts exist in every app
  const fontsDest = path.join(srcDir, "assets", "fonts");
  fs.mkdirSync(fontsDest, { recursive: true });
  for (const fontFile of ["Vazirmatn-Regular.woff2", "Vazirmatn-Medium.woff2", "Vazirmatn-Bold.woff2"]) {
    const from = path.join(SHARED_FONTS, fontFile);
    const to = path.join(fontsDest, fontFile);
    if (fs.existsSync(from)) fs.copyFileSync(from, to);
  }

  // Copy Dastkhat Persian font family into j-font
  if (app === "j-font") {
    for (const fontFile of [
      "Dastkhat-Regular.woff2",
      "Dastkhat-Medium.woff2",
      "Dastkhat-Bold.woff2",
      "OFL-Dastkhat.txt",
    ]) {
      const from = path.join(SHARED_FONTS, fontFile);
      const to = path.join(fontsDest, fontFile);
      if (fs.existsSync(from)) fs.copyFileSync(from, to);
    }
  }

  // Sync SVG country flags for j-flag
  if (app === "j-flag") {
    copyRecursive(SHARED_FLAGS, path.join(srcDir, "assets", "flags"));
  }

  // Sync offline CSP-safe Vidstack Player bundle for j-social
  if (app === "j-social") {
    syncVidstackVendor(srcDir);
  }
}

console.log(`Synced shared core, UI, fonts, flags, and Vidstack vendor into ${apps.length} extensions: ${apps.join(", ")}`);
