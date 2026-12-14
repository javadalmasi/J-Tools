/**
 * J Social Player — shared runtime for the watch/search/home/library pages:
 * language + theme boot, formatting, card builders, state cards.
 */
import { send, toast, el, applyTheme } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";
import { formatDuration, compactViews, SOURCE_META } from "../constants.js";

const i18n = createI18n(STRINGS, "fa");
const { t } = i18n;

let settings = { lang: "fa", theme: "system" };

/**
 * Absolute URL of an extension view page. `browser.runtime.getURL` is the
 * truth; the fallback derives the extension root from the current path so
 * the page also works when served from a plain http harness.
 * (This replaces the old `new URL("src/view/…", location.href)` trick that
 * resolved to src/view/src/view/… and broke every related-video link.)
 */
export function pageURL(name) {
  if (typeof browser !== "undefined" && browser.runtime?.getURL) {
    try {
      return browser.runtime.getURL(`src/view/${name}`);
    } catch {
      /* harness */
    }
  }
  const idx = location.pathname.indexOf("/src/view/");
  const root = idx >= 0 ? location.pathname.slice(0, idx) : "";
  return `${location.origin}${root}/src/view/${name}`;
}

export async function bootView() {
  try {
    settings = await send("settings:get");
  } catch {
    settings = { lang: "fa", theme: "system" };
  }
  i18n.setLang(settings.lang === "en" ? "en" : "fa");
  applyTheme(settings.theme || "system");
  document.documentElement.dir = i18n.currentLang() === "fa" ? "rtl" : "ltr";
  document.documentElement.lang = i18n.currentLang();
  watchSystemTheme();
  bindHeader();
  return { settings, i18n };
}

function watchSystemTheme() {
  if (settings.theme && settings.theme !== "system") return;
  if (!window.matchMedia) return;
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = () => applyTheme(mq.matches ? "dark" : "light");
  apply();
  mq.addEventListener?.("change", apply);
}

/* ------------------------------------------------------------------ header */

function bindHeader() {
  const form = document.querySelector(".vp-search-form");
  const input = form?.querySelector(".vp-search-input");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const q = (input?.value || "").trim();
    if (!q) return;
    location.href = `${pageURL("search.html")}?q=${encodeURIComponent(q)}`;
  });

  document.getElementById("vp-home")?.addEventListener("click", () => {
    location.href = pageURL("watch.html");
  });
  document.getElementById("vp-library")?.addEventListener("click", () => {
    location.href = pageURL("library.html");
  });
  document.getElementById("vp-settings")?.addEventListener("click", () => {
    browser.runtime.openOptionsPage();
  });

  const fa = document.getElementById("vp-lang-fa");
  const en = document.getElementById("vp-lang-en");
  const paint = () => {
    fa?.classList.toggle("active", i18n.currentLang() === "fa");
    en?.classList.toggle("active", i18n.currentLang() === "en");
  };
  paint();
  fa?.addEventListener("click", () => switchLang("fa"));
  en?.addEventListener("click", () => switchLang("en"));
}

async function switchLang(lang) {
  if (i18n.currentLang() === lang) return;
  try {
    await send("settings:set", { ...settings, lang });
  } catch {
    /* settings may be unwritable in harness mode */
  }
  location.reload();
}

export function paintHeaderStrings() {
  const input = document.querySelector(".vp-search-input");
  if (input) {
    input.placeholder = t("view.searchPlaceholder");
    input.ariaLabel = t("view.search");
  }
  document.getElementById("vp-home")?.setAttribute("title", t("view.home"));
  document.getElementById("vp-library")?.setAttribute("title", t("view.library"));
  document.getElementById("vp-settings")?.setAttribute("title", t("view.settings"));
}

/* -------------------------------------------------------------- formatting */

export function num(value) {
  return i18n.num(value);
}

export function viewsText(n) {
  return t("watch.views", { n: compactViews(Number(n) || 0, i18n.currentLang()) });
}

export function likesText(n) {
  return t("watch.likes", { n: compactViews(Number(n) || 0, i18n.currentLang()) });
}

/** Compact count for action pills (likes). */
export function countText(n) {
  const value = Number(n) || 0;
  const text = compactViews(value, i18n.currentLang());
  return i18n.currentLang() === "fa" ? i18n.num(text) : text;
}

export function durationBadge(video, card) {
  const text = card ? card.durationText : video?.durationText;
  if (text) return i18n.currentLang() === "fa" ? i18n.num(text) : text;
  const seconds = Number(card ? card.duration : video?.duration) || 0;
  return formatDuration(seconds, i18n.currentLang());
}

/** Localized publish date; falls back to whatever text the service sent. */
export function dateText(video, card) {
  const lang = i18n.currentLang();
  const locale = lang === "fa" ? "fa-IR" : "en-US";
  const iso = card ? card.publishedISO : video?.publishedISO;
  const unix = Number(card ? 0 : video?.published) || 0;
  try {
    if (unix > 0) {
      return new Date(unix * 1000).toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" });
    }
    if (iso) {
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" });
      }
    }
  } catch {
    /* fall through */
  }
  const fallback = (card ? card.publishedText : video?.publishedText) || "";
  return fallback;
}

/** Localized source name. */
export function sourceName(src) {
  const meta = SOURCE_META[src];
  if (!meta) return src;
  return i18n.currentLang() === "fa" ? meta.fa : meta.en;
}

/** Colored source chip used on cards and result rows. */
export function sourceBadge(src) {
  const meta = SOURCE_META[src];
  if (!meta) return null;
  return el("span", { class: "vp-src-badge", style: { background: meta.color } }, i18n.currentLang() === "fa" ? meta.fa : meta.en);
}

/** watch.html?src=…&id=… link for a card (mixed cards carry their own src). */
export function watchHref(card, fallbackSrc) {
  const src = card.src || fallbackSrc;
  return `${pageURL("watch.html")}?src=${encodeURIComponent(src)}&id=${encodeURIComponent(card.id)}`;
}

/* ------------------------------------------------------------------- cards */

/** One related-video card (aside list on the watch page). */
export function relatedCard(card, src) {
  const href = watchHref(card, src);
  const thumb = el("div", { class: "vp-rel-thumb" },
    el("img", { src: card.poster || "", alt: "", loading: "lazy" }),
    card.durationText || card.duration ? el("span", { class: "vp-rel-dur" }, durationBadge(null, card)) : null,
  );
  const text = el("div", { class: "vp-rel-text" },
    el("a", { class: "vp-rel-title", href }, card.title || ""),
    el("div", { class: "vp-rel-meta" },
      el("span", { class: "vp-rel-channel" }, `${card.author?.name || ""}${card.src && card.src !== src ? ` · ${sourceName(card.src)}` : ""}`),
      el("span", {}, viewsText(card.views)),
      dateText(null, card) ? el("span", {}, ` · ${dateText(null, card)}`) : null,
    ),
  );
  return el("a", { class: "vp-rel-card", href }, thumb, text);
}

/** One search-result row (mixed sources). */
export function resultRow(card) {
  return el("a", { class: "vp-result", href: watchHref(card) },
    el("div", { class: "vp-result-thumb" },
      el("img", { src: card.poster || "", alt: "", loading: "lazy" }),
      card.durationText || card.duration ? el("span", { class: "vp-rel-dur" }, durationBadge(null, card)) : null,
    ),
    el("div", { class: "vp-result-text" },
      el("div", { class: "vp-result-title" }, card.title || ""),
      el("div", { class: "vp-result-meta" },
        el("span", { class: "vp-result-meta-line" },
          `${card.author?.name || ""} · ${viewsText(card.views)}${card.publishedText ? ` · ${card.publishedText}` : ""}`,
        ),
        sourceBadge(card.src),
      ),
      card.description ? el("div", { class: "vp-result-desc" }, card.description) : null,
    ),
  );
}

/** One grid card for the home page feed sections. */
export function homeCard(card) {
  const href = watchHref(card);
  return el("a", { class: "vp-grid-card", href },
    el("div", { class: "vp-grid-thumb" },
      el("img", { src: card.poster || "", alt: "", loading: "lazy" }),
      card.durationText || card.duration ? el("span", { class: "vp-rel-dur" }, durationBadge(null, card)) : null,
    ),
    el("div", { class: "vp-grid-text" },
      el("div", { class: "vp-grid-title" }, card.title || ""),
      el("div", { class: "vp-grid-meta" },
        el("span", { class: "vp-grid-author" }, `${card.author?.name || ""}`),
        el("span", { class: "vp-grid-sub" }, [viewsText(card.views), dateText(null, card)].filter(Boolean).join(" · ")),
      ),
    ),
  );
}

/** A library card (history/favorites/playlist rows). */
export function libraryCard(card, { actions = [] } = {}) {
  const href = watchHref(card);
  return el("div", { class: "vp-lib-row" },
    el("a", { class: "vp-lib-link", href },
      el("div", { class: "vp-rel-thumb" },
        el("img", { src: card.poster || "", alt: "", loading: "lazy" }),
        card.durationText || card.duration ? el("span", { class: "vp-rel-dur" }, durationBadge(null, card)) : null,
      ),
      el("div", { class: "vp-lib-text" },
        el("div", { class: "vp-lib-title" }, card.title || ""),
        el("div", { class: "vp-lib-meta" },
          sourceBadge(card.src),
          el("span", {}, `${card.author || ""}${card.views ? ` · ${viewsText(card.views)}` : ""}`),
        ),
      ),
    ),
    el("div", { class: "vp-lib-actions" }, ...actions),
  );
}

/* ----------------------------------------------------------- state blocks */

/** Parse an SVG markup string into a real DOM node (for state icons). */
function svgNode(markup) {
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  return doc.documentElement;
}

export function errorState({ code, onRetry }) {
  const messages = {
    "no-instance": t("err.noInstance"),
    challenge: t("err.challenge"),
    "not-found": t("err.notFound"),
    network: t("err.network"),
    unavailable: t("err.unavailable"),
    "no-id": t("err.noId"),
    "invalid-id": t("err.invalidId"),
    invalidId: t("err.invalidId"),
    "bad-json": t("err.challenge"),
  };
  const actions = [];
  if (onRetry) actions.push(el("button", { class: "vp-pill accent", onclick: onRetry }, t("common.retry")));
  actions.push(el("button", {
    class: "vp-pill",
    onclick: () => browser.runtime.openOptionsPage(),
  }, t("popup.settings")));
  return el("div", { class: "vp-state" },
    el("div", { class: "vp-state-icon" },
      svgNode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16v.5"/></svg>'),
    ),
    el("div", { class: "vp-state-title" }, t("err.title")),
    el("div", { class: "vp-state-text" }, messages[code] || messages.network),
    el("div", { class: "vp-state-actions" }, ...actions),
  );
}

export function emptyState() {
  return el("div", { class: "vp-state" },
    el("div", { class: "vp-state-icon" },
      svgNode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3.5" y="6" width="17" height="12" rx="2.5"/><path d="M10.5 9.7l4.6 2.3-4.6 2.3z" fill="currentColor" stroke="none"/></svg>'),
    ),
    el("div", { class: "vp-state-title" }, t("err.noId")),
    el("div", { class: "vp-state-text" }, t("err.noIdHint")),
  );
}

export function loadingState() {
  return el("div", {},
    el("div", { class: "vp-skel vp-skel-player" }),
    el("div", { class: "vp-skel vp-skel-title" }),
    el("div", { class: "vp-skel-row" },
      el("div", { class: "vp-skel", style: { width: "110px" } }),
      el("div", { class: "vp-skel", style: { width: "150px" } }),
      el("div", { class: "vp-skel", style: { width: "92px" } }),
    ),
    el("div", { class: "vp-skel", style: { height: "72px" } }),
    el("div", { class: "vp-skel vp-skel-title", style: { width: "34%" } }),
    el("div", { class: "vp-skel-rel" },
      el("div", { class: "vp-skel" }),
      el("div", { class: "vp-skel", style: { flex: "1" } }),
    ),
    el("div", { class: "vp-state-text", style: { marginBlockStart: "18px" } }, t("watch.loading")),
  );
}

/** One grid-card skeleton (home page placeholders). */
export function homeSkeletonCard() {
  return el("div", { class: "vp-grid-card vp-grid-skel", "aria-hidden": "true" },
    el("div", { class: "vp-skel vp-grid-thumb" }),
    el("div", { class: "vp-grid-text" },
      el("div", { class: "vp-skel", style: { height: "14px", width: "92%", marginBlockEnd: "7px" } }),
      el("div", { class: "vp-skel", style: { height: "11px", width: "55%", marginBlockEnd: "5px" } }),
      el("div", { class: "vp-skel", style: { height: "11px", width: "38%" } }),
    ),
  );
}

/** A section of grid-card skeletons with a heading skeleton. */
export function homeSkeletonSection(count = 8) {
  return el("section", { class: "vp-home-section" },
    el("div", { class: "vp-skel", style: { height: "20px", width: "180px", margin: "4px 0 14px" } }),
    el("div", { class: "vp-grid" },
      ...Array.from({ length: count }, () => homeSkeletonCard()),
    ),
  );
}

/** One search-result skeleton row (same structure as resultRow). */
export function resultSkeletonRow() {
  return el("div", { class: "vp-result", "aria-hidden": "true" },
    el("div", { class: "vp-skel vp-result-thumb" }),
    el("div", { class: "vp-result-text" },
      el("div", { class: "vp-skel", style: { height: "17px", width: "72%", marginBlockEnd: "9px" } }),
      el("div", { class: "vp-skel", style: { height: "12px", width: "44%", marginBlockEnd: "7px" } }),
      el("div", { class: "vp-skel", style: { height: "12px", width: "58%" } }),
    ),
  );
}

/* ------------------------------------------------------------------ helpers */

/** Minimal hardening for service-provided HTML descriptions. */
export function sanitizeHTML(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/ on[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/ on[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript:/gi, "");
}

/** Original-site canonical URL for a video. */
export function originalURL(payload) {
  const id = encodeURIComponent(payload.id);
  switch (payload.src) {
    case "aparat": return `https://www.aparat.com/v/${id}`;
    case "namasha": return `https://www.namasha.com/v/${id}`;
    case "tamasha": return `https://tamasha.com/v/${id}`;
    case "jabeh": return `https://jabeh.com/v/${id}`;
    case "ifilo": return `https://ifilo.net/v/${id}`;
    case "cafevdo": return `https://cafevdo.zarebin.ir/video/${id}/`;
    case "varzesh3": return `https://video.varzesh3.ir/video/${id}`;
    default: return `https://youtu.be/${id}`;
  }
}

export { t, toast, el, i18n };
