/**
 * Technology fingerprint database loader with optional imported updates.
 * Bundled database: src/databases/technologies.json.
 */
import { withStore, getOne } from "../core/storage/db.js";
import { validateTechnologyDB } from "./engine.js";

/** @type {any|null} */
let cache = null;

/** @param {typeof fetch} [fetchImpl] */
export async function loadTechnologyDB(fetchImpl) {
  if (cache) return cache;
  let db = null;
  try {
    const record = await getOne("fingerprintDb", "current");
    if (record?.json) db = record.json;
  } catch {
    db = null;
  }
  if (!db) {
    const f = fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
    if (!f) throw new Error("دیتابیس فناوری در دسترس نیست.");
    const url =
      typeof browser !== "undefined"
        ? browser.runtime.getURL("src/databases/technologies.json")
        : "databases/technologies.json";
    const res = await f(url);
    if (!res.ok) throw new Error("خواندن دیتابیس فناوری ناموفق بود.");
    db = await res.json();
  }
  const check = validateTechnologyDB(db);
  if (!check.ok) throw new Error("دیتابیس فناوری معتبر نیست: " + check.errors.slice(0, 3).join(" | "));
  cache = db;
  return db;
}

/**
 * Validate and install a fingerprint database update.
 * @param {any} json
 */
export async function importTechnologyDB(json) {
  const check = validateTechnologyDB(json);
  if (!check.ok) {
    const err = new Error("فایل دیتابیس فناوری معتبر نیست: " + check.errors.slice(0, 5).join(" | "));
    err.code = "INVALID_FINGERPRINT_DB";
    throw err;
  }
  const record = {
    id: "current",
    importedAt: new Date().toISOString(),
    technologyCount: json.technologies.length,
    version: json.version || 1,
    json,
  };
  await withStore("fingerprintDb", "readwrite", (store) => store.put(record));
  const saved = await getOne("fingerprintDb", "current");
  if (!saved) throw new Error("ثبت دیتابیس فناوری تأیید نشد.");
  cache = json;
  return saved;
}

/** Restore the bundled database. */
export async function resetTechnologyDB() {
  await withStore("fingerprintDb", "readwrite", (store) => store.delete("current"));
  cache = null;
  return technologyStatus();
}

/** @returns {Promise<{source: string, importedAt: string|null, technologyCount: number}>} */
export async function technologyStatus() {
  try {
    const record = await getOne("fingerprintDb", "current");
    if (record) {
      return {
        source: "imported",
        importedAt: record.importedAt,
        technologyCount: record.technologyCount || record.json?.technologies?.length || 0,
      };
    }
  } catch {
    /* ignore */
  }
  const db = await loadTechnologyDB();
  return { source: "bundled", importedAt: null, technologyCount: db.technologies.length };
}

export function resetTechnologyCache() {
  cache = null;
}
