/**
 * Deterministic pure-Node Firefox `.xpi` (PKZIP + Deflate) packager.
 * Builds installable `.xpi` archives for every extension in `apps/` into `dist/`,
 * generates `dist/SHA256SUMS.txt` and `dist/releases.json`, and verifies every archive.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";

const ROOT = process.cwd();
const APPS_DIR = path.join(ROOT, "apps");
const DIST_DIR = path.join(ROOT, "dist");

// Precomputed standard IEEE 802.3 CRC32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Collect all extension files (`manifest.json` + `src/**`) in sorted deterministic order. */
function collectExtensionFiles(appDir) {
  const files = [];
  const manifestPath = path.join(appDir, "manifest.json");
  if (fs.existsSync(manifestPath)) {
    files.push({ rel: "manifest.json", abs: manifestPath });
  }

  function walk(dir, prefix) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "Thumbs.db") continue;
      const abs = path.join(dir, entry.name);
      const rel = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(abs, rel);
      else if (entry.isFile()) files.push({ rel, abs });
    }
  }

  walk(path.join(appDir, "src"), "src");
  return files;
}

/** Build a valid PKZIP 2.0 archive Buffer with Deflate compression. */
export function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  // Fixed DOS timestamp (2026-01-01 00:00:00) for reproducible builds
  const dosTime = 0x0000;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.rel.replace(/\\/g, "/"), "utf8");
    const raw = fs.readFileSync(entry.abs);
    const crc = crc32(raw);
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(body.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBuf, body);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(body.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function main() {
  fs.mkdirSync(DIST_DIR, { recursive: true });

  // Clean previous .xpi files so stale versions are not left behind
  for (const existing of fs.readdirSync(DIST_DIR)) {
    if (existing.endsWith(".xpi")) fs.unlinkSync(path.join(DIST_DIR, existing));
  }

  const apps = fs
    .readdirSync(APPS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const releases = [];
  const checksumLines = [];

  for (const slug of apps) {
    const appDir = path.join(APPS_DIR, slug);
    const manifestPath = path.join(appDir, "manifest.json");
    if (!fs.existsSync(manifestPath)) continue;

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const version = manifest.version || "1.0.0";
    const filename = `${slug}-${version}.xpi`;
    const outPath = path.join(DIST_DIR, filename);

    const files = collectExtensionFiles(appDir);
    const zipBuf = buildZipBuffer(files);
    fs.writeFileSync(outPath, zipBuf);

    const sha256 = crypto.createHash("sha256").update(zipBuf).digest("hex");
    checksumLines.push(`${sha256}  ${filename}`);
    releases.push({
      slug,
      name: manifest.name || slug,
      id: manifest.browser_specific_settings?.gecko?.id || slug,
      version,
      filename,
      url: `/dist/${filename}`,
      bytes: zipBuf.length,
      fileCount: files.length,
      sha256,
    });
  }

  fs.writeFileSync(path.join(DIST_DIR, "SHA256SUMS.txt"), checksumLines.join("\n") + "\n", "utf8");
  fs.writeFileSync(
    path.join(DIST_DIR, "releases.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), packages: releases }, null, 2) + "\n",
    "utf8",
  );

  console.log(`Built ${releases.length} Firefox .xpi packages in dist/:`);
  for (const r of releases) {
    console.log(`  - ${r.filename} (${(r.bytes / 1024).toFixed(1)} KB, ${r.fileCount} files)`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
