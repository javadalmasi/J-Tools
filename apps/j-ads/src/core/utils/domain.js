/**
 * Public Suffix List parser and domain matching.
 * The bundled list comes from https://publicsuffix.org/list/public_suffix_list.dat
 * (MPL 2.0). Parsing happens once per extension session.
 */

/**
 * @param {string} text
 */
export function createPublicSuffixList(text) {
  const rules = new Set();
  const exceptions = new Set();
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("//")) continue;
    const rule = line.split(/\s+/)[0].toLowerCase();
    if (!rule) continue;
    if (rule.startsWith("!")) exceptions.add(rule.slice(1));
    else rules.add(rule);
  }

  /**
   * @param {string} host
   * @returns {string|null}
   */
  function publicSuffix(host) {
    const h = normalizeHostname(host);
    if (!h || isIPAddress(h)) return null;
    const labels = h.split(".");
    for (let i = 0; i < labels.length; i++) {
      const candidate = labels.slice(i).join(".");
      if (exceptions.has(candidate)) return labels.slice(i + 1).join(".") || null;
      if (rules.has(candidate)) return candidate;
      if (i < labels.length - 1) {
        const wildcard = "*." + labels.slice(i + 1).join(".");
        if (rules.has(wildcard)) return labels.slice(i).join(".");
      }
    }
    return labels[labels.length - 1];
  }

  /**
   * The registrable domain is the public suffix plus one label.
   * @param {string} host
   * @returns {string|null}
   */
  function registrableDomain(host) {
    const h = normalizeHostname(host);
    if (!h || isIPAddress(h)) return h || null;
    const ps = publicSuffix(h);
    if (!ps) return h;
    const psLabels = ps.split(".");
    const labels = h.split(".");
    if (labels.length <= psLabels.length) return null;
    return labels.slice(-(psLabels.length + 1)).join(".");
  }

  return { publicSuffix, registrableDomain, size: rules.size + exceptions.size };
}

/** @param {string} value */
export function normalizeHostname(value) {
  if (!value || typeof value !== "string") return "";
  let v = value.trim().toLowerCase();
  if (!v) return "";
  if (v.includes("://")) {
    try {
      v = new URL(v).hostname;
    } catch {
      return "";
    }
  } else if (/^[0-9a-f:.]+$/.test(v) && v.includes(":")) {
    // Bare IPv6 literal (possibly bracketed).
    return v.replace(/^\[|\]$/g, "");
  } else {
    v = v.split("/")[0].split("?")[0].split("#")[0].split(":")[0];
  }
  v = v.replace(/\.+$/, "").replace(/^\[|\]$/g, "");
  if (v.includes(":")) return /^[0-9a-f:]+$/.test(v) ? v : "";
  if (!/^[a-z0-9.\-_~%]+$/.test(v)) return "";
  if (v.length > 253) return "";
  return v;
}

/** @param {string} host */
export function isIPAddress(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
}

/**
 * Validate a user-entered domain / hostname.
 * @param {string} value
 * @returns {{ok: true, host: string} | {ok: false, error: string}}
 */
export function validateHost(value) {
  const host = normalizeHostname(value);
  if (!host) return { ok: false, error: "دامنه معتبر نیست." };
  if (host.length < 3 || !host.includes(".")) {
    if (!isIPAddress(host)) return { ok: false, error: "دامنه باید شامل نقطه باشد." };
  }
  return { ok: true, host };
}

/**
 * Match a hostname against a rule with a real domain boundary.
 * `notexample.com` must never match `example.com`.
 * @param {string} host
 * @param {string} ruleHost
 * @param {"exact"|"subdomains"} mode
 */
export function hostMatchesRule(host, ruleHost, mode) {
  const h = normalizeHostname(host);
  const r = normalizeHostname(ruleHost);
  if (!h || !r) return false;
  if (mode === "subdomains") {
    return h === r || h.endsWith("." + r);
  }
  return h === r;
}

/**
 * @param {string} host
 * @returns {string} best-effort eTLD+1 without the PSL (used only as fallback)
 */
export function fallbackRegistrableDomain(host) {
  const h = normalizeHostname(host);
  if (!h) return "";
  const labels = h.split(".");
  if (labels.length <= 2) return h;
  return labels.slice(-2).join(".");
}
