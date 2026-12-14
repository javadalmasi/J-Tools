/**
 * CIDR parsing and matching for IP-range routing rules.
 * Pure functions: usable in the background, the options page and Node tests.
 */
import { parseIP, ipToString } from "../utils/ip.js";

/**
 * @typedef {object} CIDREntry
 * @property {number} version
 * @property {number} prefix
 * @property {Uint8Array} network
 * @property {string} cidr canonical form, e.g. "91.99.0.0/16"
 */

/**
 * Parse a CIDR or bare-IP entry. Bare IPs become /32 (IPv4) or /128 (IPv6).
 * @param {string} input e.g. "91.99.0.0/16", "2001:db8::/32", "8.8.8.8"
 * @returns {CIDREntry|null} null when invalid
 */
export function parseCIDR(input) {
  if (typeof input !== "string") return null;
  const raw = input.trim().replace(/^\[|\]$/g, "");
  if (!raw) return null;
  let addr = raw;
  let prefix = null;
  const slash = raw.lastIndexOf("/");
  if (slash !== -1) {
    addr = raw.slice(0, slash);
    const p = raw.slice(slash + 1);
    if (!/^\d{1,3}$/.test(p)) return null;
    prefix = Number(p);
  }
  const ip = parseIP(addr);
  if (!ip) return null;
  const bits = ip.version === 4 ? 32 : 128;
  if (prefix === null) prefix = bits;
  if (prefix < 0 || prefix > bits) return null;
  const network = new Uint8Array(ip.bytes);
  // Zero out the host bits so entries compare canonically.
  const fullBytes = prefix === 0 ? 0 : Math.floor(prefix / 8);
  const remBits = prefix % 8;
  if (fullBytes < network.length) {
    if (remBits === 0) network.fill(0, fullBytes);
    else {
      network[fullBytes] &= (0xff << (8 - remBits)) & 0xff;
      network.fill(0, fullBytes + 1);
    }
  }
  const display =
    prefix === bits
      ? ipToString(ip)
      : `${ipToString({ version: ip.version, bytes: network })}/${prefix}`;
  return { version: ip.version, prefix, network, cidr: display };
}

/** Canonical display string for an entry. @param {CIDREntry} entry */
export function describeCIDR(entry) {
  return entry.cidr;
}

/**
 * Does a parsed IP fall inside a CIDR entry?
 * @param {import("../utils/ip.js").ParsedIP} ip
 * @param {CIDREntry} entry
 */
export function ipInCIDR(ip, entry) {
  if (!ip || !entry || ip.version !== entry.version) return false;
  const bytes = ip.bytes;
  const net = entry.network;
  const prefix = entry.prefix;
  const fullBytes = Math.floor(prefix / 8);
  for (let i = 0; i < fullBytes; i++) {
    if (bytes[i] !== net[i]) return false;
  }
  const remBits = prefix % 8;
  if (remBits !== 0 && fullBytes < bytes.length) {
    const mask = (0xff << (8 - remBits)) & 0xff;
    if ((bytes[fullBytes] & mask) !== (net[fullBytes] & mask)) return false;
  }
  return true;
}

/**
 * Match an IP against a list of parsed entries.
 * @param {import("../utils/ip.js").ParsedIP} ip
 * @param {CIDREntry[]} entries
 * @returns {string|null} the matched CIDR string or null
 */
export function matchCIDRList(ip, entries) {
  for (const entry of entries) {
    if (ipInCIDR(ip, entry)) return entry.cidr;
  }
  return null;
}

/**
 * Validate a list of raw CIDR strings for storage.
 * @param {any} raw
 * @returns {{list: {cidr: string}[], parsed: CIDREntry[], invalid: string[]}}
 */
export function normalizeIPRangeList(raw) {
  const list = [];
  const parsed = [];
  const invalid = [];
  const seen = new Set();
  for (const item of Array.isArray(raw) ? raw : []) {
    const entry = parseCIDR(String(item?.cidr ?? item ?? ""));
    if (!entry) {
      invalid.push(String(item?.cidr ?? item ?? ""));
      continue;
    }
    if (seen.has(entry.cidr)) continue;
    seen.add(entry.cidr);
    list.push({ cidr: entry.cidr });
    parsed.push(entry);
  }
  return { list, parsed, invalid };
}
