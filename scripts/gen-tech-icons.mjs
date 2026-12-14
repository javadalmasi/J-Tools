#!/usr/bin/env node
/**
 * Build the J App Detector technology icon set:
 *  1. keep the existing Simple Icons (CC0) set,
 *  2. copy matching icons from the Wappalyzer add-on icon set
 *     (the user-visible brand icons used by Wappalyzer),
 *  3. generate family-style monogram tiles for technologies with no
 *     brand icon available.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TARGET = resolve(ROOT, "apps", "j-appdet", "src", "assets", "technology-icons");
const WAPPA = resolve(ROOT, "_assets", "ref", "wappalyzer", "images", "icons");
const TECH_DB = resolve(ROOT, "apps", "j-appdet", "src", "databases", "technologies.json");

// our tech id -> Wappalyzer icon file name (SVG preferred)
const WAPPA_MAP = {
  opencart: "OpenCart.svg",
  ecwid: "ecwid.svg",
  rails: "Ruby on Rails.svg",
  nextjs: "Next.js.svg",
  vue: "vue.svg",
  alpine: "Alpine.js.svg",
  moment: "Moment.js.svg",
  dayjs: "Day.js.svg",
  gsap: "GSAP.svg",
  threejs: "Three.js.svg",
  chartjs: "Chart.js.svg",
  materialize: "Materialize CSS.svg",
  semanticui: "Semantic-ui.svg",
  openresty: "OpenResty.svg",
  cloudfront: "Amazon Cloudfront.svg",
  unpkg: "Unpkg.svg",
  bunny: "Bunny.svg",
  segment: "Segment.svg",
  clarity: "Microsoft Clarity.svg",
  klaviyo: "Klaviyo.svg",
  crisp: "Crisp Live Chat.svg",
  tawk: "TawkTo.svg",
  googleads: "Google Ads.svg",
  taboola: "Taboola.svg",
  outbrain: "Outbrain.svg",
  criteo: "Criteo.svg",
  recaptcha: "reCAPTCHA.svg",
  hcaptcha: "hCaptcha.svg",
  wordfence: "Wordfence.svg",
  imperva: "Imperva.svg",
  java: "Java.svg",
  tiktokpixel: "TikTok.svg",
  tailwind: "tailwindcss.svg",
  foundation: "ZURBFoundation.svg",
  sveltekit: "Svelte.svg",
};

// our tech id -> existing sibling icon to reuse
const REUSE = {
  antd: "antdesign.svg",
  chakra: "chakraui.svg",
  ga: "googleanalytics.svg",
  gtm: "googletagmanager.svg",
  plausible: "plausibleanalytics.svg",
  adsense: "googleadsense.svg",
  apollo: "apollographql.svg",
  googlecdn: "googlecloud.svg",
  linkedininsight: "linkedin.svg",
  fbpixel: "facebook.svg",
};

mkdirSync(TARGET, { recursive: true });
const db = JSON.parse(readFileSync(TECH_DB, "utf8"));
const present = new Set(readdirSync(TARGET).filter((f) => f.endsWith(".svg")));

let copied = 0;
let reused = 0;
let generated = 0;
const report = { copied: [], reused: [], generated: [] };

for (const tech of db.technologies) {
  if (present.has(`${tech.id}.svg`)) continue;
  const wappa = WAPPA_MAP[tech.id];
  if (wappa && existsSync(join(WAPPA, wappa))) {
    copyFileSync(join(WAPPA, wappa), join(TARGET, `${tech.id}.svg`));
    copied++;
    report.copied.push(tech.id);
    continue;
  }
  const reuse = REUSE[tech.id];
  if (reuse && existsSync(join(TARGET, reuse))) {
    copyFileSync(join(TARGET, reuse), join(TARGET, `${tech.id}.svg`));
    reused++;
    report.reused.push(tech.id);
    continue;
  }
  // Family-style monogram tile.
  const color = tech.color || "#5b5b66";
  const letter = (tech.name || tech.id).trim().charAt(0).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" rx="14" fill="${color}"/>
  <text x="32" y="44" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" font-weight="700" fill="#ffffff" text-anchor="middle">${letter}</text>
</svg>`;
  writeFileSync(join(TARGET, `${tech.id}.svg`), svg);
  generated++;
  report.generated.push(tech.id);
}

console.log(`wappalyzer-derived: ${copied} | reused sibling: ${reused} | monograms: ${generated}`);
console.log("monograms:", report.generated.join(", "));
