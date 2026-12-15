/**
 * J Agent — background service.
 *
 * Two override layers, exactly as in the original J Toolbox mechanism:
 *  1. HTTP header rewrite via blocking webRequest (authoritative),
 *  2. best-effort MAIN-world navigator override via scripting.executeScript
 *     at document start (Firefox cannot guarantee it beats every inline
 *     script; the HTTP header always wins at the network level).
 */
import "../db-config.js";
import { createKV } from "../core/storage/kv.js";
import { normalizeHostname } from "../core/utils/domain.js";
import { createDomainRepository, findRuleForHost } from "../modules/rules.js";
import { ensureUAProfiles, platformString, guessPlatform } from "../modules/profiles.js";
import { KEYS } from "../constants.js";

const kv = createKV(browser.storage.local);
const domainRepo = createDomainRepository(kv);

const DEFAULT_SETTINGS = {
  badgeEnabled: true,
  jsOverride: true,
  lang: "fa",
  theme: "system",
};

/** @type {any[]} */ let ruleCache = [];
/** @type {Map<string, any>} */ let profileMap = new Map();
let settings = { ...DEFAULT_SETTINGS };

/* --------------------------------------------------------------- settings */

async function loadSettings() {
  const stored = await kv.get(KEYS.settings, {});
  settings = { ...DEFAULT_SETTINGS, ...stored };
  return settings;
}

/* ------------------------------------------------------------ rule cache */

async function refreshCache() {
  const [rules, profiles] = await Promise.all([domainRepo.list(), ensureUAProfiles(kv)]);
  ruleCache = rules;
  profileMap = new Map(profiles.map((p) => [p.id, p]));
}

function isSupportedURL(url) {
  return /^https?:/i.test(url || "");
}

/* ----------------------------------------------------------------- badge */

async function updateBadgeForTab(tabId, url) {
  try {
    let active = false;
    if (isSupportedURL(url)) {
      const host = new URL(url).hostname;
      active = !!findRuleForHost(ruleCache, host);
    }
    const text = settings.badgeEnabled && active ? "UA" : "";
    await browser.action.setBadgeText({ tabId, text });
    if (text) {
      await browser.action.setBadgeBackgroundColor({ tabId, color: "#54349c" });
      await browser.action.setBadgeTextColor?.({ tabId, color: "#ffffff" });
    }
  } catch {
    /* tab may be gone */
  }
}

/* ------------------------------------------------------ header UA rewrite */

browser.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (!ruleCache.length) return {};
    let host = "";
    try {
      host = new URL(details.url).hostname;
    } catch {
      return {};
    }
    const rule = findRuleForHost(ruleCache, host);
    if (!rule) return {};
    const profile = profileMap.get(rule.uaProfileId);
    if (!profile) return {};
    const headers = (details.requestHeaders || []).map((h) => ({ ...h }));
    let replaced = false;
    for (const h of headers) {
      if (String(h.name).toLowerCase() === "user-agent") {
        h.value = profile.ua;
        replaced = true;
      }
    }
    if (!replaced) headers.push({ name: "User-Agent", value: profile.ua });
    return { requestHeaders: headers };
  },
  { urls: ["http://*/*", "https://*/*"] },
  ["blocking", "requestHeaders"],
);

/* --------------------------------------------------- JS-visible UA override */

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "loading" || !tab?.url) return;
  if (!settings.jsOverride) return;
  if (!isSupportedURL(tab.url)) return;
  let host = "";
  try {
    host = new URL(tab.url).hostname;
  } catch {
    return;
  }
  const rule = findRuleForHost(ruleCache, host);
  if (!rule) return;
  const profile = profileMap.get(rule.uaProfileId);
  if (!profile) return;
  const appVersion = profile.ua.replace(/^Mozilla\//, "");
  const platform = platformString(profile.platform, profile.ua);
  browser.scripting
    .executeScript({
      target: { tabId },
      world: "MAIN",
      injectImmediately: true,
      func: (args) => {
        try {
          Object.defineProperty(navigator, "userAgent", { get: () => args.ua, configurable: true });
          Object.defineProperty(navigator, "appVersion", { get: () => args.appVersion, configurable: true });
          Object.defineProperty(navigator, "platform", { get: () => args.platform, configurable: true });
          Object.defineProperty(navigator, "vendor", { get: () => args.vendor, configurable: true });
        } catch {
          /* some navigators are locked */
        }
      },
      args: [
        {
          ua: profile.ua,
          appVersion,
          platform,
          vendor: /Chrome|Edg/.test(profile.ua) ? "Google Inc." : "",
        },
      ],
    })
    .catch(() => {});
});

/* --------------------------------------------------------------- tab wire */

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "loading" && tab?.url) {
    updateBadgeForTab(tabId, tab.url).catch(() => {});
  }
});

browser.tabs.onActivated.addListener((activeInfo) => {
  browser.tabs
    .get(activeInfo.tabId)
    .then((tab) => updateBadgeForTab(tab.id, tab.url))
    .catch(() => {});
});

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
    case "agent:state": {
      return done(
        (async () => {
          const tabs = await browser.tabs.query({ active: true, currentWindow: true });
          const tab = tabs[0];
          let host = "";
          let rule = null;
          let profile = null;
          if (tab?.url && isSupportedURL(tab.url)) {
            host = normalizeHostname(new URL(tab.url).hostname);
            rule = findRuleForHost(ruleCache, host);
            profile = rule ? profileMap.get(rule.uaProfileId) || null : null;
          }
          return {
            host,
            rule,
            profile,
            profiles: Array.from(profileMap.values()),
            settings,
          };
        })(),
      );
    }
    case "agent:setRule": {
      return done(
        (async () => {
          const checkHost = normalizeHostname(payload.host);
          if (!checkHost) throw new Error("دامنه معتبر نیست.");
          const existing = await domainRepo.findByHost(checkHost);
          const input = {
            host: checkHost,
            mode: payload.mode === "exact" ? "exact" : "subdomains",
            uaProfileId: String(payload.uaProfileId || ""),
            enabled: payload.enabled !== false,
            note: payload.note || "",
          };
          if (!profileMap.has(input.uaProfileId)) throw new Error("پروفایل انتخاب‌شده وجود ندارد.");
          const saved = existing
            ? await domainRepo.update(existing.id, input)
            : await domainRepo.addRule(input);
          await refreshCache();
          const tabs = await browser.tabs.query({ active: true, currentWindow: true });
          if (tabs[0]) await updateBadgeForTab(tabs[0].id, tabs[0].url);
          return saved;
        })(),
      );
    }
    case "agent:removeRule": {
      return done(
        (async () => {
          const targetHost = normalizeHostname(payload.host);
          const matched = (await domainRepo.findByHost(targetHost)) || findRuleForHost(ruleCache, targetHost);
          const result = matched ? await domainRepo.remove(matched.id) : await domainRepo.removeByHost(targetHost);
          await refreshCache();
          const tabs = await browser.tabs.query({ active: true, currentWindow: true });
          if (tabs[0]) await updateBadgeForTab(tabs[0].id, tabs[0].url);
          return result;
        })(),
      );
    }
    case "agent:toggleRule": {
      return done(
        (async () => {
          const targetHost = normalizeHostname(payload.host);
          const existing = (await domainRepo.findByHost(targetHost)) || findRuleForHost(ruleCache, targetHost);
          if (!existing) throw new Error("No rule registered for this domain.");
          const updated = await domainRepo.toggle(existing.id);
          await refreshCache();
          const tabs = await browser.tabs.query({ active: true, currentWindow: true });
          if (tabs[0]) await updateBadgeForTab(tabs[0].id, tabs[0].url);
          return updated;
        })(),
      );
    }
    case "agent:rules": {
      return domainRepo.list().then(ok, fail);
    }
    case "agent:profiles": {
      return ensureUAProfiles(kv).then(ok, fail);
    }
    case "agent:saveProfile": {
      return done(
        (async () => {
          const m = await import("../modules/profiles.js");
          const next = await (payload._delete
            ? m.deleteUAProfile(kv, payload.id)
            : m.saveUAProfile(kv, payload));
          await refreshCache();
          return next;
        })(),
      );
    }
    case "agent:resetProfile": {
      return done(
        (async () => {
          const m = await import("../modules/profiles.js");
          const next = await m.resetUAProfile(kv, String(payload.id));
          await refreshCache();
          return next;
        })(),
      );
    }
    case "agent:export": {
      return domainRepo.exportRules().then(ok, fail);
    }
    case "agent:import": {
      return done(
        (async () => {
          const result = await domainRepo.importRules(payload.rows);
          await refreshCache();
          return result;
        })(),
      );
    }
    case "settings:get": {
      return Promise.resolve(settings).then(ok, fail);
    }
    case "settings:set": {
      return done(
        (async () => {
          const stored = await kv.get(KEYS.settings, {});
          const next = { ...DEFAULT_SETTINGS, ...stored, ...(payload || {}) };
          await kv.set(KEYS.settings, next);
          settings = next;
          const tabs = await browser.tabs.query({});
          for (const tab of tabs) await updateBadgeForTab(tab.id, tab.url);
          return next;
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
  await refreshCache();
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  if (tabs[0]) updateBadgeForTab(tabs[0].id, tabs[0].url).catch(() => {});
})();
