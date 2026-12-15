/**
 * Synchronize `_shared/core` and `_shared/shared` (plus shared fonts) into all apps under `apps/`.
 */
import fs from "node:fs";
import path from "node:path";

import zlib from "node:zlib";

const ROOT = process.cwd();
const APPS_DIR = path.join(ROOT, "apps");
const SHARED_CORE = path.join(ROOT, "_shared", "core");
const SHARED_UI = path.join(ROOT, "_shared", "shared");
const SHARED_FONTS = path.join(ROOT, "_assets", "fonts");
const SHARED_FLAGS = path.join(ROOT, "_assets", "flags");

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

/** Generate a crisp rounded-square emerald flag PNG icon (valid RGBA PNG via zlib). */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function generateJFlagPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const rad = size * 0.23;
  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowOff + 1 + x * 4;
      // Rounded rect SDF
      const dx = Math.max(rad - x, 0, x - (size - 1 - rad));
      const dy = Math.max(rad - y, 0, y - (size - 1 - rad));
      const dist = Math.hypot(dx, dy);
      if (dist > rad + 0.5) {
        raw[px] = raw[px + 1] = raw[px + 2] = raw[px + 3] = 0;
        continue;
      }
      const alpha = dist > rad - 0.5 ? Math.round((rad + 0.5 - dist) * 255) : 255;
      const t = (x + y) / (2 * size);
      let r = Math.round(25 * (1 - t) + 13 * t);
      let g = Math.round(163 * (1 - t) + 122 * t);
      let b = Math.round(111 * (1 - t) + 82 * t);

      const nx = x / size;
      const ny = y / size;
      // Pole & pennant flag glyph
      const inPole = nx >= 0.28 && nx <= 0.35 && ny >= 0.23 && ny <= 0.77;
      const inPennant =
        nx >= 0.35 &&
        nx <= 0.71 - Math.abs(ny - 0.41) * 0.42 &&
        ny >= 0.26 &&
        ny <= 0.56;
      if (inPole || inPennant) {
        r = 255;
        g = 255;
        b = 255;
      }
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = alpha;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const apps = fs
  .readdirSync(APPS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

for (const app of apps) {
  const srcDir = path.join(APPS_DIR, app, "src");
  copyRecursive(SHARED_CORE, path.join(srcDir, "core"));
  copyRecursive(SHARED_UI, path.join(srcDir, "shared"));

  // Ensure Vazirmatn fonts exist in every app
  const fontsDest = path.join(srcDir, "assets", "fonts");
  fs.mkdirSync(fontsDest, { recursive: true });
  for (const fontFile of ["Vazirmatn-Regular.woff2", "Vazirmatn-Medium.woff2", "Vazirmatn-Bold.woff2"]) {
    const from = path.join(SHARED_FONTS, fontFile);
    const to = path.join(fontsDest, fontFile);
    if (fs.existsSync(from)) fs.copyFileSync(from, to);
  }

  // Sync SVG country flags and PNG icons for j-flag
  if (app === "j-flag") {
    copyRecursive(SHARED_FLAGS, path.join(srcDir, "assets", "flags"));
    const iconsDir = path.join(srcDir, "assets", "icons");
    fs.mkdirSync(iconsDir, { recursive: true });
    for (const sz of [48, 96]) {
      const outPath = path.join(iconsDir, `icon-${sz}.png`);
      if (!fs.existsSync(outPath)) {
        fs.writeFileSync(outPath, generateJFlagPng(sz));
      }
    }
  }
}

console.log(`Synced shared core, UI, fonts, and flags into ${apps.length} extensions: ${apps.join(", ")}`);
