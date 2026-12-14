/**
 * Local IP-to-country lookup over the compact binary database.
 * No network call is ever made for a normal lookup.
 *
 * Binary layout (little endian), 32-byte header:
 *   0-7   magic "JTIPDB1\0"
 *   8-9   format version (u16)
 *   10-11 record size (u16)
 *   12-15 record count (u32)
 *   16-23 built epoch seconds (u64)
 *   24-31 reserved
 * IPv4 records: start u32, end u32, country index u8  (9 bytes)
 * IPv6 records: start 16B, end 16B, country index u8  (33 bytes)
 */
import { parseIP, ipToString, compareBytes, isPrivateIP, isLoopback } from "../core/utils/ip.js";
import { withStore, getAll, getOne } from "../core/storage/db.js";

const HEADER_SIZE = 32;
const MAGIC = [0x4a, 0x54, 0x49, 0x50, 0x44, 0x42, 0x31, 0x00]; // "JTIPDB1\0"

/** @param {ArrayBuffer} buffer */
export function readHeader(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < HEADER_SIZE) throw new Error("فایل دیتابیس خیلی کوچک است.");
  for (let i = 0; i < MAGIC.length; i++) {
    if (view.getUint8(i) !== MAGIC[i]) throw new Error("امضای فایل دیتابیس معتبر نیست.");
  }
  const version = view.getUint16(8, true);
  const recordSize = view.getUint16(10, true);
  const count = view.getUint32(12, true);
  const built = Number(view.getBigUint64(16, true)) * 1000;
  if (version !== 1) throw new Error(`نسخه فرمت دیتابیس پشتیبانی نمی‌شود: ${version}`);
  const expected = recordSize === 9 ? 9 : recordSize === 33 ? 33 : 0;
  if (!expected) throw new Error("اندازه رکورد دیتابیس نامعتبر است.");
  if (buffer.byteLength !== HEADER_SIZE + count * recordSize) {
    throw new Error("حجم فایل دیتابیس با تعداد رکوردها هم‌خوانی ندارد.");
  }
  return { version, recordSize, count, builtAt: new Date(built).toISOString() };
}

/**
 * Validate a candidate database pair before replacing the current one.
 * @param {ArrayBuffer} buffer4
 * @param {ArrayBuffer} buffer6
 */
export function validateIPDatabase(buffer4, buffer6) {
  const errors = [];
  let h4 = null;
  let h6 = null;
  try {
    h4 = readHeader(buffer4);
    if (h4.recordSize !== 9) errors.push("فایل IPv4 رکوردهای ۹ بایتی ندارد.");
  } catch (err) {
    errors.push(`IPv4: ${err.message}`);
  }
  try {
    h6 = readHeader(buffer6);
    if (h6.recordSize !== 33) errors.push("فایل IPv6 رکوردهای ۳۳ بایتی ندارد.");
  } catch (err) {
    errors.push(`IPv6: ${err.message}`);
  }
  return { ok: errors.length === 0, errors, ipv4: h4, ipv6: h6 };
}

/** @param {string} cc */
export function flagPath(cc) {
  return `src/assets/flags/${String(cc || "zz").toLowerCase()}.svg`;
}

/**
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {string} [options.baseUrl]
 * @param {boolean} [options.useIndexedDB]
 */
export function createGeoIP(options = {}) {
  const fetchImpl = options.fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
  const baseUrl = options.baseUrl || "src/databases/ip/";
  const useIndexedDB = options.useIndexedDB !== false;
  const displayNames =
    typeof Intl !== "undefined" && Intl.DisplayNames
      ? new Intl.DisplayNames(["fa"], { type: "region" })
      : null;

  /** @type {{meta:any, v4:ArrayBuffer|null, v6:ArrayBuffer|null, source:string}|null} */
  let state = null;
  let loading = null;

  async function bundledMeta() {
    if (!fetchImpl) throw new Error("fetch در این محیط در دسترس نیست.");
    const res = await fetchImpl(baseUrl + "meta.json");
    if (!res.ok) throw new Error("خواندن متادیتای دیتابیس محلی ناموفق بود.");
    return res.json();
  }

  async function loadCurrentRecord() {
    if (!useIndexedDB) return null;
    try {
      return await getOne("ipdb", "current");
    } catch {
      return null;
    }
  }

  async function load() {
    if (state) return state;
    if (loading) return loading;
    loading = (async () => {
      if (options.staticBuffers) {
        readHeader(options.staticBuffers.v4);
        readHeader(options.staticBuffers.v6);
        state = { meta: options.staticBuffers.meta, v4: options.staticBuffers.v4, v6: options.staticBuffers.v6, source: "static" };
        return state;
      }
      const record = await loadCurrentRecord();
      if (record?.buffer4 && record?.buffer6) {
        const v4 = record.buffer4;
        const v6 = record.buffer6;
        readHeader(v4);
        readHeader(v6);
        state = { meta: record.meta, v4, v6, source: "imported" };
        return state;
      }
      if (!fetchImpl) throw new Error("دیتابیس IP در دسترس نیست.");
      const [meta, r4, r6] = await Promise.all([
        bundledMeta(),
        fetchImpl(baseUrl + "country4.bin"),
        fetchImpl(baseUrl + "country6.bin"),
      ]);
      if (!r4.ok || !r6.ok) throw new Error("فایل‌های دیتابیس محلی یافت نشدند.");
      const v4 = await r4.arrayBuffer();
      const v6 = await r6.arrayBuffer();
      readHeader(v4);
      readHeader(v6);
      state = { meta, v4, v6, source: "bundled" };
      return state;
    })();
    try {
      return await loading;
    } finally {
      loading = null;
    }
  }

  /**
   * @param {string|import('../core/utils/ip.js').ParsedIP} input
   * @returns {Promise<any|null>}
   */
  async function lookup(input) {
    const ip = typeof input === "string" ? parseIP(input) : input;
    if (!ip) return null;
    if (isPrivateIP(ip) || isLoopback(ip)) return null;
    const db = await load();
    const countries = db.meta?.countries || [];
    let cc = null;
    let range = null;
    if (ip.version === 4) {
      const view = new DataView(db.v4);
      const target =
        ((ip.bytes[0] << 24) >>> 0) +
        (ip.bytes[1] << 16) +
        (ip.bytes[2] << 8) +
        ip.bytes[3];
      let lo = 0;
      let hi = Math.floor((db.v4.byteLength - HEADER_SIZE) / 9) - 1;
      let ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const off = HEADER_SIZE + mid * 9;
        const start = view.getUint32(off, true);
        if (start <= target) {
          ans = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (ans < 0) return null;
      const off = HEADER_SIZE + ans * 9;
      const end = view.getUint32(off + 4, true);
      if (target > end) return null;
      cc = countries[view.getUint8(off + 8)] || null;
      range = { start: intToIPv4(view.getUint32(off, true)), end: intToIPv4(end) };
    } else {
      const count = Math.floor((db.v6.byteLength - HEADER_SIZE) / 33);
      const target = ip.bytes;
      let lo = 0;
      let hi = count - 1;
      let ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const off = HEADER_SIZE + mid * 33;
        const cmp = compareBytes(target, new Uint8Array(db.v6, off, 16));
        if (cmp >= 0) {
          ans = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (ans < 0) return null;
      const off = HEADER_SIZE + ans * 33;
      const endBytes = new Uint8Array(db.v6, off + 16, 16);
      if (compareBytes(target, endBytes) > 0) return null;
      cc = countries[new Uint8Array(db.v6, off + 32, 1)[0]] || null;
      range = {
        start: ipToString({ version: 6, bytes: new Uint8Array(db.v6, off, 16) }),
        end: ipToString({ version: 6, bytes: endBytes }),
      };
    }
    if (!cc) return null;
    let name = cc;
    try {
      name = displayNames?.of(cc) || cc;
    } catch {
      name = cc;
    }
    return {
      ip: ipToString(ip),
      version: ip.version,
      countryCode: cc,
      country: name,
      flag: flagPath(cc),
      range,
      database: db.meta || {},
      source: db.source,
      verified: false,
      note: "IP از طریق DNS به دست آمده؛ IP اتصال واقعی در Firefox قابل مشاهده نیست.",
    };
  }

  async function status() {
    const record = await loadCurrentRecord();
    const meta = record?.meta || (await bundledMeta().catch(() => null));
    return {
      source: record ? "imported" : "bundled",
      importedAt: record?.importedAt || null,
      builtAt: record?.builtAt || meta?.builtAt || null,
      counts: meta?.counts || null,
      countries: meta?.countries?.length || null,
      license: meta?.license || null,
      attribution: meta?.attribution || null,
      sizeBytes:
        (record?.buffer4?.byteLength || 0) + (record?.buffer6?.byteLength || 0) ||
        meta?.counts?.ipv4 * 9 + meta?.counts?.ipv6 * 33 + 64 ||
        0,
    };
  }

  function resetCache() {
    state = null;
  }

  return { lookup, status, load, resetCache, readHeader };
}

/** @param {number} n */
function intToIPv4(n) {
  return [n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff].join(".");
}

/** @returns {Promise<any[]>} */
export async function listIPDatabaseHistory() {
  const rows = await getAll("ipdb");
  return rows.sort((a, b) => String(b.importedAt || "").localeCompare(String(a.importedAt || "")));
}

/**
 * Store a validated database and keep the previous version for rollback.
 * @param {{buffer4: ArrayBuffer, buffer6: ArrayBuffer, meta: any, name?: string}} payload
 */
export async function installIPDatabase(payload) {
  const check = validateIPDatabase(payload.buffer4, payload.buffer6);
  if (!check.ok) {
    const err = new Error("فایل دیتابیس معتبر نیست: " + check.errors.join(" | "));
    err.code = "INVALID_IP_DB";
    throw err;
  }
  const current = await getOne("ipdb", "current").catch(() => null);
  const importedAt = new Date().toISOString();
  if (current) {
    await withStore("ipdb", "readwrite", (store) =>
      store.put({
        ...current,
        id: `backup-${Date.now()}`,
        importedAt,
        backupOf: current.builtAt || null,
      })
    );
  }
  const record = {
    id: "current",
    name: payload.name || "DB-IP Country Lite",
    importedAt,
    builtAt: payload.meta?.builtAt || check.ipv4?.builtAt || null,
    meta: payload.meta || {
      format: "jt-ipdb-1",
      builtAt: check.ipv4?.builtAt,
      counts: { ipv4: check.ipv4?.count, ipv6: check.ipv6?.count },
      countries: payload.meta?.countries || [],
    },
    buffer4: payload.buffer4,
    buffer6: payload.buffer6,
    counts: { ipv4: check.ipv4?.count, ipv6: check.ipv6?.count },
  };
  await withStore("ipdb", "readwrite", (store) => store.put(record));
  const saved = await getOne("ipdb", "current");
  if (!saved || saved.importedAt !== importedAt) throw new Error("ثبت دیتابیس جدید تأیید نشد.");
  return saved;
}

/** @param {string} id */
export async function rollbackIPDatabase(id) {
  const backup = await getOne("ipdb", id);
  if (!backup) throw new Error("نسخه پشتیبان پیدا نشد.");
  return installIPDatabase({
    buffer4: backup.buffer4,
    buffer6: backup.buffer6,
    meta: backup.meta,
    name: backup.name,
  });
}

/**
 * Build the compact binary database from a DB-IP Country Lite CSV file.
 * Used by the user-initiated import in the Database Manager.
 * @param {string} text
 * @param {(percent: number) => void} [onProgress]
 */
export async function buildIPDatabaseFromCSV(text, onProgress) {
  const lines = String(text || "").split(/\r?\n/);
  const rows4 = [];
  const rows6 = [];
  const countries = [];
  const index = new Map();
  let processed = 0;
  const total = lines.length;

  for (let lineNo = 0; lineNo < lines.length; lineNo++) {
    const line = lines[lineNo];
    if (!line || line.startsWith("#")) continue;
    const firstComma = line.indexOf(",");
    const lastComma = line.lastIndexOf(",");
    if (firstComma === -1 || lastComma === firstComma) continue;
    const startRaw = line.slice(0, firstComma).trim();
    const endRaw = line.slice(firstComma + 1, lastComma).trim();
    const cc = line.slice(lastComma + 1).trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) continue;
    const start = parseIP(startRaw);
    const end = parseIP(endRaw);
    if (!start || !end || start.version !== end.version) continue;
    if (!index.has(cc)) {
      index.set(cc, countries.length);
      countries.push(cc);
    }
    const idx = index.get(cc);
    if (start.version === 4) {
      rows4.push({ start: ipv4Number(start), end: ipv4Number(end), idx });
    } else {
      rows6.push({ start: start.bytes, end: end.bytes, idx });
    }
    processed++;
    if (onProgress && processed % 50000 === 0) {
      onProgress(Math.round((lineNo / total) * 100));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  rows4.sort((a, b) => a.start - b.start);
  rows6.sort((a, b) => compareBytes(a.start, b.start));

  const buffer4 = new ArrayBuffer(HEADER_SIZE + rows4.length * 9);
  const view4 = new DataView(buffer4);
  writeHeader(view4, rows4.length, 9);
  rows4.forEach((row, i) => {
    const off = HEADER_SIZE + i * 9;
    view4.setUint32(off, row.start, true);
    view4.setUint32(off + 4, row.end, true);
    view4.setUint8(off + 8, row.idx);
  });

  const buffer6 = new ArrayBuffer(HEADER_SIZE + rows6.length * 33);
  const view6 = new DataView(buffer6);
  writeHeader(view6, rows6.length, 33);
  const bytes6 = new Uint8Array(buffer6);
  rows6.forEach((row, i) => {
    const off = HEADER_SIZE + i * 33;
    bytes6.set(row.start, off);
    bytes6.set(row.end, off + 16);
    view6.setUint8(off + 32, row.idx);
  });

  if (onProgress) onProgress(100);
  return {
    buffer4,
    buffer6,
    meta: {
      format: "jt-ipdb-1",
      builtAt: new Date().toISOString(),
      source: "DB-IP Country Lite (user import)",
      sourceUrl: "https://db-ip.com/",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      attribution: "This product includes IP-to-country data by DB-IP (CC BY 4.0).",
      counts: { ipv4: rows4.length, ipv6: rows6.length, countries: countries.length },
      countries,
    },
  };
}

/** @param {import('../core/utils/ip.js').ParsedIP} ip */
function ipv4Number(ip) {
  const b = ip.bytes;
  return ((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3];
}

/** @param {DataView} view @param {number} count @param {number} recordSize */
function writeHeader(view, count, recordSize) {
  const magic = "JTIPDB1\x00";
  for (let i = 0; i < 8; i++) view.setUint8(i, magic.charCodeAt(i));
  view.setUint16(8, 1, true);
  view.setUint16(10, recordSize, true);
  view.setUint32(12, count, true);
  view.setBigUint64(16, BigInt(Math.floor(Date.now() / 1000)), true);
  view.setUint32(24, 0, true);
  view.setUint32(28, 0, true);
}
