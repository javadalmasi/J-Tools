#!/usr/bin/env node
/**
 * J Tools family E2E — installs all five extensions permanently in one
 * Firefox profile and drives them through a real browser via geckodriver.
 *
 * Prerequisites (run scripts/run-e2e.sh first):
 *   /tmp/firefox/firefox, /tmp/geckodriver, /tmp/jtools-profile with the
 *   five XPis inside extensions/.
 */
import http from "node:http";
import { readFileSync, existsSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = resolve(import.meta.dirname, "..");
const PROFILE = process.env.JT_PROFILE || "/tmp/jtools-profile";
const FIREFOX = process.env.JT_FIREFOX || "/tmp/firefox/firefox";
const GECKODRIVER = process.env.JT_GECKODRIVER || "/tmp/geckodriver";
const PORT = Number(process.env.JT_PORT || 4445);
const BASE = `http://127.0.0.1:${PORT}`;

const APPS = {
  "j-flag": { id: "jflag@jtools.local", xpi: "j-flag" },
  "j-agent": { id: "jagent@jtools.local", xpi: "j-agent" },
  "j-font": { id: "jfont@jtools.local", xpi: "j-font" },
  "j-ads": { id: "jads@jtools.local", xpi: "j-ads" },
  "j-appdet": { id: "jappdet@jtools.local", xpi: "j-appdet" },
};

function xpiPath(app) {
  const version = JSON.parse(readFileSync(join(ROOT, `apps/${app}/manifest.json`), "utf8")).version;
  return join(ROOT, "dist", `${APPS[app].xpi}-${version}.xpi`);
}

function extensionUUIDs() {
  const prefs = readFileSync(`${PROFILE}/prefs.js`, "utf8");
  const match = /user_pref\("extensions\.webextensions\.uuids", "(.*)"\);/.exec(prefs);
  if (!match) return {};
  const map = JSON.parse(JSON.parse(`"${match[1]}"`));
  const out = {};
  for (const [app, { id }] of Object.entries(APPS)) {
    if (map[id]) out[app] = map[id];
  }
  return out;
}

/* ------------------------------------------------------------- test site */

function startServer() {
  const server = http.createServer((req, res) => {
    const url = req.url || "/";
    if (url.startsWith("/ad.js")) {
      res.setHeader("content-type", "application/javascript");
      res.setHeader("cache-control", "no-store");
      res.end("window.adLoaded = true;");
      return;
    }
    if (url.startsWith("/wp-includes/js/jquery-")) {
      res.setHeader("content-type", "application/javascript");
      res.setHeader("cache-control", "no-store");
      res.end("window.jQuery = function(){}; window.$ = window.jQuery; window.jQuery.fn = { jquery: '3.7.1' };");
      return;
    }
    if (url.startsWith("/echo")) {
      res.setHeader("content-type", "application/json");
      res.setHeader("cache-control", "no-store");
      res.end(JSON.stringify({ headers: req.headers, url }));
      return;
    }
    if (url.startsWith("/wp-page")) {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.setHeader("cache-control", "no-store");
      res.end(`<!doctype html><html lang="fa" dir="rtl"><head>
        <meta charset="utf-8">
        <meta name="generator" content="WordPress 6.5.2">
        <title>WP test</title>
        <script>window.jadsTest = {};</script>
        <script src="/ad.js"></script>
        <script src="/wp-includes/js/jquery-3.7.1.min.js"></script>
        <script>
          window.pageUA = navigator.userAgent;
          fetch('/echo?hello=1&utm_jads=track').then(r => r.json()).then(j => { window.echoResult = j; });
        </script>
        </head>
        <body>
          <h1>Test page</h1>
          <div class="ad-banner" id="banner">AD</div>
          <div class="content">body text</div>
        </body></html>`);
      return;
    }
    if (url.startsWith("/tech-page")) {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.setHeader("cache-control", "no-store");
      res.setHeader("x-powered-by", "Express");
      res.end(`<!doctype html><html lang="fa" dir="rtl"><head>
        <meta charset="utf-8">
        <title>Tech test</title>
        <link href="https://fonts.googleapis.com/css2?family=Vazirmatn" rel="stylesheet">
        <script async src="https://www.googletagmanager.com/gtag/js?id=GTM-TEST123"></script>
        <script src="https://js.stripe.com/v3/"></script>
        <script src="https://js.hcaptcha.com/1/api.js" async defer></script>
        <script src="https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.js"></script>
        </head>
        <body class="bg-gray-100 text-gray-900">
          <div class="swiper-container"><div class="swiper-wrapper"><div class="swiper-slide">slide</div></div></div>
          <div class="h-captcha" data-sitekey="x"></div>
        </body></html>`);
      return;
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(`<!doctype html><html><head><title>Plain</title></head><body><h1>Plain page</h1></body></html>`);
  });
  return new Promise((resolvePromise) => {
    server.listen(0, "127.0.0.1", () => resolvePromise({ server, port: server.address().port }));
  });
}

/* ------------------------------------------------------------- webdriver */

async function waitForPort() {
  for (let i = 0; i < 150; i++) {
    try {
      const res = await fetch(`${BASE}/status`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await sleep(200);
  }
  throw new Error("geckodriver did not start");
}

class Driver {
  constructor(sessionId) {
    this.id = sessionId;
  }

  async cmd(method, path, body) {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.value?.message || `WebDriver ${method} ${path} -> HTTP ${res.status}`);
    }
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

  async get(url) {
    return this.cmd("POST", `/session/${this.id}/url`, { url });
  }

  async handles() {
    return this.cmd("GET", `/session/${this.id}/window/handles`);
  }

  async switchWindow(handle) {
    return this.cmd("POST", `/session/${this.id}/window`, { handle });
  }

  async context(context) {
    return this.cmd("POST", `/session/${this.id}/moz/context`, { context });
  }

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
    try {
      await this.cmd("DELETE", `/session/${this.id}`);
    } catch {
      /* ignore */
    }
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
  if (!res.ok || json.value?.error) {
    throw new Error("Session failed: " + (json.value?.message || res.status));
  }
  return new Driver(json.value.sessionId);
}

/* ------------------------------------------------------------------ main */

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, ok: !!condition, detail });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

async function sendFromPage(driver, message) {
  const envelope = await driver.execute(`
    const response = await browser.runtime.sendMessage(${JSON.stringify(message)});
    return response;
  `);
  if (envelope && envelope.ok === false) {
    throw new Error(envelope.error?.message || "message failed: " + message.type);
  }
  return envelope?.data;
}

async function main() {
  const { server, port } = await startServer();
  const site = `http://127.0.0.1:${port}`;
  console.log("test site:", site);

  for (const lock of ["lock", ".parentlock", "parent.lock"]) {
    rmSync(`${PROFILE}/${lock}`, { force: true });
  }

  const driver = await createSession();

  /* Install the five XPIs through geckodriver and collect their UUIDs. */
  for (const app of Object.keys(APPS)) {
    try {
      const addonId = await driver.cmd("POST", `/session/${driver.id}/moz/addon/install`, {
        path: xpiPath(app),
        temporary: true,
      });
      console.log(`installed ${app} -> ${addonId}`);
    } catch (err) {
      console.error(`install failed for ${app}:`, err.message);
    }
  }
  await new Promise((r) => setTimeout(r, 2500));
  const uuids = extensionUUIDs();
  const missingApps = Object.keys(APPS).filter((app) => !uuids[app]);
  if (missingApps.length) {
    throw new Error("UUIDs missing after install: " + missingApps.join(", "));
  }
  const ext = (app) => `moz-extension://${uuids[app]}`;
  console.log("UUIDs:", JSON.stringify(uuids));

  try {
    /* ------------------------------------------ setup via options pages */

    // J Agent: register a UA rule for the test host.
    let handle = await driver.openExtensionPage(`${ext("j-agent")}/src/options/index.html`);
    await sleep(800);
    await sendFromPage(driver, {
      type: "agent:setRule",
      payload: { host: "127.0.0.1", mode: "subdomains", uaProfileId: "chrome-windows", enabled: true },
    });

    // J Font: register a font rule for the test host.
    await driver.openExtensionPage(`${ext("j-font")}/src/options/index.html`);
    await sleep(800);
    await sendFromPage(driver, {
      type: "fonts:setRule",
      payload: { host: "127.0.0.1", mode: "subdomains", fontId: "vazirmatn", enabled: true },
    });

    // J ADS: custom rules + wait for the engine to be ready.
    await driver.openExtensionPage(`${ext("j-ads")}/src/options/index.html`);
    await sleep(800);
    await sendFromPage(driver, {
      type: "settings:set",
      payload: {
        customRules: [
          "||127.0.0.1^*/ad.js$script",
          "##.ad-banner",
          "127.0.0.1#%#//scriptlet('set-constant', 'jadsTest.value', '42')",
          "$removeparam=utm_jads",
        ].join("\n"),
      },
    });
    let ready = false;
    let engineStats = null;
    for (let i = 0; i < 240; i++) {
      const state = await sendFromPage(driver, { type: "ads:state", payload: {} });
      if (state?.ready) {
        ready = true;
        engineStats = state.engineStats;
        break;
      }
      await sleep(500);
    }
    let diag = "timeout";
    if (ready) {
      diag = `network=${engineStats?.network?.network} rules, build=${engineStats?.buildMs}ms`;
    } else {
      try {
        const err = await sendFromPage(driver, { type: "ads:state", payload: {} });
        diag = `buildError=${err?.buildError} steps=${JSON.stringify(err?.engineStats?.steps)}`;
      } catch {
        /* ignore */
      }
    }
    check("j-ads: filter engine ready (real AdGuard lists parsed)", ready, diag);
    // Rebuild once more so the freshly stored custom rules are active.
    await sendFromPage(driver, { type: "engine:rebuild", payload: {} });
    let readyAgain = false;
    for (let i = 0; i < 240; i++) {
      const state = await sendFromPage(driver, { type: "ads:state", payload: {} });
      if (state?.ready && state.engineStats?.buildMs) {
        readyAgain = true;
        break;
      }
      await sleep(500);
    }
    if (!readyAgain) check("j-ads: engine rebuilt with custom rules", false, "timeout");

    /* --------------------------------------------------- J Agent + J Font */

    await driver.get(`${site}/wp-page`);
    await sleep(1200);
    const agentResult = await driver.execute(`
      const res = await fetch('/echo').then(r => r.json());
      return {
        headerUA: res.headers['user-agent'] || '',
        pageUA: window.pageUA || '',
        fontStyleInjected: !!document.getElementById('jf-font-style'),
        bodyFont: getComputedStyle(document.body).fontFamily,
      };
    `);
    check("j-agent: HTTP User-Agent header rewritten to Chrome", /Chrome\/13/.test(agentResult.headerUA), agentResult.headerUA.slice(0, 60));
    check("j-agent: navigator.userAgent spoofed in JS", /Chrome\/13/.test(agentResult.pageUA), agentResult.pageUA.slice(0, 60));
    check("j-font: style element injected", agentResult.fontStyleInjected);
    check("j-font: body font-family overridden", agentResult.bodyFont.includes("JF Vazirmatn"), agentResult.bodyFont);

    /* -------------------------------------------------------- J ADS tests */

    const adsResult = await driver.execute(`
      await new Promise(r => setTimeout(r, 300));
      const banner = document.querySelector('.ad-banner');
      return {
        adLoaded: window.adLoaded === true,
        bannerHidden: banner ? getComputedStyle(banner).display === 'none' : null,
        scriptletValue: window.jadsTest && window.jadsTest.value,
        echoUrl: window.echoResult ? window.echoResult.url : '',
      };
    `);
    check("j-ads: ad script blocked (network filter)", adsResult.adLoaded === false);
    check("j-ads: .ad-banner hidden (cosmetic USER CSS)", adsResult.bannerHidden === true);
    check("j-ads: scriptlet set-constant executed in MAIN world", String(adsResult.scriptletValue) === "42", String(adsResult.scriptletValue));
    check("j-ads: tracking parameter removed via $removeparam", adsResult.echoUrl && !adsResult.echoUrl.includes("utm_jads"), adsResult.echoUrl);

    // Real-list blocking: a known tracker script must be cancelled.
    const realBlock = await driver.execute(`
      let blocked = false;
      try {
        await new Promise((resolve) => {
          const s = document.createElement('script');
          s.src = 'https://www.google-analytics.com/analytics.js';
          s.onload = () => resolve();
          s.onerror = () => { blocked = true; resolve(); };
          document.head.appendChild(s);
        });
      } catch (e) { blocked = true; }
      return blocked;
    `);
    check("j-ads: real AdGuard list blocks google-analytics (needs internet)", realBlock === true);

    /* -------------------------------------------------------- J Flag test */

    await driver.get("https://example.com/");
    await sleep(2500);

    // Toolbar icon check must run while the *site* tab is selected (the
    // popup opened as a tab would show its own default per-tab icon).
    const flagIcon = await driver.context("chrome").then(() =>
      driver.cmd("POST", `/session/${driver.id}/execute/sync`, {
        script: `const win = Services.wm.getMostRecentWindow("navigator:browser");
          try {
            win.CustomizableUI.addWidgetToArea("jflag_jtools_local-browser-action", win.CustomizableUI.AREA_NAVBAR);
          } catch (e) { /* already placed */ }
          const btn = win.document.getElementById("jflag_jtools_local-browser-action");
          if (!btn) return JSON.stringify({ error: "no-button" });
          const icon = btn.querySelector(".toolbarbutton-icon");
          const style = icon ? win.getComputedStyle(icon).listStyleImage : "";
          return JSON.stringify({ style });`,
        args: [],
      }),
    ).then((raw) => JSON.parse(String(raw)));
    await driver.context("content");
    const iconCss = String(flagIcon.style || "");
    const flagIconHit = /flags-png\/[a-z]{2}-(16|32)\.png/.test(iconCss);
    check(
      "j-flag: toolbar icon replaced by country flag PNG",
      flagIconHit,
      iconCss.slice(0, 140) || JSON.stringify(flagIcon),
    );

    const flagHandle = await driver.openExtensionPage(`${ext("j-flag")}/src/popup/index.html`);
    await sleep(1500);
    const flagResult = await driver.execute(`
      return {
        country: document.getElementById('country-name') ? document.getElementById('country-name').textContent : '',
        code: document.getElementById('country-code') ? document.getElementById('country-code').textContent : '',
        host: document.getElementById('site-host') ? document.getElementById('site-host').textContent : '',
      };
    `);
    check("j-flag: popup shows server country for example.com", flagResult.country && flagResult.country !== "—", `${flagResult.country} (${flagResult.code})`);

    // File-picker input renders LTR on the RTL options page.
    await driver.openExtensionPage(`${ext("j-flag")}/src/options/index.html`);
    await sleep(900);
    const fileInputDir = await driver.execute(`
      const input = document.querySelector('input[type="file"]');
      return input ? getComputedStyle(input).direction : 'no-input';
    `);
    check("j-flag: file-picker input renders LTR (RTL fix)", fileInputDir === "ltr", fileInputDir);

    /* -------------------------------------------------- J App Detector */

    await driver.get(`${site}/wp-page`);
    await sleep(1500);
    await driver.openExtensionPage(`${ext("j-appdet")}/src/popup/index.html`);
    await sleep(2500);
    const detectResult = await driver.execute(`
      return {
        pill: document.getElementById('status-pill') ? document.getElementById('status-pill').textContent : '',
        list: document.getElementById('tech-list') ? document.getElementById('tech-list').textContent : '',
      };
    `);
    check("j-appdet: technologies detected", detectResult.pill.includes("فناوری") && detectResult.list.length > 20, detectResult.pill);
    check("j-appdet: WordPress detected", detectResult.list.includes("WordPress"));
    check("j-appdet: jQuery detected", detectResult.list.includes("jQuery"));
    check("j-appdet: version extracted (WordPress 6.5.2)", detectResult.list.includes("6.5.2"), detectResult.list.slice(0, 120));

    // Expanded database: a modern stack page must yield many technologies.
    await driver.get(`${site}/tech-page`);
    await sleep(2000);
    await driver.openExtensionPage(`${ext("j-appdet")}/src/popup/index.html`);
    await sleep(2500);
    const techResult = await driver.execute(`
      return {
        pill: document.getElementById('status-pill') ? document.getElementById('status-pill').textContent : '',
        list: document.getElementById('tech-list') ? document.getElementById('tech-list').textContent : '',
        rows: document.querySelectorAll('.tech-row').length,
        icons: Array.from(document.querySelectorAll('.tech-row img')).map(i => i.getAttribute('src')).slice(0, 12),
      };
    `);
    check("j-appdet: expanded DB detects modern stack (tailwind+swiper+GTM+)", techResult.rows >= 5, `${techResult.rows} techs — ${techResult.pill}`);
    check("j-appdet: Google Tag Manager detected", techResult.list.includes("Google Tag Manager"));
    check("j-appdet: Tailwind CSS detected", techResult.list.includes("Tailwind CSS"));
    check("j-appdet: Swiper detected", techResult.list.includes("Swiper"));
    check("j-appdet: Express detected from X-Powered-By", techResult.list.includes("Express"));
    check("j-appdet: Stripe payment detected", techResult.list.includes("Stripe"));
    check("j-appdet: Google Fonts detected", techResult.list.includes("Google Fonts"));
    const brandIconCount = techResult.icons.filter((s) => s && s.includes("technology-icons")).length;
    check("j-appdet: brand icons loaded for detected techs", brandIconCount >= 3, `${brandIconCount} icon URLs`);

    // Database size sanity through the message API.
    const dbStatus = await sendFromPage(driver, { type: "db:status", payload: {} });
    check("j-appdet: bundled DB ships 600+ technologies", (dbStatus?.technologyCount || 0) >= 600, String(dbStatus?.technologyCount));

    /* -------------------------------------------------- J ADS popup test */

    await driver.get(`${site}/wp-page`);
    await sleep(1000);
    await driver.openExtensionPage(`${ext("j-ads")}/src/popup/index.html`);
    await sleep(1200);
    const adsPopup = await driver.execute(`
      return {
        pill: document.getElementById('status-pill') ? document.getElementById('status-pill').textContent.trim() : '',
        labelPage: document.getElementById('label-page') ? document.getElementById('label-page').textContent.trim() : '',
        statTotal: document.getElementById('stat-total') ? document.getElementById('stat-total').textContent.trim() : '',
        host: document.getElementById('site-host') ? document.getElementById('site-host').textContent.trim() : '',
      };
    `);
    check(
      "j-ads: popup renders fully (stats:get fixed)",
      adsPopup.pill.length > 0 && adsPopup.labelPage.length > 0 && adsPopup.statTotal.length > 0,
      JSON.stringify(adsPopup).slice(0, 140),
    );
    check("j-ads: popup shows current site host", adsPopup.host.includes("127.0.0.1"), adsPopup.host);
  } finally {
    await driver.quit();
    server.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    for (const failure of failed) console.log("FAILED:", failure.name, failure.detail);
    process.exit(1);
  }
}

const gdProcess = spawn(GECKODRIVER, ["--port", String(PORT)], {
  stdio: "ignore",
  env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
});
waitForPort()
  .then(main)
  .catch((err) => {
    console.error("E2E error:", err);
    process.exitCode = 1;
  })
  .finally(() => {
    gdProcess.kill("SIGTERM");
  });
