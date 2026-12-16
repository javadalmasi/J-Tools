/**
 * J Social MV3 content script.
 * Applies distraction-free Focus Mode CSS on supported social platforms and responds
 * to page inspection requests so the user can send any page/video directly to Vidstack Studio.
 */
(function () {
  const STYLE_ID = "j-social-focus-style";

  function applyCss(css) {
    let styleEl = document.getElementById(STYLE_ID);
    if (!css) {
      if (styleEl) styleEl.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = css;
  }

  async function refresh() {
    try {
      const res = await browser.runtime.sendMessage({
        type: "social:cssForUrl",
        payload: { url: location.href },
      });
      if (res?.ok && typeof res.data?.css === "string") {
        applyCss(res.data.css);
      }
    } catch {
      // Extension context may be reloading
    }
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "social:applyCss") {
      applyCss(msg.payload?.css || "");
      return Promise.resolve({ ok: true });
    }
    if (msg?.type === "social:inspectPage") {
      const video = document.querySelector("video");
      const mediaSrc = video?.currentSrc || video?.src || location.href;
      return Promise.resolve({
        ok: true,
        data: {
          title: document.title || location.hostname,
          url: location.href,
          mediaSrc,
        },
      });
    }
    return undefined;
  });

  refresh();
})();
