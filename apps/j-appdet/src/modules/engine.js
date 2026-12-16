/**
 * Technology fingerprint engine. Detection is driven entirely by the local
 * JSON database; no code or patterns are fetched at runtime.
 *
 * Signal shape:
 * {
 *   html: string,
 *   scriptUrls: string[],
 *   linkUrls: string[],
 *   meta: {name?:string, property?:string, content:string}[],
 *   cookieNames: string[],
 *   headers: Record<string,string>,
 *   selectors: string,      // space separated class/id tokens
 *   globals: string[],      // window keys collected from the MAIN world
 *   url: string
 * }
 */
import { technologyIconUrl } from "./icons.js";

const TYPE_WEIGHTS = {
  html: 1,
  script: 1.1,
  link: 1,
  meta: 0.9,
  cookie: 0.8,
  header: 0.9,
  selector: 0.7,
  global: 1.05,
  url: 1,
};

/** @param {string} value @param {string} [flags] */
function makeRegex(value, flags) {
  try {
    return new RegExp(value, flags || "i");
  } catch {
    return null;
  }
}

/** Types whose source is several URLs/cookies joined with newlines: the
 *  multiline flag makes ^ / $ anchors work per line. */
const MULTILINE_TYPES = new Set(["script", "link", "cookie"]);

/** @param {any} db */
export function validateTechnologyDB(db) {
  const errors = [];
  if (!db || typeof db !== "object") return { ok: false, errors: ["ساختار دیتابیس معتبر نیست."] };
  if (db.format !== "jt-fingerprints-1") errors.push("فرمت دیتابیس پشتیبانی نمی‌شود.");
  if (!Array.isArray(db.technologies)) errors.push("فهرست فناوری‌ها یافت نشد.");
  const ids = new Set();
  let index = 0;
  for (const tech of db.technologies || []) {
    index++;
    if (!tech.id || !tech.name) errors.push(`رکورد ${index}: id یا name خالی است.`);
    if (ids.has(tech.id)) errors.push(`id تکراری: ${tech.id}`);
    ids.add(tech.id);
    if (!Array.isArray(tech.patterns) || tech.patterns.length === 0) {
      errors.push(`${tech.name || index}: هیچ الگویی تعریف نشده است.`);
    }
    for (const p of tech.patterns || []) {
      if (!TYPE_WEIGHTS[p.type]) errors.push(`${tech.name}: نوع الگوی نامعلوم ${p.type}`);
      const flags = (p.flags || "i") + (MULTILINE_TYPES.has(p.type) ? "m" : "");
      const re = makeRegex(p.value, flags);
      if (!re) errors.push(`${tech.name}: regex نامعتبر ${p.value}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * @param {any} db
 * @param {any} signals
 * @param {{minConfidence?: number}} [options]
 */
export function detectTechnologies(db, signals, options = {}) {
  const min = Number.isFinite(options.minConfidence) ? options.minConfidence : 0;
  if (!db || !Array.isArray(db.technologies)) return { technologies: [], errors: ["دیتابیس فناوری بارگذاری نشده است."] };
  const sig = signals || {};
  const html = String(sig.html || "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
  // Script/link patterns are also matched against the raw HTML: script tags
  // inlined in the markup carry the same URLs (recall win, no extra risk).
  const scriptText = (sig.scriptUrls || []).join("\n") + "\n" + html.slice(0, 200000);
  const linkText = (sig.linkUrls || []).join("\n") + "\n" + html.slice(0, 200000);
  const cookieText = (sig.cookieNames || []).join("\n");
  const selectorText = String(sig.selectors || "");
  const globals = new Set(sig.globals || []);
  const url = String(sig.url || "");
  const headers = sig.headers || {};
  const metaEntries = Array.isArray(sig.meta)
    ? sig.meta
    : sig.meta && typeof sig.meta === "object"
      ? Object.entries(sig.meta).map(([name, content]) => ({ name, content: String(content ?? "") }))
      : [];
  const results = [];
  const errors = [];

  for (const tech of db.technologies) {
    let best = null;
    const methods = [];
    for (const pattern of tech.patterns || []) {
      let matched = false;
      let matchedText = "";
      try {
        switch (pattern.type) {
          case "html": {
            const re = makeRegex(pattern.value, pattern.flags);
            if (re) {
              const m = re.exec(html);
              matched = !!m;
              matchedText = m?.[0] || "";
            }
            break;
          }
          case "script": {
            const re = makeRegex(pattern.value, (pattern.flags || "i") + "m");
            if (re) {
              const m = re.exec(scriptText);
              matched = !!m;
              matchedText = m?.[0] || "";
            }
            break;
          }
          case "link": {
            const re = makeRegex(pattern.value, (pattern.flags || "i") + "m");
            if (re) {
              const m = re.exec(linkText);
              matched = !!m;
              matchedText = m?.[0] || "";
            }
            break;
          }
          case "meta": {
            const re = makeRegex(pattern.value, pattern.flags);
            for (const m of metaEntries) {
              const key = m.property || m.name || "";
              if (pattern.key && !new RegExp(pattern.key, "i").test(key)) continue;
              if (re && re.test(String(m.content || ""))) {
                matched = true;
                matchedText = String(m.content || "");
                break;
              }
            }
            break;
          }
          case "cookie": {
            const re = makeRegex(pattern.value, (pattern.flags || "i") + "m");
            matched = !!re && re.test(cookieText);
            break;
          }
          case "header": {
            const re = makeRegex(pattern.value, pattern.flags);
            const name = pattern.key ? String(pattern.key).toLowerCase() : null;
            for (const [h, v] of Object.entries(headers)) {
              if (name && h.toLowerCase() !== name) continue;
              if (re && re.test(String(v))) {
                matched = true;
                matchedText = String(v);
                break;
              }
            }
            break;
          }
          case "selector": {
            const re = makeRegex(pattern.value, pattern.flags);
            matched = !!re && re.test(selectorText);
            break;
          }
          case "global": {
            matched = globals.has(String(pattern.value));
            break;
          }
          case "url": {
            const re = makeRegex(pattern.value, pattern.flags);
            matched = !!re && re.test(url);
            break;
          }
          default:
            break;
        }
      } catch {
        errors.push(`${tech.name}: خطا در ارزیابی الگو.`);
      }
      if (!matched) continue;
      const confidence = Math.max(0, Math.min(1, Number(pattern.confidence ?? 0.8)));
      const weighted = Math.min(1, confidence * (TYPE_WEIGHTS[pattern.type] || 1));
      methods.push(pattern.type);
      if (!best || weighted > best.confidence) {
        best = { confidence: weighted, method: pattern.type, text: matchedText, pattern };
      }
    }

    if (!best || best.confidence < min) continue;
    let version = null;
    const vp = tech.versionPattern;
    if (vp) {
      try {
        const re = new RegExp(vp.value, vp.flags || "i");
        const source =
          vp.type === "header"
            ? Object.entries(headers)
                .filter(([h]) => !vp.key || h.toLowerCase() === String(vp.key).toLowerCase())
                .map(([, v]) => v)
                .join("\n")
            : vp.type === "script"
              ? scriptText
              : vp.type === "meta"
                ? metaEntries.map((m) => m.content || "").join("\n")
                : html;
        const m = re.exec(source);
        if (m) {
          const raw = m[vp.group ?? 1] || m[0];
          if (raw && /^v?\d+(\.\d+){0,3}/.test(raw)) version = raw.replace(/^v/, "").slice(0, 24);
        }
      } catch {
        version = null;
      }
    }

    results.push({
      id: tech.id,
      name: tech.name,
      categories: tech.categories || ["other"],
      icon: tech.icon || `${tech.id}.svg`,
      cpe: tech.cpe || null,
      color: tech.color || "#5b5b66",
      website: tech.website || "",
      description: tech.description || "",
      confidence: Math.round(best.confidence * 100) / 100,
      confidenceLabel:
        best.confidence >= 0.85 ? "قطعی" : best.confidence >= 0.65 ? "احتمال بالا" : "احتمالی",
      methods: Array.from(new Set(methods)),
      version,
    });
  }

  results.sort((a, b) => b.confidence - a.confidence || a.name.localeCompare(b.name));
  return { technologies: results, errors };
}

/**
 * Merge signals collected in different contexts (content script + background).
 * @param {any} base
 * @param {any} extra
 */
export function mergeSignals(base, extra) {
  const out = { ...(base || {}) };
  for (const [k, v] of Object.entries(extra || {})) {
    if (Array.isArray(v)) out[k] = Array.from(new Set([...(out[k] || []), ...v]));
    else if (v && typeof v === "object") out[k] = { ...(out[k] || {}), ...v };
    else if (v) out[k] = v;
  }
  return out;
}

/**
 * @param {any} tech
 * @returns {string} data URI for a locally generated monogram icon
 */
export function technologyIcon(tech) {
  // v2: prefer bundled brand icons (Simple Icons, CC0) via the icons map;
  // technologies without a brand icon fall back to the monogram tile.
  const url = technologyIconUrl(tech);
  if (url.startsWith("data:")) return url;
  return url;
}
