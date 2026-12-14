/**
 * J ADS Blocker — filter rule parser (AdGuard / EasyList syntax).
 *
 * Parses a raw filter list into structured rules:
 *  - network rules (blocking, exceptions, with all supported modifiers)
 *  - cosmetic rules (## #@# #?# #@?#) incl. :style() suffix and [$path=]
 *  - CSS injection rules (#$# / #@%#)
 *  - scriptlet rules (#%# with //scriptlet(...) calls) — trusted sources only
 *  - HTML filtering rules ($$ tag selectors)
 *
 * Everything is pure: no DOM, no browser APIs — shared with unit tests.
 */

const TYPE_MAP = {
  main_frame: "document",
  sub_frame: "subdocument",
  script: "script",
  image: "image",
  imageset: "image",
  stylesheet: "stylesheet",
  xmlhttprequest: "xmlhttprequest",
  websocket: "websocket",
  object: "object",
  object_subrequest: "object",
  media: "media",
  font: "font",
  other: "other",
  ping: "ping",
  speculativeservice: "other",
  webtransport: "websocket",
  csp_report: "other",
};

const RESOURCE_TYPES = new Set([
  "script", "image", "stylesheet", "xmlhttprequest", "subdocument", "object",
  "media", "font", "websocket", "other", "ping", "document",
]);

const KNOWN_MODIFIERS = new Set([
  "domain", "third-party", "important", "match-case", "badfilter", "popup",
  "document", "doc", "generichide", "ghide", "elemhide", "ehide",
  "specifichide", "shide", "jsinject", "content", "urlblock", "extension",
  "csp", "removeparam", "redirect", "redirect-rule", "denyallow", "method",
  "header", "removeheader", "cookie", "replace", "all", "network", "webrtc",
  "dnsrewrite", "ctag", "permissions", "from", "to", "query", "removeparam",
  "stealth", "app", "popup", "inline-script", "inline-font", "specifichide",
  ...RESOURCE_TYPES,
]);

/**
 * @param {string} text raw filter list
 * @param {{trusted?: boolean, sourceId?: string}} [options]
 */
export function parseFilterList(text, options = {}) {
  const out = {
    network: [],
    exceptions: [],
    cosmetic: [],
    cssInject: [],
    scriptlets: [],
    html: [],
    unsupported: 0,
  };
  const lines = String(text || "").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("!") || line.startsWith("# ") || line.startsWith("[")) continue;
    const rule = parseFilterRule(line, options);
    if (rule === null) {
      out.unsupported++;
      continue;
    }
    if (rule.kind === "cosmetic") out.cosmetic.push(rule);
    else if (rule.kind === "cssInject") out.cssInject.push(rule);
    else if (rule.kind === "scriptlet") out.scriptlets.push(rule);
    else if (rule.kind === "html") out.html.push(rule);
    else if (rule.exception) out.exceptions.push(rule);
    else out.network.push(rule);
  }
  return out;
}

/** Split the domain prefix of a cosmetic rule, incl. the [$path=/re/] form. */
function splitCosmeticDomains(domainPart) {
  let pathPattern = null;
  let rest = domainPart;
  const pathMatch = /^\[\$path=(.+?)\](.*)$/.exec(rest);
  if (pathMatch) {
    pathPattern = compilePathRegex(pathMatch[1]);
    rest = pathMatch[2];
  }
  const domains = rest
    ? rest.split(",").map((d) => d.trim().toLowerCase()).filter(Boolean)
    : [];
  const negate = [];
  const include = [];
  for (const d of domains) {
    if (d.startsWith("~")) negate.push(d.slice(1));
    else include.push(d);
  }
  return { include, negate, pathPattern };
}

/** `[$path=/regex/]` value -> RegExp (or null when invalid). */
function compilePathRegex(value) {
  const m = /^\/(.*)\/([gimsuy]*)$/.exec(value);
  try {
    return m ? new RegExp(m[1], m[2] || "i") : new RegExp(value, "i");
  } catch {
    return null;
  }
}

/** Extended-CSS pseudo detection. */
const EXTENDED_PSEUDOS = [
  ":contains(",
  ":has-text(",
  ":-abp-contains(",
  ":-abp-has(",
  ":matches-attr(",
  ":matches-css(",
  ":matches-css-before(",
  ":matches-css-after(",
  ":min-text-length(",
  ":upward(",
  ":nth-ancestor(",
  ":xpath(",
  ":remove()",
  ":style(",
];

function hasExtendedPseudo(selector) {
  return EXTENDED_PSEUDOS.some((pseudo) => selector.includes(pseudo));
}


/** Bitmask for resource types (memory-lean rules). */
export const TYPE_BITS = {
  document: 1 << 0,
  script: 1 << 1,
  image: 1 << 2,
  stylesheet: 1 << 3,
  xmlhttprequest: 1 << 4,
  subdocument: 1 << 5,
  object: 1 << 6,
  media: 1 << 7,
  font: 1 << 8,
  websocket: 1 << 9,
  other: 1 << 10,
  ping: 1 << 11,
};

export function parseFilterRule(line, options = {}) {
  /* ---------- HTML filtering rules: $$ <tag>[attrs] ---------- */
  const htmlMatch = /^([^$]*)\$\$(.+)$/.exec(line);
  if (htmlMatch && !line.includes("#$#") && !line.includes("#@$#")) {
    const domains = splitCosmeticDomains(htmlMatch[1]);
    const parsed = parseHtmlSelector(htmlMatch[2]);
    if (!parsed) return null;
    return { kind: "html", domains, ...parsed, source: line };
  }

  /* ---------- cosmetic families ----------
   * Marker order matters: longest / more specific first. */
  const cosmetic = /^([^#]*?)(#@\?#|#@\$|#\$\?#|#@%#|#\?#|#@#|#\$#|#%#|##)(.*)$/.exec(line);
  if (cosmetic) {
    let [, domainPartRaw, markerStart, rest] = cosmetic;
    // Disambiguate the "#@$" prefix ("#@$#" vs "#@$?#").
    if (markerStart === "#@$") {
      if (rest.startsWith("#")) {
        rest = rest.slice(1);
        markerStart = "#@$#";
      } else if (rest.startsWith("?#")) {
        rest = rest.slice(2);
        markerStart = "#@$?#";
      }
    }
    const isException = markerStart.startsWith("#@");
    // kindMarker ∈ { "##", "#?#", "#$#", "#$?#", "#%#" }
    const kindMarker = isException ? "#" + markerStart.slice(2) : markerStart;

    // CSS injection: #$#css or #$?#sel { decls } (extended form).
    if (kindMarker === "#$#" || kindMarker === "#$?#") {
      const extended = kindMarker === "#$?#";
      const domains = splitCosmeticDomains(domainPartRaw);
      const body = rest.trim();
      if (!body) return null;
      if (!extended) {
        return { kind: "cssInject", exception: isException, domains, css: body, source: line };
      }
      const m = /^(.*?)\{(.*)\}$/s.exec(body);
      if (!m) return null;
      let selector = m[1].trim();
      let decls = m[2].trim();
      let remove = false;
      if (/^\s*remove\s*:\s*true\s*;?\s*$/i.test(decls)) {
        remove = true;
        decls = "";
      }
      if (!selector) return null;
      return {
        kind: "cssInject",
        exception: isException,
        extended: true,
        domains,
        selector,
        decls,
        remove,
        css: body,
        source: line,
      };
    }

    // Scriptlet / JS rules: #%# — only from trusted sources.
    if (kindMarker === "#%#") {
      if (!options.trusted) return null;
      const domains = splitCosmeticDomains(domainPartRaw);
      const code = rest.trim();
      if (!code) return null;
      const calls = parseScriptletCalls(code);
      if (calls) {
        return { kind: "scriptlet", exception: isException, domains, calls, raw: code, source: line };
      }
      // Raw JS from a trusted source: run as-is.
      return { kind: "scriptlet", exception: isException, domains, calls: [], raw: code, source: line };
    }

    // Element hiding: ## #?# #@# #@?#
    const domains = splitCosmeticDomains(domainPartRaw);
    let selector = rest.trim();
    if (!selector) return null;
    let style = null;
    let remove = false;
    const styleMatch = /^(.*?):style\((.+)\)$/.exec(selector);
    const removeMatch = /^(.*?):remove\(\)$/.exec(selector);
    if (styleMatch) {
      selector = styleMatch[1].trim();
      style = styleMatch[2].trim();
    } else if (removeMatch) {
      selector = removeMatch[1].trim();
      remove = true;
    }
    if (!selector) return null;
    const extended = kindMarker === "#?#" || hasExtendedPseudo(selector) || /:-abp-has\(/.test(selector);
    let nativeSelector = selector;
    if (extended) {
      nativeSelector = nativeSelector
        .replace(/:-abp-has\(/g, ":has(")
        .replace(/:-abp-contains\(/g, ":contains(");
    }
    return {
      kind: "cosmetic",
      exception: isException,
      extended,
      domains,
      selector: nativeSelector,
      style,
      remove,
      source: line,
    };
  }


  /* ---------------------------- network rules ---------------------------- */
  let exception = false;
  let rest = line;
  if (rest.startsWith("@@")) {
    exception = true;
    rest = rest.slice(2);
  }

  // Split pattern from $options (last $ not inside a regex).
  const dollar = findOptionDollar(rest);
  const pattern = dollar >= 0 ? rest.slice(0, dollar) : rest;
  const optionText = dollar >= 0 ? rest.slice(dollar + 1) : "";

  /** @type {any} */
  const o = {
    typesMask: 0,
    negateTypesMask: 0,
    domains: null,
    negateDomains: null,
    denyAllow: null,
    thirdParty: -1,
    csp: null,
    removeparam: null,
    redirect: null,
    redirectRule: null,
    removeHeaders: null,
    cookie: null,
    replace: null,
    methods: null,
    negateMethods: null,
    headers: null,
  };
  let important = false;
  let matchCase = false;
  let badfilter = false;
  let popup = false;
  let document = false;
  let generichide = false;
  let elemhide = false;
  let specifichide = false;
  let jsinject = false;
  let unsupported = false;

  if (optionText) {
    for (const part of optionText.split(",")) {
      const opt = part.trim();
      if (!opt) continue;
      const eq = opt.indexOf("=");
      const key = (eq >= 0 ? opt.slice(0, eq) : opt).toLowerCase();
      const value = eq >= 0 ? opt.slice(eq + 1) : null;
      // uBO-style aliases.
      const ALIASES = {
        "3p": "third-party",
        "1p": "~third-party",
        "css": "stylesheet",
        "frame": "subdocument",
        "xhr": "xmlhttprequest",
        "obj": "object",
      };
      const aliased = ALIASES[key];
      const effectiveOpt = aliased || opt;
      const effEq = effectiveOpt.indexOf("=");
      const effKey = effEq >= 0 ? effectiveOpt.slice(0, effEq) : effectiveOpt;
      const effValue = effEq >= 0 ? effectiveOpt.slice(effEq + 1) : value;
      const negated = effKey.startsWith("~");
      const bareKey = effKey.replace(/^~/, "");

      if (!KNOWN_MODIFIERS.has(bareKey)) {
        unsupported = true;
        continue;
      }
      if (negated && !RESOURCE_TYPES.has(bareKey) && bareKey !== "third-party" && bareKey !== "method" && bareKey !== "header" && bareKey !== "cookie") {
        unsupported = true;
        continue;
      }

      switch (bareKey) {
        case "domain":
          if (effValue) {
            for (const d of effValue.split("|")) {
              const dom = d.trim().toLowerCase();
              if (!dom) continue;
              if (dom.startsWith("~")) {
                (o.negateDomains || (o.negateDomains = [])).push(dom.slice(1));
              } else {
                (o.domains || (o.domains = [])).push(dom);
              }
            }
          }
          break;
        case "third-party":
          o.thirdParty = !negated ? 1 : 0;
          break;
        case "important":
          important = true;
          break;
        case "match-case":
          matchCase = true;
          break;
        case "badfilter":
          badfilter = true;
          break;
        case "popup":
          popup = true;
          break;
        case "document":
        case "doc":
          document = true;
          break;
        case "generichide":
        case "ghide":
          generichide = true;
          break;
        case "elemhide":
        case "ehide":
          elemhide = true;
          break;
        case "specifichide":
        case "shide":
          specifighide = true;
          break;
        case "jsinject":
          jsinject = true;
          break;
        case "csp":
          o.csp = effValue || "";
          break;
        case "removeparam":
          o.removeparam = effValue || "";
          break;
        case "redirect":
          o.redirect = effValue || "";
          break;
        case "redirect-rule":
          o.redirectRule = effValue || "";
          break;
        case "denyallow":
          if (effValue) {
            for (const d of effValue.split("|")) {
              const dom = d.trim().toLowerCase();
              if (dom) (o.denyAllow || (o.denyAllow = [])).push(dom);
            }
          }
          break;
        case "method":
          if (effValue) {
            for (const m of effValue.split("|")) {
              const name = m.trim().toUpperCase();
              if (!name) continue;
              if (name.startsWith("~")) (o.negateMethods || (o.negateMethods = [])).push(name.slice(1));
              else (o.methods || (o.methods = [])).push(name);
            }
          }
          break;
        case "header":
          if (effValue) (o.headers || (o.headers = [])).push(effValue);
          break;
        case "removeheader":
          if (effValue) (o.removeHeaders || (o.removeHeaders = [])).push(effValue);
          break;
        case "cookie":
          o.cookie = effValue || "";
          break;
        case "replace":
          if (effValue) {
            const re = parseReplaceDirective(effValue);
            if (re) (o.replace || (o.replace = [])).push(re);
          }
          break;
        case "all":
          for (const [typeName, bit] of Object.entries(TYPE_BITS)) o.typesMask |= bit;
          o.typesMask &= ~TYPE_BITS.document; // $all excludes document in practice
          break;
        case "network":
          break;
        default:
          if (RESOURCE_TYPES.has(bareKey)) {
            if (negated) o.negateTypesMask |= TYPE_BITS[bareKey] || 0;
            else o.typesMask |= TYPE_BITS[bareKey] || 0;
          } else {
            // dnsrewrite / ctag / webrtc / extension / stealth / permissions / from / to / query …
            unsupported = true;
          }
      }
    }
  }

  if (unsupported) return null;

  // The pattern compiles lazily in the matcher (memory); validate cheaply here.
  if (pattern.length > 1 && pattern.startsWith("/") && pattern.endsWith("/")) {
    try {
      new RegExp(pattern.slice(1, -1), matchCase ? "" : "i");
    } catch {
      return null;
    }
  }

  // Cosmetic-scope exceptions (only ghide/ehide/shide/jsinject) never allow
  // network requests — they only disable cosmetic filtering.
  const hasCosmeticScope = generichide || elemhide || specifichide || jsinject;
  const cosmeticOnly =
    hasCosmeticScope && !document && !popup && o.typesMask === 0;

  // Action-only rules (removeparam/cookie/csp/replace/removeheader) never block.
  const hasAction = !!(
    o.removeparam || o.cookie || o.csp ||
    (o.replace && o.replace.length > 0) ||
    (o.removeHeaders && o.removeHeaders.length > 0)
  );
  const hasBlocker = !!o.redirect || !!o.redirectRule || popup || document;
  const actionOnly = hasAction && !hasBlocker;

  return {
    kind: "network",
    exception,
    important,
    actionOnly,
    cosmeticOnly,
    badfilter,
    popup,
    document,
    generichide,
    elemhide,
    specifichide,
    jsinject,
    pattern,
    matchCase,
    hostAnchor: pattern.startsWith("||"),
    host: pattern.startsWith("||") ? pattern.slice(2).split(/[\^/*?]/)[0].toLowerCase() : null,
    options: o,
    source: line,
  };
}

/** The $ that separates pattern from options (not inside a regex pattern). */
function findOptionDollar(rest) {
  if (rest.startsWith("/") && rest.endsWith("/")) return -1; // regex pattern
  let depth = 0;
  for (let i = rest.length - 1; i >= 0; i--) {
    const ch = rest[i];
    if (ch === ")") depth++;
    else if (ch === "(") depth--;
    else if (ch === "$" && depth <= 0) return i;
  }
  return -1;
}

/** Parse a `$replace=/regex/replacement/flags` directive. */
function parseReplaceDirective(value) {
  const m = /^\/(.*)\/(.*)\/([a-z]*)$/.exec(value);
  if (m) {
    try {
      return { regex: new RegExp(m[1], m[3] || "g"), replacement: m[2] };
    } catch {
      return null;
    }
  }
  const m2 = /^\/(.*)\/(.*)$/.exec(value);
  if (m2) {
    try {
      return { regex: new RegExp(m2[1], "g"), replacement: m2[2] };
    } catch {
      return null;
    }
  }
  return null;
}

/** Parse `$$tag[attr="value"][tag-content="…"][wildcard="…"]` HTML rules. */
function parseHtmlSelector(body) {
  const m = /^([a-zA-Z][a-zA-Z0-9-]*)(\[[^\]]*\])*$/.exec(body.trim());
  if (!m) return null;
  const tag = m[1].toLowerCase();
  const attrs = [];
  let content = null;
  let wildcard = null;
  let maxLength = 0;
  const attrRe = /\[([a-zA-Z-]+)(?:([*^$|~])?=("[^"]*"|'[^']*'|[^\]]*))?\]/g;
  let match;
  while ((match = attrRe.exec(body))) {
    const [, name, op, rawValue] = match;
    let value = rawValue || "";
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (name === "tag-content") content = value;
    else if (name === "wildcard") wildcard = value;
    else if (name === "max-length") maxLength = Number(value) || 0;
    else if (name === "tag-content-length" || name === "wildcard-length") {
      /* legacy, ignored */
    } else {
      let matcher;
      if (op === "*" && value) {
        const re = /^\/(.*)\/([a-z]*)$/.exec(value);
        matcher = { op: "*", value, regex: re ? safeRegex(re[1], re[2]) : null };
      } else if (op === "^" || op === "$" || op === "|" || op === "~") {
        matcher = { op: op, value };
      } else {
        matcher = { op: "=", value };
      }
      attrs.push({ name: name.toLowerCase(), matcher });
    }
  }
  return { tag, attrs, content, wildcard, maxLength };
}

function safeRegex(source, flags) {
  try {
    return new RegExp(source, flags || "");
  } catch {
    return null;
  }
}

/** Extract `//scriptlet('name', 'arg', …)` calls from a #%# body. */
export function parseScriptletCalls(code) {
  const calls = [];
  const re = /(?:^|;)\s*(?:\/\/|\/\/\s*)?scriptlet\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")((?:\s*,\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\d+|true|false|null|undefined))*)\s*\)/g;
  let match;
  while ((match = re.exec(code))) {
    const name = unquote(match[1]);
    const args = [];
    const argRe = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\d+|true|false|null|undefined/g;
    const rest = match[2] || "";
    let arg;
    while ((arg = argRe.exec(rest))) {
      const token = arg[0];
      if (token.startsWith("'") || token.startsWith('"')) args.push(unquote(token));
      else if (token === "true") args.push(true);
      else if (token === "false") args.push(false);
      else if (token === "null") args.push(null);
      else if (token === "undefined") args.push(undefined);
      else if (/^\d+$/.test(token)) args.push(Number(token));
    }
    calls.push({ name, args });
  }
  return calls.length ? calls : null;
}

/** @param {string} s a single/double quoted literal */
function unquote(s) {
  const inner = s.slice(1, -1);
  return inner
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

/**
 * Compile an adblock pattern into a RegExp.
 * `||example.com^path` becomes
 *   ^[a-z][a-z0-9+.-]*:\/\/(?:[^\/]*\.)?example\.com(?:SEP|$)path
 * so real domain boundaries are respected (`notexample.com` never matches).
 * @param {string} pattern
 * @param {boolean} matchCase
 */
export function compilePattern(pattern, matchCase) {
  if (!pattern) {
    return { regex: /.*/, hostAnchor: false, host: null };
  }
  // Full regex rule: /…/
  if (pattern.length > 2 && pattern.startsWith("/") && pattern.endsWith("/")) {
    try {
      return {
        regex: new RegExp(pattern.slice(1, -1), matchCase ? "" : "i"),
        hostAnchor: false,
        host: null,
      };
    } catch {
      return null;
    }
  }
  let host = null;
  let hostAnchor = false;
  let prefix = "";
  let body = pattern;
  if (body.startsWith("||")) {
    hostAnchor = true;
    body = body.slice(2);
    host = body.split(/[\^/*?]/)[0].toLowerCase();
    prefix = "^[a-z][a-z0-9+.-]*:\\/\\/(?:[^\\/]*\\.)?";
  } else if (body.startsWith("|")) {
    body = body.slice(1);
    prefix = "^";
  }
  let suffix = "";
  if (body.endsWith("|")) {
    body = body.slice(0, -1);
    suffix = "$";
  }
  let re = body.replace(/[.+?${}()[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  re = re.replace(/\^/g, "(?:[\\x00-\\x24\\x26-\\x2c\\x2f\\x3a-\\x40\\x5b-\\x5e\\x60\\x7b-\\x7f]|$)");
  try {
    return {
      regex: new RegExp(prefix + re + suffix, matchCase ? "" : "i"),
      hostAnchor,
      host,
    };
  } catch {
    return null;
  }
}

export { TYPE_MAP, RESOURCE_TYPES };
