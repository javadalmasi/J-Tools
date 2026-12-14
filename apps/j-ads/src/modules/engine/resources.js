/**
 * J ADS Blocker — redirect resource registry (uBO/AdGuard-compatible names).
 * Files live under src/redirects/ and are exposed as web-accessible.
 */

const BASE = "src/redirects/";

export const REDIRECT_RESOURCES = {
  // noop text/js
  noopjs: { file: "noop.js", type: "application/javascript" },
  "noop.js": { file: "noop.js", type: "application/javascript" },
  nooptext: { file: "noop.txt", type: "text/plain" },
  "noop.txt": { file: "noop.txt", type: "text/plain" },
  noopcss: { file: "noop.css", type: "text/css" },
  "noop.css": { file: "noop.css", type: "text/css" },
  noopjson: { file: "noop.json", type: "application/json" },
  "noop.json": { file: "noop.json", type: "application/json" },
  noopframe: { file: "noop.html", type: "text/html" },
  "noop.html": { file: "noop.html", type: "text/html" },
  // media
  noopmp4: { file: "noop.mp4", type: "video/mp4" },
  "noopmp4-1s": { file: "noopmp4-1s.mp4", type: "video/mp4" },
  "noop-1s.mp4": { file: "noopmp4-1s.mp4", type: "video/mp4" },
  noopmp3: { file: "noop.mp3", type: "audio/mpeg" },
  blankmp3: { file: "noop.mp3", type: "audio/mpeg" },
  "noopmp3-0.1s": { file: "noopmp3-0.1s.mp3", type: "audio/mpeg" },
  "blank-0.1s.mp3": { file: "noopmp3-0.1s.mp3", type: "audio/mpeg" },
  // images
  "1x1.gif": { file: "1x1.gif", type: "image/gif" },
  "1x1-transparent.gif": { file: "1x1.gif", type: "image/gif" },
  "2x2.png": { file: "2x2.png", type: "image/png" },
  "3x3.png": { file: "3x3.png", type: "image/png" },
  "32x32.png": { file: "32x32.png", type: "image/png" },
  // xml
  "noop-vmap1.xml": { file: "noop-vmap1.xml", type: "application/xml" },
  noopvmap: { file: "noop-vmap1.xml", type: "application/xml" },
  noopvast: { file: "noopvast.xml", type: "application/xml" },
  "noop-vast2.xml": { file: "noopvast.xml", type: "application/xml" },
  // ad-server stubs (original implementations of this project)
  "google-analytics": { file: "google-analytics.js", type: "application/javascript" },
  "google-analytics-analytics.js": { file: "google-analytics.js", type: "application/javascript" },
  "googlesyndication-adsbygoogle": { file: "googlesyndication-adsbygoogle.js", type: "application/javascript" },
  adsbygoogle: { file: "googlesyndication-adsbygoogle.js", type: "application/javascript" },
  "googletagservices-gpt": { file: "googletagservices-gpt.js", type: "application/javascript" },
  gpt: { file: "googletagservices-gpt.js", type: "application/javascript" },
  "google-ima3": { file: "google-ima3.js", type: "application/javascript" },
  "google-ima3.js": { file: "google-ima3.js", type: "application/javascript" },
};

/**
 * Resolve a redirect token to a moz-extension URL.
 * @param {string} token
 * @param {() => string} getURL browser.runtime.getURL
 * @returns {string|null}
 */
export function redirectURL(token, getURL) {
  const resource = REDIRECT_RESOURCES[String(token || "").trim()];
  if (!resource) return null;
  try {
    return getURL(BASE + resource.file);
  } catch {
    return null;
  }
}

/** Known redirect tokens (for validation + options UI). */
export function knownRedirectTokens() {
  return Object.keys(REDIRECT_RESOURCES);
}
