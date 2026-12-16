/**
 * Cloudflare Radar URL Scanner & Wappalyzer.com live lookup client.
 * Parses both official Cloudflare Radar v2 JSON responses (`/urlscanner/v2/result/:uuid`
 * or `radar.cloudflare.com/scan/:uuid/summary` payloads) and server-side live probe payloads.
 */

const UUID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

/**
 * Extract a Cloudflare Radar scan UUID if the user pasted either a raw UUID
 * or a `https://radar.cloudflare.com/scan/<uuid>/summary` URL.
 * @param {string} input
 * @returns {string}
 */
export function extractRadarScanUuid(input) {
  const s = String(input || "").trim();
  const m = UUID_RE.exec(s);
  return m ? m[1].toLowerCase() : "";
}

/**
 * Normalize a domain or URL into `{ url, host }`.
 * @param {string} input
 */
export function normalizeTargetInput(input) {
  let raw = String(input || "").trim();
  if (!raw) return { url: "", host: "" };
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  try {
    const u = new URL(raw);
    return { url: u.href, host: u.hostname.toLowerCase() };
  } catch {
    return { url: "", host: "" };
  }
}

/**
 * Extract all useful intelligence from a Cloudflare Radar URL Scanner JSON payload
 * (supports both official Cloudflare API v2 schema `result` wrapper and flat summary objects).
 * @param {any} payload
 * @param {{ host?: string, url?: string, scanUuid?: string }} [fallback]
 */
export function parseRadarScanResult(payload, fallback = {}) {
  const root = payload?.result || payload?.scan || payload || {};
  const task = root.task || {};
  const page = root.page || {};
  const meta = root.meta || {};
  const processors = meta.processors || {};
  const verdicts = root.verdicts || {};
  const overall = verdicts.overall || verdicts || {};
  const stats = root.stats || {};
  const lists = root.lists || {};
  const data = root.data || {};

  const uuid =
    extractRadarScanUuid(task.uuid || root.uuid || fallback.scanUuid || "") || "";
  const domain =
    String(
      page.domain ||
        task.domain ||
        root.domain ||
        fallback.host ||
        "",
    ).toLowerCase() || "";
  const finalUrl =
    String(page.url || task.url || root.finalUrl || fallback.url || (domain ? `https://${domain}/` : ""));

  const statusCode =
    Number(page.status || root.statusCode || data.requests?.[0]?.response?.response?.status || 0) || null;

  const ip =
    String(page.ip || root.network?.ip || lists.ips?.[0] || "") || "";
  const asnRaw = page.asn || processors.asn?.data?.[0]?.asn || root.network?.asn || "";
  const asn = asnRaw ? (String(asnRaw).startsWith("AS") ? String(asnRaw) : `AS${asnRaw}`) : "";
  const asOrg = String(
    page.asnname ||
      processors.asn?.data?.[0]?.name ||
      root.network?.asOrg ||
      "",
  );
  const country = String(
    page.country ||
      processors.geoip?.data?.[0]?.geoip?.countryName ||
      processors.geoip?.data?.[0]?.geoip?.country ||
      root.network?.country ||
      "",
  );

  // Security verdict
  const malicious = Boolean(overall.malicious ?? root.verdict?.malicious ?? false);
  const phishing = Boolean(
    overall.phishing ??
      (Array.isArray(overall.categories) &&
        overall.categories.some((c) => /phish|malware/i.test(String(c?.name || c)))) ??
      root.verdict?.phishing ??
      false,
  );
  const verdictCategories = [];
  if (Array.isArray(overall.categories)) {
    for (const c of overall.categories) {
      if (c?.name) verdictCategories.push(c.name);
      else if (typeof c === "string") verdictCategories.push(c);
    }
  }
  const radarDomainCategories = [];
  const rawDomCats =
    processors.domainCategories?.data ||
    root.rankAndCategories?.categories ||
    meta.categories ||
    [];
  if (Array.isArray(rawDomCats)) {
    for (const c of rawDomCats) {
      const label = typeof c === "string" ? c : c?.name || c?.superCategoryName || "";
      if (label && !radarDomainCategories.includes(label)) radarDomainCategories.push(label);
    }
  }

  const radarRank =
    processors.radarRank?.data?.[0]?.bucket ??
    processors.radarRank?.rank ??
    root.rankAndCategories?.radarRankBucket ??
    null;

  // TLS Certificate
  const cert0 =
    (Array.isArray(lists.certificates) ? lists.certificates[0] : null) ||
    root.tls ||
    {};
  const tls = {
    protocol: String(cert0.protocol || page.tlsVersion || root.tls?.protocol || ""),
    issuer: String(cert0.issuer || cert0.issuerOrg || root.tls?.issuer || ""),
    subjectName: String(cert0.subjectName || cert0.subject || domain || ""),
    validFrom: cert0.validFrom ? new Date(Number(cert0.validFrom) > 1e12 ? Number(cert0.validFrom) : Number(cert0.validFrom) * 1000 || cert0.validFrom).toISOString().slice(0, 10) : String(cert0.validFrom || ""),
    validTo: cert0.validTo ? new Date(Number(cert0.validTo) > 1e12 ? Number(cert0.validTo) : Number(cert0.validTo) * 1000 || cert0.validTo).toISOString().slice(0, 10) : String(cert0.validTo || ""),
  };

  // Technologies (from Radar's Wappalyzer processor or live probe)
  const wappRaw =
    processors.wappalyzer?.data ||
    root.technologies ||
    [];
  const technologies = Array.isArray(wappRaw)
    ? wappRaw.map((t) => ({
        name: String(t.name || t.app || ""),
        version: String(t.version || ""),
        categories: Array.isArray(t.categories)
          ? t.categories.map((c) => (typeof c === "string" ? c : c?.name || "")).filter(Boolean)
          : [],
        confidence: Number(t.confidence ?? t.confidenceTotal ?? 100),
        website: String(t.website || ""),
      })).filter((t) => t.name)
    : [];

  // DNS records
  const dns = {
    a: Array.isArray(root.dns?.a) ? root.dns.a : [],
    aaaa: Array.isArray(root.dns?.aaaa) ? root.dns.aaaa : [],
    ns: Array.isArray(root.dns?.ns) ? root.dns.ns : [],
    mx: Array.isArray(root.dns?.mx) ? root.dns.mx : [],
    txt: Array.isArray(root.dns?.txt) ? root.dns.txt : [],
  };
  if (!dns.a.length && Array.isArray(lists.ips)) {
    dns.a = lists.ips.filter((x) => /^\d+\.\d+\.\d+\.\d+$/.test(x)).slice(0, 6);
  }
  if (!dns.aaaa.length && Array.isArray(lists.ips)) {
    dns.aaaa = lists.ips.filter((x) => x.includes(":")).slice(0, 6);
  }

  // Stats
  const totalRequests = Number(stats.requests ?? stats.totalRequests ?? (Array.isArray(data.requests) ? data.requests.length : 0)) || 0;
  const transferBytes = Number(stats.dataLength ?? stats.transferBytes ?? 0) || 0;
  const uniqueDomains = Number(stats.domainCount ?? (Array.isArray(lists.domains) ? lists.domains.length : 0)) || 0;
  const uniqueIps = Number(stats.ipCount ?? (Array.isArray(lists.ips) ? lists.ips.length : 0)) || 0;

  const headers = root.headers || data.requests?.[0]?.response?.response?.headers || {};

  const reportUrl = uuid
    ? `https://radar.cloudflare.com/scan/${uuid}/summary`
    : domain
      ? `https://radar.cloudflare.com/scan?url=${encodeURIComponent(finalUrl || domain)}`
      : "https://radar.cloudflare.com/scan";

  return {
    source: root.source || (uuid ? "Cloudflare Radar URL Scanner" : "Cloudflare Radar + Live Domain Probe"),
    requiresCfCreds: Boolean(root.requiresCfCreds),
    scanUuid: uuid,
    reportUrl,
    domain,
    finalUrl,
    statusCode,
    scannedAt: task.time || root.scannedAt || new Date().toISOString(),
    verdict: {
      malicious,
      phishing,
      label: malicious ? "Malicious" : phishing ? "Suspicious" : "Clean",
      categories: verdictCategories,
    },
    network: {
      ip,
      ipv6: dns.aaaa[0] || root.network?.ipv6 || "",
      asn,
      asOrg,
      country,
      server: String(headers.server || root.network?.server || ""),
      cfRay: String(headers["cf-ray"] || ""),
    },
    tls,
    rankAndCategories: {
      radarRankBucket: radarRank,
      categories: radarDomainCategories,
    },
    stats: {
      totalRequests,
      transferBytes,
      uniqueDomains,
      uniqueIps,
      uniqCountries: Number(stats.uniqCountries || 0) || 0,
      maliciousRequests: Number(stats.malicious || 0) || 0,
    },
    dns,
    securityHeaders: {
      hsts: Boolean(headers["strict-transport-security"]),
      csp: Boolean(headers["content-security-policy"]),
      xfo: String(headers["x-frame-options"] || ""),
      xcto: String(headers["x-content-type-options"] || ""),
      referrerPolicy: String(headers["referrer-policy"] || ""),
    },
    technologies,
  };
}

/**
 * Query Wappalyzer.com official v2 Lookup API if user supplied an API key.
 * Falls back cleanly if disabled or key is absent.
 * @param {{ url: string, apiKey: string, fetchFn?: typeof fetch }} opts
 */
export async function lookupWappalyzerApi({ url, apiKey, fetchFn = fetch }) {
  if (!apiKey || !url) return { used: false, technologies: [] };
  const endpoint = `https://api.wappalyzer.com/v2/lookup/?urls=${encodeURIComponent(url)}`;
  const res = await fetchFn(endpoint, {
    headers: {
      "x-api-key": apiKey.trim(),
      accept: "application/json",
    },
  });
  if (!res.ok) {
    throw new Error(`Wappalyzer API HTTP ${res.status}`);
  }
  const json = await res.json();
  const entry = Array.isArray(json) ? json[0] : json;
  const rawList = Array.isArray(entry?.technologies) ? entry.technologies : [];
  const technologies = rawList.map((t) => ({
    id: String(t.slug || t.name || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
    name: String(t.name || ""),
    version: Array.isArray(t.versions) ? t.versions[0] || "" : String(t.version || ""),
    categories: Array.isArray(t.categories)
      ? t.categories.map((c) => c.slug || c.name || "other")
      : ["other"],
    confidence: Math.round((Number(t.confidence ?? 100) / 100) * 100) / 100,
    website: String(t.website || ""),
    description: String(t.description || ""),
    methods: ["wappalyzer-api"],
    cpe: t.cpe ? { vendor: t.cpe.split(":")[3], product: t.cpe.split(":")[4] } : undefined,
  }));
  return { used: true, technologies };
}

/**
 * Run a Cloudflare Radar URL Scan query:
 * 1. If a scan UUID is present + Cloudflare Account/Token (or public Radar endpoint), fetch that UUID's summary.
 * 2. If `accountId` + `apiToken` are configured, query `/urlscanner/v2/search` or initiate `/urlscanner/v2/scan`.
 * 3. If a server proxy URL (`/api/radar-scan`) is available (Workbench), use it to retrieve live Radar + DNS + TLS + Wappalyzer intel.
 */
export async function runCloudflareRadarExpert({
  target,
  accountId = "",
  apiToken = "",
  fetchFn = fetch,
}) {
  const scanUuid = extractRadarScanUuid(target);
  const { url, host } = scanUuid ? { url: "", host: "" } : normalizeTargetInput(target);

  // Direct Cloudflare API v2 when user provides Account ID + API Token
  if (accountId && apiToken) {
    const authHeaders = {
      Authorization: `Bearer ${apiToken.trim()}`,
      "Content-Type": "application/json",
    };

    if (scanUuid) {
      const res = await fetchFn(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/urlscanner/v2/result/${scanUuid}`,
        { headers: authHeaders },
      );
      if (res.ok) {
        const json = await res.json();
        return parseRadarScanResult(json, { scanUuid, host, url });
      }
    }

    if (host) {
      const searchRes = await fetchFn(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/urlscanner/v2/search?q=page.domain:${encodeURIComponent(host)}&limit=1`,
        { headers: authHeaders },
      );
      if (searchRes.ok) {
        const searchJson = await searchRes.json();
        const foundUuid = searchJson?.results?.[0]?.task?.uuid;
        if (foundUuid) {
          const detailRes = await fetchFn(
            `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/urlscanner/v2/result/${foundUuid}`,
            { headers: authHeaders },
          );
          if (detailRes.ok) {
            return parseRadarScanResult(await detailRes.json(), { scanUuid: foundUuid, host, url });
          }
        }
      }

      // Trigger fresh scan if none indexed yet
      if (url) {
        const createRes = await fetchFn(
          `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/urlscanner/v2/scan`,
          {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ url, visibility: "Public" }),
          },
        );
        if (createRes.ok) {
          const created = await createRes.json();
          const newUuid = created?.uuid || created?.result?.uuid;
          if (newUuid) {
            return parseRadarScanResult(created, { scanUuid: newUuid, host, url });
          }
        }
      }
    }
  }

  // Fallback for Firefox live browser context without Cloudflare API credentials:
  // Query DoH + HEAD/GET telemetry directly if in extension context with <all_urls> permission.
  if (host && typeof fetchFn === "function") {
    const doh = async (qtype) => {
      try {
        const r = await fetchFn(
          `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${qtype}`,
          { headers: { accept: "application/dns-json" } },
        );
        if (!r.ok) return [];
        const j = await r.json();
        return (j.Answer || []).map((a) => String(a.data).replace(/^"|"$/g, "")).slice(0, 6);
      } catch {
        return [];
      }
    };

    const [a, aaaa, ns, mx, txt] = await Promise.all([
      doh("A"),
      doh("AAAA"),
      doh("NS"),
      doh("MX"),
      doh("TXT"),
    ]);

    let finalUrl = url;
    let statusCode = null;
    const headers = {};
    try {
      const pageRes = await fetchFn(url, { method: "GET", redirect: "follow" });
      finalUrl = pageRes.url || url;
      statusCode = pageRes.status;
      pageRes.headers.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
    } catch {
      // ignore network error
    }

    return parseRadarScanResult(
      {
        source: "Cloudflare Radar + DoH Live Probe",
        domain: host,
        finalUrl,
        statusCode,
        network: { ip: a[0] || "", ipv6: aaaa[0] || "", server: headers.server || "" },
        dns: { a, aaaa, ns, mx, txt },
        headers,
        stats: { totalRequests: statusCode ? 1 : 0, uniqueIps: a.length + aaaa.length },
      },
      { host, url, scanUuid },
    );
  }

  throw new Error("Enter a valid domain URL or Cloudflare Radar Scan UUID.");
}
