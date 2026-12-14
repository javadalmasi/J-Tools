#!/usr/bin/env node
/**
 * J Proxy Toggle 1.1 — functional smoke test in a real headless Firefox.
 *
 * Installs the built XPI, then drives the options/popup pages and the
 * background message API through geckodriver. All geo tests use IP
 * LITERALS (8.8.8.8, 1.1.1.1, 78.157.42.1) so no DNS/network is needed
 * and the assertions stay deterministic:
 *
 *   proxy:set/enable, routing:set (domains / CIDR / countries / ASN),
 *   routing:decide pipeline incl. precedence, geo:countries,
 *   geo:asnSearch (gzip DecompressionStream), packages:list/import
 *   (incl. UI import button + chips), proxy:location (IP + country +
 *   ASN of the proxy server), popup DOM (state card, location card).
 */
import http from "node:http";
import { readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = resolve(import.meta.dirname, "..");
const PROFILE = "/tmp/jproxy-profile";
const FIREFOX = process.env.JT_FIREFOX || "/tmp/firefox/firefox";
const GECKODRIVER = process.env.JT_GECKODRIVER || "/tmp/geckodriver";
const PORT = Number(process.env.JT_PORT || 4446);
const BASE = `http://127.0.0.1:${PORT}`;

const manifest = JSON.parse(readFileSync(join(ROOT, "apps/j-proxy/manifest.json"), "utf8"));
const XPI = join(ROOT, "dist", `j-proxy-${manifest.version}.xpi`);
const ADDON_ID = manifest.browser_specific_settings.gecko.id;

/* --------------------------------------------------------------- harness */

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
  rmSync(PROFILE, { recursive: true, force: true });
  mkdirSync(PROFILE, { recursive: true });
  writeFileSync(
    `${PROFILE}/user.js`,
    `user_pref("xpinstall.signatures.required", false);
user_pref("extensions.autoDisableScopes", 0);
user_pref("extensions.enabledScopes", 15);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
`,
  );

  const geckodriver = spawn(GECKODRIVER, ["--port", String(PORT)], {
    stdio: "ignore",
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
  });
  try {
    await waitForPort();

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
    const session = await res.json();
    if (!res.ok || session.value?.error) {
      throw new Error("Session failed: " + (session.value?.message || res.status));
    }
    const driver = new Driver(session.value.sessionId);

    try {
      await driver.cmd("POST", `/session/${driver.id}/moz/addon/install`, { path: XPI, temporary: true });
      await sleep(2500);

      let uuid = "";
      for (let i = 0; i < 30 && !uuid; i++) {
        try {
          const prefs = readFileSync(`${PROFILE}/prefs.js`, "utf8");
          const match = /user_pref\("extensions\.webextensions\.uuids", "(.*)"\);/.exec(prefs);
          if (match) {
            const map = JSON.parse(JSON.parse(`"${match[1]}"`));
            uuid = map[ADDON_ID];
          }
        } catch {
          /* prefs.js may not exist yet */
        }
        if (!uuid) await sleep(500);
      }
      check("extension installed with UUID", Boolean(uuid), uuid || "not found");
      if (!uuid) throw new Error("no extension UUID");

      const origin = `moz-extension://${uuid}`;

      /* ------------------------------------------------ options page tab */

      await driver.openExtensionPage(`${origin}/src/options/index.html`);
      await sleep(1500);

      let data = await sendFromPage(driver, { type: "proxy:state", payload: {} });
      check("initial state: off + unconfigured", data.enabled === false && data.configured === false);
      check("initial state: empty routing counts", data.routing.counts.domainsForce === 0);

      data = await sendFromPage(driver, {
        type: "proxy:set",
        payload: { type: "socks", host: "1.1.1.1", port: 1080 },
      });
      check("proxy:set stores server (socks 1.1.1.1:1080)", data.configured === true && data.type === "socks");

      data = await sendFromPage(driver, { type: "proxy:enable", payload: {} });
      check("proxy:enable", data.enabled === true);

      /* ------------------------------------------------ geo message API */

      data = await sendFromPage(driver, { type: "geo:countries", payload: {} });
      const iran = data.find((c) => c.code === "IR");
      check("geo:countries returns the full list", data.length >= 200, `${data.length} countries`);
      check("geo:countries has localized Iran entry", Boolean(iran && iran.name && iran.name.includes("ایران")), iran?.name);

      data = await sendFromPage(driver, { type: "geo:asnSearch", payload: { query: "cloudflare" } });
      const cloudflare = data.find((h) => h.asn === 13335);
      check(
        "geo:asnSearch decompresses the ASN name index",
        Boolean(cloudflare && /cloudflare/i.test(cloudflare.name)),
        cloudflare ? `AS13335 — ${cloudflare.name}` : "no hit",
      );

      /* ------------------------------------------------ routing pipeline */

      data = await sendFromPage(driver, {
        type: "routing:set",
        payload: { domains: { force: ["example.org"], exempt: [] } },
      });
      check("routing:set accepts domains", data.routing.domains.force[0] === "example.org");

      data = await sendFromPage(driver, { type: "routing:decide", payload: { host: "sub.example.org" } });
      check(
        "decide: forced domain (subdomain, no DNS)",
        data.decision.reason === "forced-domain" && data.decision.useProxy === true && data.decision.matched === "example.org",
        data.decision.reason,
      );

      data = await sendFromPage(driver, {
        type: "routing:set",
        payload: { domains: { force: [], exempt: [] }, ipRanges: { force: [{ cidr: "8.8.0.0/16" }], exempt: [] } },
      });
      check("routing:set accepts CIDR ranges", data.routing.ipRanges.force[0].cidr === "8.8.0.0/16");

      data = await sendFromPage(driver, { type: "routing:decide", payload: { host: "8.8.4.4" } });
      check(
        "decide: forced IP range on literal host",
        data.decision.reason === "forced-ip" && data.decision.useProxy === true && data.geo.ip === "8.8.4.4",
        `${data.decision.reason} ${data.geo.ip || ""}`,
      );

      data = await sendFromPage(driver, { type: "routing:decide", payload: { host: "9.9.9.9" } });
      check("decide: outside the range falls back to default", data.decision.reason === "default", data.decision.reason);

      data = await sendFromPage(driver, {
        type: "routing:set",
        payload: { ipRanges: { force: [], exempt: [] }, countries: { force: ["US"], exempt: [] } },
      });
      data = await sendFromPage(driver, { type: "routing:decide", payload: { host: "8.8.8.8" } });
      check(
        "decide: forced country (8.8.8.8 -> US)",
        data.decision.reason === "forced-country" && data.decision.matched === "US",
        `${data.decision.reason} geo=${data.geo.cc}`,
      );

      data = await sendFromPage(driver, {
        type: "routing:set",
        payload: { countries: { force: [], exempt: ["IR"] } },
      });
      data = await sendFromPage(driver, { type: "routing:decide", payload: { host: "78.157.42.1" } });
      check(
        "decide: exempt country (78.157.42.1 -> IR, direct)",
        data.decision.reason === "exempt-country" && data.decision.useProxy === false,
        `${data.decision.reason} geo=${data.geo.cc}`,
      );

      data = await sendFromPage(driver, {
        type: "routing:set",
        payload: { countries: { force: [], exempt: [] }, asn: { force: [{ asn: 15169 }], exempt: [] } },
      });
      data = await sendFromPage(driver, { type: "routing:decide", payload: { host: "8.8.8.8" } });
      check(
        "decide: forced ASN (8.8.8.8 -> AS15169)",
        data.decision.reason === "forced-asn" && data.decision.matched === "AS15169",
        `${data.decision.reason} asn=${data.geo.asn}`,
      );

      data = await sendFromPage(driver, { type: "routing:decide", payload: { host: "192.168.1.10" } });
      check("decide: local network bypasses everything", data.decision.reason === "local" && data.decision.useProxy === false);

      /* --------------------------------------------------------- packages */

      data = await sendFromPage(driver, { type: "packages:list", payload: {} });
      check("packages: three packages", data.length === 3, data.map((p) => p.id).join(", "));
      const iranPkg = data.find((p) => p.id === "iran-restricted");
      check("packages: Iran package has the requested name", iranPkg?.name === "دامنه‌های محدود در ایران", iranPkg?.name);

      data = await sendFromPage(driver, { type: "packages:import", payload: { id: "iran-restricted" } });
      check("packages: import adds every domain", data.added === iranPkg.count && data.already === 0, `added=${data.added}`);

      data = await sendFromPage(driver, { type: "packages:import", payload: { id: "iran-restricted" } });
      check("packages: re-import is a no-op", data.added === 0 && data.already === iranPkg.count);

      data = await sendFromPage(driver, { type: "routing:get", payload: {} });
      const force = data.routing.domains.force;
      check(
        "routing: merged package + imported marker",
        !force.includes("example.org") && force.includes("chatgpt.com") && force.includes("netflix.com") && Boolean(data.routing.imported["iran-restricted"]),
        `${force.length} domains, stale-example.org=${force.includes("example.org")}, chatgpt=${force.includes("chatgpt.com")}, netflix=${force.includes("netflix.com")}, imported=${JSON.stringify(data.routing.imported)}`,
      );

      /* ---------------------------------------------------- proxy location */

      data = await sendFromPage(driver, { type: "proxy:location", payload: {} });
      check(
        "proxy:location resolves IP + country + ASN of the proxy server",
        data.available === true && data.countryCode === "AU" && data.asn === 13335 && data.flag === "src/assets/flags/au.svg" && /cloudflare/i.test(data.asnName || ""),
        `${data.ip} ${data.countryCode} AS${data.asn} ${data.asnName}`,
      );

      /* ------------------------------------------------ options smart UI */

      data = await driver.execute(`
        const nav = document.querySelectorAll("#nav button");
        nav[1].click();
        await new Promise(r => setTimeout(r, 3000));
        const pkgs = [...document.querySelectorAll(".pkg")];
        const iran = pkgs.find(p => p.textContent.includes("دامنه‌های محدود در ایران"));
        if (!iran) return { ok: false, error: "iran package card missing" };
        const btn = iran.querySelector("button");
        btn.click();
        await new Promise(r => setTimeout(r, 2500));
        const chips = [...document.querySelectorAll(".rule-list")].map(l => [...l.querySelectorAll(".chip-label")].map(c => c.textContent));
        return { chips, pkgCount: pkgs.length };
      `);
      check(
        "options UI: smart tab renders packages + import button fills chips",
        data.pkgCount === 3 &&
          data.chips.some((list) => list.includes("chatgpt.com")) &&
          data.chips.some((list) => list.includes("netflix.com")),
        `${data.pkgCount} packages, lists=${JSON.stringify(data.chips.map((l) => l.length))}`,
      );

      /* --------------------------------------------------------- popup UI */

      await driver.openExtensionPage(`${origin}/src/popup/index.html`);
      await sleep(2500);
      data = await driver.execute(`
        const state = document.getElementById("proxy-state")?.textContent || "";
        const config = document.getElementById("proxy-config")?.textContent || "";
        const locationCard = document.getElementById("location-card");
        const locationVisible = locationCard && !locationCard.classList.contains("hidden");
        const flag = document.querySelector(".location-flag");
        const country = document.querySelector(".location-text strong")?.textContent || "";
        const switchOn = document.getElementById("proxy-switch")?.checked;
        return { state, config, locationVisible, flag: flag?.getAttribute("src") || "", flagLoaded: flag ? (flag.complete && flag.naturalWidth > 0) : false, country, switchOn };
      `);
      check("popup: state card shows on", data.state.length > 0 && data.switchOn === true, data.state);
      check(
        "popup: config line shows socks server",
        (data.config.includes("1080") || data.config.includes("۱۰۸۰")) && /SOCKS5/i.test(data.config),
        data.config,
      );
      check(
        "popup: proxy location card visible with the loaded AU flag",
        data.locationVisible === true && /au\.svg$/.test(data.flag) && data.flagLoaded === true && data.country.length > 0,
        `${data.flag} loaded=${data.flagLoaded} ${data.country}`,
      );

      /* ----------------------------------------------------------- teardown */

      data = await sendFromPage(driver, { type: "proxy:disable", payload: {} });
      check("proxy:disable at the end", data.enabled === false);
    } finally {
      await driver.quit();
    }
  } finally {
    geckodriver.kill();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.error("FAILED:", failed.map((f) => f.name).join(" | "));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("E2E error:", err);
  process.exit(1);
});
