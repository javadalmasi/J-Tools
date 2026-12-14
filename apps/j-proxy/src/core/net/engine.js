/**
 * Pure smart-routing decision pipeline — the single source of truth shared
 * by the background request listener, the popup site chip and the tests.
 *
 * Evaluation order (first match wins), only while the proxy is ON:
 *   1. local network (when skipLocal)          -> direct
 *   2. forced domain list                      -> proxy
 *   3. exempt domain list                      -> direct
 *   4. forced IP range                         -> proxy
 *   5. exempt IP range                         -> direct
 *   6. forced country                          -> proxy
 *   7. exempt country                          -> direct
 *   8. forced ASN                              -> proxy
 *   9. exempt ASN                              -> direct
 *  10. default                                 -> proxy
 *
 * When the proxy is OFF everything connects directly and no rule (and no
 * DNS query) is evaluated at all.
 */
import { normalizeHostname, isIPAddress } from "../utils/domain.js";
import { parseIP } from "../utils/ip.js";
import { matchCIDRList } from "./cidr.js";

/**
 * @typedef {object} RoutingRules
 * @property {{force: string[], exempt: string[]}} domains
 * @property {{force: string[], exempt: string[]}} countries
 * @property {{force: {cidr: string}[], exempt: {cidr: string}[]}} ipRanges
 * @property {{force: {asn: number}[], exempt: {asn: number}[]}} asn
 */

/** @param {string} host @param {string[]} entries */
export function matchDomainList(host, entries) {
  const target = normalizeHostname(host);
  if (!target) return null;
  for (const entry of entries) {
    const rule = normalizeHostname(String(entry || ""));
    if (!rule) continue;
    if (target === rule || target.endsWith("." + rule)) return rule;
  }
  return null;
}

/**
 * Merge incoming domains into an existing list (normalized, de-duplicated,
 * insertion order preserved). Used by the package import.
 * @param {string[]} existing
 * @param {string[]} incoming
 * @returns {{list: string[], added: string[], skipped: number}}
 */
export function mergeDomainList(existing, incoming) {
  const set = new Set(
    (Array.isArray(existing) ? existing : []).map((d) => normalizeHostname(String(d || ""))).filter(Boolean),
  );
  const added = [];
  for (const raw of Array.isArray(incoming) ? incoming : []) {
    const domain = normalizeHostname(String(raw || ""));
    if (!domain || set.has(domain)) continue;
    set.add(domain);
    added.push(domain);
  }
  return { list: [...set], added, skipped: (incoming || []).length - added.length };
}

/**
 * Does this rule set need the destination IP (DNS + geo) at all?
 * @param {RoutingRules} rules
 */
export function needsDestinationIP(rules) {
  return (
    rules.ipRanges.force.length > 0 ||
    rules.ipRanges.exempt.length > 0 ||
    rules.countries.force.length > 0 ||
    rules.countries.exempt.length > 0 ||
    rules.asn.force.length > 0 ||
    rules.asn.exempt.length > 0
  );
}

/** Which geo databases do these rules need? @param {RoutingRules} rules */
export function requiredGeoKinds(rules) {
  const country = rules.countries.force.length > 0 || rules.countries.exempt.length > 0;
  const asn = rules.asn.force.length > 0 || rules.asn.exempt.length > 0;
  return { country, asn };
}

/**
 * @typedef {object} DecisionInput
 * @property {boolean} proxyEnabled
 * @property {boolean} configured
 * @property {boolean} skipLocal
 * @property {string} host
 * @property {RoutingRules} rules
 * @property {{force: import("./cidr.js").CIDREntry[], exempt: import("./cidr.js").CIDREntry[]}} parsedRanges
 * @property {import("../utils/ip.js").ParsedIP|null} destinationIP resolved or literal IP (null = unknown)
 * @property {{cc: string|null, asn: number|null}} geo country/ASN of destinationIP
 */

/**
 * @typedef {object} Decision
 * @property {boolean} useProxy
 * @property {string} reason machine-readable reason code
 * @property {string} matched the rule value that matched ("" when none)
 */

/**
 * @param {DecisionInput} input
 * @returns {Decision}
 */
export function decide(input) {
  const { proxyEnabled, configured, skipLocal, host, rules, parsedRanges, destinationIP, geo } = input;
  if (!proxyEnabled || !configured) {
    return { useProxy: false, reason: "proxy-off", matched: "" };
  }
  const target = normalizeHostname(host);
  if (!target) return { useProxy: false, reason: "invalid-host", matched: "" };

  if (skipLocal && isLocalAddress(target)) {
    return { useProxy: false, reason: "local", matched: target };
  }

  const forcedDomain = matchDomainList(target, rules.domains.force);
  if (forcedDomain) return { useProxy: true, reason: "forced-domain", matched: forcedDomain };

  const exemptDomain = matchDomainList(target, rules.domains.exempt);
  if (exemptDomain) return { useProxy: false, reason: "exempt-domain", matched: exemptDomain };

  if (destinationIP) {
    const forcedRange = matchCIDRList(destinationIP, parsedRanges.force);
    if (forcedRange) return { useProxy: true, reason: "forced-ip", matched: forcedRange };

    const exemptRange = matchCIDRList(destinationIP, parsedRanges.exempt);
    if (exemptRange) return { useProxy: false, reason: "exempt-ip", matched: exemptRange };

    if (geo.cc) {
      const cc = geo.cc.toUpperCase();
      if (rules.countries.force.map((c) => String(c).toUpperCase()).includes(cc)) {
        return { useProxy: true, reason: "forced-country", matched: cc };
      }
      if (rules.countries.exempt.map((c) => String(c).toUpperCase()).includes(cc)) {
        return { useProxy: false, reason: "exempt-country", matched: cc };
      }
    }

    if (geo.asn != null) {
      if (rules.asn.force.some((entry) => Number(entry.asn) === geo.asn)) {
        return { useProxy: true, reason: "forced-asn", matched: "AS" + geo.asn };
      }
      if (rules.asn.exempt.some((entry) => Number(entry.asn) === geo.asn)) {
        return { useProxy: false, reason: "exempt-asn", matched: "AS" + geo.asn };
      }
    }
  }

  return { useProxy: true, reason: "default", matched: "" };
}

/** Local-address check shared by the engine and the popup notes. */
export function isLocalAddress(host) {
  const h = host.toLowerCase().trim();
  if (h.includes(":") && !h.includes(".")) {
    // Bare IPv6 literal.
    const v6 = parseIP(h);
    if (v6) {
      const b = v6.bytes;
      if (b.subarray(0, 15).every((x) => x === 0) && b[15] === 1) return true; // ::1
      if ((b[0] & 0xfe) === 0xfc) return true; // fc00::/7
      if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true; // fe80::/10
      return false;
    }
    return false;
  }
  if (!h.includes(".")) return true; // bare intranet hostname
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".lan")) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if ([m[1], m[2], m[3], m[4]].some((part) => Number(part) > 255)) return false;
    if (a === 10 || a === 127) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    return false;
  }
  return false;
}

/**
 * Is the hostname an IP literal? (URL hostnames keep IPv6 brackets.)
 * @param {string} host
 */
export function hostIsIPLiteral(host) {
  return isIPAddress(String(host).replace(/^\[|\]$/g, ""));
}
