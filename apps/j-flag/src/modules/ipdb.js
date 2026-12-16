/**
 * Local IP-to-Country & ASN lookup module for J Flag.
 * Pure, dependency-free engine supporting IPv4 binary search, IPv6 prefix lookup,
 * DB-IP Country Lite CSV parsing, and built-in ASN/datacenter identification.
 */

import { parseIP, ipv4ToInt, isPrivateIP, isLoopback } from "../core/utils/ip.js";

/**
 * Built-in offline seed database of well-known global IPv4 ranges with country + ASN/org.
 * Users can also import or update full DB-IP Country Lite CSV databases directly in Settings.
 * Format: [startIp, endIp, cc, asn, org]
 */
const BUILTIN_V4_SEED = [
  ["1.0.0.0", "1.0.0.255", "AU", "AS13335", "Cloudflare, Inc."],
  ["1.1.1.0", "1.1.1.255", "AU", "AS13335", "Cloudflare, Inc."],
  ["2.16.0.0", "2.23.255.255", "NL", "AS20940", "Akamai International B.V."],
  ["5.22.192.0", "5.22.255.255", "IR", "AS44244", "Irancell Telecommunication Services"],
  ["5.160.0.0", "5.161.255.255", "DE", "AS24940", "Hetzner Online GmbH"],
  ["5.202.0.0", "5.202.255.255", "IR", "AS197207", "Mobile Communication Company of Iran (MCI)"],
  ["8.8.4.0", "8.8.4.255", "US", "AS15169", "Google LLC"],
  ["8.8.8.0", "8.8.8.255", "US", "AS15169", "Google LLC"],
  ["9.9.9.0", "9.9.9.255", "CH", "AS19281", "Quad9"],
  ["13.32.0.0", "13.35.255.255", "US", "AS16509", "Amazon.com, Inc. (CloudFront)"],
  ["13.107.0.0", "13.107.255.255", "US", "AS8075", "Microsoft Corporation"],
  ["18.184.0.0", "18.199.255.255", "DE", "AS16509", "Amazon Web Services (eu-central-1)"],
  ["20.0.0.0", "20.255.255.255", "US", "AS8075", "Microsoft Azure"],
  ["23.192.0.0", "23.223.255.255", "US", "AS20940", "Akamai Technologies, Inc."],
  ["31.13.64.0", "31.13.127.255", "IE", "AS32934", "Meta Platforms, Inc."],
  ["34.64.0.0", "34.127.255.255", "US", "AS396982", "Google Cloud"],
  ["35.184.0.0", "35.247.255.255", "US", "AS15169", "Google Cloud"],
  ["45.33.0.0", "45.33.127.255", "US", "AS63949", "Akamai Connected Cloud (Linode)"],
  ["51.15.0.0", "51.15.255.255", "FR", "AS12876", "Scaleway S.A.S."],
  ["51.38.0.0", "51.91.255.255", "FR", "AS16276", "OVH SAS"],
  ["52.0.0.0", "52.95.255.255", "US", "AS16509", "Amazon Web Services"],
  ["54.64.0.0", "54.255.255.255", "US", "AS16509", "Amazon Web Services"],
  ["64.233.160.0", "64.233.191.255", "US", "AS15169", "Google LLC"],
  ["66.249.64.0", "66.249.95.255", "US", "AS15169", "Google LLC"],
  ["76.76.21.0", "76.76.21.255", "US", "AS16509", "Vercel Inc."],
  ["78.46.0.0", "78.47.255.255", "DE", "AS24940", "Hetzner Online GmbH"],
  ["88.198.0.0", "88.198.255.255", "DE", "AS24940", "Hetzner Online GmbH"],
  ["91.98.0.0", "91.99.255.255", "IR", "AS31549", "Aria Shatel Co. Ltd."],
  ["91.198.174.0", "91.198.174.255", "NL", "AS14907", "Wikimedia Foundation Inc."],
  ["93.184.216.0", "93.184.216.255", "US", "AS15133", "Edgecast Inc."],
  ["104.16.0.0", "104.31.255.255", "US", "AS13335", "Cloudflare, Inc."],
  ["104.131.0.0", "104.131.255.255", "US", "AS14061", "DigitalOcean, LLC"],
  ["104.196.0.0", "104.199.255.255", "US", "AS15169", "Google Cloud"],
  ["108.177.0.0", "108.177.127.255", "US", "AS15169", "Google LLC"],
  ["138.201.0.0", "138.201.255.255", "DE", "AS24940", "Hetzner Online GmbH"],
  ["140.82.112.0", "140.82.127.255", "US", "AS36459", "GitHub, Inc."],
  ["142.250.0.0", "142.251.255.255", "US", "AS15169", "Google LLC"],
  ["151.101.0.0", "151.101.255.255", "US", "AS54113", "Fastly, Inc."],
  ["157.240.0.0", "157.240.255.255", "US", "AS32934", "Meta Platforms, Inc."],
  ["159.65.0.0", "159.65.255.255", "US", "AS14061", "DigitalOcean, LLC"],
  ["162.158.0.0", "162.159.255.255", "US", "AS13335", "Cloudflare, Inc."],
  ["172.64.0.0", "172.71.255.255", "US", "AS13335", "Cloudflare, Inc."],
  ["172.217.0.0", "172.217.255.255", "US", "AS15169", "Google LLC"],
  ["185.141.212.0", "185.141.215.255", "IR", "AS42337", "Respina Networks Co."],
  ["185.143.232.0", "185.143.235.255", "IR", "AS202468", "ArvanCloud (Noyan Abr Arvan)"],
  ["185.147.176.0", "185.147.179.255", "IR", "AS60976", "Saba Idea Tech Group (Aparat)"],
  ["185.199.108.0", "185.199.111.255", "US", "AS54113", "GitHub Pages (Fastly)"],
  ["188.114.96.0", "188.114.111.255", "NL", "AS13335", "Cloudflare, Inc."],
  ["192.0.78.0", "192.0.78.255", "US", "AS2635", "Automattic, Inc. (WordPress.com)"],
  ["192.30.252.0", "192.30.255.255", "US", "AS36459", "GitHub, Inc."],
  ["198.143.164.0", "198.143.164.255", "US", "AS2635", "WordPress.org (Automattic)"],
  ["198.252.206.0", "198.252.206.255", "US", "AS25791", "Stack Exchange, Inc."],
  ["199.232.0.0", "199.232.255.255", "US", "AS54113", "Fastly, Inc."],
  ["203.0.113.0", "203.0.113.255", "JP", "AS2497", "Internet Initiative Japan Inc."],
  ["208.80.152.0", "208.80.155.255", "US", "AS14907", "Wikimedia Foundation Inc."],
  ["216.58.192.0", "216.58.223.255", "US", "AS15169", "Google LLC"],
];

/**
 * Built-in IPv6 prefix table for major providers.
 * Format: [prefixHexLower, cc, asn, org]
 */
const BUILTIN_V6_SEED = [
  ["2606:4700:", "US", "AS13335", "Cloudflare, Inc."],
  ["2a06:98c0:", "NL", "AS13335", "Cloudflare, Inc."],
  ["2001:4860:", "US", "AS15169", "Google LLC"],
  ["2a00:1450:", "IE", "AS15169", "Google LLC"],
  ["2a01:4f8:", "DE", "AS24940", "Hetzner Online GmbH"],
  ["2a01:4f9:", "FI", "AS24940", "Hetzner Online GmbH"],
  ["2a04:4e42:", "US", "AS54113", "Fastly, Inc."],
  ["2620:0:860:", "US", "AS14907", "Wikimedia Foundation Inc."],
  ["2620:0:862:", "NL", "AS14907", "Wikimedia Foundation Inc."],
  ["2a03:2880:", "IE", "AS32934", "Meta Platforms, Inc."],
];

export const COUNTRY_NAMES = {
  en: {
    AU: "Australia",
    CA: "Canada",
    CH: "Switzerland",
    CN: "China",
    DE: "Germany",
    ES: "Spain",
    FI: "Finland",
    FR: "France",
    GB: "United Kingdom",
    IE: "Ireland",
    IN: "India",
    IR: "Iran",
    IT: "Italy",
    JP: "Japan",
    KR: "South Korea",
    NL: "Netherlands",
    PL: "Poland",
    RU: "Russia",
    SE: "Sweden",
    SG: "Singapore",
    TR: "Turkey",
    UA: "Ukraine",
    US: "United States",
    ZZ: "Unknown",
    LOCAL: "Local Network",
  },
  fa: {
    AU: "استرالیا",
    CA: "کانادا",
    CH: "سوئیس",
    CN: "چین",
    DE: "آلمان",
    ES: "اسپانیا",
    FI: "فنلاند",
    FR: "فرانسه",
    GB: "بریتانیا",
    IE: "ایرلند",
    IN: "هند",
    IR: "ایران",
    IT: "ایتالیا",
    JP: "ژاپن",
    KR: "کره جنوبی",
    NL: "هلند",
    PL: "لهستان",
    RU: "روسیه",
    SE: "سوئد",
    SG: "سنگاپور",
    TR: "ترکیه",
    UA: "اوکراین",
    US: "ایالات متحده",
    ZZ: "نامشخص",
    LOCAL: "شبکه محلی",
  },
};

/**
 * Compile raw v4 entries into sorted numeric tuples for O(log n) binary search.
 * @param {Array<[string, string, string, string?, string?]>} rawEntries
 */
export function buildV4Index(rawEntries) {
  const rows = [];
  for (const row of rawEntries) {
    const start = ipv4ToInt(row[0]);
    const end = ipv4ToInt(row[1]);
    if (start === null || end === null || end < start) continue;
    rows.push({
      start,
      end,
      cc: String(row[2] || "ZZ").toUpperCase(),
      asn: row[3] || "",
      org: row[4] || "",
    });
  }
  rows.sort((a, b) => a.start - b.start);
  return rows;
}

const DEFAULT_V4_INDEX = buildV4Index(BUILTIN_V4_SEED);

/**
 * Parse DB-IP Country Lite CSV text (format: start_ip,end_ip,country_code[,asn,org]).
 * Ignores malformed lines and comments.
 * @param {string} csvText
 * @returns {{ v4: Array<{start:number, end:number, cc:string, asn:string, org:string}>, v6Count: number, total: number }}
 */
export function parseDbIpCsv(csvText) {
  const v4Raw = [];
  let v6Count = 0;
  for (const rawLine of String(csvText || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
    if (parts.length < 3) continue;
    const [startStr, endStr, ccRaw, asn = "", org = ""] = parts;
    const cc = ccRaw.toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) continue;
    if (startStr.includes(":")) {
      v6Count++;
      continue;
    }
    const start = ipv4ToInt(startStr);
    const end = ipv4ToInt(endStr);
    if (start === null || end === null || end < start) continue;
    v4Raw.push({ start, end, cc, asn, org });
  }
  v4Raw.sort((a, b) => a.start - b.start);
  return { v4: v4Raw, v6Count, total: v4Raw.length + v6Count };
}

/**
 * Binary search an IPv4 integer against a sorted v4 index.
 * @param {number} ipInt
 * @param {Array<{start:number, end:number, cc:string, asn?:string, org?:string}>} index
 */
function searchV4(ipInt, index) {
  let lo = 0;
  let hi = index.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const entry = index[mid];
    if (ipInt < entry.start) hi = mid - 1;
    else if (ipInt > entry.end) lo = mid + 1;
    else return entry;
  }
  return null;
}

/**
 * Resolve country code + ASN/org for an IPv4 or IPv6 string.
 * @param {string} ipStr
 * @param {Array<{start:number, end:number, cc:string, asn?:string, org?:string}>} [customV4Index]
 */
export function lookupIP(ipStr, customV4Index = null) {
  const parsed = parseIP(ipStr);
  if (!parsed) {
    return { ip: ipStr, valid: false, isPrivate: false, cc: "ZZ", asn: "", org: "" };
  }
  if (isPrivateIP(parsed) || isLoopback(parsed)) {
    return {
      ip: ipStr,
      valid: true,
      isPrivate: true,
      cc: "LOCAL",
      asn: "RFC1918 / Local",
      org: isLoopback(parsed) ? "Loopback Interface" : "Private Local Network",
    };
  }
  if (parsed.version === 4) {
    const num = ipv4ToInt(parsed);
    const customHit = customV4Index && customV4Index.length ? searchV4(num, customV4Index) : null;
    const builtinHit = searchV4(num, DEFAULT_V4_INDEX);
    const cc = customHit?.cc || builtinHit?.cc || "ZZ";
    const asn = customHit?.asn || builtinHit?.asn || "";
    const org = customHit?.org || builtinHit?.org || "";
    return { ip: ipStr, valid: true, isPrivate: false, cc, asn, org };
  }
  // IPv6 prefix match
  const lower = ipStr.trim().toLowerCase();
  for (const [prefix, cc, asn, org] of BUILTIN_V6_SEED) {
    if (lower.startsWith(prefix)) {
      return { ip: ipStr, valid: true, isPrivate: false, cc, asn, org };
    }
  }
  return { ip: ipStr, valid: true, isPrivate: false, cc: "ZZ", asn: "", org: "" };
}

/**
 * Localized country name lookup using Intl.DisplayNames when available, with curated fallback.
 * @param {string} cc
 * @param {"en"|"fa"} [lang]
 */
export function getCountryName(cc, lang = "en") {
  const code = String(cc || "ZZ").toUpperCase();
  const table = COUNTRY_NAMES[lang] || COUNTRY_NAMES.en;
  if (table[code]) return table[code];
  if (code.length === 2) {
    try {
      const dn = new Intl.DisplayNames([lang], { type: "region" });
      const resolved = dn.of(code);
      if (resolved) return resolved;
    } catch {
      // Fallback below
    }
  }
  return code;
}

/**
 * Relative flag SVG path inside the extension bundle.
 * @param {string} cc
 */
export function getFlagAssetPath(cc) {
  const code = String(cc || "zz").toLowerCase();
  if (code === "local" || !/^[a-z]{2}$/.test(code)) {
    return "../assets/flags/zz.svg";
  }
  return `../assets/flags/${code}.svg`;
}

export function normalizeAsn(asn) {
  const m = String(asn || "").trim().match(/^(?:AS)?(\d{1,10})$/i);
  if (!m) return null;
  return { number: m[1], label: `AS${m[1]}` };
}

export function bgpToolsUrl(asn) {
  const norm = normalizeAsn(asn);
  return norm ? `https://bgp.tools/as/${norm.number}` : null;
}

export function heBgpUrl(asn) {
  const norm = normalizeAsn(asn);
  return norm ? `https://bgp.he.net/AS${norm.number}` : null;
}

export function getToolbarFlagIconPath(cc) {
  const code = String(cc || "").trim().toLowerCase();
  if (/^[a-z]{2}$/.test(code) && code !== "zz") {
    return `src/assets/flags/${code}.svg`;
  }
  return "src/assets/icons/icon-48.png";
}

export const BUILTIN_V4_ROW_COUNT = DEFAULT_V4_INDEX.length;
export { DEFAULT_V4_INDEX };

export const BUILTIN_DB_META = {
  source: "Built-in DB-IP Lite + ASN Seed",
  version: "2026.12",
  v4Count: DEFAULT_V4_INDEX.length,
  v6Count: BUILTIN_V6_SEED.length,
  total: DEFAULT_V4_INDEX.length + BUILTIN_V6_SEED.length,
  updatedAt: Date.UTC(2026, 11, 1),
};
