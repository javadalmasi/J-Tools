/**
 * J Social Player — background service.
 *
 * - Eight sources; "youtube" is read directly from youtube.com itself
 *   (watch/results/trending pages with the browser's cookie jar, InnerTube
 *   JSON endpoints as fallback) — no third-party front-ends, no embeds for
 *   playback.
 * - All reads go through the browser's own cookie jar; JS/cookie challenges
 *   are auto-solved by opening the origin once in a hidden tab (net.js).
 * - Streams (DASH / HLS / progressive MP4 / adaptive sets) are surfaced so
 *   the extension's own Shaka player plays videos directly.
 * - Search & suggestions merge every enabled source ranked by similarity;
 *   the home page aggregates every source's own feed.
 * - A local library keeps favorites, custom playlists and watch history.
 */
import { createKV } from "../core/storage/kv.js";
import { nowISO } from "../core/utils/id.js";
import {
  KEYS,
  DEFAULT_SETTINGS,
  SOURCES,
  normalizeText,
  textRelevance,
} from "../constants.js";
import { getYouTubeVideo, searchYouTube, trendingYouTube } from "./sources/youtube.js";
import { getAparatVideo, getAparatRelated, searchAparat } from "./sources/aparat.js";
import { getNamashaVideo, searchNamasha, homeNamasha } from "./sources/namasha.js";
import { getTamashaVideo, getJabehVideo, getIiloVideo } from "./sources/iranian.js";
import { getCafeVdoVideo, searchCafeVdo, homeCafeVdo, getVarzesh3Video, homeVarzesh3 } from "./sources/nextjs.js";
import { createCache, cacheKey } from "./cache.js";
import { createChallengeSolver } from "./net.js";
import { createLibrary } from "./library.js";
import { installRedirects } from "./router.js";

const kv = createKV(browser.storage.local);
const cache = createCache({ kv, key: KEYS.cache });
const challenge = createChallengeSolver({
  tabs: typeof browser !== "undefined" && browser.tabs ? browser.tabs : null,
  enabled: true,
});
const library = createLibrary({ kv });

/** @type {typeof DEFAULT_SETTINGS} */ let settings = structuredClone(DEFAULT_SETTINGS);
/** @type {Record<string, any>} */ let health = {};
/** @type {string|null} */ let lastError = null;
const stats = { redirects: {}, served: 0, cacheHits: 0, searches: 0 };

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ID_RE = /^[A-Za-z0-9_-]{2,24}$/;

/** Options threaded into every source read (challenge solving included). */
function readOptions() {
  return {
    timeoutMs: settings.requestTimeout,
    solverOptions: {
      solverEnabled: settings.challengeSolver !== false,
      solveChallenge: (origin) => challenge.solve(origin),
    },
  };
}

/* ------------------------------------------------------------- persistence */

const lastWritten = { settings: null, state: null };
const stable = (v) => {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

async function writeSettings() {
  await kv.set(KEYS.settings, settings);
  lastWritten.settings = settings;
}

async function writeState() {
  const value = { health, stats, at: nowISO() };
  await kv.set(KEYS.state, value);
  lastWritten.state = value;
}

async function loadAll({ fresh = false } = {}) {
  if (fresh) {
    kv.invalidate(KEYS.settings);
    kv.invalidate(KEYS.state);
  }
  const [storedSettings, storedState] = await Promise.all([
    kv.get(KEYS.settings, {}),
    kv.get(KEYS.state, null),
  ]);
  settings = {
    ...DEFAULT_SETTINGS,
    ...storedSettings,
    sources: { ...DEFAULT_SETTINGS.sources, ...(storedSettings?.sources || {}) },
    redirectSites: { ...DEFAULT_SETTINGS.redirectSites, ...(storedSettings?.redirectSites || {}) },
  };
  if (storedState && typeof storedState === "object") {
    health = storedState.health && typeof storedState.health === "object" ? storedState.health : {};
    if (storedState.stats) {
      stats.redirects = storedState.stats.redirects || {};
      stats.served = storedState.stats.served || 0;
      stats.cacheHits = storedState.stats.cacheHits || 0;
      stats.searches = storedState.stats.searches || 0;
    }
  }
}

/* ------------------------------------------------------------------- health */

/**
 * Probe youtube.com (the only "backend" left): the home page must come back
 * as HTML carrying ytInitialData. Cookie/consent walls are reported as
 * "challenge" so the popup can suggest solving them once in a real tab.
 */
async function runHealthCheck({ silent = false } = {}) {
  const origin = "https://www.youtube.com";
  const started = Date.now();
  let out;
  try {
    const res = await fetch(`${origin}/?hl=en`, {
      credentials: "include",
      headers: { Accept: "text/html" },
      signal: AbortSignal.timeout(settings.requestTimeout || 8000),
    });
    const latency = Date.now() - started;
    const text = await res.text();
    if (/checking your browser|just a moment|consent\.youtube\.com/i.test(text.slice(0, 2000))) {
      out = { origin, ok: false, reason: "challenge", latency, at: Date.now() };
    } else if (res.ok && text.includes("ytInitialData")) {
      out = { origin, ok: true, reason: "ok", latency, at: Date.now() };
    } else {
      out = { origin, ok: false, reason: "api", latency, at: Date.now() };
    }
  } catch (err) {
    out = {
      origin,
      ok: false,
      reason: err?.name === "TimeoutError" || err?.name === "AbortError" ? "timeout" : "network",
      latency: Date.now() - started,
      at: Date.now(),
    };
  }
  health[origin] = out;
  if (!silent) lastError = null;
  await updateToolbar();
  await writeState().catch(() => {});
  return { ok: out.ok, total: 1, best: out.ok ? out : null };
}

/* -------------------------------------------------------------- page reads */

function typedError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function sourceEnabled(src) {
  return settings.sources?.[src] !== false;
}

/**
 * Build the full page payload for one video (with streams for the own
 * player). YouTube reads youtube.com directly; other sources are direct.
 */
async function getPage({ src, id, t }) {
  const source = String(src || "").toLowerCase();
  if (!SOURCES.includes(source)) throw typedError("invalidId", "unknown source");
  if (!ID_RE.test(String(id || ""))) throw typedError("invalidId", "bad id");
  const hit = await cache.get(cacheKey.page(source, id));
  if (hit) {
    stats.cacheHits++;
    return { ...hit.payload, cached: true };
  }
  const payload = source === "youtube" ? await readYouTube(id, t) : await readDirect(source, id);
  await cache.set(cacheKey.page(source, id), payload, (Number(settings.cacheTTL) || 360) * 60000);
  stats.served++;
  return payload;
}

/** A streams payload the extension's own Shaka player can play directly. */
function hasDirectStreams(streams) {
  return Boolean(streams && (streams.hls || streams.dash || streams.adaptive?.length || (Array.isArray(streams.progressive) && streams.progressive.length)));
}

/** YouTube: read straight from youtube.com — no backends, no embeds. */
async function readYouTube(id, t) {
  if (!YT_ID_RE.test(String(id || ""))) throw typedError("invalidId", "bad youtube id");
  const { data, streams } = await getYouTubeVideo(id, readOptions());
  // keepTime: the timestamp survives on the direct stream
  if (t && streams?.hls) streams.hls += (streams.hls.includes("?") ? "&" : "?") + "t=" + Math.max(0, Math.round(t));
  return {
    src: "youtube",
    id,
    video: data,
    related: data.related || [],
    player: { url: "", aspect: "16:9" }, // own Shaka player only — never an embed
    streams: settings.playerMode === "embed" ? null : streams,
    via: data.via,
    origin: "https://www.youtube.com",
    instance: null,
    at: nowISO(),
  };
}

/** All non-YouTube sources. */
async function readDirect(src, id) {
  const readers = {
    aparat: () => getAparatVideo(id, readOptions()),
    namasha: () => getNamashaVideo(id, readOptions()),
    tamasha: () => getTamashaVideo(id, readOptions()),
    jabeh: () => getJabehVideo(id, readOptions()),
    ifilo: () => getIiloVideo(id, readOptions()),
    cafevdo: () => getCafeVdoVideo(id, readOptions()),
    varzesh3: () => getVarzesh3Video(id, readOptions()),
  };
  const read = readers[src];
  if (!read) throw typedError("invalidId", "unknown source");
  const { data, streams } = await read();
  let related = data.related || [];
  if (src === "aparat") {
    try {
      related = await getAparatRelated(id, readOptions());
    } catch {
      related = [];
    }
  }
  return {
    src,
    id,
    video: data,
    related,
    player: { url: data.embed || streams?.embed || "", aspect: "16:9" },
    streams: settings.playerMode === "embed" ? null : streams,
    via: data.via,
    origin: data.origin,
    instance: null,
    at: nowISO(),
  };
}

/* ------------------------------------------------------------------ search */

/** Search one enabled source ([] on unsupported/failed — never fatal). */
async function searchSource(src, q) {
  try {
    switch (src) {
      case "youtube": return await searchYouTube(q, readOptions());
      case "aparat": return await searchAparat(q, readOptions());
      case "namasha": return await searchNamasha(q, readOptions());
      case "cafevdo": return await searchCafeVdo(q, readOptions());
      default: return [];
    }
  } catch {
    return [];
  }
}

/** Header search: every enabled source in parallel, merged by similarity. */
async function runSearchAll(q) {
  const query = String(q || "").trim();
  if (!query) return { results: [], sources: [] };
  const hit = await cache.get(cacheKey.searchAll(query));
  if (hit) {
    stats.cacheHits++;
    return { ...hit.payload, cached: true };
  }
  const enabled = SOURCES.filter((s) => sourceEnabled(s));
  const lists = await Promise.all(enabled.map((src) => searchSource(src, query)));
  const bySource = {};
  const merged = [];
  const seen = new Set();
  enabled.forEach((src, i) => {
    const cards = (lists[i] || []).map((c) => ({ ...c, src }));
    bySource[src] = cards.length;
    for (const card of cards) {
      const key = `${normalizeText(card.title).slice(0, 60)}|${Math.round((card.duration || 0) / 5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ ...card, score: textRelevance(query, card.title) + (card.views > 10000 ? 0.05 : 0) });
    }
  });
  merged.sort((a, b) => b.score - a.score || (b.views || 0) - (a.views || 0));
  const payload = {
    results: merged.slice(0, 60),
    sources: bySource,
    instance: null,
    at: nowISO(),
  };
  await cache.set(cacheKey.searchAll(query), payload, 20 * 60000);
  stats.searches++;
  return payload;
}

/** Legacy single-source search (kept for the old search page message). */
async function runSearch(q) {
  const query = String(q || "").trim();
  if (!query) return { results: [], instance: null };
  const hit = await cache.get(cacheKey.search(query));
  if (hit) {
    stats.cacheHits++;
    return { ...hit.payload, cached: true };
  }
  const results = await searchYouTube(query, readOptions());
  const payload = { results, instance: null, at: nowISO() };
  await cache.set(cacheKey.search(query), payload, 20 * 60000);
  stats.searches++;
  return payload;
}

/** Cross-source suggestions: search a title on the other sources. */
async function runRelatedMore({ src, title }) {
  if (settings.crossSource === false) return { results: [] };
  const query = String(title || "").trim();
  if (!query) return { results: [] };
  const hit = await cache.get(cacheKey.relatedMore(src, query));
  if (hit) return { ...hit.payload, cached: true };
  const others = SOURCES.filter((s) => s !== src && sourceEnabled(s));
  const lists = await Promise.all(others.map((s) => searchSource(s, query)));
  const merged = [];
  const seen = new Set();
  others.forEach((s, i) => {
    for (const card of lists[i] || []) {
      const score = textRelevance(query, card.title);
      if (score < 0.25) continue;
      const key = normalizeText(card.title).slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ ...card, src: s, score });
    }
  });
  merged.sort((a, b) => b.score - a.score || (b.views || 0) - (a.views || 0));
  const payload = { results: merged.slice(0, 24), at: nowISO() };
  await cache.set(cacheKey.relatedMore(src, query), payload, 60 * 60000);
  return payload;
}

/* -------------------------------------------------------------- home feeds */

/** Home page: per-source feed sections (skeletons render while loading). */
async function runHome() {
  const sections = [];
  const jobs = [];
  const push = (src, label, promise) => jobs.push(
    promise.then((cards) => ({ src, label, cards })).catch(() => null),
  );
  if (sourceEnabled("youtube")) push("youtube", "trending", trendingYouTube(readOptions()));
  if (sourceEnabled("namasha")) push("namasha", "latest", homeNamasha(readOptions()));
  if (sourceEnabled("cafevdo")) push("cafevdo", "latest", homeCafeVdo(readOptions()));
  if (sourceEnabled("varzesh3")) push("varzesh3", "latest", homeVarzesh3(readOptions()));
  const done = await Promise.all(jobs);
  for (const section of done) {
    if (section && section.cards?.length) {
      sections.push({ src: section.src, cards: section.cards.slice(0, 24) });
    }
  }
  return { sections, at: nowISO() };
}

/* ------------------------------------------------------------------ toolbar */

async function updateToolbar() {
  const on = settings.enabled === true;
  const title = `J Social Player — ${on ? "ON" : "OFF"}`;
  try {
    await browser.action.setTitle({ title });
    if (settings.badge !== false && on) {
      await browser.action.setBadgeText({ text: "ON" });
      await browser.action.setBadgeBackgroundColor({ color: "#d1373c" });
    } else {
      await browser.action.setBadgeText({ text: "" });
    }
  } catch {
    /* action API unavailable in tests */
  }
}

/* ------------------------------------------------------------------ reset */

/**
 * Reset the extension to its initial state: default settings, empty cache,
 * empty library (history, favorites, playlists) and fresh stats.
 */
async function resetAll() {
  settings = structuredClone(DEFAULT_SETTINGS);
  await kv.set(KEYS.settings, settings);
  await cache.clear();
  await library.clearAll();
  health = {};
  lastError = null;
  stats.redirects = {};
  stats.served = 0;
  stats.cacheHits = 0;
  stats.searches = 0;
  await writeState().catch(() => {});
  await updateToolbar();
  return { done: true };
}

/* ------------------------------------------------------------ message API */

function ok(data) {
  return { ok: true, data };
}

function fail(error) {
  return { ok: false, error: { message: error?.message || String(error), code: error?.code } };
}

browser.runtime.onMessage.addListener((message) => {
  const type = message?.type;
  const payload = message?.payload || {};
  const done = (promise) => promise.then(ok, fail);

  switch (type) {
    case "social:boot": {
      return done(
        (async () => ({
          enabled: settings.enabled,
          settings,
          instance: { current: "https://www.youtube.com", mode: "direct", summary: healthSummaryOf() },
          stats,
          lastError,
        }))(),
      );
    }
    case "social:page": {
      return done(getPage({ src: payload.src, id: payload.id, t: payload.t }));
    }
    case "social:search": {
      return done(runSearch(payload.q));
    }
    case "social:searchAll": {
      return done(runSearchAll(payload.q));
    }
    case "social:relatedMore": {
      return done(runRelatedMore(payload));
    }
    case "social:home": {
      return done(runHome());
    }
    case "social:check": {
      return done(runHealthCheck({ silent: true }));
    }
    case "social:solveChallenge": {
      return done(challenge.solve(normalizeOriginOf(payload.origin) || payload.origin));
    }
    case "social:verify": {
      return done(
        (async () => {
          const origin = normalizeOriginOf(payload.origin) || "https://www.youtube.com";
          await browser.tabs.create({ url: `${origin}/`, active: true });
          return { opened: true, origin };
        })(),
      );
    }
    case "social:toggle": {
      return done(
        (async () => {
          settings = { ...settings, enabled: payload.enabled !== false };
          await writeSettings();
          await updateToolbar();
          return { enabled: settings.enabled };
        })(),
      );
    }
    case "social:reset": {
      return done(resetAll());
    }
    case "settings:get": {
      return Promise.resolve(settings).then(ok, fail);
    }
    case "settings:set": {
      return done(
        (async () => {
          const stored = await kv.get(KEYS.settings, {});
          const next = { ...DEFAULT_SETTINGS, ...stored, ...(payload || {}) };
          next.requestTimeout = Math.max(2000, Math.min(30000, Number(next.requestTimeout) || 8000));
          next.cacheTTL = Math.max(10, Math.min(1440, Number(next.cacheTTL) || 360));
          next.sources = { ...DEFAULT_SETTINGS.sources, ...(next.sources || {}) };
          next.redirectSites = { ...DEFAULT_SETTINGS.redirectSites, ...(next.redirectSites || {}) };
          next.playerMode = next.playerMode === "embed" ? "embed" : "native";
          settings = next;
          await writeSettings();
          await updateToolbar();
          return next;
        })(),
      );
    }
    case "social:clearCache": {
      return done(
        (async () => {
          await cache.clear();
          return cache.stats();
        })(),
      );
    }
    case "social:stats": {
      return Promise.resolve({ ...stats, cache: cache.stats() }).then(ok, fail);
    }
    /* ------------------------------------------------------------ library */
    case "social:lib": {
      return done(library.all());
    }
    case "social:favToggle": {
      return done(library.toggleFavorite(payload.item));
    }
    case "social:favList": {
      return done(library.favorites());
    }
    case "social:plList": {
      return done(library.playlists());
    }
    case "social:plCreate": {
      return done(library.playlistCreate(payload.name));
    }
    case "social:plRename": {
      return done(library.playlistRename(payload.id, payload.name));
    }
    case "social:plDelete": {
      return done(library.playlistDelete(payload.id));
    }
    case "social:plAdd": {
      return done(library.playlistAdd(payload.id, payload.item));
    }
    case "social:plRemove": {
      return done(library.playlistRemove(payload.id, payload.item));
    }
    case "social:histAdd": {
      return done(library.recordWatch(payload.item, { progress: payload.progress }));
    }
    case "social:histProgress": {
      return done(library.setProgress(payload.src, payload.id, payload.progress));
    }
    case "social:histList": {
      return done(library.history());
    }
    case "social:histClear": {
      return done(library.clearHistory());
    }
    default:
      return undefined;
  }
});

function healthSummaryOf() {
  const entries = Object.values(health || {});
  const okList = entries.filter((e) => e.ok);
  return {
    total: entries.length,
    ok: okList.length,
    best: okList.length ? okList.reduce((a, b) => (a.latency <= b.latency ? a : b)) : null,
  };
}

function normalizeOriginOf(raw) {
  const value = String(raw || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(value)) return "";
  try {
    return new URL(value).origin;
  } catch {
    return "";
  }
}

/* ------------------------------------------------------- external changes */

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const settingsChanged =
    changes[KEYS.settings] && stable(changes[KEYS.settings].newValue) !== stable(lastWritten.settings);
  if (!settingsChanged) return;
  loadAll({ fresh: true })
    .then(() => {
      updateToolbar();
    })
    .catch(() => {});
});

/* -------------------------------------------------------------------- boot */

installRedirects({
  getState: () => ({ settings, stats }),
  onRedirect: ({ source }) => {
    stats.redirects[source] = (stats.redirects[source] || 0) + 1;
    writeState().catch(() => {});
  },
});

(async () => {
  await loadAll();
  await updateToolbar();
  // A first check in the background — pages do not wait for it.
  runHealthCheck({ silent: true }).catch(() => {});
})();
