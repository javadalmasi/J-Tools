/**
 * IndexedDB access layer — shared kernel of the J Tools family.
 * One database per extension; one object store per aggregate.
 * The application registers its schema once via initDB() before use;
 * all transactions are promised and errors carry the store name.
 */

/** @typedef {{keyPath: string, indexes?: {name: string, keyPath: string, unique?: boolean}[]}} StoreDef */

/** @type {{name: string, version: number, stores: Record<string, StoreDef>}|null} */
let schema = null;

/**
 * Register the database schema. Must be called once at bootstrap,
 * before any store access.
 * @param {{name: string, version: number, stores: Record<string, StoreDef>}} config
 */
export function initDB(config) {
  if (!config?.name || !config?.stores) {
    throw new Error("initDB requires a name and a stores map.");
  }
  schema = {
    name: String(config.name),
    version: Number(config.version) || 1,
    stores: config.stores,
  };
  dbPromise = null;
}

export function dbSchema() {
  return schema;
}

/** @type {Promise<IDBDatabase>|null} */
let dbPromise = null;

export function openDB() {
  if (!schema) {
    return Promise.reject(new Error("initDB() was not called before opening the database."));
  }
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB in this context is not available."));
  }
  if (dbPromise) return dbPromise;
  const { name, version, stores } = schema;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const [storeName, def] of Object.entries(stores)) {
        if (!db.objectStoreNames.contains(storeName)) {
          const store = db.createObjectStore(storeName, { keyPath: def.keyPath });
          for (const idx of def.indexes || []) {
            store.createIndex(idx.name, idx.keyPath, { unique: !!idx.unique });
          }
        }
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(new Error("IndexedDB open failed: " + (request.error?.message || "unknown")));
    request.onblocked = () => reject(new Error("IndexedDB open blocked by another version."));
  });
  return dbPromise;
}

/**
 * Run `fn` inside a transaction on one store and resolve with its result.
 * @template T
 * @param {string} storeName
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore) => IDBRequest<T> | void} fn
 * @returns {Promise<T>}
 */
export async function withStore(storeName, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try {
      const request = fn(store);
      if (request) {
        request.onsuccess = () => {
          result = request.result;
        };
      }
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () =>
      reject(new Error(`IndexedDB transaction failed on "${storeName}": ${tx.error?.message || "unknown"}`));
    tx.onabort = () =>
      reject(new Error(`IndexedDB transaction aborted on "${storeName}": ${tx.error?.message || "unknown"}`));
  });
}

/** @param {string} storeName */
export async function getAll(storeName) {
  return withStore(storeName, "readonly", (s) => s.getAll());
}

/** @param {string} storeName @param {string} key */
export async function getOne(storeName, key) {
  return withStore(storeName, "readonly", (s) => s.get(key));
}

/** @param {string} storeName @param {any} record */
export async function put(storeName, record) {
  await withStore(storeName, "readwrite", (s) => s.put(record));
  return record;
}

/** @param {string} storeName @param {string} key */
export async function remove(storeName, key) {
  await withStore(storeName, "readwrite", (s) => s.delete(key));
  return key;
}

/** @param {string} storeName */
export async function count(storeName) {
  return withStore(storeName, "readonly", (s) => s.count());
}

/** @param {string} storeName */
export async function clear(storeName) {
  await withStore(storeName, "readwrite", (s) => s.clear());
}

/**
 * Replace the entire content of a store atomically.
 * @param {string} storeName
 * @param {any[]} records
 */
export async function replaceStore(storeName, records) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.clear();
    for (const record of records) store.put(record);
    tx.oncomplete = () => resolve(records.length);
    tx.onerror = () =>
      reject(new Error(`Replace failed on "${storeName}": ${tx.error?.message || "unknown"}`));
    tx.onabort = () =>
      reject(new Error(`Replace aborted on "${storeName}": ${tx.error?.message || "unknown"}`));
  });
}

export function closeDB() {
  if (dbPromise) {
    dbPromise.then((db) => db.close()).catch(() => {});
    dbPromise = null;
  }
}
