/**
 * J Social Resilience Engine:
 *  - Typed error taxonomy (network, rate_limit, transient, challenge, extract_fail, format_unsupported, aborted)
 *  - RetryPolicy with configurable retries, exponential backoff + jitter, timeout & infinite-loop guard
 *  - Per-source / per-instance HealthMonitor (healthy / degraded / unhealthy, latency, cooldown)
 *  - Per-source RateLimiter (concurrency + min spacing)
 *  - TTL CacheStore with stream expiry validation
 *  - Safe logger that redacts cookies, tokens, and authorization headers
 */

export const ErrorKind = Object.freeze({
  NETWORK: "network",
  RATE_LIMIT: "rate_limit",
  TRANSIENT: "transient",
  CHALLENGE: "challenge",
  EXTRACT_FAIL: "extract_fail",
  FORMAT_UNSUPPORTED: "format_unsupported",
  ABORTED: "aborted",
});

const SENSITIVE_PARAM_RE = /([?&](?:token|sig|lsig|key|auth|session|cookie|password|secret|access_token)=)([^&#\s]+)/gi;
const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi;

export function redactSensitive(value) {
  const s = String(value ?? "");
  if (!s) return "";
  return s
    .replace(SENSITIVE_PARAM_RE, "$1[REDACTED]")
    .replace(BEARER_RE, "$1[REDACTED]")
    .replace(/(cookie\s*[:=]\s*)([^\r\n;]+)/gi, "$1[REDACTED]")
    .slice(0, 400);
}

export class SourceError extends Error {
  constructor(message, { kind = ErrorKind.EXTRACT_FAIL, status = 0, retryable = null, sourceId = "", cause = null } = {}) {
    super(redactSensitive(message));
    this.name = "SourceError";
    this.kind = kind;
    this.status = Number(status) || 0;
    this.sourceId = sourceId;
    this.retryable = retryable !== null
      ? Boolean(retryable)
      : kind === ErrorKind.NETWORK || kind === ErrorKind.RATE_LIMIT || kind === ErrorKind.TRANSIENT;
    if (cause) this.cause = cause;
  }
}

export function classifyError(err, status = 0) {
  if (err instanceof SourceError) return err;
  if (err?.name === "AbortError" || err?.code === "ABORT_ERR") {
    return new SourceError("Request aborted", { kind: ErrorKind.ABORTED, status, retryable: false, cause: err });
  }
  const code = Number(status || err?.status || 0);
  if (code === 429) {
    return new SourceError("Rate limited (HTTP 429)", { kind: ErrorKind.RATE_LIMIT, status: 429, retryable: true, cause: err });
  }
  if (code === 403 || code === 503 || code === 451) {
    return new SourceError(`Access blocked or challenged (HTTP ${code})`, {
      kind: ErrorKind.CHALLENGE,
      status: code,
      retryable: false,
      cause: err,
    });
  }
  if (code >= 500 && code < 600) {
    return new SourceError(`Upstream server error (HTTP ${code})`, { kind: ErrorKind.TRANSIENT, status: code, retryable: true, cause: err });
  }
  if (code === 404 || code === 410 || code === 400) {
    return new SourceError(`Resource unavailable (HTTP ${code})`, { kind: ErrorKind.FORMAT_UNSUPPORTED, status: code, retryable: false, cause: err });
  }
  const msg = String(err?.message || err || "").toLowerCase();
  if (msg.includes("timeout") || msg.includes("timed out") || msg.includes("network") || msg.includes("failed to fetch") || msg.includes("econn") || msg.includes("enotfound")) {
    return new SourceError(err?.message || "Network timeout or unreachable host", { kind: ErrorKind.NETWORK, status: code, retryable: true, cause: err });
  }
  return new SourceError(err?.message || "Extraction failed", { kind: ErrorKind.EXTRACT_FAIL, status: code, retryable: false, cause: err });
}

export function computeBackoffDelay(attempt, baseDelayMs = 450, maxDelayMs = 8000, randomFn = Math.random) {
  const exp = Math.min(maxDelayMs, Math.max(50, baseDelayMs) * Math.pow(2, Math.max(0, attempt - 1)));
  const jitter = Math.round(exp * 0.25 * (typeof randomFn === "function" ? randomFn() : 0.5));
  return Math.round(exp + jitter);
}

export function sleepWithAbort(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new SourceError("Request aborted", { kind: ErrorKind.ABORTED, retryable: false }));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, Math.max(0, ms));
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new SourceError("Request aborted", { kind: ErrorKind.ABORTED, retryable: false }));
    };
    const cleanup = () => {
      try {
        signal?.removeEventListener?.("abort", onAbort);
      } catch {
        // ignore
      }
    };
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 6000, fetchImpl = globalThis.fetch) {
  const outerSignal = options.signal || null;
  if (outerSignal?.aborted) {
    throw new SourceError("Request aborted", { kind: ErrorKind.ABORTED, retryable: false });
  }
  const ctrl = new AbortController();
  let timedOut = false;
  const onOuterAbort = () => ctrl.abort();
  outerSignal?.addEventListener?.("abort", onOuterAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, Math.max(500, Number(timeoutMs) || 6000));

  try {
    const res = await fetchImpl(url, { ...options, signal: ctrl.signal });
    return res;
  } catch (err) {
    if (timedOut) {
      throw new SourceError(`Request timed out after ${timeoutMs}ms`, { kind: ErrorKind.NETWORK, retryable: true, cause: err });
    }
    throw classifyError(err);
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener?.("abort", onOuterAbort);
  }
}

/**
 * Execute an async task with bounded retries, exponential backoff + jitter,
 * permanent-error short-circuiting, and strict loop guard.
 */
export async function retryWithBackoff(fn, opts = {}) {
  const maxRetries = Math.min(5, Math.max(0, Number(opts.maxRetries ?? 2)));
  const retryDelayMs = Math.max(50, Number(opts.retryDelayMs ?? 450));
  const maxDelayMs = Math.max(retryDelayMs, Number(opts.maxDelayMs ?? 8000));
  const maxTotalAttempts = Math.min(8, Math.max(1, Number(opts.maxTotalAttempts ?? maxRetries + 1)));
  const signal = opts.signal || null;
  const shouldRetry = opts.shouldRetry || ((err) => Boolean(classifyError(err).retryable));

  let lastErr = null;
  let attempts = 0;

  for (let i = 0; i < maxTotalAttempts; i++) {
    if (signal?.aborted) {
      throw new SourceError("Request aborted", { kind: ErrorKind.ABORTED, retryable: false });
    }
    attempts++;
    try {
      const value = await fn({ attempt: attempts, signal });
      return { value, attempts };
    } catch (rawErr) {
      const err = classifyError(rawErr);
      lastErr = err;
      const canRetry = attempts < maxTotalAttempts && err.kind !== ErrorKind.ABORTED && shouldRetry(err, attempts);
      if (!canRetry) break;
      const delay = computeBackoffDelay(attempts, retryDelayMs, maxDelayMs, opts.randomFn);
      opts.onRetry?.({ attempt: attempts, delayMs: delay, error: err });
      await sleepWithAbort(delay, signal);
    }
  }
  throw lastErr || new SourceError("Operation failed", { kind: ErrorKind.EXTRACT_FAIL });
}

/** Per-source & per-instance health/latency monitor with cooldowns. */
export class HealthMonitor {
  constructor(opts = {}) {
    this.cooldownMs = Math.max(5000, Number(opts.cooldownMs ?? 60_000));
    this.maxFailureCount = Math.max(1, Number(opts.maxFailureCount ?? 2));
    this.records = new Map();
  }

  _ensure(key) {
    if (!this.records.has(key)) {
      this.records.set(key, {
        key,
        status: "healthy", // "healthy" | "degraded" | "unhealthy"
        latencyMs: 0,
        successCount: 0,
        failureCount: 0,
        consecutiveFailures: 0,
        lastError: "",
        lastErrorKind: "",
        lastCheckedAt: 0,
        cooldownUntil: 0,
      });
    }
    return this.records.get(key);
  }

  isInCooldown(key, now = Date.now()) {
    const rec = this.records.get(key);
    return Boolean(rec && rec.cooldownUntil > now);
  }

  recordSuccess(key, latencyMs = 0, now = Date.now()) {
    const rec = this._ensure(key);
    rec.status = "healthy";
    rec.latencyMs = Math.max(0, Math.round(Number(latencyMs) || 0));
    rec.successCount++;
    rec.consecutiveFailures = 0;
    rec.lastError = "";
    rec.lastErrorKind = "";
    rec.lastCheckedAt = now;
    rec.cooldownUntil = 0;
    return { ...rec };
  }

  recordFailure(key, err, latencyMs = 0, now = Date.now()) {
    const rec = this._ensure(key);
    const classified = classifyError(err);
    rec.failureCount++;
    rec.consecutiveFailures++;
    rec.latencyMs = Math.max(0, Math.round(Number(latencyMs) || rec.latencyMs || 0));
    rec.lastError = redactSensitive(classified.message);
    rec.lastErrorKind = classified.kind;
    rec.lastCheckedAt = now;

    if (classified.kind === ErrorKind.CHALLENGE || classified.kind === ErrorKind.RATE_LIMIT || rec.consecutiveFailures >= this.maxFailureCount) {
      rec.status = "unhealthy";
      rec.cooldownUntil = now + (classified.kind === ErrorKind.CHALLENGE ? this.cooldownMs * 2 : this.cooldownMs);
    } else {
      rec.status = "degraded";
    }
    return { ...rec };
  }

  get(key, now = Date.now()) {
    const rec = this._ensure(key);
    if (rec.cooldownUntil > 0 && rec.cooldownUntil <= now && rec.status === "unhealthy") {
      return { ...rec, status: "degraded", cooldownExpired: true };
    }
    return { ...rec, cooldownExpired: false };
  }

  snapshot(keys = null, now = Date.now()) {
    const list = keys ? keys.map((k) => this.get(k, now)) : Array.from(this.records.keys()).map((k) => this.get(k, now));
    return list;
  }
}

/** Per-key rate limiter & concurrency cap. */
export class RateLimiter {
  constructor({ minIntervalMs = 250, maxConcurrent = 3 } = {}) {
    this.minIntervalMs = Math.max(0, minIntervalMs);
    this.maxConcurrent = Math.max(1, maxConcurrent);
    this.activeCount = new Map();
    this.lastRunAt = new Map();
  }

  async schedule(key, task, signal = null) {
    while ((this.activeCount.get(key) || 0) >= this.maxConcurrent) {
      await sleepWithAbort(40, signal);
    }
    const last = this.lastRunAt.get(key) || 0;
    const wait = Math.max(0, this.minIntervalMs - (Date.now() - last));
    if (wait > 0) await sleepWithAbort(wait, signal);

    this.activeCount.set(key, (this.activeCount.get(key) || 0) + 1);
    this.lastRunAt.set(key, Date.now());
    try {
      return await task();
    } finally {
      const next = Math.max(0, (this.activeCount.get(key) || 1) - 1);
      this.activeCount.set(key, next);
    }
  }
}

/** Lightweight TTL + stream expiration cache. */
export class CacheStore {
  constructor(maxEntries = 180) {
    this.maxEntries = maxEntries;
    this.map = new Map();
  }

  get(key, now = Date.now()) {
    const hit = this.map.get(key);
    if (!hit) return null;
    if (hit.expiresAt && hit.expiresAt <= now) {
      this.map.delete(key);
      return null;
    }
    if (hit.value?.expiresAt && hit.value.expiresAt <= now) {
      this.map.delete(key);
      return null;
    }
    // LRU touch
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }

  set(key, value, ttlMs = 180_000, now = Date.now()) {
    if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    const streamExpiry = Number(value?.expiresAt || 0);
    const cacheExpiry = now + Math.max(1000, ttlMs);
    const expiresAt = streamExpiry > 0 ? Math.min(streamExpiry, cacheExpiry) : cacheExpiry;
    this.map.set(key, { value, expiresAt });
    return value;
  }

  delete(key) {
    this.map.delete(key);
  }

  clear() {
    this.map.clear();
  }
}

export function createResilienceContext(settings = {}) {
  return {
    maxRetries: Math.min(5, Math.max(0, Number(settings.retryMaxRetries ?? 2))),
    retryDelayMs: Math.max(100, Number(settings.retryDelayMs ?? 450)),
    timeoutMs: Math.max(1500, Number(settings.requestTimeoutMs ?? 6000)),
  };
}
