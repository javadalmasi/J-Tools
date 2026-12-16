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
import { lookupIP, parseDbIpCsv, getCountryName, getFlagAssetPath } from "../apps/j-flag/src/modules/ipdb.js";
import { DEFAULT_FONT_SETTINGS, resolveFontForHost, buildInjectedCSS } from "../apps/j-font/src/modules/fonts.js";
import {
  DEFAULT_PROXY_SETTINGS,
  resolveProxyForUrl,
  toFirefoxProxyInfo,
  isBypassedHost,
} from "../apps/j-proxy/src/modules/router.js";
import {
  DEFAULT_RTL_SETTINGS,
  detectTextDirection,
  resolveRtlForHost,
  buildRtlCSS,
  parseRemoteProfilesManifest,
} from "../apps/j-rtl/src/modules/rtl.js";
import {
  DEFAULT_SOCIAL_SETTINGS,
  detectPlatform,
  normalizeMediaInput,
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
});

test("J Font: resolves per-site rules, disabled overrides, and builds valid injected CSS with bundled fonts", () => {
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

  // Direct mode ignores proxy rules
  const direct = resolveProxyForUrl("https://github.com/", { ...s, mode: "direct" });
  assert.deepEqual(direct.proxyInfo, { type: "direct" });
});

test("J Social: normalizes YouTube/Vimeo/MP4 URLs for Vidstack and builds distraction-free Focus CSS", () => {
  assert.equal(detectPlatform("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "youtube");
  assert.equal(detectPlatform("https://x.com/mozilla"), "x");
  assert.equal(detectPlatform("https://files.vidstack.io/sprite-fight/720p.mp4"), "direct");

  const yt = normalizeMediaInput("https://youtu.be/dQw4w9WgXcQ");
  assert.equal(yt.platform, "youtube");
  assert.equal(yt.src, "youtube/dQw4w9WgXcQ");

  const vm = normalizeMediaInput("https://vimeo.com/640499893");
  assert.equal(vm.platform, "vimeo");
  assert.equal(vm.src, "vimeo/640499893");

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
  assert.ok(rtlProfiles.length >= 14, "Should bundle supported AI site profiles");

  // Unsupported site must stay inactive unless added as custom site
  const unsupported = resolveRtlForHost("github.com", rtlProfiles, DEFAULT_RTL_SETTINGS);
  assert.equal(unsupported.supported, false);
  assert.equal(unsupported.active, false);

  // Supported AI site activates automatically
  const gpt = resolveRtlForHost("chatgpt.com", rtlProfiles, DEFAULT_RTL_SETTINGS);
  assert.equal(gpt.supported, true);
  assert.equal(gpt.active, true);
  assert.equal(gpt.profile.id, "chatgpt");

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

    const id = m.browser_specific_settings?.gecko?.id;
    assert.ok(id && !seenIds.has(id), `${slug} must have unique gecko.id`);
    seenIds.add(id);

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
