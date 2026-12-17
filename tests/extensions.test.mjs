import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  parseColor,
  contrastRatio,
  extractFirefoxThemeTokens,
} from "../_shared/shared/theme.js";
import { parseFilterList } from "../apps/j-ads/src/modules/engine/parse.js";
import { createNetworkEngine } from "../apps/j-ads/src/modules/engine/matcher.js";
import { findRuleForHost } from "../apps/j-agent/src/modules/rules.js";
import { DEFAULT_UA_PROFILES } from "../apps/j-agent/src/modules/profiles.js";
import { detectTechnologies } from "../apps/j-appdet/src/modules/engine.js";
import { compareVersions } from "../apps/j-appdet/src/modules/cve.js";
import { extractRadarScanUuid, parseRadarScanResult } from "../apps/j-appdet/src/modules/radar.js";
import {
  lookupIP,
  parseDbIpCsv,
  getCountryName,
  getFlagAssetPath,
  bgpToolsUrl,
  heBgpUrl,
  getToolbarFlagIconPath,
  DEFAULT_V4_INDEX,
} from "../apps/j-flag/src/modules/ipdb.js";
import { DEFAULT_FONT_SETTINGS, resolveFontForHost, buildInjectedCSS } from "../apps/j-font/src/modules/fonts.js";
import {
  DEFAULT_PROXY_SETTINGS,
  resolveProxyForUrl,
  resolveActiveDnsConfig,
  toFirefoxProxyInfo,
  isBypassedHost,
} from "../apps/j-proxy/src/modules/router.js";
import {
  DEFAULT_RTL_SETTINGS,
  DEFAULT_GITHUB_PROFILES_URL,
  JFONT_EXTENSION_ID,
  detectTextDirection,
  resolveRtlForHost,
  buildRtlCSS,
  parseRemoteProfilesManifest,
} from "../apps/j-rtl/src/modules/rtl.js";
import {
  DEFAULT_SOCIAL_SETTINGS,
  SEED_MEDIA_LIBRARY,
  detectPlatform,
  normalizeMediaInput,
  computeRelatedSuggestions,
  buildFocusCSS,
  formatTimestamp,
} from "../apps/j-social/src/modules/social.js";

test("Firefox theme sync: falls back cleanly when no custom theme is active", () => {
  const dark = extractFirefoxThemeTokens({}, { mode: "system", systemDark: true });
  assert.equal(dark.scheme, "dark");
  assert.equal(dark.hasFirefoxTheme, false);
  assert.deepEqual(dark.vars, {});

  const light = extractFirefoxThemeTokens({}, { mode: "light", systemDark: true });
  assert.equal(light.scheme, "light");
  assert.equal(light.hasFirefoxTheme, false);
});

test("Firefox theme sync: extracts dark/light scheme and WCAG-contrast tokens from active Firefox theme", () => {
  const alpenglow = {
    properties: { color_scheme: "dark" },
    colors: {
      ntp_background: "#1b1429",
      ntp_card_background: "#261c3a",
      ntp_text: "#f7f3ff",
      toolbar_field_border_focus: "#e28cff",
      popup_highlight: "#ac70ff",
    },
  };
  const tokens = extractFirefoxThemeTokens(alpenglow, { mode: "system", systemDark: false, surface: "options" });
  assert.equal(tokens.scheme, "dark");
  assert.equal(tokens.hasFirefoxTheme, true);
  assert.equal(tokens.vars["--bg"], "#1b1429");
  assert.equal(tokens.vars["--accent"], "#e28cff");

  const accentBg = parseColor(tokens.vars["--nav-active-bg"]);
  const accentText = parseColor(tokens.vars["--nav-active-text"]);
  assert.ok(accentBg && accentText, "Expected parsed nav active colors");
  assert.ok(contrastRatio(accentBg, accentText) >= 4.5, "Nav active pill text must maintain >= 4.5:1 contrast");
});

test("J ADS Blocker: parses rules, blocks ad URLs, honors exceptions and allowlist", () => {
  const list = [
    "! Test filter list",
    "||ads.example.com^",
    "@@||allowed.ads.example.com^",
    "||tracker.test^$removeparam=utm_source",
  ].join("\n");
  const parsed = parseFilterList(list);
  const engine = createNetworkEngine(parsed, { allowlist: ["trusted.site"] });

  const blocked = engine.match({
    url: "https://ads.example.com/banner.js",
    type: "script",
    siteHost: "news.site",
  });
  assert.equal(blocked.blocked, true);

  const excepted = engine.match({
    url: "https://allowed.ads.example.com/ok.js",
    type: "script",
    siteHost: "news.site",
  });
  assert.equal(excepted.blocked, false);

  const allowlisted = engine.match({
    url: "https://ads.example.com/banner.js",
    type: "script",
    siteHost: "trusted.site",
  });
  assert.equal(allowlisted.blocked, false);
});

test("J Agent: domain matching enforces real domain boundaries and ships valid profiles", () => {
  assert.ok(DEFAULT_UA_PROFILES.length >= 4, "Should ship built-in UA profiles");
  const rules = [
    { id: "1", host: "example.com", mode: "subdomains", uaProfileId: DEFAULT_UA_PROFILES[0].id, enabled: true },
    { id: "2", host: "exact.org", mode: "exact", uaProfileId: DEFAULT_UA_PROFILES[0].id, enabled: true },
  ];

  assert.equal(findRuleForHost(rules, "example.com")?.id, "1");
  assert.equal(findRuleForHost(rules, "sub.example.com")?.id, "1");
  assert.equal(findRuleForHost(rules, "notexample.com"), null);
  assert.equal(findRuleForHost(rules, "exact.org")?.id, "2");
  assert.equal(findRuleForHost(rules, "sub.exact.org"), null);
});

test("J App Detector: detects technologies and versions from headers/HTML and compares CVE versions", () => {
  const realDb = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "apps/j-appdet/src/databases/technologies.json"), "utf8"),
  );
  assert.ok(
    Object.keys(realDb.technologies || {}).length >= 1000,
    "Expected Wappalyzer-enriched DB to hold >= 1000 technologies",
  );
  const { technologies } = detectTechnologies(realDb, {
    url: "https://blog.example.org/",
    headers: { server: "nginx/1.26.1" },
    meta: { generator: "WordPress 6.6.2" },
    html: '<meta name="generator" content="WordPress 6.6.2"><link rel="stylesheet" href="/wp-content/themes/site/style.css">',
    scriptUrls: ["https://blog.example.org/wp-includes/js/jquery/jquery.min.js?ver=3.7.1"],
    linkUrls: [],
    cookieNames: [],
    globals: [],
  });
  const wp = technologies.find((t) => /wordpress/i.test(t.name));
  const ngx = technologies.find((t) => /nginx/i.test(t.name));
  assert.ok(wp, "WordPress should be detected from real technologies.json");
  assert.ok(ngx, "Nginx should be detected from real technologies.json");
  assert.ok(wp.icon.endsWith(".svg"), "Detected technology icon should end in .svg");

  // Rich signal stress test: detects >= 23 distinct technologies & normalizes object sig.meta
  const richTechs = detectTechnologies(realDb, {
    url: "https://shop.example.org/checkout",
    headers: {
      server: "nginx/1.26.1",
      "x-powered-by": "PHP/8.2.18 Express",
      "cf-ray": "8c123-FRA",
      "x-cache": "HIT",
      "strict-transport-security": "max-age=31536000",
    },
    meta: { generator: "WordPress 6.6.2", viewport: "width=device-width", "msapplication-TileColor": "#ffffff" },
    html: [
      '<meta name="generator" content="WordPress 6.6.2">',
      '<link rel="stylesheet" href="/wp-content/plugins/woocommerce/assets/css/woocommerce.css">',
      '<link rel="stylesheet" href="/wp-content/plugins/elementor/assets/css/frontend.min.css">',
      '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css">',
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">',
      '<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css">',
      '<script src="/wp-includes/js/jquery/jquery.min.js?ver=3.7.1"></script>',
      '<script src="/wp-includes/js/jquery/jquery-migrate.min.js?ver=3.4.1"></script>',
      '<script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/vue@3.4.0/dist/vue.global.prod.js"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/axios@1.7.2/dist/axios.min.js"></script>',
      '<script src="https://www.googletagmanager.com/gtag/js?id=G-TEST123"></script>',
      '<script src="https://www.google-analytics.com/analytics.js"></script>',
      '<script src="https://www.google.com/recaptcha/api.js"></script>',
      '<script src="https://unpkg.com/htmx.org@2.0.0"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/alpinejs@3.14.0/dist/cdn.min.js"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.js"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.js"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.min.js"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/moment@2.30.1/moment.min.js"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/highlight.js@11.9.0/lib/core.min.js"></script>',
    ].join("\n"),
    scriptUrls: [
      "https://shop.example.org/wp-includes/js/jquery/jquery.min.js?ver=3.7.1",
      "https://unpkg.com/react@18/umd/react.production.min.js",
      "https://cdn.jsdelivr.net/npm/vue@3.4.0/dist/vue.global.prod.js",
      "https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js",
      "https://cdn.jsdelivr.net/npm/axios@1.7.2/dist/axios.min.js",
      "https://www.googletagmanager.com/gtag/js?id=G-TEST123",
      "https://www.google-analytics.com/analytics.js",
      "https://www.google.com/recaptcha/api.js",
      "https://cdn.jsdelivr.net/npm/alpinejs@3.14.0/dist/cdn.min.js",
      "https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.js",
      "https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.js",
      "https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.min.js",
      "https://cdn.jsdelivr.net/npm/moment@2.30.1/moment.min.js",
    ],
    linkUrls: [],
    cookieNames: ["woocommerce_cart_hash", "PHPSESSID"],
    globals: ["React", "Vue", "jQuery", "lodash", "bootstrap", "gtag", "ga", "Alpine", "Swiper", "Chart", "THREE"],
  });
  assert.ok(richTechs.technologies.length >= 20, `Expected >=20 detected technologies, got ${richTechs.technologies.length}`);
  assert.ok(richTechs.technologies.every((t) => typeof t.icon === "string" && t.icon.endsWith(".svg")));

  // Test Wappalyzer js, dom, cookies value regex, implies & excludes
  const customWappDb = {
    categories: { 12: { name: "JavaScript frameworks" }, 18: { name: "Web frameworks" } },
    technologies: {
      React: { cats: [12], js: { "React.version": "^([\\d.]+)$\\;version:\\1" } },
      "Next.js": { cats: [18], dom: { "script#__NEXT_DATA__": { exists: "" } }, implies: ["React"] },
      Ember: { cats: [12], js: { "Ember.VERSION": "\\;confidence:50" } },
      Vue: { cats: [12], js: { "Vue.version": "" }, excludes: ["Ember"] },
      "Cookie App": { cats: [19], cookies: { app_mode: "^pro$" } },
    },
  };
  const wapRes = detectTechnologies(customWappDb, {
    url: "https://app.example.org/",
    headers: {},
    html: "",
    meta: {},
    scriptUrls: [],
    linkUrls: [],
    cookies: { app_mode: "pro" },
    cookieNames: ["app_mode"],
    js: { "React.version": "18.3.1", "Vue.version": "3.4.0", "Ember.VERSION": "4.0" },
    dom: { "script#__NEXT_DATA__": { exists: true } },
  });
  assert.ok(wapRes.technologies.some((t) => t.name === "Next.js"), "DOM match should detect Next.js");
  assert.ok(wapRes.technologies.some((t) => t.name === "React" && t.version === "18.3.1"), "JS dot-path should detect React version");
  assert.ok(wapRes.technologies.some((t) => t.name === "Vue"), "JS dot-path should detect Vue");
  assert.equal(wapRes.technologies.some((t) => t.name === "Ember"), false, "Higher-confidence Vue excludes lower-confidence Ember");
  assert.ok(wapRes.technologies.some((t) => t.name === "Cookie App"), "Cookie value regex should match app_mode=pro");

  assert.equal(compareVersions("1.26.1", "1.24.0") > 0, true);
  assert.equal(compareVersions("6.6.2", "6.6.2"), 0);
});

test("J App Detector Expert: extracts Cloudflare Radar scan UUIDs and parses Radar URL Scanner summaries", () => {
  const uuid = extractRadarScanUuid("https://radar.cloudflare.com/scan/2215e157-7a13-48f8-a7fc-255d33d037c4/summary");
  assert.equal(uuid, "2215e157-7a13-48f8-a7fc-255d33d037c4");

  const parsed = parseRadarScanResult({
    result: {
      task: { uuid, url: "https://example.org/" },
      page: { domain: "example.org", status: 200, ip: "93.184.216.34", asn: "15133", asnname: "Edgecast", country: "US" },
      verdicts: { overall: { malicious: false, categories: [] } },
      stats: { requests: 18, dataLength: 42000, domainCount: 3, ipCount: 2 },
      meta: {
        processors: {
          radarRank: { data: [{ bucket: 5000 }] },
          domainCategories: { data: [{ name: "Technology" }] },
          wappalyzer: { data: [{ name: "Cloudflare", version: "", confidence: 100 }] },
        },
      },
      lists: {
        certificates: [{ protocol: "TLSv1.3", issuer: "DigiCert", validTo: "2027-01-01" }],
        ips: ["93.184.216.34"],
      },
    },
  });
  assert.equal(parsed.scanUuid, uuid);
  assert.equal(parsed.network.asn, "AS15133");
  assert.equal(parsed.verdict.label, "Clean");
  assert.equal(parsed.rankAndCategories.radarRankBucket, 5000);
  assert.equal(parsed.technologies[0].name, "Cloudflare");
  assert.equal(parsed.reportUrl, `https://radar.cloudflare.com/scan/${uuid}/summary`);
});

test("J Flag: resolves public IPv4, IPv6, private LAN, and custom DB-IP CSV ranges locally", () => {
  const gh = lookupIP("140.82.112.4");
  assert.equal(gh.cc, "US");
  assert.equal(gh.asn, "AS36459");
  assert.match(gh.org, /GitHub/i);

  const hetzner = lookupIP("2a01:4f8:c17:1::2");
  assert.equal(hetzner.cc, "DE");
  assert.equal(hetzner.asn, "AS24940");

  const lan = lookupIP("192.168.1.50");
  assert.equal(lan.isPrivate, true);
  assert.equal(lan.cc, "LOCAL");

  const custom = parseDbIpCsv("198.51.100.0,198.51.100.255,JP,AS64512,Example Tokyo DC");
  assert.equal(custom.v4.length, 1);
  const customHit = lookupIP("198.51.100.42", custom.v4);
  assert.equal(customHit.cc, "JP");
  assert.equal(customHit.asn, "AS64512");

  assert.equal(getCountryName("DE", "en"), "Germany");
  assert.equal(getCountryName("DE", "fa"), "آلمان");
  assert.equal(getFlagAssetPath("DE"), "../assets/flags/de.svg");

  // Non-overlapping seed + Iranian ISPs + DigitalOcean + BGP inspection URLs + Toolbar SVG path
  for (let i = 0; i < DEFAULT_V4_INDEX.length - 1; i++) {
    assert.ok(
      DEFAULT_V4_INDEX[i].end < DEFAULT_V4_INDEX[i + 1].start,
      `BUILTIN_V4_SEED ranges must not overlap at index ${i}`,
    );
  }
  const aparatIp = lookupIP("185.147.178.10");
  assert.equal(aparatIp.cc, "IR");
  assert.equal(aparatIp.asn, "AS60976");
  const doIp = lookupIP("104.131.12.10");
  assert.equal(doIp.cc, "US");
  assert.equal(doIp.asn, "AS14061");

  assert.equal(bgpToolsUrl("AS13335"), "https://bgp.tools/as/13335");
  assert.equal(heBgpUrl("13335"), "https://bgp.he.net/AS13335");
  assert.equal(getToolbarFlagIconPath("IR"), "src/assets/flags/ir.svg");
  assert.equal(getToolbarFlagIconPath("LOCAL"), "src/assets/icons/icon-48.png");
});

test("J Font: defaults OFF on general sites, auto-enables on AI sites, honors per-site rules, and builds valid CSS", () => {
  // Default settings: OFF on github.com, ON on chatgpt.com & claude.ai
  const ghDefault = resolveFontForHost("github.com", DEFAULT_FONT_SETTINGS);
  assert.equal(ghDefault.active, false);
  const gptDefault = resolveFontForHost("chatgpt.com", DEFAULT_FONT_SETTINGS);
  assert.equal(gptDefault.active, true);
  assert.equal(gptDefault.reason, "ai-default");

  const settings = {
    ...DEFAULT_FONT_SETTINGS,
    defaultFontId: "vazirmatn",
    rules: [
      { id: "r1", host: "arvancloud.ir", mode: "subdomains", fontId: "dastkhat", scalePercent: 110, enabled: true },
      { id: "r2", host: "excluded.example.com", mode: "exact", fontId: "vazirmatn", scalePercent: 100, enabled: false },
    ],
  };

  const dastkhat = resolveFontForHost("docs.arvancloud.ir", settings);
  assert.equal(dastkhat.active, true);
  assert.equal(dastkhat.font.id, "dastkhat");
  assert.equal(dastkhat.scalePercent, 110);

  const excluded = resolveFontForHost("excluded.example.com", settings);
  assert.equal(excluded.active, false);

  const css = buildInjectedCSS(dastkhat, (rel) => `moz-extension://test/${rel}`);
  assert.match(css, /@font-face/);
  assert.match(css, /Dastkhat/);
  assert.match(css, /font-size:\s*110%/);
});

test("J Proxy: routes Smart Split, Global, Direct, RFC1918 bypass, and SOCKS5 remote DNS cleanly", () => {
  const s = {
    ...DEFAULT_PROXY_SETTINGS,
    mode: "smart",
    rules: [
      { id: "r1", host: "github.com", mode: "subdomains", profileId: "local-socks5", enabled: true },
    ],
  };

  // Bypass localhost & RFC1918
  assert.equal(isBypassedHost("localhost", s), true);
  assert.equal(isBypassedHost("192.168.1.10", s), true);
  assert.equal(resolveProxyForUrl("http://127.0.0.1:3000/", s).proxyInfo.type, "direct");

  // Smart rule matching with SOCKS5 proxyDNS
  const gh = resolveProxyForUrl("https://api.github.com/repos", s);
  assert.equal(gh.proxyInfo.type, "socks");
  assert.equal(gh.proxyInfo.proxyDNS, true);
  assert.equal(toFirefoxProxyInfo(gh.profile).port, 10808);

  // Direct mode ignores proxy rules & switches to direct DNS
  const direct = resolveProxyForUrl("https://github.com/", { ...s, mode: "direct" });
  assert.deepEqual(direct.proxyInfo, { type: "direct" });
  assert.equal(direct.dnsConfig.kind, "direct");
  assert.equal(direct.dnsConfig.endpoint, "178.22.122.100");

  // Country / Geo-location routing + Split DNS
  const geoState = {
    ...s,
    countryRules: [
      { id: "g-ir", countryCode: "IR", profileId: "direct", enabled: true },
      { id: "g-de", countryCode: "DE", profileId: "local-socks5", enabled: true },
    ],
  };
  const irDec = resolveProxyForUrl("https://aparat.com/v/abc", geoState);
  assert.equal(irDec.countryCode, "IR");
  assert.equal(irDec.reason, "geo-direct");
  assert.equal(irDec.proxyInfo.type, "direct");
  assert.equal(irDec.dnsConfig.kind, "direct");

  const deDec = resolveProxyForUrl("https://hetzner.com/", geoState);
  assert.equal(deDec.countryCode, "DE");
  assert.equal(deDec.reason, "geo-proxy");
  assert.equal(deDec.proxyInfo.type, "socks");
  assert.equal(deDec.dnsConfig.kind, "proxy");

  const customProxyDns = resolveActiveDnsConfig(true, {
    ...s,
    dnsSettings: { proxyDnsMode: "cloudflare-doh", directDnsMode: "403-online", forceProxyDns: true },
  });
  assert.equal(customProxyDns.endpoint, "https://cloudflare-dns.com/dns-query");
});

test("J Social: supports YouTube, Vimeo, Direct, and all 6 Iranian video platforms with posters and cross-site suggestions", () => {
  assert.equal(detectPlatform("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "youtube");
  assert.equal(detectPlatform("https://x.com/mozilla"), "x");
  assert.equal(detectPlatform("https://files.vidstack.io/sprite-fight/720p.mp4"), "direct");
  assert.equal(detectPlatform("https://www.aparat.com/v/jtools8"), "aparat");
  assert.equal(detectPlatform("https://www.namasha.com/v/UiDesign24"), "namasha");
  assert.equal(detectPlatform("https://ifilo.net/v/VidstackHLS"), "ifilo");
  assert.equal(detectPlatform("https://www.cafevido.com/v/OpenTools99"), "cafevideo");
  assert.equal(detectPlatform("https://tamasha.com/v/BunTS2026"), "tamasha");
  assert.equal(detectPlatform("https://video.varzesh3.com/video/318940"), "varzesh3video");

  const ap = normalizeMediaInput("https://www.aparat.com/v/jtools8", "Firefox Add-on Tutorial");
  assert.equal(ap.platform, "aparat");
  assert.equal(ap.embedUrl, "https://www.aparat.com/video/video/embed/videohash/jtools8/vt/frame");
  assert.ok(ap.posterFallback.startsWith("data:image/svg+xml"), "Expected resilient SVG fallback poster");

  const v3 = normalizeMediaInput("https://video.varzesh3.com/video/318940");
  assert.equal(v3.platform, "varzesh3video");
  assert.equal(v3.embedUrl, "https://video.varzesh3.com/embed/318940");

  const yt = normalizeMediaInput("https://youtu.be/dQw4w9WgXcQ");
  assert.equal(yt.platform, "youtube");
  assert.equal(yt.src, "youtube/dQw4w9WgXcQ");
  assert.match(yt.poster, /maxresdefault\.jpg/);

  const vm = normalizeMediaInput("https://vimeo.com/640499893");
  assert.equal(vm.platform, "vimeo");
  assert.equal(vm.src, "vimeo/640499893");

  // Title-driven suggestions span multiple platforms
  const suggestions = computeRelatedSuggestions(SEED_MEDIA_LIBRARY[0], SEED_MEDIA_LIBRARY, [], 8);
  assert.ok(suggestions.length >= 6, "Should return cross-platform related suggestions");
  const platformsInSuggestions = new Set(suggestions.map((s) => s.platform));
  assert.ok(platformsInSuggestions.size >= 4, "Suggestions should span across multiple platforms");

  const css = buildFocusCSS("youtube", DEFAULT_SOCIAL_SETTINGS);
  assert.match(css, /ytd-reel-shelf-renderer/);
  assert.match(css, /#related/);

  const disabledCss = buildFocusCSS("youtube", { ...DEFAULT_SOCIAL_SETTINGS, focusEnabled: false });
  assert.equal(disabledCss, "");

  assert.equal(formatTimestamp(94), "1:34");
  assert.equal(formatTimestamp(3665), "1:01:05");
});

test("J RTL: activates strictly on supported AI sites & custom sites, emits zero font rules, and parses GitHub updates", () => {
  const rtlProfiles = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "apps/j-rtl/src/profiles/rtl-profiles.json"), "utf8"),
  ).profiles;
  assert.equal(rtlProfiles.length, 15, "Should bundle all 15 AI site profiles");
  for (const prof of rtlProfiles) {
    assert.ok(prof.css && prof.css.trim().length > 20, `Profile ${prof.id} must include dedicated RTL CSS rules`);
    assert.equal(/@font-face/i.test(prof.css), false, `Profile ${prof.id} must not declare @font-face`);
    assert.equal(/font-family/i.test(prof.css), false, `Profile ${prof.id} must not declare font-family`);
  }
  assert.equal(JFONT_EXTENSION_ID, "jtools-font@jdevloper.id");
  assert.equal(
    DEFAULT_GITHUB_PROFILES_URL,
    "https://raw.githubusercontent.com/javadalmasi/J-Tools/main/apps/j-rtl/src/profiles/rtl-profiles.json",
  );

  // Unsupported site must stay inactive unless added as custom site
  const unsupported = resolveRtlForHost("github.com", rtlProfiles, DEFAULT_RTL_SETTINGS);
  assert.equal(unsupported.supported, false);
  assert.equal(unsupported.active, false);

  // Supported AI site activates automatically
  for (const [host, id] of [
    ["chatgpt.com", "chatgpt"],
    ["claude.ai", "claude"],
    ["gemini.google.com", "gemini"],
    ["chat.deepseek.com", "deepseek"],
    ["www.perplexity.ai", "perplexity"],
    ["grok.com", "grok"],
    ["copilot.microsoft.com", "copilot"],
    ["chat.qwen.ai", "qwen"],
    ["chat.z.ai", "z-ai"],
  ]) {
    const res = resolveRtlForHost(host, rtlProfiles, DEFAULT_RTL_SETTINGS);
    assert.equal(res.supported, true, `${host} should be supported`);
    assert.equal(res.active, true, `${host} should be active`);
    assert.equal(res.profile.id, id);
  }

  // Custom user site with manual CSS overrides cleanly
  const customSettings = {
    ...DEFAULT_RTL_SETTINGS,
    customSites: [{ id: "cs1", host: "docs.example.ir", mode: "subdomains", customCss: ".doc { direction: rtl; }", enabled: true }],
  };
  const customRes = resolveRtlForHost("sub.docs.example.ir", rtlProfiles, customSettings);
  assert.equal(customRes.supported, true);
  assert.equal(customRes.source, "custom");

  // CSS strictly preserves code/math LTR and never sets fonts (delegated to J Font)
  const css = buildRtlCSS(customRes, customSettings);
  assert.equal(/@font-face/i.test(css), false, "J RTL must not inject @font-face rules");
  assert.equal(/font-family/i.test(css), false, "J RTL must not inject font-family rules");
  assert.match(css, /\.katex/);
  assert.match(css, /\.doc \{ direction: rtl; \}/);

  // Direction detection strips code/URLs before checking RTL ratio
  assert.equal(detectTextDirection("سلام دنیا! این یک متن آزمایشی است https://example.com").isRTL, true);
  assert.equal(detectTextDirection("Hello world ```سلام``` https://example.com/سلام").isRTL, false);

  // Remote GitHub manifest parser strips accidental @font-face rules
  const parsed = parseRemoteProfilesManifest({
    version: "1.2.0",
    profiles: [
      { id: "test-ai", name: "Test AI", hosts: ["test.ai"], css: "@font-face { src: local(x); } main { direction: rtl; }" },
    ],
  });
  assert.equal(parsed.profiles[0].css.includes("@font-face"), false);
});

test("All 8 Firefox MV3 extensions have valid manifests, uncropped Mozilla-style icons, Vidstack CSP safety, and built .xpi packages", () => {
  const apps = ["j-ads", "j-agent", "j-appdet", "j-flag", "j-font", "j-proxy", "j-rtl", "j-social"];
  const seenIds = new Set();

  for (const slug of apps) {
    const appDir = path.join(process.cwd(), "apps", slug);
    const manifestPath = path.join(appDir, "manifest.json");
    assert.ok(fs.existsSync(manifestPath), `Missing manifest for ${slug}`);
    const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    assert.equal(m.manifest_version, 3, `${slug} must be MV3`);
    assert.ok(Array.isArray(m.permissions) && m.permissions.includes("theme"), `${slug} must request theme permission`);

    const expectedIdMap = {
      "j-ads": "jtools-ads@jdevloper.id",
      "j-agent": "jtools-agent@jdevloper.id",
      "j-appdet": "jtools-appdet@jdevloper.id",
      "j-flag": "jtools-flag@jdevloper.id",
      "j-font": "jtools-font@jdevloper.id",
      "j-proxy": "jtools-proxy@jdevloper.id",
      "j-rtl": "jtools-rtl@jdevloper.id",
      "j-social": "jtools-social@jdevloper.id",
    };
    const id = m.browser_specific_settings?.gecko?.id;
    assert.equal(id, expectedIdMap[slug], `${slug} gecko.id must match ${expectedIdMap[slug]}`);
    assert.ok(id && !seenIds.has(id), `${slug} must have unique gecko.id`);
    seenIds.add(id);
    assert.equal(m.homepage_url, "https://github.com/javadalmasi/J-Tools", `${slug} homepage_url must match repository`);

    if (slug === "j-proxy") {
      assert.ok(m.permissions.includes("dns"), "j-proxy must declare dns permission");
    }

    assert.ok(fs.existsSync(path.join(appDir, m.action.default_popup)), `${slug} missing popup`);
    assert.ok(fs.existsSync(path.join(appDir, m.options_ui.page)), `${slug} missing options`);
    assert.ok(fs.existsSync(path.join(appDir, "src/assets/icons/icon.svg")), `${slug} missing Mozilla-style SVG icon`);

    for (const [file, expectedDim] of [["icon-48.png", 48], ["icon-96.png", 96]]) {
      const pngPath = path.join(appDir, "src/assets/icons", file);
      assert.ok(fs.existsSync(pngPath), `${slug} missing ${file}`);
      const png = fs.readFileSync(pngPath);
      const w = png.readUInt32BE(16);
      const h = png.readUInt32BE(20);
      assert.equal(w, expectedDim, `${slug} ${file} width must be ${expectedDim}`);
      assert.equal(h, expectedDim, `${slug} ${file} height must be ${expectedDim}`);
    }

    // Verify corresponding .xpi archive exists and begins with PKZIP magic bytes
    const xpiPath = path.join(process.cwd(), "dist", `${slug}-${m.version}.xpi`);
    assert.ok(fs.existsSync(xpiPath), `Missing built .xpi package: ${xpiPath}`);
    const head = fs.readFileSync(xpiPath).subarray(0, 4);
    assert.deepEqual([...head], [0x50, 0x4b, 0x03, 0x04], `${slug}.xpi must start with PKZIP signature`);
  }

  // Verify j-social local Vidstack bundle contains zero external jsDelivr imports
  const vidstackJs = fs.readFileSync(path.join(process.cwd(), "apps/j-social/src/vendor/vidstack/vidstack.js"), "utf8");
  assert.equal(vidstackJs.includes("cdn.jsdelivr.net"), false, "Vidstack bundle must not reference remote jsDelivr CDN");
});
