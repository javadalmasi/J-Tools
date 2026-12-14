/**
 * J App Detector — CVE lookup over the NVD API 2.0.
 *
 * For every detected technology that has both a CPE mapping and a detected
 * version we query `https://services.nvd.nist.gov/rest/json/cves/2.0?cpeName=…`,
 * re-verify the version locally (wildcard records must not flag every
 * version) and cache results for 24 hours.
 *
 * Rate limits follow the NVD public policy (5 requests / 30 s without an
 * API key, 50 / 30 s with one); requests queue instead of failing.
 * Queries happen only when the user clicks "check CVEs" — nothing is sent
 * automatically.
 */

const NVD_BASE = "https://services.nvd.nist.gov/rest/json/cves/2.0";
const NVD_DETAIL = "https://nvd.nist.gov/vuln/detail/";
const PAGE_SIZE = 2000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const WINDOW_MS = 30 * 1000;

export function nvdDetailUrl(id) {
  return NVD_DETAIL + id;
}

/** @param {string} raw */
export function parseVersion(raw) {
  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?/.exec(String(raw || "").trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0), Number(m[4] || 0)];
}

/** @param {number[]} a @param {number[]} b */
export function compareVersions(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i] || 0;
    const right = b[i] || 0;
    if (left !== right) return left < right ? -1 : 1;
  }
  return 0;
}

/** Split a CPE 2.3 URI into named parts. */
export function cpeParts(cpe) {
  const parts = String(cpe || "").split(":");
  return {
    part: parts[2] || "",
    vendor: parts[3] || "",
    product: parts[4] || "",
    version: parts[5] || "*",
  };
}

/** Escape special characters for use inside a CPE value. */
function escapeCpeValue(value) {
  return String(value).replace(/([\\:.])/g, "\\$1");
}

/**
 * @param {{vendor: string, product: string}} cpe
 * @param {string} version
 */
export function buildCpeName(cpe, version) {
  return `cpe:2.3:a:${cpe.vendor}:${cpe.product}:${escapeCpeValue(version)}:*:*:*:*:*:*:*`;
}

/**
 * Token-bucket limiter matching the NVD public policy.
 */
export function createLimiter(budget, windowMs = WINDOW_MS) {
  const stamps = [];
  return {
    async wait() {
      for (;;) {
        const now = Date.now();
        while (stamps.length && now - stamps[0] > windowMs) stamps.shift();
        if (stamps.length < budget) {
          stamps.push(now);
          return;
        }
        const delay = windowMs - (now - stamps[0]) + 50;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    },
  };
}

/**
 * @param {ReturnType<import('../../core/storage/kv.js').createKV>} kv
 * @param {typeof fetch} fetchImpl
 */
export function createCveService(kv, fetchImpl) {
  let apiKey = "";
  let limiter = createLimiter(5);

  function setApiKey(key) {
    apiKey = String(key || "").trim();
    limiter = createLimiter(apiKey ? 50 : 5);
  }

  /**
   * @param {{vendor: string, product: string}} techCpe
   * @param {string} version clean (unescaped) version string
   */
  async function vulnerabilitiesFor(techCpe, version) {
    const parsedVersion = parseVersion(version);
    if (!parsedVersion) throw new Error("نسخه‌ی شناسایی‌شده قابل استفاده نیست.");
    const cpeName = buildCpeName(techCpe, version);
    const cached = await readCache(cpeName);
    if (cached) return { cpe: cpeName, cves: cached.cves, fetchedAt: cached.fetchedAt, fromCache: true };

    const target = { ...cpeParts(cpeName), version: parsedVersion };
    const cves = [];
    let start = 0;
    for (;;) {
      const page = await fetchPage(cpeName, start);
      const items = page.vulnerabilities || [];
      for (const { cve } of items) {
        const affected = applicableRange(cve, target);
        if (affected !== null) {
          cves.push({ ...toVulnerability(cve), affected_range: affected });
        }
      }
      start += items.length;
      if (!items.length || start >= (page.totalResults ?? 0)) break;
    }
    const record = { cpe: cpeName, cves, fetchedAt: new Date().toISOString(), version };
    await writeCache(record);
    return { cpe: cpeName, cves, fetchedAt: record.fetchedAt };
  }

  async function readCache(cpeName) {
    const all = await kv.get("jad.cveCache", {});
    const hit = all[cpeName];
    if (!hit) return null;
    if (Date.now() - new Date(hit.fetchedAt).getTime() > CACHE_TTL_MS) return null;
    return hit;
  }

  async function writeCache(record) {
    const all = await kv.get("jad.cveCache", {});
    const keys = Object.keys(all);
    if (keys.length >= 300) {
      // drop the oldest entries
      keys
        .sort((a, b) => String(all[a].fetchedAt).localeCompare(String(all[b].fetchedAt)))
        .slice(0, keys.length - 250)
        .forEach((key) => delete all[key]);
    }
    all[record.cpe] = record;
    await kv.set("jad.cveCache", all);
  }

  async function clearCache() {
    await kv.set("jad.cveCache", {});
    return { ok: true };
  }

  async function fetchPage(cpeName, start) {
    const query = new URLSearchParams({
      cpeName,
      resultsPerPage: String(PAGE_SIZE),
      startIndex: String(start),
    });
    const headers = {};
    if (apiKey) headers.apiKey = apiKey;
    await limiter.wait();
    const response = await fetchImpl(`${NVD_BASE}?${query}`, { headers });
    if (response.status === 403 || response.status === 429 || response.status === 503) {
      throw new Error("محدودیت NVD؛ چند لحظه بعد دوباره تلاش کنید یا کلید API را در تنظیمات وارد کنید.");
    }
    if (!response.ok) {
      throw new Error(`خطای NVD (HTTP ${response.status})`);
    }
    return response.json();
  }

  return { vulnerabilitiesFor, setApiKey, clearCache };
}

/** Map an NVD CVE record to our compact shape. */
function toVulnerability(cve) {
  const out = { id: cve.id, url: nvdDetailUrl(cve.id) };
  const [score, severity] = cvss(cve);
  if (score !== undefined) out.score = score;
  if (severity) out.severity = severity;
  if (cve.published) out.published = cve.published;
  const description = cve.descriptions?.find((d) => d.lang === "en")?.value;
  if (description) out.description = description.slice(0, 400);
  const advisory = advisoryUrl(cve);
  if (advisory) out.advisory = advisory;
  return out;
}

function cvss(cve) {
  const metrics = cve.metrics || {};
  for (const list of [metrics.cvssMetricV40, metrics.cvssMetricV31, metrics.cvssMetricV30, metrics.cvssMetricV2]) {
    const metric = list?.[0];
    if (!metric) continue;
    const severity = metric.cvssData?.baseSeverity ?? metric.baseSeverity ?? "";
    return [metric.cvssData?.baseScore, String(severity).toUpperCase()];
  }
  return [undefined, ""];
}

function advisoryUrl(cve) {
  const references = cve.references || [];
  for (const tag of ["Vendor Advisory", "Patch", ""]) {
    const reference = references.find((r) => tag === "" || (r.tags ?? []).includes(tag));
    if (reference) return reference.url;
  }
  return "";
}

/** Locally verify that the CVE's CPE range covers the target version. */
function applicableRange(cve, target) {
  for (const configuration of cve.configurations || []) {
    for (const node of configuration.nodes || []) {
      for (const match of node.cpeMatch || []) {
        const affected = matchApplies(match, target);
        if (affected !== null) return affected;
      }
    }
  }
  return null;
}

function matchApplies(match, target) {
  if (!match.vulnerable || !match.criteria) return null;
  const criteria = cpeParts(match.criteria);
  if (criteria.vendor !== target.vendor || criteria.product !== target.product) return null;
  // Range bounds take precedence over the (often placeholder) exact version.
  const hasBounds =
    match.versionStartIncluding || match.versionStartExcluding ||
    match.versionEndIncluding || match.versionEndExcluding;
  if (hasBounds) return rangeApplies(match, target);
  if (criteria.version !== "*" && criteria.version !== "" && criteria.version !== "-") {
    const exact = parseVersion(criteria.version);
    if (!exact || compareVersions(exact, target.version) !== 0) return null;
    return `== ${criteria.version}`;
  }
  return null;
}

function rangeApplies(match, target) {
  const bounds = [
    [match.versionStartIncluding, ">=", (c) => c >= 0],
    [match.versionStartExcluding, ">", (c) => c > 0],
    [match.versionEndIncluding, "<=", (c) => c <= 0],
    [match.versionEndExcluding, "<", (c) => c < 0],
  ];
  const parts = [];
  for (const [raw, op, ok] of bounds) {
    if (!raw) continue;
    const limit = parseVersion(raw);
    if (!limit || !ok(compareVersions(target.version, limit))) return null;
    parts.push(`${op} ${raw}`);
  }
  return parts.length ? parts.join(", ") : null;
}
