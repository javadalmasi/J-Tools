/**
 * J Social Player — search page controller.
 *
 * The header search runs across every enabled source at once; results are
 * merged and ordered by similarity to the query (each row keeps its own
 * source). Skeleton rows mirror the real result rows exactly (same
 * structure + spacing) and sit inside the same grid container, so nothing
 * sticks together.
 */
import {
  bootView, paintHeaderStrings, t, el, i18n,
  resultRow, resultSkeletonRow, errorState, sourceBadge, sourceName,
} from "./view.js";
import { send } from "../shared/ui.js";

const content = document.getElementById("content");
let query = "";

async function start() {
  await bootView();
  paintHeaderStrings();
  query = (new URLSearchParams(location.search).get("q") || "").trim();
  const input = document.querySelector(".vp-search-input");
  if (input) input.value = query;
  if (!query) {
    content.replaceChildren(el("div", { class: "vp-page-title" }, t("search.title")));
    document.querySelector(".vp-search-input")?.focus();
    return;
  }
  run();
}

function run() {
  content.replaceChildren(
    el("div", { class: "vp-page-title" }, t("search.resultsFor", { q: query })),
    resultsSkeleton(),
    el("div", { class: "vp-results-note" }, t("search.noteAll")),
  );
  send("social:searchAll", { q: query })
    .then((payload) => {
      const results = payload.results || [];
      const sources = payload.sources || {};
      const chips = el("div", { class: "vp-src-filter" },
        el("span", { class: "vp-src-filter-label" }, t("search.foundIn")),
        ...Object.entries(sources)
          .filter(([, n]) => Number(n) > 0)
          .map(([src, n]) => el("span", { class: "vp-src-chip" },
            el("b", {}, sourceName(src)),
            el("span", {}, i18n.num(String(n))),
          )),
      );
      content.replaceChildren(
        el("div", { class: "vp-page-title" },
          t("search.resultsFor", { q: query }),
          " ",
          el("small", {}, payload.cached ? ` · ${t("watch.cached")}` : ` · ${i18n.num(String(results.length))} ${t("search.items")}`),
        ),
        chips,
        results.length
          ? el("div", { class: "vp-results" }, ...results.map((card) => resultRow(card)))
          : el("div", { class: "vp-state" },
              el("div", { class: "vp-state-title" }, t("search.noResults")),
            ),
      );
    })
    .catch((err) => {
      content.replaceChildren(
        el("div", { class: "vp-page-title" }, t("search.resultsFor", { q: query })),
        errorState({ code: err.code || "network", onRetry: run }),
      );
    });
}

/** Skeleton block with the exact structure of the real results list. */
function resultsSkeleton() {
  return el("div", { class: "vp-results", "aria-hidden": "true" },
    ...Array.from({ length: 5 }, () => resultSkeletonRow()),
    el("div", { class: "vp-state-text", style: { marginBlockStart: "4px" } }, t("search.searching")),
  );
}

start();
