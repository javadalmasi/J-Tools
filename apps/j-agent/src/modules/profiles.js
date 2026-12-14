/**
 * User-Agent profiles for J Agent.
 *
 * Built-in profiles are editable; the user can add custom ones. The strings
 * are not advertised as the latest release of each browser — they exist so
 * the user can pick a plausible, self-consistent UA per domain.
 */
import { KEYS } from "../constants.js";

export const PLATFORMS = ["windows", "macos", "linux", "android", "ios", "custom"];

export const DEFAULT_UA_PROFILES = [
  {
    id: "chrome-windows",
    name: "Chrome — Windows",
    platform: "windows",
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
    builtin: true,
  },
  {
    id: "chrome-macos",
    name: "Chrome — macOS",
    platform: "macos",
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
    builtin: true,
  },
  {
    id: "chrome-linux",
    name: "Chrome — Linux",
    platform: "linux",
    ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
    builtin: true,
  },
  {
    id: "chrome-android",
    name: "Chrome — Android",
    platform: "android",
    ua: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36",
    builtin: true,
  },
  {
    id: "firefox-windows",
    name: "Firefox — Windows",
    platform: "windows",
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0",
    builtin: true,
  },
  {
    id: "safari-macos",
    name: "Safari — macOS",
    platform: "macos",
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
    builtin: true,
  },
  {
    id: "safari-ios",
    name: "Safari — iPhone",
    platform: "ios",
    ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1",
    builtin: true,
  },
  {
    id: "edge-windows",
    name: "Edge — Windows",
    platform: "windows",
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0",
    builtin: true,
  },
];

/** @param {any} p */
export function normalizeProfile(p) {
  if (!p || typeof p !== "object") throw new Error("پروفایل User-Agent معتبر نیست.");
  const ua = String(p.ua || "").trim();
  if (ua.length < 20 || ua.length > 512) throw new Error("رشته User-Agent باید بین ۲۰ تا ۵۱۲ نویسه باشد.");
  if (/[\r\n]/.test(ua)) throw new Error("رشته User-Agent نمی‌تواند شامل خط جدید باشد.");
  if (!/^Mozilla\/5\.0 /.test(ua)) throw new Error("رشته User-Agent باید با «Mozilla/5.0 » شروع شود.");
  return {
    id: String(p.id || `custom_${Date.now()}`),
    name: String(p.name || "پروفایل سفارشی").slice(0, 80),
    platform: PLATFORMS.includes(p.platform) ? p.platform : guessPlatform(ua),
    ua,
    builtin: !!p.builtin,
  };
}

/** Best-effort platform detection from the UA string itself. */
export function guessPlatform(ua) {
  const s = String(ua || "");
  if (/iPhone|iPad|iPod/i.test(s)) return "ios";
  if (/Android/i.test(s)) return "android";
  if (/Windows/i.test(s)) return "windows";
  if (/Macintosh|Mac OS X/i.test(s)) return "macos";
  if (/X11|Linux/i.test(s)) return "linux";
  return "custom";
}

/** navigator.platform value consistent with the UA string. */
export function platformString(platform, ua) {
  switch (platform) {
    case "macos":
      return "MacIntel";
    case "android":
      return "Linux armv8l";
    case "ios":
      return "iPhone";
    case "linux":
      return "Linux x86_64";
    case "windows":
      return "Win32";
    default:
      return guessPlatform(ua) === "macos" ? "MacIntel" : guessPlatform(ua) === "ios" ? "iPhone" : "Win32";
  }
}

/**
 * Seed the profile list once, then preserve user edits/custom entries.
 * @param {ReturnType<import('../../core/storage/kv.js').createKV>} kv
 */
export async function ensureUAProfiles(kv) {
  const existing = await kv.get(KEYS.uaProfiles, null);
  if (Array.isArray(existing) && existing.length > 0) {
    const normalized = existing
      .map((p) => {
        try {
          return normalizeProfile(p);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    if (normalized.length) return normalized;
  }
  const seeded = DEFAULT_UA_PROFILES.map((p) => ({ ...p }));
  await kv.set(KEYS.uaProfiles, seeded);
  return seeded;
}

/**
 * @param {ReturnType<import('../../core/storage/kv.js').createKV>} kv
 * @param {any} profile
 */
export async function saveUAProfile(kv, profile) {
  const normalized = normalizeProfile(profile);
  const list = await ensureUAProfiles(kv);
  const idx = list.findIndex((p) => p.id === normalized.id);
  if (idx >= 0) list[idx] = normalized;
  else list.push(normalized);
  await kv.set(KEYS.uaProfiles, list);
  return list;
}

/**
 * @param {ReturnType<import('../../core/storage/kv.js').createKV>} kv
 * @param {string} id
 */
export async function deleteUAProfile(kv, id) {
  const list = await ensureUAProfiles(kv);
  const target = list.find((p) => p.id === id);
  if (target?.builtin) throw new Error("پروفایل‌های پیش‌فرض قابل حذف نیستند؛ فقط ویرایش می‌شوند.");
  const next = list.filter((p) => p.id !== id);
  await kv.set(KEYS.uaProfiles, next);
  return next;
}

/**
 * Restore a builtin profile to its factory UA string.
 * @param {ReturnType<import('../../core/storage/kv.js').createKV>} kv
 * @param {string} id
 */
export async function resetUAProfile(kv, id) {
  const factory = DEFAULT_UA_PROFILES.find((p) => p.id === id);
  if (!factory) throw new Error("پروفایل پیش‌فرض پیدا نشد.");
  return saveUAProfile(kv, { ...factory });
}
