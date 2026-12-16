/**
 * Generates Mozilla Acorn / Photon style SVG icons for all 8 J Tools Firefox extensions.
 * Each icon uses Firefox's signature superellipse squircle geometry, multi-stop luminous
 * Mozilla gradients, subtle inner rim highlight, and layered translucent depth planes.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

export const MOZILLA_ICONS = {
  "j-ads": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <defs>
    <linearGradient id="bg" x1="12%" y1="6%" x2="88%" y2="96%">
      <stop offset="0%" stop-color="#ff4f79"/>
      <stop offset="52%" stop-color="#e31587"/>
      <stop offset="100%" stop-color="#69166e"/>
    </linearGradient>
    <linearGradient id="shine" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="shieldBack" x1="20%" y1="0%" x2="80%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#ffd1e8" stop-opacity="0.18"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="88" height="88" rx="24" fill="url(#bg)"/>
  <rect x="4.75" y="4.75" width="86.5" height="86.5" rx="23.25" fill="none" stroke="url(#shine)" stroke-width="1.5"/>
  <path d="M52 21l21 7.5v16.5c0 15.5-9.8 25-21 29.5-11.2-4.5-21-14-21-29.5V28.5z" fill="url(#shieldBack)"/>
  <path d="M46 19l21 7.5v16.5c0 15.5-9.8 25-21 29.5-11.2-4.5-21-14-21-29.5V26.5z" fill="#ffffff"/>
  <path d="M36.5 45.5l6.8 6.8 13.7-14.2" fill="none" stroke="#c81674" stroke-width="6.2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`,

  "j-agent": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <defs>
    <linearGradient id="bg" x1="10%" y1="5%" x2="90%" y2="95%">
      <stop offset="0%" stop-color="#cb4fff"/>
      <stop offset="50%" stop-color="#7542e5"/>
      <stop offset="100%" stop-color="#321c64"/>
    </linearGradient>
    <linearGradient id="shine" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="88" height="88" rx="24" fill="url(#bg)"/>
  <rect x="4.75" y="4.75" width="86.5" height="86.5" rx="23.25" fill="none" stroke="url(#shine)" stroke-width="1.5"/>
  <circle cx="52" cy="50" r="24" fill="#ffffff" opacity="0.22"/>
  <path d="M22 46c0-9 11-16 26-16s26 7 26 16c0 12.5-9.5 22-26 22S22 58.5 22 46z" fill="#ffffff"/>
  <rect x="30" y="42" width="14" height="9.5" rx="4.75" fill="#5b2fd1"/>
  <rect x="52" y="42" width="14" height="9.5" rx="4.75" fill="#5b2fd1"/>
  <path d="M44 46.5h8" stroke="#5b2fd1" stroke-width="3.2" stroke-linecap="round"/>
  <path d="M35 28c4-4.5 9-6.5 13-6.5s9 2 13 6.5" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" opacity="0.72"/>
</svg>`,

  "j-appdet": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <defs>
    <linearGradient id="bg" x1="12%" y1="6%" x2="88%" y2="95%">
      <stop offset="0%" stop-color="#ffc14d"/>
      <stop offset="48%" stop-color="#ff6a33"/>
      <stop offset="100%" stop-color="#d41479"/>
    </linearGradient>
    <linearGradient id="shine" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.38"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="88" height="88" rx="24" fill="url(#bg)"/>
  <rect x="4.75" y="4.75" width="86.5" height="86.5" rx="23.25" fill="none" stroke="url(#shine)" stroke-width="1.5"/>
  <path d="M48 56L22 43.5 48 31l26 12.5z" fill="#ffffff" opacity="0.34" transform="translate(0 18)"/>
  <path d="M48 56L22 43.5 48 31l26 12.5z" fill="#ffffff" opacity="0.62" transform="translate(0 9)"/>
  <path d="M48 48L22 35.5 48 23l26 12.5z" fill="#ffffff"/>
  <circle cx="48" cy="35.5" r="5" fill="#ff5a2f"/>
</svg>`,

  "j-flag": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <defs>
    <linearGradient id="bg" x1="10%" y1="8%" x2="90%" y2="95%">
      <stop offset="0%" stop-color="#3fe1b0"/>
      <stop offset="50%" stop-color="#008787"/>
      <stop offset="100%" stop-color="#004e64"/>
    </linearGradient>
    <linearGradient id="shine" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.36"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="88" height="88" rx="24" fill="url(#bg)"/>
  <rect x="4.75" y="4.75" width="86.5" height="86.5" rx="23.25" fill="none" stroke="url(#shine)" stroke-width="1.5"/>
  <circle cx="52" cy="50" r="24" fill="#ffffff" opacity="0.22"/>
  <path d="M32 24v48" stroke="#ffffff" stroke-width="6.5" stroke-linecap="round"/>
  <path d="M34 26.5c9-3.5 16 3.5 28 0v23.5c-12 3.5-19-3.5-28 0z" fill="#ffffff"/>
  <circle cx="32" cy="24" r="3.5" fill="#ffffff"/>
</svg>`,

  "j-font": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <defs>
    <linearGradient id="bg" x1="12%" y1="6%" x2="88%" y2="95%">
      <stop offset="0%" stop-color="#00ddff"/>
      <stop offset="48%" stop-color="#0060df"/>
      <stop offset="100%" stop-color="#321c64"/>
    </linearGradient>
    <linearGradient id="shine" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.38"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="88" height="88" rx="24" fill="url(#bg)"/>
  <rect x="4.75" y="4.75" width="86.5" height="86.5" rx="23.25" fill="none" stroke="url(#shine)" stroke-width="1.5"/>
  <rect x="44" y="24" width="30" height="48" rx="11" fill="#ffffff" opacity="0.22"/>
  <path d="M23 68L37.5 27h6.8L59 68h-7.8l-3.2-10H33.8l-3.1 10zm12.8-16.5h10.2L40.9 35.5z" fill="#ffffff"/>
  <path d="M62 43c6 0 10.5 3.6 10.5 10.2V68h-6.6v-3.2c-1.8 2.4-4.4 3.8-7.6 3.8-4.8 0-8.1-3-8.1-7.4 0-4.7 3.6-7.4 9.5-7.8l6.2-.5v-.7c0-2.7-1.8-4.2-4.7-4.2-2.5 0-4.3 1-5.4 2.7l-4.5-3.2C53.6 44.5 57.2 43 62 43zm3.9 15.2l-4.5.4c-2.6.2-4 1.1-4 2.8 0 1.6 1.3 2.6 3.4 2.6 3 0 5.1-2 5.1-4.8z" fill="#ffffff" opacity="0.92"/>
</svg>`,

  "j-proxy": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <defs>
    <linearGradient id="bg" x1="12%" y1="6%" x2="88%" y2="95%">
      <stop offset="0%" stop-color="#45a1ff"/>
      <stop offset="50%" stop-color="#3b49df"/>
      <stop offset="100%" stop-color="#6e2cf2"/>
    </linearGradient>
    <linearGradient id="shine" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.36"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="88" height="88" rx="24" fill="url(#bg)"/>
  <rect x="4.75" y="4.75" width="86.5" height="86.5" rx="23.25" fill="none" stroke="url(#shine)" stroke-width="1.5"/>
  <circle cx="48" cy="48" r="26" fill="none" stroke="#ffffff" stroke-width="5" opacity="0.28"/>
  <path d="M25 38h35l-7.5-7.5M71 58H36l7.5 7.5" fill="none" stroke="#ffffff" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="28" cy="58" r="5.5" fill="#ffffff" opacity="0.9"/>
  <circle cx="68" cy="38" r="5.5" fill="#ffffff" opacity="0.9"/>
</svg>`,

  "j-social": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <defs>
    <linearGradient id="bg" x1="10%" y1="6%" x2="90%" y2="95%">
      <stop offset="0%" stop-color="#ff9400"/>
      <stop offset="48%" stop-color="#ff2a8a"/>
      <stop offset="100%" stop-color="#7542e5"/>
    </linearGradient>
    <linearGradient id="shine" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.38"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="88" height="88" rx="24" fill="url(#bg)"/>
  <rect x="4.75" y="4.75" width="86.5" height="86.5" rx="23.25" fill="none" stroke="url(#shine)" stroke-width="1.5"/>
  <rect x="24" y="29" width="48" height="38" rx="12" fill="#ffffff" opacity="0.24" transform="translate(5 5)"/>
  <rect x="21" y="25" width="48" height="38" rx="12" fill="#ffffff"/>
  <path d="M40 35.5l15 8.5-15 8.5z" fill="#e6257c" stroke="#e6257c" stroke-width="2" stroke-linejoin="round"/>
</svg>`,

  "j-rtl": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <defs>
    <linearGradient id="bg" x1="10%" y1="6%" x2="90%" y2="95%">
      <stop offset="0%" stop-color="#00d2a0"/>
      <stop offset="50%" stop-color="#00897b"/>
      <stop offset="100%" stop-color="#0d4d68"/>
    </linearGradient>
    <linearGradient id="shine" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.38"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="88" height="88" rx="24" fill="url(#bg)"/>
  <rect x="4.75" y="4.75" width="86.5" height="86.5" rx="23.25" fill="none" stroke="url(#shine)" stroke-width="1.5"/>
  <rect x="24" y="25" width="50" height="46" rx="13" fill="#ffffff" opacity="0.2" transform="translate(-4 4)"/>
  <path d="M36 33h34M46 46h24M32 59h38" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/>
  <path d="M29 41l-8 8 8 8" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`,
};

for (const [slug, svg] of Object.entries(MOZILLA_ICONS)) {
  const dir = path.join(ROOT, "apps", slug, "src", "assets", "icons");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "icon.svg"), svg.trim() + "\n", "utf8");
}

console.log(`Wrote Mozilla-style SVG icons for ${Object.keys(MOZILLA_ICONS).length} extensions.`);
