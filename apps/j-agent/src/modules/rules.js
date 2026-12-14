/**
 * Domain rules repository: the single write path for all domain mutations.
 * Popup, options page and import all call these functions; nothing writes to
 * IndexedDB directly. Every mutation is serialized and read-back verified.
 */
import { createRepository } from "../core/storage/repository.js";
import { KEYS } from "../constants.js";
import { normalizeHostname, validateHost, hostMatchesRule } from "../core/utils/domain.js";
import { uid, nowISO } from "../core/utils/id.js";

export class DuplicateDomainError extends Error {
  /** @param {string} host */
  constructor(host) {
    super(`دامنه «${host}» قبلاً ثبت شده است.`);
    this.name = "DuplicateDomainError";
    this.host = host;
  }
}

/** @param {any} r */
export function validateRule(r) {
  if (!r || typeof r !== "object") throw new Error("قانون دامنه معتبر نیست.");
  const check = validateHost(r.host);
  if (!check.ok) throw new Error(check.error);
  const mode = r.mode === "exact" ? "exact" : "subdomains";
  const enabled = r.enabled !== false;
  return {
    id: r.id || uid("dom"),
    host: check.host,
    mode,
    uaProfileId: String(r.uaProfileId || "chrome-windows"),
    enabled,
    note: String(r.note || "").slice(0, 300),
    createdAt: r.createdAt || nowISO(),
    updatedAt: r.updatedAt || nowISO(),
  };
}

/** @param {ReturnType<import('../core/storage/kv.js').createKV>} kv */
export function createDomainRepository(kv) {
  const repo = createRepository({
    storeName: "domains",
    kv,
    mirrorKey: KEYS.mirrorDomains,
    validate: validateRule,
    idPrefix: "dom",
  });

  /** @param {string} host */
  async function findByHost(host) {
    const h = normalizeHostname(host);
    const rows = await repo.list();
    return rows.find((r) => r.host === h) || null;
  }

  /**
   * @param {{host: string, mode?: string, uaProfileId?: string, enabled?: boolean, note?: string}} input
   * @param {{allowExisting?: boolean}} [options]
   */
  async function addRule(input, options = {}) {
    const check = validateHost(input.host);
    if (!check.ok) throw new Error(check.error);
    const existing = await findByHost(check.host);
    if (existing) {
      if (options.allowExisting) return existing;
      throw new DuplicateDomainError(check.host);
    }
    return repo.add({ ...input, host: check.host });
  }

  /**
   * @param {string} host
   * @param {any} patch
   */
  async function updateByHost(host, patch) {
    const existing = await findByHost(host);
    if (!existing) throw new Error("دامنه پیدا نشد.");
    return repo.update(existing.id, patch);
  }

  /** @param {string} id */
  async function toggle(id) {
    const current = await repo.get(id);
    if (!current) throw new Error("قانون پیدا نشد.");
    return repo.update(id, { enabled: !current.enabled });
  }

  /** @param {string[]} ids */
  async function bulkRemove(ids) {
    const results = [];
    for (const id of ids) {
      try {
        results.push({ id, ...(await repo.remove(id)) });
      } catch (err) {
        results.push({ id, ok: false, error: err.message });
      }
    }
    return results;
  }

  /** @param {string} host */
  async function removeByHost(host) {
    const existing = await findByHost(host);
    if (!existing) return { ok: true, id: null };
    return repo.remove(existing.id);
  }

  /**
   * @param {any[]} rows
   * @returns {Promise<{added: number, skipped: number, errors: string[]}>}
   */
  async function importRules(rows) {
    if (!Array.isArray(rows)) throw new Error("ساختار فایل پشتیبان معتبر نیست.");
    const existing = await repo.list();
    const hosts = new Set(existing.map((r) => r.host));
    let added = 0;
    let skipped = 0;
    const errors = [];
    for (const row of rows) {
      try {
        const check = validateHost(row?.host);
        if (!check.ok) throw new Error(check.error);
        if (hosts.has(check.host)) {
          skipped++;
          continue;
        }
        await repo.add({
          host: check.host,
          mode: row.mode === "exact" ? "exact" : "subdomains",
          uaProfileId: String(row.uaProfileId || "chrome-windows"),
          enabled: row.enabled !== false,
          note: row.note || "",
        });
        hosts.add(check.host);
        added++;
      } catch (err) {
        skipped++;
        errors.push(`${row?.host || "?"}: ${err.message}`);
      }
    }
    return { added, skipped, errors };
  }

  /** @returns {Promise<any>} */
  async function exportRules() {
    const rules = await repo.list();
    return {
      format: "jagent-rules",
      version: 1,
      exportedAt: nowISO(),
      count: rules.length,
      rules: rules.map((r) => ({
        host: r.host,
        mode: r.mode,
        uaProfileId: r.uaProfileId,
        enabled: r.enabled,
        note: r.note,
      })),
    };
  }

  return {
    ...repo,
    findByHost,
    addRule,
    updateByHost,
    toggle,
    bulkRemove,
    removeByHost,
    importRules,
    exportRules,
  };
}

/**
 * Find the most specific enabled rule for a hostname.
 * Exact host matches beat wildcard matches; longer hosts beat shorter ones.
 * @param {any[]} rules
 * @param {string} host
 */
export function findRuleForHost(rules, host) {
  const h = normalizeHostname(host);
  if (!h) return null;
  const matches = [];
  for (const rule of rules || []) {
    if (!rule || rule.enabled === false) continue;
    if (!hostMatchesRule(h, rule.host, rule.mode)) continue;
    const exact = h === normalizeHostname(rule.host);
    matches.push({ rule, exact, length: normalizeHostname(rule.host).length });
  }
  if (!matches.length) return null;
  matches.sort((a, b) => Number(b.exact) - Number(a.exact) || b.length - a.length);
  return matches[0].rule;
}
