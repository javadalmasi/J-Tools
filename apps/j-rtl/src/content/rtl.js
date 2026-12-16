/**
 * J RTL — Content Script (Firefox MV3).
 * Activates STRICTLY on supported AI platforms or user-added custom sites.
 * Sets bidirectional attributes & injects structural RTL + user manual CSS
 * without EVER touching font-family or bundling fonts (fonts belong to J Font).
 */
(() => {
  const STYLE_ID = "jtools-jrtl-style";
  const PROCESSED_ATTR = "data-jrtl-dir";
  const RTL_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
  const CODE_FENCE_RE = /```[\s\S]*?```/g;
  const INLINE_CODE_RE = /`[^`\n]+`/g;
  const URL_RE = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;
  const MATH_RE = /\$\$[\s\S]*?\$\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$[^$\n]+\$/g;

  const PRESERVE_SELECTORS = "code, pre, kbd, samp, var, .katex, .MathJax, .MathJax_Display, math, [data-math], mjx-container, svg, img, video, audio, canvas, iframe";
  const BLOCK_SELECTORS = "p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th, dt, dd, summary, figcaption, div";

  let activeConfig = null;
  let observer = null;
  let timer = null;

  function detectRTL(text, threshold = 0.25) {
    const cleaned = String(text || "")
      .replace(MATH_RE, " ")
      .replace(CODE_FENCE_RE, " ")
      .replace(INLINE_CODE_RE, " ")
      .replace(URL_RE, " ")
      .trim();
    if (cleaned.length < 2) return false;
    let rtl = 0;
    let sig = 0;
    for (const ch of cleaned) {
      if (RTL_RE.test(ch)) {
        rtl++;
        sig++;
      } else if (/[A-Za-z0-9]/.test(ch)) {
        sig++;
      }
    }
    return sig > 0 && rtl / sig >= threshold;
  }

  function applyStyle(css) {
    let tag = document.getElementById(STYLE_ID);
    if (!css) {
      if (tag) tag.remove();
      return;
    }
    if (!tag) {
      tag = document.createElement("style");
      tag.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(tag);
    }
    if (tag.textContent !== css) tag.textContent = css;
  }

  function clearProcessed() {
    document.querySelectorAll(`[${PROCESSED_ATTR}]`).forEach((node) => {
      node.removeAttribute(PROCESSED_ATTR);
      node.classList.remove("j-rtl-block");
    });
  }

  function processElement(node, cfg) {
    if (!node || node.nodeType !== 1) return;
    if (node.closest && node.closest(PRESERVE_SELECTORS)) return;

    if (node.matches("textarea, input[type=\"text\"], input[type=\"search\"], [contenteditable=\"true\"]")) {
      const txt = node.value !== undefined ? node.value : node.textContent;
      if (txt && detectRTL(txt, cfg.threshold)) {
        node.setAttribute("dir", "rtl");
        node.setAttribute(PROCESSED_ATTR, "rtl");
      } else {
        node.setAttribute("dir", "auto");
      }
      return;
    }

    const targets = [];
    if (node.matches && node.matches(BLOCK_SELECTORS)) targets.push(node);
    if (node.querySelectorAll) {
      node.querySelectorAll(BLOCK_SELECTORS).forEach((child) => targets.push(child));
    }

    for (const el of targets) {
      if (el.closest(PRESERVE_SELECTORS)) continue;
      // Skip pure structural wrapper divs containing child block tags
      if (el.tagName === "DIV" && el.querySelector(":scope > p, :scope > ul, :scope > ol, :scope > h1, :scope > h2, :scope > h3, :scope > pre")) {
        continue;
      }
      let txt = "";
      for (const ch of el.childNodes) {
        if (ch.nodeType === 3) txt += ch.textContent;
        else if (ch.nodeType === 1 && !ch.matches(PRESERVE_SELECTORS)) txt += ch.textContent || "";
      }
      if (detectRTL(txt, cfg.threshold)) {
        el.setAttribute("dir", "rtl");
        el.setAttribute(PROCESSED_ATTR, "rtl");
        el.classList.add("j-rtl-block");
      }
    }

    if (cfg.preserveMathLtr && node.querySelectorAll) {
      node.querySelectorAll(".katex, .MathJax, math, mjx-container, pre, code").forEach((m) => {
        if (!m.getAttribute("dir")) m.setAttribute("dir", "ltr");
      });
    }
  }

  function queryAllDeep(root, selector, out = []) {
    if (!root || typeof root.querySelectorAll !== "function") return out;
    try {
      root.querySelectorAll(selector).forEach((el) => out.push(el));
    } catch {
      return out;
    }
    const walker = root.querySelectorAll("*");
    for (const el of walker) {
      if (el.shadowRoot) queryAllDeep(el.shadowRoot, selector, out);
    }
    return out;
  }

  function scanPage() {
    if (!activeConfig?.active) return;
    const msgSels = activeConfig.messageSelectors || [];
    let roots = [];
    for (const sel of msgSels) {
      try {
        queryAllDeep(document, sel, roots);
      } catch {
        // Ignore invalid selector from user/remote profile
      }
    }
    if (!roots.length && document.body) roots = [document.body];
    for (const root of new Set(roots)) {
      processElement(root, activeConfig);
    }
    const inputSels = activeConfig.inputSelectors || ["textarea", "[contenteditable=\"true\"]"];
    for (const sel of inputSels) {
      try {
        queryAllDeep(document, sel, []).forEach((el) => processElement(el, activeConfig));
      } catch {
        // Ignore invalid selector
      }
    }
  }

  function scheduleScan() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(scanPage, 140);
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver((mutations) => {
      if (!activeConfig?.active) return;
      for (const m of mutations) {
        if (m.addedNodes?.length || m.type === "characterData") {
          scheduleScan();
          break;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    document.addEventListener("input", (e) => {
      if (activeConfig?.active && e.target?.matches?.("textarea, input[type=\"text\"], [contenteditable=\"true\"]")) {
        processElement(e.target, activeConfig);
      }
    });
  }

  function applyConfig(cfg) {
    activeConfig = cfg;
    if (!cfg?.active) {
      applyStyle("");
      clearProcessed();
      return;
    }
    applyStyle(cfg.css || "");
    if (cfg.autoRTL !== false) {
      scanPage();
      startObserver();
    }
  }

  function refreshFromBackground() {
    browser.runtime
      .sendMessage({ type: "rtl:configForUrl", payload: { url: location.href } })
      .then((res) => {
        if (res?.ok && res.data) applyConfig(res.data);
      })
      .catch(() => {});
  }

  const origPushState = history.pushState;
  const origReplaceState = history.replaceState;
  history.pushState = function (...args) {
    const ret = origPushState.apply(this, args);
    scheduleScan();
    return ret;
  };
  history.replaceState = function (...args) {
    const ret = origReplaceState.apply(this, args);
    scheduleScan();
    return ret;
  };
  window.addEventListener("popstate", refreshFromBackground);

  browser.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "rtl:reapply") applyConfig(msg.payload);
  });

  refreshFromBackground();
})();
