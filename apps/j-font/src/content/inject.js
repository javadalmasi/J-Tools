/**
 * J Font content script — injects the resolved font stylesheet at document_start
 * and reacts to live setting updates from background.
 */
(function () {
  const STYLE_ID = "j-font-injected-style";

  function applyCss(css) {
    let style = document.getElementById(STYLE_ID);
    if (!css) {
      if (style) style.remove();
      return;
    }
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = css;
  }

  async function refresh() {
    try {
      const res = await browser.runtime.sendMessage({
        type: "font:cssForUrl",
        payload: { url: location.href },
      });
      if (res?.ok) applyCss(res.data?.css || "");
    } catch {
      // Extension context may be reloading
    }
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "font:reapply") {
      applyCss(msg.css || "");
    }
  });

  refresh();
})();
