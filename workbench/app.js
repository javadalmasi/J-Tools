/**
 * J Tools — Interactive Firefox Extension Workbench controller.
 * Loads real extension metadata from `/api/extensions`, drives the live `browser.*` shim
 * for all 8 independent extensions (J ADS, J Agent, J App Detector, J Flag, J Font, J Proxy, J RTL, J Social),
 * supports the redesigned J Social Vidstack Studio view, and broadcasts Firefox theme palette updates.
 */

import { DEFAULT_UA_PROFILES } from "/apps/j-agent/src/modules/profiles.js";
import { FILTER_CATALOG, BUNDLED_LISTS } from "/apps/j-ads/src/modules/catalog.js";
import { lookupIP, parseDbIpCsv, BUILTIN_DB_META, getToolbarFlagIconPath } from "/apps/j-flag/src/modules/ipdb.js";
import { BUNDLED_FONTS, DEFAULT_FONT_SETTINGS, resolveFontForHost } from "/apps/j-font/src/modules/fonts.js";
import {
  DEFAULT_PROXY_SETTINGS,
  DEFAULT_DNS_SETTINGS,
  resolveProxyForUrl,
  inferCountryFromHost,
} from "/apps/j-proxy/src/modules/router.js";
import {
  DEFAULT_RTL_SETTINGS,
  DEFAULT_GITHUB_PROFILES_URL,
  resolveRtlForHost,
  getEffectiveProfiles,
  parseRemoteProfilesManifest,
} from "/apps/j-rtl/src/modules/rtl.js";
import {
  DEFAULT_SOCIAL_SETTINGS,
  SEED_MEDIA_LIBRARY,
  CROSS_PLATFORM_CATALOG,
  detectPlatform,
  normalizeMediaInput,
  computeRelatedSuggestions,
} from "/apps/j-social/src/modules/social.js";
import {
  DEFAULT_INVIDIOUS_INSTANCES,
  addInvidiousInstance,
  removeInvidiousInstance,
  setDefaultInvidiousInstance,
  reorderInvidiousInstance,
  normalizeInvidiousInstances,
} from "/apps/j-social/src/modules/invidious.js";
import { defaultRegistry } from "/apps/j-social/src/modules/adapters/registry.js";
import { classifySearchInput } from "/apps/j-social/src/modules/search.js";
import {
  ensureStoreState,
  listUserProfiles,
  createUserProfile,
  switchUserProfile,
  renameUserProfile,
  toggleFavorite,
  toggleWatchLater,
  createPlaylist,
  renamePlaylist,
  deletePlaylist,
  addVideoToPlaylist,
  removeVideoFromPlaylist,
  reorderPlaylistItems,
  getPlaylistsWithMeta,
  recordPlaybackProgress,
  deleteHistoryItem,
  clearHistory,
  getHistoryItems,
  getResumePosition,
  listLibraryItemsForUser,
  hydrateItemForUser,
  upsertMediaRecord,
  getActiveUser,
  makeMediaKey,
} from "/apps/j-social/src/modules/userStore.js";
import { normalizeHostname, hostMatchesRule } from "/_shared/core/utils/domain.js";

/** Curated Firefox Theme presets matching real `browser.theme.getCurrent()` payloads. */
const FIREFOX_THEMES = {
  "nova-dark": {
    chrome: { bg: "#121215", chrome: "#1c1c21", surface: "#25252c", text: "#f4f4f7", muted: "#a6a6b2", accent: "#c3a6ff", accentInk: "#161026", toolbar: "#0c0c0f", border: "rgba(255,255,255,0.11)" },
    apiTheme: {
      properties: { color_scheme: "dark" },
      colors: {
        frame: "#0c0c0f",
        toolbar: "#121215",
        ntp_background: "#121215",
        ntp_card_background: "#1c1c21",
        ntp_text: "#f4f4f7",
        popup: "#0c0c0f",
        popup_text: "#f4f4f7",
        popup_border: "#2c2c34",
        toolbar_field_border_focus: "#c3a6ff",
        tab_line: "#c3a6ff",
        popup_highlight: "#0074ff",
        popup_highlight_text: "#ffffff",
      },
    },
  },
  "nova-light": {
    chrome: { bg: "#f4f4f8", chrome: "#ffffff", surface: "#f0f0f4", text: "#15141a", muted: "#5b5b66", accent: "#6e40c9", accentInk: "#ffffff", toolbar: "#ffffff", border: "rgba(21,20,26,0.12)" },
    apiTheme: {
      properties: { color_scheme: "light" },
      colors: {
        frame: "#f0f0f4",
        toolbar: "#f9f9fb",
        ntp_background: "#f9f9fb",
        ntp_card_background: "#ffffff",
        ntp_text: "#15141a",
        popup: "#ffffff",
        popup_text: "#15141a",
        popup_border: "#d8d8e0",
        toolbar_field_border_focus: "#6e40c9",
        tab_line: "#6e40c9",
        popup_highlight: "#0060df",
        popup_highlight_text: "#ffffff",
      },
    },
  },
  "alpenglow-dark": {
    chrome: { bg: "#1b1429", chrome: "#261c3a", surface: "#33254d", text: "#f7f3ff", muted: "#b9a8d9", accent: "#e28cff", accentInk: "#210e30", toolbar: "#140e20", border: "rgba(226,140,255,0.22)" },
    apiTheme: {
      properties: { color_scheme: "dark" },
      colors: {
        frame: "#140e20",
        toolbar: "#211734",
        ntp_background: "#1b1429",
        ntp_card_background: "#261c3a",
        ntp_text: "#f7f3ff",
        popup: "#181126",
        popup_text: "#f7f3ff",
        popup_border: "#463168",
        toolbar_field_border_focus: "#e28cff",
        tab_line: "#e28cff",
        popup_highlight: "#ac70ff",
        popup_highlight_text: "#ffffff",
      },
    },
  },
  "alpenglow-light": {
    chrome: { bg: "#faf6ff", chrome: "#ffffff", surface: "#f2e9ff", text: "#231538", muted: "#655380", accent: "#7c3aed", accentInk: "#ffffff", toolbar: "#ffffff", border: "rgba(124,58,237,0.18)" },
    apiTheme: {
      properties: { color_scheme: "light" },
      colors: {
        frame: "#efe6ff",
        toolbar: "#faf6ff",
        ntp_background: "#faf6ff",
        ntp_card_background: "#ffffff",
        ntp_text: "#231538",
        popup: "#ffffff",
        popup_text: "#231538",
        popup_border: "#dfd0f8",
        toolbar_field_border_focus: "#7c3aed",
        tab_line: "#7c3aed",
        popup_highlight: "#7c3aed",
        popup_highlight_text: "#ffffff",
      },
    },
  },
  "ocean-dark": {
    chrome: { bg: "#0d1722", chrome: "#132233", surface: "#1a2f46", text: "#ecf6ff", muted: "#92b2cf", accent: "#56c2ff", accentInk: "#071a29", toolbar: "#09111a", border: "rgba(86,194,255,0.2)" },
    apiTheme: {
      properties: { color_scheme: "dark" },
      colors: {
        frame: "#09111a",
        toolbar: "#101e2d",
        ntp_background: "#0d1722",
        ntp_card_background: "#132233",
        ntp_text: "#ecf6ff",
        popup: "#0a131d",
        popup_text: "#ecf6ff",
        popup_border: "#203952",
        toolbar_field_border_focus: "#56c2ff",
        tab_line: "#56c2ff",
        popup_highlight: "#0080ff",
        popup_highlight_text: "#ffffff",
      },
    },
  },
  "forest-dark": {
    chrome: { bg: "#0e1915", chrome: "#15251f", surface: "#1d332a", text: "#eefbf5", muted: "#96bbaa", accent: "#5ce0a8", accentInk: "#072015", toolbar: "#0a1310", border: "rgba(92,224,168,0.2)" },
    apiTheme: {
      properties: { color_scheme: "dark" },
      colors: {
        frame: "#0a1310",
        toolbar: "#12201b",
        ntp_background: "#0e1915",
        ntp_card_background: "#15251f",
        ntp_text: "#eefbf5",
        popup: "#0b1511",
        popup_text: "#eefbf5",
        popup_border: "#233f34",
        toolbar_field_border_focus: "#5ce0a8",
        tab_line: "#5ce0a8",
        popup_highlight: "#159f6a",
        popup_highlight_text: "#ffffff",
      },
    },
  },
  "amber-light": {
    chrome: { bg: "#fbf7f0", chrome: "#ffffff", surface: "#f3eadb", text: "#261c11", muted: "#6f5d47", accent: "#c25e00", accentInk: "#ffffff", toolbar: "#ffffff", border: "rgba(194,94,0,0.18)" },
    apiTheme: {
      properties: { color_scheme: "light" },
      colors: {
        frame: "#f3e8d6",
        toolbar: "#fbf7f0",
        ntp_background: "#fbf7f0",
        ntp_card_background: "#ffffff",
        ntp_text: "#261c11",
        popup: "#ffffff",
        popup_text: "#261c11",
        popup_border: "#e4d4be",
        toolbar_field_border_focus: "#c25e00",
        tab_line: "#c25e00",
        popup_highlight: "#c25e00",
        popup_highlight_text: "#ffffff",
      },
    },
  },
};

const SITE_FIXTURES = {
  "github.com": {
    ips: ["140.82.112.4", "140.82.113.4"],
    blockedOnPage: 14,
    technologies: [
      { id: "react", name: "React", version: "18.3.1", categories: ["frontend"], icon: "react.svg", confidence: 100 },
      { id: "rails", name: "Ruby on Rails", version: "7.2", categories: ["backend"], icon: "rubyonrails.svg", confidence: 100 },
      { id: "fastly", name: "Fastly", version: "", categories: ["cdn"], icon: "fastly.svg", confidence: 100 },
      { id: "typescript", name: "TypeScript", version: "", categories: ["frontend"], icon: "typescript.svg", confidence: 90 },
    ],
  },
  "youtube.com": {
    ips: ["142.250.185.78"],
    blockedOnPage: 22,
    technologies: [
      { id: "polymer", name: "Polymer", version: "3.0", categories: ["frontend"], icon: "", confidence: 95 },
      { id: "googlecloud", name: "Google Cloud", version: "", categories: ["cdn"], icon: "googlecloud.svg", confidence: 100 },
    ],
  },
  "wordpress.org": {
    ips: ["198.143.164.252"],
    blockedOnPage: 9,
    technologies: [
      { id: "wordpress", name: "WordPress", version: "6.6.2", categories: ["cms"], icon: "wordpress.svg", confidence: 100, cpe: { vendor: "wordpress", product: "wordpress" } },
      { id: "woocommerce", name: "WooCommerce", version: "9.2", categories: ["ecommerce"], icon: "woocommerce.svg", confidence: 100 },
      { id: "yoast-seo", name: "Yoast SEO", version: "23.4", categories: ["marketing"], icon: "", confidence: 100 },
      { id: "elementor", name: "Elementor", version: "3.24", categories: ["websiteBuilder"], icon: "elementor.svg", confidence: 95 },
      { id: "php", name: "PHP", version: "8.2.18", categories: ["programmingLanguage"], icon: "php.svg", confidence: 100, cpe: { vendor: "php", product: "php" } },
      { id: "mysql", name: "MySQL", version: "8.0", categories: ["database"], icon: "mysql.svg", confidence: 90 },
      { id: "nginx", name: "Nginx", version: "1.26.1", categories: ["webServer"], icon: "nginx.svg", confidence: 100, cpe: { vendor: "f5", product: "nginx" } },
      { id: "cloudflare", name: "Cloudflare", version: "", categories: ["cdn"], icon: "cloudflare.svg", confidence: 100 },
      { id: "http3", name: "HTTP/3", version: "", categories: ["other"], icon: "", confidence: 100 },
      { id: "jquery", name: "jQuery", version: "3.7.1", categories: ["jsLibrary"], icon: "jquery.svg", confidence: 100, cpe: { vendor: "jquery", product: "jquery" } },
      { id: "jquery-migrate", name: "jQuery Migrate", version: "3.4.1", categories: ["jsLibrary"], icon: "jquery.svg", confidence: 100 },
      { id: "react", name: "React", version: "18.3.1", categories: ["jsFramework"], icon: "react.svg", confidence: 100 },
      { id: "lodash", name: "Lodash", version: "4.17.21", categories: ["jsLibrary"], icon: "lodash.svg", confidence: 90 },
      { id: "bootstrap", name: "Bootstrap", version: "5.3", categories: ["cssFramework"], icon: "bootstrap.svg", confidence: 85 },
      { id: "tailwindcss", name: "Tailwind CSS", version: "3.4", categories: ["cssFramework"], icon: "tailwindcss.svg", confidence: 80 },
      { id: "google-fonts", name: "Google Fonts", version: "", categories: ["fontScript"], icon: "googlefonts.svg", confidence: 100 },
      { id: "font-awesome", name: "Font Awesome", version: "6.5", categories: ["fontScript"], icon: "fontawesome.svg", confidence: 95 },
      { id: "google-analytics", name: "Google Analytics", version: "GA4", categories: ["analytics"], icon: "googleanalytics.svg", confidence: 100 },
      { id: "matomo", name: "Matomo", version: "", categories: ["analytics"], icon: "matomo.svg", confidence: 90 },
      { id: "google-tag-manager", name: "Google Tag Manager", version: "", categories: ["tagManager"], icon: "googletagmanager.svg", confidence: 100 },
      { id: "hsts", name: "HSTS", version: "", categories: ["security"], icon: "", confidence: 100 },
      { id: "recaptcha", name: "reCAPTCHA", version: "", categories: ["captcha"], icon: "recaptcha.svg", confidence: 95 },
      { id: "wp-rocket", name: "WP Rocket", version: "", categories: ["cache"], icon: "wprocket.svg", confidence: 85 },
    ],
  },
  "arvancloud.ir": {
    ips: ["185.143.232.10", "185.143.233.10"],
    blockedOnPage: 6,
    technologies: [
      { id: "nextjs", name: "Next.js", version: "14.2.5", categories: ["frontend"], icon: "nextdotjs.svg", confidence: 100, cpe: { vendor: "vercel", product: "next.js" } },
      { id: "react", name: "React", version: "18.3.0", categories: ["frontend"], icon: "react.svg", confidence: 100 },
      { id: "tailwindcss", name: "Tailwind CSS", version: "", categories: ["ui"], icon: "tailwindcss.svg", confidence: 100 },
    ],
  },
  "aparat.com": {
    ips: ["185.147.178.10"],
    blockedOnPage: 3,
    technologies: [
      { id: "react", name: "React", version: "18.3.0", categories: ["jsFramework"], icon: "react.svg", confidence: 100 },
      { id: "nginx", name: "Nginx", version: "1.26.0", categories: ["webServer"], icon: "nginx.svg", confidence: 100 },
      { id: "videojs", name: "Video.js", version: "8.17.0", categories: ["videoPlayer"], icon: "videojs.svg", confidence: 95 },
      { id: "arvancloud", name: "ArvanCloud", version: "", categories: ["cdn"], icon: "cloudflare.svg", confidence: 90 },
    ],
  },
  "chatgpt.com": {
    ips: ["104.18.32.47", "172.64.155.209"],
    blockedOnPage: 4,
    technologies: [
      { id: "react", name: "React", version: "18.3.1", categories: ["jsFramework"], icon: "react.svg", confidence: 100 },
      { id: "cloudflare", name: "Cloudflare", version: "", categories: ["cdn"], icon: "cloudflare.svg", confidence: 100 },
      { id: "tailwindcss", name: "Tailwind CSS", version: "", categories: ["cssFramework"], icon: "tailwindcss.svg", confidence: 100 },
    ],
  },
  "claude.ai": {
    ips: ["160.79.104.10"],
    blockedOnPage: 2,
    technologies: [
      { id: "nextjs", name: "Next.js", version: "14.2.5", categories: ["webFramework"], icon: "nextdotjs.svg", confidence: 100 },
      { id: "react", name: "React", version: "18.3.1", categories: ["jsFramework"], icon: "react.svg", confidence: 100 },
      { id: "cloudflare", name: "Cloudflare", version: "", categories: ["cdn"], icon: "cloudflare.svg", confidence: 100 },
    ],
  },
  "hetzner.com": {
    ips: ["78.46.48.20", "2a01:4f8:c17:1::2"],
    blockedOnPage: 11,
    technologies: [
      { id: "vue", name: "Vue.js", version: "3.4.31", categories: ["frontend"], icon: "vuedotjs.svg", confidence: 100 },
      { id: "nginx", name: "Nginx", version: "1.24.0", categories: ["server"], icon: "nginx.svg", confidence: 100, cpe: { vendor: "f5", product: "nginx" } },
      { id: "matomo", name: "Matomo", version: "", categories: ["analytics"], icon: "matomo.svg", confidence: 95 },
    ],
  },
};

let rtlBundledProfiles = [
  { id: "chatgpt", name: "ChatGPT", hosts: ["chatgpt.com", "chat.openai.com"], color: "#10a37f", enabled: true },
  { id: "claude", name: "Claude", hosts: ["claude.ai"], color: "#d97706", enabled: true },
  { id: "gemini", name: "Gemini", hosts: ["gemini.google.com"], color: "#4285f4", enabled: true },
  { id: "deepseek", name: "DeepSeek", hosts: ["chat.deepseek.com"], color: "#4d6bfe", enabled: true },
  { id: "perplexity", name: "Perplexity", hosts: ["perplexity.ai", "www.perplexity.ai"], color: "#20b8cd", enabled: true },
];

const wbState = {
  extensions: [],
  activeApp: "j-social",
  activeView: "studio",
  themePreset: "nova-dark",
  activeSite: "youtube.com",
  lang: "en",
  pendingOptionsHash: "",
  pendingStudioQuery: "",
};

/** Stateful per-extension stores so Popup, Settings, and Studio stay synchronized live. */
const extStores = {
  "j-ads": {
    settings: {
      enabled: true,
      cosmeticEnabled: true,
      removeparamEnabled: true,
      keepLog: true,
      lang: "en",
      theme: "system",
      lists: {
        easylist: { enabled: true, ruleCount: 68420, updatedAt: new Date(Date.now() - 3600_000 * 5).toISOString() },
        easyprivacy: { enabled: true, ruleCount: 41280, updatedAt: new Date(Date.now() - 3600_000 * 5).toISOString() },
        persianblocker: { enabled: true, ruleCount: 4910, updatedAt: new Date(Date.now() - 3600_000 * 12).toISOString() },
      },
      customLists: [],
      customRules: "! Personal rules\n||tracking.example.com^\nexample.org##.promo-banner",
      allowlist: [],
    },
    stats: {
      total: 1842,
      totalBlocked: 1842,
      byDay: { [new Date().toISOString().slice(0, 10)]: 124 },
      byHost: { "github.com": 14, "youtube.com": 22, "wordpress.org": 9, "hetzner.com": 11 },
    },
    log: [
      { ts: Date.now() - 12000, url: "https://analytics.example.net/collect?utm_source=web", type: "xhr", siteHost: "github.com", rule: "||analytics.example.net^", action: "blocked" },
      { ts: Date.now() - 48000, url: "https://ads.doubleclick.net/pagead/js/adsbygoogle.js", type: "script", siteHost: "youtube.com", rule: "||doubleclick.net^", action: "blocked" },
    ],
  },
  "j-agent": {
    settings: { lang: "en", theme: "system", badgeEnabled: true, spoofNavigator: true },
    profiles: DEFAULT_UA_PROFILES.map((p) => ({ ...p })),
    rules: [
      { id: "r1", host: "github.com", mode: "subdomains", uaProfileId: DEFAULT_UA_PROFILES[0]?.id || "chrome-win", enabled: true, note: "Desktop Chrome compatibility" },
      { id: "r2", host: "wordpress.org", mode: "exact", uaProfileId: DEFAULT_UA_PROFILES[2]?.id || DEFAULT_UA_PROFILES[0]?.id, enabled: false, note: "Mobile Safari QA" },
    ],
  },
  "j-appdet": {
    settings: {
      enabled: true,
      cveEnabled: true,
      badgeEnabled: true,
      minConfidence: 0,
      nvdApiKey: "",
      wappalyzerEnabled: false,
      wappalyzerApiKey: "",
      cloudflareAccountId: "",
      cloudflareApiToken: "",
      lang: "en",
      theme: "system",
    },
    db: { source: "bundled", technologyCount: 1006, importedAt: new Date(Date.now() - 86400_000 * 3).toISOString() },
  },
  "j-flag": {
    settings: { lang: "en", theme: "system", displayMode: "flag" },
    customDb: null,
    backups: [],
  },
  "j-font": {
    settings: {
      ...DEFAULT_FONT_SETTINGS,
      rules: [
        { id: "fr1", host: "arvancloud.ir", mode: "subdomains", fontId: "dastkhat", scalePercent: 108, enabled: true },
      ],
    },
  },
  "j-proxy": {
    settings: {
      ...DEFAULT_PROXY_SETTINGS,
      profiles: DEFAULT_PROXY_SETTINGS.profiles.map((p) => ({ ...p })),
      rules: [
        { id: "pr1", host: "github.com", mode: "subdomains", profileId: "local-socks5", enabled: true },
        { id: "pr2", host: "youtube.com", mode: "subdomains", profileId: "local-socks5", enabled: true },
      ],
      bypassList: [...DEFAULT_PROXY_SETTINGS.bypassList],
    },
  },
  "j-rtl": {
    settings: {
      ...DEFAULT_RTL_SETTINGS,
    },
  },
  "j-social": {
    settings: {
      ...DEFAULT_SOCIAL_SETTINGS,
      invidiousInstances: normalizeInvidiousInstances(DEFAULT_SOCIAL_SETTINGS.invidiousInstances),
    },
    userStore: ensureStoreState(null, SEED_MEDIA_LIBRARY),
    healthMap: {},
  },
};

function getFirefoxTheme() {
  return FIREFOX_THEMES[wbState.themePreset]?.apiTheme || {};
}

function syncChromeColors() {
  const preset = FIREFOX_THEMES[wbState.themePreset]?.chrome || FIREFOX_THEMES["nova-dark"].chrome;
  const root = document.documentElement.style;
  root.setProperty("--wb-bg", preset.bg);
  root.setProperty("--wb-chrome", preset.chrome);
  root.setProperty("--wb-surface", preset.surface);
  root.setProperty("--wb-text", preset.text);
  root.setProperty("--wb-muted", preset.muted);
  root.setProperty("--wb-accent", preset.accent);
  root.setProperty("--wb-accent-ink", preset.accentInk);
  root.setProperty("--wb-toolbar", preset.toolbar);
  root.setProperty("--wb-border", preset.border);
}

function broadcastThemeToFrames() {
  const theme = getFirefoxTheme();
  for (const id of ["options-frame", "popup-frame", "studio-frame"]) {
    const frame = document.getElementById(id);
    if (frame?.contentWindow) {
      frame.contentWindow.postMessage({ type: "workbench:themeUpdated", theme }, "*");
    }
  }
}

function setAllExtensionsLang(lang) {
  wbState.lang = lang;
  try {
    localStorage.setItem("jt.lang", lang);
  } catch {
    // ignore
  }
  for (const store of Object.values(extStores)) {
    store.settings.lang = lang;
  }
}

function getToolbarBadgeFor(slug) {
  const site = wbState.activeSite;
  const fix = SITE_FIXTURES[site] || SITE_FIXTURES["github.com"];
  if (slug === "j-ads") {
    const s = extStores["j-ads"].settings;
    if (!s.enabled || s.allowlist.includes(site)) return "OFF";
    return String(fix.blockedOnPage);
  }
  if (slug === "j-agent") {
    const rule = extStores["j-agent"].rules.find((r) => r.enabled && hostMatchesRule(site, r.host, r.mode));
    return rule ? "UA" : "";
  }
  if (slug === "j-appdet") {
    if (!extStores["j-appdet"].settings.enabled) return "";
    return String(fix.technologies.length);
  }
  if (slug === "j-flag") {
    const hit = lookupIP(fix.ips[0], extStores["j-flag"].customDb?.v4 || null);
    return hit.cc === "LOCAL" ? "LAN" : hit.cc;
  }
  if (slug === "j-font") {
    const s = extStores["j-font"].settings;
    return resolveFontForHost(site, s).active ? "Aa" : "OFF";
  }
  if (slug === "j-proxy") {
    const s = extStores["j-proxy"].settings;
    if (s.mode === "direct") return "DIR";
    return s.mode === "global" ? "ALL" : "PAC";
  }
  if (slug === "j-rtl") {
    const s = extStores["j-rtl"].settings;
    const res = resolveRtlForHost(site, rtlBundledProfiles, s);
    return res.active ? "RTL" : "";
  }
  if (slug === "j-social") {
    const s = extStores["j-social"].settings;
    return s.focusEnabled ? "ON" : "OFF";
  }
  return "";
}

async function dispatchExtensionMessage(slug, type, payload = {}) {
  const site = wbState.activeSite;
  const fix = SITE_FIXTURES[site] || SITE_FIXTURES["github.com"];

  if (slug === "j-ads") {
    const st = extStores["j-ads"];
    switch (type) {
      case "settings:get": return { ...st.settings };
      case "settings:set": {
        st.settings = { ...st.settings, ...(payload || {}) };
        if (payload?.lang) syncLangButtons(payload.lang);
        renderToolbarIcons();
        return { ...st.settings };
      }
      case "ads:state": {
        const allowed = st.settings.allowlist.includes(site);
        const totalRules = Object.values(st.settings.lists).reduce((acc, l) => acc + (l.enabled ? l.ruleCount || 0 : 0), 0);
        return {
          host: site,
          blockedOnPage: st.settings.enabled && !allowed ? fix.blockedOnPage : 0,
          allowed,
          enabled: st.settings.enabled !== false,
          ready: true,
          engineStats: { networkRules: totalRules, cosmeticRules: 12840 },
          buildError: null,
        };
      }
      case "ads:toggleSite": {
        const host = normalizeHostname(payload.host || site).replace(/^www\./, "");
        const set = new Set(st.settings.allowlist);
        if (set.has(host)) set.delete(host);
        else set.add(host);
        st.settings.allowlist = Array.from(set);
        renderToolbarIcons();
        return { allowed: set.has(host) };
      }
      case "filters:catalog": return { catalog: FILTER_CATALOG, bundled: BUNDLED_LISTS, settings: { ...st.settings } };
      case "filters:updateAll": {
        const now = new Date().toISOString();
        for (const k of Object.keys(st.settings.lists)) if (st.settings.lists[k]?.enabled) st.settings.lists[k].updatedAt = now;
        return [{ id: "all", ok: true }];
      }
      case "filters:updateOne": {
        const id = payload.id || "custom";
        if (st.settings.lists[id]) st.settings.lists[id].updatedAt = new Date().toISOString();
        return { id, ok: true, ruleCount: st.settings.lists[id]?.ruleCount || 250 };
      }
      case "stats:get": return { stats: st.stats, log: st.settings.keepLog ? st.log : [] };
      case "engine:rebuild": return { ok: true };
      default: return {};
    }
  }

  if (slug === "j-agent") {
    const st = extStores["j-agent"];
    switch (type) {
      case "settings:get": return { ...st.settings };
      case "settings:set":
        st.settings = { ...st.settings, ...(payload || {}) };
        if (payload?.lang) syncLangButtons(payload.lang);
        return { ...st.settings };
      case "agent:state": {
        const rule = st.rules.find((r) => hostMatchesRule(site, r.host, r.mode)) || null;
        const profile = rule ? st.profiles.find((p) => p.id === rule.uaProfileId) || null : null;
        return { host: site, rule, profile, profiles: st.profiles, settings: st.settings };
      }
      case "agent:rules": return [...st.rules];
      case "agent:profiles": return [...st.profiles];
      case "agent:setRule": {
        const host = normalizeHostname(payload.host);
        const existing = st.rules.find((r) => r.host === host);
        const next = {
          id: existing?.id || `r-${Date.now()}`,
          host,
          mode: payload.mode === "exact" ? "exact" : "subdomains",
          uaProfileId: payload.uaProfileId,
          enabled: payload.enabled !== false,
          note: payload.note || "",
        };
        if (existing) Object.assign(existing, next);
        else st.rules.unshift(next);
        renderToolbarIcons();
        return next;
      }
      case "agent:toggleRule": {
        const host = normalizeHostname(payload.host);
        const existing = st.rules.find((r) => r.host === host) || st.rules.find((r) => hostMatchesRule(host, r.host, r.mode));
        if (!existing) throw new Error("No rule registered for this domain.");
        existing.enabled = !existing.enabled;
        renderToolbarIcons();
        return { ...existing };
      }
      case "agent:removeRule": {
        const host = normalizeHostname(payload.host);
        st.rules = st.rules.filter((r) => r.host !== host && !hostMatchesRule(host, r.host, r.mode));
        renderToolbarIcons();
        return { ok: true };
      }
      case "agent:saveProfile": {
        if (payload._delete) st.profiles = st.profiles.filter((p) => p.id !== payload.id);
        else {
          const idx = st.profiles.findIndex((p) => p.id === payload.id);
          if (idx >= 0) st.profiles[idx] = { ...st.profiles[idx], ...payload };
          else st.profiles.push({ ...payload, id: payload.id || `custom-${Date.now()}`, builtin: false });
        }
        return [...st.profiles];
      }
      case "agent:resetProfile": {
        const orig = DEFAULT_UA_PROFILES.find((p) => p.id === payload.id);
        if (orig) {
          const idx = st.profiles.findIndex((p) => p.id === payload.id);
          if (idx >= 0) st.profiles[idx] = { ...orig };
        }
        return [...st.profiles];
      }
      case "agent:export": return { version: 1, rules: st.rules };
      case "agent:import": {
        const rows = Array.isArray(payload.rows) ? payload.rows : [];
        let added = 0;
        for (const row of rows) {
          if (row?.host && row?.uaProfileId) {
            st.rules.push({ id: `imp-${Date.now()}-${added}`, enabled: true, mode: "subdomains", ...row });
            added++;
          }
        }
        return { added };
      }
      default: return {};
    }
  }

  if (slug === "j-appdet") {
    const st = extStores["j-appdet"];
    switch (type) {
      case "settings:get": return { ...st.settings };
      case "settings:set":
        st.settings = { ...st.settings, ...(payload || {}) };
        if (payload?.lang) syncLangButtons(payload.lang);
        renderToolbarIcons();
        return { ...st.settings };
      case "detect:forTab": {
        const paused = st.settings.enabled === false;
        return { host: site, paused, technologies: paused ? [] : fix.technologies, settings: st.settings };
      }
      case "cve:forTech":
        return {
          techId: payload.id,
          cves: [
            {
              id: "CVE-2024-38476",
              severity: "MEDIUM",
              score: 5.3,
              affected_range: `<= ${payload.version || "latest"}`,
              description: `Security advisory sample for ${payload.cpe?.product || payload.id} ${payload.version || ""}`,
              url: "https://nvd.nist.gov/vuln/detail/CVE-2024-38476",
            },
          ],
          detailBase: "https://nvd.nist.gov/vuln/detail/",
        };
      case "radar:scan": {
        const res = await fetch("/api/radar-scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            target: payload.target || payload.url || payload.host || site,
            accountId: st.settings.cloudflareAccountId || "",
            apiToken: st.settings.cloudflareApiToken || "",
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Radar scan failed");
        return data;
      }
      case "radar:openExpert": {
        const host = String(payload.target || payload.host || site).trim();
        window.__JTOOLS_WORKBENCH__.openOptions("j-appdet", host ? `#expert:${encodeURIComponent(host)}` : "#expert");
        return { opened: true };
      }
      case "db:status": return { ...st.db };
      case "db:import":
        st.db = {
          source: "imported",
          technologyCount: Object.keys(payload.json?.technologies || payload.json || {}).length || 1006,
          importedAt: new Date().toISOString(),
        };
        return { ...st.db };
      case "db:reset":
        st.db = { source: "bundled", technologyCount: 1006, importedAt: new Date().toISOString() };
        return { ...st.db };
      case "cve:clearCache": return { ok: true };
      default: return {};
    }
  }

  if (slug === "j-flag") {
    const st = extStores["j-flag"];
    switch (type) {
      case "settings:get": return { ...st.settings };
      case "settings:set":
        st.settings = { ...st.settings, ...(payload || {}) };
        if (payload?.lang) syncLangButtons(payload.lang);
        renderToolbarIcons();
        return { ...st.settings };
      case "flag:forTab":
      case "flag:refreshTab": {
        const customV4 = st.customDb?.v4 || null;
        let lookups = fix.ips.map((ip) => lookupIP(ip, customV4));
        const primary = lookups.find((r) => r.valid && !r.isPrivate) || lookups[0] || null;
        if (primary && !primary.isPrivate && !primary.asn) {
          try {
            const res = await fetch(`/api/asn-lookup?ip=${encodeURIComponent(primary.ip)}`);
            if (res.ok) {
              const live = await res.json();
              lookups = lookups.map((r) => (r.ip === primary.ip ? { ...r, ...live } : r));
              Object.assign(primary, live);
            }
          } catch {
            // Keep offline lookup
          }
        }
        return { host: site, ips: fix.ips, primary, lookups, db: st.customDb?.meta || BUILTIN_DB_META };
      }
      case "db:status":
        return { meta: st.customDb?.meta || BUILTIN_DB_META, backups: st.backups.map((b, i) => ({ index: i, meta: b.meta })) };
      case "db:importCsv": {
        const parsed = parseDbIpCsv(payload.text);
        if (!parsed.v4.length) return { ok: false, count: 0 };
        if (st.customDb) st.backups.unshift(st.customDb);
        st.customDb = { meta: { source: payload.filename || "Imported CSV", total: parsed.total, updatedAt: Date.now() }, v4: parsed.v4 };
        return { ok: true, count: parsed.total, meta: st.customDb.meta };
      }
      case "db:updateDbIp": {
        if (st.customDb) st.backups.unshift(st.customDb);
        const ym = new Date().toISOString().slice(0, 7);
        st.customDb = { meta: { source: `DB-IP Country Lite (${ym})`, total: 742180, updatedAt: Date.now() }, v4: [] };
        return { ok: true, meta: st.customDb.meta };
      }
      case "db:restoreBackup": {
        const snap = st.backups[payload.index];
        if (!snap) return { ok: false };
        st.customDb = snap;
        st.backups.splice(payload.index, 1);
        return { ok: true, meta: st.customDb.meta };
      }
      default: return {};
    }
  }

  if (slug === "j-font") {
    const st = extStores["j-font"];
    switch (type) {
      case "settings:get": return { ...st.settings };
      case "settings:set":
        st.settings = { ...st.settings, ...(payload || {}) };
        if (payload?.lang) syncLangButtons(payload.lang);
        renderToolbarIcons();
        return { ...st.settings };
      case "font:state": {
        const resolved = resolveFontForHost(site, st.settings);
        return { host: site, resolved, presets: BUNDLED_FONTS, settings: { ...st.settings } };
      }
      case "font:toggleSite": {
        const host = normalizeHostname(payload.host || site);
        const current = resolveFontForHost(host, st.settings);
        const nextEnabled = !current.active;
        const rules = [...(st.settings.rules || [])];
        const idx = rules.findIndex((r) => r.host === host);
        if (idx >= 0) rules[idx] = { ...rules[idx], enabled: nextEnabled };
        else rules.unshift({ id: `jf-${Date.now()}`, host, mode: "subdomains", fontId: st.settings.defaultFontId, scalePercent: st.settings.scalePercent, enabled: nextEnabled });
        st.settings.rules = rules;
        renderToolbarIcons();
        return { settings: { ...st.settings }, resolved: resolveFontForHost(host, st.settings) };
      }
      case "font:setRule": {
        const host = normalizeHostname(payload.host || site);
        const rules = [...(st.settings.rules || [])];
        const idx = rules.findIndex((r) => r.host === host);
        const nextRule = {
          id: idx >= 0 ? rules[idx].id : `jf-${Date.now()}`,
          host,
          mode: payload.mode === "exact" ? "exact" : "subdomains",
          fontId: payload.fontId || st.settings.defaultFontId,
          scalePercent: Number(payload.scalePercent) || st.settings.scalePercent,
          enabled: payload.enabled !== false,
        };
        if (idx >= 0) rules[idx] = nextRule;
        else rules.unshift(nextRule);
        st.settings.rules = rules;
        return nextRule;
      }
      case "font:removeRule": {
        const host = normalizeHostname(payload.host || "");
        st.settings.rules = (st.settings.rules || []).filter((r) => r.host !== host);
        return { ok: true };
      }
      case "font:stateForHost": {
        const targetHost = normalizeHostname(payload.host || site);
        return {
          extension: "j-font",
          host: targetHost,
          resolved: resolveFontForHost(targetHost, st.settings),
          presets: BUNDLED_FONTS,
        };
      }
      case "font:openOptions": {
        window.__JTOOLS_WORKBENCH__.openOptions("j-font");
        return { opened: true };
      }
      default: return {};
    }
  }

  if (slug === "j-proxy") {
    const st = extStores["j-proxy"];
    switch (type) {
      case "settings:get": return structuredClone(st.settings);
      case "settings:set":
        st.settings = { ...st.settings, ...(payload || {}) };
        if (payload?.lang) syncLangButtons(payload.lang);
        renderToolbarIcons();
        return structuredClone(st.settings);
      case "proxy:state": {
        const geoHit = fix.ips[0] ? lookupIP(fix.ips[0], extStores["j-flag"].customDb?.v4 || null) : null;
        const countryCode = (geoHit?.cc && geoHit.cc !== "LOCAL" && geoHit.cc !== "ZZ") ? geoHit.cc : inferCountryFromHost(site);
        const decision = resolveProxyForUrl(`https://${site}/`, st.settings, { countryCode });
        return { host: site, decision, settings: structuredClone(st.settings) };
      }
      case "proxy:toggleSite": {
        const host = normalizeHostname(payload.host || site);
        const rules = [...st.settings.rules];
        const idx = rules.findIndex((r) => r.host === host);
        if (idx >= 0) rules.splice(idx, 1);
        else {
          rules.unshift({ id: `jp-${Date.now()}`, host, mode: "subdomains", profileId: st.settings.activeProfileId || st.settings.profiles[0]?.id, enabled: true });
          if (st.settings.mode === "direct") st.settings.mode = "smart";
        }
        st.settings.rules = rules;
        renderToolbarIcons();
        return structuredClone(st.settings);
      }
      case "proxy:saveProfile": {
        const profiles = [...st.settings.profiles];
        if (payload._delete) {
          st.settings.profiles = profiles.filter((p) => p.id !== payload.id);
          if (!st.settings.profiles.length) st.settings.profiles = structuredClone(DEFAULT_PROXY_SETTINGS.profiles);
          if (st.settings.activeProfileId === payload.id) st.settings.activeProfileId = st.settings.profiles[0].id;
        } else {
          const clean = {
            id: payload.id || `prof-${Date.now()}`,
            name: String(payload.name || "Proxy").trim(),
            type: payload.type || "socks",
            host: String(payload.host || "127.0.0.1").trim(),
            port: Math.max(1, Math.min(65535, Number(payload.port) || 1080)),
            proxyDNS: payload.proxyDNS !== false,
            username: String(payload.username || ""),
            password: String(payload.password || ""),
          };
          const idx = profiles.findIndex((p) => p.id === clean.id);
          if (idx >= 0) profiles[idx] = clean;
          else profiles.push(clean);
          st.settings.profiles = profiles;
        }
        return structuredClone(st.settings);
      }
      case "proxy:setRule": {
        const host = normalizeHostname(payload.host || "");
        const rules = [...st.settings.rules];
        const idx = rules.findIndex((r) => r.host === host);
        const next = {
          id: idx >= 0 ? rules[idx].id : `jp-${Date.now()}`,
          host,
          mode: payload.mode === "exact" ? "exact" : "subdomains",
          profileId: payload.profileId || st.settings.activeProfileId,
          enabled: payload.enabled !== false,
        };
        if (idx >= 0) rules[idx] = next;
        else rules.unshift(next);
        st.settings.rules = rules;
        return structuredClone(st.settings);
      }
      case "proxy:toggleRule": {
        const host = normalizeHostname(payload.host || "");
        st.settings.rules = st.settings.rules.map((r) => (r.host === host ? { ...r, enabled: r.enabled === false } : r));
        return structuredClone(st.settings);
      }
      case "proxy:removeRule": {
        const host = normalizeHostname(payload.host || "");
        st.settings.rules = st.settings.rules.filter((r) => r.host !== host);
        return structuredClone(st.settings);
      }
      case "proxy:saveDns": {
        st.settings.dnsSettings = {
          ...DEFAULT_DNS_SETTINGS,
          ...(st.settings.dnsSettings || {}),
          ...(payload || {}),
        };
        renderToolbarIcons();
        return structuredClone(st.settings);
      }
      case "proxy:setCountryRule": {
        const cc = String(payload.countryCode || "").trim().toUpperCase();
        if (!/^[A-Z]{2}$/.test(cc)) return structuredClone(st.settings);
        const rules = [...(st.settings.countryRules || [])];
        const idx = rules.findIndex((r) => String(r.countryCode || "").toUpperCase() === cc);
        const next = {
          id: idx >= 0 ? rules[idx].id : `geo-${cc.toLowerCase()}-${Date.now()}`,
          countryCode: cc,
          profileId: payload.profileId || "direct",
          enabled: payload.enabled !== false,
        };
        if (idx >= 0) rules[idx] = next;
        else rules.unshift(next);
        st.settings.countryRules = rules;
        renderToolbarIcons();
        return structuredClone(st.settings);
      }
      case "proxy:toggleCountryRule": {
        const cc = String(payload.countryCode || "").trim().toUpperCase();
        st.settings.countryRules = (st.settings.countryRules || []).map((r) =>
          String(r.countryCode || "").toUpperCase() === cc ? { ...r, enabled: r.enabled === false } : r,
        );
        return structuredClone(st.settings);
      }
      case "proxy:removeCountryRule": {
        const cc = String(payload.countryCode || "").trim().toUpperCase();
        st.settings.countryRules = (st.settings.countryRules || []).filter(
          (r) => String(r.countryCode || "").toUpperCase() !== cc,
        );
        return structuredClone(st.settings);
      }
      default: return {};
    }
  }

  if (slug === "j-social") {
    const st = extStores["j-social"];
    const uStore = st.userStore;
    const buildStudioPayload = () => ({
      items: listLibraryItemsForUser(uStore),
      playlists: getPlaylistsWithMeta(uStore),
      history: getHistoryItems(uStore),
      profiles: listUserProfiles(uStore),
      activeUserId: uStore.activeUserId,
      settings: { ...st.settings },
    });

    switch (type) {
      case "settings:get":
        return { ...st.settings };
      case "settings:set":
        st.settings = {
          ...st.settings,
          ...(payload || {}),
          ...(payload?.invidiousInstances
            ? { invidiousInstances: normalizeInvidiousInstances(payload.invidiousInstances) }
            : {}),
        };
        if (payload?.lang) syncLangButtons(payload.lang);
        renderToolbarIcons();
        return { ...st.settings };
      case "social:state": {
        const activeUser = getActiveUser(uStore);
        return {
          settings: { ...st.settings },
          active: { url: `https://${site}/`, title: site, platform: detectPlatform(`https://${site}/`) },
          activeUser: { id: activeUser.id, name: activeUser.name },
          libraryCount: Object.keys(uStore.mediaItems || {}).length,
          watchLaterCount: (activeUser.watchLater || []).length,
          favoritesCount: (activeUser.favorites || []).length,
          historyCount: (activeUser.history || []).length,
        };
      }
      case "social:library":
        return buildStudioPayload();
      case "social:search": {
        const query = String(payload.query || "").trim();
        const classified = classifySearchInput(query, defaultRegistry);
        try {
          const res = await fetch("/api/social/search", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query,
              sourceFilter: payload.sourceFilter || "all",
              sortBy: payload.sortBy || "relevance",
              sourceConfigs: st.settings.sourceConfigs,
              invidiousInstances: st.settings.invidiousInstances,
              privatePlayback: st.settings.privatePlayback !== false,
              retryMaxRetries: st.settings.retryMaxRetries,
              retryDelayMs: st.settings.retryDelayMs,
              requestTimeoutMs: st.settings.requestTimeoutMs,
              limitPerSource: payload.limitPerSource || 5,
            }),
          });
          if (res.ok) return await res.json();
        } catch {
          // Offline fallback
        }
        if (classified.kind === "url") {
          const base = normalizeMediaInput(classified.url);
          return { kind: "url", query, resolved: base, items: base ? [base] : [], sourceErrors: [] };
        }
        return { kind: "query", query, items: [], sourceErrors: [] };
      }
      case "social:resolve": {
        const rawUrl = String(payload.url || "").trim();
        const base = normalizeMediaInput(rawUrl);
        let resolved = base;
        try {
          const res = await fetch("/api/social/resolve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              url: rawUrl,
              forceRefresh: Boolean(payload.forceRefresh),
              invidiousInstances: st.settings.invidiousInstances,
              privatePlayback: st.settings.privatePlayback !== false,
              retryMaxRetries: st.settings.retryMaxRetries,
              retryDelayMs: st.settings.retryDelayMs,
              requestTimeoutMs: st.settings.requestTimeoutMs,
            }),
          });
          if (res.ok) {
            const j = await res.json();
            if (j?.resolved) resolved = { ...base, ...j.resolved };
          }
        } catch {
          // Keep offline base
        }
        const resumeSec = resolved ? getResumePosition(uStore, resolved) : 0;
        return { ...(resolved || {}), resumeSec };
      }
      case "social:addUrl": {
        const base = normalizeMediaInput(payload.url, payload.title || "", payload.extra || {});
        if (!base) throw new Error("Invalid media URL");
        let resolved = base;
        try {
          const res = await fetch("/api/social/resolve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              url: base.sourceUrl || payload.url,
              invidiousInstances: st.settings.invidiousInstances,
              privatePlayback: st.settings.privatePlayback !== false,
            }),
          });
          if (res.ok) {
            const j = await res.json();
            if (j?.resolved) resolved = { ...base, ...j.resolved };
          }
        } catch {
          // Keep normalized offline item
        }
        const merged = upsertMediaRecord(uStore, {
          ...base,
          ...resolved,
          title: payload.title || resolved.title || base.title,
        });
        if (payload.watchLater !== false) {
          const activeUser = getActiveUser(uStore);
          if (!activeUser.watchLater.includes(merged.key)) activeUser.watchLater.unshift(merged.key);
        }
        return { item: hydrateItemForUser(uStore, merged.key), resolved, ...buildStudioPayload() };
      }
      case "social:fetchMeta": {
        const base = normalizeMediaInput(payload.url, payload.title || "");
        if (!base) throw new Error("Invalid media URL");
        try {
          const res = await fetch(`/api/social-meta?url=${encodeURIComponent(base.sourceUrl)}`);
          if (res.ok) {
            const j = await res.json();
            if (j?.item) return j.item;
          }
        } catch {
          // Ignore network error
        }
        return base;
      }
      case "social:suggestions": {
        const items = listLibraryItemsForUser(uStore);
        const active =
          items.find((i) => i.id === payload.id || i.key === payload.id) ||
          (payload.title ? { id: payload.id, title: payload.title, creator: payload.creator || "", platform: payload.platform || "" } : items[0]);
        let remote = [];
        if (st.settings.crossPlatformSuggestions !== false) {
          try {
            const res = await fetch(
              `/api/social-suggest?title=${encodeURIComponent(active?.title || "")}&platform=${encodeURIComponent(active?.platform || "")}`,
            );
            if (res.ok) {
              const j = await res.json();
              if (Array.isArray(j?.items)) remote = j.items;
            }
          } catch {
            // Fallback cleanly to local cross-platform catalog
          }
        }
        return { suggestions: computeRelatedSuggestions(active, [...items, ...CROSS_PLATFORM_CATALOG], remote, Number(payload.limit || 12)) };
      }
      case "social:saveCurrentTab": {
        const base = normalizeMediaInput(`https://${site}/watch?v=demo`, `Saved from ${site}`);
        if (base) {
          const rec = upsertMediaRecord(uStore, base);
          const activeUser = getActiveUser(uStore);
          if (!activeUser.watchLater.includes(rec.key)) activeUser.watchLater.unshift(rec.key);
          return { item: hydrateItemForUser(uStore, rec.key), ...buildStudioPayload() };
        }
        return buildStudioPayload();
      }
      case "social:toggleFavorite": {
        const res = toggleFavorite(uStore, payload.item || payload.key || payload.id);
        return { ...res, ...buildStudioPayload() };
      }
      case "social:toggleWatchLater": {
        const res = toggleWatchLater(uStore, payload.item || payload.key || payload.id);
        return { ...res, ...buildStudioPayload() };
      }
      case "social:updateItem": {
        const key = payload.key || payload.id;
        const rec = uStore.mediaItems?.[key] || Object.values(uStore.mediaItems || {}).find((m) => m.id === key);
        if (!rec) throw new Error("Item not found");
        const activeUser = getActiveUser(uStore);
        const patch = payload.patch || {};
        if (typeof patch.favorite === "boolean") {
          const hasFav = activeUser.favorites.includes(rec.key);
          if (patch.favorite && !hasFav) activeUser.favorites.unshift(rec.key);
          else if (!patch.favorite && hasFav) activeUser.favorites = activeUser.favorites.filter((k) => k !== rec.key);
        }
        if (typeof patch.watchLater === "boolean") {
          const hasWl = activeUser.watchLater.includes(rec.key);
          if (patch.watchLater && !hasWl) activeUser.watchLater.unshift(rec.key);
          else if (!patch.watchLater && hasWl) activeUser.watchLater = activeUser.watchLater.filter((k) => k !== rec.key);
        }
        if (typeof patch.notes === "string") activeUser.notes[rec.key] = patch.notes;
        return { item: hydrateItemForUser(uStore, rec.key), ...buildStudioPayload() };
      }
      case "social:removeItem": {
        const key = payload.key || payload.id;
        const rec = uStore.mediaItems?.[key] || Object.values(uStore.mediaItems || {}).find((m) => m.id === key);
        if (rec) {
          const activeUser = getActiveUser(uStore);
          activeUser.favorites = activeUser.favorites.filter((k) => k !== rec.key);
          activeUser.watchLater = activeUser.watchLater.filter((k) => k !== rec.key);
          for (const pl of activeUser.playlists) pl.items = pl.items.filter((k) => k !== rec.key);
          delete uStore.mediaItems[rec.key];
        }
        return buildStudioPayload();
      }
      case "social:addBookmark": {
        const key = payload.key || payload.id;
        const rec = uStore.mediaItems?.[key] || Object.values(uStore.mediaItems || {}).find((m) => m.id === key);
        if (rec) {
          const activeUser = getActiveUser(uStore);
          const list = activeUser.bookmarks[rec.key] || [];
          const bm = {
            id: `bm-${Date.now()}`,
            time: Math.max(0, Math.floor(Number(payload.time) || 0)),
            label: String(payload.label || "").trim() || "Bookmark",
          };
          activeUser.bookmarks[rec.key] = [...list, bm].sort((a, b) => a.time - b.time);
        }
        return { item: rec ? hydrateItemForUser(uStore, rec.key) : null, ...buildStudioPayload() };
      }
      case "social:removeBookmark": {
        const key = payload.key || payload.id;
        const rec = uStore.mediaItems?.[key] || Object.values(uStore.mediaItems || {}).find((m) => m.id === key);
        if (rec) {
          const activeUser = getActiveUser(uStore);
          activeUser.bookmarks[rec.key] = (activeUser.bookmarks[rec.key] || []).filter((b) => b.id !== payload.bookmarkId);
        }
        return { item: rec ? hydrateItemForUser(uStore, rec.key) : null, ...buildStudioPayload() };
      }
      case "social:playlists":
        return { playlists: getPlaylistsWithMeta(uStore) };
      case "social:playlistSave": {
        const playlist = payload.playlistId
          ? renamePlaylist(uStore, payload.playlistId, payload.name)
          : createPlaylist(uStore, payload.name);
        return { playlist, ...buildStudioPayload() };
      }
      case "social:playlistDelete":
        deletePlaylist(uStore, payload.playlistId);
        return buildStudioPayload();
      case "social:playlistAssign":
        if (payload.remove) {
          removeVideoFromPlaylist(uStore, payload.playlistId, payload.key || makeMediaKey(payload.item || { id: payload.id }));
        } else {
          addVideoToPlaylist(uStore, payload.playlistId, payload.item || payload.key || payload.id);
        }
        return buildStudioPayload();
      case "social:playlistReorder":
        reorderPlaylistItems(uStore, payload.playlistId, payload.mediaKey, payload.toIndex);
        return buildStudioPayload();
      case "social:history":
        return { history: getHistoryItems(uStore) };
      case "social:historyProgress": {
        const res = recordPlaybackProgress(uStore, payload);
        return { ...res, history: getHistoryItems(uStore) };
      }
      case "social:historyDelete":
        deleteHistoryItem(uStore, payload.mediaKey);
        return buildStudioPayload();
      case "social:historyClear":
        clearHistory(uStore);
        return buildStudioPayload();
      case "social:users":
        return { profiles: listUserProfiles(uStore), activeUserId: uStore.activeUserId };
      case "social:switchUser":
        switchUserProfile(uStore, payload.userId);
        return buildStudioPayload();
      case "social:createUser":
        createUserProfile(uStore, payload.name);
        return buildStudioPayload();
      case "social:renameUser":
        renameUserProfile(uStore, payload.userId || uStore.activeUserId, payload.name);
        return buildStudioPayload();
      case "social:health": {
        let srvSources = [];
        try {
          const res = await fetch("/api/social/health");
          if (res.ok) {
            const j = await res.json();
            if (Array.isArray(j?.sources)) srvSources = j.sources;
          }
        } catch {
          // ignore
        }
        const bySrv = new Map(srvSources.map((s) => [s.id, s]));
        const adapters = defaultRegistry.list(st.settings.sourceConfigs);
        const sources = adapters.map((ad) => {
          const cfg = (st.settings.sourceConfigs || []).find((c) => c.id === ad.id) || {};
          const cached = st.healthMap[ad.id] || bySrv.get(ad.id) || {};
          return {
            id: ad.id,
            name: ad.name,
            hosts: ad.hosts,
            enabled: cfg.enabled !== false,
            priority: cfg.priority ?? 99,
            status: cached.status || "healthy",
            latencyMs: cached.latencyMs || 0,
            lastError: cached.lastError || "",
            lastCheckedAt: cached.lastCheckedAt || 0,
          };
        });
        return { sources, invidious: normalizeInvidiousInstances(st.settings.invidiousInstances) };
      }
      case "social:probeSource": {
        try {
          const res = await fetch("/api/social/health?probe=1");
          if (res.ok) {
            const j = await res.json();
            for (const s of j?.sources || []) {
              st.healthMap[s.id] = s;
            }
            if (payload.sourceId && st.healthMap[payload.sourceId]) {
              return st.healthMap[payload.sourceId];
            }
          }
        } catch {
          // ignore
        }
        return { id: payload.sourceId, status: "degraded", latencyMs: 0 };
      }
      case "social:invidiousSave": {
        let next = normalizeInvidiousInstances(st.settings.invidiousInstances);
        if (payload.action === "add") next = addInvidiousInstance(next, payload.url, payload.label, payload.isDefault);
        else if (payload.action === "remove") next = removeInvidiousInstance(next, payload.url);
        else if (payload.action === "setDefault") next = setDefaultInvidiousInstance(next, payload.url);
        else if (payload.action === "reorder") next = reorderInvidiousInstance(next, payload.url, payload.direction);
        st.settings.invidiousInstances = next;
        return { invidiousInstances: next };
      }
      case "social:invidiousProbe": {
        const list = payload.url
          ? [{ url: payload.url }]
          : normalizeInvidiousInstances(st.settings.invidiousInstances);
        const res = await fetch("/api/social/invidious/probe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ instances: list }),
        });
        if (res.ok) return await res.json();
        return { probes: [] };
      }
      case "social:openStudio": {
        const qs = new URLSearchParams();
        if (payload.url) qs.set("url", payload.url);
        if (payload.q) qs.set("q", payload.q);
        if (payload.title) qs.set("title", payload.title);
        wbState.pendingStudioQuery = qs.toString();
        wbState.activeApp = "j-social";
        renderExtensionTabs();
        setActiveView("studio");
        return { opened: true };
      }
      default:
        return {};
    }
  }

  if (slug === "j-rtl") {
    const st = extStores["j-rtl"];
    const jfontSt = extStores["j-font"];
    switch (type) {
      case "settings:get":
        return {
          ...st.settings,
          effectiveProfiles: getEffectiveProfiles(rtlBundledProfiles, st.settings),
        };
      case "settings:set":
        st.settings = { ...st.settings, ...(payload || {}) };
        if (payload?.lang) syncLangButtons(payload.lang);
        renderToolbarIcons();
        return {
          ...st.settings,
          effectiveProfiles: getEffectiveProfiles(rtlBundledProfiles, st.settings),
        };
      case "rtl:state": {
        const resolved = resolveRtlForHost(site, rtlBundledProfiles, st.settings);
        const fontResolved = resolveFontForHost(site, jfontSt.settings);
        return {
          host: site,
          resolved,
          jfont: {
            installed: true,
            extension: "j-font",
            host: site,
            resolved: fontResolved,
            presets: BUNDLED_FONTS,
          },
          effectiveProfiles: getEffectiveProfiles(rtlBundledProfiles, st.settings),
          settings: { ...st.settings },
        };
      }
      case "rtl:toggleProfile": {
        const id = String(payload.id || "").trim();
        const set = new Set(st.settings.disabledProfileIds || []);
        if (set.has(id)) set.delete(id);
        else set.add(id);
        st.settings.disabledProfileIds = Array.from(set);
        renderToolbarIcons();
        return { effectiveProfiles: getEffectiveProfiles(rtlBundledProfiles, st.settings) };
      }
      case "rtl:saveCustomSite": {
        const host = normalizeHostname(payload.host || "");
        if (!host) throw new Error("Invalid domain.");
        const list = [...(st.settings.customSites || [])];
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
        st.settings.customSites = list;
        renderToolbarIcons();
        return { customSites: list, saved: next };
      }
      case "rtl:removeCustomSite": {
        const host = normalizeHostname(payload.host || "");
        st.settings.customSites = (st.settings.customSites || []).filter((s) => s.host !== host);
        renderToolbarIcons();
        return { customSites: st.settings.customSites };
      }
      case "rtl:updateFromGithub": {
        const targetUrl = String(payload.url || st.settings.githubProfileUrl || DEFAULT_GITHUB_PROFILES_URL).trim();
        if (!/^https:\/\//i.test(targetUrl)) throw new Error("GitHub Raw HTTPS URL required.");
        let rawJson = null;
        if (targetUrl === DEFAULT_GITHUB_PROFILES_URL) {
          const localRes = await fetch("/apps/j-rtl/src/profiles/rtl-profiles.json", { cache: "no-store" });
          rawJson = await localRes.json();
        } else {
          const res = await fetch(targetUrl, { cache: "no-store" });
          if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
          rawJson = await res.json();
        }
        const parsed = parseRemoteProfilesManifest(rawJson);
        st.settings.githubProfileUrl = targetUrl;
        st.settings.remoteProfiles = parsed;
        renderToolbarIcons();
        return {
          remoteProfiles: parsed,
          effectiveProfiles: getEffectiveProfiles(rtlBundledProfiles, st.settings),
        };
      }
      case "rtl:resetProfiles":
        st.settings.remoteProfiles = null;
        st.settings.disabledProfileIds = [];
        renderToolbarIcons();
        return {
          remoteProfiles: null,
          effectiveProfiles: getEffectiveProfiles(rtlBundledProfiles, st.settings),
        };
      case "jfont:status": {
        const targetHost = normalizeHostname(payload.host || site);
        return {
          installed: true,
          extension: "j-font",
          host: targetHost,
          resolved: resolveFontForHost(targetHost, jfontSt.settings),
          presets: BUNDLED_FONTS,
        };
      }
      case "jfont:open":
        window.__JTOOLS_WORKBENCH__.openOptions("j-font");
        return { opened: true };
      default:
        return {};
    }
  }

  return {};
}

// Expose live bridge for same-origin iframes (`workbench/shim.js`)
window.__JTOOLS_WORKBENCH__ = {
  getFirefoxTheme,
  getActiveSite() {
    return wbState.activeSite;
  },
  dispatchExtensionMessage,
  openOptions(slug, hash = "") {
    wbState.activeApp = slug || wbState.activeApp;
    wbState.pendingOptionsHash = hash || "";
    renderExtensionTabs();
    setActiveView("options");
  },
  openStudio(slug, query = "") {
    wbState.activeApp = slug || "j-social";
    wbState.pendingStudioQuery = query || "";
    renderExtensionTabs();
    setActiveView("studio");
  },
};

const extTabsEl = document.getElementById("ext-tabs");
const toolbarExtIconsEl = document.getElementById("toolbar-ext-icons");
const stageOptionsEl = document.getElementById("stage-options");
const stageStudioEl = document.getElementById("stage-studio");
const stagePopupEl = document.getElementById("stage-popup");
const optionsFrame = document.getElementById("options-frame");
const studioFrame = document.getElementById("studio-frame");
const popupFrame = document.getElementById("popup-frame");
const viewOptionsBtn = document.getElementById("view-options");
const viewPopupBtn = document.getElementById("view-popup");
const viewStudioBtn = document.getElementById("view-studio");
const themePresetSelect = document.getElementById("theme-preset");
const activeSiteSelect = document.getElementById("active-site");
const mockUrlEl = document.getElementById("mock-url");
const langEnBtn = document.getElementById("lang-en");
const langFaBtn = document.getElementById("lang-fa");
const downloadXpiEl = document.getElementById("download-xpi");
const downloadXpiLabelEl = document.getElementById("download-xpi-label");

function syncLangButtons(lang) {
  wbState.lang = lang;
  langEnBtn.classList.toggle("active", lang === "en");
  langFaBtn.classList.toggle("active", lang === "fa");
}

function updateViewButtonsForActiveExt() {
  const ext = wbState.extensions.find((e) => e.slug === wbState.activeApp);
  const hasStudio = Boolean(ext?.studioUrl);
  viewStudioBtn.classList.toggle("hidden", !hasStudio);
  if (!hasStudio && wbState.activeView === "studio") {
    wbState.activeView = "options";
  }

  if (ext?.xpiUrl) {
    downloadXpiEl.href = ext.xpiUrl;
    downloadXpiEl.setAttribute("download", ext.xpiFilename);
    downloadXpiLabelEl.textContent = ext.xpiFilename;
    downloadXpiEl.classList.remove("hidden");
  } else {
    downloadXpiEl.classList.add("hidden");
  }
}

function renderExtensionTabs() {
  extTabsEl.replaceChildren();
  for (const ext of wbState.extensions) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "wb-ext-tab" + (ext.slug === wbState.activeApp ? " active" : "");
    btn.dataset.slug = ext.slug;
    const img = document.createElement("img");
    img.src = ext.icon;
    img.alt = "";
    const span = document.createElement("span");
    span.textContent = ext.name;
    btn.append(img, span);
    btn.addEventListener("click", () => {
      wbState.activeApp = ext.slug;
      updateViewButtonsForActiveExt();
      renderExtensionTabs();
      renderToolbarIcons();
      setActiveView(wbState.activeView);
    });
    extTabsEl.append(btn);
  }
}

function renderToolbarIcons() {
  toolbarExtIconsEl.replaceChildren();
  const site = wbState.activeSite;
  const fix = SITE_FIXTURES[site] || SITE_FIXTURES["github.com"];
  for (const ext of wbState.extensions) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fx-tb-btn" + (ext.slug === wbState.activeApp ? " active" : "");
    btn.title = ext.name;
    btn.dataset.slug = ext.slug;
    const img = document.createElement("img");
    let iconSrc = ext.icon;
    if (ext.slug === "j-flag" && extStores["j-flag"].settings.displayMode !== "badge") {
      const hit = lookupIP(fix.ips[0], extStores["j-flag"].customDb?.v4 || null);
      if (hit?.cc && /^[A-Z]{2}$/.test(hit.cc) && hit.cc !== "ZZ") {
        iconSrc = `/apps/j-flag/${getToolbarFlagIconPath(hit.cc)}`;
      }
    }
    img.src = iconSrc;
    img.alt = ext.name;
    btn.append(img);
    const badge = getToolbarBadgeFor(ext.slug);
    if (badge) {
      const b = document.createElement("span");
      b.className = "fx-tb-badge";
      b.textContent = badge;
      btn.append(b);
    }
    btn.addEventListener("click", () => {
      wbState.activeApp = ext.slug;
      updateViewButtonsForActiveExt();
      renderExtensionTabs();
      renderToolbarIcons();
      loadActiveFrame();
    });
    toolbarExtIconsEl.append(btn);
  }
}

function setActiveView(view) {
  const ext = wbState.extensions.find((e) => e.slug === wbState.activeApp);
  if (view === "studio" && !ext?.studioUrl) view = "options";
  wbState.activeView = view;

  viewOptionsBtn.classList.toggle("active", view === "options");
  viewPopupBtn.classList.toggle("active", view === "popup");
  viewStudioBtn.classList.toggle("active", view === "studio");

  stageOptionsEl.classList.toggle("hidden", view !== "options");
  stageStudioEl.classList.toggle("hidden", view !== "studio");
  stagePopupEl.classList.toggle("hidden", view !== "popup");

  loadActiveFrame();
}

function loadActiveFrame() {
  const ext = wbState.extensions.find((e) => e.slug === wbState.activeApp);
  if (!ext) return;
  updateViewButtonsForActiveExt();
  mockUrlEl.textContent = `https://${wbState.activeSite}/`;
  const bust = `&_t=${Date.now()}`;
  const hash = wbState.pendingOptionsHash || "";
  if (wbState.activeView === "popup") {
    popupFrame.src = ext.popupUrl + bust;
  } else if (wbState.activeView === "studio" && ext.studioUrl) {
    const extraQs = wbState.pendingStudioQuery ? "&" + wbState.pendingStudioQuery.replace(/^[?&]+/, "") : "";
    wbState.pendingStudioQuery = "";
    studioFrame.src = ext.studioUrl + extraQs + bust;
  } else {
    wbState.pendingOptionsHash = "";
    optionsFrame.src = ext.optionsUrl + bust + hash;
  }
}

function resizePopupFrame() {
  try {
    const doc = popupFrame.contentDocument;
    if (!doc?.body) return;
    const h = Math.max(320, Math.min(620, doc.body.scrollHeight + 4));
    popupFrame.style.height = `${h}px`;
  } catch {
    // ignore
  }
}

popupFrame.addEventListener("load", () => {
  setTimeout(resizePopupFrame, 80);
  setTimeout(resizePopupFrame, 300);
});

viewOptionsBtn.addEventListener("click", () => setActiveView("options"));
viewPopupBtn.addEventListener("click", () => setActiveView("popup"));
viewStudioBtn.addEventListener("click", () => setActiveView("studio"));

themePresetSelect.addEventListener("change", () => {
  wbState.themePreset = themePresetSelect.value;
  for (const store of Object.values(extStores)) {
    store.settings.theme = "system";
  }
  syncChromeColors();
  broadcastThemeToFrames();
});

activeSiteSelect.addEventListener("change", () => {
  wbState.activeSite = activeSiteSelect.value;
  renderToolbarIcons();
  loadActiveFrame();
});

langEnBtn.addEventListener("click", () => {
  setAllExtensionsLang("en");
  syncLangButtons("en");
  loadActiveFrame();
});

langFaBtn.addEventListener("click", () => {
  setAllExtensionsLang("fa");
  syncLangButtons("fa");
  loadActiveFrame();
});

async function boot() {
  setAllExtensionsLang("en");
  syncChromeColors();
  activeSiteSelect.value = wbState.activeSite;
  const [extRes, rtlProfilesRes] = await Promise.all([
    fetch("/api/extensions"),
    fetch("/apps/j-rtl/src/profiles/rtl-profiles.json").catch(() => null),
  ]);
  const data = await extRes.json();
  if (rtlProfilesRes?.ok) {
    const rtlJson = await rtlProfilesRes.json().catch(() => null);
    if (Array.isArray(rtlJson?.profiles) && rtlJson.profiles.length) {
      rtlBundledProfiles = rtlJson.profiles;
    }
  }
  wbState.extensions = Array.isArray(data.extensions) ? data.extensions : [];
  if (wbState.extensions.length && !wbState.extensions.some((e) => e.slug === wbState.activeApp)) {
    wbState.activeApp = wbState.extensions[0].slug;
  }
  updateViewButtonsForActiveExt();
  renderExtensionTabs();
  renderToolbarIcons();
  setActiveView(wbState.activeView);
}

boot();
