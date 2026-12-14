/**
 * Local geo lookups for smart routing: IP-to-country (JTIPDB1) and
 * IP-to-ASN (JTASDB1) over the bundled binary databases.
 * No network call is ever made — the files ship inside the extension.
 *
 * Binary layout (little endian), 32-byte header, shared by both formats:
 *   0-7   magic ("JTIPDB1\0" or "JTASDB1\0")
 *   8-9   format version (u16) = 1
 *   10-11 record size (u16)
 *   12-15 record count (u32)
 *   16-23 built epoch seconds (u64)
 *   24-31 reserved
 *
 * JTIPDB1 records carry a country-index byte (u8):
 *   IPv4: start u32, end u32, cc idx u8        (9 bytes)
 *   IPv6: start 16B, end 16B, cc idx u8        (33 bytes)
 * JTASDB1 records carry the AS number directly (u32):
 *   IPv4: start u32, end u32, asn u32          (12 bytes)
 *   IPv6: start 16B, end 16B, asn u32          (36 bytes)
 */
import { parseIP, ipToString, compareBytes } from "../utils/ip.js";

const HEADER_SIZE = 32;
const MAGIC_COUNTRY = "JTIPDB1\0";
const MAGIC_ASN = "JTASDB1\0";

/**
 * Validate and read a database header.
 * @param {ArrayBuffer} buffer
 * @param {string} magic
 */
export function readDBHeader(buffer, magic) {
  const view = new DataView(buffer);
  if (buffer.byteLength < HEADER_SIZE) throw new Error("فایل دیتابیس خیلی کوچک است.");
  for (let i = 0; i < 8; i++) {
    if (view.getUint8(i) !== magic.charCodeAt(i)) throw new Error("امضای فایل دیتابیس معتبر نیست.");
  }
  const version = view.getUint16(8, true);
  const recordSize = view.getUint16(10, true);
  const count = view.getUint32(12, true);
  const built = Number(view.getBigUint64(16, true)) * 1000;
  if (version !== 1) throw new Error(`نسخه فرمت دیتابیس پشتیبانی نمی‌شود: ${version}`);
  const allowed = magic === MAGIC_COUNTRY ? [9, 33] : [12, 36];
  if (!allowed.includes(recordSize)) throw new Error("اندازه رکورد دیتابیس نامعتبر است.");
  if (buffer.byteLength < HEADER_SIZE + count * recordSize) {
    throw new Error("حجم فایل دیتابیس با تعداد رکوردها هم‌خوانی ندارد.");
  }
  return { version, recordSize, count, builtAt: new Date(built).toISOString() };
}

/** Binary-search a u32-start range table for a 32-bit target. */
function findRangeV4(view, target, recordSize, count) {
  let lo = 0;
  let hi = count - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const start = view.getUint32(HEADER_SIZE + mid * recordSize, true);
    if (start <= target) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

/** Binary-search a 16-byte-start range table for an IPv6 target. */
function findRangeV6(buffer, target, recordSize, count) {
  let lo = 0;
  let hi = count - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cmp = compareBytes(target, new Uint8Array(buffer, HEADER_SIZE + mid * recordSize, 16));
    if (cmp >= 0) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

/**
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {string} [options.baseURL] resolved extension base for the databases
 */
export function createGeo(options = {}) {
  const fetchImpl = options.fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
  const baseURL =
    options.baseURL ||
    (typeof globalThis.browser?.runtime?.getURL === "function"
      ? browser.runtime.getURL("src/databases/")
      : "src/databases/");
  const displayNames =
    typeof Intl !== "undefined" && Intl.DisplayNames
      ? new Intl.DisplayNames(["fa"], { type: "region" })
      : null;

  /** @type {{v4:ArrayBuffer, v6:ArrayBuffer, meta:any}|null} */
  let country = null;
  /** @type {{v4:ArrayBuffer, v6:ArrayBuffer, meta:any}|null} */
  let asn = null;
  let countryLoad = null;
  let asnLoad = null;
  /** @type {Map<string, string>|null} */
  let asnNames = null;
  let asnNamesLoad = null;
  /** @type {string|null} */ let geoError = null;

  /** @param {"ip"|"asn"} kind */
  async function loadPair(kind) {
    if (!fetchImpl) throw new Error("fetch در این محیط در دسترس نیست.");
    const dir = kind === "ip" ? "ip/" : "asn/";
    const magic = kind === "ip" ? MAGIC_COUNTRY : MAGIC_ASN;
    const files =
      kind === "ip" ? ["meta.json", "country4.bin", "country6.bin"] : ["asn-meta.json", "asn4.bin", "asn6.bin"];
    const [metaRes, r4, r6] = await Promise.all(files.map((f) => fetchImpl(baseURL + dir + f)));
    if (!metaRes.ok || !r4.ok || !r6.ok) throw new Error("فایل‌های دیتابیس محلی یافت نشدند.");
    const [meta, v4, v6] = await Promise.all([metaRes.json(), r4.arrayBuffer(), r6.arrayBuffer()]);
    readDBHeader(v4, magic);
    readDBHeader(v6, magic);
    return { meta, v4, v6 };
  }

  async function ensureCountry() {
    if (country) return country;
    if (!countryLoad) {
      countryLoad = loadPair("ip")
        .then((data) => {
          country = data;
          return data;
        })
        .catch((err) => {
          geoError = err?.message || String(err);
          countryLoad = null;
          throw err;
        });
    }
    return countryLoad;
  }

  async function ensureASN() {
    if (asn) return asn;
    if (!asnLoad) {
      asnLoad = loadPair("asn")
        .then((data) => {
          asn = data;
          return data;
        })
        .catch((err) => {
          geoError = err?.message || String(err);
          asnLoad = null;
          throw err;
        });
    }
    return asnLoad;
  }

  /**
   * Country code for a parsed IP (sync — database must be loaded).
   * @param {import("../utils/ip.js").ParsedIP} ip
   * @returns {string|null}
   */
  function countryOf(ip) {
    if (!country) return null;
    const countries = country.meta?.countries || [];
    if (ip.version === 4) {
      const view = new DataView(country.v4);
      const count = Math.floor((country.v4.byteLength - HEADER_SIZE) / 9);
      const target = ((ip.bytes[0] << 24) >>> 0) + (ip.bytes[1] << 16) + (ip.bytes[2] << 8) + ip.bytes[3];
      const idx = findRangeV4(view, target, 9, count);
      if (idx < 0) return null;
      const off = HEADER_SIZE + idx * 9;
      if (target > view.getUint32(off + 4, true)) return null;
      return countries[view.getUint8(off + 8)] || null;
    }
    const count = Math.floor((country.v6.byteLength - HEADER_SIZE) / 33);
    const idx = findRangeV6(country.v6, ip.bytes, 33, count);
    if (idx < 0) return null;
    const off = HEADER_SIZE + idx * 33;
    const endBytes = new Uint8Array(country.v6, off + 16, 16);
    if (compareBytes(ip.bytes, endBytes) > 0) return null;
    return countries[new Uint8Array(country.v6, off + 32, 1)[0]] || null;
  }

  /**
   * AS number for a parsed IP (sync — database must be loaded).
   * @param {import("../utils/ip.js").ParsedIP} ip
   * @returns {number|null}
   */
  function asnOf(ip) {
    if (!asn) return null;
    if (ip.version === 4) {
      const view = new DataView(asn.v4);
      const count = Math.floor((asn.v4.byteLength - HEADER_SIZE) / 12);
      const target = ((ip.bytes[0] << 24) >>> 0) + (ip.bytes[1] << 16) + (ip.bytes[2] << 8) + ip.bytes[3];
      const idx = findRangeV4(view, target, 12, count);
      if (idx < 0) return null;
      const off = HEADER_SIZE + idx * 12;
      if (target > view.getUint32(off + 4, true)) return null;
      return view.getUint32(off + 8, true);
    }
    const count = Math.floor((asn.v6.byteLength - HEADER_SIZE) / 36);
    const idx = findRangeV6(asn.v6, ip.bytes, 36, count);
    if (idx < 0) return null;
    const off = HEADER_SIZE + idx * 36;
    const endBytes = new Uint8Array(asn.v6, off + 16, 16);
    if (compareBytes(ip.bytes, endBytes) > 0) return null;
    return new DataView(asn.v6, off + 32, 4).getUint32(0, true);
  }

  /**
   * Lazily decompress and index asn-names.json.gz (asn -> org name).
   * @returns {Promise<Map<string, string>>}
   */
  function ensureASNNames() {
    if (asnNames) return asnNames;
    if (!asnNamesLoad) {
      asnNamesLoad = (async () => {
        if (!fetchImpl) throw new Error("fetch در این محیط در دسترس نیست.");
        const res = await fetchImpl(baseURL + "asn/asn-names.json.gz");
        if (!res.ok) throw new Error("فایل نام‌های ASN یافت نشد.");
        if (typeof DecompressionStream === "undefined") {
          // DecompressionStream exists since Firefox 113; the extension
          // requires Firefox 140+, so this is always available there.
          throw new Error("DecompressionStream پشتیبانی نمی‌شود.");
        }
        const stream = res.body.pipeThrough(new DecompressionStream("gzip"));
        const text = await new Response(stream).text();
        const map = new Map();
        for (const [key, value] of Object.entries(JSON.parse(text))) map.set(key, String(value));
        asnNames = map;
        return map;
      })().catch((err) => {
        asnNamesLoad = null;
        throw err;
      });
    }
    return asnNamesLoad;
  }

  /**
   * @param {string|number} asn
   * @returns {Promise<string|null>}
   */
  async function asnName(asn) {
    try {
      const names = await ensureASNNames();
      return names.get(String(asn)) || null;
    } catch {
      return null;
    }
  }

  /**
   * Search ASN names for the autocomplete (number prefix or name substring).
   * @param {string} query
   * @returns {Promise<{asn: number, name: string}[]>}
   */
  async function asnSearch(query) {
    const q = String(query || "").trim().toLowerCase().replace(/^as/, "");
    if (!q) return [];
    let names;
    try {
      names = await ensureASNNames();
    } catch {
      return [];
    }
    const hits = [];
    for (const [key, name] of names) {
      const numMatch = key.startsWith(q);
      const nameMatch = name.toLowerCase().includes(q);
      if (numMatch || nameMatch) {
        hits.push({ asn: Number(key), name, rank: (numMatch ? 0 : 1) * 1000 + name.length });
        if (hits.length >= 400) break; // enough for ranking + slicing
      }
    }
    return hits
      .sort((a, b) => a.rank - b.rank || a.asn - b.asn)
      .slice(0, 15)
      .map(({ asn, name }) => ({ asn, name }));
  }

  /**
   * Rich lookup used for the proxy-server location display.
   * @param {string} ipString
   */
  async function lookup(ipString) {
    const ip = parseIP(ipString);
    if (!ip) return null;
    let cc = null;
    let asn = null;
    try {
      await ensureCountry();
      cc = countryOf(ip);
    } catch {
      cc = null;
    }
    try {
      await ensureASN();
      asn = asnOf(ip);
    } catch {
      asn = null;
    }
    let country = cc;
    if (cc) {
      try {
        country = displayNames?.of(cc) || cc;
      } catch {
        country = cc;
      }
    }
    return {
      ip: ipToString(ip),
      version: ip.version,
      countryCode: cc,
      country,
      flag: cc ? `src/assets/flags/${cc.toLowerCase()}.svg` : null,
      asn,
      asnName: asn != null ? await asnName(asn) : null,
    };
  }

  /**
   * Country list for pickers: every country present in the database.
   * @returns {Promise<{code: string, name: string}[]>}
   */
  async function countryList() {
    await ensureCountry().catch(() => null);
    const codes = (country?.meta?.countries || []).filter((c) => /^[A-Z]{2}$/.test(c));
    return codes
      .map((code) => {
        let name = code;
        try {
          name = displayNames?.of(code) || code;
        } catch {
          name = code;
        }
        return { code, name };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "fa"));
  }

  async function status() {
    const [c, a] = await Promise.all([ensureCountry().catch(() => null), ensureASN().catch(() => null)]);
    return {
      country: c
        ? { counts: c.meta?.counts || null, builtAt: c.meta?.builtAt || null, attribution: c.meta?.attribution || null }
        : null,
      asn: a
        ? { counts: a.meta?.counts || null, builtAt: a.meta?.builtAt || null, attribution: a.meta?.attribution || null }
        : null,
      error: geoError,
    };
  }

  /** Test-only: force-load from static buffers. */
  function useStaticBuffers({ country: c, asn: a, asnNames: names }) {
    if (c) {
      readDBHeader(c.v4, MAGIC_COUNTRY);
      readDBHeader(c.v6, MAGIC_COUNTRY);
      country = { meta: c.meta, v4: c.v4, v6: c.v6 };
      countryLoad = Promise.resolve(country);
    }
    if (a) {
      readDBHeader(a.v4, MAGIC_ASN);
      readDBHeader(a.v6, MAGIC_ASN);
      asn = { meta: a.meta, v4: a.v4, v6: a.v6 };
      asnLoad = Promise.resolve(asn);
    }
    if (names) {
      asnNames = new Map(Object.entries(names));
      asnNamesLoad = Promise.resolve(asnNames);
    }
  }

  return {
    ensureCountry,
    ensureASN,
    countryOf,
    asnOf,
    asnName,
    asnSearch,
    lookup,
    countryList,
    status,
    useStaticBuffers,
  };
}

/** @param {string} cc */
export function flagPath(cc) {
  return `src/assets/flags/${String(cc || "zz").toLowerCase()}.svg`;
}
