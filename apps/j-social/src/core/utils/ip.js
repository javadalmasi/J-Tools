/**
 * IP address parsing, normalization and comparison helpers.
 * Pure functions: safe to run in the background, UI pages and Node tests.
 */

/** @typedef {{version: 4, bytes: Uint8Array} | {version: 6, bytes: Uint8Array}} ParsedIP */

/**
 * @param {string} value
 * @returns {ParsedIP|null}
 */
export function parseIP(value) {
  if (typeof value !== "string") return null;
  const s = value.trim().replace(/^\[|\]$/g, "");
  if (!s) return null;
  if (s.includes(":")) return parseIPv6(s);
  return parseIPv4(s);
}

/**
 * @param {string} s
 * @returns {ParsedIP|null}
 */
export function parseIPv4(s) {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  const bytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    const p = parts[i];
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    bytes[i] = n;
  }
  return { version: 4, bytes };
}

/**
 * @param {string} s
 * @returns {ParsedIP|null}
 */
export function parseIPv6(s) {
  let head = s;
  let tail = null;
  const dc = s.indexOf("::");
  if (dc !== -1) {
    if (s.indexOf("::", dc + 1) !== -1) return null;
    head = s.slice(0, dc);
    tail = s.slice(dc + 2);
  }
  const parsePart = (part) => {
    if (!part) return [];
    const groups = part.split(":");
    const out = [];
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (g === "") return null;
      if (g.includes(".")) {
        if (i !== groups.length - 1) return null;
        const v4 = parseIPv4(g);
        if (!v4) return null;
        out.push((v4.bytes[0] << 8) | v4.bytes[1]);
        out.push((v4.bytes[2] << 8) | v4.bytes[3]);
        continue;
      }
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  const headGroups = parsePart(head);
  if (headGroups === null) return null;
  let tailGroups = [];
  if (tail !== null) {
    tailGroups = parsePart(tail);
    if (tailGroups === null) return null;
  }
  const total = headGroups.length + tailGroups.length;
  if (dc === -1 && total !== 8) return null;
  if (dc !== -1 && total > 7) return null;
  const missing = dc === -1 ? 0 : 8 - total;
  const groups = [...headGroups, ...new Array(missing).fill(0), ...tailGroups];
  if (groups.length !== 8) return null;
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    bytes[i * 2] = (groups[i] >> 8) & 0xff;
    bytes[i * 2 + 1] = groups[i] & 0xff;
  }
  return { version: 6, bytes };
}

/** @param {ParsedIP} ip */
export function ipToString(ip) {
  if (ip.version === 4) return Array.from(ip.bytes).join(".");
  const b = ip.bytes;
  const mapped = b.subarray(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff;
  if (mapped) return "::ffff:" + Array.from(b.subarray(12)).join(".");
  const groups = [];
  for (let i = 0; i < 16; i += 2) groups.push(((ip.bytes[i] << 8) | ip.bytes[i + 1]).toString(16));
  // Longest run of zeros gets compressed.
  let bestStart = -1;
  let bestLen = 0;
  let cur = 0;
  for (let i = 0; i < 8; i++) {
    if (groups[i] === "0") {
      cur++;
      if (cur > bestLen) {
        bestLen = cur;
        bestStart = i - cur + 1;
      }
    } else {
      cur = 0;
    }
  }
  if (bestLen < 2) return groups.join(":");
  const left = groups.slice(0, bestStart).join(":");
  const right = groups.slice(bestStart + bestLen).join(":");
  return `${left}::${right}`;
}

/** @param {ParsedIP} a @param {ParsedIP} b */
export function compareIP(a, b) {
  if (a.version !== b.version) return a.version < b.version ? -1 : 1;
  for (let i = 0; i < a.bytes.length; i++) {
    if (a.bytes[i] !== b.bytes[i]) return a.bytes[i] < b.bytes[i] ? -1 : 1;
  }
  return 0;
}

/**
 * Convert IPv4 to unsigned 32-bit integer. Returns null for IPv6.
 * @param {ParsedIP|string} ip
 */
export function ipv4ToInt(ip) {
  const p = typeof ip === "string" ? parseIP(ip) : ip;
  if (!p || p.version !== 4) return null;
  const b = p.bytes;
  return ((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3];
}

/**
 * @param {ParsedIP|string} ip
 * @returns {boolean}
 */
export function isPrivateIP(ip) {
  const p = typeof ip === "string" ? parseIP(ip) : ip;
  if (!p) return false;
  const b = p.bytes;
  if (p.version === 4) {
    return (
      b[0] === 127 ||
      b[0] === 10 ||
      (b[0] === 172 && b[1] >= 16 && b[1] <= 31) ||
      (b[0] === 192 && b[1] === 168) ||
      (b[0] === 169 && b[1] === 254) ||
      b[0] === 0
    );
  }
  // ::1, fc00::/7, fe80::/10, ::ffff:x.x.x.x handled by caller when needed
  const allZero = b.subarray(0, 15).every((x) => x === 0);
  if (allZero && b[15] === 1) return true;
  if ((b[0] & 0xfe) === 0xfc) return true;
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true;
  return false;
}

/** @param {ParsedIP|string} ip */
export function isLoopback(ip) {
  const p = typeof ip === "string" ? parseIP(ip) : ip;
  if (!p) return false;
  if (p.version === 4) return p.bytes[0] === 127;
  return p.bytes.subarray(0, 15).every((x) => x === 0) && p.bytes[15] === 1;
}

/**
 * 16-byte comparison used by the binary IPv6 search.
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 */
export function compareBytes(a, b) {
  for (let i = 0; i < 16; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}
