/**
 * J Font — background service.
 *
 * Owns the font registry (bundled + custom) and the per-domain rules,
 * and answers the content script's document_start query synchronously
 * enough to inject @font-face before first paint.
 */
import { createKV } from "../core/storage/kv.js";
import { createFontManager, KEYS } from "../modules/fonts.js";

const kv = createKV(browser.storage.local);
const fonts = createFontManager(kv);

const DEFAULT_SETTINGS = {
  badgeEnabled: true,
  lang: "fa",
  theme: "system",
};

let settings = { ...DEFAULT_SETTINGS };

async function loadSettings() {
  const stored = await kv.get(KEYS.settings, {});
  settings = { ...DEFAULT_SETTINGS, ...stored };
  return settings;
}

/* ----------------------------------------------------------------- badge */

async function updateBadgeForTab(tabId, url) {
  try {
    let active = false;
    if (/^https?:/i.test(url || "")) {
      let host = "";
      try {
        host = new URL(url).hostname;
      } catch {
        host = "";
      }
      if (host) {
        const rule = await fonts.ruleForHost(host);
        active = !!rule;
      }
    }
    const text = settings.badgeEnabled && active ? "Aa" : "";
    await browser.action.setBadgeText({ tabId, text });
    if (text) {
      await browser.action.setBadgeBackgroundColor({ tabId, color: "#0a7384" });
      await browser.action.setBadgeTextColor?.({ tabId, color: "#ffffff" });
    }
  } catch {
    /* ignore */
  }
}

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab?.url) {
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
    case "fonts:forHost": {
      return done(
        (async () => {
          const rule = await fonts.ruleForHost(String(payload.host || ""));
          if (!rule) return { rule: null, css: "" };
          const all = await fonts.listFonts();
          return { rule, css: fonts.buildCSS(rule, all) };
        })(),
      );
    }
    case "fonts:state": {
      return done(
        (async () => {
          const tabs = await browser.tabs.query({ active: true, currentWindow: true });
          const tab = tabs[0];
          let host = "";
          let rule = null;
          if (tab?.url && /^https?:/i.test(tab.url)) {
            try {
              host = new URL(tab.url).hostname;
            } catch {
              host = "";
            }
            if (host) rule = await fonts.ruleForHost(host);
          }
          const [allFonts, rules] = await Promise.all([fonts.listFonts(), fonts.listRules()]);
          return { host, rule, fonts: allFonts, rules, settings, customCount: (await fonts.listCustomFonts()).length };
        })(),
      );
    }
    case "fonts:setRule": {
      return done(
        (async () => {
          const allFonts = await fonts.listFonts();
          if (!allFonts.some((f) => f.id === String(payload.fontId || ""))) {
            throw new Error("فونت انتخاب‌شده وجود ندارد.");
          }
          const existingRules = await fonts.listRules();
          const match = existingRules.find((r) => r.host === String(payload.host || "").trim().toLowerCase());
          const input = {
            host: payload.host,
            mode: payload.mode === "exact" ? "exact" : "subdomains",
            fontId: payload.fontId,
            weight: payload.weight,
            size: payload.size,
            lineHeight: payload.lineHeight,
            rtl: !!payload.rtl,
            digits: !!payload.digits,
            enabled: payload.enabled !== false,
          };
          const saved = match
            ? await fonts.updateRule(match.id, input)
            : await fonts.addRule(input);
          const tabs = await browser.tabs.query({ active: true, currentWindow: true });
          if (tabs[0]) await updateBadgeForTab(tabs[0].id, tabs[0].url);
          return saved;
        })(),
      );
    }
    case "fonts:removeRule": {
      return done(
        (async () => {
          const rules = await fonts.listRules();
          const match = rules.find((r) => r.host === String(payload.host || ""));
          if (!match) throw new Error("قانون فونت پیدا نشد.");
          return fonts.removeRule(match.id);
        })(),
      );
    }
    case "fonts:toggleRule": {
      return done(
        (async () => {
          const rules = await fonts.listRules();
          const match = rules.find((r) => r.host === String(payload.host || ""));
          if (!match) throw new Error("قانون فونت پیدا نشد.");
          return fonts.updateRule(match.id, { enabled: !match.enabled });
        })(),
      );
    }
    case "fonts:addCustomFont": {
      return done(
        (async () => {
          const record = await fonts.addCustomFont(payload);
          return { id: record.id, name: record.name, size: record.size, type: record.type, source: "custom", family: record.family };
        })(),
      );
    }
    case "fonts:removeCustomFont": {
      return done(fonts.removeCustomFont(String(payload.id || "")));
    }
    case "fonts:customFonts": {
      return done(
        (async () => {
          const custom = await fonts.listCustomFonts();
          return custom.map((f) => ({
            id: f.id,
            name: f.name,
            family: f.family,
            type: f.type,
            size: f.size,
            addedAt: f.addedAt,
            dataUrl: f.dataUrl,
          }));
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
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  if (tabs[0]) updateBadgeForTab(tabs[0].id, tabs[0].url).catch(() => {});
})();
