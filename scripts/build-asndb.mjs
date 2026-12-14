#!/usr/bin node
/**
 * Build the compact ASN binary database for J Proxy Toggle from a DB-IP
 * ASN Lite CSV (https://db-ip.com/, CC BY 4.0).
 *
 * Binary layout (little endian), 32-byte header — mirrors JTIPDB1:
 *   0-7   magic "JTASDB1\0"
 *   8-9   format version (u16) = 1
 *   10-11 record size (u16): 12 (IPv4) or 36 (IPv6)
 *   12-15 record count (u32)
 *   16-23 built epoch seconds (u64)
 *   24-31 reserved
 * IPv4 record: start u32, end u32, asn u32           (12 bytes)
 * IPv6 record: start 16B, end 16B, asn u32           (36 bytes)
 *
 * Also emits asn-names.json.gz (ASN number -> org name) for the UI.
 *
 * Usage: node scripts/build-asndb.mjs /tmp/dbip-asn-lite.csv apps/j-proxy/src/databases/asn/
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Parse one CSV line with quoted-field support (DB-IP quotes org names). */
function parseCSVLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseIPv4(s) {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  const b = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(parts[i])) return null;
    const n = Number(parts[i]);
    if (n > 255) return null;
    b[i] = n;
  }
  return b;
}

function parseIPv6(s) {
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
        out.push((v4[0] << 8) | v4[1]);
        out.push((v4[2] << 8) | v4[3]);
        continue;
      }
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const hg = parsePart(head);
  if (hg === null) return null;
  let tg = [];
  if (tail !== null) {
    tg = parsePart(tail);
    if (tg === null) return null;
  }
  const total = hg.length + tg.length;
  if (dc === -1 && total !== 8) return null;
  if (dc !== -1 && total > 7) return null;
  const missing = dc === -1 ? 0 : 8 - total;
  const groups = [...hg, ...new Array(missing).fill(0), ...tg];
  if (groups.length !== 8) return null;
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    bytes[i * 2] = (groups[i] >> 8) & 0xff;
    bytes[i * 2 + 1] = groups[i] & 0xff;
  }
  return bytes;
}

function cmpBytes(a, b) {
  for (let i = 0; i < 16; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

const HEADER_SIZE = 32;

function writeHeader(view, count, recordSize) {
  const magic = "JTASDB1\x00";
  for (let i = 0; i < 8; i++) view.setUint8(i, magic.charCodeAt(i));
  view.setUint16(8, 1, true);
  view.setUint16(10, recordSize, true);
  view.setUint32(12, count, true);
  view.setBigUint64(16, BigInt(Math.floor(Date.now() / 1000)), true);
  view.setUint32(24, 0, true);
  view.setUint32(28, 0, true);
}

const csvPath = process.argv[2] || "/tmp/dbip-asn-lite.csv";
const outDir = resolve(ROOT, process.argv[3] || "apps/j-proxy/src/databases/asn");

if (!existsSync(csvPath)) {
  console.error("CSV not found:", csvPath);
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const text = readFileSync(csvPath, "utf8");
const lines = text.split(/\r?\n/);
const rows4 = [];
const rows6 = [];
const names = new Map(); // asn -> org name
let bad = 0;

for (const line of lines) {
  if (!line || line.startsWith("#")) continue;
  const cols = parseCSVLine(line);
  if (cols.length < 3) continue;
  const startRaw = cols[0].trim();
  const endRaw = cols[1].trim();
  const asn = Number(cols[2].replace(/^AS/i, "").trim());
  const name = (cols[3] || "").trim();
  if (!Number.isInteger(asn) || asn < 0 || asn > 0xffffffff) {
    bad++;
    continue;
  }
  if (startRaw.includes(":")) {
    const start = parseIPv6(startRaw);
    const end = parseIPv6(endRaw);
    if (!start || !end) {
      bad++;
      continue;
    }
    rows6.push({ start, end, asn });
  } else {
    const start = parseIPv4(startRaw);
    const end = parseIPv4(endRaw);
    if (!start || !end) {
      bad++;
      continue;
    }
    rows4.push({ start, end, asn });
  }
  if (name && !names.has(asn)) names.set(asn, name);
}

rows4.sort((a, b) => (a.start[0] - b.start[0]) || (a.start[1] - b.start[1]) || (a.start[2] - b.start[2]) || (a.start[3] - b.start[3]));
rows6.sort((a, b) => cmpBytes(a.start, b.start));

const buffer4 = new ArrayBuffer(HEADER_SIZE + rows4.length * 12);
const view4 = new DataView(buffer4);
writeHeader(view4, rows4.length, 12);
rows4.forEach((row, i) => {
  const off = HEADER_SIZE + i * 12;
  view4.setUint32(off, ((row.start[0] << 24) >>> 0) + (row.start[1] << 16) + (row.start[2] << 8) + row.start[3], true);
  view4.setUint32(off + 4, ((row.end[0] << 24) >>> 0) + (row.end[1] << 16) + (row.end[2] << 8) + row.end[3], true);
  view4.setUint32(off + 8, row.asn, true);
});

const buffer6 = new ArrayBuffer(HEADER_SIZE + rows6.length * 36);
const view6 = new DataView(buffer6);
const bytes6 = new Uint8Array(buffer6);
writeHeader(view6, rows6.length, 36);
rows6.forEach((row, i) => {
  const off = HEADER_SIZE + i * 36;
  bytes6.set(row.start, off);
  bytes6.set(row.end, off + 16);
  view6.setUint32(off + 32, row.asn, true);
});

writeFileSync(join(outDir, "asn4.bin"), Buffer.from(buffer4));
writeFileSync(join(outDir, "asn6.bin"), Buffer.from(buffer6));

const namesObj = {};
for (const [asn, name] of [...names.entries()].sort((a, b) => a[0] - b[0])) {
  namesObj[String(asn)] = name;
}
writeFileSync(join(outDir, "asn-names.json.gz"), gzipSync(JSON.stringify(namesObj)));

const meta = {
  format: "jt-asdb-1",
  builtAt: new Date().toISOString(),
  source: "DB-IP ASN Lite",
  sourceUrl: "https://db-ip.com/",
  license: "CC BY 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  attribution: "This product includes ASN data by DB-IP (CC BY 4.0).",
  counts: { ipv4: rows4.length, ipv6: rows6.length, autonomousSystems: names.size },
};
writeFileSync(join(outDir, "asn-meta.json"), JSON.stringify(meta, null, 2) + "\n");

console.log(`ASN DB built: ${rows4.length} IPv4 ranges (asn4.bin ${(rows4.length * 12 / 1048576).toFixed(1)}MB), ${rows6.length} IPv6 ranges (asn6.bin ${(rows6.length * 36 / 1048576).toFixed(1)}MB), ${names.size} AS names, ${bad} bad lines skipped.`);
console.log("Output:", outDir);
for (const f of readdirSync(outDir)) {
  console.log("  ", f, statSync(join(outDir, f)).size, "bytes");
}
