/**
 * J RTL pure engine — strictly handles RTL/LTR bidirectional detection,
 * platform matching (built-in AI platforms + user custom sites), CSS generation
 * WITHOUT injecting or altering web fonts (fonts are delegated to J Font),
 * and GitHub remote profile manifest parsing & merging.
 */
import { normalizeHostname, hostMatchesRule } from "../core/utils/domain.js";

export const JFONT_EXTENSION_ID = "jtools-font@jdevloper.id";
export const DEFAULT_GITHUB_PROFILES_URL =
  "https://raw.githubusercontent.com/javadalmasi/J-Tools/main/apps/j-rtl/src/profiles/rtl-profiles.json";

export const RTL_CHAR_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const CODE_FENCE_RE = /```[\s\S]*?```/g;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const URL_RE = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;
const MATH_RE = /\$\$[\s\S]*?\$\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$[^$\n]+\$/g;

export const DEFAULT_RTL_SETTINGS = {
  enabled: true,
  autoRTL: true,
  preserveCodeLtr: true,
  preserveMathLtr: true,
  debugMode: false,
  rtlThreshold: 0.25,
  githubProfileUrl: DEFAULT_GITHUB_PROFILES_URL,
  disabledProfileIds: [],
  customSites: [],
  remoteProfiles: null,
  lang: "en",
  theme: "system",
};

/**
 * Strip code blocks, inline code, URLs, and LaTeX math, then compute RTL ratio.
 * Returns `{ isRTL, ratio }` without touching font styles.
 */
export function detectTextDirection(text, threshold = 0.25) {
  const cleaned = String(text || "")
    .replace(MATH_RE, " ")
    .replace(CODE_FENCE_RE, " ")
    .replace(INLINE_CODE_RE, " ")
    .replace(URL_RE, " ")
    .trim();
  if (cleaned.length < 2) return { isRTL: false, ratio: 0 };

  let rtl = 0;
  let significant = 0;
  for (const ch of cleaned) {
    if (RTL_CHAR_RE.test(ch)) {
      rtl++;
      significant++;
    } else if (/[A-Za-z0-9]/.test(ch)) {
      significant++;
    }
  }
  if (significant === 0) return { isRTL: false, ratio: 0 };
  const ratio = rtl / significant;
  return { isRTL: ratio >= Number(threshold || 0.25), ratio };
}

/**
 * Combine built-in (or GitHub-synced) platform profiles with enabled status.
 * @param {any[]} baseProfiles
 * @param {any} settings
 */
export function getEffectiveProfiles(baseProfiles, settings = DEFAULT_RTL_SETTINGS) {
  const remoteList = Array.isArray(settings?.remoteProfiles?.profiles)
    ? settings.remoteProfiles.profiles
    : null;
  const sourceList = remoteList && remoteList.length ? remoteList : baseProfiles || [];
  const disabledSet = new Set(settings?.disabledProfileIds || []);

  return sourceList.map((p) => ({
    ...p,
    enabled: p.enabled !== false && !disabledSet.has(p.id),
  }));
}

/**
 * Resolve whether J RTL should activate for `host`.
 * IMPORTANT: Only supported built-in/synced sites or user custom sites activate!
 * Unsupported domains return `{ supported: false, active: false, ... }`.
 *
 * @param {string} rawHost
 * @param {any[]} baseProfiles
 * @param {any} settings
 */
export function resolveRtlForHost(rawHost, baseProfiles, settings = DEFAULT_RTL_SETTINGS) {
  const host = normalizeHostname(rawHost || "");
  if (!host) {
    return { host: "", supported: false, active: false, source: null, profile: null, customSite: null };
  }

  // 1. User custom sites take precedence (allows overriding built-in sites with custom CSS too)
  for (const site of settings?.customSites || []) {
    if (hostMatchesRule(host, site.host, site.mode === "exact" ? "exact" : "subdomains")) {
      return {
        host,
        supported: true,
        active: settings.enabled !== false && site.enabled !== false,
        source: "custom",
        profile: null,
        customSite: site,
      };
    }
  }

  // 2. Supported AI / RTL platform profiles
  const profiles = getEffectiveProfiles(baseProfiles, settings);
  for (const profile of profiles) {
    const matched = (profile.hosts || []).some((h) => hostMatchesRule(host, h, "subdomains"));
    if (matched) {
      return {
        host,
        supported: true,
        active: settings.enabled !== false && profile.enabled !== false,
        source: "builtin",
        profile,
        customSite: null,
      };
    }
  }

  // 3. Unsupported site — do NOT run automatically!
  return {
    host,
    supported: false,
    active: false,
    source: null,
    profile: null,
    customSite: null,
  };
}

/**
 * Build pure bidirectional/RTL CSS for an active resolved profile/custom site.
 * Deliberately NEVER emits `@font-face` or `font-family` declarations — typography
 * belongs exclusively to J Font (`jtools-font@jdevloper.id`).
 */
export function buildRtlCSS(resolved, settings = DEFAULT_RTL_SETTINGS) {
  if (!resolved?.active) return "";

  const rules = [
    `[data-jrtl-dir="rtl"], .j-rtl-block { direction: rtl !important; text-align: right !important; unicode-bidi: plaintext !important; }`,
    `[data-jrtl-dir="rtl"] > *:not([dir="ltr"]):not(code):not(pre):not(.katex):not(.MathJax):not(math):not(mjx-container) { text-align: right !important; }`,
    `[data-jrtl-dir="rtl"] blockquote { border-right: 3px solid currentColor !important; border-left: none !important; padding-right: 16px !important; padding-left: 0 !important; margin-right: 0 !important; margin-left: 16px !important; }`,
    `[data-jrtl-dir="rtl"] ul, [data-jrtl-dir="rtl"] ol { padding-right: 24px !important; padding-left: 0 !important; }`,
    `[data-jrtl-dir="rtl"] table { direction: rtl !important; }`,
    `[data-jrtl-dir="rtl"] td, [data-jrtl-dir="rtl"] th { text-align: right !important; }`,
    `[data-jrtl-dir="rtl"] a[href^="http"] { direction: ltr !important; unicode-bidi: embed !important; }`,
  ];

  if (settings?.preserveCodeLtr !== false) {
    rules.push(
      `[data-jrtl-dir="rtl"] pre, [data-jrtl-dir="rtl"] code, [data-jrtl-dir="rtl"] pre *, [data-jrtl-dir="rtl"] code * { direction: ltr !important; text-align: left !important; unicode-bidi: embed !important; }`,
    );
  }

  if (settings?.preserveMathLtr !== false) {
    rules.push(
      `[data-jrtl-dir="rtl"] .katex, [data-jrtl-dir="rtl"] .MathJax, [data-jrtl-dir="rtl"] math, [data-jrtl-dir="rtl"] mjx-container, .j-rtl-math { direction: ltr !important; text-align: left !important; unicode-bidi: embed !important; }`,
    );
  }

  if (settings?.debugMode) {
    rules.push(`[data-jrtl-dir="rtl"] { outline: 1px dashed rgba(16, 185, 129, 0.55) !important; }`);
  }

  if (resolved.profile?.css) {
    rules.push(String(resolved.profile.css));
  }
  if (resolved.customSite?.customCss) {
    rules.push(String(resolved.customSite.customCss));
  }

  return rules.join("\n");
}

/**
 * Validate and normalize a remote `rtl-profiles.json` fetched from GitHub.
 * Strips any accidental `@font-face` so remote updates remain font-free.
 * @param {any} raw
 */
export function parseRemoteProfilesManifest(raw) {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid RTL profiles JSON payload.");
  }
  const list = Array.isArray(raw.profiles) ? raw.profiles : Array.isArray(raw) ? raw : null;
  if (!list || !list.length) {
    throw new Error("Remote profiles manifest contains no profiles.");
  }

  const sanitized = [];
  for (const item of list) {
    const id = String(item?.id || item?.name || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    const name = String(item?.name || id).trim();
    const hosts = Array.isArray(item?.hosts)
      ? item.hosts.map((h) => normalizeHostname(h)).filter(Boolean)
      : [];
    if (!id || !hosts.length) continue;
    sanitized.push({
      id,
      name,
      hosts,
      color: String(item.color || "#0f7b3e"),
      enabled: item.enabled !== false,
      containerSelector: String(item.containerSelector || "main"),
      messageSelectors: Array.isArray(item.messageSelectors) ? item.messageSelectors.map(String) : [".markdown", "article"],
      inputSelectors: Array.isArray(item.inputSelectors) ? item.inputSelectors.map(String) : ["textarea", "[contenteditable=\"true\"]"],
      css: String(item.css || "").replace(/@font-face\s*\{[\s\S]*?\}/gi, ""),
    });
  }

  if (!sanitized.length) {
    throw new Error("No valid site profiles found in remote manifest.");
  }

  return {
    format: "jtools-rtl-profiles-1",
    version: String(raw.version || "remote"),
    updatedAt: String(raw.updatedAt || new Date().toISOString().slice(0, 10)),
    syncedAt: new Date().toISOString(),
    profiles: sanitized,
  };
}
