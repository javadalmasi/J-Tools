/**
 * J Social Player — library page: watch history, favorites ("لیست
 * دلخواه") and custom playlists (create / rename / delete / remove item).
 */
import {
  bootView, paintHeaderStrings, t, toast, el, i18n,
  libraryCard, sourceName, watchHref, durationBadge,
} from "./view.js";
import { send } from "../shared/ui.js";

const content = document.getElementById("content");
let tab = "history";
let lib = { favorites: [], playlists: [], history: [] };

async function start() {
  await bootView();
  paintHeaderStrings();
  await reload();
  render();
}

async function reload() {
  try {
    lib = await send("social:lib");
  } catch (err) {
    content.replaceChildren(el("div", { class: "vp-state" },
      el("div", { class: "vp-state-title" }, t("common.error")),
      el("div", { class: "vp-state-text" }, err.message),
    ));
  }
}

function render() {
  const tabs = [
    { id: "history", label: `${t("lib.history")} (${i18n.num(String(lib.history.length))})` },
    { id: "favorites", label: `${t("lib.favorites")} (${i18n.num(String(lib.favorites.length))})` },
    { id: "playlists", label: `${t("lib.playlists")} (${i18n.num(String(lib.playlists.length))})` },
  ];
  const nav = el("div", { class: "vp-lib-tabs" },
    ...tabs.map((x) => el("button", {
      class: `vp-lib-tab ${tab === x.id ? "active" : ""}`,
      type: "button",
      onclick: () => {
        tab = x.id;
        render();
      },
    }, x.label)),
    el("span", { class: "vp-grow" }),
    tab === "history" && lib.history.length
      ? el("button", {
          class: "vp-pill",
          type: "button",
          onclick: async () => {
            await send("social:histClear");
            toast(t("lib.historyCleared"), "success");
            await reload();
            render();
          },
        }, t("lib.clearHistory"))
      : null,
    tab === "playlists"
      ? el("button", {
          class: "vp-pill accent",
          type: "button",
          onclick: createPlaylist,
        }, t("playlist.create"))
      : null,
  );

  content.replaceChildren(
    el("h1", { class: "vp-page-title" }, t("lib.title")),
    el("div", { class: "vp-results-note" }, t("lib.note")),
    nav,
    el("div", { class: "vp-lib-body", id: "lib-body" }),
  );
  const body = document.getElementById("lib-body");
  if (tab === "history") renderList(body, lib.history, { remove: false, empty: t("lib.historyEmpty") });
  else if (tab === "favorites") renderList(body, lib.favorites, { remove: true, empty: t("lib.favoritesEmpty") });
  else renderPlaylists(body);
}

function renderList(body, items, { remove, empty }) {
  if (!items.length) {
    body.replaceChildren(el("div", { class: "vp-state" },
      el("div", { class: "vp-state-title" }, empty),
      el("div", { class: "vp-state-text" }, t("lib.emptyHint")),
    ));
    return;
  }
  body.replaceChildren(el("div", { class: "vp-lib-list" },
    ...items.map((item) => libraryCard(item, {
      actions: remove
        ? [el("button", {
            class: "vp-lib-remove",
            type: "button",
            title: t("common.remove"),
            onclick: async () => {
              await send("social:favToggle", { item });
              await reload();
              render();
            },
          }, "✕")]
        : [],
    })),
  ));
}

function renderPlaylists(body) {
  if (!lib.playlists.length) {
    body.replaceChildren(el("div", { class: "vp-state" },
      el("div", { class: "vp-state-title" }, t("lib.playlistsEmpty")),
      el("div", { class: "vp-state-text" }, t("lib.emptyHint")),
    ));
    return;
  }
  body.replaceChildren(
    ...lib.playlists.map((pl) => {
      const head = el("div", { class: "vp-pl-head" },
        el("button", {
          class: "vp-pl-caret",
          type: "button",
          "aria-expanded": "false",
          onclick: (event) => {
            const box = event.currentTarget.closest(".vp-pl-box");
            const open = box.classList.toggle("open");
            event.currentTarget.setAttribute("aria-expanded", String(open));
          },
        }, "▸"),
        el("b", { class: "vp-pl-title" }, pl.name),
        el("span", { class: "vp-pl-count" }, i18n.num(String(pl.items.length))),
        el("span", { class: "vp-grow" }),
        el("button", {
          class: "vp-pill",
          type: "button",
          onclick: () => renamePlaylist(pl),
        }, t("common.rename") || t("playlist.rename")),
        el("button", {
          class: "vp-pill",
          type: "button",
          onclick: async () => {
            await send("social:plDelete", { id: pl.id });
            toast(t("playlist.deleted"), "success");
            await reload();
            render();
          },
        }, t("common.remove")),
      );
      const list = el("div", { class: "vp-pl-items" },
        pl.items.length
          ? el("div", { class: "vp-lib-list" },
              ...pl.items.map((item) => libraryCard(item, {
                actions: [el("button", {
                  class: "vp-lib-remove",
                  type: "button",
                  title: t("common.remove"),
                  onclick: async () => {
                    await send("social:plRemove", { id: pl.id, item });
                    await reload();
                    render();
                  },
                }, "✕")],
              })))
          : el("div", { class: "vp-state-text" }, t("playlist.empty")),
      );
      return el("div", { class: "vp-pl-box" }, head, list);
    }),
  );
}

async function createPlaylist() {
  const name = prompt(t("playlist.newName"));
  if (!name || !name.trim()) return;
  try {
    await send("social:plCreate", { name: name.trim() });
    toast(t("common.saved"), "success");
    await reload();
    render();
  } catch (err) {
    toast(err.message, "error");
  }
}

async function renamePlaylist(pl) {
  const name = prompt(t("playlist.renamePrompt"), pl.name);
  if (!name || !name.trim() || name.trim() === pl.name) return;
  try {
    await send("social:plRename", { id: pl.id, name: name.trim() });
    toast(t("common.saved"), "success");
    await reload();
    render();
  } catch (err) {
    toast(err.message, "error");
  }
}

start();
