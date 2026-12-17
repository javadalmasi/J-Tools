/**
 * Full Wappalyzer-compatible Technology Fingerprint Engine.
 * Supports distinct signal channels (url, headers, cookies, meta, scriptSrc, scripts,
 * html, text, css, js nested dot-paths, dom CSS selectors/attributes/properties/text),
 * Wappalyzer pattern tags (;confidence:N, ;version:\1, ternary substitutions),
 * probabilistic confidence combination (1 - prod(1 - c_i)),
 * dependency/exclusion graph resolution (implies, excludes, requires, requiresCategory),
 * and direct normalization/import of official Wappalyzer `technologies.json` databases.
 */
import { technologyIconUrl } from "./icons.js";

const TYPE_WEIGHTS = {
  html: 1,
  script: 1.05,
  scriptSrc: 1.05,
  scripts: 1.0,
  link: 1,
  css: 0.95,
  text: 0.85,
  meta: 0.95,
  cookie: 0.9,
  cookies: 0.9,
  header: 0.95,
  headers: 0.95,
  selector: 0.75,
  dom: 1.0,
  global: 1.05,
  js: 1.05,
  url: 1,
};

/** Official Wappalyzer numeric category IDs -> J App Detector category slugs. */
const WAPPALYZER_CAT_MAP = {
  1: "cms",
  2: "chat",
  3: "cache",
  4: "videoPlayer",
  5: "devTool",
  6: "ecommerce",
  7: "photoGalleries",
  8: "wiki",
  9: "hosting",
  10: "analytics",
  11: "blog",
  12: "jsFramework",
  13: "forum",
  14: "videoPlayer",
  15: "commentSystem",
  16: "captcha",
  17: "fontScript",
  18: "webFramework",
  19: "other",
  20: "richText",
  21: "lms",
  22: "webServer",
  23: "cache",
  24: "richText",
  25: "graphics",
  26: "mobileFramework",
  27: "programmingLanguage",
  28: "other",
  29: "searchEngine",
  30: "email",
  31: "cdn",
  32: "marketing",
  34: "database",
  35: "maps",
  36: "advertising",
  37: "other",
  41: "payment",
  42: "tagManager",
  44: "buildTool",
  46: "auth",
  47: "devTool",
  48: "devTool",
  49: "security",
  50: "dms",
  51: "websiteBuilder",
  52: "chat",
  53: "crm",
  54: "seo",
  56: "abTesting",
  57: "staticSiteGenerator",
  59: "jsLibrary",
  60: "other",
  62: "hosting",
  64: "reverseProxy",
  65: "loadBalancer",
  66: "uiFramework",
  67: "cookieCompliance",
  68: "accessibility",
  69: "auth",
  70: "ssl",
  71: "affiliate",
  74: "abTesting",
  75: "email",
  76: "personalisation",
  78: "marketing",
  87: "seo",
  92: "other",
  94: "other",
  96: "hosting",
  97: "security",
  100: "other",
  110: "pwa",
};

/** @param {string} value @param {string} [flags] */
function makeRegex(value, flags) {
  try {
    return new RegExp(value, flags || "i");
  } catch {
    return null;
  }
}

const MULTILINE_TYPES = new Set(["script", "scriptSrc", "link", "cookie", "cookies"]);

/**
 * Parse a Wappalyzer pattern string supporting `;confidence:50`, `;version:\1`, and `\1?a:b`.
 * @param {string|object} raw
 */
export function parseWappalyzerPattern(raw) {
  if (raw && typeof raw === "object" && "regex" in raw) {
    return raw;
  }
  const str = String(raw ?? "");
  const parts = str.split("\\;");
  const regexStr = parts[0] || "";
  let confidence = 1;
  let versionTemplate = "";

  for (let i = 1; i < parts.length; i++) {
    const tag = parts[i];
    const colon = tag.indexOf(":");
    if (colon < 0) continue;
    const key = tag.slice(0, colon).trim().toLowerCase();
    const val = tag.slice(colon + 1).trim();
    if (key === "confidence") {
      const n = Number(val);
      if (Number.isFinite(n)) confidence = Math.max(0, Math.min(1, n > 1 ? n / 100 : n));
    } else if (key === "version") {
      versionTemplate = val;
    }
  }

  return {
    value: regexStr,
    regex: regexStr,
    confidence,
    versionTemplate,
  };
}

/**
 * Resolve a Wappalyzer version template (`\1`, `\1?yes:no`, etc.) against a RegExp match.
 * @param {string} template
 * @param {RegExpExecArray|null} match
 */
export function resolveVersionTemplate(template, match) {
  if (!template || !match) return "";
  let out = String(template);
  // Handle ternary \1?trueVal:falseVal
  out = out.replace(/\\(\d)\?([^:]*):([^\s]*)/g, (_all, idxStr, yesVal, noVal) => {
    const idx = Number(idxStr);
    return match[idx] ? yesVal : noVal;
  });
  // Handle direct group references \1, \2, ...
  out = out.replace(/\\(\d)/g, (_all, idxStr) => {
    const idx = Number(idxStr);
    return match[idx] ? String(match[idx]) : "";
  });
  const cleaned = out.trim().replace(/^v(?=\d)/i, "");
  return cleaned && /\d/.test(cleaned) ? cleaned.slice(0, 32) : "";
}

/**
 * Extract clean script URLs, inline script bodies, link hrefs, and CSS blocks from HTML
 * without leaking body prose into URL channels.
 * @param {string} html
 */
export function extractHtmlChannels(html) {
  const srcHtml = String(html || "");
  const scriptUrls = [];
  const inlineScripts = [];
  const linkUrls = [];
  const cssBlocks = [];

  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(srcHtml)) !== null) {
    const attrs = m[1] || "";
    const body = m[2] || "";
    const srcMatch = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (srcMatch?.[1]) scriptUrls.push(srcMatch[1]);
    if (body && body.trim()) inlineScripts.push(body.slice(0, 50000));
    if (scriptUrls.length > 500 && inlineScripts.length > 200) break;
  }

  const linkRe = /<link\b([^>]*)>/gi;
  while ((m = linkRe.exec(srcHtml)) !== null) {
    const attrs = m[1] || "";
    const hrefMatch = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (hrefMatch?.[1]) linkUrls.push(hrefMatch[1]);
    if (linkUrls.length > 500) break;
  }

  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  while ((m = styleRe.exec(srcHtml)) !== null) {
    if (m[1]?.trim()) cssBlocks.push(m[1].slice(0, 30000));
    if (cssBlocks.length > 80) break;
  }

  const metaTags = [];
  const metaRe = /<meta\b([^>]*)>/gi;
  while ((m = metaRe.exec(srcHtml)) !== null) {
    const attrs = m[1] || "";
    const contentMatch = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(attrs);
    if (!contentMatch) continue;
    const nameMatch = /\bname\s*=\s*["']([^"']*)["']/i.exec(attrs);
    const propMatch = /\bproperty\s*=\s*["']([^"']*)["']/i.exec(attrs);
    if (nameMatch?.[1] || propMatch?.[1]) {
      metaTags.push({
        name: nameMatch?.[1] || "",
        property: propMatch?.[1] || "",
        content: contentMatch[1],
      });
    }
    if (metaTags.length > 200) break;
  }

  return { scriptUrls, inlineScripts, linkUrls, cssBlocks, metaTags };
}

/**
 * Convert an official Wappalyzer `{ technologies: { ... }, categories: { ... } }` object
 * OR an existing `jt-fingerprints-1` object into a normalized `jt-fingerprints-1` DB.
 * @param {any} rawDb
 */
export function normalizeTechnologyDB(rawDb) {
  if (!rawDb || typeof rawDb !== "object") {
    return { format: "jt-fingerprints-1", version: 1, technologies: [] };
  }

  // Already in jt-fingerprints-1 array format
  if (rawDb.format === "jt-fingerprints-1" && Array.isArray(rawDb.technologies)) {
    return rawDb;
  }

  // Official Wappalyzer `technologies` map format
  const rawMap =
    rawDb.technologies && typeof rawDb.technologies === "object" && !Array.isArray(rawDb.technologies)
      ? rawDb.technologies
      : !Array.isArray(rawDb) && !rawDb.technologies
        ? rawDb
        : null;

  if (!rawMap) {
    return { format: "jt-fingerprints-1", version: 1, technologies: [] };
  }

  const technologies = [];
  const toArray = (v) => (Array.isArray(v) ? v : v !== undefined && v !== null ? [v] : []);

  for (const [name, spec] of Object.entries(rawMap)) {
    if (!spec || typeof spec !== "object") continue;
    const id = String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    if (!id) continue;

    const cats = toArray(spec.cats).map((c) => WAPPALYZER_CAT_MAP[Number(c)] || "other");
    const patterns = [];

    const addTypedList = (type, list, extra = {}) => {
      for (const rawPat of toArray(list)) {
        const parsed = parseWappalyzerPattern(rawPat);
        patterns.push({
          type,
          value: parsed.regex || "^$",
          confidence: parsed.confidence,
          versionTemplate: parsed.versionTemplate || undefined,
          ...extra,
        });
      }
    };

    const addKeyedMap = (type, obj) => {
      if (!obj || typeof obj !== "object") return;
      for (const [key, val] of Object.entries(obj)) {
        for (const rawPat of toArray(val)) {
          const parsed = parseWappalyzerPattern(rawPat);
          patterns.push({
            type,
            key,
            value: parsed.regex || ".*",
            confidence: parsed.confidence,
            versionTemplate: parsed.versionTemplate || undefined,
          });
        }
      }
    };

    addTypedList("url", spec.url);
    addTypedList("html", spec.html);
    addTypedList("text", spec.text);
    addTypedList("css", spec.css);
    addTypedList("scriptSrc", spec.scriptSrc);
    addTypedList("scripts", spec.scripts);
    addKeyedMap("header", spec.headers);
    addKeyedMap("cookie", spec.cookies);
    addKeyedMap("meta", spec.meta);
    addKeyedMap("js", spec.js);

    if (spec.dom) {
      if (typeof spec.dom === "string" || Array.isArray(spec.dom)) {
        for (const sel of toArray(spec.dom)) {
          patterns.push({ type: "dom", selector: String(sel), exists: "", value: ".*", confidence: 1 });
        }
      } else if (typeof spec.dom === "object") {
        for (const [selector, rule] of Object.entries(spec.dom)) {
          patterns.push({
            type: "dom",
            selector,
            rule: typeof rule === "object" ? rule : { exists: "" },
            value: ".*",
            confidence: 1,
          });
        }
      }
    }

    let cpe = null;
    if (typeof spec.cpe === "string" && spec.cpe.startsWith("cpe:")) {
      const segs = spec.cpe.split(":");
      if (segs.length >= 5) cpe = { vendor: segs[3], product: segs[4] };
    } else if (spec.cpe && typeof spec.cpe === "object") {
      cpe = spec.cpe;
    }

    technologies.push({
      id,
      name,
      categories: cats.length ? Array.from(new Set(cats)) : ["other"],
      icon: spec.icon || `${id.replace(/-/g, "")}.svg`,
      cpe,
      website: spec.website || "",
      description: spec.description || "",
      implies: toArray(spec.implies).map(String),
      excludes: toArray(spec.excludes).map(String),
      requires: toArray(spec.requires).map(String),
      requiresCategory: toArray(spec.requiresCategory).map((c) => WAPPALYZER_CAT_MAP[Number(c)] || String(c)),
      patterns,
    });
  }

  return {
    format: "jt-fingerprints-1",
    version: 2,
    technologies,
  };
}

/** @param {any} db */
export function validateTechnologyDB(rawDb) {
  const errors = [];
  if (!rawDb || typeof rawDb !== "object") return { ok: false, errors: ["Invalid database object."] };

  // Accept official Wappalyzer `technologies` map format seamlessly
  const db =
    rawDb.format === "jt-fingerprints-1" && Array.isArray(rawDb.technologies)
      ? rawDb
      : normalizeTechnologyDB(rawDb);

  if (db.format !== "jt-fingerprints-1") errors.push("Unsupported fingerprint database format.");
  if (!Array.isArray(db.technologies) || db.technologies.length === 0) {
    errors.push("No technologies found in database.");
  }

  const ids = new Set();
  let index = 0;
  for (const tech of db.technologies || []) {
    index++;
    if (!tech.id || !tech.name) errors.push(`Record ${index}: missing id or name.`);
    if (ids.has(tech.id)) errors.push(`Duplicate id: ${tech.id}`);
    ids.add(tech.id);
    if ((!Array.isArray(tech.patterns) || tech.patterns.length === 0) && !(tech.js || tech.dom)) {
      errors.push(`${tech.name || index}: no patterns defined.`);
    }
    for (const p of tech.patterns || []) {
      if (!TYPE_WEIGHTS[p.type]) errors.push(`${tech.name}: unknown pattern type ${p.type}`);
      if (p.type === "dom" || p.type === "js" || p.type === "global") continue;
      const flags = (p.flags || "i") + (MULTILINE_TYPES.has(p.type) ? "m" : "");
      const parsed = parseWappalyzerPattern(p.value);
      const re = makeRegex(parsed.regex, flags);
      if (!re) errors.push(`${tech.name}: invalid regex ${p.value}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Evaluate a Wappalyzer DOM rule object against collected DOM probe results for a selector.
 */
function evaluateDomMatch(pattern, domResults) {
  if (!domResults || typeof domResults !== "object") return { matched: false, version: "" };
  const selector = pattern.selector || pattern.key || pattern.value;
  if (!selector) return { matched: false, version: "" };
  const hit = domResults[selector];
  if (!hit || (hit !== true && !hit.matched && !hit.exists)) return { matched: false, version: "" };

  const rule = pattern.rule || {};
  // Simple existence check
  if (!rule.text && !rule.attributes && !rule.properties) {
    return { matched: true, version: "" };
  }

  if (rule.text) {
    const parsed = parseWappalyzerPattern(rule.text);
    const re = makeRegex(parsed.regex || ".*", "i");
    const samples = Array.isArray(hit.texts) ? hit.texts : [hit.text || ""];
    for (const sample of samples) {
      const m = re?.exec(String(sample));
      if (m) {
        return { matched: true, version: resolveVersionTemplate(parsed.versionTemplate, m), confidence: parsed.confidence };
      }
    }
    return { matched: false, version: "" };
  }

  if (rule.attributes && typeof rule.attributes === "object") {
    const attrs = hit.attributes || {};
    for (const [attrName, patStr] of Object.entries(rule.attributes)) {
      const val = attrs[attrName];
      if (val === undefined || val === null) return { matched: false, version: "" };
      const parsed = parseWappalyzerPattern(patStr);
      const re = makeRegex(parsed.regex || ".*", "i");
      const m = re?.exec(String(val));
      if (!m) return { matched: false, version: "" };
      const ver = resolveVersionTemplate(parsed.versionTemplate, m);
      if (ver) return { matched: true, version: ver, confidence: parsed.confidence };
    }
    return { matched: true, version: "" };
  }

  if (rule.properties && typeof rule.properties === "object") {
    const props = hit.properties || {};
    for (const [propName, patStr] of Object.entries(rule.properties)) {
      const val = props[propName];
      if (val === undefined || val === null) return { matched: false, version: "" };
      const parsed = parseWappalyzerPattern(patStr);
      const re = makeRegex(parsed.regex || ".*", "i");
      const m = re?.exec(String(val));
      if (!m) return { matched: false, version: "" };
      const ver = resolveVersionTemplate(parsed.versionTemplate, m);
      if (ver) return { matched: true, version: ver, confidence: parsed.confidence };
    }
    return { matched: true, version: "" };
  }

  return { matched: true, version: "" };
}

/**
 * Collect all `js` dot-paths and `dom` selectors referenced by the active DB
 * so background script can probe them directly in the page's MAIN / ISOLATED worlds.
 * @param {any} rawDb
 */
export function extractProbePlan(rawDb) {
  const db = normalizeTechnologyDB(rawDb);
  const jsPaths = new Set();
  const domSelectors = new Map();

  for (const tech of db.technologies || []) {
    if (tech.js && typeof tech.js === "object") {
      for (const path of Object.keys(tech.js)) jsPaths.add(path);
    }
    if (tech.dom && typeof tech.dom === "object" && !Array.isArray(tech.dom)) {
      for (const [sel, rule] of Object.entries(tech.dom)) {
        domSelectors.set(sel, rule);
      }
    }
    for (const p of tech.patterns || []) {
      if ((p.type === "js" || p.type === "global") && (p.key || p.value)) {
        jsPaths.add(String(p.key || p.value));
      }
      if (p.type === "dom" && (p.selector || p.key)) {
        const sel = String(p.selector || p.key);
        const existing = domSelectors.get(sel) || {};
        domSelectors.set(sel, { ...existing, ...(p.rule || {}) });
      }
    }
  }

  return {
    jsPaths: Array.from(jsPaths),
    domQueries: Array.from(domSelectors.entries()).map(([selector, rule]) => ({ selector, rule })),
  };
}

/**
 * Full Wappalyzer detection pipeline.
 * @param {any} rawDb
 * @param {any} signals
 * @param {{minConfidence?: number}} [options]
 */
export function detectTechnologies(rawDb, signals, options = {}) {
  const min = Number.isFinite(options.minConfidence) ? options.minConfidence : 0;
  const db = normalizeTechnologyDB(rawDb);
  if (!db || !Array.isArray(db.technologies) || db.technologies.length === 0) {
    return { technologies: [], errors: ["Technology database is not loaded."] };
  }

  const sig = signals || {};
  const rawHtml = String(sig.html || "");
  const html = rawHtml.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
  const extracted = extractHtmlChannels(rawHtml);

  // STRICT channel isolation: script URLs NEVER mix in prose HTML
  const scriptUrls = Array.from(new Set([...(sig.scriptUrls || []), ...extracted.scriptUrls]));
  const scriptUrlText = scriptUrls.join("\n");
  const inlineScriptsText = Array.from(new Set([...(sig.inlineScripts || []), ...extracted.inlineScripts])).join("\n");
  const linkUrls = Array.from(new Set([...(sig.linkUrls || []), ...extracted.linkUrls]));
  const linkUrlText = linkUrls.join("\n");
  const cssText = [String(sig.css || ""), ...extracted.cssBlocks].filter(Boolean).join("\n");
  const visibleText = String(sig.text || "");

  // Normalize cookies: supports both `sig.cookies` map `{ name: value }` and legacy `sig.cookieNames` array
  const cookieMap = new Map();
  if (sig.cookies && typeof sig.cookies === "object") {
    for (const [k, v] of Object.entries(sig.cookies)) {
      cookieMap.set(String(k), String(v ?? ""));
    }
  }
  for (const name of sig.cookieNames || []) {
    const clean = String(name || "").trim();
    if (clean && !cookieMap.has(clean)) cookieMap.set(clean, "");
  }
  const cookieNameText = Array.from(cookieMap.keys()).join("\n");

  const selectorText = String(sig.selectors || "");
  const globals = new Set(sig.globals || []);
  const jsMap = sig.js && typeof sig.js === "object" ? sig.js : {};
  const domResults = sig.dom && typeof sig.dom === "object" ? sig.dom : {};
  const url = String(sig.url || "");
  const headers = sig.headers || {};
  const baseMeta = Array.isArray(sig.meta)
    ? sig.meta
    : sig.meta && typeof sig.meta === "object"
      ? Object.entries(sig.meta).map(([name, content]) => ({ name, content: String(content ?? "") }))
      : [];
  const seenMeta = new Set(baseMeta.map((m) => `${(m.property || m.name || "").toLowerCase()}:${m.content}`));
  const metaEntries = [...baseMeta];
  for (const hm of extracted.metaTags || []) {
    const key = `${(hm.property || hm.name || "").toLowerCase()}:${hm.content}`;
    if (!seenMeta.has(key)) {
      metaEntries.push(hm);
      seenMeta.add(key);
    }
  }

  const techById = new Map();
  const techByNameLower = new Map();
  for (const t of db.technologies) {
    techById.set(t.id, t);
    techByNameLower.set(String(t.name).toLowerCase(), t);
  }

  /** @type {Map<string, {tech: any, confidences: number[], methods: Set<string>, version: string|null, impliedOnly: boolean}>} */
  const matchedMap = new Map();
  const errors = [];

  for (const tech of db.technologies) {
    const confidences = [];
    const methods = new Set();
    let detectedVersion = null;

    // Combine explicit patterns + optional Wappalyzer native `js` / `dom` maps on the record
    const allPatterns = [...(tech.patterns || [])];
    if (tech.js && typeof tech.js === "object") {
      for (const [dotPath, valSpec] of Object.entries(tech.js)) {
        allPatterns.push({ type: "js", key: dotPath, value: String(valSpec ?? "") });
      }
    }
    if (tech.dom && typeof tech.dom === "object" && !Array.isArray(tech.dom)) {
      for (const [selector, rule] of Object.entries(tech.dom)) {
        allPatterns.push({ type: "dom", selector, rule: typeof rule === "object" ? rule : { exists: "" }, value: ".*" });
      }
    }

    for (const pattern of allPatterns) {
      let matched = false;
      let matchObj = null;
      let patternConf = Number.isFinite(Number(pattern.confidence)) ? Number(pattern.confidence) : 1;
      let versionCandidate = "";

      try {
        const parsed = parseWappalyzerPattern(pattern.value);
        const effectiveVersionTemplate = pattern.versionTemplate || parsed.versionTemplate || "";
        if (parsed.confidence < 1 && pattern.confidence === undefined) {
          patternConf = parsed.confidence;
        }
        const regexPattern = parsed.regex;

        switch (pattern.type) {
          case "html": {
            const re = makeRegex(regexPattern, pattern.flags);
            if (re) {
              matchObj = re.exec(html);
              matched = !!matchObj;
            }
            break;
          }
          case "text": {
            const re = makeRegex(regexPattern, pattern.flags);
            if (re && visibleText) {
              matchObj = re.exec(visibleText);
              matched = !!matchObj;
            }
            break;
          }
          case "script":
          case "scriptSrc": {
            const re = makeRegex(regexPattern, (pattern.flags || "i") + "m");
            if (re && scriptUrlText) {
              matchObj = re.exec(scriptUrlText);
              matched = !!matchObj;
            }
            break;
          }
          case "scripts": {
            const re = makeRegex(regexPattern, pattern.flags);
            if (re && inlineScriptsText) {
              matchObj = re.exec(inlineScriptsText);
              matched = !!matchObj;
            }
            break;
          }
          case "link": {
            const re = makeRegex(regexPattern, (pattern.flags || "i") + "m");
            if (re && linkUrlText) {
              matchObj = re.exec(linkUrlText);
              matched = !!matchObj;
            }
            break;
          }
          case "css": {
            const re = makeRegex(regexPattern, pattern.flags);
            if (re && cssText) {
              matchObj = re.exec(cssText);
              matched = !!matchObj;
            }
            break;
          }
          case "meta": {
            const re = makeRegex(regexPattern || ".*", pattern.flags);
            const keyRe = pattern.key ? makeRegex(`^${pattern.key}$`, "i") : null;
            for (const m of metaEntries) {
              const key = m.property || m.name || "";
              if (keyRe && !keyRe.test(key)) continue;
              const val = String(m.content || "");
              const hit = re?.exec(val);
              if (hit) {
                matched = true;
                matchObj = hit;
                break;
              }
            }
            break;
          }
          case "cookie":
          case "cookies": {
            if (pattern.key) {
              const keyRe = makeRegex(`^${pattern.key}$`, "i");
              const valRe = regexPattern ? makeRegex(regexPattern, pattern.flags) : null;
              for (const [ck, cv] of cookieMap.entries()) {
                if (!keyRe || keyRe.test(ck)) {
                  if (!valRe) {
                    matched = true;
                    break;
                  }
                  const hit = valRe.exec(cv);
                  if (hit) {
                    matched = true;
                    matchObj = hit;
                    break;
                  }
                }
              }
            } else {
              const re = makeRegex(regexPattern, (pattern.flags || "i") + "m");
              if (re && cookieNameText) {
                matchObj = re.exec(cookieNameText);
                matched = !!matchObj;
              }
            }
            break;
          }
          case "header":
          case "headers": {
            const re = makeRegex(regexPattern || ".*", pattern.flags);
            const name = pattern.key ? String(pattern.key).toLowerCase() : null;
            for (const [h, v] of Object.entries(headers)) {
              if (name && h.toLowerCase() !== name) continue;
              const rawVal = Array.isArray(v) ? v.join("\n") : String(v);
              const hit = re?.exec(rawVal);
              if (hit) {
                matched = true;
                matchObj = hit;
                break;
              }
            }
            break;
          }
          case "selector": {
            const re = makeRegex(regexPattern, pattern.flags);
            matched = !!re && re.test(selectorText);
            break;
          }
          case "dom": {
            const dHit = evaluateDomMatch(pattern, domResults);
            if (dHit.matched) {
              matched = true;
              if (dHit.version) versionCandidate = dHit.version;
              if (Number.isFinite(dHit.confidence)) patternConf = dHit.confidence;
            }
            break;
          }
          case "global": {
            const dotPath = String(pattern.value || "");
            if (dotPath in jsMap && jsMap[dotPath] !== undefined && jsMap[dotPath] !== null && jsMap[dotPath] !== false) {
              matched = true;
            } else if (globals.has(dotPath)) {
              matched = true;
            }
            break;
          }
          case "js": {
            const dotPath = String(pattern.key || pattern.value || "");
            if (dotPath in jsMap && jsMap[dotPath] !== undefined && jsMap[dotPath] !== null && jsMap[dotPath] !== false) {
              const propVal = jsMap[dotPath];
              if (!regexPattern) {
                matched = true;
              } else {
                const re = makeRegex(regexPattern, pattern.flags);
                const hit = re?.exec(String(propVal));
                if (hit) {
                  matched = true;
                  matchObj = hit;
                }
              }
            } else if (!regexPattern && !dotPath.includes(".") && globals.has(dotPath)) {
              matched = true;
            }
            break;
          }
          case "url": {
            const re = makeRegex(regexPattern, pattern.flags);
            if (re) {
              matchObj = re.exec(url);
              matched = !!matchObj;
            }
            break;
          }
          default:
            break;
        }

        if (matched && effectiveVersionTemplate && matchObj) {
          versionCandidate = resolveVersionTemplate(effectiveVersionTemplate, matchObj);
        }
      } catch {
        errors.push(`${tech.name}: pattern evaluation failed.`);
      }

      if (!matched) continue;
      const weighted = Math.max(0.05, Math.min(1, patternConf * (TYPE_WEIGHTS[pattern.type] || 1)));
      confidences.push(weighted);
      methods.add(pattern.type);
      if (versionCandidate && (!detectedVersion || versionCandidate.length > detectedVersion.length)) {
        detectedVersion = versionCandidate;
      }
    }

    if (confidences.length === 0) continue;

    // Probabilistic Wappalyzer confidence combination: 1 - product(1 - c_i)
    const combinedConfidence = Math.min(
      1,
      1 - confidences.reduce((acc, c) => acc * (1 - c), 1),
    );
    if (combinedConfidence < min) continue;

    // Explicit versionPattern extraction (legacy + rich metadata)
    const vp = tech.versionPattern;
    if (vp && !detectedVersion) {
      try {
        const re = new RegExp(vp.value, vp.flags || "i");
        const source =
          vp.type === "header"
            ? Object.entries(headers)
                .filter(([h]) => !vp.key || h.toLowerCase() === String(vp.key).toLowerCase())
                .map(([, v]) => (Array.isArray(v) ? v.join("\n") : v))
                .join("\n")
            : vp.type === "script" || vp.type === "scriptSrc"
              ? scriptUrlText
              : vp.type === "meta"
                ? metaEntries.map((m) => m.content || "").join("\n")
                : vp.type === "js" && vp.key
                  ? String(jsMap[vp.key] ?? "")
                  : html;
        const m = re.exec(source);
        if (m) {
          const raw = m[vp.group ?? 1] || m[0];
          if (raw && /^v?\d+(\.\d+){0,3}/.test(raw)) detectedVersion = raw.replace(/^v/, "").slice(0, 24);
        }
      } catch {
        // Ignore bad version regex
      }
    }

    matchedMap.set(tech.id, {
      tech,
      confidences,
      combinedConfidence,
      methods,
      version: detectedVersion,
      impliedOnly: false,
    });
  }

  // 1) Resolve `requires` and `requiresCategory` (iterate until stable so chains resolve accurately)
  let pruned = true;
  let pruneGuard = 0;
  while (pruned && pruneGuard < 10) {
    pruned = false;
    pruneGuard++;
    const activeCategories = new Set();
    for (const entry of matchedMap.values()) {
      for (const c of entry.tech.categories || []) activeCategories.add(c);
    }
    for (const [id, entry] of Array.from(matchedMap.entries())) {
      const reqs = entry.tech.requires || [];
      if (reqs.length) {
        const hasAllReqs = reqs.some((reqName) => {
          const reqTech = techById.get(reqName.toLowerCase()) || techByNameLower.get(reqName.toLowerCase());
          return reqTech ? matchedMap.has(reqTech.id) : false;
        });
        if (!hasAllReqs) {
          matchedMap.delete(id);
          pruned = true;
          continue;
        }
      }
      const reqCats = entry.tech.requiresCategory || [];
      if (reqCats.length && !reqCats.some((cat) => activeCategories.has(cat))) {
        matchedMap.delete(id);
        pruned = true;
      }
    }
  }

  // 2) Propagate `implies` transitively (up to depth 6)
  let addedImplied = true;
  let implyGuard = 0;
  while (addedImplied && implyGuard < 6) {
    addedImplied = false;
    implyGuard++;
    for (const entry of Array.from(matchedMap.values())) {
      for (const impSpec of entry.tech.implies || []) {
        const parsedImp = parseWappalyzerPattern(impSpec);
        const targetName = String(parsedImp.regex || "").trim().toLowerCase();
        const targetTech = techById.get(targetName) || techByNameLower.get(targetName);
        if (!targetTech) continue;
        const impConf = Math.max(0.3, Math.min(1, entry.combinedConfidence * parsedImp.confidence));
        if (impConf < min) continue;
        if (!matchedMap.has(targetTech.id)) {
          matchedMap.set(targetTech.id, {
            tech: targetTech,
            confidences: [impConf],
            combinedConfidence: impConf,
            methods: new Set(["implies"]),
            version: null,
            impliedOnly: true,
          });
          addedImplied = true;
        } else {
          const cur = matchedMap.get(targetTech.id);
          cur.methods.add("implies");
        }
      }
    }
  }

  // 3) Resolve `excludes` conflicts (higher confidence technology removes excluded lower-confidence ones)
  const sortedEntries = Array.from(matchedMap.values()).sort(
    (a, b) => b.combinedConfidence - a.combinedConfidence,
  );
  for (const entry of sortedEntries) {
    if (!matchedMap.has(entry.tech.id)) continue;
    for (const excSpec of entry.tech.excludes || []) {
      const excKey = String(excSpec || "").split("\\;")[0].trim().toLowerCase();
      const target = techById.get(excKey) || techByNameLower.get(excKey);
      if (target && target.id !== entry.tech.id && matchedMap.has(target.id)) {
        const targetEntry = matchedMap.get(target.id);
        if (entry.combinedConfidence >= targetEntry.combinedConfidence) {
          matchedMap.delete(target.id);
        }
      }
    }
  }

  const results = Array.from(matchedMap.values()).map((entry) => {
    const { tech, combinedConfidence, methods, version } = entry;
    const rounded = Math.round(combinedConfidence * 100) / 100;
    return {
      id: tech.id,
      name: tech.name,
      categories: tech.categories || ["other"],
      icon: tech.icon || `${tech.id}.svg`,
      cpe: tech.cpe || null,
      color: tech.color || "#5b5b66",
      website: tech.website || "",
      description: tech.description || "",
      confidence: rounded,
      confidencePercent: Math.round(rounded * 100),
      confidenceLabel:
        rounded >= 0.85 ? "Certain" : rounded >= 0.65 ? "High" : "Possible",
      methods: Array.from(methods),
      version,
    };
  });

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
 * @returns {string} SVG URL or monogram data URI
 */
export function technologyIcon(tech) {
  return technologyIconUrl(tech);
}
