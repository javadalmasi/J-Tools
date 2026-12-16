/** J Agent — Firefox-native Settings page logic. */
import { el, send, toast, applyTheme, resolvedThemeScheme, download, readFileAsText, icon, wireSettingsSearch } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";
import { PLATFORMS } from "../modules/profiles.js";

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
let activeTab = "rules";
let searchQuery = "";

const TABS = [
  { id: "rules", icon: "globe", group: 1, title: () => t("options.tabRules"), keywords: () => [t("rules.addTitle"), t("rules.export"), "domain", "subdomain", "rules"] },
  { id: "profiles", icon: "user", group: 1, title: () => t("options.tabProfiles"), keywords: () => [t("profiles.new"), "chrome", "safari", "edge", "firefox", "user-agent"] },
  { id: "appearance", icon: "palette", group: 1, title: () => t("options.tabAppearance"), keywords: () => [t("appearance.lang"), t("appearance.theme"), t("appearance.badge"), t("appearance.jsOverride"), "theme", "dark", "light"] },
  { id: "about", icon: "info", group: 2, title: () => t("options.tabAbout"), keywords: () => [t("app.name"), "license", "j tools"] },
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
  const label = mode === "system" ? t("appearance.themeSystem") : mode === "dark" ? t("appearance.themeDark") : t("appearance.themeLight");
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

/* --------------------------------------------------------------- rules tab */

async function renderRules() {
  const [rules, state] = await Promise.all([send("agent:rules", {}), send("agent:state", {})]);
  const profiles = state.profiles || [];
  const profileName = (id) => profiles.find((p) => p.id === id)?.name || id;

  const hostInput = el("input", { class: "input", type: "text", placeholder: "example.com", dir: "ltr" });
  const profileSelect = el("select", { class: "input" },
    ...profiles.map((p) => Object.assign(document.createElement("option"), { value: p.id, textContent: p.name })),
  );
  const modeSelect = el("select", { class: "input" },
    Object.assign(document.createElement("option"), { value: "subdomains", textContent: t("popup.modeSubdomains") }),
    Object.assign(document.createElement("option"), { value: "exact", textContent: t("popup.modeExact") }),
  );
  const addBtn = el("button", {
    type: "button",
    class: "btn",
    onclick: async () => {
      try {
        await send("agent:setRule", {
          host: hostInput.value.trim(),
          mode: modeSelect.value,
          uaProfileId: profileSelect.value,
          enabled: true,
        });
        toast(t("common.saved"), "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  }, icon("plus", 14), t("rules.add"));

  const table = el("div", { class: "fx-group", style: { overflowX: "auto" } },
    el("table", { class: "rules-table" },
      el("thead", {},
        el("tr", {},
          el("th", {}, t("rules.host")),
          el("th", {}, t("rules.profile")),
          el("th", {}, t("rules.mode")),
          el("th", {}, t("rules.status")),
          el("th", {}, ""),
        ),
      ),
      el("tbody", {},
        ...(rules.length
          ? rules.map((rule) =>
              el("tr", {},
                el("td", { class: "mono-cell" }, rule.host),
                el("td", {}, profileName(rule.uaProfileId)),
                el("td", {}, rule.mode === "exact" ? t("popup.modeExact") : t("popup.modeSubdomains")),
                el("td", {},
                  el("input", {
                    type: "checkbox",
                    class: "switch",
                    checked: rule.enabled,
                    "aria-label": `${rule.host} — ${t("rules.status")}`,
                    onchange: async (event) => {
                      event.target.disabled = true;
                      try {
                        await send("agent:toggleRule", { host: rule.host });
                        render();
                      } catch (err) {
                        toast(err.message, "error");
                        render();
                      }
                    },
                  }),
                ),
                el("td", {},
                  el("button", {
                    type: "button",
                    class: "icon-btn outlined danger",
                    title: t("profiles.delete"),
                    "aria-label": `${t("profiles.delete")} ${rule.host}`,
                    onclick: async () => {
                      try {
                        await send("agent:removeRule", { host: rule.host });
                        render();
                      } catch (err) {
                        toast(err.message, "error");
                      }
                    },
                  }, icon("trash", 14)),
                ),
              ),
            )
          : [el("tr", {}, el("td", { colspan: "5", class: "empty" }, t("rules.empty")))]),
      ),
    ),
  );

  const importInput = el("input", {
    type: "file",
    accept: ".json",
    class: "input",
    style: { maxWidth: "260px" },
    onchange: async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await readFileAsText(file));
        const result = await send("agent:import", { rows: parsed.rules || parsed });
        toast(`+${result.added} / ${result.skipped} skipped`, "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  });

  content.replaceChildren(
    card(
      t("rules.addTitle"),
      "plus",
      t("rules.subtitle"),
      el("div", { class: "inline-form" },
        el("div", { class: "field" }, el("label", { class: "label" }, t("rules.host")), hostInput),
        el("div", { class: "field" }, el("label", { class: "label" }, t("rules.profile")), profileSelect),
        el("div", { class: "field" }, el("label", { class: "label" }, t("rules.mode")), modeSelect),
        el("div", { class: "field" }, addBtn),
      ),
    ),
    card(
      t("options.tabRules"),
      "globe",
      null,
      table,
      el("div", { class: "row wrap", style: { marginTop: "14px" } },
        el("button", {
          type: "button",
          class: "btn btn-sm",
          onclick: async () => {
            const data = await send("agent:export", {});
            download(`j-agent-rules-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
          },
        }, icon("download", 14), t("rules.export")),
        importInput,
      ),
    ),
  );
}

/* ------------------------------------------------------------ profiles tab */

async function renderProfiles() {
  const state = await send("agent:state", {});
  const profiles = state.profiles || [];
  let editingId = null;

  const nameInput = el("input", { class: "input", type: "text", placeholder: t("profiles.name") });
  const uaInput = el("textarea", { class: "input", placeholder: "Mozilla/5.0 (…) …" });
  const platformSelect = el("select", { class: "input" },
    ...PLATFORMS.map((platform) =>
      Object.assign(document.createElement("option"), {
        value: platform,
        textContent: platform,
      }),
    ),
  );
  const cancelBtn = el("button", {
    type: "button",
    class: "btn btn-ghost hidden",
    onclick: () => {
      editingId = null;
      nameInput.value = "";
      uaInput.value = "";
      cancelBtn.classList.add("hidden");
    },
  }, t("common.cancel"));

  const saveBtn = el("button", {
    type: "button",
    class: "btn btn-primary",
    onclick: async () => {
      try {
        await send("agent:saveProfile", {
          id: editingId,
          name: nameInput.value.trim() || t("profiles.new"),
          ua: uaInput.value.trim(),
          platform: platformSelect.value,
        });
        editingId = null;
        toast(t("common.saved"), "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  }, t("profiles.save"));

  const list = el("div", { class: "fx-group" },
    ...profiles.map((profile) =>
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text" },
          el("strong", {}, profile.name, profile.builtin ? el("span", { class: "badge badge-muted", style: { marginInlineStart: "8px" } }, "Built-in") : null),
          el("span", { class: "ua-mono" }, profile.ua),
        ),
        el("div", { class: "row", style: { flexWrap: "nowrap" } },
          el("button", {
            type: "button",
            class: "icon-btn outlined",
            title: t("common.edit"),
            "aria-label": `${t("common.edit")} ${profile.name}`,
            onclick: () => {
              editingId = profile.id;
              nameInput.value = profile.name;
              uaInput.value = profile.ua;
              platformSelect.value = profile.platform;
              cancelBtn.classList.remove("hidden");
              nameInput.focus();
            },
          }, icon("edit", 14)),
          profile.builtin
            ? el("button", {
                type: "button",
                class: "icon-btn outlined",
                title: t("profiles.reset"),
                "aria-label": `${t("profiles.reset")} ${profile.name}`,
                onclick: async () => {
                  try {
                    await send("agent:resetProfile", { id: profile.id });
                    toast(t("common.saved"), "success");
                    render();
                  } catch (err) {
                    toast(err.message, "error");
                  }
                },
              }, icon("refresh", 14))
            : el("button", {
                type: "button",
                class: "icon-btn outlined danger",
                title: t("profiles.delete"),
                "aria-label": `${t("profiles.delete")} ${profile.name}`,
                onclick: async () => {
                  try {
                    await send("agent:saveProfile", { _delete: true, id: profile.id });
                    render();
                  } catch (err) {
                    toast(err.message, "error");
                  }
                },
              }, icon("trash", 14)),
        ),
      ),
    ),
  );

  content.replaceChildren(
    card(
      t("profiles.new"),
      "plus",
      t("profiles.subtitle"),
      el("div", { class: "profile-form" },
        el("div", { class: "field" }, el("label", { class: "label" }, t("profiles.name")), nameInput),
        el("div", { class: "field" }, el("label", { class: "label" }, t("profiles.ua")), uaInput),
        el("div", { class: "row wrap", style: { alignItems: "flex-end" } },
          el("div", { class: "field grow", style: { marginBottom: "0" } }, el("label", { class: "label" }, t("profiles.platform")), platformSelect),
          cancelBtn,
          saveBtn,
        ),
      ),
    ),
    card(t("options.tabProfiles"), "user", null, list),
  );
}

/* --------------------------------------------------------- appearance tab */

function renderAppearance() {
  content.replaceChildren(
    card(
      t("options.tabAppearance"),
      "palette",
      t("appearance.themeHint"),
      el("div", { class: "fx-group" },
        el("div", { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("appearance.lang"))),
          el("div", { class: "row wrap" },
            el("label", { class: "radio" }, el("input", {
              type: "radio", name: "lang", checked: currentLang() === "en",
              onchange: () => saveAndRender({ lang: "en" }),
            }), " English"),
            el("label", { class: "radio" }, el("input", {
              type: "radio", name: "lang", checked: currentLang() === "fa",
              onchange: () => saveAndRender({ lang: "fa" }),
            }), " فارسی"),
          ),
        ),
        el("div", { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("appearance.theme"))),
          el("div", { class: "row wrap" },
            ...[["system", t("appearance.themeSystem")], ["dark", t("appearance.themeDark")], ["light", t("appearance.themeLight")]].map(
              ([value, label]) =>
                el("label", { class: "radio" }, el("input", {
                  type: "radio", name: "theme", checked: (settings.theme || "system") === value,
                  onchange: () => saveAndRender({ theme: value }),
                }), ` ${label}`),
            ),
          ),
        ),
        el("div", { class: "switch-row" },
          el("div", { class: "switch-text" },
            el("strong", {}, t("appearance.badge")),
            el("span", {}, t("appearance.badgeHint")),
          ),
          el("input", {
            type: "checkbox", class: "switch", checked: settings.badgeEnabled !== false,
            "aria-label": t("appearance.badge"),
            onchange: (event) => saveAndRender({ badgeEnabled: event.target.checked }),
          }),
        ),
        el("div", { class: "switch-row" },
          el("div", { class: "switch-text" },
            el("strong", {}, t("appearance.jsOverride")),
            el("span", {}, t("appearance.jsOverrideHint")),
          ),
          el("input", {
            type: "checkbox", class: "switch", checked: settings.jsOverride !== false,
            "aria-label": t("appearance.jsOverride"),
            onchange: (event) => saveAndRender({ jsOverride: event.target.checked }),
          }),
        ),
      ),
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
        row(t("about.version"), el("span", { class: "mono small" }, "1.1.0")),
        row(t("about.extensionId"), el("span", { class: "mono small" }, "jtools-agent@jdevloper.id")),
        row(t("about.engine"), el("span", { class: "mono small" }, "webRequest Header + Navigator JS Override")),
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

function renderSearchResults(q) {
  const lower = q.toLowerCase();
  const matches = TABS.filter((tab) => [tab.title(), ...tab.keywords()].join(" ").toLowerCase().includes(lower));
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
        el("div", { class: "row", style: { gap: "12px" } }, icon(tab.icon, 16), el("strong", {}, tab.title())),
        icon("chevron", 15)),
      ),
    ),
  );
}

async function saveAndRender(patch) {
  try {
    settings = await send("settings:set", patch);
    if (patch.lang) setLang(patch.lang);
    if (patch.theme) applyTheme(patch.theme, { surface: "options" });
    toast(t("common.saved"), "success");
    render();
  } catch (err) {
    toast(err.message, "error");
  }
}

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

  if (activeTab === "rules") renderRules();
  else if (activeTab === "profiles") renderProfiles();
  else if (activeTab === "appearance") renderAppearance();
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
  saveAndRender({ theme: next });
});

(async () => {
  settings = await send("settings:get", {});
  if (settings.lang) setLang(settings.lang);
  applyTheme(settings.theme || "system", { surface: "options" });
  render();
})().catch((err) => {
  content.replaceChildren(el("p", { class: "muted" }, err.message));
});
