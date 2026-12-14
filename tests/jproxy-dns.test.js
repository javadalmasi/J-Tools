/**
 * J Proxy Toggle — DNS-over-HTTPS tests: wireformat codec, provider map,
 * profile normalization and the resolver-selection logic mirrored from the
 * background (auto mode follows the proxy state).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { encodeQuery, decodeResponse, providerURL, DNS_PROVIDERS } from "../apps/j-proxy/src/core/net/doh.js";
import { normalizeDNS, DEFAULT_SETTINGS } from "../apps/j-proxy/src/constants.js";

/* --------------------------------------------------------------- codec */

test("encodeQuery builds a DNS wireformat A query for example.com", () => {
  const q = encodeQuery("example.com", "A");
  assert.equal(q[0], 0x12); // id
  assert.equal(q[2], 0x01); // recursion desired
  assert.equal(q[5], 1); // qdcount
  // qname: 7 "example" 3 "com" 0
  assert.equal(q[12], 7);
  assert.equal(q[20], 3);
  assert.equal(q[24], 0);
  assert.equal(q[25], 0); // type A high byte
  assert.equal(q[26], 1); // type A low byte
});

test("decodeResponse parses a captured A answer (Cloudflare shape)", () => {
  // hand-built: id 0x1234, flags 0x8180, qd 1, an 1, query example.com A,
  // answer A 93.184.216.34
  const q = encodeQuery("example.com", "A");
  const answer = [
    0xc0, 0x0c, // name pointer to 12
    0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x0e, 0x10, // type A, class IN, TTL 3600
    0x00, 0x04, 93, 184, 216, 34, // rdlength 4, rdata
  ];
  const packet = Buffer.concat([Buffer.from(q), Buffer.from(answer)]);
  packet.writeUInt16BE(1, 6); // ancount = 1
  const decoded = decodeResponse(packet.buffer.slice(packet.byteOffset, packet.byteOffset + packet.byteLength));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.answers.length, 1);
  assert.equal(decoded.answers[0].type, "A");
  assert.equal(decoded.answers[0].data, "93.184.216.34");
});

/* ------------------------------------------------------- provider mapping */

test("providerURL maps ids and custom endpoints", () => {
  assert.equal(providerURL("system"), "");
  assert.equal(providerURL("shecan"), "https://dns.shecan.ir/dns-query");
  assert.equal(providerURL("cloudflare"), "https://cloudflare-dns.com/dns-query");
  assert.equal(providerURL("unknown-id"), "");
  assert.equal(providerURL("custom", "https://doh.example/query"), "https://doh.example/query");
  assert.equal(providerURL("custom", "  "), "");
});

test("DNS_PROVIDERS covers system + iranian + international + custom", () => {
  const ids = DNS_PROVIDERS.map((p) => p.id);
  for (const id of ["system", "shecan", "electro", "begzar", "403", "radar", "cloudflare", "google", "quad9", "custom"]) {
    assert.ok(ids.includes(id), id);
  }
  // every non-custom preset carries a real https endpoint
  for (const p of DNS_PROVIDERS.filter((p) => p.id !== "system" && p.id !== "custom")) {
    assert.ok(/^https:\/\/.+\/dns-query$/.test(p.url), p.id);
  }
});

/* ---------------------------------------------------- settings normalize */

test("normalizeDNS repairs partial/broken stored shapes", () => {
  assert.deepEqual(normalizeDNS(null), DEFAULT_SETTINGS.dns);
  assert.deepEqual(normalizeDNS({}), DEFAULT_SETTINGS.dns);
  assert.deepEqual(
    normalizeDNS({ mode: "proxy", direct: { provider: "shecan" } }),
    { mode: "proxy", direct: { provider: "shecan", customUrl: "" }, proxy: { provider: "system", customUrl: "" } },
  );
  assert.deepEqual(
    normalizeDNS({ mode: "bogus", proxy: { provider: "custom", customUrl: " https://x/dns-query " } }),
    { mode: "auto", direct: { provider: "system", customUrl: "" }, proxy: { provider: "custom", customUrl: "https://x/dns-query" } },
  );
});

/* --------------------------------- resolver selection (mirrors background) */

function activeDNSFor(dns, proxyOn, configured = true) {
  const s = { dns: normalizeDNS(dns) };
  const p = { enabled: proxyOn && configured, host: "p.example", port: 1080 };
  let mode = s.dns.mode;
  if (mode !== "direct" && mode !== "proxy") mode = p.enabled ? "proxy" : "direct";
  const profile = mode === "proxy" ? s.dns.proxy : s.dns.direct;
  return { mode, profile };
}

test("resolver selection: auto follows the proxy state, manual modes pin", () => {
  const shecan = { provider: "shecan", customUrl: "" };
  const cf = { provider: "cloudflare", customUrl: "" };
  const dns = { mode: "auto", direct: shecan, proxy: cf };

  assert.deepEqual(activeDNSFor(dns, false), { mode: "direct", profile: shecan });
  assert.deepEqual(activeDNSFor(dns, true), { mode: "proxy", profile: cf });
  assert.deepEqual(activeDNSFor({ ...dns, mode: "direct" }, true), { mode: "direct", profile: shecan });
  assert.deepEqual(activeDNSFor({ ...dns, mode: "proxy" }, false), { mode: "proxy", profile: cf });
  // unconfigured proxy → direct even when "on"
  assert.deepEqual(activeDNSFor(dns, true, false), { mode: "direct", profile: shecan });
});
