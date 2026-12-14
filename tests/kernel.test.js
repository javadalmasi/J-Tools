/**
 * Shared kernel tests: kv write-verification, repository serialization +
 * mirror recovery, parameterized IndexedDB schema, plus per-app module tests
 * (J Flag geoip pipeline, J Font rules/CSS, J Agent rules/profiles).
 */
import test from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { createKV, WriteVerificationError } from "../apps/j-flag/src/core/storage/kv.js";
import { createRepository, deepEqual } from "../apps/j-flag/src/core/storage/repository.js";
import { initDB } from "../apps/j-flag/src/core/storage/db.js";
import { hostMatchesRule, normalizeHostname, validateHost } from "../apps/j-flag/src/core/utils/domain.js";
import { parseIP, isPrivateIP } from "../apps/j-flag/src/core/utils/ip.js";

/* ------------------------------------------------------------------- kv */

function memoryArea() {
  const store = new Map();
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const key of list) if (store.has(key)) out[key] = store.get(key);
      return out;
    },
    async set(obj) {
      for (const [key, value] of Object.entries(obj)) store.set(key, value);
    },
    async remove(key) {
      store.delete(key);
    },
  };
}

test("kv: set + get round-trip and read-back verification", async () => {
  const kv = createKV(memoryArea());
  await kv.set("a", { x: 1 });
  assert.deepEqual(await kv.get("a"), { x: 1 });
  await kv.set("b", [1, 2, 3]);
  assert.deepEqual(await kv.get("b"), [1, 2, 3]);
  assert.equal(await kv.get("missing", "fallback"), "fallback");
});

test("kv: set detects a tampered write", async () => {
  const area = memoryArea();
  const kv = createKV({
    ...area,
    async set(obj) {
      // simulate a dropped write
    },
    async get(keys) {
      return {};
    },
  });
  await assert.rejects(() => kv.set("k", { v: 1 }), WriteVerificationError);
});

test("kv: serialized updates do not interleave", async () => {
  const area = memoryArea();
  const kv = createKV(area);
  const jobs = [];
  for (let i = 0; i < 50; i++) {
    jobs.push(
      kv.update("counter", (current) => (current || 0) + 1),
    );
  }
  await Promise.all(jobs);
  assert.equal(await kv.get("counter"), 50);
});

/* ----------------------------------------------------------- repository */

test("repository: add, update, remove with verification + mirror", async () => {
  initDB({
    name: "test-kernel",
    version: 1,
    stores: { items: { keyPath: "id", indexes: [] } },
  });
  const kv = createKV(memoryArea());
  const repo = createRepository({
    storeName: "items",
    kv,
    mirrorKey: "mirror.items",
    idPrefix: "it",
  });

  const added = await repo.add({ name: "first" });
  assert.ok(added.id.startsWith("it_"));
  assert.equal(added.name, "first");

  const updated = await repo.update(added.id, { name: "renamed" });
  assert.equal(updated.name, "renamed");

  assert.equal((await repo.list()).length, 1);
  assert.equal(await repo.stats(), 1);

  await repo.remove(added.id);
  assert.equal(await repo.stats(), 0);
  // mirror is now empty too
  assert.deepEqual(await kv.get("mirror.items"), []);
});

test("repository: replaceAll + recoverFromMirror", async () => {
  initDB({
    name: "test-kernel2",
    version: 1,
    stores: { things: { keyPath: "id", indexes: [] } },
  });
  const kv = createKV(memoryArea());
  const repo = createRepository({ storeName: "things", kv, mirrorKey: "mirror.things", idPrefix: "th" });
  await repo.replaceAll([{ name: "a" }, { name: "b" }, { name: "c" }]);
  assert.equal(await repo.stats(), 3);
  // Simulate a corrupted IndexedDB (store cleared) while the mirror survives.
  const { clear } = await import("../apps/j-flag/src/core/storage/db.js");
  await clear("things");
  assert.equal(await repo.stats(), 0);
  const recovered = await repo.recoverFromMirror();
  assert.equal(recovered.recovered, 3);
  assert.equal(await repo.stats(), 3);
});

test("deepEqual handles blobs and nested objects", () => {
  assert.ok(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
  assert.ok(!deepEqual({ a: 1 }, { a: 2 }));
  assert.ok(!deepEqual({ a: 1, b: 2 }, { a: 1 }));
});

/* --------------------------------------------------------------- domain */

test("domain: normalize + validate + host matching", () => {
  assert.equal(normalizeHostname("https://Example.COM/path"), "example.com");
  assert.equal(normalizeHostname("  WWW.example.com "), "www.example.com");
  const check = validateHost("example.com");
  assert.equal(check.ok, true);
  assert.equal(check.host, "example.com");
  assert.equal(validateHost("not a domain").ok, false);

  assert.ok(hostMatchesRule("sub.example.com", "example.com", "subdomains"));
  assert.ok(hostMatchesRule("example.com", "example.com", "subdomains"));
  assert.ok(!hostMatchesRule("notexample.com", "example.com", "subdomains"));
  assert.ok(!hostMatchesRule("sub.example.com", "example.com", "exact"));
});

test("ip: parse + private detection", () => {
  const ip = parseIP("192.168.1.10");
  assert.equal(ip.version, 4);
  assert.ok(isPrivateIP(ip));
  const ip2 = parseIP("8.8.8.8");
  assert.ok(!isPrivateIP(ip2));
  assert.equal(parseIP("not-an-ip"), null);
});

/* -------------------------------------------------- J Flag: geoip build */

test("j-flag: buildIPDatabaseFromCSV + lookup round-trip", async () => {
  initDB({
    name: "test-jflag",
    version: 1,
    stores: { ipdb: { keyPath: "id", indexes: [] } },
  });
  const { buildIPDatabaseFromCSV, validateIPDatabase, createGeoIP, installIPDatabase } = await import(
    "../apps/j-flag/src/modules/geoip.js"
  );
  const csv = [
    "# header",
    "1.2.3.0,1.2.3.255,DE",
    "8.8.8.0,8.8.8.255,US",
    "2001:4860::,2001:4860:ffff:ffff:ffff:ffff:ffff:ffff,US",
    "not,valid,ZZ",
    "2.2.2.2,notanip,FR",
  ].join("\n");

  const built = await buildIPDatabaseFromCSV(csv);
  assert.equal(built.meta.counts.ipv4, 2);
  assert.equal(built.meta.counts.ipv6, 1);
  const check = validateIPDatabase(built.buffer4, built.buffer6);
  assert.equal(check.ok, true, check.errors.join(","));

  await installIPDatabase({ buffer4: built.buffer4, buffer6: built.buffer6, meta: built.meta });
  const geoip = createGeoIP({ staticBuffers: { v4: built.buffer4, v6: built.buffer6, meta: built.meta } });
  const us = await geoip.lookup("8.8.8.8");
  assert.equal(us.countryCode, "US");
  const de = await geoip.lookup("1.2.3.77");
  assert.equal(de.countryCode, "DE");
  const v6 = await geoip.lookup("2001:4860:4860::8888");
  assert.equal(v6.countryCode, "US");
  const missed = await geoip.lookup("9.9.9.9");
  assert.equal(missed, null);
});

/* --------------------------------------------------- J Font: rules + CSS */

test("j-font: rule validation, matching and CSS build", async () => {
  const { createFontManager, validateFontRule, BUNDLED_FONTS, MAX_CUSTOM_FONTS } = await import(
    "../apps/j-font/src/modules/fonts.js"
  );
  const kv = createKV(memoryArea());
  const manager = createFontManager(kv);

  await manager.addRule({ host: "Example.COM ", mode: "subdomains", fontId: "vazirmatn", weight: 450, rtl: true });
  const rules = await manager.listRules();
  assert.equal(rules.length, 1);
  assert.equal(rules[0].host, "example.com");
  assert.equal(rules[0].weight, 500); // rounded to the nearest 100

  const match = await manager.ruleForHost("sub.example.com");
  assert.ok(match);
  assert.equal(await manager.ruleForHost("other.com"), null);

  // duplicate host rejected
  await assert.rejects(() => manager.addRule({ host: "example.com", fontId: "vazirmatn" }));

  const fonts = await manager.listFonts();
  assert.ok(fonts.length >= BUNDLED_FONTS.length);
  const css = manager.buildCSS(match, fonts);
  assert.ok(css.includes("@font-face"));
  assert.ok(css.includes("JF Vazirmatn"));
  assert.ok(css.includes("direction:rtl"));

  // custom font limit + fallback when deleted
  for (let i = 0; i < MAX_CUSTOM_FONTS; i++) {
    await manager.addCustomFont({ name: `f${i}`, family: `f${i}`, dataUrl: "data:font/woff2;base64,AA==", size: 1000, type: "font/woff2" });
  }
  await assert.rejects(() =>
    manager.addCustomFont({ name: "over", family: "over", dataUrl: "data:font/woff2;base64,AA==", size: 1000, type: "font/woff2" }),
  );
  const custom = await manager.listCustomFonts();
  await manager.updateRule(rules[0].id, { fontId: custom[0].id });
  await manager.removeCustomFont(custom[0].id);
  const rulesAfter = await manager.listRules();
  assert.equal(rulesAfter[0].fontId, "default");

  assert.throws(() => validateFontRule({ host: "bad" }), /دامنه/);
});

/* ------------------------------------------------- J Agent: rules + profiles */

test("j-agent: profile normalization and domain rule matching", async () => {
  const { normalizeProfile, guessPlatform, DEFAULT_UA_PROFILES } = await import(
    "../apps/j-agent/src/modules/profiles.js"
  );
  const { findRuleForHost } = await import("../apps/j-agent/src/modules/rules.js");

  const profile = normalizeProfile({
    id: "x",
    name: "Test",
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/138.0.0.0 Safari/537.36",
  });
  assert.equal(profile.platform, "windows");
  assert.equal(guessPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), "ios");
  assert.throws(() => normalizeProfile({ ua: "short" }), /User-Agent/);
  assert.throws(() => normalizeProfile({ ua: "Mozilla/5.0 (Windows NT 10.0) x\r\ny" }), /خط جدید/);

  // findRuleForHost: exact beats subdomain, longer host beats shorter.
  const rules = [
    { host: "example.com", mode: "subdomains", enabled: true, uaProfileId: "a" },
    { host: "shop.example.com", mode: "exact", enabled: true, uaProfileId: "b" },
    { host: "disabled.com", mode: "subdomains", enabled: false, uaProfileId: "a" },
  ];
  assert.equal(findRuleForHost(rules, "example.com").uaProfileId, "a");
  assert.equal(findRuleForHost(rules, "sub.example.com").uaProfileId, "a");
  assert.equal(findRuleForHost(rules, "shop.example.com").uaProfileId, "b");
  assert.equal(findRuleForHost(rules, "sub.disabled.com"), null);
  assert.equal(findRuleForHost(rules, "notexample.com"), null);

  // repository-backed rules with mirror + duplicate guard
  // (initDB comes from the j-agent copy of the kernel: each app bundles it)
  const { initDB: initAgentDB } = await import("../apps/j-agent/src/core/storage/db.js");
  initAgentDB({
    name: "test-jagent",
    version: 1,
    stores: { domains: { keyPath: "id", indexes: [{ name: "host", keyPath: "host", unique: true }] } },
  });
  const { createKV: kv2 } = await import("../apps/j-agent/src/core/storage/kv.js");
  const { createDomainRepository } = await import("../apps/j-agent/src/modules/rules.js");
  const kvAgent = kv2(memoryArea());
  const repo = createDomainRepository(kvAgent);
  await repo.addRule({ host: "example.com", mode: "subdomains", uaProfileId: DEFAULT_UA_PROFILES[0].id });
  await assert.rejects(() => repo.addRule({ host: "example.com", uaProfileId: "x" }));
  const updated = await repo.updateByHost("example.com", { mode: "exact" });
  assert.equal(updated.mode, "exact");
  const removed = await repo.removeByHost("example.com");
  assert.ok(removed.ok);
});
