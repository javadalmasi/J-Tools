/**
 * J Social Player — network layer with challenge auto-solving.
 *
 * Every read goes through the browser's own cookie jar. Some services
 * (Invidious instances especially) sit behind JS/cookie challenges —
 * go-away (HTTP 418 + "Checking you are not a bot"), Anubis
 * ("Making sure you're not a bot") or Cloudflare ("Just a moment").
 * Because the extension runs inside a real browser, those challenges can
 * be answered automatically: the solver opens the challenged origin once
 * in a hidden background tab, lets the page run its JS proof-of-work,
 * then retries the request with the freshly earned cookies. One solved
 * challenge is remembered per origin for a cooldown window, so pages do
 * not reopen tabs over and over.
 */

const CHALLENGE_COOLDOWN_MS = 120000; // a solved origin stays "good" for 2 min
const SOLVER_TIMEOUT_MS = 35000;

/** @type {Map<string, {solving: Promise<boolean>|null, solvedAt: number}>} */
const origins = new Map();

function state(origin) {
  let s = origins.get(origin);
  if (!s) {
    s = { solving: null, solvedAt: 0 };
    origins.set(origin, s);
  }
  return s;
}

export function typedError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** fetch() with an AbortController timeout; cookies ride along. */
export async function fetchWithTimeout(url, { timeoutMs = 8000, fetchImpl = fetch, headers } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      signal: controller.signal,
      credentials: "include",
      redirect: "follow",
      headers: { Accept: "application/json, text/html;q=0.9, */*;q=0.8", ...(headers || {}) },
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Classify a response body: JSON, challenge page, or plain text/HTML.
 * Works on a string so it is unit-testable in Node.
 */
export function readBody(text) {
  const head = text.slice(0, 600).toLowerCase();
  if (isChallengeHTML(head)) return { kind: "challenge" };
  try {
    return { kind: "json", json: JSON.parse(text) };
  } catch {
    if (/^\s*[\[{]/.test(text)) return { kind: "bad-json" };
    return { kind: "html", html: text };
  }
}

/** Challenge-page signatures (go-away, Anubis, Cloudflare, generic 403/429). */
export function isChallengeHTML(head) {
  return (
    head.includes("checking you are not a bot") ||
    head.includes("checking your browser") ||
    head.includes("just a moment") ||
    head.includes("making sure you're not a bot") ||
    head.includes("making sure you&#x27;re not a bot") ||
    head.includes("cf-challenge") ||
    head.includes("enable javascript and cookies") ||
    head.includes("attention required") ||
    head.includes("go-away") ||
    (head.includes("anubis") && head.includes("challenge"))
  );
}

/**
 * GET a URL → { status, body } with challenge classification.
 * @param {{solverEnabled?: boolean, solveChallenge?: Function}} [options]
 *   `solveChallenge(origin)` is injected by the background (opens the
 *   hidden tab); tests pass a stub.
 */
export async function request(url, { timeoutMs = 8000, fetchImpl = fetch, solverEnabled = false, solveChallenge = null } = {}) {
  const res = await fetchWithTimeout(url, { timeoutMs, fetchImpl });
  const text = await res.text();
  const body = readBody(text);
  if (body.kind === "challenge" && solverEnabled && solveChallenge) {
    const origin = new URL(url).origin;
    const solved = await solveChallenge(origin);
    if (solved) {
      const retry = await fetchWithTimeout(url, { timeoutMs, fetchImpl });
      const retryText = await retry.text();
      return { status: retry.status, body: readBody(retryText), challenged: true, solved: true };
    }
  }
  return { status: res.status, body, challenged: body.kind === "challenge" };
}

/** GET a URL and parse it as JSON; returns the parsed value, throws typed errors. */
export async function requestJSON(url, options = {}) {
  const out = await request(url, options);
  if (out.body.kind === "json") return out.body.json;
  if (out.body.kind === "challenge") throw typedError("challenge", "challenge page instead of JSON");
  if (out.status === 404) throw typedError("not-found", "404");
  throw typedError("bad-json", `non-JSON response (${out.status})`);
}

/**
 * The challenge solver itself. Opens the origin in a hidden background tab,
 * waits until the challenge completes (page stops looking like a challenge,
 * or the probe URL starts answering), then closes the tab. Serialized per
 * origin and rate-limited by a cooldown.
 *
 * @param {string} origin
 * @param {{tabs?: object, probeUrl?: string, timeoutMs?: number, enabled?: boolean}} env
 *   `tabs` is browser.tabs (injected for tests).
 */
export function createChallengeSolver({ tabs = null, probeUrl = null, timeoutMs = SOLVER_TIMEOUT_MS, enabled = true } = {}) {
  async function openHidden(url) {
    if (!tabs?.create) return null;
    try {
      return await tabs.create({ url, active: false });
    } catch {
      return null;
    }
  }

  async function looksSolved(url) {
    try {
      const res = await fetchWithTimeout(url, { timeoutMs: 6000 });
      const text = await res.text();
      return !isChallengeHTML(text.slice(0, 600).toLowerCase());
    } catch {
      return false;
    }
  }

  /**
   * @returns {Promise<boolean>} true when the origin answers cleanly now.
   */
  async function solve(origin) {
    if (!enabled) return false;
    const s = state(origin);
    // Recently solved — reuse without reopening a tab.
    if (Date.now() - s.solvedAt < CHALLENGE_COOLDOWN_MS) return true;
    // Already solving — join the in-flight attempt.
    if (s.solving) return s.solving;

    s.solving = (async () => {
      const probe = probeUrl || `${origin}/`;
      // Already clean? (cookie survived)
      if (await looksSolved(probe)) {
        s.solvedAt = Date.now();
        return true;
      }
      const tab = await openHidden(probe);
      if (!tab) return false;
      const deadline = Date.now() + timeoutMs;
      try {
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 1500));
          if (await looksSolved(probe)) {
            s.solvedAt = Date.now();
            return true;
          }
        }
        return false;
      } finally {
        try {
          if (tab.id !== undefined) await tabs.remove(tab.id);
        } catch {
          /* tab already gone */
        }
        s.solvedAt = Date.now() - CHALLENGE_COOLDOWN_MS + 15000; // brief backoff on failure
      }
    })().finally(() => {
      s.solving = null;
    });
    return s.solving;
  }

  return { solve, isFresh: (origin) => Date.now() - state(origin).solvedAt < CHALLENGE_COOLDOWN_MS };
}
