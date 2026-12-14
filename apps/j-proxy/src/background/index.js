/**
 * J Proxy Toggle — background service.
 *
 * Toggles the Firefox proxy between a direct connection and a
 * user-configured proxy server (HTTP / HTTPS / SOCKS4 / SOCKS5),
 * mirroring the classic "Proxy Toggle" add-on:
 *  - browser.proxy.onRequest decides per-request, with smart routing:
 *      forced / exempt domain, country, IP-range and ASN rules
 *      (local geo databases; DNS via the browser or the configured
 *      DoH resolver — separate profiles for the direct and proxied
 *      routes, auto-switching with the proxy state)
 *  - webRequest.onAuthRequired supplies proxy credentials (blocking)
 *  - toolbar icon / title / badge reflect the current state
 *  - Ctrl+Shift+Y flips the state without opening the popup
 *  - the popup can display the proxy server's IP location
 */
import { createKV } from "../core/storage/kv.js";
import { nowISO } from "../core/utils/id.js";
import { normalizeHostname } from "../core/utils/domain.js";
import { parseIP, ipToString } from "../core/utils/ip.js";
import { normalizeIPRangeList } from "../core/net/cidr.js";
import { createGeo } from "../core/net/geo.js";
import { dohResolve, providerURL, DNS_PROVIDERS } from "../core/net/doh.js";
import {
  decide,
  matchDomainList,
  mergeDomainList,
  needsDestinationIP,
  requiredGeoKinds,
  isLocalAddress,
  hostIsIPLiteral,
} from "../core/net/engine.js";
import { KEYS, DEFAULT_SETTINGS, DEFAULT_PROXY, DEFAULT_ROUTING, normalizeRouting, normalizeDNS, isSocks } from "../constants.js";

const kv = createKV(browser.storage.local);
const geo = createGeo({});

const PACKAGE_IDS = ["iran-restricted", "china-blocked", "russia-restricted"];

/** @type {typeof DEFAULT_SETTINGS} */ let settings = { ...DEFAULT_SETTINGS };
/** @type {typeof DEFAULT_PROXY} */ let proxy = structuredClone(DEFAULT_PROXY);
/** @type {typeof DEFAULT_ROUTING} */ let routing = structuredClone(DEFAULT_ROUTING);
/** @type {string|null} */ let lastError = null;

/* ------------------------------------------------------------- persistence */

/** Values this background last wrote itself (to skip our own change events). */
const lastWritten = { proxy: null, routing: null };

async function writeProxy() {
  await kv.set(KEYS.proxy, proxy);
  lastWritten.proxy = proxy;
}

async function writeRouting() {
  await kv.set(KEYS.routing, routing);
  lastWritten.routing = routing;
}

async function loadAll({ fresh = false } = {}) {
  // Another context (options/popup) may have written since our kv cache was
  // populated — optionally bypass the cache to read the true storage state.
  if (fresh) {
    kv.invalidate(KEYS.settings);
    kv.invalidate(KEYS.proxy);
    kv.invalidate(KEYS.routing);
  }
  const [storedSettings, storedProxy, storedRouting] = await Promise.all([
    kv.get(KEYS.settings, {}),
    kv.get(KEYS.proxy, {}),
    kv.get(KEYS.routing, null),
  ]);
  settings = { ...DEFAULT_SETTINGS, ...storedSettings, dns: normalizeDNS(storedSettings.dns) };
  proxy = {
    ...DEFAULT_PROXY,
    ...storedProxy,
    bypass: Array.isArray(storedProxy?.bypass) ? storedProxy.bypass : [],
  };
  if (storedRouting === null) {
    // First run of smart routing: migrate the legacy bypass list (v1.0.0
    // exceptions) into the new exempt-domains rules, then keep routing as
    // the single source of truth from here on.
    routing = structuredClone(DEFAULT_ROUTING);
    if (proxy.bypass.length) {
      routing.domains.exempt = [...new Set(proxy.bypass.map((h) => normalizeHostname(h)).filter(Boolean))];
      try {
        await writeRouting();
      } catch {
        /* migration is best-effort; the next change persists it anyway */
      }
    }
  } else {
    routing = normalizeRouting(storedRouting);
  }
  rebuildRuleIndex();
}

async function persistRouting() {
  await writeRouting();
  rebuildRuleIndex();
  invalidateCaches();
}

/* ---------------------------------------------------------- rule index ---- */

/** Parsed CIDR entries + derived flags, rebuilt on every routing change. */
let parsedRules = {
  ipRanges: { force: [], exempt: [] },
};
let rulesNeedIP = false;
let rulesGeoKinds = { country: false, asn: false };

function rebuildRuleIndex() {
  parsedRules = {
    ipRanges: {
      force: normalizeIPRangeList(routing.ipRanges.force).parsed,
      exempt: normalizeIPRangeList(routing.ipRanges.exempt).parsed,
    },
  };
  rulesNeedIP = needsDestinationIP(routing);
  rulesGeoKinds = requiredGeoKinds(routing);
}

/* --------------------------------------------------------------- caches --- */

const DNS_TTL = 10 * 60 * 1000;
const DNS_NEG_TTL = 60 * 1000;
const DECISION_TTL = 5 * 60 * 1000;
const DNS_CACHE_MAX = 4000;
const DECISION_CACHE_MAX = 2000;

/** @type {Map<string, {ip: string|null, at: number}>} */
const dnsCache = new Map();
/** @type {Map<string, {decision: any, geo: any, at: number}>} */
const decisionCache = new Map();

function invalidateCaches() {
  dnsCache.clear();
  decisionCache.clear();
  proxyLocationCache = null;
}

/** Trim the oldest entries of a Map to keep memory bounded. */
function trimCache(cache, max) {
  if (cache.size <= max) return;
  let drop = cache.size - Math.floor(max / 2);
  for (const key of cache.keys()) {
    cache.delete(key);
    if (--drop <= 0) break;
  }
}

/* ------------------------------------------------------------ validation */

/** @param {any} patch @returns {typeof DEFAULT_PROXY} */
function sanitizeProxy(patch) {
  const type = ["http", "https", "socks", "socks4"].includes(patch?.type) ? patch.type : "http";
  const host = String(patch?.host ?? "").trim();
  const port = Number(patch?.port);
  // Credentials are only replaced when a string is actually provided;
  // `undefined` means "keep the stored value" (masked password round-trip).
  const username = typeof patch?.username === "string" ? patch.username : proxy.username;
  const password = typeof patch?.password === "string" ? patch.password : proxy.password;
  const out = {
    enabled: patch?.enabled !== false,
    type,
    host,
    port: Number.isFinite(port) && port >= 1 && port <= 65535 ? Math.floor(port) : 0,
    username,
    password,
    proxyDNS: isSocks(type) ? patch?.proxyDNS === true : false,
    skipLocal: patch?.skipLocal !== false,
    bypass: (Array.isArray(patch?.bypass) ? patch.bypass : proxy.bypass)
      .map((h) => normalizeHostname(String(h || "")))
      .filter(Boolean),
  };
  return out;
}

function isConfigured(config = proxy) {
  return Boolean(config.host) && config.port >= 1 && config.port <= 65535;
}

/* -------------------------------------------------------- bypass matching */

/** Does the host match the exempt-domains rule list (exact or subdomain)? */
function isBypassed(host) {
  return matchDomainList(host, routing.domains.exempt) !== null;
}

/* ------------------------------------------------------------ DNS layer */

/**
 * The DNS resolver currently in effect.
 * - mode "auto" (default): follows the proxy state — proxy on → the
 *   "proxy" profile, off → the "direct" profile.
 * - "direct" / "proxy": that profile is always used.
 * A profile whose provider is "system" means the browser's own DNS.
 * @returns {{mode: "auto"|"direct"|"proxy", profile: {provider: string, customUrl: string}}}
 */
function activeDNS() {
  const dns = settings.dns || DEFAULT_SETTINGS.dns;
  let mode = dns.mode;
  if (mode !== "direct" && mode !== "proxy") mode = (proxy.enabled && isConfigured()) ? "proxy" : "direct";
  const profile = mode === "proxy" ? dns.proxy : dns.direct;
  return { mode, profile: { provider: profile?.provider || "system", customUrl: profile?.customUrl || "" } };
}

/** Cache key per (host + resolver) so switching resolvers re-resolves. */
function dnsKey(host, resolverId) {
  return `${resolverId}::${host}`;
}

/** Resolve the active resolver id ("system" / provider id / custom url). */
function resolverIdOf({ mode, profile }) {
  if (profile.provider === "system") return "system";
  if (profile.provider === "custom") return `custom:${profile.customUrl}`;
  return String(profile.provider);
}

/** DoH endpoint of the active resolver ("" → browser DNS). */
function activeDoHURL() {
  const active = activeDNS();
  return providerURL(active.profile.provider, active.profile.customUrl);
}

/**
 * Resolve a hostname through the active resolver: browser DNS by default,
 * the configured DoH endpoint otherwise (falling back to the browser DNS
 * when the resolver is unreachable). The DoH server's own hostname is
 * always resolved with the browser DNS — resolving it through itself
 * would loop back into the request pipeline.
 * @param {string} host
 * @returns {Promise<string[]>}
 */
async function resolveHost(host) {
  const dohURL = activeDoHURL();
  const rid = resolverIdOf(activeDNS());
  let dohHost = "";
  if (dohURL) {
    try {
      dohHost = new URL(dohURL).hostname;
    } catch {
      dohHost = "";
    }
    if (dohHost && dohHost === normalizeHostname(host)) return resolveViaBrowser(host);
  }
  const key = dnsKey(host, dohURL ? rid : "system");
  const cached = dnsCache.get(key);
  if (cached && Date.now() - cached.at < DNS_TTL) return cached.ips;
  let ips = [];
  if (dohURL) {
    try {
      ips = await dohResolve(host, dohURL);
    } catch {
      ips = [];
    }
    if (!ips.length) {
      // resolver unreachable → fall back to the browser DNS
      ips = await resolveViaBrowser(host);
    }
  } else {
    ips = await resolveViaBrowser(host);
  }
  dnsCache.set(key, { ips, at: Date.now() });
  trimCache(dnsCache, DNS_CACHE_MAX);
  return ips;
}

/** Plain browser DNS → first valid addresses. */
async function resolveViaBrowser(host) {
  if (typeof browser?.dns?.resolve !== "function") return [];
  try {
    const result = await browser.dns.resolve(host);
    return (result?.addresses || []).map(String).filter(Boolean);
  } catch {
    return [];
  }
}

/** Provider label for the popup chip (fa/en). */
function dnsLabelOf(active, lang = "fa") {
  const dns = settings.dns || DEFAULT_SETTINGS.dns;
  const provider = active.profile.provider;
  if (provider === "system") return { name: lang === "en" ? "Browser DNS" : "DNS مرورگر", mode: active.mode };
  const preset = DNS_PROVIDERS.find((p) => p.id === provider);
  return { name: preset ? (lang === "en" ? preset.en : preset.fa) : provider, mode: active.mode };
}

/* ------------------------------------------------------------ proxy logic */

function directiveFor(useProxy) {
  if (!useProxy) return { type: "direct" };
  const directive = { type: proxy.type, host: proxy.host, port: proxy.port };
  if (isSocks(proxy.type) && proxy.proxyDNS) directive.proxyDNS = true;
  return directive;
}

/**
 * Resolve a destination hostname to an IP string (literal or DNS).
 * Only called when IP-based rules (range / country / ASN) are active.
 * DNS goes through the active resolver (browser or configured DoH).
 * @param {string} host
 * @returns {Promise<import("../core/utils/ip.js").ParsedIP|null>}
 */
async function destinationIP(host) {
  const literal = parseIP(String(host).replace(/^\[|\]$/g, ""));
  if (literal) return literal;
  if (typeof browser?.dns?.resolve !== "function" && !activeDoHURL()) return null;

  const key = dnsKey(host, activeDoHURL() ? resolverIdOf(activeDNS()) : "system");
  const cached = dnsCache.get(key);
  const now = Date.now();
  if (cached) {
    const ttl = cached.ip === null ? DNS_NEG_TTL : DNS_TTL;
    if (now - cached.at < ttl) return cached.ip === null ? null : parseIP(cached.ip);
    dnsCache.delete(key);
  }

  const addresses = await resolveHost(host);
  const ip = addresses.find((a) => parseIP(a)) || null;
  dnsCache.set(key, { ip, at: now });
  trimCache(dnsCache, DNS_CACHE_MAX);
  return ip === null ? null : parseIP(ip);
}

/**
 * Country / ASN of a destination IP, loading only the databases the
 * active rules actually need.
 * @param {import("../core/utils/ip.js").ParsedIP} ip
 */
async function geoForIP(ip) {
  let cc = null;
  let asn = null;
  if (rulesGeoKinds.country) {
    try {
      await geo.ensureCountry();
      cc = geo.countryOf(ip);
    } catch {
      cc = null;
    }
  }
  if (rulesGeoKinds.asn) {
    try {
      await geo.ensureASN();
      asn = geo.asnOf(ip);
    } catch {
      asn = null;
    }
  }
  return { cc, asn };
}

/**
 * Full routing decision for a hostname (used by the request listener and
 * by the UI). Cached for a few minutes; the cache is invalidated whenever
 * the proxy config or the rules change.
 * @param {string} host
 * @returns {Promise<{decision: any, geo: {ip: string|null, cc: string|null, country: string|null, asn: number|null, asnName: string|null}}>}
 */
async function decideForHost(host) {
  const target = normalizeHostname(host);
  const now = Date.now();
  if (!target) {
    return {
      decision: { useProxy: false, reason: "invalid-host", matched: "" },
      geo: { ip: null, cc: null, country: null, asn: null, asnName: null },
    };
  }

  const cached = decisionCache.get(target);
  if (cached && now - cached.at < DECISION_TTL) return cached;

  const base = {
    proxyEnabled: proxy.enabled,
    configured: isConfigured(),
    skipLocal: proxy.skipLocal !== false,
    host: target,
    rules: routing,
    parsedRanges: parsedRules.ipRanges,
  };

  // Pass 1 — cheap, no DNS: local network + domain rules.
  let result = decide({ ...base, destinationIP: null, geo: { cc: null, asn: null } });
  let geoInfo = { ip: null, cc: null, country: null, asn: null, asnName: null };

  // Pass 2 — IP-based rules need the destination IP (DNS when not literal).
  if (result.reason === "default" && base.proxyEnabled && base.configured && rulesNeedIP) {
    const ip = await destinationIP(target);
    if (ip) {
      const { cc, asn } = await geoForIP(ip);
      geoInfo = { ip: ipToString(ip), cc, country: null, asn, asnName: null };
      result = decide({ ...base, destinationIP: ip, geo: { cc, asn } });
    }
  }

  const outcome = { decision: result, geo: geoInfo };
  decisionCache.set(target, { ...outcome, at: now });
  trimCache(decisionCache, DECISION_CACHE_MAX);
  return outcome;
}

browser.proxy.onRequest.addListener(
  (requestInfo) => {
    let host = "";
    try {
      host = new URL(requestInfo.url).hostname;
    } catch {
      return { type: "direct" };
    }
    return decideForHost(host)
      .then(({ decision }) => directiveFor(decision.useProxy))
      .catch(() => ({ type: "direct" }));
  },
  { urls: ["<all_urls>"] },
);

browser.proxy.onError.addListener((error) => {
  lastError = error?.message || String(error);
  console.error("[J Proxy Toggle] proxy error:", lastError);
});

/* ----------------------------------------------- proxy credentials (auth) */

const authPending = new Set();

browser.webRequest.onAuthRequired.addListener(
  (details) => {
    if (!details.isProxy) return {};
    if (!proxy.enabled || !proxy.username) return {};
    if (authPending.has(details.requestId)) {
      // Credentials were already offered for this request and rejected.
      authPending.delete(details.requestId);
      return { cancel: true };
    }
    authPending.add(details.requestId);
    return { authCredentials: { username: proxy.username, password: proxy.password } };
  },
  { urls: ["<all_urls>"] },
  ["blocking"],
);

function forgetAuth(requestId) {
  authPending.delete(requestId);
}
browser.webRequest.onCompleted.addListener(forgetAuth, { urls: ["<all_urls>"] });
browser.webRequest.onErrorOccurred.addListener(forgetAuth, { urls: ["<all_urls>"] });

/* -------------------------------------------------------- proxy location */

/** @type {{data: any, at: number}|null} */
let proxyLocationCache = null;
const PROXY_LOCATION_TTL = 5 * 60 * 1000;

/**
 * Where in the world is the proxy server? Resolves its hostname through
 * the active DNS resolver, then looks the IP up in the bundled country +
 * ASN databases.
 * @param {{force?: boolean}} [options]
 */
async function proxyLocation(options = {}) {
  if (!isConfigured()) {
    return { available: false, reason: "not-configured" };
  }
  if (!options.force && proxyLocationCache && Date.now() - proxyLocationCache.at < PROXY_LOCATION_TTL) {
    return proxyLocationCache.data;
  }
  let ip = null;
  const literal = parseIP(String(proxy.host).replace(/^\[|\]$/g, ""));
  if (literal) {
    ip = literal;
  } else {
    const addresses = await resolveHost(proxy.host);
    ip = parseIP(addresses.find((a) => parseIP(a)) || "");
  }
  if (!ip) {
    const data = { available: false, reason: "resolve-failed", host: proxy.host };
    proxyLocationCache = { data, at: Date.now() };
    return data;
  }
  const lookup = await geo.lookup(ipToString(ip));
  const data = { available: true, host: proxy.host, ...lookup };
  proxyLocationCache = { data, at: Date.now() };
  return data;
}

/* -------------------------------------------------------------- toolbar UI */

async function updateToolbar() {
  const on = proxy.enabled && isConfigured();
  const path = on
    ? { 48: "src/assets/icons/icon-on-48.png", 96: "src/assets/icons/icon-on-96.png" }
    : { 48: "src/assets/icons/icon-off-48.png", 96: "src/assets/icons/icon-off-96.png" };
  try {
    await browser.action.setIcon({ path });
    await browser.action.setTitle({
      title: on
        ? "J Proxy Toggle — روشن (پروکسی)"
        : "J Proxy Toggle — خاموش (اتصال مستقیم)",
    });
    const badge = settings.badge && on ? "ON" : "";
    await browser.action.setBadgeText({ text: badge });
    if (badge) {
      await browser.action.setBadgeBackgroundColor({ color: "#1d4ed8" });
      await browser.action.setBadgeTextColor?.({ color: "#ffffff" });
    }
  } catch {
    /* action API may be unavailable during startup */
  }
}

/* --------------------------------------------------------------- commands */

async function setProxyEnabled(enabled, { force = false } = {}) {
  if (enabled && !isConfigured()) {
    const err = new Error("برای روشن‌کردن پروکسی، اول آدرس سرور و پورت را وارد کنید.");
    err.code = "needConfig";
    throw err;
  }
  proxy.enabled = Boolean(enabled);
  if (force) lastError = null;
  await writeProxy();
  invalidateCaches();
  await updateToolbar();
  return publicState();
}

async function toggleProxy() {
  return setProxyEnabled(!(proxy.enabled && isConfigured()));
}

browser.commands?.onCommand.addListener((command) => {
  if (command === "toggle-proxy") {
    toggleProxy().catch((err) => console.error("[J Proxy Toggle]", err));
  }
});

/* ------------------------------------------------------------- packages -- */

async function loadPackage(id) {
  if (!PACKAGE_IDS.includes(id)) {
    throw new Error("چنین بسته‌ای وجود ندارد.");
  }
  const url = browser.runtime.getURL(`src/packages/${id}.json`);
  const res = await fetch(url);
  if (!res.ok) throw new Error("خواندن فایل بسته ناموفق بود.");
  const pkg = await res.json();
  if (!Array.isArray(pkg.domains)) throw new Error("فایل بسته نامعتبر است.");
  return pkg;
}

async function packagesList() {
  const out = [];
  for (const id of PACKAGE_IDS) {
    try {
      const pkg = await loadPackage(id);
      out.push({
        id: pkg.id,
        name: pkg.name,
        nameEn: pkg.nameEn,
        description: pkg.description,
        descriptionEn: pkg.descriptionEn,
        target: pkg.target === "exempt" ? "exempt" : "force",
        count: pkg.domains.length,
        domains: pkg.domains,
        importedAt: routing.imported[pkg.id] || null,
      });
    } catch (err) {
      out.push({ id, error: err?.message || "load failed" });
    }
  }
  return out;
}

async function importPackage(id) {
  const pkg = await loadPackage(id);
  const target = pkg.target === "exempt" ? "exempt" : "force";
  const merge = mergeDomainList(routing.domains[target], pkg.domains);
  routing.domains[target] = merge.list;
  routing.imported[pkg.id] = nowISO();
  await persistRouting();
  return {
    id: pkg.id,
    target,
    added: merge.added.length,
    already: merge.skipped,
    total: routing.domains[target].length,
  };
}

/* ---------------------------------------------------------- state sharing */

function publicState() {
  const active = activeDNS();
  return {
    enabled: proxy.enabled && isConfigured(),
    rawEnabled: proxy.enabled,
    configured: isConfigured(),
    type: proxy.type,
    host: proxy.host,
    port: proxy.port,
    hasAuth: Boolean(proxy.username),
    proxyDNS: isSocks(proxy.type) && proxy.proxyDNS === true,
    skipLocal: proxy.skipLocal !== false,
    bypass: [...routing.domains.exempt],
    lastError,
    settings,
    dns: {
      mode: settings.dns?.mode || "auto",
      activeMode: active.mode,
      provider: active.profile.provider,
      label: dnsLabelOf(active, settings.lang === "en" ? "en" : "fa").name,
    },
    routing: {
      counts: {
        domainsForce: routing.domains.force.length,
        domainsExempt: routing.domains.exempt.length,
        countriesForce: routing.countries.force.length,
        countriesExempt: routing.countries.exempt.length,
        ipForce: routing.ipRanges.force.length,
        ipExempt: routing.ipRanges.exempt.length,
        asnForce: routing.asn.force.length,
        asnExempt: routing.asn.exempt.length,
      },
      hasIPRules: rulesNeedIP,
    },
  };
}

/** Stable serialization used to compare storage snapshots with in-memory state. */
function stable(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Reload state written by another context. If one of our own writes
 * completes while the reload is in flight (lastWritten changes), run one
 * more pass so the final storage content wins.
 */
async function reloadExternal() {
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = { proxy: stable(lastWritten.proxy), routing: stable(lastWritten.routing) };
    await loadAll({ fresh: true });
    const after = { proxy: stable(lastWritten.proxy), routing: stable(lastWritten.routing) };
    if (before.proxy === after.proxy && before.routing === after.routing) return;
  }
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  // Our own writes are already reflected in memory; reacting to their events
  // would race with subsequent in-flight mutations (the event can arrive
  // between a mutation and its persistence). Skip anything identical to the
  // last value this background wrote; reload everything else fresh — those
  // changes come from other contexts (options page, popup).
  const proxyChanged =
    changes[KEYS.proxy] && stable(changes[KEYS.proxy].newValue) !== stable(lastWritten.proxy);
  const routingChanged =
    changes[KEYS.routing] && stable(changes[KEYS.routing].newValue) !== stable(lastWritten.routing);
  if (!proxyChanged && !routingChanged) return;
  reloadExternal()
    .then(() => {
      invalidateCaches();
      updateToolbar();
    })
    .catch(() => {});
});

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
  const done = (promise) => promise.then(ok, fail);

  switch (type) {
    case "proxy:state": {
      return done(
        (async () => {
          const tabs = await browser.tabs.query({ active: true, currentWindow: true }).catch(() => []);
          const tab = tabs[0];
          let siteHost = "";
          let siteBypassed = false;
          let siteLocal = false;
          let siteDecision = null;
          if (tab?.url && /^https?:/i.test(tab.url)) {
            try {
              siteHost = normalizeHostname(new URL(tab.url).hostname);
              siteBypassed = isBypassed(siteHost);
              siteLocal = isLocalAddress(siteHost);
              const outcome = await decideForHost(siteHost);
              siteDecision = outcome.decision;
            } catch {
              /* ignore */
            }
          }
          return { ...publicState(), siteHost, siteBypassed, siteLocal, siteDecision };
        })(),
      );
    }
    case "proxy:toggle": {
      return done(toggleProxy());
    }
    case "proxy:enable": {
      return done(setProxyEnabled(true));
    }
    case "proxy:disable": {
      return done(setProxyEnabled(false));
    }
    case "proxy:set": {
      return done(
        (async () => {
          const next = sanitizeProxy({ ...proxy, ...payload });
          if (next.enabled && !isConfigured(next)) {
            const err = new Error("برای روشن‌کردن پروکسی، اول آدرس سرور و پورت را وارد کنید.");
            err.code = "needConfig";
            throw err;
          }
          if (!isSocks(next.type)) next.proxyDNS = false;
          proxy = next;
          await writeProxy();
          invalidateCaches();
          await updateToolbar();
          return publicState();
        })(),
      );
    }
    case "proxy:location": {
      return done(proxyLocation({ force: payload.force === true }));
    }
    case "proxy:clearError": {
      return done(
        (async () => {
          lastError = null;
          return publicState();
        })(),
      );
    }
    case "routing:get": {
      return done(
        (async () => ({
          routing,
          hasIPRules: rulesNeedIP,
          geoStatus: await geo.status().catch(() => null),
        }))(),
      );
    }
    case "routing:set": {
      return done(
        (async () => {
          const next = normalizeRouting({
            ...structuredClone(routing),
            ...(payload.domains ? { domains: payload.domains } : {}),
            ...(payload.countries ? { countries: payload.countries } : {}),
            ...(payload.ipRanges ? { ipRanges: payload.ipRanges } : {}),
            ...(payload.asn ? { asn: payload.asn } : {}),
            imported: routing.imported,
          });
          routing = next;
          await persistRouting();
          return { routing, hasIPRules: rulesNeedIP };
        })(),
      );
    }
    case "routing:decide": {
      return done(decideForHost(String(payload.host || "")));
    }
    case "geo:countries": {
      return done(geo.countryList());
    }
    case "geo:asnSearch": {
      return done(geo.asnSearch(String(payload.query || "")));
    }
    case "packages:list": {
      return done(packagesList());
    }
    case "packages:import": {
      return done(importPackage(String(payload.id || "")));
    }
    case "settings:get": {
      return Promise.resolve(settings).then(ok, fail);
    }
    case "settings:set": {
      return done(
        (async () => {
          const stored = await kv.get(KEYS.settings, {});
          const next = { ...DEFAULT_SETTINGS, ...stored, ...(payload || {}) };
          next.dns = normalizeDNS({ ...(stored?.dns || {}), ...(payload?.dns || {}) });
          await kv.set(KEYS.settings, next);
          settings = next;
          if (payload?.dns) {
            // resolver (or mode) changed → drop cached answers so the next
            // lookups go through the new resolver
            dnsCache.clear();
            decisionCache.clear();
            proxyLocationCache = null;
          }
          await updateToolbar();
          return next;
        })(),
      );
    }
    case "dns:test": {
      // resolve a probe host through a given profile so the options page can
      // show the user the answer each resolver gives
      return done(
        (async () => {
          const host = String(payload.host || "example.com").trim() || "example.com";
          const provider = String(payload.provider || "system");
          const customUrl = String(payload.customUrl || "").trim();
          const url = providerURL(provider, customUrl);
          if (!url) return { ips: [], via: "system" };
          const ips = await dohResolve(host, url);
          return { ips, via: url };
        })(),
      );
    }
    default:
      return undefined;
  }
});

/* ------------------------------------------------------------------ boot */

(async () => {
  await loadAll();
  await updateToolbar();
})();
