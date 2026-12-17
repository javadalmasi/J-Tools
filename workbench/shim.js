/**
 * WebExtension `browser.*` preview shim injected ONLY by the local workbench server (`?preview=1`).
 * Connects each running extension iframe (popup or options) to the parent workbench's shared
 * live state so toggles, rules, profiles, filter lists, theme sync, and language changes work
 * seamlessly across both Popup and Settings views.
 */
(function () {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(
    (document.currentScript && document.currentScript.src.split("?")[1]) || "",
  );
  const appSlug = params.get("app") || "j-ads";
  const viewKind = params.get("view") || "options";

  // Keep window.close() harmless inside preview iframes
  window.close = function () {};

  function getWorkbench() {
    try {
      if (window.parent && window.parent.__JTOOLS_WORKBENCH__) {
        return window.parent.__JTOOLS_WORKBENCH__;
      }
    } catch {
      // Cross-origin fallback
    }
    return null;
  }

  const themeListeners = new Set();

  // Receive live Firefox Theme palette updates from the parent workbench
  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "workbench:themeUpdated") {
      const theme = msg.theme || {};
      for (const fn of themeListeners) {
        try {
          fn({ theme, windowId: 1 });
        } catch {
          // ignore listener errors
        }
      }
    }
  });

  // Allow parent workbench to trigger a clean reload when site or language changes globally
  window.__JTOOLS_APP__ = appSlug;
  window.__JTOOLS_VIEW__ = viewKind;

  window.browser = {
    runtime: {
      getURL(rel) {
        const clean = String(rel || "").replace(/^\/+/, "");
        return `/apps/${appSlug}/${clean}`;
      },
      openOptionsPage() {
        const wb = getWorkbench();
        if (wb && typeof wb.openOptions === "function") {
          wb.openOptions(appSlug);
        }
        return Promise.resolve();
      },
      async sendMessage(extIdOrMessage, maybeMessage) {
        const wb = getWorkbench();
        if (!wb || typeof wb.dispatchExtensionMessage !== "function") {
          return { ok: false, error: { message: "Workbench bridge unavailable" } };
        }
        let targetSlug = appSlug;
        let message = extIdOrMessage;
        if (typeof extIdOrMessage === "string" && maybeMessage && typeof maybeMessage === "object") {
          const matchNew = extIdOrMessage.match(/^jtools-([a-z0-9-]+)@jdevloper\.id$/i);
          if (matchNew) {
            targetSlug = `j-${matchNew[1].toLowerCase()}`;
          } else {
            targetSlug = extIdOrMessage.replace(/@jtools\.local$/i, "");
            if (targetSlug === "jfont") targetSlug = "j-font";
            if (targetSlug === "jrtl") targetSlug = "j-rtl";
          }
          message = maybeMessage;
        }
        try {
          const data = await wb.dispatchExtensionMessage(targetSlug, message?.type, message?.payload || {});
          return { ok: true, data };
        } catch (err) {
          return { ok: false, error: { message: err?.message || String(err) } };
        }
      },
    },
    theme: {
      async getCurrent() {
        const wb = getWorkbench();
        if (wb && typeof wb.getFirefoxTheme === "function") {
          return wb.getFirefoxTheme();
        }
        return {};
      },
      onUpdated: {
        addListener(fn) {
          if (typeof fn === "function") themeListeners.add(fn);
        },
        removeListener(fn) {
          themeListeners.delete(fn);
        },
      },
    },
    tabs: {
      async create(opts = {}) {
        const wb = getWorkbench();
        const url = String(opts.url || "");
        if (url.includes("/studio/") && wb && typeof wb.openStudio === "function") {
          const qIdx = url.indexOf("?");
          const hIdx = url.indexOf("#");
          const query = qIdx >= 0 ? url.slice(qIdx, hIdx >= 0 ? hIdx : undefined) : "";
          wb.openStudio(appSlug, query);
        } else if (url.includes("/options/index.html") && wb && typeof wb.openOptions === "function") {
          const slugMatch = url.match(/\/apps\/([^/]+)\//);
          const hashIdx = url.indexOf("#");
          const hash = hashIdx >= 0 ? url.slice(hashIdx) : "";
          wb.openOptions(slugMatch ? slugMatch[1] : appSlug, hash);
        }
        return { id: 99, url };
      },
      async query() {
        const wb = getWorkbench();
        const host = wb?.getActiveSite ? wb.getActiveSite() : "github.com";
        return [{ id: 1, active: true, url: `https://${host}/` }];
      },
    },
    storage: {
      local: {
        async get() {
          return {};
        },
        async set() {},
        async remove() {},
      },
    },
  };
})();
