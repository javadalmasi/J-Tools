/**
 * J ADS Blocker — network rule matcher with rarest-token indexing.
 *
 * Two-phase index build (uBO-style):
 *  1. tokenise every rule pattern and count token frequency over the corpus,
 *  2. register each rule under its rarest token.
 * At query time only rules whose token occurs in the request URL are
 * evaluated. Patterns compile to RegExp lazily on first evaluation, which
 * keeps the resident set small for very large filter lists.
 *
 * Priorities (AdGuard semantics):
 *   1. exception with $important
 *   2. block with $important
 *   3. exception
 *   4. block
 */
import { TYPE_MAP, TYPE_BITS, compilePattern } from "./parse.js";

const COMMON_TOKENS = new Set([
  "http", "https", "www", "com", "net", "org", "html", "htm", "php", "js",
  "css", "img", "images", "image", "static", "assets", "media", "page",
  "content", "cdn", "ad", "ads", "get", "api", "v1", "v2", "min", "new",
  "index", "default", "main", "common", "script", "style", "font",
]);

const TYPE_NAME_TO_BIT = TYPE_BITS;

/** @param {string} host */
export function hostChain(host) {
  const parts = String(host || "").toLowerCase().replace(/^www\./, "").split(".");
  const chain = [];
  for (let i = 0; i < parts.length - 1; i++) chain.push(parts.slice(i).join("."));
  return chain;
}

/** @param {string} requestHost @param {string} siteHost */
export function isThirdParty(requestHost, siteHost) {
  if (!siteHost) return false;
  const a = String(requestHost || "").toLowerCase().replace(/^www\./, "");
  const b = String(siteHost).toLowerCase().replace(/^www\./, "");
  if (a === b) return false;
  return !a.endsWith("." + b) && !b.endsWith("." + a);
}

/** `example.*` matches any TLD of example. */
function domainWildcard(pattern, host) {
  const parts = pattern.split(".");
  if (parts.length < 2) return false;
  if (parts[parts.length - 1] !== "*") return false;
  const base = parts.slice(0, -1).join(".");
  return host === base || host.endsWith("." + base);
}

/** All candidate tokens of a rule pattern. */
function patternTokens(pattern) {
  const out = [];
  const matches = String(pattern).toLowerCase().match(/[a-z0-9%]{3,}/g) || [];
  let sawUncommon = false;
  for (const token of matches) {
    if (!COMMON_TOKENS.has(token)) {
      sawUncommon = true;
      out.push(token);
    }
  }
  if (!sawUncommon && out.length === 0 && matches.length) out.push(...matches);
  return out;
}

/** Lazily compile (and cache) the pattern regex of a rule. */
function regexOf(rule) {
  let re = rule._re;
  if (re === undefined) {
    const compiled = compilePattern(rule.pattern, rule.matchCase);
    re = compiled ? compiled.regex : null;
    rule._re = re;
  }
  return re;
}

/**
 * @param {{network:any[], exceptions:any[]}} parsed
 * @param {{allowlist?: string[]}} [config]
 */
export function createNetworkEngine(parsed, config = {}) {
  const allowSet = new Set(
    (config.allowlist || []).map((d) => String(d).toLowerCase().replace(/^www\./, "")),
  );

  // $badfilter removes its own base rule text.
  const badSources = new Set();
  for (const rule of [...parsed.network, ...parsed.exceptions]) {
    if (rule.badfilter) {
      const base = rule.source.replace(/\$[^#]*$/u, "").trim();
      // An empty base would otherwise drop every pattern-less rule.
      if (base) badSources.add(base);
    }
  }
  const keep = (rule) => {
    if (rule.badfilter) return false;
    const base = rule.source.replace(/\$[^#]*$/u, "").trim();
    return !base || !badSources.has(base);
  };

  // Phase 1: token frequency over the corpus.
  const frequency = new Map();
  const ruleTokens = [];
  for (const rule of [...parsed.network, ...parsed.exceptions]) {
    const tokens = keep(rule) ? patternTokens(rule.pattern) : null;
    ruleTokens.push(tokens);
    if (tokens) {
      for (const token of tokens) frequency.set(token, (frequency.get(token) || 0) + 1);
    }
  }

  // Phase 2: register each rule under its rarest token.
  /** @type {Map<string, any[]>} */
  const tokenIndex = new Map();
  const alwaysRules = [];
  let index = 0;
  const MAX_BUCKET = 2000; // extremely common tokens go to the always-bucket
  for (const rule of [...parsed.network, ...parsed.exceptions]) {
    const tokens = ruleTokens[index++];
    if (!tokens) continue;
    let bestToken = null;
    let bestCount = Infinity;
    for (const token of tokens) {
      const count = frequency.get(token) || 1;
      if (count < bestCount) {
        bestCount = count;
        bestToken = token;
      }
    }
    if (!bestToken || bestCount > MAX_BUCKET) {
      alwaysRules.push(rule);
      continue;
    }
    let bucket = tokenIndex.get(bestToken);
    if (!bucket) {
      bucket = [];
      tokenIndex.set(bestToken, bucket);
    }
    bucket.push(rule);
  }

  /** Collect candidate rules for a URL (deduped). */
  function candidates(url) {
    const out = [];
    const seen = new Set();
    const lower = String(url).toLowerCase();
    const re = /[a-z0-9%]{3,}/g;
    let match;
    while ((match = re.exec(lower))) {
      const bucket = tokenIndex.get(match[0]);
      if (!bucket) continue;
      for (const rule of bucket) {
        if (seen.has(rule)) continue;
        seen.add(rule);
        out.push(rule);
      }
    }
    for (const rule of alwaysRules) out.push(rule);
    return out;
  }

  /**
   * @param {any} rule
   * @param {{url: string, host: string, siteHost: string, type: string, typeBit: number, thirdParty: boolean, method: string, requestHeaders?: Record<string,string>}} req
   */
  function ruleMatches(rule, req) {
    const o = rule.options;
    if (o.typesMask && !(o.typesMask & req.typeBit)) return false;
    if (o.negateTypesMask && o.negateTypesMask & req.typeBit) return false;
    if (o.thirdParty !== -1 && o.thirdParty !== (req.thirdParty ? 1 : 0)) return false;
    if (o.methods && o.methods.indexOf(req.method) < 0) return false;
    if (o.negateMethods && o.negateMethods.indexOf(req.method) >= 0) return false;
    if (o.headers && o.headers.length) {
      const headers = req.requestHeaders || {};
      for (const wanted of o.headers) {
        const eq = wanted.indexOf("=");
        const name = (eq >= 0 ? wanted.slice(0, eq) : wanted).toLowerCase();
        const value = eq >= 0 ? wanted.slice(eq + 1) : null;
        const actual = Object.keys(headers).find((h) => h.toLowerCase() === name);
        if (actual === undefined) return false;
        if (value !== null && !String(headers[actual]).includes(value)) return false;
      }
    }
    if (o.domains && o.domains.length) {
      let ok = false;
      for (const d of o.domains) {
        if (d === "*" || req.siteHost === d || req.siteHost.endsWith("." + d)) {
          ok = true;
          break;
        }
        if (d.endsWith(".*") && domainWildcard(d, req.siteHost)) {
          ok = true;
          break;
        }
      }
      if (!ok) return false;
    }
    if (o.negateDomains && o.negateDomains.length) {
      for (const d of o.negateDomains) {
        if (req.siteHost === d || req.siteHost.endsWith("." + d) || (d.endsWith(".*") && domainWildcard(d, req.siteHost))) return false;
      }
    }
    if (o.denyAllow && o.denyAllow.length) {
      for (const d of o.denyAllow) {
        if (req.host === d || req.host.endsWith("." + d) || (d.endsWith(".*") && domainWildcard(d, req.host))) return false;
      }
    }
    const re = regexOf(rule);
    if (!re) return false;
    return re.test(req.url);
  }

  /** @type {Map<string, any>} LRU-ish match cache. */
  const cache = new Map();
  const CACHE_MAX = 4000;

  function emptyResult() {
    return {
      blocked: false,
      redirect: null,
      rule: null,
      exception: null,
      removeparams: [],
      cookies: [],
      replaces: [],
      removeHeaders: { request: [], response: [] },
      csp: null,
      importantBlocked: false,
      allowed: false,
    };
  }

  /**
   * Match a request.
   * @param {{url: string, type: string, siteHost?: string, host?: string, method?: string, requestHeaders?: Record<string,string>}} request
   */
  function match(request) {
    let host = request.host;
    if (!host) {
      try {
        host = new URL(request.url).hostname;
      } catch {
        return emptyResult();
      }
    }
    host = String(host).toLowerCase();

    const type = TYPE_MAP[request.type] || request.type;
    const cacheable = !request.requestHeaders;
    const cacheKey = `${type}|${request.method || "GET"}|${request.siteHost || ""}|${request.url}`;
    if (cacheable && cache.has(cacheKey)) {
      const hit = cache.get(cacheKey);
      cache.delete(cacheKey);
      cache.set(cacheKey, hit);
      return hit;
    }

    const req = {
      url: request.url,
      host,
      siteHost: (request.siteHost || "").toLowerCase(),
      type,
      typeBit: TYPE_NAME_TO_BIT[type] || TYPE_NAME_TO_BIT.other,
      thirdParty: isThirdParty(host, request.siteHost),
      method: (request.method || "GET").toUpperCase(),
      requestHeaders: request.requestHeaders,
    };

    const result = emptyResult();
    const siteAllowed = allowSet.has(req.siteHost.replace(/^www\./, ""));
    const navAllowed = req.type === "document" && allowSet.has(host.replace(/^www\./, ""));
    if (siteAllowed || navAllowed) {
      if (cacheable) cachePut(cacheKey, result);
      return result;
    }

    let bestBlock = null;
    let bestException = null;
    const matches = [];

    for (const rule of candidates(request.url)) {
      if (!ruleMatches(rule, req)) continue;
      matches.push(rule);
      if (rule.exception) {
        if (rule.cosmeticOnly) continue; // only disables cosmetics, never allows network
        if (!bestException || (rule.important && !bestException.important)) bestException = rule;
      } else if (!rule.actionOnly && (!bestBlock || (rule.important && !bestBlock.important))) {
        bestBlock = rule;
      }
    }

    // $document exceptions allowlist the whole page.
    if (req.type === "document") {
      const docException = matches.find(
        (r) => r.exception && !r.cosmeticOnly && (r.document || r.options.typesMask & TYPE_BITS.document),
      );
      if (docException) {
        result.allowed = true;
        result.exception = docException;
        if (cacheable) cachePut(cacheKey, result);
        return result;
      }
    }

    // Priority resolution.
    if (bestBlock && bestException) {
      const exceptionBeatsBlock =
        !bestException.actionOnly &&
        (bestException.important || !bestBlock.important);
      if (exceptionBeatsBlock) {
        result.exception = bestException;
        if (cacheable) cachePut(cacheKey, result);
        return result;
      }
    } else if (bestException) {
      result.exception = bestException;
      applySecondaryActions(matches, req, result, bestException.actionOnly ? bestException : null);
      if (cacheable) cachePut(cacheKey, result);
      return result;
    }

    if (bestBlock) {
      if (bestBlock.document && req.type !== "document" && req.type !== "subdocument") {
        const alt = matches.find((r) => !r.exception && !r.document);
        if (!alt) {
          if (cacheable) cachePut(cacheKey, result);
          return result;
        }
        bestBlock = alt;
      }
      if (bestBlock.popup && req.type !== "document") {
        const alt = matches.find((r) => !r.exception && !r.popup);
        if (!alt) {
          if (cacheable) cachePut(cacheKey, result);
          return result;
        }
        bestBlock = alt;
      }
      result.blocked = true;
      result.rule = bestBlock;
      result.importantBlocked = !!bestBlock.important;
      if (bestBlock.options.redirect) result.redirect = bestBlock.options.redirect;
      else if (bestBlock.options.redirectRule) result.redirect = bestBlock.options.redirectRule;
    }

    applySecondaryActions(matches, req, result, null);
    if (cacheable) cachePut(cacheKey, result);
    return result;
  }

  /**
   * Collect removeparam / cookie / replace / removeheader / csp actions from
   * matching block rules. An action-only exception suppresses the same
   * action kind.
   */
  function applySecondaryActions(matches, req, result, actionException) {
    for (const rule of matches) {
      if (rule.exception) continue;
      const o = rule.options;
      if (o.removeparam && !result.removeparams.includes(o.removeparam)) result.removeparams.push(o.removeparam);
      if (o.cookie) result.cookies.push(o.cookie);
      if (o.replace) result.replaces.push(...o.replace);
      if (o.removeHeaders) {
        for (const header of o.removeHeaders) {
          const isResponse = /^response:/i.test(header);
          const name = header.replace(/^response:/i, "").replace(/^request:/i, "");
          if (isResponse) result.removeHeaders.response.push(name);
          else result.removeHeaders.request.push(name);
        }
      }
      if (o.csp && req.type === "document" && !result.csp) result.csp = o.csp;
    }
    if (actionException?.actionOnly) {
      const o = actionException.options;
      if (o.removeparam) result.removeparams = [];
      if (o.cookie) result.cookies = [];
      if (o.csp) result.csp = null;
      if (o.replace) result.replaces = [];
      if (o.removeHeaders) result.removeHeaders = { request: [], response: [] };
    }
  }

  function cachePut(key, value) {
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
    cache.set(key, value);
  }

  /**
   * $popup match for webNavigation.onCreatedNavigationTarget.
   * @param {{url: string, siteHost: string}} request
   */
  function matchPopup(request) {
    let host = "";
    try {
      host = new URL(request.url).hostname;
    } catch {
      return { blocked: false };
    }
    if (allowSet.has(String(request.siteHost || "").toLowerCase().replace(/^www\./, ""))) return { blocked: false };
    if (allowSet.has(host.replace(/^www\./, ""))) return { blocked: false };
    const req = {
      url: request.url,
      host,
      siteHost: (request.siteHost || "").toLowerCase(),
      type: "document",
      typeBit: TYPE_BITS.document,
      thirdParty: isThirdParty(host, request.siteHost),
      method: "GET",
    };
    let bestBlock = null;
    let bestException = null;
    for (const rule of candidates(request.url)) {
      if (!rule.popup) continue;
      if (!ruleMatches(rule, req)) continue;
      if (rule.exception) {
        if (!bestException || rule.important) bestException = rule;
      } else if (!bestBlock || rule.important) bestBlock = rule;
    }
    if (!bestBlock) return { blocked: false };
    if (bestException && !(bestBlock.important && !bestException.important)) return { blocked: false };
    return { blocked: true, rule: bestBlock };
  }

  /**
   * Cosmetic-exception flags for a site.
   * @param {string} siteHost
   */
  function cosmeticExceptions(siteHost) {
    const flags = { generichide: false, elemhide: false, specifichide: false, jsinject: false };
    const host = String(siteHost || "").toLowerCase().replace(/^www\./, "");
    if (!host) return flags;
    const chain = [host, ...hostChain(host)];
    for (const rule of parsed.exceptions) {
      const domains = rule.options.domains;
      let hits = false;
      if (domains && domains.length) {
        hits = domains.some(
          (d) => chain.includes(d.replace(/^www\./, "")) || (d.endsWith(".*") && chain.some((c) => domainWildcard(d, c))),
        );
      } else if (rule.hostAnchor && rule.host) {
        // @@||example.com^$generichide — the site lives in the pattern host.
        hits = chain.some((c) => c === rule.host || c.endsWith("." + rule.host));
      }
      if (!hits) continue;
      if (rule.generichide) flags.generichide = true;
      if (rule.elemhide) {
        flags.elemhide = true;
        flags.generichide = true;
      }
      if (rule.specifichide) flags.specifichide = true;
      if (rule.jsinject) flags.jsinject = true;
      if (rule.document) {
        flags.generichide = flags.elemhide = flags.specifichide = flags.jsinject = true;
      }
    }
    return flags;
  }

  function stats() {
    let networkCount = 0;
    let exceptionCount = 0;
    for (const bucket of tokenIndex.values()) {
      for (const rule of bucket) rule.exception ? exceptionCount++ : networkCount++;
    }
    let compiled = 0;
    for (const rule of [...parsed.network, ...parsed.exceptions]) {
      if (rule._re) compiled++;
    }
    return {
      network: networkCount,
      exceptions: exceptionCount,
      always: alwaysRules.length,
      tokens: tokenIndex.size,
      compiled,
      allowlist: allowSet.size,
    };
  }

  return { match, matchPopup, cosmeticExceptions, stats, isAllowed: (host) => allowSet.has(String(host).toLowerCase()) };
}
