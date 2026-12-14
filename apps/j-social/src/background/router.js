/**
 * J Social Player — link router.
 *
 * While the extension is enabled, top-frame navigations to video pages of
 * every supported source (YouTube watch/shorts/live/youtu.be, Aparat /v/,
 * Namasha /v/, Tamasha /v/, Jabeh /v/, ifilo /v/, CafeVDo /video/{slug}/,
 * Varzesh3 /video/{id}/…) are sent to the extension's own watch page
 * instead. Firefox does not honour webRequest redirectUrl to
 * moz-extension:// URLs, so the navigation is replaced through
 * webNavigation.onBeforeNavigate + tabs.update with loadReplace (the
 * original history entry never lands). Embeds, playlists, music and every
 * other path are left untouched.
 */
import { URL_MATCHERS } from "../constants.js";

/**
 * @param {{getState: Function, onRedirect: Function}} options
 *   getState() → { settings, stats }
 *   onRedirect({source, id, from}) → void (stats bump)
 */
export function installRedirects({ getState, onRedirect }) {
  const handler = (details) => {
    if (details.frameId !== 0 || details.tabId === -1) return;
    const { settings } = getState();
    if (!settings.enabled) return;
    const target = buildTarget(details.url, settings);
    if (!target) return;
    onRedirect({ source: target.src, id: target.id, from: details.url });
    const url = new URL(browser.runtime.getURL("src/view/watch.html"));
    url.searchParams.set("src", target.src);
    url.searchParams.set("id", target.id);
    if (target.t !== undefined) url.searchParams.set("t", String(target.t));
    // loadReplace: the original entry never enters the tab history.
    browser.tabs
      .update(details.tabId, { url: url.href, loadReplace: true })
      .catch(() => { /* tab may have closed in the race */ });
  };

  browser.webNavigation.onBeforeNavigate.addListener(handler);
  return () => browser.webNavigation.onBeforeNavigate.removeListener(handler);
}

/** Redirect switch for a source given the settings shape. */
function redirectEnabled(src, settings) {
  if (src === "youtube") return settings.redirectYouTube !== false;
  if (src === "aparat") return settings.redirectAparat !== false;
  return (settings.redirectSites || {})[src] !== false;
}

/**
 * Decide whether a navigation should land on the extension watch page.
 * Pure function — unit tested directly.
 * @param {string} rawUrl
 * @param {object} settings
 * @returns {{src: string, id: string, t?: number} | null}
 */
export function buildTarget(rawUrl, settings) {
  for (const [src, matcher] of Object.entries(URL_MATCHERS)) {
    const hit = matcher(rawUrl);
    if (hit && redirectEnabled(src, settings)) {
      const out = { src, id: hit.id };
      if (src === "youtube" && settings.keepTime !== false && hit.t !== undefined) out.t = hit.t;
      return out;
    }
  }
  return null;
}
