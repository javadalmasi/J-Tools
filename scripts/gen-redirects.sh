#!/usr/bin/env bash
# Build the redirect resources for J ADS Blocker (uBO/AdGuard-compatible set).
set -euo pipefail
cd "$(dirname "$0")/.."
DIR="apps/j-ads/src/redirects"
rm -rf "$DIR"
mkdir -p "$DIR"

# --- empty / noop text resources ---
: > "$DIR/noop.js"
printf '' > "$DIR/noop.txt"
printf '/* css */\n' > "$DIR/noop.css"
printf '{}\n' > "$DIR/noop.json"
printf '<!doctype html>\n' > "$DIR/noop.html"

# --- transparent images (base64 of known-good 1-pixel files) ---
printf 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' | base64 -d > "$DIR/1x1.gif"
python3 - "$DIR" << 'PY'
import base64, struct, zlib, sys
d = sys.argv[1]

def png(width, height, rgba):
    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xffffffff)
    raw = b"".join(b"\x00" + bytes(rgba) * width for _ in range(height))
    body = (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw))
            + chunk(b"IEND", b""))
    return body

for size in (2, 3, 32):
    open(f"{d}/{size}x{size}.png", "wb").write(png(size, size, (0, 0, 0, 0)))
print("png ok")
PY

# --- tiny silent media ---
ffmpeg -y -loglevel error -f lavfi -i anullsrc=r=44100:cl=mono -t 0.05 -codec:a libmp3lame -b:a 8k "$DIR/noop.mp3"
ffmpeg -y -loglevel error -f lavfi -i color=c=black:s=64x64:d=0.1 -r 10 -codec:v libx264 -pix_fmt yuv420p -movflags +faststart "$DIR/noop.mp4"

# --- VMAP / VAST noops ---
cat > "$DIR/noop-vmap1.xml" << 'XML'
<VMAP xmlns="http://www.iab.net/vmap-1.0" version="1.0"></VMAP>
XML
cat > "$DIR/noopvast.xml" << 'XML'
<VAST xmlns="http://www.iab.net/VAST" version="2.0"><Ad></Ad></VAST>
XML

# --- minimal original JS stubs for common redirect targets ---
cat > "$DIR/google-analytics.js" << 'JS'
/* J ADS Blocker redirect: minimal Google Analytics (analytics.js) stub. */
(function () {
  "use strict";
  window.GoogleAnalyticsObject = window.GoogleAnalyticsObject || "ga";
  var queue = [];
  function ga() { queue.push(Array.prototype.slice.call(arguments)); }
  window.ga = window.ga || ga;
  ga.q = ga.q || queue;
  ga.l = ga.l || Number(new Date());
  window.gtag = window.gtag || function () { queue.push(Array.prototype.slice.call(arguments)); };
  if (!window.dataLayer) window.dataLayer = [];
})();
JS

cat > "$DIR/googletagservices-gpt.js" << 'JS'
/* J ADS Blocker redirect: minimal GPT stub. */
(function () {
  "use strict";
  function noop() {}
  function Slot() { this.setTargeting = noop; this.setCategoryExclusion = noop; this.defineSizeMapping = noop; }
  function api() { return { setTargeting: noop, setCategoryExclusion: noop }; }
  window.googletag = window.googletag || { cmd: [], pubads: api, defineSlot: function () { return new Slot(); }, defineOutOfPageSlot: function () { return new Slot(); }, display: noop, enableServices: noop, sizeMapping: function () { return { addSize: function () { return this; }, build: noop }; } };
  window.googletag.cmd.push = window.googletag.cmd.push || Array.prototype.push;
})();
JS

cat > "$DIR/googlesyndication-adsbygoogle.js" << 'JS'
/* J ADS Blocker redirect: minimal AdSense adsbygoogle stub. */
(function () {
  "use strict";
  function push() { /* no-op */ }
  window.adsbygoogle = window.adsbygoogle || { loaded: true, push: push, queue: [] };
})();
JS

cat > "$DIR/LICENSE-redirects.md" << 'MD'
# Redirect resources

These resources are served locally instead of blocked ad/tracking requests.
Text, image, XML and stub resources are original files of the J Tools
project; the tiny silent MP3/MP4 media are generated with FFmpeg.
MD

echo "redirect resources:"
ls -la "$DIR" | awk '{print $5, $9}'
