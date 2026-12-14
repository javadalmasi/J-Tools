/**
 * CVE service tests with a mocked NVD API.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  parseVersion,
  compareVersions,
  buildCpeName,
  cpeParts,
  createLimiter,
  createCveService,
} from "../apps/j-appdet/src/modules/cve.js";

function mockArea() {
  const store = new Map();
  return {
    store,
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

function mockKV(area) {
  // Minimal kv with the same interface subset used by the CVE service.
  return {
    async get(key, fallback) {
      const bag = await area.get([key]);
      return bag[key] === undefined ? fallback : bag[key];
    },
    async set(key, value) {
      await area.set({ [key]: value });
    },
  };
}

function nvdFixture() {
  return {
    totalResults: 2,
    vulnerabilities: [
      {
        cve: {
          id: "CVE-2024-1111",
          published: "2024-02-01T00:00:00.000",
          descriptions: [{ lang: "en", value: "RCE in the thing when crafted input is parsed." }],
          metrics: { cvssMetricV31: [{ cvssData: { baseScore: 9.8, baseSeverity: "CRITICAL" } }] },
          references: [{ url: "https://example.com/advisory", tags: ["Vendor Advisory"] }],
          configurations: [{ nodes: [{ cpeMatch: [
            { vulnerable: true, criteria: "cpe:2.3:a:acme:thing:6.0.0:*:*:*:*:*:*:*", versionStartIncluding: "6.0.0", versionEndExcluding: "6.5.3" },
          ] }] }],
        },
      },
      {
        cve: {
          id: "CVE-2023-2222",
          descriptions: [{ lang: "en", value: "XSS in old versions." }],
          metrics: { cvssMetricV31: [{ cvssData: { baseScore: 5.4, baseSeverity: "MEDIUM" } }] },
          configurations: [{ nodes: [{ cpeMatch: [
            { vulnerable: true, criteria: "cpe:2.3:a:acme:thing:4.9.0:*:*:*:*:*:*:*" },
          ] }] }],
        },
      },
      {
        cve: {
          id: "CVE-2022-3333",
          descriptions: [{ lang: "en", value: "Affects a different product." }],
          configurations: [{ nodes: [{ cpeMatch: [
            { vulnerable: true, criteria: "cpe:2.3:a:other:product:*:*:*:*:*:*:*:*" },
          ] }] }],
        },
      },
    ],
  };
}

test("cve: version helpers", () => {
  assert.deepEqual(parseVersion("6.5.2"), [6, 5, 2, 0]);
  assert.equal(parseVersion("abc"), null);
  assert.equal(compareVersions([6, 5, 2, 0], [6, 5, 10, 0]), -1);
  assert.equal(compareVersions([7, 0, 0, 0], [6, 99, 99, 0]), 1);
  assert.equal(compareVersions([1, 0, 0, 0], [1, 0, 0, 0]), 0);
});

test("cve: CPE building and parsing", () => {
  const cpe = buildCpeName({ vendor: "acme", product: "thing" }, "6.5.2");
  assert.equal(cpe, "cpe:2.3:a:acme:thing:6\\.5\\.2:*:*:*:*:*:*:*");
  const parts = cpeParts(cpe);
  assert.equal(parts.vendor, "acme");
  assert.equal(parts.product, "thing");
});

test("cve: limiter respects its budget", async () => {
  const limiter = createLimiter(2, 60);
  const t0 = Date.now();
  await limiter.wait();
  await limiter.wait();
  await limiter.wait(); // must wait ~60ms
  const elapsed = Date.now() - t0;
  assert.ok(elapsed >= 50, `expected a delay, got ${elapsed}ms`);
});

test("cve: vulnerabilitiesFor filters by version and caches", async () => {
  const area = mockArea();
  const kv = mockKV(area);
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return { ok: true, status: 200, json: async () => nvdFixture() };
  };
  const service = createCveService(kv, fetchImpl);

  const result = await service.vulnerabilitiesFor({ vendor: "acme", product: "thing" }, "6.5.2");
  assert.equal(calls, 1);
  // The 4.9.0-only CVE and the other-product CVE must be filtered out;
  // the ranged CVE applies (6.0.0 <= 6.5.2 < 6.5.3).
  assert.equal(result.cves.length, 1);
  assert.equal(result.cves[0].id, "CVE-2024-1111");
  assert.equal(result.cves[0].score, 9.8);
  assert.equal(result.cves[0].severity, "CRITICAL");
  assert.equal(result.cves[0].affected_range, ">= 6.0.0, < 6.5.3");

  // Cached second call performs no network request.
  const cached = await service.vulnerabilitiesFor({ vendor: "acme", product: "thing" }, "6.5.2");
  assert.equal(calls, 1);
  assert.equal(cached.fromCache, true);
  assert.equal(cached.cves.length, 1);
});

test("cve: version outside the range is not flagged", async () => {
  const area = mockArea();
  const service = createCveService(mockKV(area), async () => ({ ok: true, status: 200, json: async () => nvdFixture() }));
  const result = await service.vulnerabilitiesFor({ vendor: "acme", product: "thing" }, "6.5.3");
  assert.equal(result.cves.length, 0);
});

test("cve: NVD throttle surfaces as an error", async () => {
  const area = mockArea();
  const service = createCveService(mockKV(area), async () => ({ ok: false, status: 429, json: async () => ({}) }));
  await assert.rejects(
    () => service.vulnerabilitiesFor({ vendor: "acme", product: "thing" }, "6.5.2"),
    /محدودیت NVD/,
  );
});
