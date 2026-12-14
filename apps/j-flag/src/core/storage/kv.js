/**
 * Thin wrapper around browser.storage.local with read-back verification.
 * Every write is confirmed by reading the value back; a mismatch raises
 * WriteVerificationError instead of silently reporting success.
 */

export class WriteVerificationError extends Error {
  /**
   * @param {string} key
   * @param {string} message
   */
  constructor(key, message) {
    super(message);
    this.name = "WriteVerificationError";
    this.key = key;
  }
}

/**
 * @param {{get: Function, set: Function, remove?: Function, clear?: Function}} area
 */
export function createKV(area) {
  const queues = new Map();
  const cache = new Map();

  function stable(value) {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  /**
   * @param {string} key
   * @param {any} fallback
   */
  async function get(key, fallback = undefined) {
    if (cache.has(key)) {
      const cached = cache.get(key);
      return cached === undefined ? fallback : cached;
    }
    const bag = await area.get([key]);
    const value = bag ? bag[key] : undefined;
    if (value === undefined) return fallback;
    cache.set(key, value);
    return value;
  }

  /**
   * @param {string} key
   * @param {any} value
   * @returns {Promise<{ok: true, key: string, value: any}>}
   */
  async function set(key, value) {
    await area.set({ [key]: value });
    const bag = await area.get([key]);
    const stored = bag ? bag[key] : undefined;
    if (stable(stored) !== stable(value)) {
      throw new WriteVerificationError(key, "ذخیره‌سازی تأیید نشد؛ مقدار بازخوانی‌شده متفاوت است.");
    }
    cache.set(key, stored);
    return { ok: true, key, value: stored };
  }

  /**
   * Serialized read-modify-write. Calls from different modules cannot
   * interleave and overwrite each other's changes.
   * @template T
   * @param {string} key
   * @param {(current: T) => any} updater
   */
  async function update(key, updater) {
    const previous = queues.get(key) || Promise.resolve();
    const next = previous.then(async () => {
      const bag = await area.get([key]);
      const current = bag ? bag[key] : undefined;
      const nextValue = await updater(current);
      if (nextValue === undefined) return current;
      return set(key, nextValue);
    });
    queues.set(
      key,
      next.catch(() => {})
    );
    return next;
  }

  /** @param {string} key */
  async function remove(key) {
    await area.remove(key);
    cache.delete(key);
    const bag = await area.get([key]);
    if (bag && bag[key] !== undefined) {
      throw new WriteVerificationError(key, "حذف کلید تأیید نشد.");
    }
    return { ok: true, key };
  }

  /** @param {string} key */
  async function getRaw(key) {
    cache.delete(key);
    return get(key);
  }

  function invalidate(key) {
    if (key) cache.delete(key);
    else cache.clear();
  }

  return { get, set, update, remove, getRaw, invalidate };
}
