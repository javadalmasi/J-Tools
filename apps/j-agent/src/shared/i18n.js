/**
 * Bilingual string layer (fa / en) shared by the J Tools family.
 * Each app ships its own dictionary; this module resolves keys,
 * persists the chosen language and applies direction + font.
 *
 * Usage:
 *   import { createI18n } from "../shared/i18n.js";
 *   import { STRINGS } from "./strings.js";
 *   const { t } = createI18n(STRINGS, "fa");
 */

export const LANGS = ["fa", "en"];

const RTL = new Set(["fa"]);

/**
 * @param {{fa: Record<string,string>, en: Record<string,string>}} dict
 * @param {string} defaultLang
 */
export function createI18n(dict, defaultLang = "fa") {
  let lang = localStorage.getItem("jt.lang") || defaultLang;

  function t(key, vars) {
    const table = dict[lang] || dict.fa || {};
    let value = table[key] ?? dict.fa?.[key] ?? key;
    if (vars) {
      for (const [name, replacement] of Object.entries(vars)) {
        value = value.replaceAll(`{${name}}`, String(replacement));
      }
    }
    return value;
  }

  function setLang(next) {
    if (!LANGS.includes(next)) return;
    lang = next;
    try {
      localStorage.setItem("jt.lang", next);
    } catch {
      /* storage may be unavailable in tests */
    }
    applyDocument();
  }

  function currentLang() {
    return lang;
  }

  function isRTL() {
    return RTL.has(lang);
  }

  function applyDocument() {
    const html = document.documentElement;
    html.lang = lang;
    html.dir = isRTL() ? "rtl" : "ltr";
  }

  /** Format digits for the active language (Persian digits in fa). */
  function num(value) {
    const text = String(value);
    if (lang !== "fa") return text;
    return text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
  }

  applyDocument();

  return { t, setLang, currentLang, isRTL, applyDocument, num, LANGS };
}

/** Country display names via Intl (works in both popup and background). */
export function regionName(code, lang = "fa") {
  try {
    if (typeof Intl !== "undefined" && Intl.DisplayNames) {
      return new Intl.DisplayNames([lang, "en"], { type: "region" }).of(code) || code;
    }
  } catch {
    /* fall through */
  }
  return code;
}
