/**
 * J Social Player — watch page controller (also the home page: watch.html
 * without id renders the aggregated home feed).
 */
import {
  bootView, paintHeaderStrings, t, toast, el, i18n,
  viewsText, likesText, countText, dateText, durationBadge, relatedCard,
  errorState, emptyState, loadingState, sanitizeHTML, originalURL,
  sourceName, sourceBadge, watchHref, homeCard, homeSkeletonSection,
} from "./view.js";
import { send } from "../shared/ui.js";
import { createPlayer } from "./player.js";

const content = document.getElementById("content");
let current = null; // {src, id, t}
let libState = { favorites: [], playlists: [] };
let playerInstance = null;
let progressTimer = null;

async function start() {
  await bootView();
  paintHeaderStrings();
  const params = new URLSearchParams(location.search);
  current = {
    src: (params.get("src") || "").toLowerCase(),
    id: params.get("id") || "",
    t: Number(params.get("t")) > 0 ? Number(params.get("t")) : undefined,
  };
  await loadLibrary();
  if (!current.id) {
    renderHome();
    return;
  }
  load();
}

async function loadLibrary() {
  try {
    libState = await send("social:lib");
  } catch {
    libState = { favorites: [], playlists: [] };
  }
}

/* ============================================================== watch mode */

function load() {
  content.replaceChildren(loadingState());
  send("social:page", { src: current.src, id: current.id, t: current.t })
    .then(render)
    .catch((err) => {
      content.replaceChildren(errorState({ code: err.code || "network", onRetry: load }));
    });
}

function render(payload) {
  const v = payload.video;
  document.title = `${v.title || "J Social Player"} — J Social Player`;
  recordWatch(payload);

  /* player: own Shaka player when streams are available, embed otherwise */
  const playerBox = el("div", { class: "vp-player" });
  mountPlayer(playerBox, payload);

  /* meta row: LIVE · views · date · duration · genre · comments */
  const bits = [];
  const push = (node) => bits.length ? bits.push(el("span", { class: "vp-dot" }), node) : bits.push(node);
  if (v.live) push(el("b", { style: { color: "#cc0000" } }, t("watch.live")));
  if (v.views) push(el("span", {}, viewsText(v.views)));
  const dtx = dateText(v);
  if (dtx) push(el("span", {}, dtx));
  if (v.durationText && !v.live) push(el("span", {}, durationBadge(v)));
  if (v.genre) push(el("span", {}, v.genre));
  if (Number(v.comments) > 0) push(el("span", {}, t("watch.comments", { n: i18n.num(String(v.comments)) })));

  const meta = el("div", { class: "vp-sub" }, ...bits);

  /* provenance chips */
  const viaData = { api: t("watch.viaApi"), html: t("watch.viaHtml"), legacy: t("watch.viaLegacy"), piped: t("watch.viaPiped") }[payload.via] || "";
  const hero = el("div", { class: "vp-sub" },
    sourceBadge(payload.src),
    payload.src === "aparat"
      ? el("span", { class: "vp-chip" }, t("watch.instanceOfAparat"))
      : el("span", { class: "vp-chip" }, t("watch.instanceOf", { origin: String(payload.origin || "").replace(/^https?:\/\//, "") })),
    viaData ? el("span", { class: "vp-chip ok" }, viaData) : null,
    payload.cached ? el("span", { class: "vp-chip" }, t("watch.cached")) : null,
  );

  /* actions: like · save (favorite) · playlist · share · original */
  const shareURL = originalURL(payload);
  const actions = el("div", { class: "vp-actions" });
  if (v.likes) {
    actions.append(el("button", { class: "vp-pill", type: "button", title: t("watch.likes", { n: "" }).trim() },
      el("span", { "aria-hidden": "true" }, "👍"),
      el("span", { class: "vp-count" }, countText(v.likes)),
    ));
  }

  const favItem = { src: payload.src, id: payload.id, title: v.title, poster: v.poster, duration: v.duration, author: v.author };
  const isFav = libState.favorites?.some((f) => f.src === payload.src && f.id === payload.id);
  const favBtn = el("button", {
    class: `vp-pill ${isFav ? "accent" : ""}`,
    type: "button",
    onclick: async () => {
      try {
        const { added } = await send("social:favToggle", { item: favItem });
        favBtn.classList.toggle("accent", added);
        favBtn.querySelector(".vp-fav-label").textContent = added ? t("watch.saved") : t("watch.save");
        toast(added ? t("watch.savedToast") : t("watch.removedToast"), "success");
        await loadLibrary();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  },
    el("span", { class: "vp-fav-icon", "aria-hidden": "true" }, isFav ? "♥" : "♡"),
    el("span", { class: "vp-fav-label" }, isFav ? t("watch.saved") : t("watch.save")),
  );
  actions.append(favBtn);

  const plBtn = el("button", { class: "vp-pill", type: "button" },
    el("span", { "aria-hidden": "true" }, "＋"),
    el("span", {}, t("watch.addToPlaylist")),
  );
  plBtn.addEventListener("click", () => openPlaylistDialog(favItem));
  actions.append(plBtn);

  actions.append(
    el("button", {
      class: "vp-pill",
      type: "button",
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(shareURL);
          toast(t("watch.shared"), "success");
        } catch {
          toast(shareURL, "info");
        }
      },
    }, el("span", { "aria-hidden": "true" }, "↗"), el("span", {}, t("watch.share"))),
    el("a", { class: "vp-pill", href: shareURL, target: "_blank", rel: "noopener", title: t("watch.openOriginalHint") },
      el("span", { "aria-hidden": "true" }, "⧉"), el("span", {}, t("watch.openOriginal"))),
  );

  /* channel */
  const authorURL = v.author?.url || "";
  const channel = el("div", { class: "vp-channel" },
    v.author?.avatar
      ? el("img", { class: "vp-avatar", src: v.author.avatar, alt: "" })
      : el("span", { class: "vp-avatar" }),
    el("div", { class: "vp-channel-text" },
      el("div", { class: "vp-channel-name" },
        authorURL
          ? el("a", { href: authorURL, target: "_blank", rel: "noopener" }, v.author?.name || "")
          : el("span", {}, v.author?.name || ""),
        v.official ? el("span", { class: "vp-official", title: t("watch.official") }, "✓") : null,
      ),
      el("div", { class: "vp-channel-subs" },
        [v.author?.subs, v.author?.handle ? `@${v.author.handle}` : ""].filter(Boolean).join(" · "),
      ),
    ),
    el("div", { class: "vp-grow" }),
    sourceBadge(payload.src),
  );

  /* description */
  const descBody = el("div", { class: "vp-desc-body" });
  const html = String(v.descriptionHtml || "");
  if (payload.src === "aparat" || !/<[a-z][\s\S]*>/i.test(html)) {
    descBody.textContent = html || String(v.description || "");
  } else {
    descBody.innerHTML = sanitizeHTML(html);
  }

  const tags = (v.tags || []).slice(0, 18).map((x) => String(x || "").trim()).filter(Boolean);
  const desc = el("div", { class: "vp-desc clamped" },
    el("div", { class: "vp-desc-top" }, [viewsText(v.views), dateText(v)].filter(Boolean).join(" · ")),
    descBody,
    tags.length
      ? el("div", { class: "vp-tags" },
          ...tags.map((tag) => el("a", { class: "vp-tag", href: `search.html?q=${encodeURIComponent(tag)}` }, tag)),
        )
      : null,
    el("button", {
      class: "vp-desc-toggle",
      type: "button",
      onclick: (event) => {
        const box = event.currentTarget.closest(".vp-desc");
        const clamped = box.classList.toggle("clamped");
        event.currentTarget.textContent = clamped ? t("watch.showMore") : t("watch.showLess");
      },
    }, t("watch.showMore")),
  );

  /* related: the source's own list + a cross-source section */
  const related = payload.related || [];
  const aside = el("aside", { class: "vp-aside" },
    el("h2", { class: "vp-aside-title" }, t("watch.similar")),
    related.length
      ? el("div", { class: "vp-rel-list" }, ...related.map((card) => relatedCard({ ...card, src: card.src || payload.src }, payload.src)))
      : el("div", { class: "vp-state-text" }, t("watch.similarNone")),
    el("h2", { class: "vp-aside-title vp-aside-more-title" }, t("watch.moreFromSources")),
    el("div", { class: "vp-rel-list", id: "related-more" },
      el("div", { class: "vp-skel", style: { height: "84px" } }),
      el("div", { class: "vp-skel", style: { height: "84px" } }),
      el("div", { class: "vp-skel", style: { height: "84px" } }),
    ),
  );

  const main = el("div", {},
    playerBox,
    el("h1", { class: "vp-title" }, v.title || ""),
    meta,
    hero,
    actions,
    channel,
    desc,
  );

  content.replaceChildren(el("div", { class: "vp-watch" }, main, aside));
  fetchRelatedMore(v.title);
}

/* ------------------------------------------------------------------ player */

/** A streams payload the extension's own player can play directly. */
function hasDirectStreams(streams) {
  return Boolean(streams && (streams.hls || streams.dash || streams.adaptive?.length || (Array.isArray(streams.progressive) && streams.progressive.length)));
}

async function mountPlayer(box, payload) {
  // YouTube and every other source: the extension's own Shaka player with
  // direct streams — never an iframe for youtube.com reads.
  await mountDirect(box, payload);
}

/** Shaka with direct streams; service embed only for sources without any. */
async function mountDirect(box, payload) {
  const streams = payload.streams;
  const useNative = hasDirectStreams(streams);
  if (!useNative) {
    if (payload.src === "youtube" || !payload.player?.url) {
      renderPlayerError(box);
      return;
    }
    box.append(el("iframe", {
      src: payload.player.url,
      title: payload.video?.title || "video",
      allow: "autoplay; fullscreen; encrypted-media; picture-in-picture",
      allowfullscreen: true,
    }));
    return;
  }
  const nextHref = (payload.related || [])[0] ? watchHref({ ...payload.related[0], src: payload.related[0].src || payload.src }, payload.src) : "";
  playerInstance = createPlayer({
    container: box,
    streams,
    video: payload.video,
    autoplay: false,
    startTime: current.t || 0,
    nextHref,
    onProgress: throttle((sec) => {
      send("social:histProgress", { src: payload.src, id: payload.id, progress: sec }).catch(() => {});
    }, 5000),
    onBackendSwitch: ({ from, reason }) => {
      console.info(`[jsocial] switching from ${from.label}: ${reason}`);
    },
    onExhausted: async () => {
      // hot-swap to a fresh payload of the same video
      try {
        const next = await send("social:page", { src: current.src, id: current.id, t: current.t });
        if (!next || !hasDirectStreams(next.streams)) return false;
        return (await playerInstance?.replaceStreams(next.streams)) === true;
      } catch {
        return false;
      }
    },
  });
  const mounted = await playerInstance.install();
  if (!mounted) {
    // every direct stream failed — fall back to the service embed (non-youtube)
    playerInstance.destroy();
    playerInstance = null;
    if (payload.src !== "youtube" && payload.player?.url) {
      box.replaceChildren(
        el("iframe", {
          src: payload.player.url,
          title: payload.video?.title || "video",
          allow: "autoplay; fullscreen; encrypted-media; picture-in-picture",
          allowfullscreen: true,
        }),
      );
      toast(t("player.embedFallback"), "info");
    } else {
      renderPlayerError(box);
    }
  }
}

/** Fatal in-player error panel (youtube sources never fall back to an iframe). */
function renderPlayerError(box) {
  box.replaceChildren(
    el("div", { class: "vp-player-error shown" },
      el("div", { class: "vp-player-error-title" }, t("player.noStream")),
      el("div", { class: "vp-player-error-text" }, t("player.noStreamHint")),
    ),
  );
}

function throttle(fn, ms) {
  let last = 0;
  return (...args) => {
    const now = Date.now();
    if (now - last < ms) return;
    last = now;
    fn(...args);
  };
}

async function recordWatch(payload) {
  const v = payload.video;
  try {
    await send("social:histAdd", {
      item: { src: payload.src, id: payload.id, title: v.title, poster: v.poster, duration: v.duration, author: v.author },
      progress: current.t || 0,
    });
  } catch {
    /* history is best-effort */
  }
}

/** Cross-source suggestions ("جست‌وجوی عنوان در دیگر منابع"). */
async function fetchRelatedMore(title) {
  const box = document.getElementById("related-more");
  if (!box || !current.src) return;
  try {
    const { results } = await send("social:relatedMore", { src: current.src, title });
    if (!results?.length) {
      box.replaceChildren(el("div", { class: "vp-state-text" }, t("watch.similarNone")));
      return;
    }
    box.replaceChildren(...results.map((card) => relatedCard(card, current.src)));
  } catch {
    box.replaceChildren(el("div", { class: "vp-state-text" }, t("watch.similarNone")));
  }
}

/** "Add to playlist" dialog with inline create. */
function openPlaylistDialog(item) {
  const backdrop = el("div", { class: "vp-modal-backdrop", onclick: (e) => e.target === backdrop && backdrop.remove() });
  const close = () => backdrop.remove();
  const nameInput = el("input", { class: "vp-input", type: "text", placeholder: t("playlist.newName"), maxlength: "80" });
  const list = el("div", { class: "vp-pl-list" });
  const paint = (playlists) => {
    list.replaceChildren(
      ...playlists.map((pl) => el("button", {
        class: "vp-pl-item",
        type: "button",
        onclick: async () => {
          try {
            await send("social:plAdd", { id: pl.id, item });
            toast(t("playlist.added", { name: pl.name }), "success");
            await loadLibrary();
            close();
          } catch (err) {
            toast(err.message, "error");
          }
        },
      },
        el("span", { class: "vp-pl-name" }, pl.name),
        el("span", { class: "vp-pl-count" }, i18n.num(String(pl.items.length))),
      )),
    );
  };
  paint(libState.playlists || []);
  backdrop.append(
    el("div", { class: "vp-modal", role: "dialog", "aria-modal": "true" },
      el("h3", {}, t("playlist.pick")),
      list,
      el("div", { class: "vp-pl-create" },
        nameInput,
        el("button", {
          class: "vp-pill accent",
          type: "button",
          onclick: async () => {
            const name = nameInput.value.trim();
            if (!name) return;
            try {
              const pl = await send("social:plCreate", { name });
              await send("social:plAdd", { id: pl.id, item });
              toast(t("playlist.createdAdded", { name: pl.name }), "success");
              await loadLibrary();
              close();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        }, t("playlist.create")),
      ),
      el("div", { class: "vp-modal-actions" },
        el("button", { class: "vp-pill", type: "button", onclick: close }, t("common.close")),
      ),
    ),
  );
  document.body.append(backdrop);
  setTimeout(() => nameInput.focus(), 40);
}

/* ============================================================== home mode */

function renderHome() {
  document.title = "J Social Player";
  const sectionsBox = el("div", { class: "vp-home" });
  content.replaceChildren(
    el("h1", { class: "vp-page-title" }, t("home.title")),
    el("div", { class: "vp-results-note" }, t("home.note")),
    sectionsBox,
  );
  sectionsBox.append(homeSkeletonSection(12), homeSkeletonSection(12), homeSkeletonSection(12));
  send("social:home")
    .then(({ sections }) => {
      if (!sections?.length) {
        sectionsBox.replaceChildren(el("div", { class: "vp-state" },
          el("div", { class: "vp-state-title" }, t("home.empty")),
          el("div", { class: "vp-state-text" }, t("home.emptyHint")),
        ));
        return;
      }
      sectionsBox.replaceChildren(
        ...sections.map((section) => el("section", { class: "vp-home-section" },
          el("h2", { class: "vp-home-heading" },
            sourceBadge(section.src),
            el("span", {}, t(`home.section.${section.src}`) !== `home.section.${section.src}` ? t(`home.section.${section.src}`) : sourceName(section.src)),
          ),
          el("div", { class: "vp-grid" },
            ...section.cards.map((card) => homeCard({ ...card, src: card.src || section.src })),
          ),
        )),
      );
    })
    .catch((err) => {
      sectionsBox.replaceChildren(errorState({ code: err.code || "network", onRetry: renderHome }));
    });
}

start();
