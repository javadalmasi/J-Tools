#!/usr/bin/env node
/**
 * Visual harness: serve each app's popup/options over http with a mocked
 * `browser` global, ready for agent-browser screenshots.
 *
 * Usage: node scripts/visual-harness.mjs   (serves until Ctrl+C)
 * Pages: http://127.0.0.1:8811/<app>/src/popup/index.html
 *        http://127.0.0.1:8811/<app>/src/options/index.html
 */
import { cpSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, extname, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HARNESS = "/tmp/jt-harness";
const PORT = 8811;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".gif": "image/gif",
  ".txt": "text/plain; charset=utf-8",
};

/* ------------------------------------------------------------- mock data */

const MOCKS = {
  "j-proxy": {
    settings: { lang: "fa", theme: "light", badge: true },
    proxy: {
      enabled: true, type: "socks", host: "127.0.0.1", port: 1080,
      hasAuth: true, proxyDNS: true, skipLocal: true,
      bypass: ["example.com", "internal.corp"],
      lastError: null,
    },
    host: "github.com",
    handlers: {
      "proxy:state": (s) => ({
        enabled: s.proxy.enabled, rawEnabled: s.proxy.enabled,
        configured: Boolean(s.proxy.host && s.proxy.port),
        type: s.proxy.type, host: s.proxy.host, port: s.proxy.port,
        hasAuth: s.proxy.hasAuth, proxyDNS: s.proxy.proxyDNS, skipLocal: s.proxy.skipLocal,
        bypass: [...s.proxy.bypass], lastError: s.proxy.lastError,
        settings: s.settings,
        siteHost: s.host, siteBypassed: s.proxy.bypass.includes(s.host), siteLocal: false,
      }),
      "proxy:enable": (s) => ((s.proxy.enabled = true), proxyPublic(s)),
      "proxy:disable": (s) => ((s.proxy.enabled = false), proxyPublic(s)),
      "proxy:set": (s, p) => (
        Array.isArray(p.bypass) ? (s.proxy.bypass = p.bypass) : null,
        Object.keys(p).forEach((k) => { if (k !== "bypass") s.proxy[k] = p[k]; }),
        proxyPublic(s)
      ),
      "proxy:clearError": (s) => ((s.proxy.lastError = null), proxyPublic(s)),
    },
  },
  "j-ads": {
    settings: { lang: "fa", theme: "light", enabled: true },
    adsState: { host: "varzesh3.com", enabled: true, allowed: false, ready: true, blockedOnPage: 27 },
    stats: { stats: { total: 48213 } },
    handlers: {
      "ads:state": (s) => ({ ...s.adsState }),
      "stats:get": (s) => JSON.parse(JSON.stringify(s.stats)),
      "ads:toggleSite": (s) => ((s.adsState.allowed = !s.adsState.allowed), { allowed: s.adsState.allowed }),
    },
  },
  "j-agent": {
    settings: { lang: "fa", theme: "light", badgeEnabled: true, jsOverride: true },
    host: "example.com",
    profiles: [
      { id: "chrome-win", name: "Chrome 130 — Windows", ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36" },
      { id: "ff-linux", name: "Firefox 133 — Linux", ua: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0" },
      { id: "safari-mac", name: "Safari 18 — macOS", ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15" },
    ],
    rules: [
      { host: "example.com", mode: "subdomains", uaProfileId: "chrome-win", enabled: true },
      { host: "digikala.com", mode: "exact", uaProfileId: "ff-linux", enabled: false },
      { host: "aparat.com", mode: "subdomains", uaProfileId: "safari-mac", enabled: true },
    ],
    handlers: {
      "agent:state": (s) => ({
        host: s.host,
        rule: s.rules.find((r) => r.host === s.host) || null,
        profiles: s.profiles,
        settings: s.settings,
      }),
      "agent:rules": (s) => JSON.parse(JSON.stringify(s.rules)),
      "agent:toggleRule": (s, p) => {
        const rule = s.rules.find((r) => r.host === p.host);
        if (rule) rule.enabled = !rule.enabled;
        return rule;
      },
      "agent:export": (s) => ({ rules: s.rules }),
    },
  },
  "j-font": {
    settings: { lang: "fa", theme: "light" },
    host: "example.com",
    fonts: [
      { id: "default", name: "پیش‌فرض مرورگر", source: "default" },
      { id: "vazirmatn", name: "وزیرمتن", source: "bundled", family: "Vazirmatn" },
      { id: "dastkhat", name: "دست‌خط", source: "bundled", family: "Dastkhat" },
    ],
    rules: [
      { host: "example.com", mode: "subdomains", fontId: "vazirmatn", weight: 400, digits: true, enabled: true },
      { host: "blogfa.com", mode: "exact", fontId: "dastkhat", weight: 700, digits: false, enabled: false },
    ],
    handlers: {
      "fonts:state": (s) => ({
        host: s.host,
        rule: s.rules.find((r) => r.host === s.host) || null,
        fonts: s.fonts,
        rules: s.rules,
        settings: s.settings,
      }),
      "fonts:customFonts": () => [],
      "fonts:toggleRule": (s, p) => {
        const rule = s.rules.find((r) => r.host === p.host);
        if (rule) rule.enabled = !rule.enabled;
        return rule;
      },
    },
  },
};

function proxyPublic(s) {
  return {
    enabled: s.proxy.enabled, rawEnabled: s.proxy.enabled,
    configured: Boolean(s.proxy.host && s.proxy.port),
    type: s.proxy.type, host: s.proxy.host, port: s.proxy.port,
    hasAuth: s.proxy.hasAuth, proxyDNS: s.proxy.proxyDNS, skipLocal: s.proxy.skipLocal,
    bypass: [...s.proxy.bypass], lastError: s.proxy.lastError,
    settings: s.settings,
  };
}

function mockScript(app) {
  const def = MOCKS[app];
  const handlers = {};
  for (const [type, fn] of Object.entries(def.handlers)) {
    handlers[type] = fn.toString();
  }
  const payload = {
    app,
    state: { ...def, handlers: undefined },
    handlers,
    proxyPublic: proxyPublic.toString(),
  };
  return `<script>
(function () {
  var APP = ${JSON.stringify(app)};
  var state = ${JSON.stringify(payload.state)};
  var handlers = ${JSON.stringify(handlers)};
  function proxyPublic(s) { return (${payload.proxyPublic})(s); }
  function route(type, payload) {
    if (type === "settings:get") return Object.assign({}, state.settings);
    if (type === "settings:set") { Object.assign(state.settings, payload || {}); return Object.assign({}, state.settings); }
    var fn = handlers[type];
    if (!fn) throw new Error("mock: no handler for " + type);
    return eval("(" + fn + ")")(state, payload || {});
  }
  window.browser = {
    runtime: {
      getURL: function (p) { return "/" + String(p).replace(/^\\/+/, ""); },
      openOptionsPage: function () {},
      sendMessage: async function (msg) {
        try {
          return { ok: true, data: route(msg && msg.type, msg && msg.payload) };
        } catch (err) {
          return { ok: false, error: { message: err.message } };
        }
      },
    },
    storage: { local: { get: async function () { return {}; }, set: async function () {} } },
  };
})();
</script>`;
}

/* --------------------------------------------------------------- assemble */

const APPS = Object.keys(MOCKS);

rmSync(HARNESS, { recursive: true, force: true });
mkdirSync(HARNESS, { recursive: true });

for (const app of APPS) {
  const dest = join(HARNESS, app);
  cpSync(join(ROOT, "apps", app, "src"), join(dest, "src"), { recursive: true });
  const inject = mockScript(app);
  for (const page of ["popup/index.html", "options/index.html"]) {
    const file = join(dest, "src", page);
    if (!existsSync(file)) continue;
    let html = readFileSync(file, "utf8");
    html = html.replace(/<script type="module" src=/, `${inject}\n    <script type="module" src=`);
    writeFileSync(file, html);
  }
}

/* ------------------------------------------------------------- static srv */

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const path = decodeURIComponent(url.pathname);
  const filePath = join(HARNESS, path);
  if (!filePath.startsWith(HARNESS) || !existsSync(filePath) || !readFileSync(filePath).length) {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found: " + path);
    return;
  }
  const isDir = !extname(filePath);
  const file = isDir ? join(filePath, "index.html") : filePath;
  if (!existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  const type = MIME[extname(file)] || "application/octet-stream";
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  res.end(readFileSync(file));
});

server.listen(PORT, () => {
  console.log(`harness ready on http://127.0.0.1:${PORT}`);
  for (const app of APPS) {
    console.log(`  /${app}/src/popup/index.html`);
    console.log(`  /${app}/src/options/index.html`);
  }
});
