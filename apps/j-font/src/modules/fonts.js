/**
 * J Font — font rule + registry manager.
 *
 * Per-domain font rules with bundled Persian fonts and user-imported fonts.
 * Custom fonts are stored as data URLs in browser.storage.local so the
 * content script can build an @font-face rule without IndexedDB access.
 */
import { normalizeHostname, validateHost, hostMatchesRule } from "../core/utils/domain.js";
import { uid, nowISO } from "../core/utils/id.js";

export const KEYS = {
  rules: "jf.rules",
  customFonts: "jf.customFonts",
  settings: "jf.settings",
};

export const BUNDLED_FONTS = [
  { id: "vazirmatn", name: "وزیرمتن (Vazirmatn)", family: "Vazirmatn", source: "bundled" },
  { id: "dastkhat", name: "دستخط (Dastkhat)", family: "Dastkhat", source: "bundled" },
  { id: "sahel", name: "سهل (Sahel)", family: "Sahel", source: "system" },
  { id: "shabnam", name: "شبنم (Shabnam)", family: "Shabnam", source: "system" },
  { id: "samim", name: "صمیم (Samim)", family: "Samim", source: "system" },
  { id: "estedad", name: "استعداد (Estedad)", family: "Estedad", source: "system" },
  { id: "iransans", name: "ایران‌سنس (IRANSans)", family: "IRANSans", source: "system" },
  { id: "iranyekan", name: "ایران‌یکان (IRANYekan)", family: "IRANYekan", source: "system" },
  { id: "noto-arabic", name: "Noto Sans Arabic", family: "Noto Sans Arabic", source: "system" },
  { id: "arial", name: "Arial", family: "Arial", source: "system" },
  { id: "tahoma", name: "Tahoma", family: "Tahoma", source: "system" },
  { id: "default", name: "فونت پیش‌فرض سایت", family: "", source: "default" },
];

export const MAX_CUSTOM_FONT_BYTES = 4 * 1024 * 1024;
export const MAX_CUSTOM_FONTS = 10;

/** @param {any} r */
export function validateFontRule(r) {
  if (!r || typeof r !== "object") throw new Error("قانون فونت معتبر نیست.");
  const check = validateHost(r.host);
  if (!check.ok) throw new Error(check.error);
  const weight = Number(r.weight) || 400;
  const size = Number(r.size) || 0;
  const lineHeight = Number(r.lineHeight) || 0;
  return {
    id: r.id || uid("font"),
    host: check.host,
    mode: r.mode === "exact" ? "exact" : "subdomains",
    fontId: String(r.fontId || "vazirmatn"),
    weight: Math.min(900, Math.max(100, Math.round(weight / 100) * 100)),
    size: size >= 10 && size <= 48 ? Math.round(size) : 0,
    lineHeight: lineHeight >= 1 && lineHeight <= 3 ? Math.round(lineHeight * 100) / 100 : 0,
    rtl: !!r.rtl,
    digits: !!r.digits,
    enabled: r.enabled !== false,
    createdAt: r.createdAt || nowISO(),
    updatedAt: r.updatedAt || nowISO(),
  };
}

/**
 * @param {ReturnType<import('../core/storage/kv.js').createKV>} kv
 */
export function createFontManager(kv) {
  async function listFonts() {
    const custom = await kv.get(KEYS.customFonts, []);
    return [...BUNDLED_FONTS, ...(Array.isArray(custom) ? custom : [])];
  }

  async function listCustomFonts() {
    const custom = await kv.get(KEYS.customFonts, []);
    return Array.isArray(custom) ? custom : [];
  }

  async function listRules() {
    const rules = await kv.get(KEYS.rules, []);
    return Array.isArray(rules) ? rules : [];
  }

  async function saveRules(rules) {
    const validated = rules.map(validateFontRule);
    await kv.set(KEYS.rules, validated);
    return validated;
  }

  /** @param {any} input */
  async function addRule(input) {
    const rules = await listRules();
    const host = normalizeHostname(input.host);
    if (rules.some((r) => r.host === host)) {
      throw new Error(`برای دامنه «${host}» قبلاً قانون فونت ثبت شده است.`);
    }
    const rule = validateFontRule({ ...input, host });
    const next = await saveRules([...rules, rule]);
    return next[next.length - 1];
  }

  /** @param {string} id @param {any} patch */
  async function updateRule(id, patch) {
    const rules = await listRules();
    const idx = rules.findIndex((r) => r.id === id);
    if (idx < 0) throw new Error("قانون فونت پیدا نشد.");
    const updated = validateFontRule({ ...rules[idx], ...patch, id, createdAt: rules[idx].createdAt });
    const next = await saveRules(rules.map((r, i) => (i === idx ? updated : r)));
    return next[idx];
  }

  /** @param {string} id */
  async function removeRule(id) {
    const rules = await listRules();
    const next = rules.filter((r) => r.id !== id);
    if (next.length === rules.length) throw new Error("قانون فونت پیدا نشد.");
    await saveRules(next);
    return { ok: true, id };
  }

  /** @param {string} host */
  async function ruleForHost(host) {
    const h = normalizeHostname(host);
    const rules = await listRules();
    const matches = rules.filter((r) => r.enabled && hostMatchesRule(h, r.host, r.mode));
    matches.sort(
      (a, b) => (a.host === h ? -1 : 0) - (b.host === h ? -1 : 0) || b.host.length - a.host.length,
    );
    return matches[0] || null;
  }

  /**
   * @param {{name: string, family: string, dataUrl: string, size: number, type: string}} font
   */
  async function addCustomFont(font) {
    const existing = await listCustomFonts();
    if (existing.length >= MAX_CUSTOM_FONTS) {
      throw new Error(`حداکثر ${MAX_CUSTOM_FONTS} فونت سفارشی قابل افزودن است.`);
    }
    if (!font.dataUrl?.startsWith("data:")) throw new Error("فایل فونت معتبر نیست.");
    if (font.size > MAX_CUSTOM_FONT_BYTES) {
      throw new Error(`حجم فونت باید کمتر از ${Math.round(MAX_CUSTOM_FONT_BYTES / 1024 / 1024)} مگابایت باشد.`);
    }
    if (!/font\/(woff2?|ttf|otf)/.test(font.type || "")) {
      throw new Error("فقط قالب‌های WOFF / WOFF2 / TTF / OTF پذیرفته می‌شوند.");
    }
    const record = {
      id: uid("font"),
      name: String(font.name || "فونت سفارشی").slice(0, 60),
      family: String(font.family || "JF Custom").slice(0, 60),
      dataUrl: font.dataUrl,
      type: font.type || "font/woff2",
      size: font.size,
      source: "custom",
      addedAt: nowISO(),
    };
    const next = [...existing, record];
    await kv.set(KEYS.customFonts, next);
    return record;
  }

  /** @param {string} id */
  async function removeCustomFont(id) {
    const existing = await listCustomFonts();
    const next = existing.filter((f) => f.id !== id);
    if (next.length === existing.length) throw new Error("فونت سفارشی پیدا نشد.");
    // Rules that referenced the deleted font fall back to the site default.
    const rules = await listRules();
    const patched = rules.map((r) => (r.fontId === id ? { ...r, fontId: "default" } : r));
    await kv.set(KEYS.customFonts, next);
    await saveRules(patched);
    return { ok: true };
  }

  /**
   * Build the CSS for a rule.
   * @param {any} rule
   * @param {any[]} fonts
   */
  function buildCSS(rule, fonts) {
    const font = fonts.find((f) => f.id === rule.fontId) || BUNDLED_FONTS[BUNDLED_FONTS.length - 1];
    let family = font.family || "sans-serif";
    let face = "";
    if (font.source === "bundled" && font.family === "Vazirmatn") {
      const base = typeof browser !== "undefined" ? browser.runtime.getURL("src/assets/fonts/") : "assets/fonts/";
      face =
        `@font-face{font-family:"JF Vazirmatn";src:url("${base}Vazirmatn-Regular.woff2") format("woff2");font-weight:400;font-display:swap;}` +
        `@font-face{font-family:"JF Vazirmatn";src:url("${base}Vazirmatn-Medium.woff2") format("woff2");font-weight:500;font-display:swap;}` +
        `@font-face{font-family:"JF Vazirmatn";src:url("${base}Vazirmatn-Bold.woff2") format("woff2");font-weight:700;font-display:swap;}`;
      family = '"JF Vazirmatn"';
    } else if (font.source === "bundled" && font.family === "Dastkhat") {
      const base = typeof browser !== "undefined" ? browser.runtime.getURL("src/assets/fonts/") : "assets/fonts/";
      face =
        `@font-face{font-family:"JF Dastkhat";src:url("${base}Dastkhat-Regular.woff2") format("woff2");font-weight:400;font-display:swap;}` +
        `@font-face{font-family:"JF Dastkhat";src:url("${base}Dastkhat-Medium.woff2") format("woff2");font-weight:500;font-display:swap;}` +
        `@font-face{font-family:"JF Dastkhat";src:url("${base}Dastkhat-Bold.woff2") format("woff2");font-weight:700;font-display:swap;}`;
      family = '"JF Dastkhat"';
    } else if (font.source === "custom") {
      const fmt = font.type === "font/ttf" ? "truetype" : font.type === "font/otf" ? "opentype" : font.type === "font/woff" ? "woff" : "woff2";
      face = `@font-face{font-family:"JF ${font.id}";src:url("${font.dataUrl}") format("${fmt}");font-display:swap;}`;
      family = `"JF ${font.id}"`;
    } else if (font.source === "default") {
      return "";
    }
    const target =
      'html body, html body *:not(i):not(svg):not(use):not(.material-icons):not([class*="icon"]):not([class*="fa-"]):not([class*="glyphicon"])';
    const decl = [];
    decl.push(`font-family:${family}, Vazirmatn, Tahoma, sans-serif !important;`);
    if (rule.weight) decl.push(`font-weight:${rule.weight} !important;`);
    if (rule.size) decl.push(`font-size:${rule.size}px !important;`);
    if (rule.lineHeight) decl.push(`line-height:${rule.lineHeight} !important;`);
    const rtl = rule.rtl ? `html{direction:rtl !important;}` : "";
    return `${face}${target}{${decl.join("")}}${rtl}`;
  }

  return {
    listFonts,
    listCustomFonts,
    listRules,
    addRule,
    updateRule,
    removeRule,
    ruleForHost,
    addCustomFont,
    removeCustomFont,
    buildCSS,
    BUNDLED_FONTS,
  };
}
