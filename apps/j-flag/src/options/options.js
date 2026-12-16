import {
  send,
  el,
  icon,
  applyTheme,
  resolvedThemeScheme,
  toast,
  formatNum,
  timeAgo,
  wireSettingsSearch,
} from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const appNameEl = document.getElementById("app-name");
const appFamilyEl = document.getElementById("app-family");
const navEl = document.getElementById("nav");
const pageIconEl = document.getElementById("page-icon");
const pageTitleEl = document.getElementById("page-title");
const pageSubtitleEl = document.getElementById("page-subtitle");
const themeToggleBtn = document.getElementById("theme-toggle");
const searchIconEl = document.getElementById("search-icon");
const searchInput = document.getElementById("settings-search");
const searchClearBtn = document.getElementById("settings-search-clear");
const contentEl = document.getElementById("content");

const { t, setLang, currentLang } = createI18n(STRINGS, "en");
let settings = { lang: "en", theme: "system", displayMode: "flag" };
let dbStatus = { meta: null, backups: [] };
let activeTab = "general";
let searchQuery = "";

const TABS = [
  { id: "general", labelKey: "navGeneral", icon: "settings", subtitleKey: "appSubtitle" },
  { id: "database", labelKey: "navDatabase", icon: "database", subtitleKey: "dbCardDesc" },
  { id: "about", labelKey: "navAbout", icon: "info", subtitleKey: "appTagline", sepBefore: true },
];

function card(title, iconName, subtitle, ...body) {
  return el(
    "section",
    { class: "card", "data-search-card": "" },
    el("h3", {}, iconName ? icon(iconName, 17) : null, title),
    subtitle ? el("p", { class: "card-sub" }, subtitle) : null,
    ...body,
  );
}

function applySearchFilter() {
  const q = searchQuery.toLowerCase();
  const cards = contentEl.querySelectorAll("[data-search-card]");
  let visible = 0;
  for (const node of cards) {
    const match = !q || node.textContent.toLowerCase().includes(q);
    node.classList.toggle("hidden", !match);
    if (match) visible++;
  }
  const existingEmpty = contentEl.querySelector(".search-empty-state");
  if (existingEmpty) existingEmpty.remove();
  if (q && visible === 0) {
    contentEl.append(el("div", { class: "card empty search-empty-state", text: t("noMatches") }));
  }
}

function renderThemeButton() {
  const scheme = resolvedThemeScheme(settings.theme);
  const label =
    settings.theme === "system"
      ? t("themeSyncActive")
      : settings.theme === "dark"
        ? t("themeDark")
        : t("themeLight");
  themeToggleBtn.replaceChildren(
    icon(scheme === "dark" ? "moon" : "sun", 15),
    el("span", { text: label }),
  );
}

function renderSidebar() {
  appNameEl.textContent = t("appName");
  appFamilyEl.textContent = t("appFamily");
  document.title = `${t("appName")} — ${t("settings")}`;
  searchInput.placeholder = t("findInSettings");
  searchIconEl.replaceChildren(icon("search", 15));
  searchClearBtn.replaceChildren(icon("close", 14));

  navEl.replaceChildren();
  for (const tab of TABS) {
    if (tab.sepBefore) navEl.append(el("hr", { class: "nav-sep" }));
    navEl.append(
      el(
        "button",
        {
          type: "button",
          class: tab.id === activeTab ? "active" : "",
          onclick: () => {
            activeTab = tab.id;
            renderSidebar();
            renderPage();
          },
        },
        icon(tab.icon, 16),
        el("span", { text: t(tab.labelKey) }),
      ),
    );
  }
}

async function saveSettings(patch) {
  settings = await send("settings:set", patch);
  if (patch.lang) setLang(settings.lang);
  if (patch.theme) applyTheme(settings.theme, { surface: "options" });
  renderSidebar();
  renderThemeButton();
  renderPage();
}

function renderGeneral() {
  const displayCard = card(
    t("displayTitle"),
    "flag",
    t("displayDesc"),
    el(
      "div",
      { class: "fx-group" },
      el(
        "div",
        { class: "switch-row" },
        el(
          "div",
          { class: "switch-text" },
          el("strong", { text: t("displayMode") }),
          el("span", { class: "hint", text: t("displayModeDesc") }),
        ),
        el(
          "div",
          { class: "row wrap" },
          ...[
            ["flag", t("modeFlag")],
            ["badge", t("modeBadge")],
          ].map(([value, label]) =>
            el(
              "label",
              { class: "radio" },
              el("input", {
                type: "radio",
                name: "displayMode",
                checked: (settings.displayMode || "flag") === value,
                onchange: () => saveSettings({ displayMode: value }),
              }),
              ` ${label}`,
            ),
          ),
        ),
      ),
      el(
        "div",
        { class: "switch-row" },
        el(
          "div",
          { class: "switch-text" },
          el("strong", { text: t("dnsCache") }),
          el("span", { class: "hint", text: t("dnsCacheDesc") }),
        ),
        el("span", { class: "badge", text: t("dnsCacheVal") }),
      ),
    ),
  );

  const uiCard = card(
    t("interfaceTitle"),
    "palette",
    t("interfaceDesc"),
    el(
      "div",
      { class: "fx-group" },
      el(
        "div",
        { class: "switch-row" },
        el(
          "div",
          { class: "switch-text" },
          el("strong", { text: t("langLabel") }),
          el("span", { class: "hint", text: t("langDesc") }),
        ),
        el(
          "div",
          { class: "row wrap" },
          el(
            "label",
            { class: "radio" },
            el("input", {
              type: "radio",
              name: "lang",
              checked: currentLang() === "en",
              onchange: () => saveSettings({ lang: "en" }),
            }),
            " English",
          ),
          el(
            "label",
            { class: "radio" },
            el("input", {
              type: "radio",
              name: "lang",
              checked: currentLang() === "fa",
              onchange: () => saveSettings({ lang: "fa" }),
            }),
            " فارسی",
          ),
        ),
      ),
      el(
        "div",
        { class: "switch-row" },
        el(
          "div",
          { class: "switch-text" },
          el("strong", { text: t("themeLabel") }),
          el("span", { class: "hint", text: t("themeDesc") }),
        ),
        el(
          "div",
          { class: "row wrap" },
          ...[
            ["system", t("themeAuto")],
            ["dark", t("themeDark")],
            ["light", t("themeLight")],
          ].map(([value, label]) =>
            el(
              "label",
              { class: "radio" },
              el("input", {
                type: "radio",
                name: "theme",
                checked: (settings.theme || "system") === value,
                onchange: () => saveSettings({ theme: value }),
              }),
              ` ${label}`,
            ),
          ),
        ),
      ),
    ),
  );

  return [displayCard, uiCard];
}

function renderDatabase() {
  const lang = currentLang();
  const meta = dbStatus.meta || { source: "Built-in", total: 0, updatedAt: Date.now() };

  const fileInput = el("input", {
    type: "file",
    accept: ".csv,text/csv,text/plain",
    class: "db-file-input",
    onchange: async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      const res = await send("db:importCsv", { text, filename: file.name });
      e.target.value = "";
      if (res?.ok) {
        toast(t("importOk", { n: formatNum(res.count, lang) }), "success");
        dbStatus = await send("db:status", {});
        renderPage();
      } else {
        toast(t("importErr"), "error");
      }
    },
  });

  const updateBtn = el(
    "button",
    {
      type: "button",
      class: "btn btn-primary btn-sm",
      onclick: async () => {
        updateBtn.disabled = true;
        updateBtn.textContent = t("updating");
        const res = await send("db:updateDbIp", {});
        updateBtn.disabled = false;
        if (res?.ok) {
          toast(t("updatedOk"), "success");
          dbStatus = await send("db:status", {});
          renderPage();
        } else {
          toast(t("updateErr"), "error");
          updateBtn.replaceChildren(icon("download", 14), el("span", { text: t("updateDbIp") }));
        }
      },
    },
    icon("download", 14),
    el("span", { text: t("updateDbIp") }),
  );

  const importBtn = el(
    "button",
    {
      type: "button",
      class: "btn btn-sm",
      onclick: () => fileInput.click(),
    },
    icon("upload", 14),
    el("span", { text: t("importCsv") }),
  );

  const statusCard = card(
    t("dbCardTitle"),
    "database",
    t("dbCardDesc"),
    el(
      "div",
      { class: "fx-group" },
      el(
        "div",
        { class: "db-stat-grid" },
        el("div", { class: "db-stat-box" }, el("span", { class: "small soft", text: t("dbSource") }), el("strong", { text: meta.source })),
        el("div", { class: "db-stat-box" }, el("span", { class: "small soft", text: t("dbRanges") }), el("strong", { text: formatNum(meta.total || 0, lang) })),
        el("div", { class: "db-stat-box" }, el("span", { class: "small soft", text: t("dbUpdated") }), el("strong", { text: timeAgo(meta.updatedAt, lang) })),
      ),
    ),
  );

  const actionsCard = card(
    t("dbActionsTitle"),
    "refresh",
    t("dbActionsDesc"),
    el(
      "div",
      { class: "fx-group" },
      el(
        "div",
        { class: "switch-row" },
        el(
          "div",
          { class: "switch-text" },
          el("strong", { text: t("updateDbIp") }),
          el("span", { class: "hint", text: t("dbFormatHint") }),
        ),
        el("div", { class: "db-actions-bar" }, updateBtn, importBtn, fileInput),
      ),
    ),
  );

  const backupList = el("div", { class: "fx-group" });
  if (!dbStatus.backups || dbStatus.backups.length === 0) {
    backupList.append(el("div", { class: "empty", text: t("noBackups") }));
  } else {
    for (const b of dbStatus.backups) {
      backupList.append(
        el(
          "div",
          { class: "switch-row" },
          el(
            "div",
            { class: "switch-text" },
            el("strong", { text: b.meta.source }),
            el("span", {
              class: "hint",
              text: `${formatNum(b.meta.total || 0, lang)} · ${timeAgo(b.meta.updatedAt, lang)}`,
            }),
          ),
          el(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              onclick: async () => {
                const res = await send("db:restoreBackup", { index: b.index });
                if (res?.ok) {
                  toast(t("restoredOk"), "success");
                  dbStatus = await send("db:status", {});
                  renderPage();
                }
              },
            },
            icon("refresh", 14),
            el("span", { text: t("restore") }),
          ),
        ),
      );
    }
  }

  const backupsCard = card(t("backupsTitle"), "shield", t("backupsDesc"), backupList);

  return [statusCard, actionsCard, backupsCard];
}

function renderAbout() {
  const kvRow = (label, valueEl) =>
    el(
      "div",
      { class: "switch-row" },
      el("div", { class: "switch-text" }, el("strong", {}, label)),
      valueEl,
    );

  return [
    el(
      "section",
      { class: "card", "data-search-card": "" },
      el("div", { class: "card-title" }, el("h3", {}, icon("info", 16), t("aboutTitle"))),
      el("p", { class: "card-desc" }, `${t("aboutLead")} ${t("cdnNote")}`),
      el(
        "div",
        { class: "fx-group" },
        kvRow(t("versionLabel"), el("span", { class: "mono small" }, "1.3.0")),
        kvRow(t("extensionIdLabel"), el("span", { class: "mono small" }, "jtools-flag@jdevloper.id")),
        kvRow(t("engineLabel"), el("span", { class: "mono small" }, "DB-IP Lite + RIPE/ipwho.is ASN + BGP Tools")),
        kvRow(
          t("repositoryLabel"),
          el(
            "a",
            {
              class: "mono small",
              href: "https://github.com/javadalmasi/J-Tools",
              target: "_blank",
              rel: "noreferrer noopener",
            },
            "github.com/javadalmasi/J-Tools",
          ),
        ),
        kvRow(t("licenseLabel"), el("span", { class: "small" }, t("aboutLicense"))),
      ),
    ),
  ];
}

function renderPage() {
  const tab = TABS.find((x) => x.id === activeTab) || TABS[0];
  pageIconEl.replaceChildren(icon(tab.icon, 20));
  pageTitleEl.textContent = t(tab.labelKey);
  pageSubtitleEl.textContent = t(tab.subtitleKey);

  contentEl.replaceChildren();
  let nodes = [];
  if (activeTab === "general") nodes = renderGeneral();
  else if (activeTab === "database") nodes = renderDatabase();
  else nodes = renderAbout();

  for (const n of nodes) contentEl.append(n);
  applySearchFilter();
}

async function init() {
  settings = await send("settings:get", {});
  dbStatus = await send("db:status", {});
  setLang(settings?.lang || "en");
  applyTheme(settings?.theme || "system", { surface: "options" });

  themeToggleBtn.addEventListener("click", async () => {
    const order = ["system", "dark", "light"];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    await saveSettings({ theme: next });
  });

  wireSettingsSearch({
    inputEl: searchInput,
    clearEl: searchClearBtn,
    onSearch: (q) => {
      searchQuery = q;
      applySearchFilter();
    },
  });

  renderSidebar();
  renderThemeButton();
  renderPage();
}

init();
