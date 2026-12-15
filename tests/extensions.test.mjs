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
import { lookupIP, parseDbIpCsv, getCountryName, getFlagAssetPath } from "../apps/j-flag/src/modules/ipdb.js";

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

test("All four Firefox MV3 extensions have valid manifests, theme permission, and unique IDs", () => {
  const apps = ["j-ads", "j-agent", "j-appdet", "j-flag"];
  const seenIds = new Set();
  for (const slug of apps) {
    const manifestPath = path.join(process.cwd(), "apps", slug, "manifest.json");
    assert.ok(fs.existsSync(manifestPath), `Missing manifest for ${slug}`);
    const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    assert.equal(m.manifest_version, 3, `${slug} must be MV3`);
    assert.ok(Array.isArray(m.permissions) && m.permissions.includes("theme"), `${slug} must request theme permission`);
    const id = m.browser_specific_settings?.gecko?.id;
    assert.ok(id && !seenIds.has(id), `${slug} must have unique gecko.id`);
    seenIds.add(id);
    assert.ok(fs.existsSync(path.join(process.cwd(), "apps", slug, m.action.default_popup)));
    assert.ok(fs.existsSync(path.join(process.cwd(), "apps", slug, m.options_ui.page)));
  }
});
