/**
 * J ADS Blocker — background orchestrator.
 *
 * Owns the filter engines, the webRequest pipeline (block / redirect /
 * removeparam / cookie / removeheader / csp / response rewriting), popup
 * blocking, cosmetic injection (USER-origin CSS + extended selectors +
 * scriptlets), statistics and the message API for the UI.
 */
import { createKV } from "../core/storage/kv.js";
import { nowISO } from "../core/utils/id.js";
import { createFilterService, KEYS, DEFAULT_SETTINGS } from "../modules/lists.js";
import { redirectURL } from "../modules/engine/resources.js";
import { jadsScriptletBootstrap } from "../modules/engine/scriptlets.js";
import { applyReplacements, applyHtmlFilters } from "../modules/engine/htmlfilter.js";

const kv = createKV(browser.storage.local);
const filters = createFilterService(kv, fetch.bind(globalThis), browser.runtime.getURL);

/** @type {any} */ let netEngine = null;
/** @type {any} */ let cosmeticEngine = null;
let settings = { ...DEFAULT_SETTINGS };

/* ----------------------------------------------------------- per-tab state */

/** @type {Map<number, {url:string, host:string, blocked:number, css?:string, scriptletInjected?:boolean}>} */
const tabState = new Map();

/** @type {Map<string, any>} matched network results by requestId (for response phase). */
const matchResults = new Map();
const MAX_MATCH_RESULTS = 2000;

function rememberMatch(requestId, result) {
  if (matchResults.size >= MAX_MATCH_RESULTS) {
    const oldest = matchResults.keys().next().value;
    matchResults.delete(oldest);
  }
  matchResults.set(requestId, result);
}

/* ----------------------------------------------------------------- stats */

let statsDirty = false;
let statsTimer = null;
const logRing = [];

async function loadStats() {
  return kv.get("ja.stats", { total: 0, bySite: {}, byDay: {} });
}

async function recordBlocked(details, siteHost, action, rule) {
  try {
    if (details.tabId >= 0) {
      const state = tabState.get(details.tabId) || { blocked: 0 };
      state.blocked = (state.blocked || 0) + 1;
      tabState.set(details.tabId, state);
      updateBadge(details.tabId);
    }
    if (settings.keepLog !== false) {
      logRing.push({
        at: nowISO(),
        url: String(details.url || "").slice(0, 300),
        site: siteHost || "",
        type: details.type,
        action,
        rule: rule?.source || "",
      });
      if (logRing.length > 300) logRing.splice(0, logRing.length - 300);
    }
    const stats = await loadStats();
    stats.total = (stats.total || 0) + 1;
    const siteKey = siteHost || "(direct)";
    const sites = stats.bySite || {};
    sites[siteKey] = (sites[siteKey] || 0) + 1;
    stats.bySite = Object.fromEntries(Object.entries(sites).sort((a, b) => b[1] - a[1]).slice(0, 100));
    const day = nowISO().slice(0, 10);
    const days = stats.byDay || {};
    days[day] = (days[day] || 0) + 1;
    stats.byDay = Object.fromEntries(Object.entries(days).sort().slice(-60));
    await kv.set("ja.stats", stats);
    statsDirty = false;
    if (!statsTimer) statsTimer = setTimeout(() => {}, 0);
  } catch {
    /* stats must never break blocking */
  }
}

async function updateBadge(tabId) {
  try {
    const state = tabState.get(tabId);
    const text = settings.enabled !== false && settings.showBadgeCount && state?.blocked ? formatCount(state.blocked) : "";
    await browser.action.setBadgeText({ tabId, text });
    if (text) {
      await browser.action.setBadgeBackgroundColor({ tabId, color: "#b8232f" });
      await browser.action.setBadgeTextColor?.({ tabId, color: "#ffffff" });
    }
  } catch {
    /* tab may be gone */
  }
}

function formatCount(n) {
  if (n >= 1000) return Math.floor(n / 1000) + "k";
  return String(n);
}

/* ------------------------------------------------------------ helper: URL */

function siteHostOf(details) {
  const origin = details.originUrl || details.documentUrl || "";
  if (!origin) return "";
  try {
    return new URL(origin).hostname;
  } catch {
    return "";
  }
}

function strippedUrl(url, removeparam) {
  try {
    const parsed = new URL(url);
    const directive = String(removeparam);
    if (directive.startsWith("/")) {
      const re = new RegExp(directive.slice(1, directive.lastIndexOf("/")), directive.slice(directive.lastIndexOf("/") + 1) || "i");
      const keep = [];
      for (const [name, value] of parsed.searchParams.entries()) {
        if (!re.test(`${name}=${value}`)) keep.push([name, value]);
      }
      parsed.search = "";
      for (const [name, value] of keep) parsed.searchParams.append(name, value);
    } else if (directive.startsWith("~")) {
      const names = directive.slice(1).split("|").filter(Boolean);
      for (const name of [...parsed.searchParams.keys()]) {
        if (!names.includes(name)) parsed.searchParams.delete(name);
      }
    } else {
      for (const name of directive.split("|").filter(Boolean)) parsed.searchParams.delete(name);
    }
    const next = parsed.href;
    return next !== url ? next : null;
  } catch {
    return null;
  }
}

/* --------------------------------------------------- scriptlet injection */

async function injectScriptlets(tabId, host) {
  try {
    if (!cosmeticEngine) return;
    const flags = netEngine ? netEngine.cosmeticExceptions(host) : {};
    const payload = cosmeticEngine.compile(host, flags);
    if (!payload.scriptlets.length) return;
    await browser.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      injectImmediately: true,
      func: jadsScriptletBootstrap,
      args: [payload.scriptlets.map((s) => ({ name: s.name, args: s.args }))],
    });
  } catch {
    /* restricted page */
  }
}

/* ------------------------------------------------------ request pipeline */

browser.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (!settings.enabled || !netEngine) return {};
    let host = "";
    let siteHost = "";
    try {
      host = new URL(details.url).hostname;
      siteHost = siteHostOf(details);
    } catch {
      return {};
    }

    if (details.type === "main_frame") {
      tabState.set(details.tabId, { url: details.url, host, blocked: 0 });
      updateBadge(details.tabId);
    }

    const result = netEngine.match({
      url: details.url,
      type: details.type,
      siteHost,
      method: details.method,
    });
    rememberMatch(details.requestId, { result, siteHost, host });

    if (result.blocked) {
      recordBlocked(details, siteHost, result.redirect ? "redirect" : "block", result.rule);
      if (result.redirect) {
        const url = redirectURL(result.redirect, (p) => browser.runtime.getURL(p));
        if (url) return { redirectUrl: url };
      }
      return { cancel: true };
    }
    if (result.removeparams && result.removeparams.length) {
      let next = details.url;
      for (const directive of result.removeparams) {
        const stripped = strippedUrl(next, directive);
        if (stripped) next = stripped;
      }
      if (next !== details.url) return { redirectUrl: next };
    }
    return {};
  },
  { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
  ["blocking"],
);

/* ------------------------------------------------ request header pipeline */

browser.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (!settings.enabled || !netEngine) return {};
    const remembered = matchResults.get(details.requestId);
    if (!remembered) return {};
    const { result } = remembered;
    const hasCookie = result.cookies && result.cookies.length;
    const hasRemove = result.removeHeaders && result.removeHeaders.request.length;
    if (!hasCookie && !hasRemove) return {};

    const headers = (details.requestHeaders || []).map((h) => ({ ...h }));
    const output = [];
    for (const header of headers) {
      const name = String(header.name || "").toLowerCase();
      if (name === "cookie" && hasCookie) {
        const kept = filterCookieHeader(header.value, result.cookies);
        if (kept) output.push({ ...header, value: kept });
        continue;
      }
      if (hasRemove && result.removeHeaders.request.some((h) => h.toLowerCase() === name)) {
        continue;
      }
      output.push(header);
    }
    return { requestHeaders: output };
  },
  { urls: ["http://*/*", "https://*/*"] },
  ["blocking", "requestHeaders"],
);

/** @param {string} value cookie header @param {string[]} cookies rules */
function filterCookieHeader(value, cookies) {
  const parts = String(value || "").split(";").map((s) => s.trim()).filter(Boolean);
  const kept = parts.filter((part) => {
    const name = part.split("=")[0].trim();
    return !cookies.some((rule) => cookieRuleName(rule) === name);
  });
  return kept.join("; ") || null;
}

function cookieRuleName(rule) {
  return String(rule).split(";")[0].split("=")[0].trim();
}

/* ----------------------------------------------- response header pipeline */

browser.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (!settings.enabled || !netEngine) return {};
    const remembered = matchResults.get(details.requestId);
    const result = remembered?.result;
    const headers = (details.responseHeaders || []).map((h) => ({ ...h }));

    let modified = false;
    const responseActions = [];

    if (result) {
      // $csp — append the policy on documents.
      if (result.csp && (details.type === "main_frame" || details.type === "sub_frame")) {
        headers.push({ name: "Content-Security-Policy", value: result.csp });
        modified = true;
      }
      // $cookie — drop Set-Cookie for matching names.
      if (result.cookies && result.cookies.length) {
        const kept = headers.filter(
          (h) =>
            String(h.name).toLowerCase() !== "set-cookie" ||
            !result.cookies.some((rule) => {
              const name = cookieRuleName(rule);
              return String(h.value || "").trim().startsWith(name + "=");
            }),
        );
        if (kept.length !== headers.length) {
          headers.length = 0;
          headers.push(...kept);
          modified = true;
        }
      }
      // $removeheader (response)
      if (result.removeHeaders?.response?.length) {
        const kept = headers.filter(
          (h) => !result.removeHeaders.response.some((name) => name.toLowerCase() === String(h.name).toLowerCase()),
        );
        if (kept.length !== headers.length) {
          headers.length = 0;
          headers.push(...kept);
          modified = true;
        }
      }
      // Response body rewriting.
      const wantsBody =
        (result.replaces && result.replaces.length) ||
        (cosmeticEngine && (details.type === "main_frame" || details.type === "sub_frame"));
      if (wantsBody) {
        tryFilterResponse(details, result, remembered?.siteHost);
        matchResults.delete(details.requestId);
      }
    }

    if (modified) return { responseHeaders: headers };
    return {};
  },
  { urls: ["http://*/*", "https://*/*"] },
  ["blocking", "responseHeaders"],
);

const MAX_BODY_BYTES = 15 * 1024 * 1024;

/** Wire the response through a stream filter when body rewriting applies. */
function tryFilterResponse(details, result, siteHost) {
  try {
    const contentType = String(
      (details.responseHeaders || []).find((h) => String(h.name).toLowerCase() === "content-type")?.value || "",
    );
    const lengthHeader = (details.responseHeaders || []).find(
      (h) => String(h.name).toLowerCase() === "content-length",
    )?.value;
    const size = Number(lengthHeader) || 0;
    if (size > MAX_BODY_BYTES) return;

    let replaces = result.replaces || [];
    let htmlRules = [];
    const isHtml = /text\/html/i.test(contentType);
    if (isHtml && cosmeticEngine && (details.type === "main_frame" || details.type === "sub_frame") && siteHost) {
      htmlRules = cosmeticEngine.compile(siteHost).htmlRules;
    }
    const isTextual = isHtml || /^(text\/(plain|css|javascript)|application\/(json|javascript|xml))/i.test(contentType);
    if (!replaces.length && !htmlRules.length) return;
    if (replaces.length && !isTextual) replaces = [];

    const filter = browser.webRequest.filterResponseData(details.requestId);
    const charset = /charset=([\w-]+)/i.exec(contentType)?.[1] || "utf-8";
    let decoder;
    try {
      decoder = new TextDecoder(charset);
    } catch {
      decoder = new TextDecoder("utf-8");
    }
    const encoder = new TextEncoder();
    let body = "";
    filter.ondata = (event) => {
      body += decoder.decode(event.data, { stream: true });
    };
    filter.onstop = () => {
      try {
        body += decoder.decode();
        let out = body;
        if (htmlRules.length) out = applyHtmlFilters(out, htmlRules).html;
        if (replaces.length) out = applyReplacements(out, replaces).body;
        if (out !== body) {
          recordBlocked(details, siteHost, "rewrite", null);
        }
        filter.write(encoder.encode(out));
      } catch {
        /* on any error write the original body */
        try {
          filter.write(encoder.encode(body));
        } catch {
          /* ignore */
        }
      }
      filter.close();
    };
    filter.onerror = () => {
      try {
        filter.close();
      } catch {
        /* ignore */
      }
    };
  } catch {
    /* stream filter unavailable for this request */
  }
}

/* ------------------------------------------------------------- cosmetics */

async function injectFrameCSS(tabId, frameId, css) {
  if (!css) return true;
  const chunks = css.split("\n").filter(Boolean);
  for (let i = 0; i < chunks.length; i += 40) {
    const part = chunks.slice(i, i + 40).join("\n");
    try {
      await browser.scripting.insertCSS({ target: { tabId, frameIds: [frameId] }, css: part, origin: "USER" });
    } catch {
      return false;
    }
  }
  return true;
}

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "loading" || !tab?.url) return;
  if (!/^https?:/i.test(tab.url)) return;
  updateBadge(tabId);
  // Scriptlets must run before page scripts; tabs.onUpdated "loading" +
  // injectImmediately proved to beat inline scripts in practice.
  let host = "";
  try {
    host = new URL(tab.url).hostname;
  } catch {
    return;
  }
  injectScriptlets(tabId, host);
});

browser.tabs.onRemoved.addListener((tabId) => {
  tabState.delete(tabId);
});

/* ---------------------------------------------------------------- popups */

browser.webNavigation.onCreatedNavigationTarget.addListener((details) => {
  if (!settings.enabled || !netEngine) return;
  let siteHost = "";
  try {
    const source = tabState.get(details.sourceTabId);
    siteHost = source?.host || "";
  } catch {
    siteHost = "";
  }
  const result = netEngine.matchPopup({ url: details.url, siteHost });
  if (result.blocked) {
    recordBlocked({ tabId: details.tabId, url: details.url, type: "popup" }, siteHost, "popup", result.rule);
    browser.tabs.update(details.tabId, { url: "about:blank" }).catch(() => {});
  }
});

/* --------------------------------------------------------------- alarms */

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "jads.update") {
    if (settings.autoUpdate !== false) {
      filters
        .updateAllRemote()
        .then(() => buildEngines())
        .catch(() => {});
    }
  }
});

/* ------------------------------------------------------------ message API */

function ok(data) {
  return { ok: true, data };
}

function fail(error) {
  return { ok: false, error: { message: error?.message || String(error), code: error?.code } };
}

browser.runtime.onMessage.addListener((message, sender) => {
  const type = message?.type;
  const payload = message?.payload || {};
  const done = (promise) => promise.then(ok, fail);

  switch (type) {
    case "ads:cosmetics": {
      return done(
        (async () => {
          if (!settings.enabled || !cosmeticEngine) return { extended: [], cssInjectExt: [] };
          const host = String(payload.host || "");
          const path = String(payload.path || "/");
          const flags = netEngine ? netEngine.cosmeticExceptions(host) : {};
          const compiled = cosmeticEngine.compile(host, { ...flags, path });
          // Standard selectors + CSS injections go in as USER-origin CSS.
          const css = [compiled.hideCSS, compiled.cssInject.join("\n")].filter(Boolean).join("\n");
          let cssInjected = true;
          if (css && sender.tab?.id != null && sender.frameId != null) {
            cssInjected = await injectFrameCSS(sender.tab.id, sender.frameId, css);
          }
          return {
            extended: compiled.extended,
            cssInjectExt: compiled.cssInjectExt,
            extendedFallbackCSS: cssInjected ? null : css,
          };
        })(),
      );
    }
    case "ads:state": {
      return done(
        (async () => {
          // Prefer the active web tab; the popup may also be opened as its
          // own tab, in which case fall back to the most recently used
          // http(s) tab.
          const webTabs = await browser.tabs.query({ url: ["http://*/*", "https://*/*"] });
          let tab = webTabs.find((t) => t.active) || null;
          if (!tab) {
            webTabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
            tab = webTabs[0] || null;
          }
          let host = "";
          let state = null;
          let allowed = false;
          if (tab?.url && /^https?:/i.test(tab.url)) {
            try {
              host = new URL(tab.url).hostname;
            } catch {
              host = "";
            }
            state = tabState.get(tab.id) || null;
            allowed = netEngine ? netEngine.isAllowed(host.replace(/^www\./, "")) : false;
          }
          return {
            host,
            blockedOnPage: state?.blocked || 0,
            allowed,
            enabled: settings.enabled !== false,
            ready: !!netEngine,
            engineStats: filters.stats(),
            buildError: lastBuildError,
          };
        })(),
      );
    }
    case "ads:toggleSite": {
      return done(
        (async () => {
          const host = String(payload.host || "").toLowerCase().replace(/^www\./, "");
          if (!host) throw new Error("دامنه‌ای برای تغییر وضعیت نبود.");
          const allowlist = new Set(settings.allowlist || []);
          if (allowlist.has(host)) allowlist.delete(host);
          else allowlist.add(host);
          settings = await filters.saveSettings({ allowlist: Array.from(allowlist) });
          await buildEngines();
          return { allowed: allowlist.has(host) };
        })(),
      );
    }
    case "settings:get": {
      return done(
        (async () => {
          settings = await filters.loadSettings();
          return settings;
        })(),
      );
    }
    case "settings:set": {
      return done(
        (async () => {
          const patch = payload || {};
          const needsRebuild = ["lists", "customLists", "customRules", "allowlist"].some((k) => k in patch);
          settings = await filters.saveSettings(patch);
          if (needsRebuild) await buildEngines();
          return settings;
        })(),
      );
    }
    case "filters:catalog": {
      return done(
        (async () => {
          const { FILTER_CATALOG, BUNDLED_LISTS } = await import("../modules/catalog.js");
          const current = await filters.loadSettings();
          return { catalog: FILTER_CATALOG, bundled: BUNDLED_LISTS, settings: current };
        })(),
      );
    }
    case "filters:updateAll": {
      return done(filters.updateAllRemote());
    }
    case "filters:updateOne": {
      return done(
        (async () => {
          const result = await filters.updateSubscription(payload);
          await buildEngines();
          return result;
        })(),
      );
    }
    case "stats:get": {
      return done(
        (async () => ({ stats: await loadStats(), log: settings.keepLog === false ? [] : logRing.slice(-150).reverse() }))(),
      );
    }
    case "engine:rebuild": {
      return done(buildEngines());
    }
    case "debug:match": {
      return done(
        (async () => {
          if (!netEngine) return { ready: false };
          const result = netEngine.match({
            url: String(payload.url || ""),
            type: String(payload.type || "script"),
            siteHost: String(payload.siteHost || ""),
          });
          return {
            ready: true,
            blocked: result.blocked,
            rule: result.rule?.source || null,
            removeparams: result.removeparams,
            settingsEcho: settings.customRules?.slice(0, 200) || "",
          };
        })(),
      );
    }
    default:
      return undefined;
  }
});

/* ------------------------------------------------------------------ boot */

let lastBuildError = null;

async function buildEngines() {
  try {
    const stats = await filters.buildEngine();
    netEngine = filters.getNetworkEngine();
    cosmeticEngine = filters.getCosmeticEngine();
    lastBuildError = null;
    return stats;
  } catch (err) {
    lastBuildError = String(err?.message || err);
    throw err;
  }
}

(async () => {
  settings = await filters.loadSettings();
  await browser.alarms.clear("jads.update");
  await browser.alarms.create("jads.update", { periodInMinutes: 60 * 24 });
  buildEngines().catch(() => {
    /* retried on next browser restart or user action */
  });
})();
