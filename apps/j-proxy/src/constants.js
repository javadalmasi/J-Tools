/**
 * J Proxy Toggle — shared constants.
 */

export const KEYS = {
  settings: "jproxy.settings",
  proxy: "jproxy.proxy",
  routing: "jproxy.routing",
};

export const PROXY_TYPES = [
  { value: "http", labelFa: "HTTP", labelEn: "HTTP" },
  { value: "https", labelFa: "HTTPS", labelEn: "HTTPS" },
  { value: "socks", labelFa: "SOCKS5", labelEn: "SOCKS5" },
  { value: "socks4", labelFa: "SOCKS4", labelEn: "SOCKS4" },
];

export const DEFAULT_SETTINGS = {
  lang: "fa",
  theme: "system",
  badge: true,
  dns: {
    // "auto": profile follows the proxy state — proxy on → proxy profile,
    // proxy off → direct profile. "direct"/"proxy" pin one profile.
    mode: "auto",
    direct: { provider: "system", customUrl: "" },
    proxy: { provider: "system", customUrl: "" },
  },
};

/** Normalize a stored dns settings object over the defaults. */
export function normalizeDNS(stored) {
  const out = structuredClone(DEFAULT_SETTINGS.dns);
  if (!stored || typeof stored !== "object") return out;
  if (["auto", "direct", "proxy"].includes(stored.mode)) out.mode = stored.mode;
  for (const key of ["direct", "proxy"]) {
    const p = stored[key];
    if (p && typeof p === "object") {
      if (typeof p.provider === "string") out[key].provider = p.provider;
      if (typeof p.customUrl === "string") out[key].customUrl = p.customUrl.trim();
    }
  }
  return out;
}

export const DEFAULT_PROXY = {
  enabled: false,
  type: "http",
  host: "",
  port: 0,
  username: "",
  password: "",
  proxyDNS: false,
  skipLocal: true,
  bypass: [],
};

/**
 * Smart-routing rule model. "force" = always through the proxy,
 * "exempt" = always direct. Lists are only consulted while the
 * proxy itself is on.
 */
export const DEFAULT_ROUTING = {
  version: 1,
  domains: { force: [], exempt: [] },
  countries: { force: [], exempt: [] },
  ipRanges: { force: [], exempt: [] }, // [{ cidr: "91.99.0.0/16" }]
  asn: { force: [], exempt: [] }, // [{ asn: 58224, name: "…" }]
  imported: {}, // packageId -> ISO timestamp of import
};

export const RULE_MODES = [
  { value: "force", labelFa: "عبور از پروکسی", labelEn: "Through proxy" },
  { value: "exempt", labelFa: "مستقیم (مصون)", labelEn: "Direct (bypass)" },
];

/** Deep-merge a stored routing object over the defaults. */
export function normalizeRouting(stored) {
  const out = structuredClone(DEFAULT_ROUTING);
  if (!stored || typeof stored !== "object") return out;
  const source = stored;
  for (const mode of ["force", "exempt"]) {
    if (Array.isArray(source.domains?.[mode])) {
      out.domains[mode] = [...new Set(source.domains[mode].map((d) => String(d || "").trim().toLowerCase()).filter(Boolean))];
    }
    if (Array.isArray(source.countries?.[mode])) {
      out.countries[mode] = [
        ...new Set(source.countries[mode].map((c) => String(c || "").trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c))),
      ];
    }
    if (Array.isArray(source.ipRanges?.[mode])) {
      const seen = new Set();
      out.ipRanges[mode] = source.ipRanges[mode]
        .map((entry) => String(entry?.cidr ?? entry ?? "").trim())
        .filter(Boolean)
        .filter((cidr) => {
          if (seen.has(cidr)) return false;
          seen.add(cidr);
          return true;
        })
        .map((cidr) => ({ cidr }));
    }
    if (Array.isArray(source.asn?.[mode])) {
      const seen = new Set();
      out.asn[mode] = source.asn[mode]
        .map((entry) => {
          const asn = Number(String(entry?.asn ?? entry ?? "").replace(/^as/i, ""));
          if (!Number.isInteger(asn) || asn <= 0 || asn > 0xffffffff) return null;
          const name = typeof entry?.name === "string" && entry.name.trim() ? entry.name.trim() : "";
          return { asn, name };
        })
        .filter((entry) => {
          if (!entry) return false;
          if (seen.has(entry.asn)) return false;
          seen.add(entry.asn);
          return true;
        });
    }
  }
  if (source.imported && typeof source.imported === "object") {
    for (const [id, at] of Object.entries(source.imported)) {
      if (id && at) out.imported[id] = String(at);
    }
  }
  return out;
}

/** @param {string} type */
export function isSocks(type) {
  return type === "socks" || type === "socks4";
}

/** @param {string} type @returns {string} */
export function typeLabel(type) {
  return { http: "HTTP", https: "HTTPS", socks: "SOCKS5", socks4: "SOCKS4" }[type] || type;
}

/** Reason codes -> translation keys (popup + options). */
export const REASON_KEYS = {
  "proxy-off": "routing.reasonProxyOff",
  "invalid-host": "routing.reasonInvalidHost",
  local: "routing.reasonLocal",
  "forced-domain": "routing.reasonForcedDomain",
  "exempt-domain": "routing.reasonExemptDomain",
  "forced-ip": "routing.reasonForcedIP",
  "exempt-ip": "routing.reasonExemptIP",
  "forced-country": "routing.reasonForcedCountry",
  "exempt-country": "routing.reasonExemptCountry",
  "forced-asn": "routing.reasonForcedASN",
  "exempt-asn": "routing.reasonExemptASN",
  default: "routing.reasonDefault",
};
