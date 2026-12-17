/**
 * J Font background script (Firefox MV3).
 * Stores font settings & per-site overrides, builds stylesheets via pure fonts.js,
 * and pushes live re-injection to open tabs.
 */
import { createKV } from "../core/storage/kv.js";
import { normalizeHostname } from "../core/utils/domain.js";
import {
  BUNDLED_FONTS,
  DEFAULT_FONT_SETTINGS,
  resolveFontForHost,
  buildInjectedCSS,
} from "../modules/fonts.js";

const kv = createKV(browser.storage.local);
const SETTINGS_KEY = "jfont.settings";

let settings = { ...DEFAULT_FONT_SETTINGS };

async function load() {
  const saved = await kv.get(SETTINGS_KEY, DEFAULT_FONT_SETTINGS);
  settings = { ...DEFAULT_FONT_SETTINGS, ...(saved || {}) };
}

const ready = load();

function hostOf(url) {
  if (!url || !/^https?:\/\//i.test(url)) return "";
  return normalizeHostname(url);
}

async function broadcastToTabs() {
  try {
    const tabs = await browser.tabs.query({ url: ["http://*/*", "https://*/*"] });
    for (const tab of tabs) {
      const host = hostOf(tab.url);
      if (!host) continue;
      const resolved = resolveFontForHost(host, settings);
      const css = buildInjectedCSS(resolved, browser.runtime.getURL);
      browser.tabs.sendMessage(tab.id, { type: "font:reapply", css }).catch(() => {});
    }
  } catch {
    // Ignore tab broadcast errors
  }
}

async function handle(type, payload = {}) {
  await ready;
  switch (type) {
    case "settings:get":
      return { ...settings };
    case "settings:set": {
      settings = { ...settings, ...(payload || {}) };
      await kv.set(SETTINGS_KEY, settings);
      await broadcastToTabs();
      return { ...settings };
    }
    case "font:state": {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      const host = hostOf(tab?.url || "");
      const resolved = resolveFontForHost(host, settings);
      return {
        host,
        resolved,
        presets: BUNDLED_FONTS,
        settings: { ...settings },
      };
    }
    case "font:cssForUrl": {
      const host = hostOf(payload.url || "");
      const resolved = resolveFontForHost(host, settings);
      return { css: buildInjectedCSS(resolved, browser.runtime.getURL) };
    }
    case "font:toggleSite": {
      const host = normalizeHostname(payload.host || "");
      if (!host) throw new Error("Invalid domain.");
      const resolved = resolveFontForHost(host, settings);
      const nextEnabled = !resolved.active;
      const rules = [...(settings.rules || [])];
      const idx = rules.findIndex((r) => r.host === host);
      if (idx >= 0) {
        rules[idx] = { ...rules[idx], enabled: nextEnabled };
      } else {
        rules.unshift({
          id: `jf-${Date.now()}`,
          host,
          mode: "subdomains",
          fontId: settings.defaultFontId,
          scalePercent: settings.scalePercent,
          enabled: nextEnabled,
        });
      }
      settings = { ...settings, rules };
      await kv.set(SETTINGS_KEY, settings);
      await broadcastToTabs();
      return { settings, resolved: resolveFontForHost(host, settings) };
    }
    case "font:setRule": {
      const host = normalizeHostname(payload.host || "");
      if (!host) throw new Error("Invalid domain.");
      const rules = [...(settings.rules || [])];
      const existingIdx = rules.findIndex((r) => r.host === host);
      const nextRule = {
        id: existingIdx >= 0 ? rules[existingIdx].id : `jf-${Date.now()}`,
        host,
        mode: payload.mode === "exact" ? "exact" : "subdomains",
        fontId: payload.fontId || settings.defaultFontId,
        scalePercent: Number(payload.scalePercent) || settings.scalePercent,
        enabled: payload.enabled !== false,
      };
      if (existingIdx >= 0) rules[existingIdx] = nextRule;
      else rules.unshift(nextRule);
      settings = { ...settings, rules };
      await kv.set(SETTINGS_KEY, settings);
      await broadcastToTabs();
      return nextRule;
    }
    case "font:removeRule": {
      const host = normalizeHostname(payload.host || "");
      settings = { ...settings, rules: (settings.rules || []).filter((r) => r.host !== host) };
      await kv.set(SETTINGS_KEY, settings);
      await broadcastToTabs();
      return { ok: true };
    }
    case "font:stateForHost": {
      const host = normalizeHostname(payload.host || "");
      const resolved = resolveFontForHost(host, settings);
      return {
        installed: true,
        host,
        resolved,
        presets: BUNDLED_FONTS,
        enabled: settings.enabled === true,
        enableOnAiSites: settings.enableOnAiSites !== false,
        defaultFontId: settings.defaultFontId,
        scalePercent: settings.scalePercent,
      };
    }
    case "font:openOptions": {
      await browser.runtime.openOptionsPage();
      return { opened: true };
    }
    default:
      throw new Error(`Unknown message type: ${type}`);
  }
}

browser.runtime.onMessage.addListener((message) => {
  if (!message || typeof message.type !== "string") return undefined;
  return handle(message.type, message.payload)
    .then((data) => ({ ok: true, data }))
    .catch((err) => ({ ok: false, error: { message: err?.message || String(err) } }));
});

const ALLOWED_EXTERNAL_IDS = new Set([
  "jtools-rtl@jdevloper.id",
  "jtools-agent@jdevloper.id",
  "jtools-appdet@jdevloper.id",
]);

if (browser.runtime.onMessageExternal) {
  browser.runtime.onMessageExternal.addListener((message, sender) => {
    if (sender?.id && !ALLOWED_EXTERNAL_IDS.has(sender.id)) {
      return Promise.resolve({ ok: false, error: { message: "Untrusted extension caller" } });
    }
    if (!message || typeof message.type !== "string") return undefined;
    return handle(message.type, message.payload)
      .then((data) => ({ ok: true, data }))
      .catch((err) => ({ ok: false, error: { message: err?.message || String(err) } }));
  });
}
