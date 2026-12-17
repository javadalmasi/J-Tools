/**
 * J App Detector — background service.
 *
 * Collects page signals (DOM in ISOLATED world, window globals in MAIN
 * world, response headers via webRequest), runs the local fingerprint
 * database and serves results to the popup. CVE lookups over the NVD API
 * happen only on explicit user request.
 */
import "../db-config.js";
import { createKV } from "../core/storage/kv.js";
import { detectTechnologies, extractProbePlan, mergeSignals } from "../modules/engine.js";
import { loadTechnologyDB, importTechnologyDB, resetTechnologyDB, technologyStatus } from "../modules/store.js";
import { createCveService, nvdDetailUrl } from "../modules/cve.js";
import { runCloudflareRadarExpert, lookupWappalyzerApi } from "../modules/radar.js";

const kv = createKV(browser.storage.local);
const cve = createCveService(kv, fetch.bind(globalThis));

const KEYS = {
  settings: "jad.settings",
};

const DEFAULT_SETTINGS = {
  enabled: true,
  minConfidence: 0,
  cveEnabled: true,
  nvdApiKey: "",
  wappalyzerEnabled: false,
  wappalyzerApiKey: "",
  cloudflareAccountId: "",
  cloudflareApiToken: "",
  lang: "en",
  theme: "system",
};

let settings = { ...DEFAULT_SETTINGS };

async function loadSettings() {
  const stored = await kv.get(KEYS.settings, {});
  settings = { ...DEFAULT_SETTINGS, ...stored };
  cve.setApiKey(settings.nvdApiKey || "");
  return settings;
}

/* ------------------------------------------------- response header capture */

/** @type {Map<number, {url: string, headers: Record<string,string|string[]>, cookies: Record<string,string>}>} */
const tabHeaders = new Map();

browser.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0 || details.type !== "main_frame") return;
    const headers = {};
    const cookies = {};
    for (const header of details.responseHeaders || []) {
      const name = String(header.name).toLowerCase();
      const val = String(header.value || "");
      if (name === "set-cookie") {
        headers[name] = headers[name] ? `${headers[name]}\n${val}` : val;
        const eq = val.split(";")[0];
        const eqIdx = eq.indexOf("=");
        if (eqIdx > 0) {
          cookies[eq.slice(0, eqIdx).trim()] = eq.slice(eqIdx + 1).trim();
        }
      } else {
        headers[name] = val;
      }
    }
    tabHeaders.set(details.tabId, { url: details.url, headers, cookies });
  },
  { urls: ["<all_urls>"], types: ["main_frame"] },
  ["responseHeaders"],
);

browser.tabs.onRemoved.addListener((tabId) => {
  tabHeaders.delete(tabId);
});

/* ----------------------------------------------------------- detection */

function isSupportedURL(url) {
  return /^https?:/i.test(url || "");
}

/** Collect DOM-side signals + Wappalyzer DOM selector probes in the ISOLATED world. */
function collectPageSignals(domQueries = []) {
  const scripts = Array.from(document.scripts)
    .map((s) => s.src)
    .filter(Boolean);
  const inlineScripts = Array.from(document.scripts)
    .filter((s) => !s.src && s.textContent && s.textContent.trim())
    .map((s) => s.textContent.slice(0, 40000))
    .slice(0, 120);
  const links = Array.from(document.querySelectorAll("link[href]"))
    .map((l) => l.href)
    .filter(Boolean);
  const css = Array.from(document.querySelectorAll("style"))
    .map((st) => st.textContent || "")
    .join("\n")
    .slice(0, 120000);
  const meta = Array.from(document.querySelectorAll("meta"))
    .map((m) => ({
      name: m.getAttribute("name") || "",
      property: m.getAttribute("property") || "",
      content: m.getAttribute("content") || "",
    }))
    .filter((m) => m.content);
  const cookies = {};
  const cookieNames = [];
  for (const part of document.cookie.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) {
      const k = part.slice(0, eq).trim();
      const v = part.slice(eq + 1).trim();
      if (k) {
        cookies[k] = v;
        cookieNames.push(k);
      }
    }
  }
  const tokens = [];
  const nodes = document.querySelectorAll("[class],[id]");
  for (const el of nodes) {
    if (tokens.length > 3000) break;
    if (typeof el.className === "string" && el.className) tokens.push(...el.className.split(/\s+/));
    if (el.id) tokens.push("#" + el.id);
  }
  const dom = {};
  for (const q of domQueries || []) {
    try {
      const els = document.querySelectorAll(q.selector);
      if (!els || !els.length) continue;
      const entry = { matched: true };
      const rule = q.rule || {};
      if (rule.text) {
        entry.texts = Array.from(els).slice(0, 8).map((el) => (el.textContent || "").trim().slice(0, 200));
      }
      if (rule.attributes) {
        const first = els[0];
        entry.attributes = {};
        for (const attr of Object.keys(rule.attributes)) {
          const val = first.getAttribute(attr);
          if (val !== null) entry.attributes[attr] = val;
        }
      }
      if (rule.properties) {
        const first = els[0];
        entry.properties = {};
        for (const prop of Object.keys(rule.properties)) {
          if (prop in first) entry.properties[prop] = first[prop];
        }
      }
      dom[q.selector] = entry;
    } catch {
      // Skip invalid CSS selector
    }
  }
  const clone = document.documentElement.cloneNode(true);
  clone.querySelectorAll("[id^='jad-'], [id^='jt-']").forEach((node) => node.remove());
  return {
    html: clone.outerHTML.slice(0, 400000),
    text: (document.body?.innerText || "").slice(0, 80000),
    scriptUrls: scripts.slice(0, 500),
    inlineScripts,
    linkUrls: links.slice(0, 500),
    css,
    meta,
    cookies,
    cookieNames,
    selectors: Array.from(new Set(tokens)).join(" "),
    dom,
    url: location.href,
  };
}

/** Collect top-level window keys + safe deep Wappalyzer `js` dot-paths in MAIN world (no eval). */
function collectMainWorldSignals(jsPaths = []) {
  const globals = Object.keys(window).slice(0, 4000);
  const js = {};
  for (const dotPath of jsPaths || []) {
    try {
      const parts = String(dotPath).split(".");
      let cur = window;
      let okPath = true;
      for (const part of parts) {
        if (cur === null || cur === undefined || !(part in Object(cur))) {
          okPath = false;
          break;
        }
        cur = cur[part];
      }
      if (!okPath || cur === undefined || cur === null) continue;
      if (typeof cur === "string" || typeof cur === "number" || typeof cur === "boolean") {
        js[dotPath] = cur;
      } else {
        js[dotPath] = true;
      }
    } catch {
      // Ignore inaccessible properties
    }
  }
  return { globals, js };
}

/**
 * @param {number} tabId
 * @param {string} url
 */
async function detectTechnologiesForTab(tabId, url) {
  if (!isSupportedURL(url)) return [];
  const db = await loadTechnologyDB();
  const plan = extractProbePlan(db);
  let signals = { url };

  try {
    const [{ result } = {}] = await browser.scripting.executeScript({
      target: { tabId },
      world: "ISOLATED",
      func: collectPageSignals,
      args: [plan.domQueries],
    });
    signals = mergeSignals(signals, result || {});
  } catch {
    /* restricted page */
  }
  try {
    const [{ result } = {}] = await browser.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: collectMainWorldSignals,
      args: [plan.jsPaths],
    });
    if (result) {
      if (Array.isArray(result.globals)) signals.globals = result.globals;
      if (result.js) signals.js = result.js;
    }
  } catch {
    /* MAIN world unavailable: header/HTML signals still work */
  }
  const headerInfo = tabHeaders.get(tabId);
  if (headerInfo && headerInfo.url === url) {
    signals.headers = headerInfo.headers;
    if (headerInfo.cookies) signals.cookies = { ...(signals.cookies || {}), ...headerInfo.cookies };
  }
  const { technologies } = detectTechnologies(db, signals, {
    minConfidence: Number(settings.minConfidence) || 0,
  });

  if (settings.wappalyzerEnabled && settings.wappalyzerApiKey) {
    try {
      const live = await lookupWappalyzerApi({
        url,
        apiKey: settings.wappalyzerApiKey,
        fetchFn: fetch.bind(globalThis),
      });
      const seen = new Set(technologies.map((t) => t.name.toLowerCase()));
      for (const item of live.technologies || []) {
        if (!seen.has(item.name.toLowerCase())) {
          technologies.push(item);
          seen.add(item.name.toLowerCase());
        }
      }
    } catch {
      /* fallback cleanly to local Wappalyzer DB */
    }
  }
  return technologies;
}

/* ------------------------------------------------------------ message API */

function ok(data) {
  return { ok: true, data };
}

function fail(error) {
  return { ok: false, error: { message: error?.message || String(error), code: error?.code } };
}

browser.runtime.onMessage.addListener((message) => {
  const type = message?.type;
  const payload = message?.payload || {};
  const done = (promise) => promise.then(ok, fail);

  switch (type) {
    case "detect:forTab": {
      return done(
        (async () => {
          // The popup may be opened as its own tab: prefer the active web
          // tab, else the most recently used http(s) tab.
          const all = await browser.tabs.query({ url: ["http://*/*", "https://*/*"] });
          let tab = all.find((t) => t.active) || null;
          if (!tab) {
            all.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
            tab = all[0] || null;
          }
          let host = "";
          let technologies = [];
          const paused = settings.enabled === false;
          if (tab?.url && isSupportedURL(tab.url)) {
            try {
              host = new URL(tab.url).hostname;
            } catch {
              host = "";
            }
            if (!paused) {
              technologies = await detectTechnologiesForTab(tab.id, tab.url);
            }
          }
          return { host, technologies, paused, settings };
        })(),
      );
    }
    case "cve:forTech": {
      return done(
        (async () => {
          if (settings.cveEnabled === false) throw new Error("بررسی CVE در تنظیمات خاموش است.");
          const { cpe, version, id } = payload;
          if (!cpe?.vendor || !cpe?.product) throw new Error("برای این فناوری نگاشت CPE ثبت نشده است.");
          if (!version) throw new Error("نسخه‌ی این فناوری شناسایی نشد.");
          const result = await cve.vulnerabilitiesFor(cpe, version);
          return { techId: id, ...result, detailBase: nvdDetailUrl("") };
        })(),
      );
    }
    case "db:status": {
      return technologyStatus().then(ok, fail);
    }
    case "db:import": {
      return done(
        (async () => {
          const record = await importTechnologyDB(payload.json);
          return { importedAt: record.importedAt, technologyCount: record.technologyCount };
        })(),
      );
    }
    case "db:reset": {
      return resetTechnologyDB().then(ok, fail);
    }
    case "settings:get": {
      return loadSettings().then(ok, fail);
    }
    case "settings:set": {
      return done(
        (async () => {
          const stored = await kv.get(KEYS.settings, {});
          const next = { ...DEFAULT_SETTINGS, ...stored, ...(payload || {}) };
          await kv.set(KEYS.settings, next);
          settings = next;
          cve.setApiKey(next.nvdApiKey || "");
          return next;
        })(),
      );
    }
    case "cve:clearCache": {
      return cve.clearCache().then(ok, fail);
    }
    case "radar:scan": {
      return done(
        (async () => {
          const target = payload.target || payload.url || payload.host || "";
          const report = await runCloudflareRadarExpert({
            target,
            accountId: settings.cloudflareAccountId || "",
            apiToken: settings.cloudflareApiToken || "",
            fetchFn: fetch.bind(globalThis),
          });
          return report;
        })(),
      );
    }
    case "radar:openExpert": {
      return done(
        (async () => {
          const host = String(payload.target || payload.host || "").trim();
          const hash = host ? `#expert:${encodeURIComponent(host)}` : "#expert";
          const url = browser.runtime.getURL("src/options/index.html") + hash;
          await browser.tabs.create({ url });
          return { opened: true };
        })(),
      );
    }
    default:
      return undefined;
  }
});

/* ------------------------------------------------------------------ boot */

(async () => {
  await loadSettings();
})();
