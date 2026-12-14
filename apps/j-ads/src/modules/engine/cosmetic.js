/**
 * J ADS Blocker — cosmetic engine.
 *
 * Indexes element-hiding, CSS-injection, scriptlet and HTML-filtering
 * rules by domain and compiles the per-site payload consumed by the
 * background + content scripts:
 *
 *   hideCSS         standard selectors (+ :style) as CSS text
 *   extended        [{selector, style?, remove?}] — runtime evaluation
 *   cssInject       raw CSS blocks (#$#)
 *   cssInjectExt    [{selector, decls, remove}] (#$?#)
 *   scriptlets      [{name, args}]
 *   htmlRules       $$ response filters
 */
import { hostChain } from "./matcher.js";

/** @param {string} pattern @param {string} host */
function domainMatches(pattern, host) {
  const p = String(pattern || "").toLowerCase().replace(/^www\./, "");
  const h = String(host || "").toLowerCase().replace(/^www\./, "");
  if (!p || !h) return false;
  if (p.endsWith(".*")) {
    const base = p.slice(0, -2);
    return h === base || h.endsWith("." + base);
  }
  return h === p || h.endsWith("." + p);
}

/**
 * @param {{cosmetic:any[], cssInject:any[], scriptlets:any[], html:any[]}} parsed
 */
export function createCosmeticEngine(parsed) {
  /** @type {Map<string, any[]>} */
  const specificHide = new Map();
  const genericHide = [];
  /** @type {Map<string, Set<string>>} */
  const hideExceptions = new Map();
  const globalHideExceptions = new Set();

  /** @type {Map<string, any[]>} */
  const specificInject = new Map();
  const genericInject = [];
  /** @type {Map<string, Set<string>>} */
  const injectExceptions = new Map();

  /** @type {Map<string, any[]>} */
  const specificScriptlets = new Map();
  const genericScriptlets = [];
  /** @type {Map<string, Set<string>>} */
  const scriptletExceptions = new Map();

  /** @type {Map<string, any[]>} */
  const htmlRules = new Map();

  function index(map, key, value) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  }

  for (const rule of parsed.cosmetic || []) {
    if (rule.exception) {
      const targets = rule.domains.include.length ? rule.domains.include : ["*"];
      for (const d of targets) {
        if (d === "*") globalHideExceptions.add(rule.selector);
        else {
          if (!hideExceptions.has(d)) hideExceptions.set(d, new Set());
          hideExceptions.get(d).add(rule.selector);
        }
      }
      continue;
    }
    if (!rule.domains.include.length) genericHide.push(rule);
    else for (const d of rule.domains.include) index(specificHide, d, rule);
  }

  for (const rule of parsed.cssInject || []) {
    if (rule.exception) {
      for (const d of rule.domains.include.length ? rule.domains.include : ["*"]) {
        if (!injectExceptions.has(d)) injectExceptions.set(d, new Set());
        injectExceptions.get(d).add(rule.extended ? rule.selector : rule.css);
      }
      continue;
    }
    if (!rule.domains.include.length) genericInject.push(rule);
    else for (const d of rule.domains.include) index(specificInject, d, rule);
  }

  for (const rule of parsed.scriptlets || []) {
    if (rule.exception) {
      for (const d of rule.domains.include.length ? rule.domains.include : ["*"]) {
        if (!scriptletExceptions.has(d)) scriptletExceptions.set(d, new Set());
        // Exception keys: scriptlet names and the raw code.
        for (const call of rule.calls || []) scriptletExceptions.get(d).add(call.name);
        scriptletExceptions.get(d).add(rule.raw);
      }
      continue;
    }
    if (!rule.domains.include.length) genericScriptlets.push(rule);
    else for (const d of rule.domains.include) index(specificScriptlets, d, rule);
  }

  for (const rule of parsed.html || []) {
    for (const d of rule.domains.include.length ? rule.domains.include : ["*"]) {
      index(htmlRules, d === "*" ? "*" : d, rule);
    }
  }

  /**
   * All domains that apply to a host (specific maps + wildcard keys).
   * @param {Map<string, any[]>} map @param {string} host
   */
  function rulesForHost(map, host) {
    const out = [];
    const chain = [host, ...hostChain(host)];
    for (const [key, rules] of map) {
      if (key === "*") {
        out.push(...rules);
        continue;
      }
      if (chain.some((c) => domainMatches(key, c))) out.push(...rules);
    }
    return out;
  }

  /**
   * @param {string} host
   * @param {{path?: string, generichide?: boolean, elemhide?: boolean, specifichide?: boolean, jsinject?: boolean}} [flags]
   */
  function compile(host, flags = {}) {
    const h = String(host || "").toLowerCase().replace(/^www\./, "");
    const path = String(flags.path || "/");
    const payload = {
      hideCSS: "",
      extended: [],
      cssInject: [],
      cssInjectExt: [],
      scriptlets: [],
      htmlRules: [],
    };
    if (!h) return payload;

    const pathOk = (rule) => {
      const pattern = rule.domains?.pathPattern;
      if (!pattern) return true;
      try {
        return pattern.test(path);
      } catch {
        return false;
      }
    };

    const exemptSelectors = new Set(globalHideExceptions);
    const chain = [h, ...hostChain(h)];
    for (const [d, set] of hideExceptions) {
      if (d === "*" || chain.some((c) => domainMatches(d, c))) {
        for (const s of set) exemptSelectors.add(s);
      }
    }

    const hideSelectors = [];
    const styleRules = [];

    const consider = (rule) => {
      if (!pathOk(rule)) return;
      if (exemptSelectors.has(rule.selector)) return;
      if (rule.domains.negate.some((n) => domainMatches(n, h))) return;
      if (rule.remove || rule.extended) {
        payload.extended.push({ selector: rule.selector, style: rule.style || null, remove: rule.remove });
        return;
      }
      if (rule.style) {
        styleRules.push(`${rule.selector}{${withImportant(rule.style)}}`);
      } else {
        hideSelectors.push(rule.selector);
      }
    };

    if (!flags.elemhide) {
      if (!flags.specifichide) {
        for (const rule of rulesForHost(specificHide, h)) consider(rule);
      }
      if (!flags.generichide) {
        for (const rule of genericHide) {
          if (rule.domains.negate.some((n) => domainMatches(n, h))) continue;
          consider(rule);
        }
      }
    }

    if (hideSelectors.length) {
      payload.hideCSS = `${dedupe(hideSelectors).join(",")}{display:none!important;}`;
    }
    if (styleRules.length) payload.hideCSS += (payload.hideCSS ? "\n" : "") + dedupe(styleRules).join("\n");

    // CSS injections (#$# / #$?#)
    const exemptInject = new Set();
    for (const [d, set] of injectExceptions) {
      if (d === "*" || chain.some((c) => domainMatches(d, c))) {
        for (const s of set) exemptInject.add(s);
      }
    }
    const collectInject = (rule) => {
      if (!pathOk(rule)) return;
      if (rule.extended) {
        if (exemptInject.has(rule.selector)) return;
        payload.cssInjectExt.push({ selector: rule.selector, decls: rule.decls, remove: rule.remove });
      } else {
        if (exemptInject.has(rule.css)) return;
        payload.cssInject.push(rule.css);
      }
    };
    for (const rule of rulesForHost(specificInject, h)) collectInject(rule);
    for (const rule of genericInject) collectInject(rule);

    // Scriptlets (#%#)
    if (!flags.jsinject) {
      const exemptScriptlets = new Set();
      for (const [d, set] of scriptletExceptions) {
        if (d === "*" || chain.some((c) => domainMatches(d, c))) {
          for (const s of set) exemptScriptlets.add(s);
        }
      }
      const collectScriptlets = (rule) => {
        if (!pathOk(rule)) return;
        for (const call of rule.calls || []) {
          if (exemptScriptlets.has(call.name)) continue;
          payload.scriptlets.push({ name: call.name, args: call.args, raw: rule.raw });
        }
      };
      for (const rule of rulesForHost(specificScriptlets, h)) collectScriptlets(rule);
      for (const rule of genericScriptlets) collectScriptlets(rule);
    }

    // HTML filtering ($$)
    const html = rulesForHost(htmlRules, h);
    for (const rule of html) {
      if (!pathOk(rule)) continue;
      payload.htmlRules.push({
        tag: rule.tag,
        attrs: rule.attrs,
        content: rule.content,
        wildcard: rule.wildcard,
        maxLength: rule.maxLength,
      });
    }

    return payload;
  }

  function stats() {
    return {
      specificHide: specificHide.size,
      genericHide: genericHide.length,
      inject: specificInject.size + genericInject.length,
      scriptlets: specificScriptlets.size + genericScriptlets.length,
      html: htmlRules.size,
    };
  }

  return { compile, stats };
}

/** @param {string[]} list */
function dedupe(list) {
  return Array.from(new Set(list));
}

/** Ensure every declaration in `css` carries !important. */
function withImportant(css) {
  return String(css)
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((decl) => (decl.includes("!important") ? decl : decl + "!important"))
    .join(";");
}
