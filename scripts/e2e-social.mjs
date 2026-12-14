#!/usr/bin/env node
/**
 * J Social Player E2E — installs the extension in a real Firefox and drives
 * it through geckodriver. YouTube data comes from two local mock Invidious
 * instances (deterministic; one of them fails selected videos to prove the
 * automatic backend failover); Aparat/Namasha/Tamasha/CafeVDo/Varzesh3 are
 * exercised against the real services (verified reachable without cookies).
 * Redirects are proven by navigating real site URLs and asserting the tab
 * lands on the extension page. The own Shaka player is proven by playing a
 * local sample MP4 served from the mock instance.
 *
 * Prerequisites: /tmp/firefox/firefox, /tmp/geckodriver (run-e2e.sh style).
 */
import http from "node:http";
import { readFileSync, existsSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve, join, dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PROFILE = process.env.JT_PROFILE || "/tmp/jsocial-profile";
const FIREFOX = process.env.JT_FIREFOX || "/tmp/firefox/firefox";
const GECKODRIVER = process.env.JT_GECKODRIVER || "/tmp/geckodriver";
const PORT = Number(process.env.JT_PORT || 4455);
const BASE = `http://127.0.0.1:${PORT}`;
const ADDON_ID = "jsocial@jtools.local";

function xpiPath() {
  const version = JSON.parse(readFileSync(join(ROOT, "apps/j-social/manifest.json"), "utf8")).version;
  return join(ROOT, "dist", `j-social-${version}.xpi`);
}

/* ------------------------------------------------------------- mock instances */

const PNG1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const SAMPLE_MEDIA = readFileSync(join(ROOT, "tests/fixtures/sample-360p.webm"));

const hits = [];
function logHit(path) {
  hits.push({ path, at: Date.now() });
}
function saw(prefix) {
  return hits.some((h) => h.path.startsWith(prefix));
}

const API_VIDEO = {
  videoId: "dQw4w9WgXcQ",
  title: "J Tools E2E Test Video",
  descriptionHtml: "<p>e2e description</p>",
  description: "e2e description",
  viewCount: 154000,
  likeCount: 2100,
  lengthSeconds: 264,
  published: 1700000000,
  publishedText: "3 years ago",
  liveNow: false,
  videoThumbnails: [
    { id: "maxresdefault", url: "/vi/dQw4w9WgXcQ/maxres.jpg" },
    { id: "hqdefault", url: "/vi/dQw4w9WgXcQ/hq.jpg" },
  ],
  keywords: ["e2e", "jtools"],
  genre: "Education",
  commentCount: 42,
  author: "J Tools Channel",
  authorId: "UCe2etestchannel0001",
  authorThumbnail: "/gavatar.jpg",
  subCountText: "1.2K subs",
  formatStreams: [
    { itag: "18", url: "/videoplayback?id=dQw4w9WgXcQ&itag=18", type: "video/mp4", qualityLabel: "360p", resolution: "360p" },
  ],
  relatedVideos: [
    { videoId: "r1AAAAAAAAA", title: "Related One", videoThumbnails: [{ id: "hqdefault", url: "/vi/r1AAAAAAAAA/hq.jpg" }], lengthSeconds: 90, viewCount: 1200, author: "J Tools Channel", authorId: "UCe2etestchannel0001", publishedText: "2 years ago" },
    { videoId: "r2BBBBBBBBB", title: "Related Two", videoThumbnails: [{ id: "hqdefault", url: "/vi/r2BBBBBBBBB/hq.jpg" }], lengthSeconds: 61, viewCount: 999, author: "J Tools Channel", authorId: "UCe2etestchannel0001", publishedText: "1 year ago" },
    { videoId: "r3CCCCCCCCC", title: "Related Three", videoThumbnails: [{ id: "hqdefault", url: "/vi/r3CCCCCCCCC/hq.jpg" }], lengthSeconds: 3723, viewCount: 25, author: "J Tools Channel", authorId: "UCe2etestchannel0001", publishedText: "3 months ago" },
  ],
};

const INV_FIXTURE = readFileSync(join(ROOT, "tests/fixtures/invidious-watch.html"), "utf8");

/**
 * One mock Invidious. `failIds` — videos that always answer with a
 * challenge, simulating a broken backend so the pool must fail over to
 * another backend. `serveIds` — videos this instance answers with a full
 * API payload (used to prove the failover lands on the backup).
 */
function makeServer({ failIds = [], serveIds = {} }) {
  const server = http.createServer((req, res) => {
    const url = req.url || "/";
    logHit(url);
    const send = (status, type, body, headers = {}) => {
      res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...headers });
      res.end(body);
    };

    if (url.startsWith("/api/v1/stats")) {
      return send(200, "application/json", JSON.stringify({ software: { name: "invidious", version: "1.0" }, usage: { users: { total: 12 } } }));
    }
    const vid = /\/api\/v1\/videos\/([A-Za-z0-9_-]+)/.exec(url)?.[1] || /\/watch\?v=([A-Za-z0-9_-]+)/.exec(url)?.[1];
    if (vid && failIds.includes(vid)) {
      // anti-bot challenge on both the API and the watch page
      return send(403, "text/html; charset=utf-8", "<html><head><title>Checking you are not a bot</title></head><body>challenge</body></html>");
    }
    if (vid && serveIds[vid]) {
      return send(200, "application/json", JSON.stringify(serveIds[vid]));
    }
    if (url.startsWith("/api/v1/videos/dQw4w9WgXcQ")) {
      return send(200, "application/json", JSON.stringify(API_VIDEO));
    }
    if (url.startsWith("/api/v1/videos/") && vid === "fOO_E9q9uNs") {
      // API blocked (anti-bot) — but the watch page itself works.
      return send(403, "text/html", "<html><head><title>Just a moment...</title></head><body>challenge</body></html>");
    }
    if (url.startsWith("/api/v1/videos/ZZunknownZZ")) {
      return send(404, "application/json", JSON.stringify({ error: "Not found" }));
    }
    if (url.startsWith("/api/v1/videos/")) {
      return send(200, "application/json", JSON.stringify({ error: "This video is unavailable" }));
    }
    if (url.startsWith("/api/v1/search")) {
      const q = new URL(url, "http://x").searchParams.get("q") || "";
      return send(200, "application/json", JSON.stringify([
        { videoId: "s1AAAAAAAAA", title: `Result for ${q} — one`, description: "first result", videoThumbnails: [{ id: "hqdefault", url: "/vi/s1AAAAAAAAA/hq.jpg" }], lengthSeconds: 100, viewCount: 5, author: "J Tools Channel", authorId: "UCe2etestchannel0001", publishedText: "1 month ago" },
        { videoId: "s2BBBBBBBBB", title: `Result for ${q} — two`, description: "second result", videoThumbnails: [{ id: "hqdefault", url: "/vi/s2BBBBBBBBB/hq.jpg" }], lengthSeconds: 200, viewCount: 6, author: "J Tools Channel", authorId: "UCe2etestchannel0001", publishedText: "2 months ago" },
      ]));
    }
    if (url.startsWith("/api/v1/trending")) {
      return send(200, "application/json", JSON.stringify([
        { videoId: "t1AAAAAAAAA", title: "Trending One فوتبال", videoThumbnails: [{ id: "hqdefault", url: "/vi/t1AAAAAAAAA/hq.jpg" }], lengthSeconds: 101, viewCount: 5000, author: "J Tools Channel", authorId: "UCe2etestchannel0001", publishedText: "1 day ago" },
        { videoId: "t2BBBBBBBBB", title: "Trending Two", videoThumbnails: [{ id: "hqdefault", url: "/vi/t2BBBBBBBBB/hq.jpg" }], lengthSeconds: 202, viewCount: 6000, author: "J Tools Channel", authorId: "UCe2etestchannel0001", publishedText: "2 days ago" },
      ]));
    }
    if (url.startsWith("/videoplayback")) {
      return send(200, "video/webm", SAMPLE_MEDIA);
    }
    if (url.startsWith("/watch")) {
      if (url.includes("ZZunknownZZ")) {
        return send(404, "text/html; charset=utf-8", "<html><body>gone</body></html>");
      }
      return send(200, "text/html; charset=utf-8", INV_FIXTURE);
    }
    if (url.startsWith("/embed/")) {
      return send(200, "text/html; charset=utf-8", `<!doctype html><html><body><h1 id="embed-marker">LOCAL EMBED OK</h1></body></html>`);
    }
    if (url.startsWith("/vi/") || url.startsWith("/gavatar") || url.startsWith("/profile")) {
      return send(200, "image/png", PNG1PX);
    }
    if (url.startsWith("/channel/")) {
      return send(200, "text/html; charset=utf-8", `<!doctype html><html><body><h1>channel page</h1></body></html>`);
    }
    return send(200, "text/html; charset=utf-8", `<!doctype html><html><body><h1>ok</h1></body></html>`);
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r({ server, port: server.address().port })));
}

/* ------------------------------------------------------------- webdriver */

async function waitForPort() {
  for (let i = 0; i < 150; i++) {
    try {
      const res = await fetch(`${BASE}/status`);
      if (res.ok) return;
    } catch { /* retry */ }
    await sleep(200);
  }
  throw new Error("geckodriver did not start");
}

class Driver {
  constructor(sessionId) { this.id = sessionId; }

  async cmd(method, path, body) {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.value?.message || `WebDriver ${method} ${path} -> HTTP ${res.status}`);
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
  async currentUrl() { return this.cmd("GET", `/session/${this.id}/url`); }
  async handles() { return this.cmd("GET", `/session/${this.id}/window/handles`); }
  async switchWindow(handle) { return this.cmd("POST", `/session/${this.id}/window`, { handle }); }
  async context(context) { return this.cmd("POST", `/session/${this.id}/moz/context`, { context }); }

  async openExtensionPage(url) {
    const before = await this.handles();
    await this.context("chrome");
    await this.cmd("POST", `/session/${this.id}/execute/sync`, {
      script: `const win = Services.wm.getMostRecentWindow("navigator:browser");
        const tab = win.gBrowser.addTab(${JSON.stringify(url)}, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
        win.gBrowser.selectedTab = tab;
        return true;`,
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
    if (!fresh) throw new Error("extension tab did not open: " + url);
    await this.switchWindow(fresh);
    return fresh;
  }

  async quit() {
    try { await this.cmd("DELETE", `/session/${this.id}`); } catch { /* ignore */ }
  }
}

async function createSession() {
  const res = await fetch(`${BASE}/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      capabilities: {
        alwaysMatch: {
          browserName: "firefox",
          "moz:firefoxOptions": {
            binary: FIREFOX,
            args: ["-headless", "-no-remote", "-remote-allow-system-access", "-profile", PROFILE],
            prefs: { "xpinstall.signatures.required": false },
          },
        },
      },
    }),
  });
  const json = await res.json();
  if (!res.ok || json.value?.error) throw new Error("Session failed: " + (json.value?.message || res.status));
  return new Driver(json.value.sessionId);
}

/* ------------------------------------------------------------------ checks */

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, ok: !!condition, detail });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

let extHandle = null;
async function sendFromPage(driver, message) {
  if (extHandle) {
    try { await driver.switchWindow(extHandle); } catch { /* closed */ }
  }
  const envelope = await driver.execute(`
    const response = await browser.runtime.sendMessage(${JSON.stringify(message)});
    return response;
  `);
  if (envelope && envelope.ok === false) {
    throw new Error(envelope.error?.message || "message failed: " + message.type);
  }
  return envelope?.data;
}

function extensionUUID(callback) {
  const prefs = readFileSync(`${PROFILE}/prefs.js`, "utf8");
  const match = /user_pref\("extensions\.webextensions\.uuids", "(.*)"\);/.exec(prefs);
  if (!match) return callback(null);
  try {
    const map = JSON.parse(JSON.parse(`"${match[1]}"`));
    callback(map[ADDON_ID] || null);
  } catch {
    callback(null);
  }
}

async function pollUUID(seconds = 30) {
  for (let i = 0; i < seconds * 4; i++) {
    let uuid = null;
    try { extensionUUID((u) => (uuid = u)); } catch { uuid = null; }
    if (uuid) return uuid;
    await sleep(250);
  }
  throw new Error("extension UUID not found in prefs.js");
}

async function waitFor(driver, predicateScript, { tries = 60, gap = 300 } = {}) {
  for (let i = 0; i < tries; i++) {
    const ok = await driver.execute(predicateScript);
    if (ok) return true;
    await sleep(gap);
  }
  return false;
}

/* ------------------------------------------------------------------ main */

async function main() {
  if (!existsSync(FIREFOX)) throw new Error("missing " + FIREFOX);
  if (!existsSync(GECKODRIVER)) throw new Error("missing " + GECKODRIVER);
  if (!existsSync(xpiPath())) throw new Error("build first: " + xpiPath());

  const FAIL_ID = "failoverVid";
  const primary = await makeServer({ failIds: [FAIL_ID] });
  const backup = await makeServer({
    serveIds: {
      [FAIL_ID]: { ...API_VIDEO, videoId: FAIL_ID, title: "Served By The Backup Backend" },
    },
  });
  const local = `http://127.0.0.1:${primary.port}`;
  const localBackup = `http://127.0.0.1:${backup.port}`;
  console.log("mock primary:", local, "| mock backup:", localBackup);

  // Fresh profile per run: storage.local (page cache) and HTTP cache must
  // not leak payloads built against a previous run's mock-instance port.
  rmSync(PROFILE, { recursive: true, force: true });
  mkdirSync(PROFILE, { recursive: true });
  writeFileSync(join(PROFILE, "user.js"), `user_pref("xpinstall.signatures.required", false);
user_pref("extensions.autoDisableScopes", 0);
user_pref("extensions.enabledScopes", 15);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
`);
  for (const lock of ["lock", ".parentlock", "parent.lock"]) rmSync(`${PROFILE}/${lock}`, { force: true });

  const gd = spawn(GECKODRIVER, ["--port", String(PORT)], {
    stdio: "ignore",
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
  });
  gd.on("exit", (code) => { if (code) console.error("geckodriver exited", code); });
  const stop = async () => {
    try { primary.server.close(); } catch { /* */ }
    try { backup.server.close(); } catch { /* */ }
    try { gd.kill(); } catch { /* */ }
  };

  await waitForPort();
  const driver = await createSession();

  try {
    const addonId = await driver.cmd("POST", `/session/${driver.id}/moz/addon/install`, { path: xpiPath(), temporary: true });
    check("extension installed", addonId === ADDON_ID, String(addonId));
    const uuid = await pollUUID();
    const ext = `moz-extension://${uuid}`;
    console.log("uuid:", uuid);

    /* -------------------------------------------- configure via popup page */
    extHandle = await driver.openExtensionPage(`${ext}/src/popup/index.html`);
    await sleep(600);
    await sendFromPage(driver, {
      type: "settings:set",
      payload: {
        enabled: true,
        lang: "fa",
        theme: "light",
        redirectYouTube: true,
        redirectAparat: true,
        keepTime: true,
        autoplay: false,
        instanceMode: "manual",
        manualInstance: local,
        customInstances: [local, localBackup],
        requestTimeout: 15000,
        healthInterval: 30,
        playerMode: "native",
        // deterministic scope for the search/home checks; re-enabled later
        sources: { youtube: true, aparat: false, namasha: false, tamasha: false, jabeh: false, ifilo: false, cafevdo: false, varzesh3: false },
      },
    });

    /* ------------------------------------------------------------- health */
    const summary = await sendFromPage(driver, { type: "social:check", payload: {} });
    check("health check marks the local instances healthy", summary && summary.ok >= 2, JSON.stringify(summary));

    const instances = await sendFromPage(driver, { type: "social:instances", payload: {} });
    const mine = (instances.list || []).find((i) => i.origin === local);
    const backupEntry = (instances.list || []).find((i) => i.origin === localBackup);
    check("instances list carries latency + kind", mine && mine.ok === true && mine.kind === "invidious" && typeof mine.latency === "number", JSON.stringify(mine));
    check("piped backend listed alongside invidious", (instances.list || []).some((i) => i.kind === "piped" && i.origin === "https://repiped.wireway.ch"), "repiped present");
    check("backup custom instance listed", backupEntry && backupEntry.origin === localBackup, backupEntry?.origin);
    check("nadeko alt backend listed", (instances.list || []).some((i) => i.origin === "https://inv-ygg.nadeko.net" && i.altOf === "https://inv.nadeko.net"), "inv-ygg present");

    /* ------------------------------------------------------ youtube: API path */
    const page1 = await sendFromPage(driver, { type: "social:page", payload: { src: "youtube", id: "dQw4w9WgXcQ", t: 90 } });
    check("youtube page via API", page1.via === "api" && page1.video.title === "J Tools E2E Test Video", `via=${page1.via}`);
    check("youtube related videos", (page1.related || []).length === 3, `n=${(page1.related || []).length}`);
    check("poster absolutized to instance", String(page1.video.poster).startsWith(local + "/vi/"), page1.video.poster);
    check("embed URL built from the same instance", page1.player.url === `${local}/embed/dQw4w9WgXcQ?autoplay=0&t=90s`, page1.player.url);
    check("streams surfaced for the own player", page1.streams && page1.streams.kind === "progressive" && String(page1.streams.progressive[0].url).startsWith(local + "/videoplayback"), JSON.stringify(page1.streams?.progressive?.[0]?.url));
    check("streams carry the local-proxied DASH manifest (Shaka, not embed)",
      page1.streams?.dash === `${local}/api/manifest/dash/id/dQw4w9WgXcQ?local=true`,
      String(page1.streams?.dash));

    const page1c = await sendFromPage(driver, { type: "social:page", payload: { src: "youtube", id: "dQw4w9WgXcQ" } });
    check("second read is served from cache", page1c.cached === true);

    /* ------------------------------------------------- youtube: HTML fallback */
    const page2 = await sendFromPage(driver, { type: "social:page", payload: { src: "youtube", id: "fOO_E9q9uNs" } });
    check("HTML fallback when the API is challenged", page2.via === "html", `via=${page2.via}`);
    check("HTML fallback title from player_data", page2.video.title === "آموزش فارسی روش Topsis تاپسیس", page2.video.title);
    check("HTML fallback related grid parsed", (page2.related || []).length >= 5, `n=${(page2.related || []).length}`);
    check("HTML-fallback streams also carry the DASH manifest (never embed-only)",
      page2.streams?.kind === "dash" && page2.streams?.dash === `${local}/api/manifest/dash/id/fOO_E9q9uNs?local=true`,
      `${page2.streams?.kind} ${page2.streams?.dash}`);

    /* ------------------------------------------- automatic backend failover */
    // The pinned (manual) instance challenges FAIL_ID on both the API and
    // the watch page; the pool must walk on and the backup instance serves
    // it. Repiped comes before the backup in the walk but cannot have this
    // synthetic id, so the payload can only come from the backup mock.
    const pageF = await sendFromPage(driver, { type: "social:page", payload: { src: "youtube", id: FAIL_ID } });
    check("backend failover: pinned instance failed → backup served the video",
      pageF && pageF.origin === localBackup && pageF.video.title === "Served By The Backup Backend",
      `origin=${pageF?.origin} via=${pageF?.via} title=${pageF?.video?.title}`);

    /* ------------------------------------------------------------- search */
    const search = await sendFromPage(driver, { type: "social:search", payload: { q: "jtools" } });
    check("search via instance API", (search.results || []).length === 2, `n=${(search.results || []).length}`);

    /* --------------------------------------------------- search across sources */
    const searchAll = await sendFromPage(driver, { type: "social:searchAll", payload: { q: "jtools" } });
    check("searchAll (youtube-only scope) returns youtube results", (searchAll.results || []).every((r) => r.src === "youtube") && (searchAll.results || []).length === 2, JSON.stringify(searchAll.sources));
    check("searchAll reports per-source counts", searchAll.sources && searchAll.sources.youtube === 2, JSON.stringify(searchAll.sources));

    /* ------------------------------------------------------------- home feed */
    const home = await sendFromPage(driver, { type: "social:home", payload: {} });
    check("home feed aggregates the trending section", home.sections?.length >= 1 && home.sections[0].src === "youtube" && home.sections[0].cards.length >= 2, JSON.stringify(home.sections?.map((s) => `${s.src}:${s.cards.length}`)));

    /* -------------------------------------------------------- redirect: watch */
    await driver.openExtensionPage("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90");
    const redirected = await waitFor(driver, `return location.href.startsWith("moz-extension://") && location.href.includes("watch.html?src=youtube")`, { tries: 40, gap: 400 });
    check("youtube watch link redirected to the extension page", redirected, await driver.currentUrl());
    const watchUrl = await driver.currentUrl();
    check("redirect preserved id and t", watchUrl.includes("id=dQw4w9WgXcQ") && watchUrl.includes("t=90"), watchUrl);

    await waitFor(driver, `return !!document.querySelector(".vp-title")`, { tries: 60, gap: 400 });
    const watchDom = await driver.execute(`
      return {
        title: document.querySelector(".vp-title")?.textContent,
        meta: document.querySelector(".vp-sub")?.textContent,
        nativePlayer: !!document.querySelector(".vp-player video.vp-video"),
        iframe: document.querySelector(".vp-player iframe")?.src,
        related: document.querySelectorAll(".vp-rel-card").length,
        badge: document.querySelector(".vp-sub .vp-src-badge")?.textContent,
        saveBtn: !!document.querySelector(".vp-actions .vp-pill .vp-fav-label"),
        asideMore: !!document.querySelector(".vp-aside-more-title"),
        headerLang: document.documentElement.dir,
      };
    `);
    check("watch page rendered (fa/rtl)", watchDom.title === "J Tools E2E Test Video" && watchDom.headerLang === "rtl", JSON.stringify(watchDom).slice(0, 220));
    check("similar list rendered on page", watchDom.related === 3, `n=${watchDom.related}`);
    check("own player mounted (shaka, native video element)", watchDom.nativePlayer === true, JSON.stringify(watchDom.nativePlayer));
    check("youtube plays with Shaka — no embed iframe", watchDom.nativePlayer === true && !watchDom.iframe, String(watchDom.iframe || "none"));
    const playerDom = await driver.execute(`const ui = document.querySelector(".vp-player-ui");
      const btns = document.querySelector(".vp-buttons");
      return {
        dir: ui ? ui.getAttribute("dir") : null,
        computed: ui ? getComputedStyle(ui).direction : null,
        pageDir: document.documentElement.dir,
        order: btns ? [...btns.children].map((c) => c.className.toString().split(" ")[0]) : [],
        redBar: !!document.querySelector(".vp-bar-fill"),
        knob: !!document.querySelector(".vp-bar-knob"),
        gearMenu: !!document.querySelector(".vp-menu"),
        bigPlay: !!document.querySelector(".vp-big-play"),
      };`);
    check("player template: LTR (چپ‌چین) like YouTube on the RTL page",
      playerDom.pageDir === "rtl" && playerDom.dir === "ltr" && playerDom.computed === "ltr",
      JSON.stringify(playerDom).slice(0, 120));
    check("player template: play-left order + red progress bar (YouTube-like)",
      playerDom.order[0] === "vp-pb" && playerDom.order[1] === "vp-vol-wrap" && playerDom.order.includes("vp-time") && playerDom.order[playerDom.order.length - 1] === "vp-ctl" && playerDom.redBar && playerDom.knob,
      JSON.stringify(playerDom.order));
    check("source badge rendered", watchDom.badge === "یوتیوب", String(watchDom.badge));
    check("save + playlist actions present", watchDom.saveBtn === true && watchDom.asideMore === true, `save=${watchDom.saveBtn} more=${watchDom.asideMore}`);

    // regression: clicking a related card must open it (was src/view/src/view/…)
    const relHref = await driver.execute(`return document.querySelector(".vp-rel-card")?.getAttribute("href") || "";`);
    check("related card links to the extension watch page (no doubled path)",
      relHref.startsWith("moz-extension://") && relHref.includes("/src/view/watch.html?src=youtube&id=") && !relHref.includes("src/view/src/view"),
      relHref.slice(0, 120));
    await driver.execute(`document.querySelector(".vp-rel-card")?.click(); return true;`);
    const relNavigated = await waitFor(driver, `return location.href.includes("watch.html?src=youtube&id=r1AAAAAAAAA")`, { tries: 30, gap: 400 });
    check("clicking a related card opens the video", relNavigated, await driver.currentUrl());
    await driver.get(`${ext}/src/view/watch.html?src=youtube&id=dQw4w9WgXcQ&t=90`);
    await waitFor(driver, `return !!document.querySelector(".vp-title")`, { tries: 60, gap: 400 });

    // the native player actually plays the local sample webm — in a fresh
    // tab (media loading in a long-lived redirected tab is scheduler-flaky
    // in headless Firefox; a fresh open mirrors normal user navigation)
    await driver.openExtensionPage(`${ext}/src/view/watch.html?src=youtube&id=dQw4w9WgXcQ&t=90`);
    await waitFor(driver, `return !!document.querySelector(".vp-title")`, { tries: 60, gap: 400 });
    const videoProbe = () => driver.execute(`const v = document.querySelector(".vp-player video.vp-video");
      return v ? { ready: v.readyState, duration: Math.round(v.duration), time: Math.round(v.currentTime), err: v.error ? v.error.code : null, nw: v.networkState } : null;`);
    const videoReady = () => waitFor(driver, `const v = document.querySelector(".vp-player video.vp-video"); return !!v && v.readyState >= 2 && v.duration > 0;`, { tries: 100, gap: 400 });
    let playing = await videoReady();
    let videoState = await videoProbe();
    if (!playing) {
      console.log("  (video not ready in fresh tab, reloading once:", JSON.stringify(videoState) + ")");
      await driver.get(`${ext}/src/view/watch.html?src=youtube&id=dQw4w9WgXcQ&t=90`);
      await waitFor(driver, `return !!document.querySelector(".vp-title")`, { tries: 60, gap: 400 });
      playing = await videoReady();
      videoState = await videoProbe();
    }
    check("own player plays the direct webm stream", playing && videoState?.duration >= 2, JSON.stringify(videoState));

    /* --------------------------------------------------- redirect: namasha etc */
    await sendFromPage(driver, {
      type: "settings:set",
      payload: { sources: { youtube: true, aparat: true, namasha: true, tamasha: true, jabeh: true, ifilo: true, cafevdo: true, varzesh3: true } },
    });
    await driver.openExtensionPage("https://www.namasha.com/v/kbIST1CR");
    const namRedirect = await waitFor(driver, `return location.href.includes("watch.html?src=namasha&id=kbIST1CR")`, { tries: 40, gap: 400 });
    check("namasha /v/ link redirected", namRedirect, await driver.currentUrl());
    const namOk = await waitFor(driver, `return !!document.querySelector(".vp-title")`, { tries: 60, gap: 500 });
    const namDom = namOk ? await driver.execute(`return { title: document.querySelector(".vp-title")?.textContent, badge: document.querySelector(".vp-sub .vp-src-badge")?.textContent };`) : {};
    check("namasha watch page via the real site", namOk && String(namDom.title || "").includes("گرگ یالدار") && namDom.badge === "نماشا", JSON.stringify(namDom).slice(0, 140));

    for (const [src, id, expect] of [
      ["cafevdo", "7g1ucqwiqwu", "موتور"],
      ["varzesh3", "571140", "میلان"],
      ["tamasha", "DVeMd", "Watch Dogs"],
    ]) {
      await driver.get(`${ext}/src/view/watch.html?src=${src}&id=${id}`);
      let ok = await waitFor(driver, `return !!document.querySelector(".vp-title")`, { tries: 90, gap: 600 });
      let dom = ok ? await driver.execute(`return document.querySelector(".vp-title")?.textContent || "";`) : "";
      if (!ok || !String(dom).includes(expect)) {
        // one retry (these are live sites; a slow first hit can time out)
        await driver.get(`${ext}/src/view/watch.html?src=${src}&id=${id}&r=2`);
        ok = await waitFor(driver, `return !!document.querySelector(".vp-title")`, { tries: 90, gap: 600 });
        dom = ok ? await driver.execute(`return document.querySelector(".vp-title")?.textContent || "";`) : "";
      }
      check(`${src} watch page via the real site`, ok && String(dom).includes(expect), String(dom).slice(0, 80));
    }

    /* -------------------------------------------- cross-source suggestions */
    const relatedMore = await sendFromPage(driver, { type: "social:relatedMore", payload: { src: "youtube", title: "فوتبال" } });
    const moreSrcs = new Set((relatedMore.results || []).map((r) => r.src));
    check("relatedMore searches other sources", (relatedMore.results || []).length > 0 && (moreSrcs.has("aparat") || moreSrcs.has("namasha") || moreSrcs.has("cafevdo")), JSON.stringify([...moreSrcs]));

    /* --------------------------------------------------- searchAll (real mix) */
    const searchAllReal = await sendFromPage(driver, { type: "social:searchAll", payload: { q: "فوتبال" } });
    const realSrcs = new Set((searchAllReal.results || []).map((r) => r.src));
    check("searchAll merges real sources", realSrcs.has("youtube") && (realSrcs.has("aparat") || realSrcs.has("namasha")), JSON.stringify(searchAllReal.sources));

    /* ------------------------------------------------------ library + history */
    await driver.get(`${ext}/src/view/watch.html?src=youtube&id=dQw4w9WgXcQ`);
    await waitFor(driver, `return !!document.querySelector(".vp-title")`, { tries: 60, gap: 400 });
    // record + favorite + playlist via the page buttons
    await driver.execute(`document.querySelector(".vp-actions .vp-pill .vp-fav-icon")?.closest("button")?.click();`);
    await sleep(400);
    const lib = await sendFromPage(driver, { type: "social:lib", payload: {} });
    check("watch recorded in history", (lib.history || []).some((h) => h.src === "youtube" && h.id === "dQw4w9WgXcQ"), JSON.stringify((lib.history || [])[0]));
    check("favorite saved from the watch page", (lib.favorites || []).some((f) => f.id === "dQw4w9WgXcQ"), `favs=${(lib.favorites || []).length}`);
    const pl = await sendFromPage(driver, { type: "social:plCreate", payload: { name: "پلی‌لیست تست" } });
    await sendFromPage(driver, { type: "social:plAdd", payload: { id: pl.id, item: { src: "youtube", id: "dQw4w9WgXcQ", title: "J Tools E2E Test Video" } } });
    const lib2 = await sendFromPage(driver, { type: "social:lib", payload: {} });
    check("playlist created and holds the video", (lib2.playlists || []).some((p) => p.name === "پلی‌لیست تست" && p.items.length === 1), JSON.stringify(lib2.playlists?.map((p) => `${p.name}:${p.items.length}`)));

    /* library page */
    await driver.get(`${ext}/src/view/library.html`);
    await waitFor(driver, `return document.querySelectorAll(".vp-lib-tab").length === 3`, { tries: 40, gap: 300 });
    const libDom = await driver.execute(`return { tabs: [...document.querySelectorAll(".vp-lib-tab")].map(b => b.textContent), rows: document.querySelectorAll(".vp-lib-row").length };`);
    check("library page: tabs + history rows", libDom.tabs.length === 3 && libDom.rows >= 1, JSON.stringify(libDom).slice(0, 160));
    await driver.execute(`[...document.querySelectorAll(".vp-lib-tab")].find(b => b.textContent.includes("پلی‌لیست")).click();`);
    await sleep(300);
    const plDom = await driver.execute(`return { boxes: document.querySelectorAll(".vp-pl-box").length, open: (() => { const b = document.querySelector(".vp-pl-box"); b?.querySelector(".vp-pl-caret")?.click(); return !!b; })(), };`);
    check("library page: playlists listed and expandable", plDom.boxes >= 1 && plDom.open, JSON.stringify(plDom));

    /* -------------------------------------------------- error state (unknown id) */
    await driver.get(`${ext}/src/view/watch.html?src=youtube&id=ZZunknownZZ`);
    await waitFor(driver, `return !!document.querySelector(".vp-state-title")`, { tries: 60, gap: 400 });
    const errDom = await driver.execute(`return { title: document.querySelector(".vp-state-title")?.textContent, text: document.querySelector(".vp-state-text")?.textContent };`);
    check("unknown id renders the error state", /پیدا نشد|نگه داشته/.test(errDom.text || ""), JSON.stringify(errDom).slice(0, 160));

    /* ------------------------------------------------------ redirect: shorts */
    await driver.openExtensionPage("https://www.youtube.com/shorts/abcdefghijk");
    const shortsRedirected = await waitFor(driver, `return location.href.includes("watch.html?src=youtube&id=abcdefghijk")`, { tries: 40, gap: 400 });
    check("youtube shorts link redirected", shortsRedirected, await driver.currentUrl());

    /* --------------------------------------------------- redirect disabled */
    await sendFromPage(driver, { type: "settings:set", payload: { redirectAparat: false } });
    await driver.get("https://www.aparat.com/v/uzjhsb4");
    await sleep(2500);
    const stayedUrl = await driver.currentUrl();
    check("aparat redirect can be turned off", stayedUrl.startsWith("https://www.aparat.com/"), stayedUrl);
    extHandle = await driver.openExtensionPage(`${ext}/src/popup/index.html`);
    await sleep(400);
    await sendFromPage(driver, { type: "settings:set", payload: { redirectAparat: true } });

    /* ------------------------------------------------------- aparat real read */
    await driver.get(`${ext}/src/view/watch.html?src=aparat&id=buj3q39`);
    const aparatOk = await waitFor(driver, `return !!document.querySelector(".vp-title")`, { tries: 80, gap: 400 });
    const aparatDom = aparatOk
      ? await driver.execute(`return { title: document.querySelector(".vp-title")?.textContent, related: document.querySelectorAll(".vp-rel-card").length, player: !!document.querySelector(".vp-player video.vp-video") || !!document.querySelector(".vp-player iframe") };`)
      : {};
    check("aparat page via the real API", aparatOk && String(aparatDom.title || "").includes("بلوچی"), JSON.stringify(aparatDom).slice(0, 200));
    check("aparat similar videos from recommendations", (aparatDom.related || 0) >= 5, `n=${aparatDom.related}`);

    const aparatRedirect = await driver.openExtensionPage("https://www.aparat.com/v/buj3q39").then(async () => {
      return waitFor(driver, `return location.href.includes("watch.html?src=aparat&id=buj3q39")`, { tries: 40, gap: 400 });
    });
    check("aparat /v/ link redirected", aparatRedirect, await driver.currentUrl());

    /* ------------------------------------------------------------ language */
    await driver.execute(`document.getElementById("vp-lang-en").click();`);
    await sleep(1200);
    const enDom = await driver.execute(`return { dir: document.documentElement.dir, aside: document.querySelector(".vp-aside-title")?.textContent };`);
    check("language switch to EN (ltr + english strings)", enDom.dir === "ltr" && enDom.aside === "Similar videos", JSON.stringify(enDom).slice(0, 160));
    await driver.execute(`document.getElementById("vp-lang-fa").click();`);
    await sleep(1200);

    /* ------------------------------------------------------------- home page */
    await driver.get(`${ext}/src/view/watch.html`);
    const homeLoaded = await waitFor(driver, `return document.querySelectorAll(".vp-home-section .vp-grid-card:not(.vp-grid-skel)").length > 0`, { tries: 90, gap: 500 });
    const homeDom = await driver.execute(`return { sections: document.querySelectorAll(".vp-home-section").length, cards: document.querySelectorAll(".vp-home-section .vp-grid-card:not(.vp-grid-skel)").length, badges: [...document.querySelectorAll(".vp-home-heading .vp-src-badge")].map(b => b.textContent) };`);
    check("home page: skeleton → feed sections with cards", homeLoaded && homeDom.sections >= 1 && homeDom.cards >= 2 && homeDom.badges.length >= 1, JSON.stringify(homeDom).slice(0, 200));

    /* ------------------------------------------------------------ search page */
    await driver.get(`${ext}/src/view/search.html?q=jtools`);
    await waitFor(driver, `return document.querySelectorAll(".vp-results .vp-result").length > 0`, { tries: 60, gap: 500 });
    const searchDom = await driver.execute(`return { rows: document.querySelectorAll(".vp-results .vp-result").length, chips: document.querySelectorAll(".vp-src-chip").length, badge: document.querySelector(".vp-result .vp-src-badge")?.textContent };`);
    check("search page: merged results with source chips", searchDom.rows >= 2 && searchDom.chips >= 1, JSON.stringify(searchDom).slice(0, 160));

    /* ------------------------------------------------------------ popup UI */
    await driver.openExtensionPage(`${ext}/src/popup/index.html`);
    await waitFor(driver, `return !!document.getElementById("instance-select").options.length`);
    const popupDom = await driver.execute(`return {
      switchOn: document.getElementById("main-switch").checked,
      mode: document.getElementById("instance-mode").textContent,
      current: document.getElementById("instance-select").selectedOptions[0]?.textContent,
      stats: document.querySelectorAll(".stat-box").length,
      stateLabel: document.getElementById("state-label").textContent,
    };`);
    check("popup: switch on + mode + stats", popupDom.switchOn === true && popupDom.stats === 3 && /دستی/.test(popupDom.mode), JSON.stringify(popupDom));
    check("popup: current instance selected", String(popupDom.current).includes("127.0.0.1"), String(popupDom.current));

    /* ------------------------------------------------------------ options UI */
    await driver.openExtensionPage(`${ext}/src/options/index.html`);
    const optNavReady = await waitFor(driver, `return document.querySelectorAll("#nav .nav-item").length >= 5`, { tries: 40, gap: 400 });
    check("options: page booted with all tabs", optNavReady, "");
    await driver.execute(`const tabs = [...document.querySelectorAll("#nav .nav-item")];
      (tabs.find(b => b.textContent.includes("Invidious") || b.textContent.includes("سرویس")) || tabs[2])?.click();
      return true;`);
    await waitFor(driver, `return document.querySelectorAll(".health-table tbody tr").length > 0`);
    const optDom = await driver.execute(`return {
      rows: document.querySelectorAll(".health-table tbody tr").length,
      custom: document.querySelectorAll(".inst-item").length,
      pipedBadge: [...document.querySelectorAll(".health-table tbody tr")].some(tr => tr.textContent.includes("Piped")),
      altBadge: [...document.querySelectorAll(".health-table tbody tr")].some(tr => tr.textContent.includes("موازی") || tr.textContent.includes("alternate")),
    };`);
    check("options: health table with piped + alt badges", optDom.rows >= 10 && optDom.custom === 2 && optDom.pipedBadge && optDom.altBadge, JSON.stringify(optDom));

    // sources tab
    await driver.execute(`const tabs = [...document.querySelectorAll("#nav .nav-item")];
      (tabs.find(b => b.textContent.includes("منابع") || b.textContent.includes("sources")) || tabs[1])?.click();
      return true;`);
    await sleep(300);
    const srcDom = await driver.execute(`return { rows: document.querySelectorAll(".health-table tbody tr").length, switches: document.querySelectorAll(".health-table input.switch").length };`);
    check("options: sources tab lists all eight sources", srcDom.rows === 8 && srcDom.switches === 16, JSON.stringify(srcDom));

    // player tab
    await driver.execute(`const tabs = [...document.querySelectorAll("#nav .nav-item")];
      (tabs.find(b => b.textContent.includes("پخش") || b.textContent.includes("Playback")) || tabs[3])?.click();
      return true;`);
    await sleep(300);
    const playerOptDom = await driver.execute(`return { modeSelect: !!document.querySelector("select"), challengeSwitch: document.querySelectorAll(".switch").length };`);
    check("options: player tab has mode + challenge controls", playerOptDom.modeSelect && playerOptDom.challengeSwitch === 2, JSON.stringify(playerOptDom));

    /* ------------------------------------------------------------ stats */
    const stats = await sendFromPage(driver, { type: "social:stats", payload: {} });
    const totalRedirects = Object.values(stats.redirects || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    check("redirect counters bumped across sources", (stats.redirects?.youtube || 0) >= 2 && (stats.redirects?.aparat || 0) >= 1 && (stats.redirects?.namasha || 0) >= 1, JSON.stringify(stats.redirects));
    check("served + cache counters", (stats.served || 0) >= 3 && (stats.cacheHits || 0) >= 1, `served=${stats.served} cache=${stats.cacheHits} redirects=${totalRedirects}`);
  } finally {
    await driver.quit();
    await stop();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    for (const f of failed) console.log("  FAILED:", f.name, "—", f.detail);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("E2E crashed:", err);
  process.exit(1);
});
