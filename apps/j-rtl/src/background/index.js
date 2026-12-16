/**
 * J RTL — Background service (Firefox MV3).
 * Resolves RTL profiles strictly for supported AI/chat platforms and user custom sites,
 * pulls remote profile updates from GitHub without updating the extension package,
 * and communicates interactively with J Font (`jtools-font@jdevloper.id`) for web font styling.
 */
import { createKV } from "../core/storage/kv.js";
import { normalizeHostname } from "../core/utils/domain.js";
import {
  JFONT_EXTENSION_ID,
  DEFAULT_RTL_SETTINGS,
  getEffectiveProfiles,
  resolveRtlForHost,
  buildRtlCSS,
  parseRemoteProfilesManifest,
} from "../modules/rtl.js";

const kv = createKV(browser.storage.local);
const SETTINGS_KEY = "jrtl.settings";

let settings = { ...DEFAULT_RTL_SETTINGS };
let bundledProfiles = [];

async function loadBundledProfiles() {
  if (bundledProfiles.length) return bundledProfiles;
  const res = await fetch(browser.runtime.getURL("src/profiles/rtl-profiles.json"));
  const json = await res.json();
  bundledProfiles = Array.isArray(json.profiles) ? json.profiles : [];
  return bundledProfiles;
}

async function loadSettings() {
  await loadBundledProfiles();
  const saved = await kv.get(SETTINGS_KEY, DEFAULT_RTL_SETTINGS);
  settings = { ...DEFAULT_RTL_SETTINGS, ...(saved || {}) };
  return settings;
}

const ready = loadSettings();

function hostOf(url) {
  if (!url || !/^https?:\/\//i.test(url)) return "";
  return normalizeHostname(url);
}

function buildContentPayload(url) {
  const host = hostOf(url);
  const resolved = resolveRtlForHost(host, bundledProfiles, settings);
  const css = buildRtlCSS(resolved, settings);
  return {
    host,
    supported: resolved.supported,
    active: resolved.active,
    source: resolved.source,
    autoRTL: settings.autoRTL !== false,
    preserveMathLtr: settings.preserveMathLtr !== false,
    threshold: Number(settings.rtlThreshold || 0.25),
    messageSelectors: resolved.profile?.messageSelectors || [],
    inputSelectors: resolved.profile?.inputSelectors || ["textarea", "[contenteditable=\"true\"]"],
    css,
  };
}

async function broadcastToTabs() {
  try {
    const tabs = await browser.tabs.query({ url: ["http://*/*", "https://*/*"] });
    for (const tab of tabs) {
      if (!tab.url) continue;
      const payload = buildContentPayload(tab.url);
      browser.tabs.sendMessage(tab.id, { type: "rtl:reapply", payload }).catch(() => {});
    }
  } catch {
    // Ignore restricted tabs
  }
}

async function queryJFontForHost(host) {
  try {
    const res = await browser.runtime.sendMessage(JFONT_EXTENSION_ID, {
      type: "font:stateForHost",
      payload: { host },
    });
    if (res?.ok && res.data) {
      return { installed: true, ...res.data };
    }
    return { installed: false };
  } catch {
    return { installed: false };
  }
}

async function openJFontExtension() {
  try {
    const res = await browser.runtime.sendMessage(JFONT_EXTENSION_ID, {
      type: "font:openOptions",
      payload: {},
    });
    if (res?.ok) return { opened: true };
  } catch {
    // Fallback if J Font external messaging unavailable
  }
  return { opened: false, needsJFont: true };
}

async function handle(type, payload = {}) {
  await ready;
  switch (type) {
    case "settings:get":
      return {
        ...settings,
        effectiveProfiles: getEffectiveProfiles(bundledProfiles, settings),
      };
    case "settings:set": {
      settings = { ...settings, ...(payload || {}) };
      await kv.set(SETTINGS_KEY, settings);
      await broadcastToTabs();
      return {
        ...settings,
        effectiveProfiles: getEffectiveProfiles(bundledProfiles, settings),
      };
    }
    case "rtl:configForUrl":
      return buildContentPayload(payload.url || "");
    case "rtl:state": {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      const host = hostOf(tab?.url || "");
      const resolved = resolveRtlForHost(host, bundledProfiles, settings);
      const jfont = await queryJFontForHost(host);
      return {
        host,
        resolved,
        jfont,
        effectiveProfiles: getEffectiveProfiles(bundledProfiles, settings),
        settings: { ...settings },
      };
    }
    case "rtl:toggleProfile": {
      const id = String(payload.id || "").trim();
      const set = new Set(settings.disabledProfileIds || []);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      settings = { ...settings, disabledProfileIds: Array.from(set) };
      await kv.set(SETTINGS_KEY, settings);
      await broadcastToTabs();
      return { effectiveProfiles: getEffectiveProfiles(bundledProfiles, settings) };
    }
    case "rtl:saveCustomSite": {
      const host = normalizeHostname(payload.host || "");
      if (!host) throw new Error("Invalid domain.");
      const list = [...(settings.customSites || [])];
      const idx = list.findIndex((s) => s.host === host);
      const next = {
        id: idx >= 0 ? list[idx].id : `cs-${Date.now()}`,
        host,
        mode: payload.mode === "exact" ? "exact" : "subdomains",
        customCss: String(payload.customCss || ""),
        enabled: payload.enabled !== false,
      };
      if (idx >= 0) list[idx] = next;
      else list.unshift(next);
      settings = { ...settings, customSites: list };
      await kv.set(SETTINGS_KEY, settings);
      await broadcastToTabs();
      return { customSites: list, saved: next };
    }
    case "rtl:removeCustomSite": {
      const host = normalizeHostname(payload.host || "");
      settings = {
        ...settings,
        customSites: (settings.customSites || []).filter((s) => s.host !== host),
      };
      await kv.set(SETTINGS_KEY, settings);
      await broadcastToTabs();
      return { customSites: settings.customSites };
    }
    case "rtl:updateFromGithub": {
      const targetUrl = String(payload.url || settings.githubProfileUrl || "").trim();
      if (!/^https:\/\/raw\.githubusercontent\.com\//i.test(targetUrl) && !/^https:\/\//i.test(targetUrl)) {
        throw new Error("GitHub Raw HTTPS URL required.");
      }
      const res = await fetch(targetUrl, { cache: "no-store" });
      if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
      const parsed = parseRemoteProfilesManifest(await res.json());
      settings = { ...settings, githubProfileUrl: targetUrl, remoteProfiles: parsed };
      await kv.set(SETTINGS_KEY, settings);
      await broadcastToTabs();
      return {
        remoteProfiles: parsed,
        effectiveProfiles: getEffectiveProfiles(bundledProfiles, settings),
      };
    }
    case "rtl:resetProfiles": {
      settings = { ...settings, remoteProfiles: null, disabledProfileIds: [] };
      await kv.set(SETTINGS_KEY, settings);
      await broadcastToTabs();
      return {
        remoteProfiles: null,
        effectiveProfiles: getEffectiveProfiles(bundledProfiles, settings),
      };
    }
    case "jfont:status": {
      const host = normalizeHostname(payload.host || "");
      return queryJFontForHost(host);
    }
    case "jfont:open":
      return openJFontExtension();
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
