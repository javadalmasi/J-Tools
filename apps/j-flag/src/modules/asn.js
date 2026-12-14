/**
 * J Flag — IP-to-ASN lookup (JTASDB1) plus the ASN org-name index, for the
 * popup's "ASN / datacenter" rows.
 *
 * Binary layout (little endian), 32-byte header, magic "JTASDB1\0":
 *   8-9   format version (u16) = 1
 *   10-11 record size (u16)
 *   12-15 record count (u32)
 *   16-23 built epoch seconds (u64)
 *   IPv4 records: start u32, end u32, asn u32   (12 bytes)
 *   IPv6 records: start 16B, end 16B, asn u32   (36 bytes)
 * Names ship gzipped as asn-names.json.gz ({"15169": "Google LLC", …}).
 * Data: DB-IP ASN Lite (CC BY 4.0).
 */
import { parseIP, compareBytes } from "../core/utils/ip.js";

const HEADER_SIZE = 32;
const MAGIC_ASN = "JTASDB1\0";

/** @param {ArrayBuffer} buffer @param {string} magic */
export function readDBHeader(buffer, magic) {
  const view = new DataView(buffer);
  if (buffer.byteLength < HEADER_SIZE) throw new Error("فایل دیتابیس خیلی کوچک است.");
  for (let i = 0; i < 8; i++) {
    if (view.getUint8(i) !== magic.charCodeAt(i)) throw new Error("امضای فایل دیتابیس معتبر نیست.");
  }
  const version = view.getUint16(8, true);
  const recordSize = view.getUint16(10, true);
  const count = view.getUint32(12, true);
  if (version !== 1) throw new Error(`نسخه فرمت دیتابیس پشتیبانی نمی‌شود: ${version}`);
  if (![12, 36].includes(recordSize)) throw new Error("اندازه رکورد دیتابیس نامعتبر است.");
  if (buffer.byteLength < HEADER_SIZE + count * recordSize) throw new Error("حجم فایل دیتابیس با تعداد رکوردها هم‌خوانی ندارد.");
  return { version, recordSize, count, builtAt: null };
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
 * @param {string} [options.baseUrl] — resolved URL of src/databases/asn/
 */
export function createASN(options = {}) {
  const fetchImpl = options.fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
  const baseUrl = options.baseUrl || "src/databases/asn/";

  /** @type {{v4: ArrayBuffer, v6: ArrayBuffer, meta: any}|null} */
  let db = null;
  let dbLoad = null;
  /** @type {Map<string,string>|null} */
  let names = null;
  let namesLoad = null;

  async function ensureDB() {
    if (db) return db;
    if (!dbLoad) {
      dbLoad = (async () => {
        if (!fetchImpl) throw new Error("fetch در این محیط در دسترس نیست.");
        const [metaRes, r4, r6] = await Promise.all([
          fetchImpl(baseUrl + "asn-meta.json"),
          fetchImpl(baseUrl + "asn4.bin"),
          fetchImpl(baseUrl + "asn6.bin"),
        ]);
        if (!metaRes.ok || !r4.ok || !r6.ok) throw new Error("فایل‌های دیتابیس ASN یافت نشدند.");
        const [meta, v4, v6] = await Promise.all([metaRes.json(), r4.arrayBuffer(), r6.arrayBuffer()]);
        readDBHeader(v4, MAGIC_ASN);
        readDBHeader(v6, MAGIC_ASN);
        db = { meta, v4, v6 };
        return db;
      })().catch((err) => {
        dbLoad = null;
        throw err;
      });
    }
    return dbLoad;
  }

  /** Lazily decompress + index asn-names.json.gz (asn → org name). */
  function ensureNames() {
    if (names) return names;
    if (!namesLoad) {
      namesLoad = (async () => {
        if (!fetchImpl) throw new Error("fetch در این محیط در دسترس نیست.");
        const res = await fetchImpl(baseUrl + "asn-names.json.gz");
        if (!res.ok) throw new Error("فایل نام‌های ASN یافت نشد.");
        const stream = res.body.pipeThrough(new DecompressionStream("gzip"));
        const text = await new Response(stream).text();
        names = new Map(Object.entries(JSON.parse(text)));
        return names;
      })().catch((err) => {
        namesLoad = null;
        throw err;
      });
    }
    return namesLoad;
  }

  /**
   * AS number for a parsed IP (sync — database must be loaded first).
   * @param {import("../core/utils/ip.js").ParsedIP} ip
   * @returns {number|null}
   */
  function asnOf(ip) {
    if (!db) return null;
    if (ip.version === 4) {
      const view = new DataView(db.v4);
      const count = Math.floor((db.v4.byteLength - HEADER_SIZE) / 12);
      const target = ((ip.bytes[0] << 24) >>> 0) + (ip.bytes[1] << 16) + (ip.bytes[2] << 8) + ip.bytes[3];
      const idx = findRangeV4(view, target, 12, count);
      if (idx < 0) return null;
      const off = HEADER_SIZE + idx * 12;
      if (target > view.getUint32(off + 4, true)) return null;
      return view.getUint32(off + 8, true);
    }
    const count = Math.floor((db.v6.byteLength - HEADER_SIZE) / 36);
    const idx = findRangeV6(db.v6, ip.bytes, 36, count);
    if (idx < 0) return null;
    const off = HEADER_SIZE + idx * 36;
    const endBytes = new Uint8Array(db.v6, off + 16, 16);
    if (compareBytes(ip.bytes, endBytes) > 0) return null;
    return new DataView(db.v6, off + 32, 4).getUint32(0, true);
  }

  /**
   * @param {string|number} asn
   * @returns {Promise<string|null>} org/datacenter name
   */
  async function asnName(asn) {
    try {
      const map = await ensureNames();
      return map.get(String(asn)) || null;
    } catch {
      return null;
    }
  }

  /**
   * Rich ASN lookup for the popup: {asn, name} or null.
   * @param {string} ipString
   */
  async function lookup(ipString) {
    const ip = parseIP(ipString);
    if (!ip) return null;
    try {
      await ensureDB();
    } catch {
      return null;
    }
    const asn = asnOf(ip);
    if (asn == null) return null;
    const name = await asnName(asn);
    return { asn, name };
  }

  async function status() {
    try {
      await ensureDB();
      return { available: true, counts: db.meta?.counts || null, builtAt: db.meta?.builtAt || null, attribution: db.meta?.attribution || null };
    } catch (err) {
      return { available: false, error: err?.message || String(err) };
    }
  }

  return { lookup, asnOf, asnName, status, ensureDB, ensureNames };
}
