/** J App Detector — Firefox-native Settings page logic. */
import { el, send, toast, applyTheme, resolvedThemeScheme, timeAgo, formatNum, readFileAsText, icon, wireSettingsSearch } from "../shared/ui.js";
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
let activeTab = "detection";
let searchQuery = "";

const TABS = [
  { id: "detection", icon: "cpu", group: 1, title: () => t("options.tabDetection"), keywords: () => [t("detection.enable"), t("detection.minConfidence"), t("appearance.lang"), t("appearance.theme"), "theme", "dark", "light", "language"] },
  { id: "database", icon: "database", group: 1, title: () => t("options.tabDatabase"), keywords: () => [t("database.import"), t("database.reset"), "wappalyzer", "fingerprints", "json"] },
  { id: "cve", icon: "shield", group: 1, title: () => t("options.tabCve"), keywords: () => [t("cve.enable"), t("cve.apiKey"), t("cve.clearCache"), "nvd", "vulnerabilities", "security"] },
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

async function saveSettings(patch) {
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

/* ---------------------------------------------------------- detection tab */

function renderDetection() {
  const confidenceInput = el("input", {
    class: "input",
    type: "number",
    min: "0",
    max: "0.9",
    step: "0.1",
    value: String(settings.minConfidence ?? 0),
    style: { maxWidth: "110px" },
    "aria-label": t("detection.minConfidence"),
    onchange: (event) => saveSettings({ minConfidence: Math.min(0.9, Math.max(0, Number(event.target.value) || 0)) }),
  });

  content.replaceChildren(
    card(
      t("options.tabDetection"),
      "cpu",
      null,
      el("div", { class: "fx-group" },
        switchRow(t("detection.enable"), t("detection.enableHint"), settings.enabled !== false,
          (checked) => saveSettings({ enabled: checked })),
        el("div", { class: "switch-row" },
          el("div", { class: "switch-text" },
            el("strong", {}, t("detection.minConfidence")),
            el("span", {}, t("detection.minConfidenceHint")),
          ),
          confidenceInput,
        ),
      ),
    ),
    card(
      t("appearance.title"),
      "palette",
      t("appearance.hint"),
      el("div", { class: "fx-group" },
        el("div", { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("appearance.lang"))),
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
          el("div", { class: "switch-text" }, el("strong", {}, t("appearance.theme"))),
          el("div", { class: "row wrap" },
            ...[["system", t("appearance.themeSystem")], ["dark", t("appearance.themeDark")], ["light", t("appearance.themeLight")]].map(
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
  );
}

/* ---------------------------------------------------------- database tab */

async function renderDatabase() {
  const lang = currentLang();
  const status = await send("db:status", {});
  const fileInput = el("input", {
    type: "file",
    accept: ".json,application/json",
    class: "input",
    style: { maxWidth: "340px" },
    onchange: async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        const json = JSON.parse(await readFileAsText(file));
        const result = await send("db:import", { json });
        toast(`${t("common.saved")} (${formatNum(result.technologyCount, lang)})`, "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  });

  content.replaceChildren(
    card(
      t("options.tabDatabase"),
      "database",
      t("database.subtitle"),
      el("div", { class: "db-status-grid" },
        el("div", { class: "db-status-cell" },
          el("span", { class: "cell-label" }, t("database.source")),
          el("span", { class: "cell-value" }, status.source === "imported" ? t("database.imported") : t("database.bundled")),
        ),
        el("div", { class: "db-status-cell" },
          el("span", { class: "cell-label" }, t("database.count")),
          el("span", { class: "cell-value" }, formatNum(status.technologyCount || 0, lang)),
        ),
        el("div", { class: "db-status-cell" },
          el("span", { class: "cell-label" }, t("database.importedAt")),
          el("span", { class: "cell-value" }, status.importedAt ? timeAgo(status.importedAt, lang) : t("common.none")),
        ),
      ),
      el("div", { class: "row wrap", style: { marginTop: "12px" } },
        fileInput,
        el("button", {
          type: "button",
          class: "btn btn-sm",
          onclick: async () => {
            try {
              await send("db:reset", {});
              toast(t("common.saved"), "success");
              render();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        }, icon("refresh", 14), t("database.reset")),
      ),
    ),
  );
}

/* --------------------------------------------------------------- cve tab */

function renderCve() {
  const keyInput = el("input", {
    class: "input",
    type: "password",
    placeholder: "NVD API Key",
    value: settings.nvdApiKey || "",
    style: { maxWidth: "260px" },
    dir: "ltr",
    "aria-label": t("cve.apiKey"),
    onchange: (event) => saveSettings({ nvdApiKey: event.target.value.trim() }),
  });

  content.replaceChildren(
    card(
      t("options.tabCve"),
      "shield",
      null,
      el("div", { class: "fx-group" },
        switchRow(t("cve.enable"), t("cve.enableHint"), settings.cveEnabled !== false,
          (checked) => saveSettings({ cveEnabled: checked })),
        el("div", { class: "switch-row" },
          el("div", { class: "switch-text" },
            el("strong", {}, t("cve.apiKey")),
            el("span", {}, t("cve.apiKeyHint")),
          ),
          keyInput,
        ),
        el("div", { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("cve.clearCache"))),
          el("button", {
            type: "button",
            class: "btn btn-sm",
            onclick: async () => {
              try {
                await send("cve:clearCache", {});
                toast(t("cve.cacheCleared"), "success");
              } catch (err) {
                toast(err.message, "error");
              }
            },
          }, icon("trash", 14), t("cve.clearCache")),
        ),
      ),
    ),
  );
}

/* -------------------------------------------------------------- about tab */

function renderAbout() {
  content.replaceChildren(
    card(
      t("app.name"),
      "info",
      null,
      el("div", { class: "row", style: { alignItems: "center", gap: "16px" } },
        el("img", { class: "about-logo", src: "../assets/icons/icon-96.png", alt: "" }),
        el("div", {},
          el("p", { class: "muted", style: { margin: "0 0 8px", lineHeight: "1.7" } }, t("about.text")),
          el("p", { class: "small soft", style: { margin: 0 } }, `${t("about.license")} — ${t("app.family")}`),
        ),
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

  if (activeTab === "detection") renderDetection();
  else if (activeTab === "database") renderDatabase();
  else if (activeTab === "cve") renderCve();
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
