/**
 * J Social Studio — Redesigned Vidstack Media Workspace controller.
 * Loads vendored Vidstack Web Components locally (zero external CDN scripts),
 * syncs live with Firefox Theme & Dark/Light mode, and drives the Watch Queue,
 * Timestamp Bookmarks, URL ingestion, Theater Mode, and persistent Notes.
 */

import "../vendor/vidstack/vidstack.js";
import { createI18n } from "../shared/i18n.js";
import { send, applyTheme, toast, icon } from "../shared/ui.js";
import { STRINGS } from "../strings.js";
import { PLATFORMS, formatTimestamp } from "../modules/social.js";

const i18n = createI18n(STRINGS, "en");
const { t } = i18n;

const state = {
  items: [],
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

function getActiveItem() {
  return state.items.find((i) => i.id === state.activeId) || state.items[0] || null;
}

function getPlatformName(id) {
  return PLATFORMS.find((p) => p.id === id)?.name || "Direct Media";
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

  // Bind source, title, poster, and user preferences to Vidstack <media-player>
  playerEl.setAttribute("title", item.title || "J Social Media");
  if (posterEl && item.poster) {
    posterEl.setAttribute("src", item.poster);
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

  renderActiveMetadata();
  renderBookmarks();
  renderQueue();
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
  const usedPlatforms = ["all", "direct", "youtube", "vimeo", "x", "instagram"];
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
      if (playerEl) {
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
    img.src = item.poster;
    img.alt = "";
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

// Vidstack player events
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

// Form & Action handlers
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
  }
}

boot();
