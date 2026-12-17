/**
 * J Social Multi-Instance Invidious Manager & Access Challenge Detector:
 *  - Curated default Invidious instances + user-custom add/remove/reorder/setDefault
 *  - Live latency probing (/api/v1/stats) & temporary unhealthy cooldowns
 *  - Safe Access Challenge detection (JS challenge, Anubis, Go Away, Ansible, Cookie gate, Turnstile/CF)
 *    WITHOUT ever executing/eval'ing untrusted challenge JavaScript
 *  - Normalized YouTube search, video stream + caption extraction, and related videos via Invidious API
 */
import {
  ErrorKind,
  SourceError,
  classifyError,
  fetchWithTimeout,
  retryWithBackoff,
  redactSensitive,
} from "./resilience.js";
import { buildIsolatedFetchOptions, EphemeralCookieJar } from "./privacy.js";

export const DEFAULT_INVIDIOUS_INSTANCES = [
  { url: "https://invidious.nerdvpn.de", label: "NerdVPN (DE)", isDefault: true, priority: 1, enabled: true },
  { url: "https://inv.nadeko.net", label: "Nadeko (CL)", isDefault: false, priority: 2, enabled: true },
  { url: "https://invidious.privacyredirect.com", label: "PrivacyRedirect", isDefault: false, priority: 3, enabled: true },
  { url: "https://yewtu.be", label: "Yewtu.be", isDefault: false, priority: 4, enabled: true },
  { url: "https://iv.datura.network", label: "Datura Network", isDefault: false, priority: 5, enabled: true },
  { url: "https://invidious.fdn.fr", label: "FDN France", isDefault: false, priority: 6, enabled: true },
];

export function normalizeInstanceUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  try {
    const parsed = new URL(s.includes("://") ? s : `https://${s}`);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return `${parsed.protocol}//${parsed.host}`.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function normalizeInvidiousInstances(list) {
  const input = Array.isArray(list) && list.length > 0 ? list : DEFAULT_INVIDIOUS_INSTANCES;
  const seen = new Set();
  const normalized = [];

  for (let i = 0; i < input.length; i++) {
    const raw = typeof input[i] === "string" ? { url: input[i] } : input[i];
    const url = normalizeInstanceUrl(raw?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    normalized.push({
      url,
      label: String(raw?.label || url.replace(/^https?:\/\//, "")).trim(),
      isDefault: Boolean(raw?.isDefault),
      priority: Number.isFinite(Number(raw?.priority)) ? Number(raw.priority) : i + 1,
      enabled: raw?.enabled !== false,
    });
  }

  if (normalized.length > 0 && !normalized.some((x) => x.isDefault)) {
    normalized[0].isDefault = true;
  }
  return normalized.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return a.priority - b.priority;
  });
}

export function addInvidiousInstance(instances, rawUrl, label = "", makeDefault = false) {
  const url = normalizeInstanceUrl(rawUrl);
  if (!url) throw new Error("Invalid Invidious instance URL");
  const cur = normalizeInvidiousInstances(instances);
  const filtered = cur.filter((x) => x.url !== url).map((x) => (makeDefault ? { ...x, isDefault: false } : x));
  const entry = {
    url,
    label: String(label || url.replace(/^https?:\/\//, "")).trim(),
    isDefault: Boolean(makeDefault),
    priority: makeDefault ? 0 : filtered.length + 1,
    enabled: true,
  };
  return normalizeInvidiousInstances([entry, ...filtered].map((x, idx) => ({ ...x, priority: idx + 1 })));
}

export function removeInvidiousInstance(instances, url) {
  const norm = normalizeInstanceUrl(url);
  const cur = normalizeInvidiousInstances(instances).filter((x) => x.url !== norm);
  return normalizeInvidiousInstances(cur.length > 0 ? cur : DEFAULT_INVIDIOUS_INSTANCES);
}

export function setDefaultInvidiousInstance(instances, url) {
  const norm = normalizeInstanceUrl(url);
  const cur = normalizeInvidiousInstances(instances);
  const exists = cur.some((x) => x.url === norm);
  if (!exists) return cur;
  return normalizeInvidiousInstances(
    cur.map((x, i) => ({
      ...x,
      isDefault: x.url === norm,
      enabled: x.url === norm ? true : x.enabled,
      priority: x.url === norm ? 1 : i + 2,
    })),
  );
}

export function reorderInvidiousInstance(instances, url, direction = -1) {
  const norm = normalizeInstanceUrl(url);
  const cur = [...normalizeInvidiousInstances(instances)];
  const idx = cur.findIndex((x) => x.url === norm);
  const target = idx + (direction < 0 ? -1 : 1);
  if (idx < 0 || target < 0 || target >= cur.length) return cur;
  const [moved] = cur.splice(idx, 1);
  cur.splice(target, 0, moved);
  return cur.map((x, i) => ({ ...x, priority: i + 1 }));
}

const CHALLENGE_MARKERS = [
  { id: "anubis", name: "Anubis PoW Gate", re: /anubis_challenge|making sure you're not a bot|techaro\.lol\/anubis|within\.website\/x\/cmd\/anubis/i },
  { id: "go-away", name: "Go Away Challenge", re: /go-away|__go_away_|proof-of-work challenge/i },
  { id: "ansible", name: "Ansible Anti-Bot Gate", re: /ansible-challenge|ansible gate|bot verification/i },
  { id: "cloudflare", name: "Cloudflare / Turnstile Challenge", re: /cf-challenge|__cf_chl_opt|just a moment\.\.\.|challenges\.cloudflare\.com\/turnstile/i },
  { id: "js-challenge", name: "JavaScript / Cookie Challenge", re: /enable javascript and cookies|noscript.*challenge|please enable cookies|document\.cookie\s*=.*challenge|bot protection/i },
];

/**
 * Inspect an HTTP response + body for anti-bot / JS / PoW / Cookie challenges
 * strictly via safe pattern matching (never executes untrusted JS).
 */
export function detectAccessChallenge({ status = 200, headers = {}, contentType = "", body = "" } = {}) {
  const ct = String(contentType || headers?.["content-type"] || "").toLowerCase();
  const text = String(body || "").slice(0, 60_000);
  const looksHtml = ct.includes("text/html") || /^\s*<!doctype|^\s*<html/i.test(text);

  for (const m of CHALLENGE_MARKERS) {
    if (m.re.test(text)) {
      return {
        detected: true,
        challengeType: m.id,
        label: m.name,
        status,
        reason: `Instance returned ${m.name}`,
      };
    }
  }

  if ((status === 403 || status === 429 || status === 503) && looksHtml) {
    const cfMitigated = String(headers?.["cf-mitigated"] || "").toLowerCase() === "challenge";
    return {
      detected: true,
      challengeType: cfMitigated ? "cloudflare" : "cookie-gate",
      label: cfMitigated ? "Cloudflare Mitigated Challenge" : `HTTP ${status} HTML Access Gate`,
      status,
      reason: `Received HTTP ${status} HTML challenge instead of JSON API response`,
    };
  }

  if (ct.includes("text/html") && text.includes("<script") && !text.trim().startsWith("{") && !text.trim().startsWith("[")) {
    if (/cookie|challenge|verify|robot|human|captcha/i.test(text)) {
      return {
        detected: true,
        challengeType: "js-challenge",
        label: "HTML Script/Cookie Challenge",
        status,
        reason: "API endpoint returned an interactive HTML verification page instead of JSON",
      };
    }
  }

  return { detected: false, challengeType: null, label: "", status, reason: "" };
}

function readHeadersMap(res) {
  const out = {};
  try {
    res.headers?.forEach((v, k) => {
      out[k.toLowerCase()] = v;
    });
  } catch {
    // ignore
  }
  return out;
}

/**
 * Fetch JSON from one Invidious instance safely with isolated options & challenge detection.
 */
export async function fetchInvidiousJson(instanceUrl, apiPath, ctx = {}) {
  const base = normalizeInstanceUrl(instanceUrl);
  if (!base) throw new SourceError("Invalid Invidious URL", { kind: ErrorKind.FORMAT_UNSUPPORTED, retryable: false });
  const target = `${base}${apiPath.startsWith("/") ? apiPath : `/${apiPath}`}`;
  const timeoutMs = Number(ctx.timeoutMs || 5500);
  const fetchImpl = ctx.fetchImpl || globalThis.fetch;
  const jar = ctx.ephemeralJar || new EphemeralCookieJar();

  const init = buildIsolatedFetchOptions(
    {
      method: "GET",
      headers: { Accept: "application/json" },
      ephemeralJar: jar,
      targetHost: new URL(base).host,
      signal: ctx.signal,
    },
    ctx.privacySettings || { privatePlayback: true },
  );

  const startedAt = Date.now();
  const res = await fetchWithTimeout(target, init, timeoutMs, fetchImpl);
  const latencyMs = Date.now() - startedAt;
  const headers = readHeadersMap(res);
  const ct = headers["content-type"] || "";

  // Read as text first so we can distinguish JSON from Anubis/JS challenge HTML safely
  const rawBody = await res.text();
  const challenge = detectAccessChallenge({ status: res.status, headers, contentType: ct, body: rawBody });
  if (challenge.detected) {
    throw new SourceError(`${base}: ${challenge.reason}`, {
      kind: ErrorKind.CHALLENGE,
      status: res.status,
      retryable: false,
      sourceId: `invidious:${base}`,
    });
  }

  if (!res.ok) {
    throw classifyError(new Error(`HTTP ${res.status} from ${base}`), res.status);
  }

  try {
    const data = JSON.parse(rawBody);
    return { data, latencyMs, instanceUrl: base };
  } catch (err) {
    throw new SourceError(`${base}: Invalid JSON payload (${redactSensitive(err?.message)})`, {
      kind: ErrorKind.EXTRACT_FAIL,
      status: res.status,
      retryable: false,
      sourceId: `invidious:${base}`,
      cause: err,
    });
  }
}

/**
 * Probe latency and health for a specific Invidious instance via `/api/v1/stats`.
 */
export async function probeInvidiousInstance(instanceUrl, ctx = {}) {
  const base = normalizeInstanceUrl(instanceUrl);
  const startedAt = Date.now();
  try {
    const res = await fetchInvidiousJson(base, "/api/v1/stats", { ...ctx, timeoutMs: ctx.timeoutMs || 4500 });
    ctx.healthMonitor?.recordSuccess(`invidious:${base}`, res.latencyMs);
    return {
      url: base,
      ok: true,
      status: "healthy",
      latencyMs: res.latencyMs,
      software: res.data?.software?.name || "invidious",
      version: res.data?.software?.version || "",
      openRegistrations: Boolean(res.data?.openRegistrations),
      error: "",
      challengeType: null,
    };
  } catch (rawErr) {
    const err = classifyError(rawErr);
    const latencyMs = Date.now() - startedAt;
    ctx.healthMonitor?.recordFailure(`invidious:${base}`, err, latencyMs);
    return {
      url: base,
      ok: false,
      status: err.kind === ErrorKind.CHALLENGE ? "challenge" : "unhealthy",
      latencyMs,
      software: "",
      version: "",
      error: err.message,
      challengeType: err.kind === ErrorKind.CHALLENGE ? err.kind : null,
    };
  }
}

/**
 * Execute an Invidious API request across ordered healthy instances with automatic failover.
 */
export async function requestWithInvidiousFailover(apiPath, ctx = {}) {
  const instances = normalizeInvidiousInstances(ctx.invidiousInstances || DEFAULT_INVIDIOUS_INSTANCES)
    .filter((i) => i.enabled !== false);
  const hm = ctx.healthMonitor;
  const now = Date.now();

  // Order: non-cooldown instances first (default/priority/lowest latency), then cooldown fallbacks
  const ordered = [...instances].sort((a, b) => {
    const aCool = hm?.isInCooldown(`invidious:${a.url}`, now) ? 1 : 0;
    const bCool = hm?.isInCooldown(`invidious:${b.url}`, now) ? 1 : 0;
    if (aCool !== bCool) return aCool - bCool;
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    const aLat = hm?.get(`invidious:${a.url}`, now)?.latencyMs || 0;
    const bLat = hm?.get(`invidious:${b.url}`, now)?.latencyMs || 0;
    if (aLat > 0 && bLat > 0 && Math.abs(aLat - bLat) > 250) return aLat - bLat;
    return a.priority - b.priority;
  });

  const errors = [];
  for (const inst of ordered) {
    if (ctx.signal?.aborted) {
      throw new SourceError("Request aborted", { kind: ErrorKind.ABORTED, retryable: false });
    }
    try {
      const { value } = await retryWithBackoff(
        () => fetchInvidiousJson(inst.url, apiPath, ctx),
        {
          maxRetries: Math.min(1, Number(ctx.maxRetries ?? 1)),
          retryDelayMs: Number(ctx.retryDelayMs ?? 350),
          signal: ctx.signal,
        },
      );
      hm?.recordSuccess(`invidious:${inst.url}`, value.latencyMs);
      return value;
    } catch (rawErr) {
      const err = classifyError(rawErr);
      hm?.recordFailure(`invidious:${inst.url}`, err);
      errors.push({ instanceUrl: inst.url, kind: err.kind, message: err.message });
    }
  }

  const allChallenged = errors.length > 0 && errors.every((e) => e.kind === ErrorKind.CHALLENGE);
  throw new SourceError(
    allChallenged
      ? "All Invidious instances presented an access/anti-bot challenge"
      : `All Invidious instances failed (${errors.map((e) => e.instanceUrl.replace(/^https?:\/\//, "")).join(", ")})`,
    {
      kind: allChallenged ? ErrorKind.CHALLENGE : ErrorKind.NETWORK,
      retryable: !allChallenged,
      sourceId: "invidious",
    },
  );
}

/** Pick best Invidious thumbnail (maxres -> sddefault -> hqdefault). */
export function pickInvidiousThumbnail(thumbnails = [], videoId = "") {
  if (Array.isArray(thumbnails) && thumbnails.length > 0) {
    const sorted = [...thumbnails].sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0));
    const best = sorted[0]?.url;
    if (best) return best.startsWith("//") ? `https:${best}` : best;
  }
  return videoId ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg` : "";
}

function parseQualityHeight(label) {
  const m = /(\d{3,4})p/i.exec(String(label || ""));
  return m ? Number(m[1]) : 0;
}

/**
 * Normalize `/api/v1/videos/:id` payload into J Social unified metadata + direct Vidstack streams.
 */
export function parseInvidiousVideoPayload(data, instanceUrl = "") {
  if (!data || typeof data !== "object" || !data.videoId) return null;
  const videoId = String(data.videoId);
  const expiresAt = Date.now() + 3_600_000 * 4; // YouTube signed stream URLs expire ~4-6h

  const progressive = Array.isArray(data.formatStreams)
    ? data.formatStreams
        .filter((f) => f?.url && /mp4|webm/i.test(String(f.type || f.container || "")))
        .map((f) => {
          const h = parseQualityHeight(f.qualityLabel || f.quality);
          return {
            src: f.url,
            type: String(f.type || "").split(";")[0].trim() || "video/mp4",
            qualityLabel: f.qualityLabel || f.quality || (h ? `${h}p` : "Auto"),
            height: h,
            width: h ? Math.round((h * 16) / 9) : 0,
            container: f.container || "mp4",
            expiresAt,
          };
        })
        .sort((a, b) => (b.height || 0) - (a.height || 0))
    : [];

  const hlsUrl = typeof data.hlsUrl === "string" && /^https?:\/\//i.test(data.hlsUrl) ? data.hlsUrl : "";

  const subtitles = Array.isArray(data.captions)
    ? data.captions
        .filter((c) => c?.url && c?.label)
        .map((c) => ({
          src: c.url.startsWith("/") && instanceUrl ? `${instanceUrl}${c.url}` : c.url,
          label: c.label,
          language: c.languageCode || c.language_code || "en",
          kind: "subtitles",
        }))
    : [];

  const related = Array.isArray(data.recommendedVideos)
    ? data.recommendedVideos
        .filter((r) => r?.videoId && r?.title)
        .slice(0, 8)
        .map((r) => ({
          id: `youtube:${r.videoId}`,
          sourceId: "youtube",
          platform: "youtube",
          videoId: r.videoId,
          title: r.title,
          creator: r.author || "YouTube",
          sourceUrl: `https://www.youtube.com/watch?v=${r.videoId}`,
          poster: pickInvidiousThumbnail(r.videoThumbnails, r.videoId),
          durationSec: Number(r.lengthSeconds) || 0,
          fromRemote: true,
        }))
    : [];

  return {
    sourceId: "youtube",
    platform: "youtube",
    videoId,
    title: data.title || `YouTube Video (${videoId})`,
    creator: data.author || data.authorId || "YouTube",
    description: String(data.description || "").slice(0, 600),
    poster: pickInvidiousThumbnail(data.videoThumbnails, videoId),
    durationSec: Number(data.lengthSeconds) || 0,
    publishedText: data.publishedText || "",
    viewCount: Number(data.viewCount) || 0,
    streams: progressive,
    hlsUrl,
    subtitles,
    related,
    instanceUrl,
    expiresAt,
  };
}
