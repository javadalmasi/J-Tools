/**
 * J Flag — background service.
 *
 * Resolves the active site's hostname via the browser DNS API, looks the
 * country and ASN up in the local binary databases (no third-party
 * service) and shows the country flag right on the toolbar icon. Also owns
 * the database update pipeline (DB-IP Country Lite, CC BY 4.0).
 */
import "../db-config.js";
import { createKV } from "../core/storage/kv.js";
import { normalizeHostname } from "../core/utils/domain.js";
import { FLAG_CODES } from "../assets/flag-png-index.mjs";
import {
  createGeoIP,
  installIPDatabase,
  buildIPDatabaseFromCSV,
  listIPDatabaseHistory,
  rollbackIPDatabase,
  validateIPDatabase,
} from "../modules/geoip.js";
import { createASN } from "../modules/asn.js";
import { nowISO } from "../core/utils/id.js";

const kv = createKV(browser.storage.local);
const geoip = createGeoIP({});
const asnDB = createASN({});

const KEYS = {
  settings: "jf.settings",
  dnsCache: "jf.dnsCache",
};

const DEFAULT_SETTINGS = {
  iconMode: "flag", // "flag": پرچم کشور جای آیکون | "code": آیکون پیش‌فرض + کد کشور
  badgeEnabled: false,
  lang: "fa",
  theme: "system",
};

/** @type {Map<number, {url: string, host: string, ips: string[], lookup: any|null, error?: string}>} */
const tabState = new Map();

/** @type {Map<string, {ips: string[], at: number}>} */
const dnsCache = new Map();
const DNS_TTL_MS = 10 * 60 * 1000;

/** @type {boolean} */
let dbUpdateBusy = false;

async function loadSettings() {
  const stored = await kv.get(KEYS.settings, {});
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function saveSettings(patch) {
  const current = await loadSettings();
  const next = { ...current, ...patch };
  await kv.set(KEYS.settings, next);
  return next;
}

/* --------------------------------------------------- toolbar action (icon) */

const BADGE_BG = { color: "#1f7a33" };

const DEFAULT_ICON = {
  16: "src/assets/flags-png/_default-16.png",
  32: "src/assets/flags-png/_default-32.png",
};

/** PNG icon paths for a country code, or null when no flag asset exists. */
function flagIconPaths(countryCode) {
  const cc = String(countryCode || "").toLowerCase();
  if (!cc || !FLAG_CODES.has(cc)) return null;
  return {
    16: `src/assets/flags-png/${cc}-16.png`,
    32: `src/assets/flags-png/${cc}-32.png`,
  };
}

/**
 * Update the toolbar action for one tab: in "flag" mode the country flag
 * replaces the extension icon; in "code" mode the default icon stays and the
 * country code is shown as badge text.
 * @param {number} tabId
 * @param {{countryCode?: string}|null} lookup
 */
async function setBadge(tabId, lookup) {
  try {
    const settings = await loadSettings();
    const cc = lookup?.countryCode || null;
    const flagMode = settings.iconMode !== "code";
    const paths = (flagMode && flagIconPaths(cc)) || DEFAULT_ICON;
    await browser.action.setIcon({ tabId, path: paths });
    const text = settings.badgeEnabled && cc ? cc.toUpperCase() : "";
    await browser.action.setBadgeText({ tabId, text });
    if (text) {
      await browser.action.setBadgeBackgroundColor({ tabId, color: BADGE_BG.color });
      await browser.action.setBadgeTextColor?.({ tabId, color: "#ffffff" });
    }
  } catch {
    /* tab may already be closed */
  }
}

/* ------------------------------------------------------------------- DNS */

/**
 * Resolve a hostname with the browser DNS API (cached for 10 minutes).
 * @param {string} host
 * @returns {Promise<string[]>}
 */
async function resolveHost(host) {
  const cached = dnsCache.get(host);
  if (cached && Date.now() - cached.at < DNS_TTL_MS) return cached.ips;
  const records = await browser.dns.resolve(host, ["bypass_cache"]);
  const ips = [];
  for (const record of records.addresses || []) {
    ips.push(String(record));
  }
  dnsCache.set(host, { ips, at: Date.now() });
  return ips;
}

/* ------------------------------------------------------------ tab probing */

function isSupportedURL(url) {
  return /^https?:/i.test(url || "");
}

/**
 * Probe a tab: DNS resolve + country/ASN lookup, then badge + popup state.
 * @param {number} tabId
 * @param {string} url
 */
async function probeTab(tabId, url) {
  const settings = await loadSettings();
  if (!isSupportedURL(url)) {
    tabState.set(tabId, { url: url || "", host: "", ips: [], lookup: null, asn: null });
    await setBadge(tabId, null);
    return;
  }
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  host = normalizeHostname(host);
  if (!host) {
    tabState.set(tabId, { url, host: "", ips: [], lookup: null, asn: null });
    await setBadge(tabId, null);
    return;
  }
  const entry = { url, host, ips: [], lookup: null, asn: null };
  tabState.set(tabId, entry);
  try {
    entry.ips = await resolveHost(host);
  } catch {
    entry.error = "dns";
  }
  if (tabState.get(tabId) !== entry) return; // tab navigated meanwhile
  if (entry.ips.length) {
    for (const ip of entry.ips) {
      const result = await geoip.lookup(ip);
      if (result) {
        entry.lookup = result;
        break;
      }
    }
    // ASN + datacenter name from the same IP that matched the country
    if (entry.lookup?.ip) {
      entry.asn = await asnDB.lookup(entry.lookup.ip);
    }
  }
  if (tabState.get(tabId) !== entry) return;
  await setBadge(tabId, entry.lookup);
}

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab?.url) {
    probeTab(tabId, tab.url).catch(() => {});
  }
});

browser.tabs.onActivated.addListener((activeInfo) => {
  browser.tabs
    .get(activeInfo.tabId)
    .then((tab) => {
      if (tab?.url) return probeTab(tab.id, tab.url);
    })
    .catch(() => {});
});

browser.tabs.onRemoved.addListener((tabId) => {
  tabState.delete(tabId);
});

/* -------------------------------------------------------- database update */

/**
 * Download the current DB-IP Country Lite CSV (gzipped), build the compact
 * binary database and install it with a rollback backup.
 * @param {(message: string, percent?: number) => void} [onProgress]
 */
async function updateDatabase(onProgress) {
  if (dbUpdateBusy) throw new Error("به‌روزرسانی دیگری در حال اجراست.");
  dbUpdateBusy = true;
  try {
    const now = new Date();
    const candidates = [];
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth() + 1;
    candidates.push(`${y}-${String(m).padStart(2, "0")}`);
    const prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
    candidates.push(`${prev.y}-${String(prev.m).padStart(2, "0")}`);

    let response = null;
    let usedMonth = "";
    for (const month of candidates) {
      const url = `https://download.db-ip.com/free/dbip-country-lite-${month}.csv.gz`;
      onProgress?.("دریافت فایل دیتابیس…");
      response = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (response.ok) {
        usedMonth = month;
        break;
      }
      response = null;
    }
    if (!response) throw new Error("فایل دیتابیس در DB-IP یافت نشد (اینترنت یا فیلترینگ را بررسی کنید).");

    onProgress?.("رمزشدن فایل…", 5);
    const compressed = await response.arrayBuffer();
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
    const text = await new Response(stream).text();
    if (text.length < 1000) throw new Error("محتوای دریافتی معتبر نیست.");

    onProgress?.("ساخت دیتابیس باینری…", 15);
    const built = await buildIPDatabaseFromCSV(text, (percent) => {
      onProgress?.("ساخت دیتابیس باینری…", 15 + Math.round(percent * 0.8));
    });
    const check = validateIPDatabase(built.buffer4, built.buffer6);
    if (!check.ok) throw new Error("دیتابیس ساخته‌شده معتبر نیست: " + check.errors.join(" | "));

    onProgress?.("نصب دیتابیس…", 98);
    await installIPDatabase({
      buffer4: built.buffer4,
      buffer6: built.buffer6,
      meta: built.meta,
      name: `DB-IP Country Lite ${usedMonth}`,
    });
    geoip.resetCache();
    // Re-probe the active tab so the badge reflects the new data.
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    if (tabs[0]?.id != null && tabs[0].url) await probeTab(tabs[0].id, tabs[0].url);
    onProgress?.("انجام شد.", 100);
    return {
      builtAt: built.meta.builtAt,
      counts: built.meta.counts,
      name: `DB-IP Country Lite ${usedMonth}`,
    };
  } finally {
    dbUpdateBusy = null;
  }
}

/**
 * Choose the tab to report: the given id, else the active web tab, else the
 * most recently used http(s) tab (the popup may be opened as its own tab).
 */
async function pickWebTab(explicitId) {
  const all = await browser.tabs.query({ url: ["http://*/*", "https://*/*"] });
  if (explicitId) {
    const hit = all.find((tab) => tab.id === explicitId);
    if (hit) return hit;
  }
  const active = all.find((tab) => tab.active);
  if (active) return active;
  all.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return all[0] || null;
}

/* ------------------------------------------------------------ message API */

function ok(data) {
  return { ok: true, data };
}

function fail(error) {
  return { ok: false, error: { message: error?.message || String(error), code: error?.code } };
}

browser.runtime.onMessage.addListener((message) => {
  const type = message?.type;
  const payload = message?.payload || {};

  switch (type) {
    case "flag:forTab": {
      return (async () => {
        const settings = await loadSettings();
        const tab = await pickWebTab(Number(payload.tabId));
        const state = tab ? tabState.get(tab.id) || null : null;
        if (!state) return { host: "", ips: [], lookup: null, asn: null, settings };
        return { ...state, settings };
      })().then(ok, fail);
    }
    case "flag:status": {
      return (async () => {
        const [status, settings, asnStatus] = await Promise.all([geoip.status(), loadSettings(), asnDB.status()]);
        return { status, asn: asnStatus, settings };
      })().then(ok, fail);
    }
    case "flag:updateDB": {
      return updateDatabase((message2, percent) => {
        browser.runtime
          .sendMessage({ type: "flag:updateProgress", payload: { message: message2, percent } })
          .catch(() => {});
      }).then(ok, fail);
    }
    case "flag:importCSV": {
      return (async () => {
        const built = await buildIPDatabaseFromCSV(String(payload.text || ""));
        const check = validateIPDatabase(built.buffer4, built.buffer6);
        if (!check.ok) throw new Error("CSV معتبر نبود: " + check.errors.join(" | "));
        const record = await installIPDatabase({
          buffer4: built.buffer4,
          buffer6: built.buffer6,
          meta: built.meta,
          name: "CSV import",
        });
        geoip.resetCache();
        return ok({ importedAt: record.importedAt, counts: built.meta.counts });
      })().then(ok, fail);
    }
    case "flag:history": {
      return listIPDatabaseHistory()
        .then((rows) =>
          ok(
            rows.map((r) => ({
              id: r.id,
              name: r.name,
              importedAt: r.importedAt,
              builtAt: r.builtAt,
              counts: r.counts,
            })),
          ),
        )
        .catch((e) => fail(e));
    }
    case "flag:rollback": {
      return rollbackIPDatabase(String(payload.id))
        .then(() => {
          geoip.resetCache();
          return ok({ done: true });
        })
        .catch((e) => fail(e));
    }
    case "settings:get": {
      return loadSettings().then(ok, fail);
    }
    case "settings:set": {
      return saveSettings(payload || {})
        .then(async (next) => {
          // refresh toolbar icons/badges when the appearance settings changed
          for (const [tabId, state] of tabState) {
            await setBadge(tabId, state.lookup);
          }
          return ok(next);
        })
        .catch(fail);
    }
    default:
      return undefined;
  }
});

/* ------------------------------------------------------------------ boot */

(async () => {
  await loadSettings();
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  if (tabs[0]?.id != null && tabs[0].url) {
    probeTab(tabs[0].id, tabs[0].url).catch(() => {});
  }
})();
