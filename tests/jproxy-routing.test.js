/**
 * J Proxy Toggle — smart routing tests: CIDR matching, decision pipeline,
 * rule normalization, package merge semantics and the binary geo lookups.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseIP } from "../apps/j-proxy/src/core/utils/ip.js";
import { parseCIDR, ipInCIDR, matchCIDRList, normalizeIPRangeList } from "../apps/j-proxy/src/core/net/cidr.js";
import {
  decide,
  matchDomainList,
  mergeDomainList,
  needsDestinationIP,
  requiredGeoKinds,
  isLocalAddress,
  hostIsIPLiteral,
} from "../apps/j-proxy/src/core/net/engine.js";
import { createGeo } from "../apps/j-proxy/src/core/net/geo.js";
import { normalizeRouting, DEFAULT_ROUTING, REASON_KEYS } from "../apps/j-proxy/src/constants.js";

/* ------------------------------------------------------------------- CIDR */

test("parseCIDR accepts valid IPv4 CIDRs and canonicalizes host bits", () => {
  const entry = parseCIDR("91.99.20.77/16");
  assert.equal(entry.version, 4);
  assert.equal(entry.prefix, 16);
  assert.equal(entry.cidr, "91.99.0.0/16");
  assert.deepEqual(Array.from(entry.network), [91, 99, 0, 0]);
});

test("parseCIDR accepts bare IPs as /32 and /128", () => {
  assert.equal(parseCIDR("8.8.8.8").cidr, "8.8.8.8");
  assert.equal(parseCIDR("8.8.8.8").prefix, 32);
  const v6 = parseCIDR("2001:db8::1");
  assert.equal(v6.prefix, 128);
  assert.equal(v6.cidr, "2001:db8::1");
});

test("parseCIDR handles IPv6 CIDRs", () => {
  const entry = parseCIDR("2001:db8:aaaa:bbbb:cccc:dddd:eeee:ffff/32");
  assert.equal(entry.version, 6);
  assert.equal(entry.prefix, 32);
  assert.equal(entry.cidr, "2001:db8::/32");
});

test("parseCIDR rejects garbage", () => {
  for (const bad of ["", "abc", "10.0.0.300/8", "10.0.0.0/33", "2001:db8::/129", "::/x", "1.2.3.4/"]) {
    assert.equal(parseCIDR(bad), null, bad);
  }
});

test("ipInCIDR matches ranges on both IP versions", () => {
  const range = parseCIDR("91.99.0.0/16");
  assert.equal(ipInCIDR(parseIP("91.99.255.1"), range), true);
  assert.equal(ipInCIDR(parseIP("91.100.0.1"), range), false);
  assert.equal(ipInCIDR(parseIP("::ffff:91.99.0.1"), range), false);

  const zero = parseCIDR("0.0.0.0/0");
  assert.equal(ipInCIDR(parseIP("1.2.3.4"), zero), true);

  const v6 = parseCIDR("2a02:ff00::/24");
  assert.equal(ipInCIDR(parseIP("2a02:ff10::1"), v6), true);
  assert.equal(ipInCIDR(parseIP("2a02:fe00::1"), v6), false);
});

test("matchCIDRList returns the matched entry", () => {
  const entries = [parseCIDR("8.8.0.0/16"), parseCIDR("1.1.1.1")].map((e) => e);
  assert.equal(matchCIDRList(parseIP("8.8.4.4"), entries), "8.8.0.0/16");
  assert.equal(matchCIDRList(parseIP("1.1.1.1"), entries), "1.1.1.1");
  assert.equal(matchCIDRList(parseIP("9.9.9.9"), entries), null);
});

test("normalizeIPRangeList dedupes and drops invalid entries", () => {
  const { list, parsed, invalid } = normalizeIPRangeList([
    { cidr: "8.8.0.0/16" },
    "8.8.0.0/16", // duplicate after canonicalization
    "not-a-range",
    { cidr: "1.1.1.1" },
  ]);
  assert.equal(list.length, 2);
  assert.equal(parsed.length, 2);
  assert.equal(invalid.length, 1);
  assert.deepEqual(list, [{ cidr: "8.8.0.0/16" }, { cidr: "1.1.1.1" }]);
});

/* --------------------------------------------------------- domain rules */

test("matchDomainList matches exact hosts and subdomains only", () => {
  const list = ["example.com"];
  assert.equal(matchDomainList("example.com", list), "example.com");
  assert.equal(matchDomainList("mail.example.com", list), "example.com");
  assert.equal(matchDomainList("a.b.example.com", list), "example.com");
  assert.equal(matchDomainList("notexample.com", list), null);
  assert.equal(matchDomainList("example.com.evil.net", list), null);
});

test("mergeDomainList dedupes and reports additions", () => {
  const result = mergeDomainList(["OpenAI.com", "chatgpt.com"], ["openai.com", "claude.ai", "claude.ai", ""]);
  assert.deepEqual(result.list, ["openai.com", "chatgpt.com", "claude.ai"]);
  assert.equal(result.added.length, 1);
  assert.equal(result.skipped, 3);
});

test("isLocalAddress covers LAN, loopback and intranet names", () => {
  for (const host of ["localhost", "192.168.1.1", "10.0.0.5", "172.16.0.1", "172.31.255.255", "intranet", "::1", "fe80::1", "fd00::5"]) {
    assert.equal(isLocalAddress(host), true, host);
  }
  for (const host of ["example.com", "8.8.8.8", "172.32.0.1", "2001:db8::1"]) {
    assert.equal(isLocalAddress(host), false, host);
  }
});

test("hostIsIPLiteral detects literal destinations", () => {
  assert.equal(hostIsIPLiteral("8.8.8.8"), true);
  assert.equal(hostIsIPLiteral("[2001:db8::1]"), true);
  assert.equal(hostIsIPLiteral("2001:db8::1"), true);
  assert.equal(hostIsIPLiteral("example.com"), false);
});

/* ------------------------------------------------------ decision engine */

function baseRules(overrides = {}) {
  return {
    domains: { force: [], exempt: [], ...(overrides.domains || {}) },
    countries: { force: [], exempt: [], ...(overrides.countries || {}) },
    ipRanges: { force: [], exempt: [], ...(overrides.ipRanges || {}) },
    asn: { force: [], exempt: [], ...(overrides.asn || {}) },
  };
}

function makeDecision(rules, extra = {}) {
  return decide({
    proxyEnabled: true,
    configured: true,
    skipLocal: true,
    host: "example.com",
    rules,
    parsedRanges: {
      force: normalizeIPRangeList(rules.ipRanges.force).parsed,
      exempt: normalizeIPRangeList(rules.ipRanges.exempt).parsed,
    },
    destinationIP: null,
    geo: { cc: null, asn: null },
    ...extra,
  });
}

test("proxy off always connects directly", () => {
  const rules = baseRules({ domains: { force: ["example.com"] } });
  const result = decide({
    proxyEnabled: false,
    configured: true,
    skipLocal: true,
    host: "example.com",
    rules,
    parsedRanges: { force: [], exempt: [] },
    destinationIP: null,
    geo: { cc: null, asn: null },
  });
  assert.equal(result.useProxy, false);
  assert.equal(result.reason, "proxy-off");
});

test("local addresses bypass before any rule", () => {
  const rules = baseRules({ domains: { force: ["192.168.1.1"] } });
  const result = makeDecision(rules, { host: "192.168.1.1" });
  assert.equal(result.useProxy, false);
  assert.equal(result.reason, "local");
});

test("forced domains win over exempt domains", () => {
  const rules = baseRules({ domains: { force: ["example.com"], exempt: ["example.com"] } });
  const result = makeDecision(rules);
  assert.equal(result.useProxy, true);
  assert.equal(result.reason, "forced-domain");
});

test("exempt domains connect directly (subdomain match)", () => {
  const rules = baseRules({ domains: { exempt: ["example.com"] } });
  const result = makeDecision(rules, { host: "cdn.example.com" });
  assert.equal(result.useProxy, false);
  assert.equal(result.reason, "exempt-domain");
  assert.equal(result.matched, "example.com");
});

test("forced IP ranges apply to literal and resolved destinations", () => {
  const rules = baseRules({ ipRanges: { force: [{ cidr: "91.99.0.0/16" }] } });
  const direct = makeDecision(rules, { host: "hello.ir", destinationIP: parseIP("91.99.5.5"), geo: { cc: "DE", asn: 24940 } });
  assert.equal(direct.useProxy, true);
  assert.equal(direct.reason, "forced-ip");
  assert.equal(direct.matched, "91.99.0.0/16");

  const outside = makeDecision(rules, { host: "hello.ir", destinationIP: parseIP("92.0.0.1"), geo: { cc: "DE", asn: 24940 } });
  assert.equal(outside.reason, "default");
});

test("exempt IP ranges connect directly", () => {
  const rules = baseRules({ ipRanges: { exempt: [{ cidr: "91.99.0.0/16" }] } });
  const result = makeDecision(rules, { host: "x.ir", destinationIP: parseIP("91.99.1.1"), geo: { cc: null, asn: null } });
  assert.equal(result.useProxy, false);
  assert.equal(result.reason, "exempt-ip");
});

test("country rules force and exempt by destination country", () => {
  const forceRules = baseRules({ countries: { force: ["IR"] } });
  assert.equal(makeDecision(forceRules, { destinationIP: parseIP("78.157.42.1"), geo: { cc: "IR", asn: 62442 } }).reason, "forced-country");
  assert.equal(makeDecision(forceRules, { destinationIP: parseIP("8.8.8.8"), geo: { cc: "US", asn: 15169 } }).reason, "default");

  const exemptRules = baseRules({ countries: { exempt: ["de"] } });
  const result = makeDecision(exemptRules, { destinationIP: parseIP("91.99.0.1"), geo: { cc: "DE", asn: 24940 } });
  assert.equal(result.useProxy, false);
  assert.equal(result.reason, "exempt-country");
  assert.equal(result.matched, "DE");
});

test("ASN rules force and exempt by destination ASN", () => {
  const rules = baseRules({ asn: { exempt: [{ asn: 58224 }] } });
  const hit = makeDecision(rules, { destinationIP: parseIP("2.188.1.1"), geo: { cc: "IR", asn: 58224 } });
  assert.equal(hit.useProxy, false);
  assert.equal(hit.reason, "exempt-asn");
  assert.equal(hit.matched, "AS58224");

  const forceRules = baseRules({ asn: { force: [{ asn: 15169 }] } });
  assert.equal(makeDecision(forceRules, { destinationIP: parseIP("8.8.8.8"), geo: { cc: "US", asn: 15169 } }).reason, "forced-asn");
});

test("IP rules take precedence over country and ASN rules", () => {
  const rules = baseRules({
    countries: { force: ["US"] },
    asn: { force: [{ asn: 15169 }] },
    ipRanges: { exempt: [{ cidr: "8.8.8.0/24" }] },
  });
  const result = makeDecision(rules, { destinationIP: parseIP("8.8.8.8"), geo: { cc: "US", asn: 15169 } });
  assert.equal(result.useProxy, false);
  assert.equal(result.reason, "exempt-ip");
});

test("unknown destination IP falls back to the default (proxy)", () => {
  const rules = baseRules({ countries: { force: ["US"] } });
  const result = makeDecision(rules, { destinationIP: null, geo: { cc: null, asn: null } });
  assert.equal(result.useProxy, true);
  assert.equal(result.reason, "default");
});

test("needsDestinationIP and requiredGeoKinds reflect the active rules", () => {
  assert.equal(needsDestinationIP(baseRules()), false);
  assert.equal(needsDestinationIP(baseRules({ domains: { force: ["a.com"] } })), false);
  assert.equal(needsDestinationIP(baseRules({ countries: { force: ["IR"] } })), true);
  assert.equal(needsDestinationIP(baseRules({ ipRanges: { exempt: [{ cidr: "1.1.1.1" }] } })), true);
  assert.equal(needsDestinationIP(baseRules({ asn: { force: [{ asn: 1 }] } })), true);

  assert.deepEqual(requiredGeoKinds(baseRules({ countries: { force: ["IR"] } })), { country: true, asn: false });
  assert.deepEqual(requiredGeoKinds(baseRules({ asn: { force: [{ asn: 1 }] } })), { country: false, asn: true });
});

test("every reason code has a translation key", () => {
  const knownReasons = [
    "proxy-off", "invalid-host", "local", "forced-domain", "exempt-domain",
    "forced-ip", "exempt-ip", "forced-country", "exempt-country",
    "forced-asn", "exempt-asn", "default",
  ];
  for (const reason of knownReasons) assert.ok(REASON_KEYS[reason], reason);
});

/* ------------------------------------------------------ routing storage */

test("normalizeRouting sanitizes and normalizes every category", () => {
  const clean = normalizeRouting({
    domains: { force: ["Example.COM", "example.com", "", "b.com"], exempt: ["a.com"] },
    countries: { force: ["ir", "X1"], exempt: [] },
    ipRanges: { force: [{ cidr: "8.8.0.0/16" }, { cidr: "8.8.0.0/16" }], exempt: [] },
    asn: { force: [{ asn: 15169, name: "Google" }, { asn: "as15169" }, { asn: -5 }], exempt: [] },
    imported: { "iran-restricted": "2026-12-10T10:00:00.000Z", bad: "" },
  });
  assert.deepEqual(clean.domains.force, ["example.com", "b.com"]);
  assert.deepEqual(clean.countries.force, ["IR"]);
  assert.equal(clean.ipRanges.force.length, 1);
  assert.equal(clean.asn.force.length, 1);
  assert.equal(clean.asn.force[0].asn, 15169);
  assert.equal(clean.imported["iran-restricted"], "2026-12-10T10:00:00.000Z");
  assert.equal(clean.imported.bad, undefined);

  // IPv6 + prefix canonicalization flows through storage untouched.
  const v6 = normalizeRouting({ ipRanges: { force: [{ cidr: "2a02:ff00::/24" }] } });
  assert.equal(v6.ipRanges.force[0].cidr, "2a02:ff00::/24");
});

test("normalizeRouting heals missing fields", () => {
  const clean = normalizeRouting(null);
  assert.deepEqual(clean, DEFAULT_ROUTING);
  const partial = normalizeRouting({ domains: { force: ["a.com"] } });
  assert.deepEqual(partial.domains.exempt, []);
  assert.deepEqual(partial.countries, { force: [], exempt: [] });
});

/* ------------------------------------------------------------ packages */

const PKG_DIR = new URL("../apps/j-proxy/src/packages/", import.meta.url);

for (const id of ["iran-restricted", "china-blocked", "russia-restricted"]) {
  test(`package ${id} is well-formed`, async () => {
    const pkg = JSON.parse(readFileSync(new URL(`${id}.json`, PKG_DIR), "utf8"));
    assert.equal(pkg.id, id);
    assert.equal(pkg.target, "force");
    assert.ok(pkg.name && pkg.nameEn);
    assert.ok(pkg.description && pkg.descriptionEn);
    assert.ok(Array.isArray(pkg.domains) && pkg.domains.length >= 10);
    for (const domain of pkg.domains) {
      assert.match(domain, /^[a-z0-9.\-]+\.[a-z]{2,}$/i, domain);
    }
    assert.equal(new Set(pkg.domains).size, pkg.domains.length, "duplicate domains");
  });
}

test("the Iran package carries the requested Persian name", () => {
  const pkg = JSON.parse(readFileSync(new URL("iran-restricted.json", PKG_DIR), "utf8"));
  assert.equal(pkg.name, "دامنه‌های محدود در ایران");
});

test("importing a package twice changes nothing the second time", () => {
  const pkg = JSON.parse(readFileSync(new URL("iran-restricted.json", PKG_DIR), "utf8"));
  const first = mergeDomainList([], pkg.domains);
  assert.equal(first.added.length, pkg.domains.length);
  const second = mergeDomainList(first.list, pkg.domains);
  assert.equal(second.added.length, 0);
  assert.deepEqual(second.list, first.list);
});

/* ---------------------------------------------------------- geo lookups */

/** Build a tiny JTIPDB1 buffer: [range -> country-index]. */
function buildCountryDB(ranges) {
  const count = ranges.length;
  const buffer = new ArrayBuffer(32 + count * 9);
  const view = new DataView(buffer);
  const magic = "JTIPDB1\x00";
  for (let i = 0; i < 8; i++) view.setUint8(i, magic.charCodeAt(i));
  view.setUint16(8, 1, true);
  view.setUint16(10, 9, true);
  view.setUint32(12, count, true);
  ranges.forEach((range, i) => {
    const off = 32 + i * 9;
    view.setUint32(off, range.start, true);
    view.setUint32(off + 4, range.end, true);
    view.setUint8(off + 8, range.idx);
  });
  return buffer;
}

/** Build a tiny JTASDB1 buffer: [range -> asn]. */
function buildASNDB(ranges) {
  const count = ranges.length;
  const buffer = new ArrayBuffer(32 + count * 12);
  const view = new DataView(buffer);
  const magic = "JTASDB1\x00";
  for (let i = 0; i < 8; i++) view.setUint8(i, magic.charCodeAt(i));
  view.setUint16(8, 1, true);
  view.setUint16(10, 12, true);
  view.setUint32(12, count, true);
  ranges.forEach((range, i) => {
    const off = 32 + i * 12;
    view.setUint32(off, range.start, true);
    view.setUint32(off + 4, range.end, true);
    view.setUint32(off + 8, range.asn, true);
  });
  return buffer;
}

test("geo country and ASN binary search over synthetic databases", async () => {
  const geo = createGeo({});
  geo.useStaticBuffers({
    country: {
      v4: buildCountryDB([
        { start: ip4n("1.0.0.0"), end: ip4n("1.0.0.255"), idx: 0 },
        { start: ip4n("8.8.0.0"), end: ip4n("8.8.255.255"), idx: 1 },
        { start: ip4n("78.157.0.0"), end: ip4n("78.157.255.255"), idx: 2 },
      ]),
      v6: buildCountryDB([]),
      meta: { countries: ["US", "DE", "IR"] },
    },
    asn: {
      v4: buildASNDB([
        { start: ip4n("8.8.0.0"), end: ip4n("8.8.255.255"), asn: 15169 },
        { start: ip4n("78.157.0.0"), end: ip4n("78.157.255.255"), asn: 62442 },
      ]),
      v6: buildASNDB([]),
      meta: {},
    },
    asnNames: { "15169": "Google LLC", "62442": "Respina Networks" },
  });

  assert.equal(geo.countryOf(parseIP("8.8.4.4")), "DE");
  assert.equal(geo.countryOf(parseIP("78.157.42.1")), "IR");
  assert.equal(geo.countryOf(parseIP("9.9.9.9")), null); // not covered
  assert.equal(geo.asnOf(parseIP("8.8.4.4")), 15169);
  assert.equal(geo.asnOf(parseIP("78.157.42.1")), 62442);
  assert.equal(geo.asnOf(parseIP("1.0.0.1")), null);

  assert.equal(await geo.asnName(15169), "Google LLC");
  assert.equal(await geo.asnName(999999), null);

  const hits = await geo.asnSearch("google");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].asn, 15169);
});

test("geo lookup resolves country + ASN + flag path together", async () => {
  const geo = createGeo({});
  geo.useStaticBuffers({
    country: {
      v4: buildCountryDB([{ start: ip4n("78.157.0.0"), end: ip4n("78.157.255.255"), idx: 0 }]),
      v6: buildCountryDB([]),
      meta: { countries: ["IR"] },
    },
    asn: {
      v4: buildASNDB([{ start: ip4n("78.157.0.0"), end: ip4n("78.157.255.255"), asn: 62442 }]),
      v6: buildASNDB([]),
      meta: {},
    },
    asnNames: { "62442": "Respina Networks" },
  });
  const result = await geo.lookup("78.157.42.1");
  assert.equal(result.ip, "78.157.42.1");
  assert.equal(result.countryCode, "IR");
  assert.equal(result.flag, "src/assets/flags/ir.svg");
  assert.equal(result.asn, 62442);
  assert.equal(result.asnName, "Respina Networks");
  assert.ok(result.country); // localized display name (Persian under fa locale)
});

test("geo lookup survives missing databases (all-unknown)", async () => {
  const geo = createGeo({});
  geo.useStaticBuffers({ country: null, asn: null });
  const result = await geo.lookup("8.8.8.8");
  assert.equal(result.countryCode, null);
  assert.equal(result.asn, null);
  assert.equal(result.asnName, null);
});

/** @param {string} s */
function ip4n(s) {
  const [a, b, c, d] = s.split(".").map(Number);
  return ((a << 24) >>> 0) + (b << 16) + (c << 8) + d;
}
