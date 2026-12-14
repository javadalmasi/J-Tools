/**
 * Technology icon mapping.
 *
 * Every technology in the bundled database has a matching SVG under
 * src/assets/technology-icons/<id>.svg — the set is derived from the
 * Wappalyzer add-on icon set and the Simple Icons project (CC0-1.0);
 * technologies without a brand icon fall back to a colored monogram
 * tile generated for the J Tools family. Icons never load from the network.
 */

/** Cache of monogram data URIs. */
const monogramCache = new Map();

/**
 * Resolve the icon URL for a technology record.
 * @param {{id: string, name?: string, color?: string}} tech
 * @param {() => string} [getUrl] runtime.getURL (injected for tests)
 * @returns {string} icon URL (bundled SVG or monogram data URI)
 */
export function technologyIconUrl(tech, getUrl) {
  const id = String(tech?.id || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  if (id) {
    const get = getUrl || ((p) => (typeof browser !== "undefined" ? browser.runtime.getURL(p) : p));
    return get(`src/assets/technology-icons/${id}.svg`);
  }
  return monogramIcon(tech);
}

/**
 * Colored monogram fallback.
 * @param {{name?: string, color?: string}} tech
 */
export function monogramIcon(tech) {
  const letter = String(tech?.name || "?").trim().charAt(0).toUpperCase();
  const color = /^#[0-9a-f]{6}$/i.test(tech?.color || "") ? tech.color : "#5b5b66";
  const cacheKey = `${letter}|${color}`;
  if (monogramCache.has(cacheKey)) return monogramCache.get(cacheKey);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">` +
    `<rect width="64" height="64" rx="14" fill="${color}"/>` +
    `<text x="32" y="43" font-family="Vazirmatn, Arial, sans-serif" font-size="34" font-weight="700" ` +
    `fill="#ffffff" text-anchor="middle">${letter}</text></svg>`;
  const uri = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  monogramCache.set(cacheKey, uri);
  return uri;
}
