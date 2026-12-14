/**
 * J ADS Blocker — response body filtering.
 *
 * Two families of response rewriting:
 *  - `$replace=/regex/replacement/` network modifier: plain regex rewrite of
 *    textual bodies (AdGuard semantic).
 *  - `$$tag[attr="…"][tag-content="…"]` HTML filtering rules: removal of
 *    whole elements from HTML documents (tag + attribute/content matching).
 *
 * Pure string functions — unit-testable without a browser.
 */

/**
 * Apply $replace directives to a body.
 * @param {string} body
 * @param {{regex: RegExp, replacement: string}[]} replaces
 * @returns {{body: string, changed: boolean}}
 */
export function applyReplacements(body, replaces) {
  if (!replaces || !replaces.length) return { body, changed: false };
  let out = body;
  let changed = false;
  for (const { regex, replacement } of replaces) {
    try {
      const next = out.replace(regex, replacement);
      if (next !== out) {
        changed = true;
        out = next;
      }
    } catch {
      /* a bad directive must not break the response */
    }
  }
  return { body: out, changed };
}

/** @param {string} value @param {string} attrValue */
function attrMatch(matcher, attrValue) {
  const actual = String(attrValue ?? "");
  switch (matcher.op) {
    case "=":
      return actual === matcher.value;
    case "*":
      if (matcher.regex) return matcher.regex.test(actual);
      return actual.includes(matcher.value);
    case "^":
      return actual.startsWith(matcher.value);
    case "$":
      return actual.endsWith(matcher.value);
    case "|":
      return actual === matcher.value || actual.startsWith(matcher.value + "-");
    case "~":
      return actual.includes(matcher.value);
    default:
      return actual === matcher.value;
  }
}

/**
 * Apply $$ HTML filtering rules to an HTML document.
 * @param {string} html
 * @param {any[]} rules [{tag, attrs, content, wildcard, maxLength}]
 * @returns {{html: string, changed: boolean}}
 */
export function applyHtmlFilters(html, rules) {
  if (!rules || !rules.length) return { html, changed: false };
  let out = html;
  let changed = false;
  for (const rule of rules) {
    const next = removeHtmlElements(out, rule);
    if (next !== out) {
      changed = true;
      out = next;
    }
  }
  return { html: out, changed };
}

/**
 * Remove every <tag …>…</tag> block matching the rule.
 * Self-closing and void elements are handled by removing the open tag.
 */
function removeHtmlElements(html, rule) {
  const tag = rule.tag;
  if (!tag) return html;
  const openRe = new RegExp(`<${tag}(\\s[^>]*)?/?>`, "gi");
  let result = "";
  let lastIndex = 0;
  let match;
  while ((match = openRe.exec(html))) {
    const openTag = match[0];
    const attrsText = match[1] || "";
    if (!attributesMatch(attrsText, rule.attrs || [])) continue;
    const selfClosing = /\/>$/.test(openTag) || VOID_TAGS.has(tag);
    if (selfClosing) {
      // remove the whole tag
      result += html.slice(lastIndex, match.index);
      lastIndex = match.index + openTag.length;
      continue;
    }
    const closeTag = `</${tag}`;
    const closeIdx = html.toLowerCase().indexOf(closeTag, match.index + openTag.length);
    if (closeIdx < 0) continue;
    const closeEnd = html.indexOf(">", closeIdx);
    if (closeEnd < 0) continue;
    const inner = html.slice(match.index + openTag.length, closeIdx);
    if (!contentMatches(inner, rule)) continue;
    result += html.slice(lastIndex, match.index);
    lastIndex = closeEnd + 1;
    openRe.lastIndex = lastIndex;
  }
  result += html.slice(lastIndex);
  return result;
}

/** @param {string} attrsText @param {any[]} attrs */
function attributesMatch(attrsText, attrs) {
  for (const { name, matcher } of attrs) {
    const re = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
    const m = re.exec(attrsText);
    const value = m ? m[2] ?? m[3] ?? m[4] ?? "" : "";
    if (!attrMatch(matcher, value)) return false;
  }
  return true;
}

/** @param {string} inner @param {any} rule */
function contentMatches(inner, rule) {
  if (rule.maxLength && inner.length > rule.maxLength) return false;
  if (rule.content && !inner.includes(rule.content)) return false;
  if (rule.wildcard) {
    try {
      const re = new RegExp(rule.wildcard);
      if (!re.test(inner)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr",
]);
