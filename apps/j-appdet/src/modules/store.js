/**
 * Technology fingerprint database loader with optional imported updates.
 * Bundled database: src/databases/technologies.json.
 */
import { withStore, getOne } from "../core/storage/db.js";
import { validateTechnologyDB, normalizeTechnologyDB } from "./engine.js";

/** @type {any|null} */
let cache = null;

/** @param {typeof fetch} [fetchImpl] */
export async function loadTechnologyDB(fetchImpl) {
  if (cache) return cache;
  let db = null;
  try {
    const record = await getOne("fingerprintDb", "current");
    if (record?.json) db = normalizeTechnologyDB(record.json);
  } catch {
    db = null;
  }
  if (!db) {
    const f = fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
    if (!f) throw new Error("Technology database is unavailable.");
    const url =
      typeof browser !== "undefined"
        ? browser.runtime.getURL("src/databases/technologies.json")
        : "databases/technologies.json";
    const res = await f(url);
    if (!res.ok) throw new Error("Failed to read technology database.");
    db = normalizeTechnologyDB(await res.json());
  }
  const check = validateTechnologyDB(db);
  if (!check.ok) throw new Error("Invalid technology database: " + check.errors.slice(0, 3).join(" | "));
  cache = db;
  return db;
}

/**
 * Validate and install a fingerprint database update (supports both jt-fingerprints-1 and Wappalyzer JSON).
 * @param {any} json
 */
export async function importTechnologyDB(json) {
  const normalized = normalizeTechnologyDB(json);
  const check = validateTechnologyDB(normalized);
  if (!check.ok) {
    const err = new Error("Invalid technology database file: " + check.errors.slice(0, 5).join(" | "));
    err.code = "INVALID_FINGERPRINT_DB";
    throw err;
  }
  const record = {
    id: "current",
    importedAt: new Date().toISOString(),
    technologyCount: normalized.technologies.length,
    version: normalized.version || 2,
    json: normalized,
  };
  await withStore("fingerprintDb", "readwrite", (store) => store.put(record));
  const saved = await getOne("fingerprintDb", "current");
  if (!saved) throw new Error("Failed to verify saved technology database.");
  cache = normalized;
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
