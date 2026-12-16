/**
 * J Social Studio — Redesigned Vidstack Media Workspace controller.
 * Supports YouTube, Vimeo, Direct MP4/WebM/HLS, and Iranian platforms
 * (Aparat, Namasha, iFilo, CafeVido, Tamasha, Varzesh3 Video) with high-res
 * thumbnails, offline-safe poster fallbacks, and title-driven cross-site suggestions.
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

const i18n = createI18n(STRINGS, "en");
const { t } = i18n;

const state = {
  items: [],
  suggestions: [],
  settings: null,
  activeId: null,
  collection: "all",
  platform: "all",
  query: "",
  theater: false,
  currentTime: 0,
};

const shellEl = document.getElementById("studio-root");
const playerEl = document.getElementById("vidstack-player");
const embedEl = document.getElementById("embed-frame");
const posterEl = document.getElementById("vidstack-poster");
const urlForm = document.getElementById("url-form");
const urlInput = document.getElementById("url-input");
const btnTheater = document.getElementById("btn-theater");
const btnOpenSettings = document.getElementById("btn-open-settings");
const collectionNav = document.getElementById("collection-nav");
const platformNav = document.getElementById("platform-nav");
const btnFocusPill = document.getElementById("btn-focus-pill");
const mediaTitleEl = document.getElementById("media-title");
const mediaSubEl = document.getElementById("media-subtitle");
const btnFav = document.getElementById("btn-fav");
const btnWl = document.getElementById("btn-wl");
const btnCopyUrl = document.getElementById("btn-copy-url");
const btnRemove = document.getElementById("btn-remove");
const liveClockEl = document.getElementById("live-clock");
const bmForm = document.getElementById("bookmark-form");
const bmLabelInput = document.getElementById("bm-label");
const bmListEl = document.getElementById("bookmark-list");
const notesArea = document.getElementById("notes-area");
const notesStatusEl = document.getElementById("notes-status");
const queueSearch = document.getElementById("queue-search");
const queueListEl = document.getElementById("queue-list");
const queueCountEl = document.getElementById("queue-count");
const suggestionsGridEl = document.getElementById("suggestions-grid");
const suggestionsQueryEl = document.getElementById("suggestions-query");
const btnRefreshSuggestions = document.getElementById("btn-refresh-suggestions");

function getActiveItem() {
  return state.items.find((i) => i.id === state.activeId) || state.items[0] || null;
}

function getPlatformName(id) {
  return PLATFORMS.find((p) => p.id === id)?.name || "Direct Media";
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

function isDirectVidstackSource(item) {
  if (!item) return true;
  const src = String(item.src || "");
  if (src.startsWith("youtube/") || src.startsWith("vimeo/")) return true;
  if (/\.(mp4|webm|m3u8|mpd|ogg)(\?|$)/i.test(src)) return true;
  if (!item.embedUrl) return true;
  return false;
}

function filteredItems() {
  const q = state.query.trim().toLowerCase();
  return state.items.filter((item) => {
    if (state.collection === "watchLater" && !item.watchLater) return false;
    if (state.collection === "favorites" && !item.favorite) return false;
    if (state.platform !== "all" && item.platform !== state.platform) return false;
    if (q) {
      const hay = `${item.title} ${item.creator} ${item.platform} ${item.notes || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function loadItemIntoVidstack(item) {
  if (!item || !playerEl) return;
  state.activeId = item.id;
  state.currentTime = 0;

  const useVidstack = isDirectVidstackSource(item);
  if (useVidstack) {
    if (embedEl) {
      embedEl.classList.add("hidden");
      embedEl.src = "about:blank";
    }
    playerEl.classList.remove("hidden");
    playerEl.setAttribute("title", item.title || "J Social Media");
    const chosenPoster = item.poster || item.posterFallback || "";
    if (posterEl && chosenPoster) {
      posterEl.setAttribute("src", chosenPoster);
      posterEl.setAttribute("alt", item.title || "");
    }
    try {
      playerEl.src = item.src;
      if (state.settings) {
        playerEl.volume = Math.max(0, Math.min(1, Number(state.settings.playerDefaultVolume ?? 0.85)));
        playerEl.playbackRate = Number(state.settings.playerDefaultSpeed ?? 1);
      }
    } catch {
      playerEl.setAttribute("src", item.src);
    }
  } else {
    try {
      if (typeof playerEl.pause === "function") playerEl.pause();
    } catch {
      // ignore
    }
    playerEl.classList.add("hidden");
    if (embedEl) {
      embedEl.classList.remove("hidden");
      embedEl.src = item.embedUrl;
      embedEl.title = item.title || getPlatformName(item.platform);
    }
  }

  renderActiveMetadata();
  renderBookmarks();
  renderQueue();
  refreshSuggestions(item);
}

async function refreshSuggestions(item) {
  const active = item || getActiveItem();
  if (suggestionsQueryEl) {
    suggestionsQueryEl.textContent = active?.title
      ? t("suggestionsFor", { title: active.title })
      : "";
  }
  // Immediate deterministic local cross-site suggestions first
  state.suggestions = computeRelatedSuggestions(active, state.items, [], 8);
  renderSuggestions();

  try {
    const res = await send("social:suggestions", {
      id: active?.id,
      title: active?.title || "",
      platform: active?.platform || "",
    });
    if (Array.isArray(res?.suggestions) && res.suggestions.length) {
      state.suggestions = res.suggestions;
      renderSuggestions();
    }
  } catch {
    // Keep local cross-site suggestions offline cleanly
  }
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
    const card = document.createElement("article");
    card.className = "studio-suggestion-card";

    const thumbBox = document.createElement("div");
    thumbBox.className = "studio-sug-thumb";
    const img = document.createElement("img");
    attachImageWithFallback(img, sug.poster, sug.posterFallback);
    img.alt = sug.title || "";
    thumbBox.append(img);

    const badge = document.createElement("span");
    badge.className = "studio-sug-platform";
    badge.textContent = getPlatformName(sug.platform);
    thumbBox.append(badge);

    if (sug.durationSec > 0) {
      const dur = document.createElement("span");
      dur.className = "studio-thumb-dur";
      dur.textContent = formatTimestamp(sug.durationSec);
      thumbBox.append(dur);
    }

    const body = document.createElement("div");
    body.className = "studio-sug-body";
    const titleEl = document.createElement("div");
    titleEl.className = "studio-sug-title";
    titleEl.title = sug.title;
    titleEl.textContent = sug.title;
    const creatorEl = document.createElement("div");
    creatorEl.className = "studio-sug-meta";
    creatorEl.textContent = sug.creator || getPlatformName(sug.platform);

    const actions = document.createElement("div");
    actions.className = "studio-sug-actions";

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "btn btn-sm btn-accent";
    playBtn.textContent = t("playNow");
    playBtn.addEventListener("click", async () => {
      const existing = state.items.find((x) => x.sourceUrl === sug.sourceUrl || x.id === sug.id);
      if (existing) {
        loadItemIntoVidstack(existing);
        return;
      }
      const res = await send("social:addUrl", {
        url: sug.sourceUrl || sug.src,
        title: sug.title,
        extra: {
          poster: sug.poster,
          embedUrl: sug.embedUrl,
          creator: sug.creator,
          durationSec: sug.durationSec,
          streamUrl: sug.src !== sug.sourceUrl ? sug.src : "",
        },
      });
      if (res?.item) {
        state.items = res.items || state.items;
        renderNav();
        loadItemIntoVidstack(res.item);
      }
    });

    const queueBtn = document.createElement("button");
    queueBtn.type = "button";
    queueBtn.className = "btn btn-sm btn-outline";
    queueBtn.textContent = t("addToQueue");
    queueBtn.addEventListener("click", async () => {
      const res = await send("social:addUrl", {
        url: sug.sourceUrl || sug.src,
        title: sug.title,
        extra: {
          poster: sug.poster,
          embedUrl: sug.embedUrl,
          creator: sug.creator,
          durationSec: sug.durationSec,
          streamUrl: sug.src !== sug.sourceUrl ? sug.src : "",
        },
      });
      if (res?.items) {
        state.items = res.items;
        renderNav();
        renderQueue();
        toast(t("savedToast"));
      }
    });

    actions.append(playBtn, queueBtn);
    body.append(titleEl, creatorEl, actions);
    card.append(thumbBox, body);
    suggestionsGridEl.append(card);
  }
}

function renderNav() {
  collectionNav.replaceChildren();
  const collections = [
    { id: "all", label: t("allMedia"), count: state.items.length },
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

  platformNav.replaceChildren();
  const usedPlatforms = [
    "all",
    "aparat",
    "namasha",
    "ifilo",
    "cafevideo",
    "tamasha",
    "varzesh3video",
    "youtube",
    "vimeo",
    "direct",
    "x",
    "instagram",
  ];
  for (const pid of usedPlatforms) {
    const count = pid === "all" ? state.items.length : state.items.filter((i) => i.platform === pid).length;
    if (pid !== "all" && count === 0) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "studio-nav-btn" + (state.platform === pid ? " active" : "");
    const nameSpan = document.createElement("span");
    nameSpan.textContent = pid === "all" ? t("allPlatforms") : getPlatformName(pid);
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
  const parts = [getPlatformName(item.platform), item.creator];
  if (item.durationSec > 0) parts.push(formatTimestamp(item.durationSec));
  const spd = Number(state.settings?.playerDefaultSpeed || 1);
  if (spd !== 1) parts.push(`${spd}x`);
  mediaSubEl.textContent = parts.filter(Boolean).join(" · ");

  btnFav.replaceChildren(icon(item.favorite ? "starFilled" : "star", 14), document.createTextNode(t("favorites")));
  btnFav.classList.toggle("is-active", !!item.favorite);

  btnWl.replaceChildren(icon(item.watchLater ? "check" : "plus", 14), document.createTextNode(t("watchLater")));
  btnWl.classList.toggle("is-active", !!item.watchLater);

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
      const res = await send("social:removeBookmark", { id: item.id, bookmarkId: bm.id });
      if (res?.items) {
        state.items = res.items;
        renderBookmarks();
      }
    });

    row.append(jumpBtn, delBtn);
    bmListEl.append(row);
  }
}

function renderQueue() {
  const list = filteredItems();
  queueCountEl.textContent = String(list.length);
  queueListEl.replaceChildren();

  if (!list.length) {
    const p = document.createElement("p");
    p.className = "studio-empty";
    p.textContent = t("emptyQueue");
    queueListEl.append(p);
    return;
  }

  for (const item of list) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "studio-queue-card" + (item.id === state.activeId ? " active" : "");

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

    const info = document.createElement("div");
    info.className = "studio-q-info";
    const title = document.createElement("div");
    title.className = "studio-q-title";
    title.textContent = item.title;
    const meta = document.createElement("div");
    meta.className = "studio-q-meta";
    meta.textContent = `${getPlatformName(item.platform)} · ${item.creator}`;
    info.append(title, meta);

    card.append(thumbWrap, info);
    card.addEventListener("click", () => loadItemIntoVidstack(item));
    queueListEl.append(card);
  }
}

function applyTheaterUI() {
  shellEl.classList.toggle("theater", state.theater);
  btnTheater.replaceChildren(icon("maximize", 14), document.createTextNode(state.theater ? t("exitTheater") : t("theaterMode")));
}

if (playerEl) {
  playerEl.addEventListener("time-update", (ev) => {
    const ct = ev?.detail?.currentTime ?? playerEl.currentTime ?? 0;
    state.currentTime = ct;
    liveClockEl.textContent = formatTimestamp(ct);
  });

  playerEl.addEventListener("ended", () => {
    if (!state.settings?.playerAutoplayNext) return;
    const list = filteredItems();
    const idx = list.findIndex((i) => i.id === state.activeId);
    if (idx >= 0 && idx + 1 < list.length) {
      loadItemIntoVidstack(list[idx + 1]);
    }
  });
}

urlForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const raw = urlInput.value.trim();
  if (!raw) return;
  try {
    const res = await send("social:addUrl", { url: raw });
    if (res?.item) {
      state.items = res.items || state.items;
      urlInput.value = "";
      renderNav();
      loadItemIntoVidstack(res.item);
      toast(t("savedToast"));
    }
  } catch {
    toast(t("invalidUrl"));
  }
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

btnFav.addEventListener("click", async () => {
  const item = getActiveItem();
  if (!item) return;
  const res = await send("social:updateItem", { id: item.id, patch: { favorite: !item.favorite } });
  if (res?.items) {
    state.items = res.items;
    renderNav();
    renderActiveMetadata();
    renderQueue();
  }
});

btnWl.addEventListener("click", async () => {
  const item = getActiveItem();
  if (!item) return;
  const res = await send("social:updateItem", { id: item.id, patch: { watchLater: !item.watchLater } });
  if (res?.items) {
    state.items = res.items;
    renderNav();
    renderActiveMetadata();
    renderQueue();
  }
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
  const res = await send("social:removeItem", { id: item.id });
  if (res?.items) {
    state.items = res.items;
    state.activeId = state.items[0]?.id || null;
    renderNav();
    if (state.items[0]) loadItemIntoVidstack(state.items[0]);
    else {
      renderActiveMetadata();
      renderBookmarks();
      renderQueue();
      refreshSuggestions(null);
    }
  }
});

bmForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const item = getActiveItem();
  if (!item) return;
  const sec = Math.floor(Number(playerEl?.currentTime ?? state.currentTime) || 0);
  const label = bmLabelInput.value.trim() || `${t("bookmarkTime")} ${formatTimestamp(sec)}`;
  const res = await send("social:addBookmark", { id: item.id, time: sec, label });
  if (res?.items) {
    state.items = res.items;
    bmLabelInput.value = "";
    renderBookmarks();
  }
});

let notesTimer = null;
notesArea.addEventListener("input", () => {
  const item = getActiveItem();
  if (!item) return;
  clearTimeout(notesTimer);
  notesTimer = setTimeout(async () => {
    const res = await send("social:updateItem", { id: item.id, patch: { notes: notesArea.value } });
    if (res?.items) {
      state.items = res.items;
      notesStatusEl.textContent = "Saved";
    }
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
  state.settings = data.settings || {};
  state.items = Array.isArray(data.items) ? data.items : [];
  state.theater = Boolean(state.settings.playerTheaterDefault);

  i18n.setLang(state.settings.lang || "en");
  i18n.applyDocument();
  for (const elNode of document.querySelectorAll("[data-i18n]")) {
    const k = elNode.getAttribute("data-i18n");
    if (k) elNode.textContent = t(k);
  }
  for (const elNode of document.querySelectorAll("[data-i18n-placeholder]")) {
    const k = elNode.getAttribute("data-i18n-placeholder");
    if (k) elNode.setAttribute("placeholder", t(k));
  }
  applyTheme(state.settings.theme || "system", { surface: "options" });

  applyTheaterUI();
  renderNav();
  if (state.items.length > 0) {
    loadItemIntoVidstack(state.items[0]);
  } else {
    renderActiveMetadata();
    renderBookmarks();
    renderQueue();
    refreshSuggestions(null);
  }
}

boot();
