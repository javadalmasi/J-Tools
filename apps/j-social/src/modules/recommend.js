/**
 * J Social Cross-Platform Recommendations Engine:
 * Combines native source related videos + cross-source parallel keyword search,
 * weighted similarity scoring (title, creator, category/keywords, duration similarity),
 * current-video & duplicate filtering, and source-diversity interleaving.
 */
import { defaultRegistry } from "./adapters/registry.js";
import { tokenizeSearchText, deduplicateSearchResults } from "./search.js";

export function scoreRecommendationCandidate(candidate, activeItem, activeTokens, creatorTokens) {
  if (!candidate) return 0;
  const candTitle = String(candidate.title || "").toLowerCase();
  const candCreator = String(candidate.creator || "").toLowerCase();
  const titleTokens = tokenizeSearchText(candTitle);
  const activeSet = new Set(activeTokens);

  // 1. Title overlap (weight 3.2 per exact token, 1.4 partial)
  let titleScore = 0;
  for (const tok of titleTokens) {
    if (activeSet.has(tok)) titleScore += 3.2;
    else {
      for (const aTok of activeSet) {
        if (aTok.length >= 3 && (tok.includes(aTok) || aTok.includes(tok))) {
          titleScore += 1.4;
          break;
        }
      }
    }
  }

  // 2. Creator similarity (weight 2.0)
  let creatorScore = 0;
  for (const cTok of creatorTokens) {
    if (candCreator.includes(cTok) || candTitle.includes(cTok)) creatorScore += 2.0;
  }

  // 3. Duration similarity (bonus up to 1.2 if within reasonable band)
  let durationScore = 0;
  const aDur = Number(activeItem?.durationSec || 0);
  const cDur = Number(candidate?.durationSec || 0);
  if (aDur > 0 && cDur > 0) {
    const ratio = Math.min(aDur, cDur) / Math.max(aDur, cDur);
    durationScore = ratio * 1.2;
  }

  // 4. Cross-platform discovery boost + metadata completeness
  const srcId = candidate.sourceId || candidate.platform || "direct";
  const activeSrc = activeItem?.sourceId || activeItem?.platform || "";
  const crossSourceBonus = srcId && srcId !== activeSrc ? 1.5 : 0.4;
  const qualityBonus = (candidate.fromRemote ? 1.8 : 0.2) + (candidate.poster ? 0.5 : 0);

  return titleScore + creatorScore + durationScore + crossSourceBonus + qualityBonus;
}

/** Interleave candidates by sourceId in round-robin fashion so no single source dominates. */
export function interleaveBySource(sortedCandidates = [], limit = 12) {
  const buckets = new Map();
  for (const item of sortedCandidates) {
    const key = item.sourceId || item.platform || "direct";
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }

  const out = [];
  const keys = Array.from(buckets.keys());
  let added = true;
  while (out.length < limit && added) {
    added = false;
    for (const k of keys) {
      if (out.length >= limit) break;
      const q = buckets.get(k);
      if (q && q.length > 0) {
        out.push(q.shift());
        added = true;
      }
    }
  }
  return out;
}

export function isSameVideo(a, b) {
  if (!a || !b) return false;
  if (a.id && b.id && a.id === b.id) return true;
  if (a.sourceUrl && b.sourceUrl && a.sourceUrl === b.sourceUrl) return true;
  const aSrc = a.sourceId || a.platform;
  const bSrc = b.sourceId || b.platform;
  if (aSrc && bSrc && aSrc === bSrc && a.videoId && b.videoId && a.videoId === b.videoId) return true;
  return false;
}

/**
 * Build cross-platform recommendations using:
 *  - Native source `getRelated`
 *  - Parallel cross-source keyword search for the active video's title/creator
 *  - Local library + fallback catalog candidates
 */
export async function buildCrossPlatformRecommendations({
  activeItem,
  library = [],
  fallbackCatalog = [],
  sourceConfigs = null,
  registry = defaultRegistry,
  ctx = {},
  signal = null,
  limit = 12,
  enableRemoteSearch = true,
}) {
  if (!activeItem) return { items: [], sourceErrors: [] };

  const activeTokens = tokenizeSearchText(activeItem.title || "");
  const creatorTokens = tokenizeSearchText(activeItem.creator || "");
  const searchQuery = activeTokens.slice(0, 5).join(" ") || String(activeItem.title || "").slice(0, 60);

  const remoteCandidates = [];
  const sourceErrors = [];

  if (enableRemoteSearch && searchQuery) {
    const activeAdapter = registry.get(activeItem.sourceId || activeItem.platform);
    const enabledAdapters = registry.getEnabled(sourceConfigs, { searchableOnly: true });

    const tasks = [];
    if (activeAdapter && typeof activeAdapter.getRelated === "function") {
      tasks.push(
        activeAdapter.getRelated(activeItem, { ...ctx, signal, limit: 4 }).then(
          (rows) => remoteCandidates.push(...(rows || [])),
          (err) => sourceErrors.push({ sourceId: activeAdapter.id, message: err?.message || "Related lookup failed" }),
        ),
      );
    }

    for (const adapter of enabledAdapters) {
      tasks.push(
        adapter.search(searchQuery, { ...ctx, signal, limit: 3 }).then(
          (rows) => remoteCandidates.push(...(rows || [])),
          (err) => sourceErrors.push({ sourceId: adapter.id, message: err?.message || "Cross-search failed" }),
        ),
      );
    }

    await Promise.all(tasks);
  }

  const deduped = deduplicateSearchResults([
    ...remoteCandidates,
    ...(library || []),
    ...(fallbackCatalog || []),
  ]).filter((cand) => !isSameVideo(cand, activeItem));

  const scored = deduped
    .map((cand) => ({
      ...cand,
      _score: scoreRecommendationCandidate(cand, activeItem, activeTokens, creatorTokens),
    }))
    .sort((a, b) => b._score - a._score);

  const diversified = interleaveBySource(scored, limit).map(({ _score, ...rest }) => rest);
  return { items: diversified, sourceErrors };
}
