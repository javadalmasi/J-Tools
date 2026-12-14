/** J ADS Blocker — options page logic. */
import { el, send, toast, applyTheme, fa, timeAgo } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const { t, setLang, currentLang } = createI18n(STRINGS, "fa");

const nav = document.getElementById("nav");
const content = document.getElementById("content");
const pageTitle = document.getElementById("page-title");
const pageSubtitle = document.getElementById("page-subtitle");

let settings = {};
let activeTab = "general";

const TABS = [
  { id: "general", title: () => t("options.tabGeneral") },
  { id: "filters", title: () => t("options.tabFilters") },
  { id: "rules", title: () => t("options.tabRules") },
  { id: "allowlist", title: () => t("options.tabAllowlist") },
  { id: "stats", title: () => t("options.tabStats") },
  { id: "about", title: () => t("options.tabAbout") },
];

function renderNav() {
  nav.replaceChildren(
    ...TABS.map((tab) =>
      el("button", {
        class: tab.id === activeTab ? "active" : "",
        onclick: () => {
          activeTab = tab.id;
          render();
        },
      }, tab.title()),
    ),
  );
}

function card(titleText, ...body) {
  return el("section", { class: "card" }, el("div", { class: "card-title" }, el("h3", {}, titleText)), ...body);
}

function switchRow(label, hint, checked, onchange) {
  return el("div", { class: "switch-row" },
    el("div", { class: "switch-text" },
      el("strong", {}, label),
      hint ? el("span", {}, hint) : null,
    ),
    el("input", { type: "checkbox", class: "switch", checked, onchange: (event) => onchange(event.target.checked) }),
  );
}

async function saveSettings(patch, options = {}) {
  try {
    settings = await send("settings:set", patch);
    if (patch.lang) setLang(patch.lang);
    if (patch.theme) applyTheme(patch.theme);
    if (!options.quiet) toast(t("common.saved"), "success");
    if (!options.stay) render();
  } catch (err) {
    toast(err.message, "error");
  }
}

/* ------------------------------------------------------------- general tab */

function renderGeneral() {
  content.replaceChildren(
    card(
      t("options.tabGeneral"),
      switchRow(t("general.enable"), t("general.enableHint"), settings.enabled !== false,
        (checked) => saveSettings({ enabled: checked })),
      switchRow(t("general.badge"), t("general.badgeHint"), settings.showBadgeCount !== false,
        (checked) => saveSettings({ showBadgeCount: checked })),
      switchRow(t("general.log"), t("general.logHint"), settings.keepLog !== false,
        (checked) => saveSettings({ keepLog: checked })),
      switchRow(t("general.autoupdate"), t("general.autoupdateHint"), settings.autoUpdate !== false,
        (checked) => saveSettings({ autoUpdate: checked })),
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text" }, el("strong", {}, t("general.lang"))),
        el("div", { class: "row" },
          el("label", { class: "radio" }, el("input", {
            type: "radio", name: "lang", checked: currentLang() === "fa",
            onchange: () => saveSettings({ lang: "fa" }),
          }), " فارسی"),
          el("label", { class: "radio" }, el("input", {
            type: "radio", name: "lang", checked: currentLang() === "en",
            onchange: () => saveSettings({ lang: "en" }),
          }), " English"),
        ),
      ),
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text" }, el("strong", {}, t("general.theme"))),
        el("div", { class: "row" },
          ...[["system", t("general.themeSystem")], ["dark", t("general.themeDark")], ["light", t("general.themeLight")]].map(
            ([value, label]) =>
              el("label", { class: "radio" }, el("input", {
                type: "radio", name: "theme", checked: (settings.theme || "system") === value,
                onchange: () => saveSettings({ theme: value }),
              }), ` ${label}`),
          ),
        ),
      ),
    ),
  );
}

/* ------------------------------------------------------------- filters tab */

async function renderFilters() {
  const data = await send("filters:catalog", {});
  const catalog = data.catalog;
  const bundled = new Set(data.bundled.map((b) => b.id));
  const listsState = settings.lists || {};

  const searchBox = el("input", { class: "input", type: "search", placeholder: t("filters.searchPlaceholder") });
  const groupSelect = el("select", { class: "input", style: { maxWidth: "220px" } },
    Object.assign(document.createElement("option"), { value: "", textContent: t("filters.searchGroups") }),
    ...[...new Set(catalog.map((c) => c.group))].map((group) =>
      Object.assign(document.createElement("option"), { value: group, textContent: group }),
    ),
  );

  const updateBtn = el("button", {
    class: "btn btn-primary",
    onclick: async () => {
      updateBtn.disabled = true;
      updateBtn.textContent = t("filters.updating");
      try {
        const results = await send("filters:updateAll", {});
        const failed = results.filter((r) => !r.ok).length;
        toast(failed ? `${t("filters.updated")} (${failed} خطا)` : t("filters.updated"), failed ? "info" : "success");
        await send("engine:rebuild", {});
        render();
      } catch (err) {
        toast(err.message, "error");
      } finally {
        updateBtn.disabled = false;
        updateBtn.textContent = t("filters.updateAll");
      }
    },
  }, t("filters.updateAll"));

  const container = el("div", { class: "filter-list" });

  function renderList() {
    const query = searchBox.value.trim().toLowerCase();
    const group = groupSelect.value;
    const visible = catalog.filter(
      (c) => (!group || c.group === group) && (!query || c.name.toLowerCase().includes(query) || (c.description || "").toLowerCase().includes(query)),
    );
    container.replaceChildren(
      ...visible.map((entry) => {
        const state = listsState[entry.id] || { enabled: false };
        const ruleCount = state.ruleCount;
        return el("div", { class: "filter-row" },
          el("input", {
            type: "checkbox",
            class: "switch",
            checked: !!state.enabled,
            onchange: async (event) => {
              const lists = { ...(settings.lists || {}) };
              lists[entry.id] = { ...(lists[entry.id] || {}), enabled: event.target.checked };
              await saveSettings({ lists }, { quiet: true, stay: true });
              listsState[entry.id] = lists[entry.id];
            },
          }),
          el("div", { style: { minWidth: "0" } },
            el("div", { class: "filter-name" },
              el("span", {}, entry.name),
              bundled.has(entry.id) ? el("span", { class: "badge badge-muted" }, t("filters.bundledBadge")) : null,
            ),
            el("div", { class: "filter-desc" }, entry.description || ""),
          ),
          el("div", { class: "filter-meta" },
            ruleCount ? t("filters.ruleCount").replace("{count}", fa(ruleCount)) : "",
            ruleCount && state.updatedAt ? " • " : "",
            state.updatedAt ? timeAgo(state.updatedAt) : "",
          ),
        );
      }),
    );
  }

  searchBox.addEventListener("input", renderList);
  groupSelect.addEventListener("change", renderList);

  // Custom URL lists
  const nameInput = el("input", { class: "input", type: "text", placeholder: t("filters.customName"), style: { maxWidth: "200px" } });
  const urlInput = el("input", { class: "input", type: "url", placeholder: t("filters.customUrl"), dir: "ltr" });
  const addBtn = el("button", {
    class: "btn btn-primary",
    onclick: async () => {
      const url = urlInput.value.trim();
      const name = nameInput.value.trim() || url;
      if (!/^https:\/\//i.test(url)) {
        toast(t("common.error") + ": https", "error");
        return;
      }
      const id = "custom_" + Date.now().toString(36);
      const customLists = [...(settings.customLists || []), { id, name, url, enabled: true }];
      try {
        await send("filters:updateOne", { id, name, url });
        await saveSettings({ customLists }, { quiet: true });
        toast(t("common.saved"), "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  }, t("filters.add"));

  const customRows = el("div", {},
    ...(settings.customLists || []).map((custom) =>
      el("div", { class: "filter-row" },
        el("input", {
          type: "checkbox",
          class: "switch",
          checked: !!custom.enabled,
          onchange: async (event) => {
            const customLists = (settings.customLists || []).map((c) =>
              c.id === custom.id ? { ...c, enabled: event.target.checked } : c,
            );
            await saveSettings({ customLists }, { quiet: true, stay: true });
          },
        }),
        el("div", { style: { minWidth: "0" } },
          el("div", { class: "filter-name" }, el("span", {}, custom.name)),
          el("div", { class: "filter-desc", dir: "ltr" }, custom.url),
        ),
        el("div", { class: "row", style: { flexWrap: "nowrap" } },
          el("button", {
            class: "btn btn-sm",
            onclick: async () => {
              try {
                const result = await send("filters:updateOne", custom);
                toast(`${t("filters.updated")} (${fa(result.ruleCount)})`, "success");
                render();
              } catch (err) {
                toast(err.message, "error");
              }
            },
          }, t("filters.updateOne")),
          el("button", {
            class: "btn btn-danger btn-sm",
            onclick: async () => {
              const customLists = (settings.customLists || []).filter((c) => c.id !== custom.id);
              const lists = { ...(settings.lists || {}) };
              delete lists[custom.id];
              await saveSettings({ customLists, lists }, { quiet: true });
              render();
            },
          }, t("filters.remove")),
        ),
      ),
    ),
  );

  renderList();
  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("filters.subtitle")),
    card(
      t("options.tabFilters"),
      el("div", { class: "toolbar row", style: { marginBottom: "10px" } }, searchBox, groupSelect, updateBtn),
      el("div", { style: { maxHeight: "480px", overflowY: "auto" } }, container),
    ),
    card(
      t("filters.addCustom"),
      el("div", { class: "row" }, nameInput, urlInput, addBtn),
      customRows,
    ),
  );
}

/* --------------------------------------------------------------- rules tab */

function renderRules() {
  const textarea = el("textarea", { class: "input rules-editor" });
  textarea.value = settings.customRules || "";
  const lines = () => textarea.value.split("\n").filter((l) => l.trim() && !l.trim().startsWith("!")).length;
  const counter = el("span", { class: "small muted" }, t("rules.count").replace("{count}", fa(lines())));
  textarea.addEventListener("input", () => {
    counter.textContent = t("rules.count").replace("{count}", fa(lines()));
  });
  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("rules.subtitle")),
    card(
      t("options.tabRules"),
      textarea,
      el("div", { class: "row", style: { marginTop: "10px" } },
        el("button", {
          class: "btn btn-primary",
          onclick: async () => {
            try {
              await saveSettings({ customRules: textarea.value }, { quiet: true });
              await send("engine:rebuild", {});
              toast(t("rules.saved"), "success");
            } catch (err) {
              toast(err.message, "error");
            }
          },
        }, t("rules.save")),
        counter,
      ),
    ),
  );
}

/* ----------------------------------------------------------- allowlist tab */

function renderAllowlist() {
  const input = el("input", { class: "input", type: "text", placeholder: "example.com", dir: "ltr", style: { maxWidth: "260px" } });
  const addBtn = el("button", {
    class: "btn btn-primary",
    onclick: async () => {
      const host = input.value.trim().toLowerCase().replace(/^www\./, "");
      if (!host || !host.includes(".")) {
        toast(t("common.error"), "error");
        return;
      }
      const allowlist = [...new Set([...(settings.allowlist || []), host])];
      await saveSettings({ allowlist }, { quiet: true });
      render();
    },
  }, t("allowlist.add"));

  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("allowlist.subtitle")),
    card(
      t("options.tabAllowlist"),
      el("div", { class: "row" }, input, addBtn),
      el("div", { style: { marginTop: "8px" } },
        (settings.allowlist || []).length
          ? settings.allowlist.map((host) =>
              el("div", { class: "backup-row" },
                el("span", { class: "mono", dir: "ltr" }, host),
                el("button", {
                  class: "btn btn-danger btn-sm",
                  onclick: async () => {
                    const allowlist = (settings.allowlist || []).filter((h) => h !== host);
                    await saveSettings({ allowlist }, { quiet: true });
                    render();
                  },
                }, t("common.delete")),
              ),
            )
          : el("p", { class: "muted" }, t("allowlist.empty")),
      ),
    ),
  );
}

/* --------------------------------------------------------------- stats tab */

async function renderStats() {
  const data = await send("stats:get", {});
  const stats = data.stats || {};
  const today = new Date().toISOString().slice(0, 10);
  const log = data.log || [];

  content.replaceChildren(
    el("div", { class: "stat-numbers" },
      el("div", { class: "stat-box" }, el("strong", {}, fa(Number(stats.total || 0).toLocaleString("en-US"))), el("span", {}, t("stats.total"))),
      el("div", { class: "stat-box" }, el("strong", {}, fa(Number(stats.byDay?.[today] || 0).toLocaleString("en-US"))), el("span", {}, t("stats.today"))),
    ),
    card(
      t("stats.topSites"),
      Object.entries(stats.bySite || {}).slice(0, 15).map(([site, count]) =>
        el("div", { class: "backup-row" },
          el("span", { class: "mono", dir: "ltr" }, site),
          el("strong", {}, fa(Number(count).toLocaleString("en-US"))),
        ),
      ),
    ),
    card(
      t("stats.log"),
      el("div", { class: "row", style: { marginBottom: "8px" } },
        el("button", { class: "btn btn-ghost btn-sm", onclick: () => render() }, t("stats.refresh")),
      ),
      log.length
        ? el("table", { class: "log-table" },
            el("thead", {}, el("tr", {},
              el("th", {}, t("common.error") === "خطا" ? "نوع" : "type"),
              el("th", {}, "URL"),
              el("th", {}, t("common.error") === "خطا" ? "قانون" : "rule"),
            )),
            el("tbody", {},
              ...log.map((entry) =>
                el("tr", {},
                  el("td", {}, entry.action),
                  el("td", { class: "log-url", title: entry.url }, entry.url),
                  el("td", { class: "log-rule", title: entry.rule }, entry.rule),
                ),
              ),
            ),
          )
        : el("p", { class: "muted" }, t("stats.logEmpty")),
    ),
  );
}

/* -------------------------------------------------------------- about tab */

function renderAbout() {
  content.replaceChildren(
    card(
      t("app.name"),
      el("div", { class: "row", style: { alignItems: "center", gap: "14px" } },
        el("img", { class: "about-logo", src: "../assets/icons/icon-96.png", alt: "" }),
        el("div", {},
          el("p", { class: "muted", style: { margin: "0 0 6px", lineHeight: "1.9" } }, t("about.text")),
          el("p", { class: "small muted", style: { margin: 0 } }, t("about.license")),
        ),
      ),
    ),
  );
}

/* ----------------------------------------------------------------- engine */

function render() {
  document.title = `${t("app.name")} — ${t("options.title")}`;
  document.getElementById("app-name").textContent = t("app.name");
  document.getElementById("app-family").textContent = t("app.family");
  renderNav();
  const tab = TABS.find((x) => x.id === activeTab);
  pageTitle.textContent = tab.title();
  pageSubtitle.textContent = t("app.family");
  if (activeTab === "general") renderGeneral();
  else if (activeTab === "filters") renderFilters();
  else if (activeTab === "rules") renderRules();
  else if (activeTab === "allowlist") renderAllowlist();
  else if (activeTab === "stats") renderStats();
  else renderAbout();
}

document.getElementById("theme-toggle").addEventListener("click", () => {
  const next = (settings.theme || "system") === "dark" ? "light" : "dark";
  saveSettings({ theme: next });
});

(async () => {
  settings = await send("settings:get", {});
  if (settings.lang) setLang(settings.lang);
  applyTheme(settings.theme || "system");
  render();
})().catch((err) => {
  content.replaceChildren(el("p", { class: "muted" }, err.message));
});
