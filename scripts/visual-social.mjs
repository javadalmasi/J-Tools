#!/usr/bin/env node
/**
 * J Social Player visual harness — screenshots of every extension surface
 * (watch page fa/en × light/dark, real Aparat read, search, popup, options).
 * YouTube data comes from the local mock (Anubis challenges make live
 * instances unreliable from a datacenter IP); the Aparat page is a REAL
 * read against aparat.com.
 */
import http from "node:http";
import { readFileSync, existsSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve, join, dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PROFILE = "/tmp/jsocial-visual-profile";
const FIREFOX = process.env.JT_FIREFOX || "/tmp/firefox/firefox";
const GECKODRIVER = process.env.JT_GECKODRIVER || "/tmp/geckodriver";
const PORT = Number(process.env.JT_PORT || 4471);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = "/tmp/render";
const ADDON_ID = "jsocial@jtools.local";

function xpiPath() {
  const version = JSON.parse(readFileSync(join(ROOT, "apps/j-social/manifest.json"), "utf8")).version;
  return join(ROOT, "dist", `j-social-${version}.xpi`);
}

/* --------------------------------------------------------- pretty posters */

async function poster(label, seed) {
  const hue = (seed * 47) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${hue},65%,45%)"/>
      <stop offset="1" stop-color="hsl(${(hue + 40) % 360},70%,25%)"/>
    </linearGradient></defs>
    <rect width="640" height="360" fill="url(#g)"/>
    <circle cx="320" cy="180" r="58" fill="rgba(255,255,255,0.16)"/>
    <path d="M303 152l52 28-52 28z" fill="#ffffff"/>
    <text x="320" y="325" font-family="DejaVu Sans" font-size="26" font-weight="700" fill="#ffffff" text-anchor="middle" opacity="0.92">${label}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}

async function avatar(seed) {
  const hue = (seed * 89) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120">
    <circle cx="60" cy="60" r="60" fill="hsl(${hue},55%,42%)"/>
    <circle cx="60" cy="47" r="20" fill="rgba(255,255,255,0.9)"/>
    <path d="M28 104a32 26 0 0 1 64 0z" fill="rgba(255,255,255,0.9)"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

/* ------------------------------------------------------------- mock instance */

const SAMPLE_MEDIA = readFileSync(join(ROOT, "tests/fixtures/sample-360p.webm"));

const API_VIDEO = {
  videoId: "dQw4w9WgXcQ",
  title: "آموزش کامل روش Topsis تاپسیس — تصمیم‌گیری چندمعیاره",
  descriptionHtml: "<p>در این ویدیو آموزش فارسی روش Topsis را از صفر تا صد می‌بینیم: ساخت ماتریس تصمیم، نرمال‌سازی برداری، وزن‌دهی و محاسبه نزدیکی نسبی.</p><p>فایل‌های تمرین در توضیحات قرار داده شده است.</p>",
  viewCount: 154320,
  likeCount: 4210,
  lengthSeconds: 1123,
  published: 1700000000,
  publishedText: "2 years ago",
  liveNow: false,
  videoThumbnails: [
    { id: "maxresdefault", url: "/vi/dQw4w9WgXcQ/maxres.jpg" },
    { id: "hqdefault", url: "/vi/dQw4w9WgXcQ/hq.jpg" },
  ],
  keywords: ["Topsis", "تصمیم‌گیری چندمعیاره", "MCDM", "تحقیق در عملیات"],
  genre: "Education",
  commentCount: 187,
  author: "خانه matlabhome",
  authorId: "UCcJQP1wGpbM13Ta4aO-dlJA",
  authorThumbnail: "/gavatar.jpg",
  subCountText: "128 هزار مشترک",
  formatStreams: [
    { itag: "43", url: "/videoplayback?id=dQw4w9WgXcQ&itag=43", type: "video/webm", qualityLabel: "360p", resolution: "360p" },
  ],
  relatedVideos: [1, 2, 3, 4, 5, 6].map((n) => ({

    videoId: `rel${n.toString().padStart(10, "0")}`,
    title: ["آموزش فارسی روش Permutation جایگشتی", "آموزش روش AHP با مثال کاربردی", "معیارهای تصمیم‌گیری چندمعیاره MCDM", "ویژور VIKOR و مقایسه با Topsis", "نرمال‌سازی برداری در TOPSIS", "مقایسه روش‌های SAW و TOPSIS"][n - 1],
    videoThumbnails: [{ id: "hqdefault", url: `/vi/rel${n}/hq.jpg` }],
    lengthSeconds: [900, 1520, 640, 2210, 480, 1100][n - 1],
    viewCount: [86400, 124000, 31800, 9600, 5400, 69300][n - 1],
    author: "خانه matlabhome",
    authorId: "UCcJQP1wGpbM13Ta4aO-dlJA",
    publishedText: ["3 years ago", "1 year ago", "2 years ago", "7 months ago", "4 months ago", "11 months ago"][n - 1],
  })),
};

const INV_FIXTURE = readFileSync(join(ROOT, "tests/fixtures/invidious-watch.html"), "utf8");

function startServer(assetMap) {
  const server = http.createServer((req, res) => {
    const url = req.url || "/";
    const send = (status, type, body) => {
      res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
      res.end(body);
    };
    if (url.startsWith("/api/v1/stats")) return send(200, "application/json", JSON.stringify({ software: { name: "invidious", version: "1.0" } }));
    if (url.startsWith("/api/v1/trending")) return send(200, "application/json", JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
      videoId: `trend${n.toString().padStart(7, "0")}AA`,
      title: ["آموزش تحقیق در عملیات با مثال واقعی", "معیارهای تصمیم‌گیری چندمعیاره MCDM", "آموزش روش AHP با مثال کاربردی", "ویژور VIKOR و مقایسه با Topsis", "نرمال‌سازی برداری در TOPSIS", "مقایسه روش‌های SAW و TOPSIS", "مدل‌سازی ریاضی در تصمیم‌گیری", "کاربرد تحقیق در عملیات در صنعت"][n - 1],
      videoThumbnails: [{ id: "hqdefault", url: `/vi/trend${n}/hq.jpg` }],
      lengthSeconds: 500 + n * 210,
      viewCount: 12000 * n,
      author: "خانه matlabhome",
      authorId: "UCcJQP1wGpbM13Ta4aO-dlJA",
      publishedText: "2 weeks ago",
    }))));
    if (url.startsWith("/videoplayback")) return send(200, "video/webm", SAMPLE_MEDIA);
    if (url.startsWith("/api/v1/videos/dQw4w9WgXcQ")) return send(200, "application/json", JSON.stringify(API_VIDEO));
    if (url.startsWith("/api/v1/videos/")) return send(200, "application/json", JSON.stringify({ error: "unavailable" }));
    if (url.startsWith("/api/v1/search")) {
      const q = new URL(url, "http://x").searchParams.get("q") || "";
      return send(200, "application/json", JSON.stringify([1, 2, 3, 4].map((n) => ({
        videoId: `srch${n.toString().padStart(10, "0")}`,
        title: `نتیجه‌ی ${n} برای «${q}» — آموزش تحقیق در عملیات`,
        description: "خلاصه‌ی نتیجه برای این عبارت در محتوای یوتیوب.",
        videoThumbnails: [{ id: "hqdefault", url: `/vi/srch${n}/hq.jpg` }],
        lengthSeconds: 700 + n * 130,
        viewCount: 1200 * n,
        author: "خانه matlabhome",
        authorId: "UCcJQP1wGpbM13Ta4aO-dlJA",
        publishedText: "1 year ago",
      }))));
    }
    if (url.startsWith("/watch")) return send(200, "text/html; charset=utf-8", INV_FIXTURE);
    if (url.startsWith("/embed/")) return send(200, "text/html; charset=utf-8", `<!doctype html><html><body style="margin:0;background:#000"><div style="display:grid;place-items:center;height:100vh;color:#fff;font-family:sans-serif"><div style="text-align:center"><div style="font-size:44px">▶</div><div>J Social Player — embed از سرویس Invidious</div></div></div></body></html>`);
    const asset = assetMap[url.split("?")[0]];
    if (asset) return send(200, asset.type, asset.body);
    return send(200, "text/html; charset=utf-8", "<!doctype html><html><body>ok</body></html>");
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r({ server, port: server.address().port })));
}

/* ------------------------------------------------------------- webdriver */

class Driver {
  constructor(id) { this.id = id; }
  async cmd(method, path, body) {
    const res = await fetch(`${BASE}${path}`, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.value?.message || `WebDriver ${method} ${path} -> ${res.status}`);
    return json.value;
  }
  async execute(script, args = []) {
    const wrapped = `const done = arguments[arguments.length - 1];
      const args = Array.from(arguments).slice(0, -1);
      Promise.resolve((async () => { ${script} })())
        .then(value => done({ ok: true, value }))
        .catch(err => done({ ok: false, error: String(err && err.message || err) }));`;
    const value = await this.cmd("POST", `/session/${this.id}/execute/async`, { script: wrapped, args });
    if (value?.ok === false) throw new Error(value.error);
    return value?.value;
  }
  async get(url) { return this.cmd("POST", `/session/${this.id}/url`, { url }); }
  async handles() { return this.cmd("GET", `/session/${this.id}/window/handles`); }
  async switchWindow(handle) { return this.cmd("POST", `/session/${this.id}/window`, { handle }); }
  async context(context) { return this.cmd("POST", `/session/${this.id}/moz/context`, { context }); }
  async setSize(w, h) { return this.cmd("POST", `/session/${this.id}/window/rect`, { width: w, height: h }); }
  async openTab(url) {
    const before = await this.handles();
    await this.context("chrome");
    await this.cmd("POST", `/session/${this.id}/execute/sync`, {
      script: `const win = Services.wm.getMostRecentWindow("navigator:browser");
        const tab = win.gBrowser.addTab(${JSON.stringify(url)}, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
        win.gBrowser.selectedTab = tab; return true;`,
      args: [],
    });
    await this.context("content");
    let handles = before;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      handles = await this.handles();
      if (handles.length > before.length) break;
    }
    const fresh = handles.find((h) => !before.includes(h));
    await this.switchWindow(fresh);
    return fresh;
  }
  async screenshot(file) {
    const value = await this.cmd("GET", `/session/${this.id}/screenshot`);
    writeFileSync(file, Buffer.from(value, "base64"));
    console.log("shot:", file);
  }
  async quit() { try { await this.cmd("DELETE", `/session/${this.id}`); } catch { /* */ } }
}

async function waitForPort() {
  for (let i = 0; i < 150; i++) {
    try { const res = await fetch(`${BASE}/status`); if (res.ok) return; } catch { /* */ }
    await sleep(200);
  }
  throw new Error("geckodriver did not start");
}

/** Nudge subresource loads + wait for the page to settle visually. */
async function settle(driver, { images = true, ms = 2600 } = {}) {
  await driver.execute(`
    if (${images}) document.querySelectorAll("img").forEach((i) => { if (!i.complete) i.src = i.src; });
    return true;
  `).catch(() => {});
  await sleep(ms);
}

/* ------------------------------------------------------------------ main */

async function main() {
  mkdirSync(OUT, { recursive: true });

  const assetMap = {
    "/gavatar.jpg": { type: "image/jpeg", body: await avatar(7) },
  };
  const posterIds = ["dQw4w9WgXcQ", "rel1", "rel2", "rel3", "rel4", "rel5", "rel6", "srch1", "srch2", "srch3", "srch4", "trend1", "trend2", "trend3", "trend4", "trend5", "trend6", "trend7", "trend8"];
  for (let i = 0; i < posterIds.length; i++) {
    for (const kind of ["maxres", "hq"]) {
      assetMap[`/vi/${posterIds[i]}/${kind}.jpg`] = { type: "image/jpeg", body: await poster(posterIds[i].slice(0, 6), i + 1) };
    }
  }

  const { server, port } = await startServer(assetMap);
  const local = `http://127.0.0.1:${port}`;
  console.log("mock instance:", local);

  rmSync(PROFILE, { recursive: true, force: true });
  mkdirSync(PROFILE, { recursive: true });
  writeFileSync(join(PROFILE, "user.js"), `user_pref("xpinstall.signatures.required", false);
user_pref("extensions.autoDisableScopes", 0);
user_pref("extensions.enabledScopes", 15);
`);

  const gd = spawn(GECKODRIVER, ["--port", String(PORT)], { stdio: "ignore", env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" } });
  await waitForPort();
  const res = await fetch(`${BASE}/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      capabilities: { alwaysMatch: { browserName: "firefox", "moz:firefoxOptions": { binary: FIREFOX, args: ["-headless", "-no-remote", "-remote-allow-system-access", "-profile", PROFILE], prefs: { "xpinstall.signatures.required": false } } } },
    }),
  });
  const jjson = await res.json();
  const driver = new Driver(jjson.value.sessionId);
  let uuid = null;

  try {
    await driver.cmd("POST", `/session/${driver.id}/moz/addon/install`, { path: xpiPath(), temporary: true });
    for (let i = 0; i < 120; i++) {
      try {
        const prefs = readFileSync(`${PROFILE}/prefs.js`, "utf8");
        const m = /user_pref\("extensions\.webextensions\.uuids", "(.*)"\);/.exec(prefs);
        if (m) { uuid = JSON.parse(JSON.parse(`"${m[1]}"`))[ADDON_ID]; if (uuid) break; }
      } catch { /* */ }
      await sleep(250);
    }
    if (!uuid) throw new Error("uuid not found");
    const ext = `moz-extension://${uuid}`;
    console.log("uuid:", uuid);

    await driver.setSize(1380, 900);
    const hub = await driver.openTab(`${ext}/src/popup/index.html`);
    await sleep(500);
    await driver.execute(`
      const send = (type, payload) => browser.runtime.sendMessage({ type, payload }).then(r => { if (!r.ok) throw new Error(r.error.message); return r.data; });
      return send("settings:set", ${JSON.stringify({
        enabled: true, lang: "fa", theme: "light", redirectYouTube: true, redirectAparat: true,
        instanceMode: "manual", manualInstance: local, customInstances: [local], autoplay: false, requestTimeout: 5000,
        playerMode: "native",
        sources: { youtube: true, aparat: false, namasha: false, tamasha: false, jabeh: false, ifilo: false, cafevdo: false, varzesh3: false },
      })});
    `);

    /* 1. watch page — fa / light */
    await driver.openTab(`${ext}/src/view/watch.html?src=youtube&id=dQw4w9WgXcQ&t=90`);
    await driver.execute(`return !!document.querySelector(".vp-title")`).catch(() => {});
    for (let i = 0; i < 40; i++) {
      const ok = await driver.execute(`return !!document.querySelector(".vp-title")`).catch(() => false);
      if (ok) break;
      await sleep(300);
    }
    await driver.execute(`const ui = document.querySelector(".vp-player-ui"); if (ui) ui.style.opacity = 1; window.scrollTo(0, 0); return true;`).catch(() => {});
    await settle(driver);
    await driver.screenshot(`${OUT}/social-1-watch-fa-light.png`);

    /* 2. watch page — en / dark */
    await driver.execute(`
      const send = (type, payload) => browser.runtime.sendMessage({ type, payload }).then(r => { if (!r.ok) throw new Error(r.error.message); return r.data; });
      return send("settings:set", ${JSON.stringify({ lang: "en", theme: "dark" })});
    `);
    await driver.get(`${ext}/src/view/watch.html?src=youtube&id=dQw4w9WgXcQ&t=90`);
    await settle(driver);
    await driver.screenshot(`${OUT}/social-2-watch-en-dark.png`);

    /* 3. description expanded (fa light again) */
    await driver.execute(`
      const send = (type, payload) => browser.runtime.sendMessage({ type, payload }).then(r => { if (!r.ok) throw new Error(r.error.message); return r.data; });
      return send("settings:set", ${JSON.stringify({ lang: "fa", theme: "light" })});
    `);
    await driver.get(`${ext}/src/view/watch.html?src=youtube&id=dQw4w9WgXcQ`);
    for (let i = 0; i < 40; i++) {
      const ok = await driver.execute(`return !!document.querySelector(".vp-title")`).catch(() => false);
      if (ok) break;
      await sleep(300);
    }
    await driver.execute(`document.querySelector(".vp-desc-toggle")?.click(); window.scrollTo(0, 420); return true;`).catch(() => {});
    await settle(driver);
    await driver.screenshot(`${OUT}/social-3-watch-desc-fa.png`);

    /* 4. real Aparat page */
    await driver.openTab(`${ext}/src/view/watch.html?src=aparat&id=buj3q39`);
    for (let i = 0; i < 60; i++) {
      const ok = await driver.execute(`return !!document.querySelector(".vp-title")`).catch(() => false);
      if (ok) break;
      await sleep(400);
    }
    await settle(driver, { ms: 3200 });
    await driver.screenshot(`${OUT}/social-4-aparat-real.png`);

    /* 5. search page */
    await driver.openTab(`${ext}/src/view/search.html?q=تحقیق در عملیات`);
    for (let i = 0; i < 40; i++) {
      const ok = await driver.execute(`return document.querySelectorAll(".vp-result").length > 0`).catch(() => false);
      if (ok) break;
      await sleep(300);
    }
    await settle(driver);
    await driver.screenshot(`${OUT}/social-5-search-fa.png`);

    /* 5b. home page (feed + placeholders) */
    await driver.get(`${ext}/src/view/watch.html`);
    await sleep(700);
    await driver.screenshot(`${OUT}/social-5b-home-skeleton.png`).catch(() => {});
    for (let i = 0; i < 50; i++) {
      const ok = await driver.execute(`return document.querySelectorAll(".vp-home-section .vp-grid-card:not(.vp-grid-skel)").length > 0`).catch(() => false);
      if (ok) break;
      await sleep(300);
    }
    await settle(driver);
    await driver.screenshot(`${OUT}/social-5c-home-fa.png`);

    /* 5d. library page */
    await driver.get(`${ext}/src/view/watch.html?src=youtube&id=dQw4w9WgXcQ`);
    for (let i = 0; i < 40; i++) {
      const ok = await driver.execute(`return !!document.querySelector(".vp-title")`).catch(() => false);
      if (ok) break;
      await sleep(300);
    }
    await driver.execute(`
      const send = (type, payload) => browser.runtime.sendMessage({ type, payload }).then(r => r.data);
      const item = { src: "youtube", id: "dQw4w9WgXcQ", title: "آموزش کامل روش Topsis تاپسیس — تصمیم‌گیری چندمعیاره", poster: local + "/vi/dQw4w9WgXcQ/maxres.jpg", duration: 1123, author: { name: "خانه matlabhome" } };
      await send("social:favToggle", { item });
      const pl = await send("social:plCreate", { name: "دوره‌ی تحقیق در عملیات" });
      await send("social:plAdd", { id: pl.id, item });
      return true;
    `).catch(() => {});
    await driver.get(`${ext}/src/view/library.html`);
    await sleep(1200);
    await settle(driver, { images: true, ms: 1500 });
    await driver.screenshot(`${OUT}/social-5d-library.png`);

    /* 5e. search skeleton (placeholders must mirror the result rows) */
    await driver.get(`${ext}/src/view/search.html?q=تحقیق در عملیات`);
    await sleep(700);
    await driver.screenshot(`${OUT}/social-5e-search-skeleton.png`).catch(() => {});

    /* 6. popup (narrow window) */
    await driver.setSize(400, 760);
    await driver.switchWindow(hub).catch(() => {});
    await driver.get(`${ext}/src/popup/index.html`);
    await sleep(1400);
    await driver.screenshot(`${OUT}/social-6-popup.png`);

    /* 7. options (instances tab) */
    await driver.setSize(1240, 860);
    await driver.openTab(`${ext}/src/options/index.html`);
    await sleep(900);
    await driver.execute(`[...document.querySelectorAll("#nav .nav-item")].find(b => b.textContent.includes("Invidious") || b.textContent.includes("سرویس"))?.click(); return true;`).catch(() => {});
    await sleep(1200);
    await driver.screenshot(`${OUT}/social-7-options-instances.png`);

    /* 8. options — sources tab */
    await driver.execute(`[...document.querySelectorAll("#nav .nav-item")].find(b => b.textContent.includes("منابع") || b.textContent.includes("sources"))?.click(); return true;`).catch(() => {});
    await sleep(1000);
    await driver.screenshot(`${OUT}/social-8-options-sources.png`);

    /* 9. options — player tab */
    await driver.execute(`[...document.querySelectorAll("#nav .nav-item")].find(b => b.textContent.includes("پخش") || b.textContent.includes("Playback"))?.click(); return true;`).catch(() => {});
    await sleep(1000);
    await driver.screenshot(`${OUT}/social-9-options-player.png`);
  } finally {
    await driver.quit();
    try { server.close(); } catch { /* */ }
    try { gd.kill(); } catch { /* */ }
  }
  console.log("visuals done →", OUT);
}

main().catch((err) => { console.error("visual crashed:", err); process.exit(1); });
