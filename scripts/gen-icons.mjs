#!/usr/bin/env node
/**
 * Generate the J Tools family toolbar icons: one SVG per app,
 * rasterised to 48/96 px PNGs with sharp. Every app keeps the family
 * look (rounded gradient square + white glyph + J mark) with its own
 * accent colour.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const APPS = [
  {
    id: "j-flag",
    name: "J Flag",
    gradient: ["#2b8a3e", "#1f7a33"],
    glyph: `<path d="M34 26v40" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>
      <path d="M38 27h24l-4.5 7 4.5 7H38z" fill="#ffffff" opacity="0.95"/>
      <text x="48" y="71" font-family="DejaVu Sans, Arial, sans-serif" font-size="21" font-weight="700" fill="#ffffff" text-anchor="middle">J</text>`,
  },
  {
    id: "j-agent",
    name: "J Agent",
    gradient: ["#704cb8", "#54349c"],
    glyph: `<path d="M31 42a17 6 0 0 1 34 0" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>
      <circle cx="40" cy="51" r="8" fill="none" stroke="#ffffff" stroke-width="4"/>
      <circle cx="56" cy="51" r="8" fill="none" stroke="#ffffff" stroke-width="4"/>
      <path d="M48 59v6M44 70h8" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>`,
  },
  {
    id: "j-font",
    name: "J Font",
    gradient: ["#0e8f9e", "#0a7384"],
    glyph: `<text x="48" y="45" font-family="Georgia, 'DejaVu Serif', serif" font-size="30" font-weight="700" fill="#ffffff" text-anchor="middle">Aa</text>
      <path d="M30 62h36" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>`,
  },
  {
    id: "j-ads",
    name: "J ADS Blocker",
    gradient: ["#d93848", "#b8232f"],
    glyph: `<path d="M48 25l-19 6v14c0 12 8.5 18.5 19 21 10.5-2.5 19-9 19-21V31z" fill="#ffffff" opacity="0.95"/>
      <path d="M39 48l6 6 12-12" fill="none" stroke="#b8232f" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  {
    id: "j-appdet",
    name: "J App Detector",
    gradient: ["#c47f17", "#9a6107"],
    glyph: `<circle cx="48" cy="44" r="15" fill="none" stroke="#ffffff" stroke-width="4"/>
      <path d="M59 55l9 9" stroke="#ffffff" stroke-width="5" stroke-linecap="round"/>
      <path d="M42 39l-5 5 5 5M54 39l5 5-5 5" fill="none" stroke="#ffffff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  {
    id: "j-proxy",
    name: "J Proxy Toggle",
    gradient: ["#2563eb", "#1d4ed8"],
    glyph: `<path d="M48 28v16" stroke="#ffffff" stroke-width="5" stroke-linecap="round"/>
      <path d="M38.8 38.9A16 16 0 1 1 57.2 38.9" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round"/>`,
  },
  {
    id: "j-social",
    name: "J Social Player",
    gradient: ["#e5484d", "#d1373c"],
    glyph: `<path d="M40 25l24 20-24 20z" fill="#ffffff" opacity="0.96"/>
      <text x="48" y="82" font-family="DejaVu Sans, Arial, sans-serif" font-size="17" font-weight="700" fill="#ffffff" text-anchor="middle">J</text>`,
  },
];

function svgFor(app, gradient = app.gradient) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${gradient[0]}"/>
      <stop offset="1" stop-color="${gradient[1]}"/>
    </linearGradient>
  </defs>
  <rect width="96" height="96" rx="22" fill="url(#g)"/>
  <path d="M24 40h48v30a6 6 0 0 1-6 6H30a6 6 0 0 1-6-6z" fill="#ffffff" opacity="0.10"/>
  ${app.glyph}
</svg>`;
}

/* J Proxy Toggle ships three icon variants:
   default (brand blue), "-on" (blue, proxy active) and "-off" (slate, direct). */
const PROXY_VARIANTS = {
  "": ["#2563eb", "#1d4ed8"],
  "-on": ["#2563eb", "#1d4ed8"],
  "-off": ["#6b7280", "#4b5563"],
};

for (const app of APPS) {
  const dir = resolve(ROOT, "apps", app.id, "src", "assets", "icons");
  mkdirSync(dir, { recursive: true });
  const variants = app.id === "j-proxy" ? PROXY_VARIANTS : { "": app.gradient };
  for (const [suffix, gradient] of Object.entries(variants)) {
    const svg = svgFor(app, gradient);
    writeFileSync(resolve(dir, `icon${suffix}.svg`), svg);
    for (const size of [48, 96]) {
      await sharp(Buffer.from(svg)).resize(size, size).png().toFile(resolve(dir, `icon${suffix}-${size}.png`));
    }
  }
  console.log(`${app.name}: icon written`);
}
console.log("All family icons generated.");
