import {
  send,
  el,
  icon,
  applyTheme,
  resolvedThemeScheme,
  toast,
  formatNum,
  wireSettingsSearch,
} from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { BUNDLED_FONTS } from "../modules/fonts.js";
import { STRINGS } from "../strings.js";

const $ = (id) => document.getElementById(id);
const { t, setLang, currentLang } = createI18n(STRINGS, "en");

let settings = null;
let activeTab = "general";
let searchQuery = "";

const TABS = [
  { id: "general", labelKey: "navGeneral", icon: "settings" },
  { id: "rules", labelKey: "navRules", icon: "globe" },
  { id: "appearance", labelKey: "navAppearance", icon: "palette" },
  { id: "about", labelKey: "navAbout", icon: "info", sepBefore: true },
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

function switchRow(title, hint, checked, onchange) {
  return el(
    "div",
    { class: "switch-row" },
    el("div", { class: "switch-text" }, el("strong", {}, title), hint ? el("span", { class: "hint" }, hint) : null),
    el("input", {
      type: "checkbox",
      class: "switch",
      checked,
      "aria-label": title,
      onchange: (e) => onchange(e.target.checked),
    }),
  );
}

async function save(patch) {
  settings = await send("settings:set", patch);
  if (patch.lang) setLang(settings.lang);
  if (patch.theme) applyTheme(settings.theme, { surface: "options" });
  toast(t("saved"), "success");
  render();
}

function previewFamilyFor(fontId) {
  if (fontId === "dastkhat") return '"JFontDastkhatPreview", "Vazirmatn", serif';
  if (fontId === "editorial-serif") return 'Georgia, "Times New Roman", serif';
  if (fontId === "mono-code") return "var(--mono)";
  if (fontId === "system-sans") return "system-ui, -apple-system, sans-serif";
  return '"Vazirmatn", system-ui, sans-serif';
}

function renderGeneral() {
  const lang = currentLang();
  const globalOn = settings.enabled === true;
  const aiOn = settings.enableOnAiSites !== false;
  const isActiveMode = globalOn || aiOn;

  const fontSelect = el(
    "select",
    {
      "aria-label": t("defaultFont"),
      onchange: (e) => save({ defaultFontId: e.target.value }),
    },
    ...BUNDLED_FONTS.map((f) =>
      el("option", { value: f.id, selected: settings.defaultFontId === f.id }, f.label),
    ),
  );

  const scaleSlider = el(
    "div",
    { class: "slider-control" },
    el("input", {
      type: "range",
      min: "80",
      max: "150",
      step: "5",
      value: String(settings.scalePercent || 100),
      "aria-label": t("scaleLabel"),
      onchange: (e) => save({ scalePercent: Number(e.target.value) }),
    }),
    el("strong", { class: "mono" }, `${formatNum(settings.scalePercent || 100, lang)}%`),
  );

  const lhSlider = el(
    "div",
    { class: "slider-control" },
    el("input", {
      type: "range",
      min: "1.2",
      max: "2.2",
      step: "0.1",
      value: String(settings.lineHeight || 1.6),
      "aria-label": t("lineHeightLabel"),
      onchange: (e) => save({ lineHeight: Number(e.target.value) }),
    }),
    el("strong", { class: "mono" }, String(settings.lineHeight || 1.6)),
  );

  const previewStyle = {
    fontFamily: previewFamilyFor(settings.defaultFontId),
    fontSize: `${Math.round((15 * (settings.scalePercent || 100)) / 100)}px`,
    lineHeight: String(settings.lineHeight || 1.6),
  };

  return [
    card(
      t("navGeneral"),
      "settings",
      null,
      el(
        "div",
        { class: "fx-group" },
        el(
          "div",
          { class: "fx-status-row" },
          el(
            "div",
            { class: "fx-status-indicator" },
            el("span", { class: `fx-status-dot ${isActiveMode ? "" : "off"}` }, icon(isActiveMode ? "check" : "close", 12)),
            el("span", {}, globalOn ? t("activeTitle") : aiOn ? t("selectiveAiTitle") : t("pausedTitle")),
          ),
        ),
        switchRow(t("aiDefaultEnable"), t("aiDefaultEnableHint"), aiOn, (v) => save({ enableOnAiSites: v })),
        switchRow(t("globalEnable"), t("globalEnableHint"), globalOn, (v) => save({ enabled: v })),
        el(
          "div",
          { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("defaultFont")), el("span", { class: "hint" }, t("defaultFontHint"))),
          fontSelect,
        ),
        el(
          "div",
          { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("scaleLabel")), el("span", { class: "hint" }, t("scaleHint"))),
          scaleSlider,
        ),
        el(
          "div",
          { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("lineHeightLabel")), el("span", { class: "hint" }, t("lineHeightHint"))),
          lhSlider,
        ),
        switchRow(t("preserveCode"), t("preserveCodeHint"), settings.preserveCode !== false, (v) => save({ preserveCode: v })),
        switchRow(t("preserveIcons"), t("preserveIconsHint"), settings.preserveIcons !== false, (v) => save({ preserveIcons: v })),
      ),
    ),
    card(
      t("previewTitle"),
      "sparkles",
      t("previewSub"),
      el(
        "div",
        { class: "fx-group" },
        el(
          "div",
          { class: "font-preview-box", style: previewStyle },
          el("p", { class: "font-preview-fa", text: t("previewSampleFa") }),
          el("p", { class: "font-preview-en", text: t("previewSampleEn") }),
        ),
      ),
    ),
  ];
}

function renderRules() {
  const hostInput = el("input", { type: "text", placeholder: t("domainPlaceholder") });
  const fontSel = el(
    "select",
    {},
    ...BUNDLED_FONTS.map((f) => el("option", { value: f.id }, f.name)),
  );
  const modeSel = el(
    "select",
    {},
    el("option", { value: "subdomains" }, t("modeSubdomains")),
    el("option", { value: "exact" }, t("modeExact")),
  );

  const addCard = card(
    t("addRuleTitle"),
    "plus",
    t("addRuleDesc"),
    el(
      "div",
      { class: "fx-group" },
      el(
        "div",
        { class: "add-rule-grid" },
        el("div", { class: "field" }, el("label", {}, t("domainLabel")), hostInput),
        el("div", { class: "field" }, el("label", {}, t("defaultFont")), fontSel),
        el("div", { class: "field" }, el("label", {}, t("modeLabel")), modeSel),
        el(
          "button",
          {
            type: "button",
            class: "btn btn-primary",
            onclick: async () => {
              const host = hostInput.value.trim();
              if (!host) return;
              try {
                await send("font:setRule", { host, fontId: fontSel.value, mode: modeSel.value, enabled: true });
                hostInput.value = "";
                settings = await send("settings:get", {});
                toast(t("saved"), "success");
                render();
              } catch (err) {
                toast(err.message, "error");
              }
            },
          },
          icon("plus", 14),
          t("addRuleBtn"),
        ),
      ),
    ),
  );

  const rules = settings.rules || [];
  let listNode;
  if (!rules.length) {
    listNode = el("div", { class: "fx-group" }, el("div", { class: "empty", text: t("noRules") }));
  } else {
    const tbody = el("tbody");
    for (const rule of rules) {
      const preset = BUNDLED_FONTS.find((f) => f.id === rule.fontId);
      tbody.append(
        el(
          "tr",
          {},
          el("td", { class: "mono" }, rule.host),
          el("td", {}, preset?.name || rule.fontId),
          el("td", {}, rule.mode === "exact" ? t("modeExact") : t("modeSubdomains")),
          el(
            "td",
            {},
            el("input", {
              type: "checkbox",
              class: "switch",
              checked: rule.enabled !== false,
              onchange: async () => {
                await send("font:toggleSite", { host: rule.host });
                settings = await send("settings:get", {});
                render();
              },
            }),
          ),
          el(
            "td",
            {},
            el(
              "button",
              {
                type: "button",
                class: "icon-btn outlined",
                title: "Delete",
                onclick: async () => {
                  await send("font:removeRule", { host: rule.host });
                  settings = await send("settings:get", {});
                  render();
                },
              },
              icon("trash", 14),
            ),
          ),
        ),
      );
    }
    listNode = el(
      "div",
      { class: "fx-group" },
      el(
        "table",
        { class: "rules-table" },
        el("thead", {}, el("tr", {}, el("th", {}, t("domainLabel")), el("th", {}, t("defaultFont")), el("th", {}, t("modeLabel")), el("th", {}, ""), el("th", {}, ""))),
        tbody,
      ),
    );
  }

  return [addCard, card(t("rulesTitle"), "globe", null, listNode)];
}

function renderAppearance() {
  return [
    card(
      t("appearanceTitle"),
      "palette",
      t("appearanceHint"),
      el(
        "div",
        { class: "fx-group" },
        el(
          "div",
          { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("langLabel"))),
          el(
            "div",
            { class: "row wrap" },
            el("label", { class: "radio" }, el("input", { type: "radio", name: "lang", checked: currentLang() === "en", onchange: () => save({ lang: "en" }) }), " English"),
            el("label", { class: "radio" }, el("input", { type: "radio", name: "lang", checked: currentLang() === "fa", onchange: () => save({ lang: "fa" }) }), " فارسی"),
          ),
        ),
        el(
          "div",
          { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("themeLabel"))),
          el(
            "div",
            { class: "row wrap" },
            ...[
              ["system", t("themeSystem")],
              ["dark", t("themeDark")],
              ["light", t("themeLight")],
            ].map(([value, label]) =>
              el("label", { class: "radio" }, el("input", { type: "radio", name: "theme", checked: (settings.theme || "system") === value, onchange: () => save({ theme: value }) }), ` ${label}`),
            ),
          ),
        ),
      ),
    ),
  ];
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
      el("p", { class: "card-desc" }, t("aboutLead")),
      el(
        "div",
        { class: "fx-group" },
        kvRow(t("versionLabel"), el("span", { class: "mono small" }, "1.1.0")),
        kvRow(t("extensionIdLabel"), el("span", { class: "mono small" }, "jtools-font@jdevloper.id")),
        kvRow(t("engineLabel"), el("span", { class: "mono small" }, "Local @font-face (Vazirmatn / Dastkhat) + Per-Site Rules")),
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

function applySearch() {
  const q = searchQuery.toLowerCase();
  const cards = $("content").querySelectorAll("[data-search-card]");
  let visible = 0;
  for (const c of cards) {
    const match = !q || c.textContent.toLowerCase().includes(q);
    c.classList.toggle("hidden", !match);
    if (match) visible++;
  }
  const empty = $("content").querySelector(".search-empty-state");
  if (empty) empty.remove();
  if (q && visible === 0) $("content").append(el("div", { class: "card empty search-empty-state", text: t("noMatches") }));
}

function render() {
  $("app-name").textContent = t("appName");
  $("app-family").textContent = t("appFamily");
  document.title = `${t("appName")} — ${t("settings")}`;
  $("settings-search").placeholder = t("findInSettings");
  $("search-icon").replaceChildren(icon("search", 15));
  $("settings-search-clear").replaceChildren(icon("close", 14));

  const scheme = resolvedThemeScheme(settings.theme);
  const tLabel = settings.theme === "system" ? t("themeSystem") : settings.theme === "dark" ? t("themeDark") : t("themeLight");
  $("theme-toggle").replaceChildren(icon(scheme === "dark" ? "moon" : "sun", 15), el("span", { text: tLabel }));

  const nav = $("nav");
  nav.replaceChildren();
  for (const tab of TABS) {
    if (tab.sepBefore) nav.append(el("hr", { class: "nav-sep" }));
    nav.append(
      el(
        "button",
        {
          type: "button",
          class: tab.id === activeTab ? "active" : "",
          onclick: () => {
            activeTab = tab.id;
            render();
          },
        },
        icon(tab.icon, 16),
        el("span", { text: t(tab.labelKey) }),
      ),
    );
  }

  const curTab = TABS.find((x) => x.id === activeTab) || TABS[0];
  $("page-icon").replaceChildren(icon(curTab.icon, 20));
  $("page-title").textContent = t(curTab.labelKey);
  $("page-subtitle").textContent = activeTab === "general" ? t("appTagline") : "";

  const content = $("content");
  content.replaceChildren();
  let nodes = [];
  if (activeTab === "general") nodes = renderGeneral();
  else if (activeTab === "rules") nodes = renderRules();
  else if (activeTab === "appearance") nodes = renderAppearance();
  else nodes = renderAbout();
  for (const n of nodes) content.append(n);
  applySearch();
}

async function boot() {
  settings = await send("settings:get", {});
  setLang(settings?.lang || "en");
  applyTheme(settings?.theme || "system", { surface: "options" });

  $("theme-toggle").addEventListener("click", () => {
    const order = ["system", "dark", "light"];
    const next = order[(order.indexOf(settings.theme || "system") + 1) % order.length];
    save({ theme: next });
  });

  wireSettingsSearch({
    inputEl: $("settings-search"),
    clearEl: $("settings-search-clear"),
    onSearch: (q) => {
      searchQuery = q;
      applySearch();
    },
  });

  render();
}

boot();
