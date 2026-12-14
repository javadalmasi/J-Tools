/**
 * J ADS Blocker — cosmetic content script (extended CSS engine).
 *
 * Runs at document_start in every frame (ISOLATED world). Pulls the compiled
 * cosmetic payload for its host from the background and:
 *  - lets the background inject standard selectors / CSS as USER-origin CSS,
 *  - evaluates extended selectors (:contains, :upward, :matches-attr,
 *    :matches-css, :xpath, :remove, :style) at runtime with a MutationObserver,
 *  - applies #$?# extended CSS injections.
 */
(() => {
  if (!/^https?:/i.test(location.href)) return;
  if (window.__jadsCosmeticApplied) return;
  window.__jadsCosmeticApplied = true;

  const EXTENDED = [":contains(", ":has-text(", ":-abp-contains(", ":matches-attr(", ":matches-css(", ":matches-css-before(", ":matches-css-after(", ":min-text-length(", ":upward(", ":nth-ancestor(", ":xpath(", ":remove()", ":style("];

  const hasExtended = (selector) => EXTENDED.some((pseudo) => selector.includes(pseudo));

  /* --------------------------------------------- extended selector engine */

  /** Split `sel:contains(a):upward(2)` into {base, ops[]}. */
  function parseExtended(selector) {
    let rest = selector.trim();
    const ops = [];
    for (;;) {
      const m = /:(contains|has-text|-abp-contains|matches-attr|matches-css-before|matches-css-after|matches-css|min-text-length|upward|nth-ancestor|xpath|remove|style)\(/.exec(rest);
      if (!m) break;
      // must be the trailing chain: everything before the LAST top-level pseudo…
      // we scan left-to-right but only accept ops that start at a ":" boundary.
      const start = m.index;
      if (rest[start - 1] && rest[start - 1] !== ":" && !/[>\s+~*,(]/.test(rest[start - 1])) break;
      const open = rest.indexOf("(", start);
      let depth = 1;
      let end = open + 1;
      while (end < rest.length && depth > 0) {
        if (rest[end] === "(") depth++;
        else if (rest[end] === ")") depth--;
        end++;
      }
      const name = m[1];
      const arg = rest.slice(open + 1, end - 1);
      // base = up to this pseudo (strip a possible ":-abp-" prefix etc.)
      const base = rest.slice(0, start).trim();
      ops.unshift({ name, arg, base });
      rest = base;
      if (!rest) break;
      // continue scanning the remaining prefix for chained pseudos
      if (!/:(contains|has-text|-abp-contains|matches-attr|matches-css-before|matches-css-after|matches-css|min-text-length|upward|nth-ancestor|remove|style)\(/.test(rest)) break;
    }
    return { base: rest, ops };
  }

  /** :contains argument → predicate (string or /regex/). */
  function textPredicate(arg) {
    const trimmed = arg.trim();
    const re = /^\/(.*)\/([imsu]*)$/.exec(trimmed);
    if (re) {
      let regex;
      try {
        regex = new RegExp(re[1], re[2]);
      } catch {
        return () => true;
      }
      return (el) => regex.test(el.textContent || "");
    }
    const plain = trimmed.replace(/^['"]|['"]$/g, "");
    return (el) => (el.textContent || "").includes(plain);
  }

  function compileOp(op) {
    switch (op.name) {
      case "contains":
      case "has-text":
      case "-abp-contains":
        return { filter: textPredicate(op.arg) };
      case "min-text-length": {
        const min = Number(op.arg) || 0;
        return { filter: (el) => (el.textContent || "").length >= min };
      }
      case "upward":
      case "nth-ancestor": {
        const arg = op.arg.trim();
        if (/^\d+$/.test(arg)) {
          const n = Number(arg);
          return { map: (el) => {
            let node = el;
            for (let i = 0; i < n && node; i++) node = node.parentElement;
            return node;
          } };
        }
        const sel = arg.replace(/^['"]|['"]$/g, "");
        return { map: (el) => el.closest(sel) };
      }
      case "matches-attr": {
        // "/nameRe/"="/valueRe/"
        const m = /^\s*(\/.*?\/[imsu]*)\s*=\s*(\/.*\/[imsu]*|"[^"]*"|'[^']*')\s*$/.exec(op.arg);
        if (!m) return { filter: () => true };
        let nameRe = null;
        let valueRe = null;
        try {
          nameRe = new RegExp(m[1].slice(1, -1));
          const valuePart = m[2];
          if (valuePart.startsWith("/")) valueRe = new RegExp(valuePart.slice(1, -1));
          else valueRe = new RegExp(`^${valuePart.slice(1, -1)}$`);
        } catch {
          return { filter: () => true };
        }
        return { filter: (el) => {
          for (const attr of el.attributes || []) {
            if (nameRe.test(attr.name) && valueRe.test(attr.value)) return true;
          }
          return false;
        } };
      }
      case "matches-css":
      case "matches-css-before":
      case "matches-css-after": {
        // "prop: value" — value may be a regex
        const m = /^\s*([a-z-]+)\s*:\s*(.+)\s*$/.exec(op.arg);
        if (!m) return { filter: () => true };
        const prop = m[1];
        const valuePart = m[2].trim();
        const reMatch = /^\/(.*)\/([imsu]*)$/.exec(valuePart);
        let valueRe;
        try {
          valueRe = reMatch ? new RegExp(reMatch[1], reMatch[2]) : new RegExp(`^${valuePart.replace(/['"]/g, "")}$`);
        } catch {
          return { filter: () => true };
        }
        const pseudo = op.name === "matches-css-before" ? "::before" : op.name === "matches-css-after" ? "::after" : null;
        return { filter: (el) => {
          try {
            const style = pseudo
              ? getComputedStyle(el, pseudo)
              : getComputedStyle(el);
            const value = pseudo
              ? style.getPropertyValue("content") + style.getPropertyValue(prop)
              : style.getPropertyValue(prop);
            return valueRe.test(value);
          } catch {
            return false;
          }
        } };
      }
      case "xpath": {
        const expr = op.arg.trim().replace(/^['"]|['"]$/g, "");
        return { xpath: expr };
      }
      case "remove":
        return { action: "remove" };
      case "style":
        return { action: "style", value: op.arg.trim() };
      default:
        return { filter: () => true };
    }
  }

  const MAX_ELEMENTS_PER_RULE = 4000;

  function evaluateRule(rule) {
    if (rule.xpath) {
      try {
        const result = document.evaluate(rule.xpath, document, null, XPathResult.UNORDERED_NODE_SNAPSHOT_TYPE, null);
        for (let i = 0; i < result.snapshotLength && i < MAX_ELEMENTS_PER_RULE; i++) {
          applyAction(result.snapshotItem(i), rule.action);
        }
      } catch {
        /* invalid xpath */
      }
      return;
    }
    let nodes;
    try {
      nodes = document.querySelectorAll(rule.base);
    } catch {
      return;
    }
    const limit = Math.min(nodes.length, MAX_ELEMENTS_PER_RULE);
    const out = [];
    for (let i = 0; i < limit; i++) {
      let el = nodes[i];
      let ok = true;
      for (const op of rule.ops) {
        if (op.filter && !op.filter(el)) {
          ok = false;
          break;
        }
        if (op.map) {
          el = op.map(el);
          if (!el) {
            ok = false;
            break;
          }
        }
      }
      if (ok && el) out.push(el);
    }
    for (const el of out) applyAction(el, rule.action);
  }

  function applyAction(el, action) {
    if (!el || !el.style) return;
    if (action?.type === "remove") {
      el.remove();
      return;
    }
    if (action?.type === "style" && action.value) {
      el.style.cssText = `${el.style.cssText};${action.value}`;
      return;
    }
    el.style.setProperty("display", "none", "important");
  }

  /* ----------------------------------------------------------- lifecycle */

  let rules = [];
  let observer = null;
  let scheduled = false;

  function runAll() {
    for (const rule of rules) evaluateRule(rule);
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      runAll();
    });
  }

  function compileRules(payload) {
    const compiled = [];
    for (const item of payload.extended || []) {
      const { base, ops } = parseExtended(item.selector);
      if (!ops.length) continue;
      const compiledOps = ops.map(compileOp);
      let action = { type: "hide" };
      if (item.remove) action = { type: "remove" };
      else if (item.style) action = { type: "style", value: item.style.replace(/;\s*$/, "") + (item.style.includes("!important") ? "" : "") };
      // :remove() / :style() inside ops take precedence
      for (const op of compiledOps) {
        if (op.action === "remove") action = { type: "remove" };
        else if (op.action === "style") action = { type: "style", value: op.value };
      }
      compiled.push({ base: base || "*", ops: compiledOps, action });
    }
    for (const item of payload.cssInjectExt || []) {
      const { base, ops } = parseExtended(item.selector);
      if (!ops.length) continue;
      const action = item.remove
        ? { type: "remove" }
        : { type: "style", value: item.decls || "" };
      compiled.push({ base: base || "*", ops: ops.map(compileOp), action });
    }
    return compiled;
  }

  function startObserver() {
    if (observer) return;
    let timer = null;
    observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(schedule, 150);
    });
    observer.observe(document.documentElement || document, { childList: true, subtree: true });
  }

  (async () => {
    try {
      const response = await browser.runtime.sendMessage({
        type: "ads:cosmetics",
        payload: {
          host: location.hostname,
          path: location.pathname + location.search,
          url: location.href,
        },
      });
      if (!response?.ok || !response.data) return;
      const payload = response.data;
      if (payload.extendedFallbackCSS) {
        // Background could not insert USER CSS — fall back to a <style> tag.
        const style = document.createElement("style");
        style.id = "jads-fallback-style";
        style.textContent = payload.extendedFallbackCSS;
        (document.head || document.documentElement).appendChild(style);
      }
      rules = compileRules(payload);
      if (!rules.length) return;
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", schedule, { once: true });
      }
      schedule();
      startObserver();
    } catch {
      /* background still starting: the page simply stays unfiltered */
    }
  })();
})();
