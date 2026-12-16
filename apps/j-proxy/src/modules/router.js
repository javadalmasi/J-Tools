/**
 * Pure Firefox `browser.proxy.onRequest` routing engine for J Proxy.
 * Includes:
 *  - Domain & subdomain routing rules
 *  - Country / Geo-location routing rules (`IR`, `DE`, `NL`, `US`, etc.)
 *  - Split DNS settings for Proxy traffic vs Direct/Local traffic (Shecan, 403, DoH, SOCKS5 Remote DNS, Custom)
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

export const DNS_PRESETS = {
  proxy: [
    { id: "socks5-remote", label: "SOCKS5 Remote DNS (Anti-Leak)", endpoint: "remote" },
    { id: "cloudflare-doh", label: "Cloudflare DoH (1.1.1.1)", endpoint: "https://cloudflare-dns.com/dns-query" },
    { id: "quad9-doh", label: "Quad9 DoH (9.9.9.9)", endpoint: "https://dns.quad9.net/dns-query" },
    { id: "google-doh", label: "Google DoH (8.8.8.8)", endpoint: "https://dns.google/dns-query" },
    { id: "custom", label: "Custom Proxy DNS / DoH", endpoint: "" },
  ],
  direct: [
    { id: "system", label: "System / ISP Default", endpoint: "system" },
    { id: "shecan", label: "Shecan DNS (178.22.122.100)", endpoint: "178.22.122.100" },
    { id: "403-online", label: "403.online DNS (10.202.10.202)", endpoint: "10.202.10.202" },
    { id: "radar-game", label: "Radar Game (10.202.10.10)", endpoint: "10.202.10.10" },
    { id: "cloudflare", label: "Cloudflare (1.1.1.1)", endpoint: "1.1.1.1" },
    { id: "quad9", label: "Quad9 (9.9.9.9)", endpoint: "9.9.9.9" },
    { id: "custom", label: "Custom Direct DNS", endpoint: "" },
  ],
};

export const COUNTRY_OPTIONS = [
  { code: "IR", name: "Iran (IR)", nameFa: "ایران (IR)" },
  { code: "DE", name: "Germany (DE)", nameFa: "آلمان (DE)" },
  { code: "NL", name: "Netherlands (NL)", nameFa: "هلند (NL)" },
  { code: "US", name: "United States (US)", nameFa: "آمریکا (US)" },
  { code: "GB", name: "United Kingdom (GB)", nameFa: "بریتانیا (GB)" },
  { code: "FR", name: "France (FR)", nameFa: "فرانسه (FR)" },
  { code: "TR", name: "Turkey (TR)", nameFa: "ترکیه (TR)" },
  { code: "AE", name: "UAE (AE)", nameFa: "امارات (AE)" },
  { code: "JP", name: "Japan (JP)", nameFa: "ژاپن (JP)" },
  { code: "SG", name: "Singapore (SG)", nameFa: "سنگاپور (SG)" },
  { code: "CN", name: "China (CN)", nameFa: "چین (CN)" },
  { code: "RU", name: "Russia (RU)", nameFa: "روسیه (RU)" },
];

export const DEFAULT_DNS_SETTINGS = {
  proxyDnsMode: "socks5-remote",
  proxyDnsCustom: "",
  directDnsMode: "shecan",
  directDnsCustom: "",
  forceProxyDns: true,
};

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
  dnsSettings: { ...DEFAULT_DNS_SETTINGS },
  lang: "en",
  theme: "system",
  profiles: DEFAULT_PROXY_PROFILES.map((p) => ({ ...p })),
  rules: [],
  countryRules: [
    { id: "geo-ir-direct", countryCode: "IR", profileId: "direct", enabled: true },
  ],
};

const KNOWN_HOST_COUNTRIES = new Map([
  ["aparat.com", "IR"],
  ["namasha.com", "IR"],
  ["ifilo.net", "IR"],
  ["cafevido.com", "IR"],
  ["tamasha.com", "IR"],
  ["varzesh3.com", "IR"],
  ["digikala.com", "IR"],
  ["shecan.ir", "IR"],
  ["hetzner.com", "DE"],
  ["github.com", "US"],
  ["mozilla.org", "US"],
  ["cloudflare.com", "US"],
  ["openai.com", "US"],
  ["chatgpt.com", "US"],
  ["anthropic.com", "US"],
  ["claude.ai", "US"],
  ["google.com", "US"],
  ["youtube.com", "US"],
]);

const CCTLD_COUNTRY_MAP = {
  ir: "IR",
  de: "DE",
  nl: "NL",
  us: "US",
  uk: "GB",
  gb: "GB",
  fr: "FR",
  tr: "TR",
  ae: "AE",
  jp: "JP",
  sg: "SG",
  cn: "CN",
  ru: "RU",
  ca: "CA",
  au: "AU",
  in: "IN",
  br: "BR",
  it: "IT",
  es: "ES",
  se: "SE",
  ch: "CH",
};

/**
 * Infer country ISO-3166 alpha-2 code from hostname ccTLD or well-known service table.
 */
export function inferCountryFromHost(rawHost) {
  const host = normalizeHostname(rawHost);
  if (!host) return "";
  for (const [known, cc] of KNOWN_HOST_COUNTRIES.entries()) {
    if (host === known || host.endsWith(`.${known}`)) return cc;
  }
  const tld = host.split(".").pop()?.toLowerCase() || "";
  if (CCTLD_COUNTRY_MAP[tld]) return CCTLD_COUNTRY_MAP[tld];
  return "";
}

/**
 * Resolve effective DNS preset / custom endpoint depending on whether traffic is proxied or direct.
 */
export function resolveActiveDnsConfig(isProxied, config = DEFAULT_PROXY_SETTINGS) {
  const dns = { ...DEFAULT_DNS_SETTINGS, ...(config?.dnsSettings || {}) };
  if (isProxied) {
    const preset = DNS_PRESETS.proxy.find((p) => p.id === dns.proxyDnsMode) || DNS_PRESETS.proxy[0];
    const endpoint = dns.proxyDnsMode === "custom" ? String(dns.proxyDnsCustom || "").trim() || "remote" : preset.endpoint;
    return {
      kind: "proxy",
      mode: preset.id,
      label: preset.id === "custom" && dns.proxyDnsCustom ? dns.proxyDnsCustom : preset.label,
      endpoint,
    };
  }
  const preset = DNS_PRESETS.direct.find((p) => p.id === dns.directDnsMode) || DNS_PRESETS.direct[0];
  const endpoint = dns.directDnsMode === "custom" ? String(dns.directDnsCustom || "").trim() || "system" : preset.endpoint;
  return {
    kind: "direct",
    mode: preset.id,
    label: preset.id === "custom" && dns.directDnsCustom ? dns.directDnsCustom : preset.label,
    endpoint,
  };
}

/**
 * Convert a J Proxy profile into a Firefox `browser.proxy.ProxyInfo` object.
 * @param {any} profile
 * @param {any} [dnsSettings]
 */
export function toFirefoxProxyInfo(profile, dnsSettings = DEFAULT_DNS_SETTINGS) {
  if (!profile || !profile.host || !profile.port) return { type: "direct" };
  const type = ["socks", "socks4", "http", "https"].includes(profile.type) ? profile.type : "socks";
  const info = {
    type,
    host: String(profile.host).trim(),
    port: Math.max(1, Math.min(65535, Number(profile.port) || 1080)),
  };
  if (type === "socks" || type === "socks4") {
    info.proxyDNS = dnsSettings?.forceProxyDns !== false ? true : profile.proxyDNS !== false;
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
 * Evaluates bypass -> domain rules -> country/geo rules -> global fallback, and attaches active Split DNS config.
 * @param {string} url
 * @param {typeof DEFAULT_PROXY_SETTINGS} config
 * @param {{countryCode?: string}} [context]
 */
export function resolveProxyForUrl(url, config = DEFAULT_PROXY_SETTINGS, context = {}) {
  const cfg = { ...DEFAULT_PROXY_SETTINGS, ...(config || {}) };
  const dnsCfg = { ...DEFAULT_DNS_SETTINGS, ...(cfg.dnsSettings || {}) };

  let host = "";
  try {
    host = normalizeHostname(new URL(url).hostname);
  } catch {
    host = normalizeHostname(url);
  }
  const countryCode = String(context?.countryCode || inferCountryFromHost(host) || "").toUpperCase();

  if (cfg.mode === "direct") {
    return {
      proxyInfo: { type: "direct" },
      matchedRule: null,
      matchedCountryRule: null,
      countryCode,
      profile: null,
      dnsConfig: resolveActiveDnsConfig(false, cfg),
      reason: "direct-mode",
    };
  }

  if (!host || isBypassedHost(host, cfg)) {
    return {
      proxyInfo: { type: "direct" },
      matchedRule: null,
      matchedCountryRule: null,
      countryCode,
      profile: null,
      dnsConfig: resolveActiveDnsConfig(false, cfg),
      reason: "bypass",
    };
  }

  const profiles = Array.isArray(cfg.profiles) ? cfg.profiles : [];
  const rules = Array.isArray(cfg.rules) ? cfg.rules : [];
  const countryRules = Array.isArray(cfg.countryRules) ? cfg.countryRules : [];

  if (cfg.mode === "smart") {
    // 1. Domain & subdomain rules take priority
    const activeRules = rules.filter((r) => r.enabled !== false);
    const exact = activeRules.find((r) => hostMatchesRule(host, r.host, "exact"));
    const sub = activeRules.find((r) => r.mode !== "exact" && hostMatchesRule(host, r.host, "subdomains"));
    const matched = exact || sub || null;
    if (matched) {
      if (matched.profileId === "direct") {
        return {
          proxyInfo: { type: "direct" },
          matchedRule: matched,
          matchedCountryRule: null,
          countryCode,
          profile: null,
          dnsConfig: resolveActiveDnsConfig(false, cfg),
          reason: "rule-direct",
        };
      }
      const profile =
        profiles.find((p) => p.id === matched.profileId) ||
        profiles.find((p) => p.id === cfg.activeProfileId) ||
        null;
      if (!profile) {
        return {
          proxyInfo: { type: "direct" },
          matchedRule: matched,
          matchedCountryRule: null,
          countryCode,
          profile: null,
          dnsConfig: resolveActiveDnsConfig(false, cfg),
          reason: "missing-profile",
        };
      }
      return {
        proxyInfo: toFirefoxProxyInfo(profile, dnsCfg),
        matchedRule: matched,
        matchedCountryRule: null,
        countryCode,
        profile,
        dnsConfig: resolveActiveDnsConfig(true, cfg),
        reason: "rule-proxy",
      };
    }

    // 2. Country / Geo-location rules
    if (countryCode) {
      const geoRule = countryRules.find(
        (r) => r.enabled !== false && String(r.countryCode || "").toUpperCase() === countryCode,
      );
      if (geoRule) {
        if (geoRule.profileId === "direct") {
          return {
            proxyInfo: { type: "direct" },
            matchedRule: null,
            matchedCountryRule: geoRule,
            countryCode,
            profile: null,
            dnsConfig: resolveActiveDnsConfig(false, cfg),
            reason: "geo-direct",
          };
        }
        const profile =
          profiles.find((p) => p.id === geoRule.profileId) ||
          profiles.find((p) => p.id === cfg.activeProfileId) ||
          null;
        if (profile) {
          return {
            proxyInfo: toFirefoxProxyInfo(profile, dnsCfg),
            matchedRule: null,
            matchedCountryRule: geoRule,
            countryCode,
            profile,
            dnsConfig: resolveActiveDnsConfig(true, cfg),
            reason: "geo-proxy",
          };
        }
      }
    }

    return {
      proxyInfo: { type: "direct" },
      matchedRule: null,
      matchedCountryRule: null,
      countryCode,
      profile: null,
      dnsConfig: resolveActiveDnsConfig(false, cfg),
      reason: "no-rule",
    };
  }

  // Global proxy mode
  const profile = profiles.find((p) => p.id === cfg.activeProfileId) || profiles[0] || null;
  if (!profile) {
    return {
      proxyInfo: { type: "direct" },
      matchedRule: null,
      matchedCountryRule: null,
      countryCode,
      profile: null,
      dnsConfig: resolveActiveDnsConfig(false, cfg),
      reason: "missing-profile",
    };
  }
  return {
    proxyInfo: toFirefoxProxyInfo(profile, dnsCfg),
    matchedRule: null,
    matchedCountryRule: null,
    countryCode,
    profile,
    dnsConfig: resolveActiveDnsConfig(true, cfg),
    reason: "global-proxy",
  };
}
