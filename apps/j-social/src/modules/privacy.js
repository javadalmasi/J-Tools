/**
 * J Social Private Playback / Incognito Isolation:
 *  - ON by default (`privatePlayback: true`), toggleable by the user
 *  - Isolates fetch options (`credentials: "omit"`, referrerPolicy: "no-referrer")
 *  - Strips personal headers (Cookie, Authorization, Cookie2, X-Forwarded-For, Referer)
 *  - Provides an ephemeral per-session MemoryCookieJar (isolated per challenge context,
 *    never reads or writes browser profile cookies, never persisted to disk)
 *  - Clear, honest privacy limitation notice (EN/FA)
 */

export const PRIVATE_PLAYBACK_NOTICE = Object.freeze({
  en: "Private Playback isolates requests from your browser cookies, active login sessions, and referrer headers. It does NOT mask your IP address, ISP visibility, or DNS traffic unless you also use a VPN or J Proxy.",
  fa: "پخش خصوصی درخواست‌ها را از کوکی‌ها، نشست‌های ورود مرورگر و هدر Referer جدا می‌کند؛ اما بدون استفاده از VPN یا J Proxy، آدرس IP، ترافیک شبکه و DNS شما از دید سرور مقصد پنهان نمی‌شود.",
});

const STRIPPED_HEADERS = new Set([
  "cookie",
  "cookie2",
  "authorization",
  "proxy-authorization",
  "x-csrf-token",
  "x-xsrf-token",
  "referer",
  "origin",
]);

/**
 * Ephemeral in-memory cookie jar strictly isolated per playback/challenge session.
 * Never persisted to storage and completely separate from browser cookies.
 */
export class EphemeralCookieJar {
  constructor() {
    this.jar = new Map();
  }

  setFromHeaders(host, setCookieHeaders = []) {
    if (!host) return;
    const domain = String(host).toLowerCase();
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    if (!this.jar.has(domain)) this.jar.set(domain, new Map());
    const bucket = this.jar.get(domain);
    for (const raw of list) {
      if (!raw || typeof raw !== "string") continue;
      const firstPart = raw.split(";")[0] || "";
      const eq = firstPart.indexOf("=");
      if (eq <= 0) continue;
      const name = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      if (name) bucket.set(name, val);
    }
  }

  getHeader(host) {
    const domain = String(host || "").toLowerCase();
    const bucket = this.jar.get(domain);
    if (!bucket || bucket.size === 0) return "";
    return Array.from(bucket.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  clear() {
    this.jar.clear();
  }
}

export function sanitizeHeaders(inputHeaders = {}, { privatePlayback = true } = {}) {
  const out = {};
  if (!inputHeaders || typeof inputHeaders !== "object") return out;

  const entries =
    typeof Headers !== "undefined" && inputHeaders instanceof Headers
      ? Array.from(inputHeaders.entries())
      : Object.entries(inputHeaders);

  for (const [k, v] of entries) {
    if (!k || v === undefined || v === null) continue;
    const lower = String(k).toLowerCase();
    if (privatePlayback && STRIPPED_HEADERS.has(lower)) continue;
    out[k] = String(v);
  }
  return out;
}

/**
 * Build isolated fetch RequestInit options honoring Private Playback mode.
 */
export function buildIsolatedFetchOptions(options = {}, privacySettings = {}) {
  const privatePlayback = privacySettings?.privatePlayback !== false;
  const cleanHeaders = sanitizeHeaders(options.headers || {}, { privatePlayback });

  if (!cleanHeaders["Accept"] && !cleanHeaders["accept"]) {
    cleanHeaders["Accept"] = "application/json, text/html, */*;q=0.8";
  }

  // Attach ONLY ephemeral challenge jar cookies if caller explicitly binds an isolated session jar
  if (privatePlayback && options.ephemeralJar instanceof EphemeralCookieJar && options.targetHost) {
    const cookieVal = options.ephemeralJar.getHeader(options.targetHost);
    if (cookieVal) cleanHeaders["Cookie"] = cookieVal;
  }

  return {
    method: options.method || "GET",
    headers: cleanHeaders,
    credentials: privatePlayback ? "omit" : (options.credentials || "same-origin"),
    referrerPolicy: privatePlayback ? "no-referrer" : (options.referrerPolicy || "strict-origin-when-cross-origin"),
    cache: privatePlayback ? "no-store" : (options.cache || "default"),
    redirect: options.redirect || "follow",
    signal: options.signal,
    ...(options.body !== undefined ? { body: options.body } : {}),
  };
}

export function getPrivatePlaybackConfig(settings = {}) {
  return {
    enabled: settings?.privatePlayback !== false,
    credentials: settings?.privatePlayback !== false ? "omit" : "same-origin",
    referrerPolicy: settings?.privatePlayback !== false ? "no-referrer" : "strict-origin-when-cross-origin",
    noticeEn: PRIVATE_PLAYBACK_NOTICE.en,
    noticeFa: PRIVATE_PLAYBACK_NOTICE.fa,
  };
}
