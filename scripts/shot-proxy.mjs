#!/usr/bin/env node
/** Screenshot j-proxy popup + options smart-routing tab for visual review. */
import { readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = resolve(import.meta.dirname, "..");
const PROFILE = "/tmp/jproxy-shots";
const FIREFOX = process.env.JT_FIREFOX || "/tmp/firefox/firefox";
const GECKODRIVER = process.env.JT_GECKODRIVER || "/tmp/geckodriver";
const PORT = 4447;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = "/tmp/jproxy-shots-out";

const manifest = JSON.parse(readFileSync(join(ROOT, "apps/j-proxy/manifest.json"), "utf8"));
const XPI = join(ROOT, "dist", `j-proxy-${manifest.version}.xpi`);
const ADDON_ID = manifest.browser_specific_settings.gecko.id;

async function main() {
  rmSync(PROFILE, { recursive: true, force: true });
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(PROFILE, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    `${PROFILE}/user.js`,
    `user_pref("xpinstall.signatures.required", false);
user_pref("extensions.autoDisableScopes", 0);
user_pref("extensions.enabledScopes", 15);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
`,
  );

  const geckodriver = spawn(GECKODRIVER, ["--port", String(PORT)], {
    stdio: "ignore",
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
  });
  try {
    for (let i = 0; i < 100; i++) {
      try {
        const res = await fetch(`${BASE}/status`);
        if (res.ok) break;
      } catch {}
      await sleep(200);
    }

    async function cmd(method, path, body) {
      const res = await fetch(`${BASE}${path}`, {
        method,
        headers: body ? { "content-type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.value?.message || `${method} ${path} -> ${res.status}`);
      return json.value;
    }

    const session = await cmd("POST", "/session", {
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
    });
    const sid = session.sessionId;

    try {
      await cmd("POST", `/session/${sid}/moz/addon/install`, { path: XPI, temporary: true });
      await sleep(2500);

      let uuid = "";
      for (let i = 0; i < 30 && !uuid; i++) {
        try {
          const prefs = readFileSync(`${PROFILE}/prefs.js`, "utf8");
          const match = /user_pref\("extensions\.webextensions\.uuids", "(.*)"\);/.exec(prefs);
          if (match) uuid = JSON.parse(JSON.parse(`"${match[1]}"`))[ADDON_ID];
        } catch {}
        if (!uuid) await sleep(500);
      }
      if (!uuid) throw new Error("no uuid");
      const origin = `moz-extension://${uuid}`;

      async function openTab(url) {
        const before = await cmd("GET", `/session/${sid}/window/handles`);
        await cmd("POST", `/session/${sid}/moz/context`, { context: "chrome" });
        await cmd("POST", `/session/${sid}/execute/sync`, {
          script: `const win = Services.wm.getMostRecentWindow("navigator:browser");
            const tab = win.gBrowser.addTab(${JSON.stringify(url)}, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
            win.gBrowser.selectedTab = tab; return true;`,
          args: [],
        });
        await cmd("POST", `/session/${sid}/moz/context`, { context: "content" });
        let handles = before;
        for (let i = 0; i < 40; i++) {
          await sleep(250);
          handles = await cmd("GET", `/session/${sid}/window/handles`);
          if (handles.length > before.length) break;
        }
        const fresh = handles.find((h) => !before.includes(h));
        await cmd("POST", `/session/${sid}/window`, { handle: fresh });
        return fresh;
      }

      async function shot(name) {
        const res = await cmd("GET", `/session/${sid}/screenshot`);
        writeFileSync(`${OUT}/${name}.png`, Buffer.from(res, "base64"));
        console.log("saved", name);
      }

      // 1) Configure everything through the options page first.
      const optionsTab = await openTab(`${origin}/src/options/index.html`);
      await sleep(1800);
      await cmd("POST", `/session/${sid}/execute/async`, {
        script: `const done = arguments[arguments.length-1];
          (async () => {
            const send = (type, payload) => browser.runtime.sendMessage({type, payload});
            await send("proxy:set", { type: "socks", host: "1.1.1.1", port: 1080 });
            await send("proxy:enable", {});
            await send("packages:import", { id: "iran-restricted" });
            await send("routing:set", { countries: { force: ["DE"], exempt: [] } });
            await send("routing:set", { asn: { force: [{ asn: 13335, name: "Cloudflare, Inc." }], exempt: [] } });
            await send("routing:set", { ipRanges: { force: [{ cidr: "91.99.0.0/16" }], exempt: [] } });
            await send("routing:set", { domains: { force: [], exempt: ["bank.example.ir"] } });
            done(true);
          })().catch(e => done(String(e)));`,
        args: [],
      });

      // 2) Open the popup page fresh so it renders the configured state.
      await openTab(`${origin}/src/popup/index.html`);
      await sleep(3000);
      await shot("popup");

      // 3) Options: reload in configured state, then smart routing tab.
      await cmd("POST", `/session/${sid}/window`, { handle: optionsTab });
      await cmd("POST", `/session/${sid}/url`, { url: `${origin}/src/options/index.html` });
      await sleep(2500);
      await cmd("POST", `/session/${sid}/execute/async`, {
        script: `const done = arguments[arguments.length-1];
          (async () => {
            document.querySelectorAll("#nav button")[1].click();
            await new Promise(r => setTimeout(r, 3500));
            done(true);
          })().catch(e => done(String(e)));`,
        args: [],
      });
      await sleep(1000);
      await shot("options-smart");

      // 3b) Scrolled view: country + IP + ASN cards with chips.
      await cmd("POST", `/session/${sid}/execute/async`, {
        script: `const done = arguments[arguments.length-1];
          (async () => {
            const cards = [...document.querySelectorAll(".card")];
            const countriesCard = cards.find(c => c.textContent.includes("کشورها"));
            if (countriesCard) countriesCard.scrollIntoView();
            await new Promise(r => setTimeout(r, 600));
            done(true);
          })().catch(e => done(String(e)));`,
        args: [],
      });
      await shot("options-smart-lower");

      // 4) Options: server tab.
      await cmd("POST", `/session/${sid}/execute/async`, {
        script: `const done = arguments[arguments.length-1];
          (async () => {
            document.querySelectorAll("#nav button")[0].click();
            await new Promise(r => setTimeout(r, 800));
            done(true);
          })().catch(e => done(String(e)));`,
        args: [],
      });
      await shot("options-server");
    } finally {
      await cmd("DELETE", `/session/${sid}`).catch(() => {});
    }
  } finally {
    geckodriver.kill();
  }
  console.log("done ->", OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
