/** J ADS Blocker — Firefox-native Settings page logic. */
import { el, send, toast, applyTheme, resolvedThemeScheme, formatNum, timeAgo, icon, wireSettingsSearch } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const { t, setLang, currentLang } = createI18n(STRINGS, "en");

const nav = document.getElementById("nav");
const content = document.getElementById("content");
const pageTitle = document.getElementById("page-title");
const pageSubtitle = document.getElementById("page-subtitle");
const pageIcon = document.getElementById("page-icon");
const searchInput = document.getElementById("settings-search");
const searchClear = document.getElementById("settings-search-clear");
const themeToggle = document.getElementById("theme-toggle");

let settings = {};
let activeTab = "general";
let searchQuery = "";

const TABS = [
  { id: "general", icon: "shield", group: 1, title: () => t("options.tabGeneral"), keywords: () => [t("general.enable"), t("general.badge"), t("general.log"), t("general.autoupdate"), t("general.lang"), t("general.theme"), "theme", "dark", "light", "language"] },
  { id: "filters", icon: "list", group: 1, title: () => t("options.tabFilters"), keywords: () => [t("filters.updateAll"), t("filters.addCustom"), "adguard", "easylist", "persian", "filters"] },
  { id: "rules", icon: "code", group: 1, title: () => t("options.tabRules"), keywords: () => [t("rules.save"), "scriptlet", "cosmetic", "custom rules"] },
  { id: "allowlist", icon: "lock", group: 1, title: () => t("options.tabAllowlist"), keywords: () => [t("allowlist.add"), "whitelist", "allowlist", "exceptions"] },
  { id: "stats", icon: "chart", group: 2, title: () => t("options.tabStats"), keywords: () => [t("stats.total"), t("stats.log"), "statistics", "blocked"] },
  { id: "about", icon: "info", group: 2, title: () => t("options.tabAbout"), keywords: () => [t("app.name"), "license", "version", "j tools"] },
];

function renderNav() {
  const nodes = [];
  let prevGroup = null;
  for (const tab of TABS) {
    if (prevGroup !== null && tab.group !== prevGroup) {
      nodes.push(el("div", { class: "nav-sep", role: "separator" }));
    }
    prevGroup = tab.group;
    nodes.push(
      el("button", {
        type: "button",
        class: tab.id === activeTab && !searchQuery ? "active" : "",
        onclick: () => {
          activeTab = tab.id;
          if (searchQuery) {
            searchQuery = "";
            searchInput.value = "";
            searchClear.classList.add("hidden");
          }
          render();
        },
      },
      el("span", { class: "nav-icon" }, icon(tab.icon, 16)),
      el("span", {}, tab.title())),
    );
  }
  nav.replaceChildren(...nodes);
}

function updateThemeToggle() {
  const scheme = resolvedThemeScheme();
  const mode = settings.theme || "system";
  const label = mode === "system" ? t("general.themeSystem") : mode === "dark" ? t("general.themeDark") : t("general.themeLight");
  themeToggle.replaceChildren(
    icon(mode === "system" ? "palette" : scheme === "dark" ? "moon" : "sun", 14),
    document.createTextNode(label),
  );
}

function card(titleText, iconName, descText, ...body) {
  return el("section", { class: "card" },
    el("div", { class: "card-title" },
      el("h3", {}, iconName ? icon(iconName, 16) : null, titleText),
    ),
    descText ? el("p", { class: "card-desc" }, descText) : null,
    ...body,
  );
}

function switchRow(label, hint, checked, onchange) {
  return el("div", { class: "switch-row" },
    el("div", { class: "switch-text" },
      el("strong", {}, label),
      hint ? el("span", {}, hint) : null,
    ),
    el("input", {
      type: "checkbox",
      class: "switch",
      checked,
      "aria-label": label,
      onchange: (event) => onchange(event.target.checked),
    }),
  );
}

async function saveSettings(patch, options = {}) {
  try {
    settings = await send("settings:set", patch);
    if (patch.lang) setLang(patch.lang);
    if (patch.theme) applyTheme(patch.theme, { surface: "options" });
    if (!options.quiet) toast(t("common.saved"), "success");
    if (!options.stay) render();
  } catch (err) {
    toast(err.message, "error");
  }
}

/* ------------------------------------------------------------- general tab */

function buildGeneralCards() {
  const isOn = settings.enabled !== false;
  return [
    card(
      t("options.tabGeneral"),
      "shield",
      null,
      el("div", { class: "fx-group" },
        el("div", { class: "fx-status-row" },
          el("div", { class: "fx-status-indicator" },
            el("span", { class: `fx-status-dot ${isOn ? "" : "off"}` }, icon(isOn ? "check" : "close", 12)),
            el("span", {}, isOn ? t("general.statusOn") : t("general.statusOff")),
          ),
          el("button", {
            type: "button",
            class: "btn btn-sm",
            onclick: async () => {
              try {
                await send("engine:rebuild", {});
                toast(t("common.saved"), "success");
              } catch (err) {
                toast(err.message, "error");
              }
            },
          }, icon("refresh", 14), t("general.rebuild")),
        ),
        switchRow(t("general.enable"), t("general.enableHint"), isOn,
          (checked) => saveSettings({ enabled: checked })),
        switchRow(t("general.badge"), t("general.badgeHint"), settings.showBadgeCount !== false,
          (checked) => saveSettings({ showBadgeCount: checked })),
        switchRow(t("general.log"), t("general.logHint"), settings.keepLog !== false,
          (checked) => saveSettings({ keepLog: checked })),
        switchRow(t("general.autoupdate"), t("general.autoupdateHint"), settings.autoUpdate !== false,
          (checked) => saveSettings({ autoUpdate: checked })),
      ),
    ),
    card(
      t("general.appearance"),
      "palette",
      t("general.appearanceHint"),
      el("div", { class: "fx-group" },
        el("div", { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("general.lang"))),
          el("div", { class: "row wrap" },
            el("label", { class: "radio" }, el("input", {
              type: "radio", name: "lang", checked: currentLang() === "en",
              onchange: () => saveSettings({ lang: "en" }),
            }), " English"),
            el("label", { class: "radio" }, el("input", {
              type: "radio", name: "lang", checked: currentLang() === "fa",
              onchange: () => saveSettings({ lang: "fa" }),
            }), " فارسی"),
          ),
        ),
        el("div", { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("general.theme"))),
          el("div", { class: "row wrap" },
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
    ),
  ];
}

function renderGeneral() {
  content.replaceChildren(...buildGeneralCards());
}

/* ------------------------------------------------------------- filters tab */

async function renderFilters() {
  const data = await send("filters:catalog", {});
  const catalog = data.catalog || [];
  const bundled = new Set((data.bundled || []).map((b) => b.id));
  const listsState = settings.lists || {};
  const lang = currentLang();

  const searchBox = el("input", { class: "input grow", type: "search", placeholder: t("filters.searchPlaceholder") });
  const groupSelect = el("select", { class: "input", style: { maxWidth: "200px" } },
    Object.assign(document.createElement("option"), { value: "", textContent: t("filters.searchGroups") }),
    ...[...new Set(catalog.map((c) => c.group))].map((group) =>
      Object.assign(document.createElement("option"), { value: group, textContent: group }),
    ),
  );

  const updateBtn = el("button", {
    type: "button",
    class: "btn",
    onclick: async () => {
      updateBtn.disabled = true;
      updateBtn.textContent = t("filters.updating");
      try {
        const results = await send("filters:updateAll", {});
        const failed = results.filter((r) => !r.ok).length;
        toast(failed ? `${t("filters.updated")} (${failed})` : t("filters.updated"), failed ? "info" : "success");
        await send("engine:rebuild", {});
        render();
      } catch (err) {
        toast(err.message, "error");
      } finally {
        updateBtn.disabled = false;
        updateBtn.replaceChildren(icon("refresh", 14), document.createTextNode(t("filters.updateAll")));
      }
    },
  }, icon("refresh", 14), t("filters.updateAll"));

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
          el("div", { class: "filter-info" },
            el("div", { class: "filter-name" },
              el("span", {}, entry.name),
              bundled.has(entry.id) ? el("span", { class: "badge badge-muted" }, t("filters.bundledBadge")) : null,
            ),
            el("div", { class: "filter-desc" }, entry.description || ""),
          ),
          el("div", { class: "filter-meta" },
            ruleCount ? t("filters.ruleCount", { count: formatNum(ruleCount, lang) }) : "",
            ruleCount && state.updatedAt ? " • " : "",
            state.updatedAt ? timeAgo(state.updatedAt, lang) : "",
          ),
          el("input", {
            type: "checkbox",
            class: "switch",
            checked: !!state.enabled,
            "aria-label": entry.name,
            onchange: async (event) => {
              const lists = { ...(settings.lists || {}) };
              lists[entry.id] = { ...(lists[entry.id] || {}), enabled: event.target.checked };
              await saveSettings({ lists }, { quiet: true, stay: true });
              listsState[entry.id] = lists[entry.id];
            },
          }),
        );
      }),
    );
  }

  searchBox.addEventListener("input", renderList);
  groupSelect.addEventListener("change", renderList);

  const nameInput = el("input", { class: "input", type: "text", placeholder: t("filters.customName"), style: { maxWidth: "200px" } });
  const urlInput = el("input", { class: "input grow", type: "url", placeholder: t("filters.customUrl"), dir: "ltr" });
  const addBtn = el("button", {
    type: "button",
    class: "btn",
    onclick: async () => {
      const url = urlInput.value.trim();
      const name = nameInput.value.trim() || url;
      if (!/^https:\/\//i.test(url)) {
        toast(t("common.error") + ": https://", "error");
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
  }, icon("plus", 14), t("filters.add"));

  const customRows = (settings.customLists || []).length
    ? el("div", { class: "fx-group", style: { marginTop: "12px" } },
        ...(settings.customLists || []).map((custom) =>
          el("div", { class: "filter-row" },
            el("div", { class: "filter-info" },
              el("div", { class: "filter-name" }, el("span", {}, custom.name)),
              el("div", { class: "filter-desc", dir: "ltr" }, custom.url),
            ),
            el("div", { class: "row", style: { flexWrap: "nowrap" } },
              el("button", {
                type: "button",
                class: "icon-btn outlined",
                title: t("filters.updateOne"),
                "aria-label": t("filters.updateOne"),
                onclick: async () => {
                  try {
                    const result = await send("filters:updateOne", custom);
                    toast(`${t("filters.updated")} (${formatNum(result.ruleCount, lang)})`, "success");
                    render();
                  } catch (err) {
                    toast(err.message, "error");
                  }
                },
              }, icon("refresh", 14)),
              el("button", {
                type: "button",
                class: "icon-btn outlined danger",
                title: t("filters.remove"),
                "aria-label": t("filters.remove"),
                onclick: async () => {
                  const customLists = (settings.customLists || []).filter((c) => c.id !== custom.id);
                  const lists = { ...(settings.lists || {}) };
                  delete lists[custom.id];
                  await saveSettings({ customLists, lists }, { quiet: true });
                  render();
                },
              }, icon("trash", 14)),
              el("input", {
                type: "checkbox",
                class: "switch",
                checked: !!custom.enabled,
                "aria-label": custom.name,
                onchange: async (event) => {
                  const customLists = (settings.customLists || []).map((c) =>
                    c.id === custom.id ? { ...c, enabled: event.target.checked } : c,
                  );
                  await saveSettings({ customLists }, { quiet: true, stay: true });
                },
              }),
            ),
          ),
        ),
      )
    : null;

  renderList();
  content.replaceChildren(
    card(
      t("options.tabFilters"),
      "list",
      t("filters.subtitle"),
      el("div", { class: "toolbar" }, searchBox, groupSelect, updateBtn),
      el("div", { class: "fx-group", style: { maxHeight: "440px", overflowY: "auto" } }, container),
    ),
    card(
      t("filters.addCustom"),
      "plus",
      null,
      el("div", { class: "row wrap" }, nameInput, urlInput, addBtn),
      customRows,
    ),
  );
}

/* --------------------------------------------------------------- rules tab */

function renderRules() {
  const lang = currentLang();
  const textarea = el("textarea", {
    class: "input rules-editor",
    placeholder: t("rules.placeholder"),
    "aria-label": t("options.tabRules"),
  });
  textarea.value = settings.customRules || "";
  const lines = () => textarea.value.split("\n").filter((l) => l.trim() && !l.trim().startsWith("!")).length;
  const counter = el("span", { class: "small muted" }, t("rules.count", { count: formatNum(lines(), lang) }));
  textarea.addEventListener("input", () => {
    counter.textContent = t("rules.count", { count: formatNum(lines(), lang) });
  });
  content.replaceChildren(
    card(
      t("options.tabRules"),
      "code",
      t("rules.subtitle"),
      textarea,
      el("div", { class: "row-between", style: { marginTop: "12px" } },
        counter,
        el("button", {
          type: "button",
          class: "btn btn-primary",
          onclick: async () => {
            try {
              await saveSettings({ customRules: textarea.value }, { quiet: true, stay: true });
              await send("engine:rebuild", {});
              toast(t("rules.saved"), "success");
            } catch (err) {
              toast(err.message, "error");
            }
          },
        }, t("rules.save")),
      ),
    ),
  );
}

/* ----------------------------------------------------------- allowlist tab */

function renderAllowlist() {
  const input = el("input", { class: "input grow", type: "text", placeholder: "example.com", dir: "ltr", style: { maxWidth: "300px" } });
  const addBtn = el("button", {
    type: "button",
    class: "btn",
    onclick: async () => {
      const host = input.value.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0].replace(/^www\./, "");
      if (!host || !host.includes(".")) {
        toast(t("common.error"), "error");
        return;
      }
      const allowlist = [...new Set([...(settings.allowlist || []), host])];
      await saveSettings({ allowlist }, { quiet: true });
      render();
    },
  }, icon("plus", 14), t("allowlist.add"));

  const rows = settings.allowlist || [];
  content.replaceChildren(
    card(
      t("options.tabAllowlist"),
      "lock",
      t("allowlist.subtitle"),
      el("div", { class: "toolbar" }, input, addBtn),
      rows.length
        ? el("div", { class: "fx-group" },
            ...rows.map((host) =>
              el("div", { class: "backup-row" },
                el("span", { class: "mono", dir: "ltr" }, host),
                el("button", {
                  type: "button",
                  class: "icon-btn outlined danger",
                  title: t("common.delete"),
                  "aria-label": `${t("common.delete")} ${host}`,
                  onclick: async () => {
                    const allowlist = rows.filter((h) => h !== host);
                    await saveSettings({ allowlist }, { quiet: true });
                    render();
                  },
                }, icon("trash", 14)),
              ),
            ),
          )
        : el("p", { class: "empty" }, t("allowlist.empty")),
    ),
  );
}

/* --------------------------------------------------------------- stats tab */

async function renderStats() {
  const lang = currentLang();
  const data = await send("stats:get", {});
  const stats = data.stats || {};
  const today = new Date().toISOString().slice(0, 10);
  const log = data.log || [];
  const topSites = Object.entries(stats.bySite || {}).slice(0, 15);

  content.replaceChildren(
    el("div", { class: "stat-numbers" },
      el("div", { class: "stat-box" },
        el("strong", {}, formatNum(Number(stats.total || 0), lang)),
        el("span", {}, t("stats.total")),
      ),
      el("div", { class: "stat-box" },
        el("strong", {}, formatNum(Number(stats.byDay?.[today] || 0), lang)),
        el("span", {}, t("stats.today")),
      ),
    ),
    card(
      t("stats.topSites"),
      "globe",
      null,
      topSites.length
        ? el("div", { class: "fx-group" },
            ...topSites.map(([site, count]) =>
              el("div", { class: "backup-row" },
                el("span", { class: "mono", dir: "ltr" }, site),
                el("strong", {}, formatNum(Number(count), lang)),
              ),
            ),
          )
        : el("p", { class: "empty" }, t("common.none")),
    ),
    card(
      t("stats.log"),
      "chart",
      null,
      el("div", { class: "toolbar" },
        el("button", { type: "button", class: "btn btn-sm", onclick: () => render() }, icon("refresh", 14), t("stats.refresh")),
      ),
      log.length
        ? el("div", { class: "fx-group", style: { overflowX: "auto" } },
            el("table", { class: "log-table" },
              el("thead", {}, el("tr", {},
                el("th", {}, lang === "fa" ? "اقدام" : "Action"),
                el("th", {}, "URL"),
                el("th", {}, lang === "fa" ? "قانون" : "Rule"),
              )),
              el("tbody", {},
                ...log.map((entry) =>
                  el("tr", {},
                    el("td", {}, el("span", { class: "badge badge-accent" }, entry.action)),
                    el("td", { class: "log-url", title: entry.url }, entry.url),
                    el("td", { class: "log-rule", title: entry.rule }, entry.rule),
                  ),
                ),
              ),
            ),
          )
        : el("p", { class: "empty" }, t("stats.logEmpty")),
    ),
  );
}

/* -------------------------------------------------------------- about tab */

function renderAbout() {
  const row = (label, valueEl) =>
    el("div", { class: "switch-row" },
      el("div", { class: "switch-text" }, el("strong", {}, label)),
      valueEl,
    );

  content.replaceChildren(
    card(
      t("about.heading"),
      "info",
      t("about.text"),
      el("div", { class: "fx-group" },
        row(t("about.version"), el("span", { class: "mono small" }, "1.2.0")),
        row(t("about.extensionId"), el("span", { class: "mono small" }, "jtools-ads@jdevloper.id")),
        row(t("about.engine"), el("span", { class: "mono small" }, "AdGuard + EasyList Network & Cosmetic Engine")),
        row(t("about.repository"), el("a", {
          class: "mono small",
          href: "https://github.com/javadalmasi/J-Tools",
          target: "_blank",
          rel: "noreferrer noopener",
        }, "github.com/javadalmasi/J-Tools")),
        row(t("about.licenseLabel"), el("span", { class: "small" }, t("about.license"))),
      ),
    ),
  );
}

/* -------------------------------------------------------- Find in Settings */

function renderSearchResults(q) {
  const lower = q.toLowerCase();
  const matches = TABS.filter((tab) => {
    const hay = [tab.title(), ...tab.keywords()].join(" ").toLowerCase();
    return hay.includes(lower);
  });
  pageIcon.replaceChildren(icon("search", 20));
  pageTitle.textContent = t("options.searchResults", { query: q });
  pageSubtitle.textContent = "";

  if (!matches.length) {
    content.replaceChildren(el("div", { class: "card" }, el("p", { class: "empty" }, t("options.searchEmpty"))));
    return;
  }

  content.replaceChildren(
    el("div", { class: "fx-group" },
      ...matches.map((tab) =>
        el("button", {
          type: "button",
          class: "switch-row",
          style: { width: "100%", border: "none", borderBottom: "1px solid var(--border)", background: "transparent", color: "inherit", cursor: "pointer", textAlign: "start" },
          onclick: () => {
            activeTab = tab.id;
            searchQuery = "";
            searchInput.value = "";
            searchClear.classList.add("hidden");
            render();
          },
        },
        el("div", { class: "row", style: { gap: "12px" } },
          icon(tab.icon, 16),
          el("strong", {}, tab.title()),
        ),
        icon("chevron", 15)),
      ),
    ),
  );
}

/* ----------------------------------------------------------------- engine */

function render() {
  document.title = `${t("app.name")} — ${t("options.title")}`;
  document.getElementById("app-name").textContent = t("app.name");
  document.getElementById("app-family").textContent = t("app.family");
  searchInput.placeholder = t("options.search");
  renderNav();
  updateThemeToggle();

  if (searchQuery) {
    renderSearchResults(searchQuery);
    return;
  }

  const tab = TABS.find((x) => x.id === activeTab) || TABS[0];
  pageIcon.replaceChildren(icon(tab.icon, 20));
  pageTitle.textContent = tab.title();
  pageSubtitle.textContent = "";

  if (activeTab === "general") renderGeneral();
  else if (activeTab === "filters") renderFilters();
  else if (activeTab === "rules") renderRules();
  else if (activeTab === "allowlist") renderAllowlist();
  else if (activeTab === "stats") renderStats();
  else renderAbout();
}

document.getElementById("search-icon").replaceChildren(icon("search", 16));
searchClear.replaceChildren(icon("close", 13));
wireSettingsSearch({
  inputEl: searchInput,
  clearEl: searchClear,
  onSearch: (q) => {
    searchQuery = q;
    render();
  },
});

themeToggle.addEventListener("click", () => {
  const order = ["system", "dark", "light"];
  const cur = settings.theme || "system";
  const next = order[(order.indexOf(cur) + 1) % order.length];
  saveSettings({ theme: next });
});

(async () => {
  settings = await send("settings:get", {});
  if (settings.lang) setLang(settings.lang);
  applyTheme(settings.theme || "system", { surface: "options" });
  render();
})().catch((err) => {
  content.replaceChildren(el("p", { class: "muted" }, err.message));
});
