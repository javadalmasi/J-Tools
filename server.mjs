/**
 * J Tools — Local Development Server & Interactive Firefox Extension Workbench.
 *
 * Serves:
 *  - `/`                         Interactive Firefox Extension Preview Workbench (all 7 extensions)
 *  - `/api/extensions`           Live metadata read from each `apps/<slug>/manifest.json` + `.xpi` build info
 *  - `/dist/*.xpi`               Built Firefox `.xpi` extension packages & SHA256SUMS
 *  - `/apps/:app/src/...`        Extension files; injects `/workbench/shim.js` ONLY when `?preview=1`
 *                                is requested on popup/options/studio HTML so the actual extension source
 *                                files remain 100% pure Firefox MV3.
 */

import fs from "node:fs";
import path from "node:path";
import express from "express";

const ROOT = process.cwd();
const PORT = Number(process.env.PORT || 3000);
const APPS_DIR = path.join(ROOT, "apps");
const DIST_DIR = path.join(ROOT, "dist");
const WORKBENCH_DIR = path.join(ROOT, "workbench");

const app = express();
app.disable("x-powered-by");

/** Read manifest metadata for all independent extensions under `apps/`. */
function loadExtensions() {
  if (!fs.existsSync(APPS_DIR)) return [];
  const entries = fs
    .readdirSync(APPS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const list = [];
  for (const slug of entries) {
    const manifestPath = path.join(APPS_DIR, slug, "manifest.json");
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      const version = m.version || "1.0.0";
      const svgRel = "src/assets/icons/icon.svg";
      const hasSvg = fs.existsSync(path.join(APPS_DIR, slug, svgRel));
      const iconRel = hasSvg
        ? svgRel
        : m.icons?.["96"] || m.icons?.["48"] || "src/assets/icons/icon-48.png";
      const popupRel = m.action?.default_popup || "src/popup/index.html";
      const optionsRel = m.options_ui?.page || "src/options/index.html";
      const studioRel = "src/studio/index.html";
      const hasStudio = fs.existsSync(path.join(APPS_DIR, slug, studioRel));
      const xpiFilename = `${slug}-${version}.xpi`;
      const hasXpi = fs.existsSync(path.join(DIST_DIR, xpiFilename));

      list.push({
        slug,
        id: m.browser_specific_settings?.gecko?.id || slug,
        name: m.name || slug,
        version,
        description: m.description || "",
        permissions: m.permissions || [],
        icon: `/apps/${slug}/${iconRel}`,
        popupUrl: `/apps/${slug}/${popupRel}?preview=1`,
        optionsUrl: `/apps/${slug}/${optionsRel}?preview=1`,
        studioUrl: hasStudio ? `/apps/${slug}/${studioRel}?preview=1` : null,
        xpiFilename: hasXpi ? xpiFilename : null,
        xpiUrl: hasXpi ? `/dist/${xpiFilename}` : null,
      });
    } catch (err) {
      console.error(`Failed to read manifest for ${slug}:`, err.message);
    }
  }
  return list;
}

app.get("/api/extensions", (_req, res) => {
  res.json({ extensions: loadExtensions() });
});

/**
 * Intercept extension popup/options/studio HTML when `?preview=1` is passed so the real
 * extension HTML, CSS, and JS modules execute inside the preview iframe with a
 * WebExtension `browser.*` shim injected before `<script type="module"...>`.
 */
app.get("/apps/:slug/src/:view(popup|options|studio)/index.html", (req, res, next) => {
  if (req.query.preview !== "1") return next();
  const slug = String(req.params.slug || "").replace(/[^a-z0-9-]/gi, "");
  const view = req.params.view;
  const htmlPath = path.join(APPS_DIR, slug, "src", view, "index.html");
  if (!fs.existsSync(htmlPath)) return res.status(404).send("Extension page not found");

  let html = fs.readFileSync(htmlPath, "utf8");
  const shimTag = `<script src="/workbench/shim.js?app=${encodeURIComponent(slug)}&view=${encodeURIComponent(view)}"></script>\n    `;
  if (html.includes('<script type="module"')) {
    html = html.replace('<script type="module"', shimTag + '<script type="module"');
  } else {
    html = html.replace("</body>", `${shimTag}</body>`);
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
});

app.use(
  "/dist",
  express.static(DIST_DIR, {
    etag: false,
    maxAge: 0,
    setHeaders(res, filePath) {
      if (filePath.endsWith(".xpi")) {
        res.setHeader("Content-Type", "application/x-xpinstall");
        res.setHeader("Content-Disposition", `attachment; filename="${path.basename(filePath)}"`);
      }
    },
  }),
);
app.use("/workbench", express.static(WORKBENCH_DIR, { etag: false, maxAge: 0 }));
app.use("/apps", express.static(APPS_DIR, { etag: false, maxAge: 0 }));
app.use("/_assets", express.static(path.join(ROOT, "_assets")));
app.use("/_shared", express.static(path.join(ROOT, "_shared")));

app.get("/", (_req, res) => {
  res.sendFile(path.join(WORKBENCH_DIR, "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`J Tools Firefox Extension Workbench running on http://localhost:${PORT}`);
});
