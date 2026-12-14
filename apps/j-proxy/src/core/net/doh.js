/**
 * J Proxy Toggle — DNS-over-HTTPS layer (RFC 8484 wireformat).
 *
 * The extension needs to resolve hostnames for two things: the smart-routing
 * IP rules (country / ASN / IP-range matching) and the proxy-server location
 * card. By default those lookups use the browser's own DNS; the user can
 * instead pick a DoH resolver — separately for the "direct" connection
 * profile and the "proxied" profile — so, for example, an anti-sanction
 * resolver (Shecan, Electro…) is used while direct and an international one
 * (Cloudflare, Google…) while the proxy is on. In "auto" mode the active
 * profile follows the proxy state itself.
 */

export const TYPE_IDS = { A: 1, AAAA: 28 };
const TYPE_NAMES = Object.fromEntries(Object.entries(TYPE_IDS).map(([k, v]) => [v, k]));

/** @param {string} name @param {string} type */
export function encodeQuery(name, type) {
  const type_id = TYPE_IDS[type] ?? 1;
  const parts = String(name).replace(/\.$/, "").split(".").filter(Boolean);
  const q = [0x12, 0x34, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0];
  for (const part of parts) {
    const bytes = new TextEncoder().encode(part);
    if (bytes.length > 63) throw new Error("برچسب DNS بیش از حد طولانی است.");
    q.push(bytes.length, ...bytes);
  }
  q.push(0, (type_id >> 8) & 0xff, type_id & 0xff, 0, 1);
  return new Uint8Array(q);
}

/** @param {Uint8Array} bytes */
function toBase64Url(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** @param {ArrayBuffer} buffer */
export function decodeResponse(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const readName = (offset) => {
    const labels = [];
    let pos = offset;
    let jumped = false;
    let end = -1;
    let guard = 0;
    while (guard++ < 64) {
      if (pos >= bytes.length) break;
      const len = bytes[pos];
      if (len === 0) {
        if (!jumped && end === -1) end = pos + 1;
        break;
      }
      if ((len & 0xc0) === 0xc0) {
        const pointer = ((len & 0x3f) << 8) | bytes[pos + 1];
        if (!jumped && end === -1) end = pos + 2;
        pos = pointer;
        jumped = true;
        continue;
      }
      labels.push(new TextDecoder().decode(bytes.subarray(pos + 1, pos + 1 + len)));
      pos += 1 + len;
    }
    return { name: labels.join("."), end };
  };

  const qdcount = view.getUint16(4);
  let offset = 12;
  for (let i = 0; i < qdcount; i++) {
    const { end } = readName(offset);
    offset = end + 4;
  }
  const ancount = view.getUint16(6);
  const answers = [];
  for (let i = 0; i < ancount; i++) {
    const { end: nameEnd } = readName(offset);
    offset = nameEnd;
    const type_id = view.getUint16(offset);
    const rdlength = view.getUint16(offset + 8);
    const rdStart = offset + 10;
    let data = "";
    const typeName = TYPE_NAMES[type_id] || `TYPE${type_id}`;
    if (type_id === 1 && rdlength === 4) {
      data = Array.from(bytes.subarray(rdStart, rdStart + 4)).join(".");
    } else if (type_id === 28 && rdlength === 16) {
      const groups = [];
      for (let g = 0; g < 8; g++) {
        groups.push(((bytes[rdStart + g * 2] << 8) | bytes[rdStart + g * 2 + 1]).toString(16));
      }
      data = groups.join(":");
    } else if (type_id === 5) {
      data = readName(rdStart).name;
    } else {
      data = Array.from(bytes.subarray(rdStart, rdStart + rdlength))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ");
    }
    answers.push({ type: typeName, data });
    offset = rdStart + rdlength;
  }
  return { status: view.getUint16(2) & 0xf, answers };
}

/**
 * One DoH wireformat query → answer strings of the given type ([] when none).
 * @param {string} name
 * @param {"A"|"AAAA"} type
 * @param {string} dohUrl — endpoint, e.g. https://dns.shecan.ir/dns-query
 * @param {typeof fetch} [fetchImpl]
 */
export async function dohQuery(name, type, dohUrl, fetchImpl = null) {
  const fetcher = fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
  if (!fetcher) throw new Error("fetch در این محیط در دسترس نیست.");
  const body = encodeQuery(name, type);
  const url = `${dohUrl}${dohUrl.includes("?") ? "&" : "?"}dns=${toBase64Url(body)}`;
  const res = await fetcher(url, {
    headers: { accept: "application/dns-message" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`DoH پاسخ HTTP ${res.status} داد.`);
  const decoded = decodeResponse(await res.arrayBuffer());
  if (decoded.status !== 0) return [];
  return decoded.answers.filter((a) => a.type === type).map((a) => a.data);
}

/**
 * Resolve a hostname through one DoH endpoint (A + AAAA in parallel,
 * v4 first). Returns [] when nothing resolves.
 * @param {string} host
 * @param {string} dohUrl
 * @param {typeof fetch} [fetchImpl]
 */
export async function dohResolve(host, dohUrl, fetchImpl = null) {
  const [v4, v6] = await Promise.all([
    dohQuery(host, "A", dohUrl, fetchImpl).catch(() => []),
    dohQuery(host, "AAAA", dohUrl, fetchImpl).catch(() => []),
  ]);
  return [...v4, ...v6];
}

/** Built-in resolver presets (direct-friendly + international). */
export const DNS_PROVIDERS = [
  { id: "system", fa: "DNS خود مرورگر", en: "Browser DNS", url: "" },
  { id: "shecan", fa: "شکن", en: "Shecan", url: "https://dns.shecan.ir/dns-query" },
  { id: "electro", fa: "الکترو", en: "Electro", url: "https://dns.electrotm.org/dns-query" },
  { id: "begzar", fa: "بگذر", en: "Begzar", url: "https://dns.begzar.ir/dns-query" },
  { id: "403", fa: "۴۰۳ آنلاین", en: "403.online", url: "https://dns.403.online/dns-query" },
  { id: "radar", fa: "رادار گیم", en: "Radar Game", url: "https://dns.radar.game/dns-query" },
  { id: "cloudflare", fa: "کلادفلر", en: "Cloudflare", url: "https://cloudflare-dns.com/dns-query" },
  { id: "google", fa: "گوگل", en: "Google", url: "https://dns.google/dns-query" },
  { id: "quad9", fa: "Quad9", en: "Quad9", url: "https://dns.quad9.net/dns-query" },
  { id: "custom", fa: "سفارشی…", en: "Custom…", url: "" },
];

/** Resolve a provider id + custom URL → an endpoint URL ("" = system). */
export function providerURL(provider, customUrl) {
  if (provider === "custom") return String(customUrl || "").trim();
  return DNS_PROVIDERS.find((p) => p.id === provider)?.url || "";
}
