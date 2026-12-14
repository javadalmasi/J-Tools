/**
 * Generic repository over IndexedDB with:
 *  - serialized writes (no lost updates / race conditions),
 *  - read-back verification after every mutation,
 *  - optional mirror in browser.storage.local for crash recovery,
 *  - explicit error types that the UI can present.
 */
import { withStore, getAll, getOne, count, replaceStore, clear } from "./db.js";
import { uid, nowISO } from "../utils/id.js";

export class StorageWriteError extends Error {
  /**
   * @param {string} store
   * @param {string} operation
   * @param {string} message
   * @param {any} [cause]
   */
  constructor(store, operation, message, cause) {
    super(message);
    this.name = "StorageWriteError";
    this.store = store;
    this.operation = operation;
    this.cause = cause;
  }
}

function isBlob(value) {
  return typeof Blob !== "undefined" && value instanceof Blob;
}

/** @param {any} a @param {any} b */
export function deepEqual(a, b) {
  if (a === b) return true;
  if (isBlob(a) || isBlob(b)) {
    if (!isBlob(a) || !isBlob(b)) return false;
    return a.size === b.size && a.type === b.type;
  }
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const ka = Object.keys(a).filter((k) => a[k] !== undefined);
  const kb = Object.keys(b).filter((k) => b[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual(a[k], b[k]));
}

/**
 * @param {object} options
 * @param {string} options.storeName
 * @param {ReturnType<import('./kv.js').createKV>} [options.kv]
 * @param {string} [options.mirrorKey]
 * @param {(record: any) => any} [options.validate]
 * @param {string} [options.idPrefix]
 */
export function createRepository(options) {
  const { storeName, kv, mirrorKey, validate, idPrefix = "" } = options;
  let queue = Promise.resolve();

  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  function enqueue(fn) {
    const run = queue.then(fn, fn);
    queue = run.then(
      () => {},
      () => {}
    );
    return run;
  }

  function assertStore() {
    if (!storeName) throw new Error("Repository requires a storeName.");
  }

  /** @param {any} record */
  function normalize(record) {
    const base = validate ? validate(record) : { ...record };
    if (!base.id) base.id = uid(idPrefix);
    return base;
  }

  async function mirrorSnapshot() {
    if (!kv || !mirrorKey) return;
    const rows = await getAll(storeName);
    await kv.set(mirrorKey, rows);
  }

  /**
   * @param {any} input
   * @returns {Promise<any>}
   */
  function add(input) {
    assertStore();
    return enqueue(async () => {
      const record = normalize(input);
      record.createdAt = record.createdAt || nowISO();
      record.updatedAt = nowISO();
      try {
        await withStore(storeName, "readwrite", (s) => s.put(record));
        const stored = await getOne(storeName, record.id);
        if (!stored) {
          throw new StorageWriteError(storeName, "add", "رکورد پس از نوشتن یافت نشد.");
        }
        if (!deepEqual(stored, record)) {
          throw new StorageWriteError(storeName, "add", "رکورد ذخیره‌شده با داده ورودی مطابقت ندارد.");
        }
        await mirrorSnapshot();
        return stored;
      } catch (err) {
        if (err instanceof StorageWriteError) throw err;
        throw new StorageWriteError(storeName, "add", err?.message || "خطای ناشناخته در ذخیره‌سازی.", err);
      }
    });
  }

  /**
   * @param {string} id
   * @param {any} patch
   */
  function update(id, patch) {
    assertStore();
    return enqueue(async () => {
      const current = await getOne(storeName, id);
      if (!current) throw new StorageWriteError(storeName, "update", "رکورد پیدا نشد.");
      const next = normalize({ ...current, ...patch, id, createdAt: current.createdAt, updatedAt: nowISO() });
      try {
        await withStore(storeName, "readwrite", (s) => s.put(next));
        const stored = await getOne(storeName, id);
        if (!stored || !deepEqual(stored, next)) {
          throw new StorageWriteError(storeName, "update", "به‌روزرسانی تأیید نشد.");
        }
        await mirrorSnapshot();
        return stored;
      } catch (err) {
        if (err instanceof StorageWriteError) throw err;
        throw new StorageWriteError(storeName, "update", err?.message || "خطای ناشناخته در به‌روزرسانی.", err);
      }
    });
  }

  /** @param {string} id */
  function remove(id) {
    assertStore();
    return enqueue(async () => {
      try {
        await withStore(storeName, "readwrite", (s) => s.delete(id));
        const stored = await getOne(storeName, id);
        if (stored) {
          throw new StorageWriteError(storeName, "remove", "حذف تأیید نشد؛ رکورد هنوز موجود است.");
        }
        await mirrorSnapshot();
        return { ok: true, id };
      } catch (err) {
        if (err instanceof StorageWriteError) throw err;
        throw new StorageWriteError(storeName, "remove", err?.message || "خطای ناشناخته در حذف.", err);
      }
    });
  }

  /** @returns {Promise<any[]>} */
  function list() {
    assertStore();
    return getAll(storeName);
  }

  /** @param {string} id */
  function get(id) {
    assertStore();
    return getOne(storeName, id);
  }

  function stats() {
    assertStore();
    return count(storeName);
  }

  /**
   * Replace every record. Used by backup restore after user confirmation.
   * @param {any[]} records
   */
  function replaceAll(records) {
    assertStore();
    return enqueue(async () => {
      const normalized = records.map((r) => normalize(r));
      for (const r of normalized) {
        if (!r.createdAt) r.createdAt = nowISO();
        r.updatedAt = nowISO();
      }
      try {
        await replaceStore(storeName, normalized);
        const stored = await getAll(storeName);
        if (stored.length !== normalized.length) {
          throw new StorageWriteError(storeName, "replaceAll", "تعداد رکوردهای ذخیره‌شده مطابقت ندارد.");
        }
        await mirrorSnapshot();
        return stored.length;
      } catch (err) {
        if (err instanceof StorageWriteError) throw err;
        throw new StorageWriteError(storeName, "replaceAll", err?.message || "خطا در جایگزینی داده‌ها.", err);
      }
    });
  }

  /** Remove every record (used by "clear all"). */
  function wipe() {
    assertStore();
    return enqueue(async () => {
      await clear(storeName);
      const n = await count(storeName);
      if (n !== 0) throw new StorageWriteError(storeName, "wipe", "پاک‌سازی تأیید نشد.");
      if (kv && mirrorKey) await kv.set(mirrorKey, []);
      return { ok: true };
    });
  }

  /**
   * Restore records from the storage.local mirror when IndexedDB is empty.
   * This covers a corrupted or wiped IDB without touching healthy data.
   * @returns {Promise<{recovered: number, reason?: string}>}
   */
  function recoverFromMirror() {
    if (!kv || !mirrorKey) return Promise.resolve({ recovered: 0 });
    return enqueue(async () => {
      const existing = await count(storeName);
      if (existing > 0) return { recovered: 0 };
      const mirrored = await kv.get(mirrorKey, []);
      if (!Array.isArray(mirrored) || mirrored.length === 0) return { recovered: 0 };
      await replaceStore(storeName, mirrored);
      const restored = await count(storeName);
      return { recovered: restored, reason: "indexeddb-empty" };
    });
  }

  /** @returns {Promise<{ok: boolean, idbCount: number, mirrorCount: number}>} */
  async function verifyIntegrity() {
    const idbCount = await count(storeName);
    if (!kv || !mirrorKey) return { ok: true, idbCount, mirrorCount: idbCount };
    const mirrored = await kv.get(mirrorKey, []);
    return {
      ok: Array.isArray(mirrored) && mirrored.length === idbCount,
      idbCount,
      mirrorCount: Array.isArray(mirrored) ? mirrored.length : -1,
    };
  }

  return {
    storeName,
    add,
    update,
    remove,
    list,
    get,
    stats,
    replaceAll,
    wipe,
    recoverFromMirror,
    verifyIntegrity,
    mirrorKey,
  };
}
