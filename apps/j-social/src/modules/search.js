/**
 * J Social Unified Multi-Source Search Engine:
 *  - Smart URL vs text query classification (header search works for both URLs & text)
 *  - Parallel multi-source search with AbortController cancellation
 *  - Progressive result batch callback (`onProgress`)
 *  - Partial-failure tolerance (sourceErrors reported cleanly without breaking successful sources)
 *  - Canonical `${sourceId}:${videoId}` deduplication & relevance/newest/duration sorting
 */
import { defaultRegistry } from "./adapters/registry.js";
import { classifyError, redactSensitive } from "./resilience.js";

/** Distinguish direct/supported video URLs from free-text search queries. */
export function classifySearchInput(rawInput, registry = defaultRegistry) {
  const input = String(rawInput || "").trim();
  if (!input) return { kind: "empty", query: "", url: "", adapterId: null };

  const looksLikeUrl =
    /^https?:\/\//i.test(input) ||
    /^youtube\/[a-zA-Z0-9_-]{6,20}$/i.test(input) ||
    /^vimeo\/\d+$/i.test(input) ||
    (!/\s/.test(input) && /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(input));

  if (looksLikeUrl) {
    const normalized = /^https?:\/\//i.test(input) || /^(youtube|vimeo)\//i.test(input) ? input : `https://${input}`;
    const adapter = registry.matchUrl(normalized);
    if (adapter) {
      return { kind: "url", url: normalized, query: "", adapterId: adapter.id };
    }
    if (/^https?:\/\//i.test(input)) {
      return { kind: "url", url: normalized, query: "", adapterId: "direct" };
    }
  }

  return { kind: "query", query: input, url: "", adapterId: null };
}

export function tokenizeSearchText(text) {
  const stop = new Set(["the", "and", "for", "with", "from", "into", "video", "hd", "mp4", "و", "در", "با", "به", "از", "برای", "این"]);
  return Array.from(
    new Set(
      String(text || "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]+/gu, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !stop.has(w)),
    ),
  );
}

export function scoreSearchRelevance(item, queryTokens) {
  if (!queryTokens.length) return 1;
  const titleLower = String(item?.title || "").toLowerCase();
  const creatorLower = String(item?.creator || "").toLowerCase();
  let score = 0;
  for (const tok of queryTokens) {
    if (titleLower.includes(tok)) score += 4;
    else if (creatorLower.includes(tok)) score += 2;
  }
  if (item?.poster) score += 0.5;
  if (item?.durationSec > 0) score += 0.25;
  return score;
}

export function deduplicateSearchResults(items = []) {
  const map = new Map();
  for (const item of items) {
    if (!item) continue;
    const sourceId = item.sourceId || item.platform || "direct";
    const canonicalKey = item.videoId ? `${sourceId}:${item.videoId}` : `${sourceId}:${item.sourceUrl || item.id}`;
    if (!map.has(canonicalKey)) {
      map.set(canonicalKey, { ...item, sourceId, platform: item.platform || sourceId, canonicalKey });
    } else {
      const prev = map.get(canonicalKey);
      if (!prev.poster && item.poster) prev.poster = item.poster;
      if (!prev.durationSec && item.durationSec) prev.durationSec = item.durationSec;
      if (!prev.src && item.src) prev.src = item.src;
    }
  }
  return Array.from(map.values());
}

export function sortSearchResults(items = [], sortBy = "relevance") {
  const list = [...items];
  if (sortBy === "duration") {
    return list.sort((a, b) => (Number(b.durationSec) || 0) - (Number(a.durationSec) || 0));
  }
  if (sortBy === "newest") {
    return list.sort((a, b) => (Number(b.publishedAt || b.savedAt || 0)) - (Number(a.publishedAt || a.savedAt || 0)));
  }
  return list.sort((a, b) => (Number(b._score) || 0) - (Number(a._score) || 0));
}

export function filterSearchResults(items = [], sourceFilter = "all") {
  if (!sourceFilter || sourceFilter === "all") return items;
  return items.filter((item) => (item.sourceId || item.platform) === sourceFilter);
}

/**
 * Run unified parallel search across enabled video sources with progressive callbacks,
 * per-source error isolation, AbortController cancellation, and deduplication.
 */
export async function runUnifiedSearch({
  query,
  sourceFilter = "all",
  sortBy = "relevance",
  sourceConfigs = null,
  registry = defaultRegistry,
  ctx = {},
  signal = null,
  limitPerSource = 6,
  onProgress = null,
}) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) {
    return { query: "", items: [], sourceErrors: [], completedSources: [], aborted: false };
  }

  let adapters = registry.getEnabled(sourceConfigs, { searchableOnly: true });
  if (sourceFilter && sourceFilter !== "all") {
    adapters = adapters.filter((a) => a.id === sourceFilter);
  }

  const queryTokens = tokenizeSearchText(cleanQuery);
  const rawCollected = [];
  const sourceErrors = [];
  const completedSources = [];

  await Promise.all(
    adapters.map(async (adapter) => {
      if (signal?.aborted) return;
      try {
        const rows = await adapter.search(cleanQuery, { ...ctx, signal, limit: limitPerSource });
        if (signal?.aborted) return;
        const normalized = (Array.isArray(rows) ? rows : []).map((row) => ({
          ...row,
          sourceId: row.sourceId || adapter.id,
          platform: row.platform || adapter.id,
          _score: scoreSearchRelevance(row, queryTokens),
        }));
        rawCollected.push(...normalized);
        completedSources.push({ id: adapter.id, name: adapter.name, count: normalized.length, ok: true });
        if (typeof onProgress === "function") {
          const snapshot = sortSearchResults(deduplicateSearchResults(rawCollected), sortBy);
          onProgress({ sourceId: adapter.id, items: snapshot, sourceErrors: [...sourceErrors] });
        }
      } catch (rawErr) {
        if (signal?.aborted) return;
        const err = classifyError(rawErr);
        const errEntry = {
          sourceId: adapter.id,
          name: adapter.name,
          kind: err.kind,
          message: redactSensitive(err.message),
        };
        sourceErrors.push(errEntry);
        completedSources.push({ id: adapter.id, name: adapter.name, count: 0, ok: false, error: errEntry.message });
      }
    }),
  );

  const items = sortSearchResults(deduplicateSearchResults(rawCollected), sortBy);
  return {
    query: cleanQuery,
    items,
    sourceErrors,
    completedSources,
    aborted: Boolean(signal?.aborted),
  };
}
