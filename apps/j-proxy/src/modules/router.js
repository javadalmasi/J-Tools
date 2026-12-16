/**
 * Pure Firefox `browser.proxy.onRequest` routing engine for J Proxy.
 * Decoupled from WebExtension APIs for fast deterministic execution and unit testing.
 */
import { normalizeHostname, hostMatchesRule } from "../core/utils/domain.js";
import { parseIP, isPrivateIP, isLoopback } from "../core/utils/ip.js";

export const DEFAULT_PROXY_PROFILES = [
  {
    id: "local-socks5",
    name: "Local SOCKS5 (10808)",
    type: "socks",
    host: "127.0.0.1",
    port: 10808,
    proxyDNS: true,
    username: "",
    password: "",
  },
  {
    id: "local-http",
    name: "Local HTTP (10809)",
    type: "http",
    host: "127.0.0.1",
    port: 10809,
    proxyDNS: false,
    username: "",
    password: "",
  },
];

export const DEFAULT_BYPASS_LIST = [
  "localhost",
  "127.0.0.1",
  "::1",
  "local",
  "lan",
];

export const DEFAULT_PROXY_SETTINGS = {
  mode: "smart", // "direct" | "smart" | "global"
  activeProfileId: "local-socks5",
  bypassLocal: true,
  bypassList: [...DEFAULT_BYPASS_LIST],
  lang: "en",
  theme: "system",
  profiles: DEFAULT_PROXY_PROFILES.map((p) => ({ ...p })),
  rules: [],
};

/**
 * Convert a J Proxy profile into a Firefox `browser.proxy.ProxyInfo` object.
 * @param {any} profile
 */
export function toFirefoxProxyInfo(profile) {
  if (!profile || !profile.host || !profile.port) return { type: "direct" };
  const type = ["socks", "socks4", "http", "https"].includes(profile.type) ? profile.type : "socks";
  const info = {
    type,
    host: String(profile.host).trim(),
    port: Math.max(1, Math.min(65535, Number(profile.port) || 1080)),
  };
  if (type === "socks" || type === "socks4") {
    info.proxyDNS = profile.proxyDNS !== false;
  }
  if (profile.username) info.username = String(profile.username);
  if (profile.password) info.password = String(profile.password);
  return info;
}

/**
 * Check if a hostname should bypass all proxies.
 * @param {string} host
 * @param {typeof DEFAULT_PROXY_SETTINGS} config
 */
export function isBypassedHost(host, config) {
  const h = normalizeHostname(host);
  if (!h) return true;
  if (config.bypassLocal !== false) {
    if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local")) return true;
    const ip = parseIP(h);
    if (ip && (isPrivateIP(ip) || isLoopback(ip))) return true;
  }
  for (const raw of config.bypassList || []) {
    const entry = normalizeHostname(raw.replace(/^\*\./, ""));
    if (!entry) continue;
    if (hostMatchesRule(h, entry, "subdomains")) return true;
  }
  return false;
}

/**
 * Resolve routing decision for a URL given current J Proxy configuration.
 * @param {string} url
 * @param {typeof DEFAULT_PROXY_SETTINGS} config
 * @returns {{ proxyInfo: any, matchedRule: any|null, profile: any|null, reason: string }}
 */
export function resolveProxyForUrl(url, config = DEFAULT_PROXY_SETTINGS) {
  const cfg = { ...DEFAULT_PROXY_SETTINGS, ...(config || {}) };
  if (cfg.mode === "direct") {
    return { proxyInfo: { type: "direct" }, matchedRule: null, profile: null, reason: "direct-mode" };
  }

  let host = "";
  try {
    host = normalizeHostname(new URL(url).hostname);
  } catch {
    host = normalizeHostname(url);
  }
  if (!host || isBypassedHost(host, cfg)) {
    return { proxyInfo: { type: "direct" }, matchedRule: null, profile: null, reason: "bypass" };
  }

  const profiles = Array.isArray(cfg.profiles) ? cfg.profiles : [];
  const rules = Array.isArray(cfg.rules) ? cfg.rules : [];

  if (cfg.mode === "smart") {
    const activeRules = rules.filter((r) => r.enabled !== false);
    const exact = activeRules.find((r) => hostMatchesRule(host, r.host, "exact"));
    const sub = activeRules.find((r) => r.mode !== "exact" && hostMatchesRule(host, r.host, "subdomains"));
    const matched = exact || sub || null;
    if (!matched) {
      return { proxyInfo: { type: "direct" }, matchedRule: null, profile: null, reason: "no-rule" };
    }
    if (matched.profileId === "direct") {
      return { proxyInfo: { type: "direct" }, matchedRule: matched, profile: null, reason: "rule-direct" };
    }
    const profile =
      profiles.find((p) => p.id === matched.profileId) ||
      profiles.find((p) => p.id === cfg.activeProfileId) ||
      null;
    if (!profile) {
      return { proxyInfo: { type: "direct" }, matchedRule: matched, profile: null, reason: "missing-profile" };
    }
    return {
      proxyInfo: toFirefoxProxyInfo(profile),
      matchedRule: matched,
      profile,
      reason: "rule-proxy",
    };
  }

  // Global proxy mode
  const profile = profiles.find((p) => p.id === cfg.activeProfileId) || profiles[0] || null;
  if (!profile) {
    return { proxyInfo: { type: "direct" }, matchedRule: null, profile: null, reason: "missing-profile" };
  }
  return {
    proxyInfo: toFirefoxProxyInfo(profile),
    matchedRule: null,
    profile,
    reason: "global-proxy",
  };
}
