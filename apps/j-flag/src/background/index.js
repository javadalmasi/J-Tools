/**
 * J Flag background script (Firefox MV3).
 * Resolves tab hostnames via browser.dns, performs offline IP-to-Country & ASN lookups,
 * and updates per-tab toolbar badges.
 */

import { createKV } from "../core/storage/kv.js";
import { normalizeHostname } from "../core/utils/domain.js";
import { lookupIP, parseDbIpCsv, BUILTIN_DB_META } from "../modules/ipdb.js";

const kv = createKV(browser.storage.local);

const DEFAULT_SETTINGS = {
  lang: "en",
  theme: "system",
  displayMode: "flag",
};

const DNS_CACHE_TTL_MS = 10 * 60 * 1000;
const dnsCache = new Map(); // host -> { ips: string[], at: number }
const tabResults = new Map(); // tabId -> lookup result

let settings = { ...DEFAULT_SETTINGS };
let customDb = null; // { meta, v4 }
let backups = [];

async function init() {
  const savedSettings = await kv.get("jflag.settings", DEFAULT_SETTINGS);
  const savedDb = await kv.get("jflag.customDb", null);
  const savedBackups = await kv.get("jflag.dbBackups", []);
  settings = { ...DEFAULT_SETTINGS, ...(savedSettings || {}) };
  customDb = savedDb || null;
  backups = Array.isArray(savedBackups) ? savedBackups : [];
}

const ready = init();

function getDbMeta() {
  if (customDb && customDb.meta) return customDb.meta;
  return BUILTIN_DB_META;
}

function hostOf(url) {
  if (!url || !/^https?:\/\//i.test(url)) return "";
  return normalizeHostname(url);
}

async function resolveHost(host, force = false) {
  const now = Date.now();
  const cached = dnsCache.get(host);
  if (!force && cached && now - cached.at < DNS_CACHE_TTL_MS) {
    return cached.ips;
  }
  let ips = [];
  try {
    if (browser.dns && typeof browser.dns.resolve === "function") {
      const res = await browser.dns.resolve(host, ["disable_ipv6"]);
      if (res && Array.isArray(res.addresses) && res.addresses.length) {
        ips = res.addresses;
      } else {
        const resAny = await browser.dns.resolve(host);
        ips = Array.isArray(resAny?.addresses) ? resAny.addresses : [];
      }
    }
  } catch {
    ips = [];
  }
  dnsCache.set(host, { ips, at: now });
  return ips;
}

const asnCache = new Map(); // ip -> { cc, asn, org, at }

async function clearBadge(tabId) {
  try {
    await browser.action.setIcon({ tabId, path: { 48: "src/assets/icons/icon-48.png", 96: "src/assets/icons/icon-96.png" } });
    await browser.action.setBadgeText({ tabId, text: "" });
    await browser.action.setTitle({ tabId, title: "J Flag" });
  } catch {
    // Tab may already be closed
  }
}

async function updateBadge(tabId, primary) {
  try {
    if (!primary || !primary.cc || primary.cc === "ZZ") {
      await clearBadge(tabId);
      return;
    }
    const mode = settings.displayMode || "flag";
    const isFlagIso = /^[A-Z]{2}$/.test(primary.cc) && primary.cc !== "ZZ";
    if (mode !== "badge" && isFlagIso) {
      await browser.action.setIcon({
        tabId,
        path: `src/assets/flags/${primary.cc.toLowerCase()}.svg`,
      });
    } else {
      await browser.action.setIcon({
        tabId,
        path: { 48: "src/assets/icons/icon-48.png", 96: "src/assets/icons/icon-96.png" },
      });
    }
    const label = primary.cc === "LOCAL" ? "LAN" : primary.cc;
    await browser.action.setBadgeText({ tabId, text: mode === "badge" ? label : "" });
    if (mode === "badge") {
      await browser.action.setBadgeBackgroundColor({
        tabId,
        color: primary.isPrivate ? "#5b5b66" : "#0d7a52",
      });
    }
    const detail = [label, primary.asn, primary.org].filter(Boolean).join(" · ");
    await browser.action.setTitle({ tabId, title: `J Flag — ${detail}` });
  } catch {
    // Ignore closed tab errors
  }
}

async function enrichAsnLive(ip) {
  if (!ip) return null;
  const cached = asnCache.get(ip);
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) return cached;

  let asn = "";
  let org = "";
  let cc = "";

  try {
    const ripe = await fetch(`https://stat.ripe.net/data/prefix-overview/data.json?resource=${encodeURIComponent(ip)}`);
    if (ripe.ok) {
      const json = await ripe.json();
      const first = json?.data?.asns?.[0];
      if (first?.asn) {
        asn = `AS${first.asn}`;
        org = first.holder || "";
      }
    }
  } catch {
    // Ignore network failures cleanly
  }

  if (!asn || !cc) {
    try {
      const who = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=country_code,connection.asn,connection.org,connection.isp`);
      if (who.ok) {
        const json = await who.json();
        if (!cc && json?.country_code) cc = String(json.country_code).toUpperCase();
        if (!asn && json?.connection?.asn) asn = `AS${json.connection.asn}`;
        if (!org) org = json?.connection?.org || json?.connection?.isp || "";
      }
    } catch {
      // Offline fallback cleanly ignores error
    }
  }

  const out = { cc, asn, org, at: Date.now() };
  asnCache.set(ip, out);
  return out;
}

async function inspectTab(tabId, url, force = false) {
  await ready;
  const host = hostOf(url);
  if (!host) {
    tabResults.delete(tabId);
    await clearBadge(tabId);
    return { host: "", ips: [], primary: null, db: getDbMeta() };
  }

  const ips = await resolveHost(host, force);
  const customV4 = customDb?.v4 || null;
  const lookups = ips.map((ip) => lookupIP(ip, customV4));
  let primary = lookups.find((r) => r.valid && !r.isPrivate) || lookups[0] || null;
  if (primary && !primary.isPrivate && (!primary.asn || primary.cc === "ZZ")) {
    const live = await enrichAsnLive(primary.ip);
    if (live) {
      primary = {
        ...primary,
        cc: primary.cc !== "ZZ" ? primary.cc : live.cc || "ZZ",
        asn: primary.asn || live.asn || "",
        org: primary.org || live.org || "",
      };
    }
  }
  const result = { host, ips, primary, lookups, db: getDbMeta() };
  tabResults.set(tabId, result);
  await updateBadge(tabId, primary);
  return result;
}

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab?.url) {
    inspectTab(tabId, tab.url, false).catch(() => {});
  }
});

browser.tabs.onRemoved.addListener((tabId) => {
  tabResults.delete(tabId);
});

async function saveNewDatabase(parsed, sourceName) {
  if (customDb && customDb.meta) {
    backups = [{ meta: customDb.meta, v4: customDb.v4 }, ...backups].slice(0, 3);
  }
  const meta = {
    source: sourceName,
    version: new Date().toISOString().slice(0, 7),
    v4Count: parsed.v4.length,
    v6Count: parsed.v6Count,
    total: parsed.total,
    updatedAt: Date.now(),
  };
  customDb = { meta, v4: parsed.v4 };
  await kv.set("jflag.customDb", customDb);
  await kv.set("jflag.dbBackups", backups);
  return meta;
}

async function resolveActiveTab(tabId) {
  if (tabId) {
    try {
      const tab = await browser.tabs.get(tabId);
      return { id: tab?.id, url: tab?.url || "" };
    } catch {
      return { id: null, url: "" };
    }
  }
  const [active] = await browser.tabs.query({ active: true, currentWindow: true });
  return { id: active?.id ?? null, url: active?.url || "" };
}

async function handleMessage(type, payload = {}) {
  await ready;
  switch (type) {
    case "settings:get":
      return settings;
    case "settings:set": {
      settings = { ...settings, ...(payload || {}) };
      await kv.set("jflag.settings", settings);
      const { id } = await resolveActiveTab();
      if (id && tabResults.has(id)) {
        await updateBadge(id, tabResults.get(id).primary);
      }
      return settings;
    }
    case "flag:forTab": {
      const { id, url } = await resolveActiveTab(payload.tabId);
      if (!id || !url) return { host: "", ips: [], primary: null, db: getDbMeta() };
      const cached = tabResults.get(id);
      if (cached && cached.host === hostOf(url)) {
        return { ...cached, db: getDbMeta() };
      }
      return inspectTab(id, url, false);
    }
    case "flag:refreshTab": {
      const { id, url } = await resolveActiveTab(payload.tabId);
      if (!id || !url) return { host: "", ips: [], primary: null, db: getDbMeta() };
      return inspectTab(id, url, true);
    }
    case "db:status":
      return {
        meta: getDbMeta(),
        backups: backups.map((b, i) => ({ index: i, meta: b.meta })),
      };
    case "db:importCsv": {
      const parsed = parseDbIpCsv(payload.text);
      if (!parsed.v4.length) return { ok: false, count: 0 };
      const meta = await saveNewDatabase(parsed, payload.filename || "Imported CSV");
      return { ok: true, count: parsed.total, meta };
    }
    case "db:updateDbIp": {
      const now = new Date();
      const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
      const url = `https://download.db-ip.com/free/dbip-country-lite-${ym}.csv.gz`;
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        let text = "";
        if (typeof DecompressionStream === "function" && res.body) {
          const ds = new DecompressionStream("gzip");
          const stream = res.body.pipeThrough(ds);
          text = await new Response(stream).text();
        } else {
          text = await res.text();
        }
        const parsed = parseDbIpCsv(text);
        if (!parsed.v4.length) throw new Error("Empty DB-IP dataset");
        const meta = await saveNewDatabase(parsed, `DB-IP Country Lite (${ym})`);
        return { ok: true, meta };
      } catch (err) {
        return { ok: false, error: err?.message || "Download failed" };
      }
    }
    case "db:restoreBackup": {
      const snap = backups[payload.index];
      if (!snap) return { ok: false };
      customDb = snap;
      backups = backups.filter((_, i) => i !== payload.index);
      await kv.set("jflag.customDb", customDb);
      await kv.set("jflag.dbBackups", backups);
      return { ok: true, meta: getDbMeta() };
    }
    default:
      throw new Error(`Unknown message type: ${type}`);
  }
}

browser.runtime.onMessage.addListener((message) => {
  if (!message || typeof message.type !== "string") return undefined;
  return handleMessage(message.type, message.payload)
    .then((data) => ({ ok: true, data }))
    .catch((err) => ({ ok: false, error: { message: err?.message || String(err) } }));
});
