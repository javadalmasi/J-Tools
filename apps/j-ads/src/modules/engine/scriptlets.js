/**
 * J ADS Blocker — AdGuard-compatible scriptlet library.
 *
 * The whole library lives inside one exported function (`jadsScriptletBootstrap`)
 * so it can be serialized by browser.scripting.executeScript into the page's
 * MAIN world at document start. `calls` is the array of
 * {name, args} entries produced by the cosmetic engine.
 *
 * Naming follows AdGuard; common uBO aliases are mapped.
 */

export const SCRIPTLET_ALIASES = {
  "ubo-set": "set-constant",
  "set": "set-constant",
  "ubo-acis.js": "abort-current-inline-script",
  "ubo-acs": "abort-current-script",
  "abort-current-script": "abort-current-inline-script",
  "ubo-aost": "abort-on-stack-trace",
  "ubo-aeld": "prevent-addEventListener",
  "ubo-aeld.js": "prevent-addEventListener",
  "aeld": "prevent-addEventListener",
  "ubo-aopw.js": "abort-on-property-write",
  "aopw": "abort-on-property-write",
  "aopr": "abort-on-property-read",
  "ubo-rmnt": "remove-node-text",
  "ubo-set-local-storage-item": "set-local-storage-item",
  "ubo-set-cookie": "set-cookie",
  "ubo-set-cookie-reload": "set-cookie-reload",
  "no-fetch": "prevent-fetch",
  "no-xhr": "prevent-xhr",
  "noeval": "prevent-eval-if",
  "no-setTimeout-if": "prevent-setTimeout",
  "setTimeout-defuser": "prevent-setTimeout",
  "no-setInterval-if": "prevent-setInterval",
  "no-requestAnimationFrame-if": "prevent-requestAnimationFrame",
  "window-open-defuser": "prevent-window-open",
  "nowo": "prevent-window-open",
  "no-document-write": "prevent-document-write",
  "cookie-remover": "remove-cookie",
  "ra": "remove-attr",
  "rc": "remove-class",
  "google-ima3.js": "google-ima3",
  "trusted-suppress-native-method": "prevent-suppress-native-method",
};

export function jadsScriptletBootstrap(calls) {
  const W = typeof window !== "undefined" ? window : globalThis;
  const HIT = () => {
    throw new ReferenceError("jads-scriptlet-abort");
  };

  /* ------------------------------------------------------------- helpers */

  function parsePropsToMatch(input) {
    if (!input) return null;
    const out = {};
    let sawPair = false;
    for (const pair of String(input).split(/\s+/)) {
      const eq = pair.indexOf(":");
      if (eq > 0) {
        out[pair.slice(0, eq)] = pair.slice(eq + 1);
        sawPair = true;
      }
    }
    // A bare string ("adsbygoogle") is shorthand for a URL substring match.
    if (!sawPair) out.url = String(input);
    return out;
  }

  function matchesProps(target, props) {
    if (!props) return true;
    const url = String(target && (target.url || target.__jadsUrl || ""));
    for (const [key, value] of Object.entries(props)) {
      if (key === "url" ? !url.includes(value) : String(target && target[key]) !== value) return false;
    }
    return true;
  }

  function getPath(root, path) {
    const parts = String(path).split(".");
    let obj = root;
    for (const part of parts.slice(0, -1)) {
      if (obj == null) return { obj: null, key: null };
      obj = obj[part];
    }
    return { obj, key: parts[parts.length - 1] };
  }

  function noopResult(kind) {
    if (kind === "json") return "{}";
    if (kind === "text") return "";
    if (kind === "arraybuffer") return new ArrayBuffer(0);
    return undefined;
  }

  function applyStyle(elements, decls) {
    for (const el of elements) {
      el.style.cssText = `${el.style.cssText};${decls}`;
    }
  }

  function queryAll(selector) {
    try {
      return Array.from(document.querySelectorAll(selector));
    } catch {
      return [];
    }
  }

  function deepQuery(root, selector, results) {
    results.push(...Array.from(root.querySelectorAll(selector)));
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) deepQuery(el.shadowRoot, selector, results);
    }
  }

  function setCookieRaw(name, value) {
    document.cookie = `${name}=${value}; path=/`;
  }

  /* --------------------------------------------------------- scriptlets */

  const LIB = {
    "set-constant"(chain, rawValue) {
      // Parse the value first (mirrors AdGuard value tokens).
      let value = rawValue;
      if (rawValue === "undefined") value = undefined;
      else if (rawValue === "true") value = true;
      else if (rawValue === "false") value = false;
      else if (rawValue === "null") value = null;
      else if (rawValue === "noopFunc") value = function () {};
      else if (rawValue === "trueFunc") value = function () { return true; };
      else if (rawValue === "falseFunc") value = function () { return false; };
      else if (rawValue === "emptyObj") value = {};
      else if (rawValue === "emptyArr") value = [];
      else if (rawValue === "emptyStr") value = "";
      else if (rawValue === "-1") value = -1;
      else if (/^\d+(\.\d+)?$/.test(String(rawValue))) value = Number(rawValue);

      const applyLeaf = (obj, path, val) => {
        let target = obj;
        for (const part of path.slice(0, -1)) {
          if (target == null) return;
          target = target[part];
        }
        if (target == null) return;
        let current = val;
        try {
          Object.defineProperty(target, path[path.length - 1], {
            get() {
              return current;
            },
            set(next) {
              current = next;
            },
            configurable: true,
          });
        } catch {
          try {
            target[path[path.length - 1]] = val;
          } catch {
            /* frozen */
          }
        }
      };

      const parts = String(chain).split(".");
      const key = parts.pop();
      if (!parts.length) {
        applyLeaf(W, [key], value);
        return;
      }
      // Deeper chains: trap the top-level slot so a later page assignment
      // (window.x = {...}) still receives the constant.
      const topKey = parts[0];
      const restPath = parts.slice(1).concat(key);
      let current;
      try {
        current = W[topKey];
      } catch {
        current = undefined;
      }
      try {
        Object.defineProperty(W, topKey, {
          configurable: true,
          get() {
            return current;
          },
          set(next) {
            current = next;
            if (next != null) applyLeaf(next, restPath, value);
          },
        });
      } catch {
        /* non-configurable slot */
      }
      if (current != null) applyLeaf(current, restPath, value);
    },

    "abort-on-property-read"(chain) {
      const parts = String(chain).split(".");
      const key = parts.pop();
      let base = W;
      for (const part of parts) {
        if (base == null) return;
        base = base[part];
      }
      try {
        const original = base[key];
        Object.defineProperty(base, key, {
          get() {
            HIT();
            return original;
          },
          configurable: true,
        });
      } catch {
        /* ignore */
      }
    },

    "abort-on-property-write"(chain) {
      const parts = String(chain).split(".");
      const key = parts.pop();
      let base = W;
      for (const part of parts) {
        if (base == null) return;
        base = base[part];
      }
      try {
        Object.defineProperty(base, key, {
          set() {
            HIT();
          },
          configurable: true,
        });
      } catch {
        /* ignore */
      }
    },

    "abort-current-inline-script"(property, search) {
      const { obj, key } = getPath(W, property);
      if (!obj || !key) return;
      let current = obj[key];
      let aborting = false;
      Object.defineProperty(obj, key, {
        get() {
          if (!aborting && matchesCaller(search)) HIT();
          return current;
        },
        set(next) {
          if (!aborting && matchesCaller(search)) HIT();
          current = next;
        },
        configurable: true,
      });
      function matchesCaller(needle) {
        if (!needle) return true;
        try {
          const stack = new Error().stack || "";
          return stack.includes(needle);
        } catch {
          return false;
        }
      }
      void aborting;
    },

    "abort-on-stack-trace"(chain, needle) {
      const parts = String(chain).split(".");
      const key = parts.pop();
      let base = W;
      for (const part of parts) {
        if (base == null) return;
        base = base[part];
      }
      try {
        const original = base[key];
        Object.defineProperty(base, key, {
          get() {
            const stack = new Error().stack || "";
            if (!needle || stack.includes(needle)) HIT();
            return original;
          },
          configurable: true,
        });
      } catch {
        /* ignore */
      }
    },

    "prevent-fetch"(propsToMatch, responseBody) {
      const nativeFetch = W.fetch;
      if (typeof nativeFetch !== "function") return;
      const props = parsePropsToMatch(propsToMatch);
      W.fetch = function (input, init) {
        const url = typeof input === "string" ? input : (input && input.url) || "";
        const target = { url, ...(init || {}) };
        if (!matchesProps(target, props)) return nativeFetch.apply(this, arguments);
        if (responseBody) {
          const body = /^json:/i.test(responseBody) ? responseBody.replace(/^json:/i, "") : responseBody;
          return Promise.resolve(new Response(body, { status: 200, statusText: "OK" }));
        }
        return Promise.resolve(new Response(noopResult("text"), { status: 200, statusText: "OK" }));
      };
    },

    "prevent-xhr"(propsToMatch, responseBody) {
      const nativeOpen = XMLHttpRequest.prototype.open;
      const nativeSend = XMLHttpRequest.prototype.send;
      const props = parsePropsToMatch(propsToMatch);
      XMLHttpRequest.prototype.open = function (method, url) {
        this.__jadsUrl = String(url || "");
        this.__jadsMethod = String(method || "GET");
        return nativeOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        if (matchesProps({ url: this.__jadsUrl, method: this.__jadsMethod }, props)) {
          if (responseBody) {
            Object.defineProperty(this, "responseText", { get: () => responseBody, configurable: true });
            Object.defineProperty(this, "response", { get: () => responseBody, configurable: true });
            Object.defineProperty(this, "responseXML", { get: () => null, configurable: true });
          }
          Object.defineProperty(this, "readyState", { get: () => 4, configurable: true });
          Object.defineProperty(this, "status", { get: () => 200, configurable: true });
          setTimeout(() => {
            if (typeof this.onreadystatechange === "function") this.onreadystatechange();
            this.dispatchEvent(new Event("readystatechange"));
            this.dispatchEvent(new ProgressEvent("load"));
            this.dispatchEvent(new ProgressEvent("loadend"));
          }, 1);
          return;
        }
        return nativeSend.apply(this, arguments);
      };
    },

    "prevent-window-open"(match, delay) {
      const nativeOpen = W.open;
      W.open = function (url) {
        if (match && !String(url || "").includes(match)) return nativeOpen.apply(this, arguments);
        if (delay) {
          setTimeout(() => void 0, Number(delay) || 0);
          return null;
        }
        return null;
      };
    },

    "prevent-setTimeout"(match, delay) {
      const nativeSetTimeout = W.setTimeout;
      W.setTimeout = function (callback, timeout) {
        const isFunc = typeof callback === "function";
        const source = isFunc ? String(callback) : String(callback);
        if (shouldPrevent(source, timeout)) return 0;
        return nativeSetTimeout.apply(this, arguments);
      };
      function shouldPrevent(source, timeout) {
        if (match && !source.includes(match)) return false;
        if (delay !== undefined && String(timeout) !== String(delay)) return false;
        return true;
      }
    },

    "prevent-setInterval"(match, delay) {
      const nativeSetInterval = W.setInterval;
      W.setInterval = function (callback, timeout) {
        const source = typeof callback === "function" ? String(callback) : String(callback);
        if (match && !source.includes(match)) return nativeSetInterval.apply(this, arguments);
        if (delay !== undefined && String(timeout) !== String(delay)) return nativeSetInterval.apply(this, arguments);
        return 0;
      };
    },

    "prevent-requestAnimationFrame"(match) {
      const nativeRAF = W.requestAnimationFrame;
      W.requestAnimationFrame = function (callback) {
        const source = typeof callback === "function" ? String(callback) : "";
        if (!match || source.includes(match)) return 0;
        return nativeRAF.apply(this, arguments);
      };
    },

    "prevent-addEventListener"(type, match) {
      const nativeAdd = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (name, listener) {
        if (name === type) {
          const source = typeof listener === "function" ? String(listener) : String(listener && listener.toString ? listener.toString() : "");
          if (!match || source.includes(match)) return;
        }
        return nativeAdd.apply(this, arguments);
      };
    },

    "prevent-eval-if"(needle) {
      const nativeEval = W.eval;
      W.eval = function (code) {
        if (!needle || String(code).includes(needle)) {
          return undefined;
        }
        return nativeEval.apply(this, arguments);
      };
    },

    "prevent-document-write"() {
      const nativeWrite = document.write.bind(document);
      const nativeOpen = document.open.bind(document);
      const nativeClose = document.close.bind(document);
      document.write = function () {};
      document.writeln = function () {};
      document.open = nativeOpen;
      document.close = nativeClose;
    },

    "prevent-element-src-loading"(tagName, match) {
      const patched = new Set(["script", "img", "iframe", "link", "video", "audio", "source"]);
      const tag = String(tagName || "").toLowerCase();
      if (!patched.has(tag)) return;
      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          for (const node of mutation.addedNodes) {
            if (node && node.tagName && node.tagName.toLowerCase() === tag && node.src && (!match || String(node.src).includes(match))) {
              node.src = "data:,";
              node.remove();
            }
          }
        }
      });
      observer.observe(document.documentElement || document, { childList: true, subtree: true });
    },

    "json-prune"(propsToRemove, requiredProps) {
      const props = String(propsToRemove || "").split(/\s+/).filter(Boolean);
      const required = String(requiredProps || "").split(/\s+/).filter(Boolean);
      const nativeStringify = JSON.stringify;
      const nativeParse = JSON.parse;
      const prune = (value) => {
        if (!value || typeof value !== "object") return value;
        let changed = false;
        const walk = (obj) => {
          if (!obj || typeof obj !== "object") return;
          for (const p of props) {
            if (p in obj) {
              delete obj[p];
              changed = true;
            }
          }
          for (const key of Object.keys(obj)) walk(obj[key]);
        };
        walk(value);
        return value;
      };
      JSON.parse = function (text) {
        const parsed = nativeParse.apply(this, arguments);
        if (required.length && !required.every((r) => r in parsed)) return parsed;
        return prune(parsed);
      };
      JSON.stringify = function (value) {
        if (value && typeof value === "object") {
          const requiredOk = !required.length || required.every((r) => r in value);
          if (requiredOk) prune(value);
        }
        return nativeStringify.apply(this, arguments);
      };
    },

    "set-cookie"(name, value) {
      setCookieRaw(name, value);
    },

    "set-cookie-reload"(name, value) {
      setCookieRaw(name, value);
      if (!/^about:/.test(W.location.href)) setTimeout(() => W.location.reload(), 50);
    },

    "trusted-set-cookie"(name, value) {
      setCookieRaw(name, value);
    },

    "trusted-set-cookie-reload"(name, value) {
      setCookieRaw(name, value);
      if (!/^about:/.test(W.location.href)) setTimeout(() => W.location.reload(), 50);
    },

    "set-local-storage-item"(key, value) {
      try {
        W.localStorage.setItem(key, value);
      } catch {
        /* ignore */
      }
    },

    "set-session-storage-item"(key, value) {
      try {
        W.sessionStorage.setItem(key, value);
      } catch {
        /* ignore */
      }
    },

    "trusted-set-local-storage-item"(key, value) {
      try {
        W.localStorage.setItem(key, value);
      } catch {
        /* ignore */
      }
    },

    "trusted-set-session-storage-item"(key, value) {
      try {
        W.sessionStorage.setItem(key, value);
      } catch {
        /* ignore */
      }
    },

    "remove-cookie"(match) {
      const re = match ? new RegExp(match) : null;
      const clean = () => {
        for (const cookie of document.cookie.split(";")) {
          const name = cookie.split("=")[0].trim();
          if (!re || re.test(name)) {
            document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
          }
        }
      };
      clean();
      setInterval(clean, 30000);
    },

    "remove-attr"(attrs, selector, behavior) {
      const list = String(attrs || "").split(/\s*,\s*/).filter(Boolean);
      const sel = selector || "";
      const apply = () => {
        const nodes = sel ? queryAll(sel) : [];
        const targets = nodes.length ? nodes : [];
        for (const node of targets) {
          for (const attr of list) node.removeAttribute(attr);
        }
        if (!sel) {
          for (const attr of list) document.documentElement && document.documentElement.removeAttribute(attr);
        }
      };
      if (String(behavior || "").includes("stay")) {
        const observer = new MutationObserver(apply);
        observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
      }
      const start = () => {
        apply();
        if (String(behavior || "").includes("stay")) return;
      };
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start, { once: true });
      } else {
        start();
      }
    },

    "remove-class"(classes, selector) {
      const list = String(classes || "").split(/\s*,\s*/).filter(Boolean);
      const sel = selector || "[class]";
      const apply = () => {
        for (const node of queryAll(sel)) {
          for (const cls of list) node.classList.remove(cls);
        }
      };
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", apply, { once: true });
      } else {
        apply();
      }
      const observer = new MutationObserver(apply);
      if (document.documentElement) {
        observer.observe(document.documentElement, { subtree: true, childList: true });
      }
    },

    "set-attr"(selector, attr, value) {
      for (const node of queryAll(selector)) {
        node.setAttribute(attr, value);
      }
    },

    "trusted-set-attr"(selector, attr, value) {
      for (const node of queryAll(selector)) {
        node.setAttribute(attr, value);
      }
    },

    "remove-node-text"(selector, textMatch) {
      const re = textMatch ? new RegExp(textMatch) : null;
      const apply = () => {
        for (const node of queryAll(selector)) {
          const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
          const texts = [];
          while (walker.nextNode()) texts.push(walker.currentNode);
          for (const text of texts) {
            if (!re || re.test(text.nodeValue || "")) text.nodeValue = "";
          }
        }
      };
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", apply, { once: true });
      } else {
        apply();
      }
      const observer = new MutationObserver(apply);
      if (document.documentElement) observer.observe(document.documentElement, { subtree: true, childList: true });
    },

    "trusted-replace-node-text"(selector, needle, replacement) {
      const re = new RegExp(needle, "g");
      const apply = () => {
        for (const node of queryAll(selector)) {
          const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
          const texts = [];
          while (walker.nextNode()) texts.push(walker.currentNode);
          for (const text of texts) {
            const next = (text.nodeValue || "").replace(re, replacement);
            if (next !== text.nodeValue) text.nodeValue = next;
          }
        }
      };
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", apply, { once: true });
      } else {
        apply();
      }
      const observer = new MutationObserver(apply);
      if (document.documentElement) observer.observe(document.documentElement, { subtree: true, childList: true });
    },

    "adjust-setTimeout"(needle, delay, boost) {
      const nativeSetTimeout = W.setTimeout;
      const newDelay = delay !== undefined ? Number(delay) : undefined;
      const boostFactor = boost !== undefined ? Number(boost) : 0.5;
      W.setTimeout = function (callback, timeout) {
        const source = typeof callback === "function" ? String(callback) : String(callback);
        if (needle && source.includes(needle)) {
          const adjusted = newDelay !== undefined ? newDelay : Math.max(1, Number(timeout) * boostFactor);
          return nativeSetTimeout.call(this, callback, adjusted);
        }
        return nativeSetTimeout.apply(this, arguments);
      };
    },

    "adjust-setInterval"(needle, delay, boost) {
      const nativeSetInterval = W.setInterval;
      const newDelay = delay !== undefined ? Number(delay) : undefined;
      const boostFactor = boost !== undefined ? Number(boost) : 0.5;
      W.setInterval = function (callback, timeout) {
        const source = typeof callback === "function" ? String(callback) : String(callback);
        if (needle && source.includes(needle)) {
          const adjusted = newDelay !== undefined ? newDelay : Math.max(1, Number(timeout) * boostFactor);
          return nativeSetInterval.call(this, callback, adjusted);
        }
        return nativeSetInterval.apply(this, arguments);
      };
    },

    "trusted-click-element"(selector, delay) {
      const click = () => {
        try {
          const node = document.querySelector(selector);
          if (node) node.click();
        } catch {
          /* ignore */
        }
      };
      const wait = delay ? Number(String(delay).replace(/[^0-9]/g, "")) || 0 : 100;
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => setTimeout(click, wait), { once: true });
      } else {
        setTimeout(click, wait);
      }
    },

    "trusted-set-constant"(chain, value) {
      LIB["set-constant"](chain, value);
    },

    "href-sanitizer"(selector) {
      const apply = () => {
        for (const node of queryAll(selector || "a[href^='/away?'], a[href*='redirect']")) {
          try {
            const url = new URL(node.getAttribute("href"), W.location.href);
            const real = url.searchParams.get("url") || url.searchParams.get("u") || url.searchParams.get("redirect");
            if (real && /^https?:/i.test(real)) node.setAttribute("href", real);
          } catch {
            /* ignore */
          }
        }
      };
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", apply, { once: true });
      } else {
        apply();
      }
      const observer = new MutationObserver(apply);
      if (document.documentElement) observer.observe(document.documentElement, { subtree: true, childList: true });
    },

    "hide-in-shadow-dom"(selector) {
      const apply = () => {
        const results = [];
        deepQuery(document, selector, results);
        applyStyle(results, "display:none!important;");
      };
      if (document.documentElement) {
        apply();
        const observer = new MutationObserver(apply);
        observer.observe(document.documentElement, { subtree: true, childList: true });
      }
    },

    "remove-in-shadow-dom"(selector) {
      const apply = () => {
        const results = [];
        deepQuery(document, selector, results);
        for (const node of results) node.remove();
      };
      if (document.documentElement) {
        apply();
        const observer = new MutationObserver(apply);
        observer.observe(document.documentElement, { subtree: true, childList: true });
      }
    },

    "inject-css-in-shadow-dom"(css) {
      if (!css) return;
      const style = document.createElement("style");
      style.textContent = css;
      const inject = (root) => {
        try {
          root.appendChild(style.cloneNode(true));
        } catch {
          /* ignore */
        }
        for (const el of root.querySelectorAll("*")) {
          if (el.shadowRoot) inject(el.shadowRoot);
        }
      };
      const apply = () => inject(document);
      if (document.documentElement) {
        apply();
        const observer = new MutationObserver(apply);
        observer.observe(document.documentElement, { subtree: true, childList: true });
      }
    },

    "nowebrtc"() {
      const rtc = W.RTCPeerConnection;
      if (!rtc) return;
      W.RTCPeerConnection = function () {
        HIT();
      };
      W.RTCPeerConnection.prototype = rtc.prototype;
      W.webkitRTCPeerConnection = W.RTCPeerConnection;
    },

    "google-ima3"() {
      const ima = (W.google = W.google || {}).ima = W.google && W.google.ima ? W.google.ima : {};
      const noop = function () {};
      class FakeAdsManager {
        init() {}
        start() {}
        destroy() {}
        resize() {}
        getRemainingTime() {
          return 0;
        }
        setVolume() {}
        addEventListener(type, listener) {
          if (type === "content_pause_requested" || type === "all_ads_completed") {
            setTimeout(() => listener({ type }), 1);
          }
        }
        removeEventListener() {}
      }
      class FakeAdsLoader {
        constructor() {
          this.settings = new ima.AdsRenderingSettings();
        }
        addEventListener(type, listener) {
          if (type === "ads_manager_loaded") {
            setTimeout(
              () =>
                listener({
                  getAdsManager: () => new FakeAdsManager(),
                }),
              1,
            );
          }
        }
        removeEventListener() {}
        requestAds() {}
        contentComplete() {}
        destroy() {}
      }
      ima.AdsRenderingSettings = ima.AdsRenderingSettings || class {};
      ima.AdsRequest = class {};
      ima.AdsResponse = class {};
      ima.AdDisplayContainer = class {
        initialize() {}
        destroy() {}
      };
      ima.AdsLoader = FakeAdsLoader;
      ima.AdsManagerLoadedEvent = class {};
      ima.AdEvent = { Type: { ALL_ADS_COMPLETED: "all_ads_completed", CONTENT_PAUSE_REQUESTED: "content_pause_requested" } };
      ima.AdErrorEvent = class {};
      ima.settings = ima.settings || { setLocale: noop };
    },

    "prevent-suppress-native-method"(methodPath, signature) {
      /* best-effort alias: keep the native method untouched */
      void methodPath;
      void signature;
    },
  };

  /* ------------------------------------------------------------- runner */

  const ALIASES = {
    "ubo-set": "set-constant",
    "set": "set-constant",
    "ubo-acis.js": "abort-current-inline-script",
    "ubo-acs": "abort-current-inline-script",
    "abort-current-script": "abort-current-inline-script",
    "ubo-aost": "abort-on-stack-trace",
    "ubo-aeld": "prevent-addEventListener",
    "ubo-aeld.js": "prevent-addEventListener",
    "aeld": "prevent-addEventListener",
    "ubo-aopw.js": "abort-on-property-write",
    "aopw": "abort-on-property-write",
    "aopr": "abort-on-property-read",
    "ubo-rmnt": "remove-node-text",
    "ubo-set-local-storage-item": "set-local-storage-item",
    "ubo-set-cookie": "set-cookie",
    "ubo-set-cookie-reload": "set-cookie-reload",
    "no-fetch": "prevent-fetch",
    "no-xhr": "prevent-xhr",
    "noeval": "prevent-eval-if",
    "no-setTimeout-if": "prevent-setTimeout",
    "setTimeout-defuser": "prevent-setTimeout",
    "no-setInterval-if": "prevent-setInterval",
    "no-requestAnimationFrame-if": "prevent-requestAnimationFrame",
    "window-open-defuser": "prevent-window-open",
    "nowo": "prevent-window-open",
    "no-document-write": "prevent-document-write",
    "cookie-remover": "remove-cookie",
    "ra": "remove-attr",
    "rc": "remove-class",
    "google-ima3.js": "google-ima3",
    "ublock-ubo": "noopFunc",
  };

  try {
    for (const call of Array.isArray(calls) ? calls : []) {
      if (!call || !call.name) continue;
      const name = ALIASES[call.name] || call.name;
      const fn = LIB[name];
      if (typeof fn !== "function") continue;
      try {
        fn(...(call.args || []));
      } catch {
        /* a failing scriptlet must not stop the others */
      }
    }
  } catch {
    /* never break the page */
  }
}
