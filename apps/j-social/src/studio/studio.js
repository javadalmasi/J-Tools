/**
 * J Social Studio — Unified Video Search, Extraction, Playlists & Vidstack Workspace Controller.
 */

import "../vendor/vidstack/vidstack.js";
import { createI18n } from "../shared/i18n.js";
import { send, applyTheme, toast, icon } from "../shared/ui.js";
import { STRINGS } from "../strings.js";
import {
  PLATFORMS,
  formatTimestamp,
  computeRelatedSuggestions,
} from "../modules/social.js";
import { classifySearchInput, sortSearchResults, filterSearchResults } from "../modules/search.js";
import { buildBypassUrl } from "../modules/links.js";

const i18n = createI18n(STRINGS, "en");
const { t } = i18n;

const state = {
  items: [],
  playlists: [],
  history: [],
  profiles: [],
  activeUserId: "user-default",
  suggestions: [],
  settings: null,
  activeItem: null,
  activePlan: null,
  collection: "all", // "all" | "history" | "watchLater" | "favorites" | "playlist:<id>"
  platform: "all",
  query: "",
  theater: false,
  currentTime: 0,
  playbackStarted: false,
  lastProgressSentAt: 0,
  retriedStreamForId: null,
  // Unified header search state
  search: {
    active: false,
    loading: false,
    query: "",
    items: [],
    sourceFilter: "all",
    sortBy: "relevance",
    sourceErrors: [],
    seq: 0,
    abortCtrl: null,
  },
};

const shellEl = document.getElementById("studio-root");
const playerEl = document.getElementById("vidstack-player");
const embedEl = document.getElementById("embed-frame");
const posterEl = document.getElementById("vidstack-poster");
const fallbackBannerEl = document.getElementById("fallback-banner");
const fallbackReasonEl = document.getElementById("fallback-reason");
const btnRetryStream = document.getElementById("btn-retry-stream");
const btnOpenOriginal = document.getElementById("btn-open-original");
const btnMetaOriginal = document.getElementById("btn-meta-original");
const streamModeBadge = document.getElementById("stream-mode-badge");

const urlForm = document.getElementById("url-form");
const urlInput = document.getElementById("url-input");
const searchModeBadge = document.getElementById("search-mode-badge");
const btnPrivateMode = document.getElementById("btn-private-mode");
const btnTheater = document.getElementById("btn-theater");
const btnOpenSettings = document.getElementById("btn-open-settings");

const profileSelect = document.getElementById("profile-select");
const profileForm = document.getElementById("profile-form");
const profileNameInput = document.getElementById("profile-name-input");
const playlistCreateForm = document.getElementById("playlist-create-form");
const playlistNameInput = document.getElementById("playlist-name-input");
const collectionNav = document.getElementById("collection-nav");
const playlistNav = document.getElementById("playlist-nav");
const platformNav = document.getElementById("platform-nav");
const btnFocusPill = document.getElementById("btn-focus-pill");

const searchResultsPanel = document.getElementById("search-results-panel");
const searchResultsTitle = document.getElementById("search-results-title");
const searchResultsStatus = document.getElementById("search-results-status");
const searchSortSelect = document.getElementById("search-sort-select");
const btnClearSearch = document.getElementById("btn-clear-search");
const searchSourceChips = document.getElementById("search-source-chips");
const searchErrorsBar = document.getElementById("search-errors-bar");
const searchResultsGrid = document.getElementById("search-results-grid");

const mediaTitleEl = document.getElementById("media-title");
const mediaSubEl = document.getElementById("media-subtitle");
const btnFav = document.getElementById("btn-fav");
const btnWl = document.getElementById("btn-wl");
const btnPlaylistPicker = document.getElementById("btn-playlist-picker");
const playlistPopover = document.getElementById("playlist-popover");
const btnCopyUrl = document.getElementById("btn-copy-url");
const btnRemove = document.getElementById("btn-remove");

const liveClockEl = document.getElementById("live-clock");
const bmForm = document.getElementById("bookmark-form");
const bmLabelInput = document.getElementById("bm-label");
const bmListEl = document.getElementById("bookmark-list");
const notesArea = document.getElementById("notes-area");
const notesStatusEl = document.getElementById("notes-status");

const queueHeadingEl = document.getElementById("queue-heading");
const btnClearHistory = document.getElementById("btn-clear-history");
const queueSearch = document.getElementById("queue-search");
const queueListEl = document.getElementById("queue-list");
const queueCountEl = document.getElementById("queue-count");

const suggestionsGridEl = document.getElementById("suggestions-grid");
const suggestionsQueryEl = document.getElementById("suggestions-query");
const btnRefreshSuggestions = document.getElementById("btn-refresh-suggestions");

function getActiveItem() {
  if (state.activeItem) {
    const updated = state.items.find((i) => i.key === state.activeItem.key || i.id === state.activeItem.id);
    return updated || state.activeItem;
  }
  return state.items[0] || null;
}

function getPlatformName(id) {
  return PLATFORMS.find((p) => p.id === id)?.name || id || "Direct Media";
}

function attachImageWithFallback(imgEl, primaryUrl, fallbackUrl) {
  const safeFallback = fallbackUrl || primaryUrl || "";
  imgEl.src = primaryUrl || safeFallback;
  imgEl.loading = "lazy";
  imgEl.addEventListener("error", () => {
    if (safeFallback && imgEl.src !== safeFallback) {
      imgEl.src = safeFallback;
    }
  }, { once: true });
}

function syncStorePayload(data) {
  if (!data) return;
  if (Array.isArray(data.items)) state.items = data.items;
  if (Array.isArray(data.playlists)) state.playlists = data.playlists;
  if (Array.isArray(data.history)) state.history = data.history;
  if (Array.isArray(data.profiles)) state.profiles = data.profiles;
  if (data.activeUserId) state.activeUserId = data.activeUserId;
  if (data.settings) state.settings = data.settings;
}

function getFilteredQueueList() {
  let base = [];
  if (state.collection === "history") {
    base = [...state.history];
  } else if (state.collection === "watchLater") {
    base = state.items.filter((i) => i.watchLater);
  } else if (state.collection === "favorites") {
    base = state.items.filter((i) => i.favorite);
  } else if (state.collection.startsWith("playlist:")) {
    const plId = state.collection.slice("playlist:".length);
    const pl = state.playlists.find((p) => p.id === plId);
    base = pl?.resolvedItems ? [...pl.resolvedItems] : state.items.filter((i) => (i.playlistIds || []).includes(plId));
  } else {
    base = [...state.items];
  }

  const q = state.query.trim().toLowerCase();
  return base.filter((item) => {
    if (state.platform !== "all" && (item.sourceId || item.platform) !== state.platform) return false;
    if (q) {
      const hay = `${item.title} ${item.creator} ${item.platform} ${item.notes || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function clearPlayerTextTracks() {
  try {
    if (playerEl?.textTracks && typeof playerEl.textTracks.clear === "function") {
      playerEl.textTracks.clear();
    }
  } catch {
    // ignore
  }
}

function applyPlaybackPlanToPlayer(item, plan) {
  if (!item || !playerEl) return;
  state.activePlan = plan || null;
  state.playbackStarted = false;
  state.lastProgressSentAt = 0;

  const mode = plan?.mode || "direct";
  const hasDirectSources = Array.isArray(plan?.sources) && plan.sources.length > 0 && (mode === "direct" || mode === "hls" || mode === "dash");
  const isYoutubeOrVimeoProvider = !hasDirectSources && (String(item.src || "").startsWith("youtube/") || String(item.src || "").startsWith("vimeo/"));
  const directMediaFile = /\.(mp4|webm|m3u8|mpd|ogg)(\?|$)/i.test(String(plan?.src || item.src || ""));

  const origUrl = buildBypassUrl(item.sourceUrl || item.src || "");
  if (btnOpenOriginal) btnOpenOriginal.href = origUrl;
  if (btnMetaOriginal) btnMetaOriginal.href = origUrl;

  clearPlayerTextTracks();

  if (hasDirectSources || isYoutubeOrVimeoProvider || directMediaFile) {
    if (embedEl) {
      embedEl.classList.add("hidden");
      embedEl.src = "about:blank";
    }
    playerEl.classList.remove("hidden");
    playerEl.setAttribute("title", plan?.title || item.title || "J Social Media");
    const chosenPoster = plan?.poster || item.poster || item.posterFallback || "";
    if (posterEl && chosenPoster) {
      posterEl.setAttribute("src", chosenPoster);
      posterEl.setAttribute("alt", item.title || "");
    }

    try {
      if (hasDirectSources && mode === "direct" && plan.sources.length > 0) {
        playerEl.src = plan.sources.map((s) => ({
          src: s.src,
          type: s.type || "video/mp4",
          ...(s.width && s.height ? { width: s.width, height: s.height } : {}),
        }));
      } else {
        playerEl.src = plan?.src || item.src;
      }

      if (Array.isArray(plan?.subtitles)) {
        for (const sub of plan.subtitles) {
          if (sub?.src && playerEl.textTracks?.add) {
            playerEl.textTracks.add({
              src: sub.src,
              label: sub.label || "Subtitles",
              language: sub.language || "en",
              kind: sub.kind || "subtitles",
            });
          }
        }
      }

      if (state.settings) {
        playerEl.volume = Math.max(0, Math.min(1, Number(state.settings.playerDefaultVolume ?? 0.85)));
        playerEl.playbackRate = Number(state.settings.playerDefaultSpeed ?? 1);
      }
    } catch {
      playerEl.setAttribute("src", plan?.src || item.src);
    }

    if (mode === "embed-fallback" && plan?.fallbackReason) {
      fallbackReasonEl.textContent = plan.fallbackReason;
      fallbackBannerEl.classList.remove("hidden");
    } else {
      fallbackBannerEl.classList.add("hidden");
    }
  } else {
    showEmbedFallback(item, plan?.fallbackReason || "Using embedded player for this source.");
  }

  streamModeBadge.textContent =
    mode === "hls" ? "HLS STREAM" :
    mode === "dash" ? "DASH STREAM" :
    mode === "embed-fallback" ? "EMBED FALLBACK" :
    "DIRECT MP4";
}

function showEmbedFallback(item, reason = "") {
  try {
    if (typeof playerEl?.pause === "function") playerEl.pause();
  } catch {
    // ignore
  }
  const embedUrl = state.activePlan?.embedUrl || item.embedUrl || "";
  if (embedUrl && embedEl) {
    playerEl.classList.add("hidden");
    embedEl.classList.remove("hidden");
    embedEl.src = embedUrl;
    embedEl.title = item.title || getPlatformName(item.platform);
  }
  fallbackReasonEl.textContent = reason || t("playbackFallbackHint");
  fallbackBannerEl.classList.remove("hidden");
  streamModeBadge.textContent = "EMBED FALLBACK";
}

async function selectAndPlayItem(item, { forceResolve = false } = {}) {
  if (!item) return;
  state.activeItem = item;
  state.retriedStreamForId = null;
  state.currentTime = Number(item.lastPositionSec || 0);

  // Immediately render metadata & preliminary source while async resolving fresh CDN streams
  applyPlaybackPlanToPlayer(item, {
    mode: /\.(mp4|webm|m3u8|mpd)(\?|$)/i.test(String(item.src || "")) ? "direct" : (item.embedUrl ? "embed-fallback" : "direct"),
    src: item.src,
    embedUrl: item.embedUrl,
    poster: item.poster || item.posterFallback,
  });
  renderActiveMetadata();
  renderBookmarks();
  renderQueue();
  refreshSuggestions(item);

  const urlToResolve = item.sourceUrl || item.src;
  if (urlToResolve && /^https?:\/\//i.test(urlToResolve)) {
    try {
      const resolved = await send("social:resolve", { url: urlToResolve, forceRefresh: forceResolve });
      if (resolved && state.activeItem && (state.activeItem.id === item.id || state.activeItem.key === item.key)) {
        state.activeItem = {
          ...item,
          title: resolved.title && !/^Direct Media|Untitled/i.test(resolved.title) ? resolved.title : item.title,
          creator: resolved.creator || item.creator,
          poster: resolved.poster || item.poster,
          durationSec: resolved.durationSec || item.durationSec,
          lastPositionSec: resolved.resumeSec || item.lastPositionSec || 0,
        };
        applyPlaybackPlanToPlayer(state.activeItem, resolved);
        renderActiveMetadata();
      }
    } catch {
      // Keep clean local fallback without crashing player
    }
  }
}

async function refreshSuggestions(item) {
  const active = item || getActiveItem();
  if (suggestionsQueryEl) {
    suggestionsQueryEl.textContent = active?.title
      ? t("suggestionsFor", { title: active.title })
      : "";
  }
  state.suggestions = computeRelatedSuggestions(active, state.items, [], 10);
  renderSuggestions();

  try {
    const res = await send("social:suggestions", {
      id: active?.key || active?.id,
      title: active?.title || "",
      creator: active?.creator || "",
      platform: active?.sourceId || active?.platform || "",
      limit: 12,
    });
    if (Array.isArray(res?.suggestions) && res.suggestions.length) {
      state.suggestions = res.suggestions;
      renderSuggestions();
    }
  } catch {
    // Keep offline cross-site suggestions cleanly
  }
}

function createVideoCard(item, { showAddToQueue = true } = {}) {
  const card = document.createElement("article");
  card.className = "studio-suggestion-card";

  const thumbBox = document.createElement("div");
  thumbBox.className = "studio-sug-thumb";
  const img = document.createElement("img");
  attachImageWithFallback(img, item.poster, item.posterFallback);
  img.alt = item.title || "";
  thumbBox.append(img);

  const badge = document.createElement("span");
  badge.className = "studio-sug-platform";
  badge.textContent = getPlatformName(item.sourceId || item.platform);
  thumbBox.append(badge);

  if (item.durationSec > 0) {
    const dur = document.createElement("span");
    dur.className = "studio-thumb-dur";
    dur.textContent = formatTimestamp(item.durationSec);
    thumbBox.append(dur);
  }

  const body = document.createElement("div");
  body.className = "studio-sug-body";
  const titleEl = document.createElement("div");
  titleEl.className = "studio-sug-title";
  titleEl.title = item.title;
  titleEl.textContent = item.title;
  const creatorEl = document.createElement("div");
  creatorEl.className = "studio-sug-meta";
  creatorEl.textContent = item.creator || getPlatformName(item.sourceId || item.platform);

  const actions = document.createElement("div");
  actions.className = "studio-sug-actions";

  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "btn btn-sm btn-accent";
  playBtn.textContent = t("playNow");
  playBtn.addEventListener("click", async () => {
    const res = await send("social:addUrl", {
      url: item.sourceUrl || item.src,
      title: item.title,
      watchLater: false,
      extra: {
        poster: item.poster,
        embedUrl: item.embedUrl,
        creator: item.creator,
        durationSec: item.durationSec,
        streamUrl: item.src && item.src !== item.sourceUrl ? item.src : "",
      },
    });
    if (res?.item) {
      syncStorePayload(res);
      renderNav();
      await selectAndPlayItem(res.item);
    }
  });

  actions.append(playBtn);

  if (showAddToQueue) {
    const queueBtn = document.createElement("button");
    queueBtn.type = "button";
    queueBtn.className = "btn btn-sm btn-outline";
    queueBtn.textContent = t("addToQueue");
    queueBtn.addEventListener("click", async () => {
      const res = await send("social:addUrl", {
        url: item.sourceUrl || item.src,
        title: item.title,
        watchLater: true,
        extra: {
          poster: item.poster,
          embedUrl: item.embedUrl,
          creator: item.creator,
          durationSec: item.durationSec,
          streamUrl: item.src && item.src !== item.sourceUrl ? item.src : "",
        },
      });
      if (res?.items) {
        syncStorePayload(res);
        renderNav();
        renderQueue();
        toast(t("savedToast"));
      }
    });
    actions.append(queueBtn);
  }

  body.append(titleEl, creatorEl, actions);
  card.append(thumbBox, body);
  return card;
}

function renderSuggestions() {
  if (!suggestionsGridEl) return;
  suggestionsGridEl.replaceChildren();
  const list = state.suggestions || [];
  if (!list.length) {
    const p = document.createElement("p");
    p.className = "studio-empty";
    p.textContent = t("noSuggestions");
    suggestionsGridEl.append(p);
    return;
  }
  for (const sug of list) {
    suggestionsGridEl.append(createVideoCard(sug));
  }
}

function renderSearchResults() {
  const sr = state.search;
  searchResultsPanel.classList.toggle("hidden", !sr.active);
  if (!sr.active) return;

  searchResultsTitle.textContent = `${t("searchResultsHeading")}: “${sr.query}”`;
  searchResultsStatus.textContent = sr.loading
    ? t("searchingLabel")
    : `${sr.items.length} results`;

  // Source filter chips
  searchSourceChips.replaceChildren();
  const counts = new Map();
  for (const it of sr.items) {
    const sid = it.sourceId || it.platform || "direct";
    counts.set(sid, (counts.get(sid) || 0) + 1);
  }
  const chipKeys = ["all", ...Array.from(counts.keys())];
  for (const key of chipKeys) {
    const count = key === "all" ? sr.items.length : counts.get(key) || 0;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "studio-chip" + (sr.sourceFilter === key ? " active" : "");
    chip.textContent = `${key === "all" ? t("allSources") : getPlatformName(key)} (${count})`;
    chip.addEventListener("click", () => {
      sr.sourceFilter = key;
      renderSearchResults();
    });
    searchSourceChips.append(chip);
  }

  // Partial errors bar
  if (sr.sourceErrors && sr.sourceErrors.length > 0) {
    searchErrorsBar.classList.remove("hidden");
    searchErrorsBar.textContent = `${t("partialErrorsNotice")} ${sr.sourceErrors.map((e) => `${e.name || e.sourceId} (${e.kind || "error"})`).join(" · ")}`;
  } else {
    searchErrorsBar.classList.add("hidden");
  }

  const visible = sortSearchResults(filterSearchResults(sr.items, sr.sourceFilter), sr.sortBy);
  searchResultsGrid.replaceChildren();
  if (!visible.length && !sr.loading) {
    const p = document.createElement("p");
    p.className = "studio-empty";
    p.textContent = t("emptyQueue");
    searchResultsGrid.append(p);
    return;
  }
  for (const item of visible) {
    searchResultsGrid.append(createVideoCard(item));
  }
}

function renderProfiles() {
  profileSelect.replaceChildren();
  for (const p of state.profiles || []) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.name;
    if (p.id === state.activeUserId) opt.selected = true;
    profileSelect.append(opt);
  }
}

function renderNav() {
  renderProfiles();

  collectionNav.replaceChildren();
  const collections = [
    { id: "all", label: t("allMedia"), count: state.items.length },
    { id: "history", label: t("continueWatching"), count: state.history.length },
    { id: "watchLater", label: t("watchLater"), count: state.items.filter((i) => i.watchLater).length },
    { id: "favorites", label: t("favorites"), count: state.items.filter((i) => i.favorite).length },
  ];
  for (const col of collections) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "studio-nav-btn" + (state.collection === col.id ? " active" : "");
    const nameSpan = document.createElement("span");
    nameSpan.textContent = col.label;
    const countSpan = document.createElement("span");
    countSpan.className = "studio-nav-count";
    countSpan.textContent = String(col.count);
    btn.append(nameSpan, countSpan);
    btn.addEventListener("click", () => {
      state.collection = col.id;
      renderNav();
      renderQueue();
    });
    collectionNav.append(btn);
  }

  playlistNav.replaceChildren();
  for (const pl of state.playlists || []) {
    const row = document.createElement("div");
    row.className = "studio-playlist-row";
    const active = state.collection === `playlist:${pl.id}`;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "studio-nav-btn" + (active ? " active" : "");
    const nameSpan = document.createElement("span");
    nameSpan.textContent = pl.name;
    const countSpan = document.createElement("span");
    countSpan.className = "studio-nav-count";
    countSpan.textContent = String(pl.count ?? (pl.items?.length || 0));
    btn.append(nameSpan, countSpan);
    btn.addEventListener("click", () => {
      state.collection = `playlist:${pl.id}`;
      renderNav();
      renderQueue();
    });

    const renBtn = document.createElement("button");
    renBtn.type = "button";
    renBtn.className = "studio-pl-mini-btn";
    renBtn.title = t("renamePlaylist");
    renBtn.setAttribute("aria-label", `${t("renamePlaylist")} ${pl.name}`);
    renBtn.replaceChildren(icon("edit", 12));
    renBtn.addEventListener("click", () => {
      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "studio-input studio-input-xs";
      inp.value = pl.name;
      inp.setAttribute("aria-label", t("renamePlaylist"));
      let finished = false;
      const commit = async (save) => {
        if (finished) return;
        finished = true;
        const nextName = inp.value.trim();
        if (save && nextName && nextName !== pl.name) {
          const res = await send("social:playlistSave", { playlistId: pl.id, name: nextName });
          syncStorePayload(res);
        }
        renderNav();
      };
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          commit(false);
        }
      });
      inp.addEventListener("blur", () => commit(true));
      row.replaceChildren(inp);
      inp.focus();
      inp.select();
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "studio-pl-mini-btn";
    delBtn.title = t("deletePlaylist");
    delBtn.setAttribute("aria-label", `${t("deletePlaylist")} ${pl.name}`);
    delBtn.replaceChildren(icon("trash", 12));
    delBtn.addEventListener("click", async () => {
      const res = await send("social:playlistDelete", { playlistId: pl.id });
      syncStorePayload(res);
      if (state.collection === `playlist:${pl.id}`) state.collection = "all";
      renderNav();
      renderQueue();
    });

    row.append(btn, renBtn, delBtn);
    playlistNav.append(row);
  }

  platformNav.replaceChildren();
  const usedPlatforms = [
    "all",
    "youtube",
    "aparat",
    "vimeo",
    "ifilo",
    "namasha",
    "tamasha",
    "jabeh",
    "cafevideo",
    "varzesh3video",
    "direct",
  ];
  for (const pid of usedPlatforms) {
    const count = pid === "all" ? state.items.length : state.items.filter((i) => (i.sourceId || i.platform) === pid).length;
    if (pid !== "all" && count === 0) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "studio-nav-btn" + (state.platform === pid ? " active" : "");
    const nameSpan = document.createElement("span");
    nameSpan.textContent = pid === "all" ? t("allSources") : getPlatformName(pid);
    const countSpan = document.createElement("span");
    countSpan.className = "studio-nav-count";
    countSpan.textContent = String(count);
    btn.append(nameSpan, countSpan);
    btn.addEventListener("click", () => {
      state.platform = pid;
      renderNav();
      renderQueue();
    });
    platformNav.append(btn);
  }

  const focusOn = state.settings?.focusEnabled !== false;
  btnFocusPill.className = "studio-focus-status" + (focusOn ? " on" : "");
  btnFocusPill.replaceChildren();
  const dot = document.createElement("span");
  dot.className = "studio-focus-dot";
  const label = document.createElement("span");
  label.textContent = focusOn ? t("focusStatusOn") : t("focusStatusOff");
  btnFocusPill.append(dot, label);

  const privOn = state.settings?.privatePlayback !== false;
  btnPrivateMode.classList.toggle("is-private", privOn);
  btnPrivateMode.setAttribute("aria-pressed", String(privOn));
  btnPrivateMode.replaceChildren(
    icon("lock", 13),
    document.createTextNode(" " + (privOn ? t("privateModeOn") : t("privateModeOff"))),
  );
}

function renderPlaylistPopover() {
  const item = getActiveItem();
  playlistPopover.replaceChildren();
  if (!item) return;

  for (const pl of state.playlists || []) {
    const member = (pl.items || []).includes(item.key) || (item.playlistIds || []).includes(pl.id);
    const lbl = document.createElement("label");
    lbl.className = "studio-popover-item";
    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.checked = member;
    chk.addEventListener("change", async () => {
      const res = await send("social:playlistAssign", {
        playlistId: pl.id,
        item,
        key: item.key,
        remove: !chk.checked,
      });
      syncStorePayload(res);
      renderNav();
      renderQueue();
    });
    const text = document.createElement("span");
    text.textContent = pl.name;
    lbl.append(text, chk);
    playlistPopover.append(lbl);
  }
}

function renderActiveMetadata() {
  const item = getActiveItem();
  if (!item) {
    mediaTitleEl.textContent = "—";
    mediaSubEl.textContent = t("emptyQueue");
    notesArea.value = "";
    return;
  }

  mediaTitleEl.textContent = item.title;
  const parts = [getPlatformName(item.sourceId || item.platform), item.creator];
  if (item.durationSec > 0) parts.push(formatTimestamp(item.durationSec));
  const spd = Number(state.settings?.playerDefaultSpeed || 1);
  if (spd !== 1) parts.push(`${spd}x`);
  mediaSubEl.textContent = parts.filter(Boolean).join(" · ");

  btnFav.replaceChildren(icon(item.favorite ? "starFilled" : "star", 14), document.createTextNode(t("favorites")));
  btnFav.classList.toggle("is-active", !!item.favorite);

  btnWl.replaceChildren(icon(item.watchLater ? "check" : "plus", 14), document.createTextNode(t("watchLater")));
  btnWl.classList.toggle("is-active", !!item.watchLater);

  renderPlaylistPopover();
  notesArea.value = item.notes || "";
  notesStatusEl.textContent = "";
}

function renderBookmarks() {
  const item = getActiveItem();
  bmListEl.replaceChildren();
  const list = item?.bookmarks || [];
  if (!list.length) {
    const p = document.createElement("p");
    p.className = "studio-empty";
    p.textContent = t("noTimestamps");
    bmListEl.append(p);
    return;
  }

  for (const bm of list) {
    const row = document.createElement("div");
    row.className = "studio-bm-row";

    const jumpBtn = document.createElement("button");
    jumpBtn.type = "button";
    jumpBtn.className = "studio-bm-jump";
    const timeEl = document.createElement("span");
    timeEl.className = "studio-bm-time";
    timeEl.textContent = formatTimestamp(bm.time);
    const textEl = document.createElement("span");
    textEl.className = "studio-bm-text";
    textEl.textContent = bm.label;
    jumpBtn.append(timeEl, textEl);
    jumpBtn.addEventListener("click", () => {
      if (playerEl && !playerEl.classList.contains("hidden")) {
        try {
          playerEl.currentTime = bm.time;
          if (typeof playerEl.play === "function") playerEl.play().catch(() => {});
        } catch {
          // ignore autoplay restriction
        }
      }
      liveClockEl.textContent = formatTimestamp(bm.time);
      toast(`${formatTimestamp(bm.time)} — ${bm.label}`);
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "studio-bm-del";
    delBtn.title = t("removeItem");
    delBtn.setAttribute("aria-label", t("removeItem"));
    delBtn.replaceChildren(icon("close", 13));
    delBtn.addEventListener("click", async () => {
      const res = await send("social:removeBookmark", { id: item.id, key: item.key, bookmarkId: bm.id });
      syncStorePayload(res);
      renderBookmarks();
    });

    row.append(jumpBtn, delBtn);
    bmListEl.append(row);
  }
}

function renderQueue() {
  const list = getFilteredQueueList();
  const isHistory = state.collection === "history";
  const isPlaylist = state.collection.startsWith("playlist:");
  const activePlaylistId = isPlaylist ? state.collection.slice("playlist:".length) : "";

  if (isHistory) queueHeadingEl.textContent = t("continueWatching");
  else if (isPlaylist) {
    const pl = state.playlists.find((p) => p.id === activePlaylistId);
    queueHeadingEl.textContent = pl ? pl.name : t("watchQueue");
  } else {
    queueHeadingEl.textContent = t("watchQueue");
  }

  btnClearHistory.classList.toggle("hidden", !isHistory || list.length === 0);
  queueCountEl.textContent = String(list.length);
  queueListEl.replaceChildren();

  if (!list.length) {
    const p = document.createElement("p");
    p.className = "studio-empty";
    p.textContent = t("emptyQueue");
    queueListEl.append(p);
    return;
  }

  const active = getActiveItem();
  list.forEach((item, idx) => {
    const isCurrent = active && (item.key === active.key || item.id === active.id);
    const card = document.createElement("div");
    card.className = "studio-queue-card" + (isCurrent ? " active" : "");

    const thumbWrap = document.createElement("div");
    thumbWrap.className = "studio-thumb-wrap";
    const img = document.createElement("img");
    attachImageWithFallback(img, item.poster, item.posterFallback);
    img.alt = item.title || "";
    thumbWrap.append(img);
    if (item.durationSec > 0) {
      const dur = document.createElement("span");
      dur.className = "studio-thumb-dur";
      dur.textContent = formatTimestamp(item.durationSec);
      thumbWrap.append(dur);
    }
    if (item.durationSec > 0 && item.lastPositionSec > 0) {
      const prog = document.createElement("div");
      prog.className = "studio-thumb-progress";
      const bar = document.createElement("span");
      bar.style.width = `${Math.min(100, Math.round((item.lastPositionSec / item.durationSec) * 100))}%`;
      prog.append(bar);
      thumbWrap.append(prog);
    }
    thumbWrap.addEventListener("click", () => selectAndPlayItem(item));

    const info = document.createElement("div");
    info.className = "studio-q-info";
    const title = document.createElement("div");
    title.className = "studio-q-title";
    title.textContent = item.title;
    const meta = document.createElement("div");
    meta.className = "studio-q-meta";
    const resumeInfo = item.lastPositionSec > 0 ? ` · ${formatTimestamp(item.lastPositionSec)}` : "";
    meta.textContent = `${getPlatformName(item.sourceId || item.platform)} · ${item.creator}${resumeInfo}`;
    info.append(title, meta);
    info.addEventListener("click", () => selectAndPlayItem(item));

    const tools = document.createElement("div");
    tools.className = "studio-q-card-tools";
    if (isPlaylist && activePlaylistId) {
      if (idx > 0) {
        const up = document.createElement("button");
        up.type = "button";
        up.className = "studio-pl-mini-btn";
        up.title = "Move up";
        up.setAttribute("aria-label", `Move ${item.title} up`);
        up.textContent = "↑";
        up.addEventListener("click", async (ev) => {
          ev.stopPropagation();
          const res = await send("social:playlistReorder", { playlistId: activePlaylistId, mediaKey: item.key, toIndex: idx - 1 });
          syncStorePayload(res);
          renderQueue();
        });
        tools.append(up);
      }
      if (idx + 1 < list.length) {
        const dn = document.createElement("button");
        dn.type = "button";
        dn.className = "studio-pl-mini-btn";
        dn.title = "Move down";
        dn.setAttribute("aria-label", `Move ${item.title} down`);
        dn.textContent = "↓";
        dn.addEventListener("click", async (ev) => {
          ev.stopPropagation();
          const res = await send("social:playlistReorder", { playlistId: activePlaylistId, mediaKey: item.key, toIndex: idx + 1 });
          syncStorePayload(res);
          renderQueue();
        });
        tools.append(dn);
      }
    } else if (isHistory) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "studio-pl-mini-btn";
      del.setAttribute("aria-label", `Remove ${item.title} from history`);
      del.replaceChildren(icon("close", 12));
      del.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const res = await send("social:historyDelete", { mediaKey: item.key });
        syncStorePayload(res);
        renderNav();
        renderQueue();
      });
      tools.append(del);
    }

    card.append(thumbWrap, info, tools);
    queueListEl.append(card);
  });
}

function applyTheaterUI() {
  shellEl.classList.toggle("theater", state.theater);
  btnTheater.replaceChildren(icon("maximize", 14), document.createTextNode(state.theater ? t("exitTheater") : t("theaterMode")));
}

async function flushProgress(ended = false) {
  const item = getActiveItem();
  if (!item || !state.playbackStarted) return;
  const ct = Number(playerEl?.currentTime ?? state.currentTime ?? 0);
  const dur = Number(playerEl?.duration ?? item.durationSec ?? 0);
  state.lastProgressSentAt = Date.now();
  try {
    const res = await send("social:historyProgress", {
      item,
      positionSec: ct,
      durationSec: dur,
      playbackStarted: true,
      ended,
    });
    if (res?.history) {
      state.history = res.history;
      renderNav();
    }
  } catch {
    // ignore background sleep
  }
}

if (playerEl) {
  playerEl.addEventListener("can-play", () => {
    const item = getActiveItem();
    const resumeSec = Number(item?.lastPositionSec || 0);
    if (state.settings?.playerRememberPosition !== false && resumeSec >= 3) {
      try {
        playerEl.currentTime = resumeSec;
        toast(t("resumeNotice", { time: formatTimestamp(resumeSec) }));
      } catch {
        // ignore seek error
      }
    }
  });

  playerEl.addEventListener("playing", () => {
    if (!state.playbackStarted) {
      state.playbackStarted = true;
      flushProgress(false);
    }
  });

  playerEl.addEventListener("time-update", (ev) => {
    const ct = ev?.detail?.currentTime ?? playerEl.currentTime ?? 0;
    state.currentTime = ct;
    liveClockEl.textContent = formatTimestamp(ct);
    if (!state.playbackStarted && ct >= 1.5 && !playerEl.paused) {
      state.playbackStarted = true;
    }
    if (state.playbackStarted && Date.now() - state.lastProgressSentAt >= 5000) {
      flushProgress(false);
    }
  });

  playerEl.addEventListener("pause", () => {
    if (state.playbackStarted) flushProgress(false);
  });

  playerEl.addEventListener("ended", () => {
    if (state.playbackStarted) flushProgress(true);
    if (!state.settings?.playerAutoplayNext) return;
    const list = getFilteredQueueList();
    const active = getActiveItem();
    const idx = list.findIndex((i) => active && (i.key === active.key || i.id === active.id));
    if (idx >= 0 && idx + 1 < list.length) {
      selectAndPlayItem(list[idx + 1]);
    }
  });

  playerEl.addEventListener("error", async () => {
    const item = getActiveItem();
    if (!item) return;
    const key = item.key || item.id;
    if (state.retriedStreamForId !== key && /^https?:\/\//i.test(item.sourceUrl || "")) {
      state.retriedStreamForId = key;
      await selectAndPlayItem(item, { forceResolve: true });
      return;
    }
    showEmbedFallback(item, "Direct stream playback failed in browser; switched to fallback.");
  });
}

async function executeHeaderSearchOrLoad(rawInput) {
  const input = String(rawInput || "").trim();
  if (!input) return;

  const classified = classifySearchInput(input);
  if (classified.kind === "url") {
    try {
      const res = await send("social:addUrl", { url: classified.url });
      if (res?.item) {
        syncStorePayload(res);
        urlInput.value = "";
        state.search.active = false;
        renderSearchResults();
        renderNav();
        await selectAndPlayItem(res.item);
        toast(t("savedToast"));
      }
    } catch {
      toast(t("invalidUrl"));
    }
    return;
  }

  // Unified text search across enabled sources
  if (state.search.abortCtrl) state.search.abortCtrl.abort();
  state.search.abortCtrl = new AbortController();
  const seq = ++state.search.seq;
  state.search.active = true;
  state.search.loading = true;
  state.search.query = input;
  state.search.sourceFilter = "all";
  state.search.sourceErrors = [];
  renderSearchResults();

  try {
    const res = await send("social:search", {
      query: input,
      sourceFilter: state.search.sourceFilter,
      sortBy: state.search.sortBy,
    });
    if (seq !== state.search.seq) return;
    state.search.loading = false;
    state.search.items = Array.isArray(res?.items) ? res.items : [];
    state.search.sourceErrors = Array.isArray(res?.sourceErrors) ? res.sourceErrors : [];
    renderSearchResults();
  } catch (err) {
    if (seq !== state.search.seq) return;
    state.search.loading = false;
    state.search.sourceErrors = [{ sourceId: "search", name: "Search", message: err?.message || "Search failed" }];
    renderSearchResults();
  }
}

let headerSearchTimer = null;
urlInput.addEventListener("input", () => {
  const val = urlInput.value.trim();
  const classified = classifySearchInput(val);
  searchModeBadge.textContent = classified.kind === "url" ? "URL" : "SEARCH";

  clearTimeout(headerSearchTimer);
  if (classified.kind === "query" && val.length >= 2) {
    headerSearchTimer = setTimeout(() => {
      executeHeaderSearchOrLoad(val);
    }, 340);
  }
});

urlForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearTimeout(headerSearchTimer);
  await executeHeaderSearchOrLoad(urlInput.value);
});

searchSortSelect.addEventListener("change", () => {
  state.search.sortBy = searchSortSelect.value;
  renderSearchResults();
});

btnClearSearch.addEventListener("click", () => {
  state.search.active = false;
  state.search.items = [];
  state.search.sourceErrors = [];
  renderSearchResults();
});

btnPrivateMode.addEventListener("click", async () => {
  const next = !(state.settings?.privatePlayback !== false);
  state.settings = await send("settings:set", { privatePlayback: next });
  renderNav();
  toast(next ? t("privateModeOn") : t("privateModeOff"));
});

btnTheater.addEventListener("click", () => {
  state.theater = !state.theater;
  applyTheaterUI();
});

btnOpenSettings.addEventListener("click", () => {
  browser.runtime.openOptionsPage();
});

btnFocusPill.addEventListener("click", async () => {
  const next = !(state.settings?.focusEnabled !== false);
  state.settings = await send("settings:set", { focusEnabled: next });
  renderNav();
});

profileSelect.addEventListener("change", async () => {
  const res = await send("social:switchUser", { userId: profileSelect.value });
  syncStorePayload(res);
  state.collection = "all";
  renderNav();
  const first = state.items[0] || null;
  if (first) await selectAndPlayItem(first);
  else renderQueue();
});

profileForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = profileNameInput.value.trim();
  if (!name) return;
  const res = await send("social:createUser", { name });
  syncStorePayload(res);
  profileNameInput.value = "";
  state.collection = "all";
  renderNav();
  renderQueue();
  toast(name);
});

playlistCreateForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = playlistNameInput.value.trim();
  if (!name) return;
  const res = await send("social:playlistSave", { name });
  syncStorePayload(res);
  playlistNameInput.value = "";
  if (res?.playlist?.id) state.collection = `playlist:${res.playlist.id}`;
  renderNav();
  renderQueue();
  renderPlaylistPopover();
});

btnPlaylistPicker.addEventListener("click", (e) => {
  e.stopPropagation();
  renderPlaylistPopover();
  const open = playlistPopover.classList.toggle("hidden") === false;
  btnPlaylistPicker.setAttribute("aria-expanded", String(open));
});

document.addEventListener("click", (e) => {
  if (!playlistPopover.contains(e.target) && e.target !== btnPlaylistPicker) {
    playlistPopover.classList.add("hidden");
    btnPlaylistPicker.setAttribute("aria-expanded", "false");
  }
});

btnRetryStream.addEventListener("click", async () => {
  const item = getActiveItem();
  if (!item) return;
  await selectAndPlayItem(item, { forceResolve: true });
});

btnFav.addEventListener("click", async () => {
  const item = getActiveItem();
  if (!item) return;
  const res = await send("social:toggleFavorite", { item, key: item.key, id: item.id });
  syncStorePayload(res);
  renderNav();
  renderActiveMetadata();
  renderQueue();
});

btnWl.addEventListener("click", async () => {
  const item = getActiveItem();
  if (!item) return;
  const res = await send("social:toggleWatchLater", { item, key: item.key, id: item.id });
  syncStorePayload(res);
  renderNav();
  renderActiveMetadata();
  renderQueue();
});

btnCopyUrl.addEventListener("click", async () => {
  const item = getActiveItem();
  if (!item) return;
  try {
    await navigator.clipboard.writeText(item.sourceUrl || item.src);
  } catch {
    // clipboard may be restricted in iframe
  }
  toast(t("urlCopied"));
});

btnRemove.addEventListener("click", async () => {
  const item = getActiveItem();
  if (!item) return;
  const res = await send("social:removeItem", { id: item.id, key: item.key });
  syncStorePayload(res);
  state.activeItem = state.items[0] || null;
  renderNav();
  if (state.activeItem) await selectAndPlayItem(state.activeItem);
  else {
    renderActiveMetadata();
    renderBookmarks();
    renderQueue();
    refreshSuggestions(null);
  }
});

btnClearHistory.addEventListener("click", async () => {
  const res = await send("social:historyClear");
  syncStorePayload(res);
  renderNav();
  renderQueue();
});

bmForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const item = getActiveItem();
  if (!item) return;
  const sec = Math.floor(Number(playerEl?.currentTime ?? state.currentTime) || 0);
  const label = bmLabelInput.value.trim() || `${t("bookmarkTime")} ${formatTimestamp(sec)}`;
  const res = await send("social:addBookmark", { id: item.id, key: item.key, time: sec, label });
  syncStorePayload(res);
  bmLabelInput.value = "";
  renderBookmarks();
});

let notesTimer = null;
notesArea.addEventListener("input", () => {
  const item = getActiveItem();
  if (!item) return;
  clearTimeout(notesTimer);
  notesTimer = setTimeout(async () => {
    const res = await send("social:updateItem", { id: item.id, key: item.key, patch: { notes: notesArea.value } });
    syncStorePayload(res);
    notesStatusEl.textContent = "Saved";
  }, 260);
});

queueSearch.addEventListener("input", () => {
  state.query = queueSearch.value;
  renderQueue();
});

if (btnRefreshSuggestions) {
  btnRefreshSuggestions.addEventListener("click", () => refreshSuggestions(getActiveItem()));
}

async function boot() {
  const data = await send("social:library");
  syncStorePayload(data);
  state.theater = Boolean(state.settings?.playerTheaterDefault);

  i18n.setLang(state.settings?.lang || "en");
  i18n.applyDocument();
  for (const elNode of document.querySelectorAll("[data-i18n]")) {
    const k = elNode.getAttribute("data-i18n");
    if (k) elNode.textContent = t(k);
  }
  for (const elNode of document.querySelectorAll("[data-i18n-placeholder]")) {
    const k = elNode.getAttribute("data-i18n-placeholder");
    if (k) elNode.setAttribute("placeholder", t(k));
  }
  applyTheme(state.settings?.theme || "system", { surface: "options" });

  applyTheaterUI();
  renderNav();

  // Check if Studio was launched via Smart Link Interception (`?url=...` or `?q=...`)
  const params = new URLSearchParams(location.search);
  const incomingUrl = params.get("url");
  const incomingQuery = params.get("q");
  if (incomingUrl) {
    urlInput.value = incomingUrl;
    await executeHeaderSearchOrLoad(incomingUrl);
  } else if (incomingQuery) {
    urlInput.value = incomingQuery;
    await executeHeaderSearchOrLoad(incomingQuery);
  } else if (state.items.length > 0) {
    await selectAndPlayItem(state.items[0]);
  } else {
    renderActiveMetadata();
    renderBookmarks();
    renderQueue();
    refreshSuggestions(null);
  }
}

boot();
