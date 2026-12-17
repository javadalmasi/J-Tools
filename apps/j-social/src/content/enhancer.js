/**
 * J Social MV3 content script:
 *  - Applies distraction-free Focus Mode CSS on supported platforms
 *  - Inspects active page video elements on request
 *  - Optional capture-phase smart link interception opening supported video URLs in Vidstack Studio
 *    with bypass guard (`jsocial_bypass=1`), modifier preservation, and non-video/download exclusion
 */
(function () {
  const STYLE_ID = "j-social-focus-style";
  let interceptConfig = { interceptEnabled: true, interceptDomains: {} };

  const VIDEO_HOSTS = [
    "youtube.com",
    "youtu.be",
    "vimeo.com",
    "aparat.com",
    "namasha.com",
    "ifilo.net",
    "tamasha.com",
    "jabeh.com",
    "cafevdo.zarebin.ir",
    "cafevdo.ir",
    "cafevdo.com",
    "cafevideo.ir",
    "video.varzesh3.ir",
    "video.varzesh3.com",
  ];

  const NON_VIDEO_PATH_RE = /^\/(?:channel|c|user|@[^/]+|playlist|playlists|feed|explore|shorts\/?$|search|results|settings|account|login|signup|about|help|terms|privacy|tag|category|categories)(?:\/|$)/i;
  const DOWNLOAD_RE = /(?:\/download\/|[?&](?:dl|download)=1(?:&|$))/i;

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

  function domainEnabled(host) {
    if (interceptConfig.interceptEnabled === false) return false;
    const h = String(host || "").replace(/^www\./, "").toLowerCase();
    const map = interceptConfig.interceptDomains || {};
    if (Object.prototype.hasOwnProperty.call(map, h)) return Boolean(map[h]);
    for (const [k, v] of Object.entries(map)) {
      const clean = String(k).replace(/^www\./, "").toLowerCase();
      if (h === clean || h.endsWith(`.${clean}`)) return Boolean(v);
    }
    return true;
  }

  function matchesVideoLink(a, ev) {
    if (!a || !a.href) return null;
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey || ev.button !== 0) return null;
    if (a.hasAttribute("download")) return null;
    const rawHref = a.getAttribute("href") || "";
    if (!rawHref || rawHref.startsWith("#") || /^(?:javascript|mailto|tel):/i.test(rawHref)) return null;
    if (location.href.includes("/studio/") || location.protocol === "moz-extension:") return null;

    let parsed;
    try {
      parsed = new URL(a.href, location.href);
    } catch {
      return null;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.searchParams.get("jsocial_bypass") === "1") return null;
    if (DOWNLOAD_RE.test(parsed.pathname + parsed.search)) return null;
    if (NON_VIDEO_PATH_RE.test(parsed.pathname)) return null;

    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (!domainEnabled(host)) return null;
    if (!VIDEO_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return null;

    if (host.includes("youtube.com")) {
      const hasVid = parsed.searchParams.get("v") || /^\/(?:shorts|live|embed)\/[^/]+/.test(parsed.pathname);
      return hasVid ? parsed.href : null;
    }
    if (host === "youtu.be") return parsed.pathname.length > 2 ? parsed.href : null;
    if (host.includes("vimeo.com")) return /\/\d{4,}/.test(parsed.pathname) ? parsed.href : null;
    return /\/(?:v|video|watch)\/[^/?#]+|[?&](?:v|id)=[^&]+/i.test(parsed.pathname + parsed.search) ? parsed.href : null;
  }

  document.addEventListener(
    "click",
    (ev) => {
      if (interceptConfig.interceptEnabled === false) return;
      const target = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
      const matchedUrl = matchesVideoLink(target, ev);
      if (!matchedUrl) return;
      ev.preventDefault();
      ev.stopPropagation();
      browser.runtime
        .sendMessage({ type: "social:openStudio", payload: { url: matchedUrl, title: (target.textContent || "").trim() } })
        .catch(() => {
          location.assign(matchedUrl);
        });
    },
    true,
  );

  async function refresh() {
    try {
      const res = await browser.runtime.sendMessage({
        type: "social:cssForUrl",
        payload: { url: location.href },
      });
      if (res?.ok) {
        if (typeof res.data?.css === "string") applyCss(res.data.css);
        if (res.data?.intercept) interceptConfig = res.data.intercept;
      }
    } catch {
      // Extension context may be reloading
    }
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "social:applyCss") {
      applyCss(msg.payload?.css || "");
      if (msg.payload?.intercept) interceptConfig = msg.payload.intercept;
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
