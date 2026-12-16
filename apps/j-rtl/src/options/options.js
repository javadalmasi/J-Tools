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

const $ = (id) => document.getElementById(id);
const { t, setLang, currentLang } = createI18n(STRINGS, "en");

let settings = null;
let jfontInfo = null;
let activeTab = "general";
let searchQuery = "";
let draftHost = "";
let draftMode = "subdomains";
let draftCss = "";

const TABS = [
  { id: "general", labelKey: "navGeneral", icon: "sliders" },
  { id: "sites", labelKey: "navSites", icon: "sparkles" },
  { id: "custom", labelKey: "navCustom", icon: "code" },
  { id: "updates", labelKey: "navUpdates", icon: "refresh" },
  { id: "font", labelKey: "navFont", icon: "link" },
  { id: "appearance", labelKey: "navAppearance", icon: "palette" },
  { id: "about", labelKey: "navAbout", icon: "info", sepBefore: true },
];

function card(title, iconName, subtitle, ...body) {
  return el(
    "section",
    { class: "card", "data-search-card": "" },
    el("div", { class: "card-title" }, el("h3", {}, iconName ? icon(iconName, 17) : null, title)),
    subtitle ? el("p", { class: "card-desc" }, subtitle) : null,
    ...body,
  );
}

function switchRow(title, hint, checked, onchange) {
  return el(
    "div",
    { class: "switch-row" },
    el("div", { class: "switch-text" }, el("strong", {}, title), hint ? el("span", {}, hint) : null),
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

function renderGeneral() {
  const isOn = settings.enabled !== false;
  return [
    card(
      t("navGeneral"),
      "sliders",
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
            el("span", { class: `fx-status-dot ${isOn ? "" : "off"}` }, icon(isOn ? "check" : "close", 12)),
            el("span", {}, isOn ? t("on") : t("off")),
          ),
        ),
        switchRow(t("globalEnable"), t("globalEnableHint"), isOn, (v) => save({ enabled: v })),
        switchRow(t("autoRtl"), t("autoRtlHint"), settings.autoRTL !== false, (v) => save({ autoRTL: v })),
        switchRow(t("preserveCode"), t("preserveCodeHint"), settings.preserveCodeLtr !== false, (v) => save({ preserveCodeLtr: v })),
        switchRow(t("preserveMath"), t("preserveMathHint"), settings.preserveMathLtr !== false, (v) => save({ preserveMathLtr: v })),
        switchRow(t("debugMode"), t("debugModeHint"), Boolean(settings.debugMode), (v) => save({ debugMode: v })),
      ),
    ),
  ];
}

function renderSites() {
  const profiles = settings.effectiveProfiles || [];
  return [
    card(
      t("navSites"),
      "sparkles",
      t("sitesDesc"),
      el(
        "div",
        { class: "platform-grid" },
        ...profiles.map((p) =>
          el(
            "div",
            { class: "platform-tile" },
            el(
              "div",
              { class: "platform-meta" },
              el("span", { class: "platform-dot", style: { background: p.color || "#10a37f" } }),
              el(
                "div",
                { class: "platform-text" },
                el("strong", {}, p.name),
                el("span", { class: "ltr" }, (p.hosts || []).join(", ")),
              ),
            ),
            el("input", {
              type: "checkbox",
              class: "switch",
              checked: p.enabled !== false,
              "aria-label": p.name,
              onchange: async () => {
                const res = await send("rtl:toggleProfile", { id: p.id });
                settings.effectiveProfiles = res.effectiveProfiles;
                toast(t("saved"), "success");
              },
            }),
          ),
        ),
      ),
    ),
  ];
}

function renderCustomSites() {
  const hostInput = el("input", {
    type: "text",
    dir: "ltr",
    placeholder: t("domainPlaceholder"),
    value: draftHost,
  });
  const modeSel = el(
    "select",
    {},
    el("option", { value: "subdomains", selected: draftMode === "subdomains" }, t("modeSubdomains")),
    el("option", { value: "exact", selected: draftMode === "exact" }, t("modeExact")),
  );
  const cssArea = el("textarea", {
    class: "custom-css-editor",
    dir: "ltr",
    placeholder: t("customCssPlaceholder"),
    value: draftCss,
  });
  cssArea.value = draftCss;

  const addCard = card(
    t("customTitle"),
    "code",
    t("customDesc"),
    el(
      "div",
      { class: "fx-group" },
      el(
        "div",
        { class: "custom-site-form" },
        el(
          "div",
          { class: "custom-site-row" },
          el("div", { class: "field" }, el("label", { class: "label" }, t("domainLabel")), hostInput),
          el("div", { class: "field" }, el("label", { class: "label" }, t("modeLabel")), modeSel),
        ),
        el("div", { class: "field", style: { marginBottom: "0" } },
          el("label", { class: "label" }, t("customCssLabel")),
          cssArea,
        ),
        el("div", { class: "row wrap" },
          el(
            "button",
            {
              type: "button",
              class: "btn btn-primary",
              onclick: async () => {
                const host = hostInput.value.trim();
                if (!host) return;
                try {
                  const res = await send("rtl:saveCustomSite", {
                    host,
                    mode: modeSel.value,
                    customCss: cssArea.value,
                    enabled: true,
                  });
                  settings.customSites = res.customSites;
                  draftHost = "";
                  draftCss = "";
                  toast(t("saved"), "success");
                  render();
                } catch (err) {
                  toast(err.message, "error");
                }
              },
            },
            icon("plus", 14),
            t("addCustomBtn"),
          ),
        ),
      ),
    ),
  );

  const sites = settings.customSites || [];
  let listNode;
  if (!sites.length) {
    listNode = el("div", { class: "fx-group" }, el("div", { class: "empty", text: t("noCustomSites") }));
  } else {
    listNode = el(
      "div",
      { class: "fx-group" },
      ...sites.map((site) =>
        el(
          "div",
          { class: "switch-row" },
          el(
            "div",
            { class: "switch-text" },
            el("strong", { class: "mono" }, site.host),
            el(
              "span",
              {},
              `${site.mode === "exact" ? t("modeExact") : t("modeSubdomains")} · ${site.customCss ? `${site.customCss.length} chars CSS` : "Auto-RTL"}`,
            ),
          ),
          el(
            "div",
            { class: "row" },
            el("input", {
              type: "checkbox",
              class: "switch",
              checked: site.enabled !== false,
              onchange: async (e) => {
                const res = await send("rtl:saveCustomSite", { ...site, enabled: e.target.checked });
                settings.customSites = res.customSites;
                toast(t("saved"), "success");
              },
            }),
            el(
              "button",
              {
                type: "button",
                class: "icon-btn outlined",
                title: "Edit",
                onclick: () => {
                  draftHost = site.host;
                  draftMode = site.mode || "subdomains";
                  draftCss = site.customCss || "";
                  render();
                },
              },
              icon("edit", 14),
            ),
            el(
              "button",
              {
                type: "button",
                class: "icon-btn danger outlined",
                title: "Delete",
                onclick: async () => {
                  const res = await send("rtl:removeCustomSite", { host: site.host });
                  settings.customSites = res.customSites;
                  render();
                },
              },
              icon("trash", 14),
            ),
          ),
        ),
      ),
    );
  }

  return [addCard, card(t("customListTitle"), "globe", null, listNode)];
}

function renderUpdates() {
  const lang = currentLang();
  const remote = settings.remoteProfiles;
  const profiles = settings.effectiveProfiles || [];
  const urlInput = el("input", {
    type: "url",
    dir: "ltr",
    value: settings.githubProfileUrl || "",
  });

  const updateBtn = el(
    "button",
    {
      type: "button",
      class: "btn btn-primary",
      onclick: async () => {
        updateBtn.disabled = true;
        updateBtn.textContent = t("updatingBtn");
        try {
          const res = await send("rtl:updateFromGithub", { url: urlInput.value.trim() });
          settings.remoteProfiles = res.remoteProfiles;
          settings.effectiveProfiles = res.effectiveProfiles;
          settings.githubProfileUrl = urlInput.value.trim();
          toast(t("saved"), "success");
          render();
        } catch (err) {
          toast(err.message, "error");
        } finally {
          updateBtn.disabled = false;
        }
      },
    },
    icon("refresh", 14),
    t("updateNowBtn"),
  );

  return [
    card(
      t("updatesTitle"),
      "refresh",
      t("updatesDesc"),
      el("div", { class: "db-status-grid" },
        el("div", { class: "db-status-cell" },
          el("span", { class: "cell-label" }, t("profileSource")),
          el("span", { class: "cell-value" }, remote ? `${t("remoteSource")} (${remote.version})` : t("bundledSource")),
        ),
        el("div", { class: "db-status-cell" },
          el("span", { class: "cell-label" }, t("profileCount")),
          el("span", { class: "cell-value" }, formatNum(profiles.length, lang)),
        ),
        el("div", { class: "db-status-cell" },
          el("span", { class: "cell-label" }, t("lastSynced")),
          el("span", { class: "cell-value" }, remote?.syncedAt ? timeAgo(remote.syncedAt, lang) : t("never")),
        ),
      ),
      el("div", { class: "field" },
        el("label", { class: "label" }, t("githubUrlLabel")),
        urlInput,
      ),
      el("div", { class: "row wrap" },
        updateBtn,
        el(
          "button",
          {
            type: "button",
            class: "btn",
            onclick: async () => {
              const res = await send("rtl:resetProfiles", {});
              settings.remoteProfiles = null;
              settings.effectiveProfiles = res.effectiveProfiles;
              toast(t("saved"), "success");
              render();
            },
          },
          icon("trash", 14),
          t("resetProfilesBtn"),
        ),
      ),
    ),
  ];
}

function renderFontIntegration() {
  const lang = currentLang();
  const jf = jfontInfo || {};
  const resolved = jf.resolved;

  return [
    card(
      t("fontCardTitle"),
      "link",
      t("fontCardDesc"),
      el(
        "div",
        { class: "fx-group" },
        el(
          "div",
          { class: "fx-status-row" },
          el(
            "div",
            { class: "fx-status-indicator" },
            el("span", { class: `fx-status-dot ${jf.installed ? "" : "off"}` }, icon(jf.installed ? "check" : "info", 12)),
            el("span", {}, jf.installed ? t("fontConnected") : t("jfontNotInstalled")),
          ),
          jf.installed && resolved?.font
            ? el("span", { class: "badge badge-accent" }, `${resolved.font.name} · ${formatNum(resolved.scalePercent || 100, lang)}%`)
            : null,
        ),
        el(
          "div",
          { class: "switch-row" },
          el(
            "div",
            { class: "switch-text" },
            el("strong", {}, t("fontBridgeTitle")),
            el("span", {}, t("fontBridgeDesc")),
          ),
          el(
            "button",
            {
              type: "button",
              class: "btn btn-primary",
              onclick: async () => {
                const res = await send("jfont:open", {});
                if (res?.needsJFont) toast(t("jfontNotInstalled"), "info");
              },
            },
            icon("external", 14),
            t("fontOpenBtn"),
          ),
        ),
      ),
    ),
  ];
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
    card(
      t("aboutTitle"),
      "info",
      t("aboutLead"),
      el(
        "div",
        { class: "fx-group" },
        kvRow(t("versionLabel"), el("span", { class: "mono small" }, "1.0.0")),
        kvRow(t("extensionIdLabel"), el("span", { class: "mono small" }, "jtools-rtl@jdevloper.id")),
        kvRow(t("engineLabel"), el("span", { class: "mono small" }, "AI RTL Bidi + Shadow DOM + J Font Bridge")),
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
  else if (activeTab === "sites") nodes = renderSites();
  else if (activeTab === "custom") nodes = renderCustomSites();
  else if (activeTab === "updates") nodes = renderUpdates();
  else if (activeTab === "font") nodes = renderFontIntegration();
  else if (activeTab === "appearance") nodes = renderAppearance();
  else nodes = renderAbout();
  for (const n of nodes) content.append(n);
  applySearch();
}

async function boot() {
  settings = await send("settings:get", {});
  jfontInfo = await send("jfont:status", { host: "chatgpt.com" }).catch(() => ({ installed: false }));
  setLang(settings?.lang || "en");
  applyTheme(settings?.theme || "system", { surface: "options" });

  const h = String(location.hash || "");
  if (h.startsWith("#custom")) {
    activeTab = "custom";
    draftHost = decodeURIComponent(h.split(":")[1] || "").trim();
  }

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
