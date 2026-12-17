import {
  send,
  el,
  icon,
  applyTheme,
  resolvedThemeScheme,
  toast,
  download,
  wireSettingsSearch,
} from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import {
  DNS_PRESETS,
  COUNTRY_OPTIONS,
  DEFAULT_DNS_SETTINGS,
} from "../modules/router.js";
import { STRINGS } from "../strings.js";

const $ = (id) => document.getElementById(id);
const { t, setLang, currentLang } = createI18n(STRINGS, "en");

let settings = null;
let activeTab = "general";
let editingProfileId = null;
let searchQuery = "";

const TABS = [
  { id: "general", labelKey: "navGeneral", icon: "settings" },
  { id: "profiles", labelKey: "navProfiles", icon: "shield" },
  { id: "rules", labelKey: "navRules", icon: "globe" },
  { id: "dns", labelKey: "navDns", icon: "sliders" },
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

function kvRow(label, control) {
  return el(
    "div",
    { class: "switch-row" },
    el("div", { class: "switch-text" }, el("strong", {}, label)),
    control,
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
  const mode = settings.mode || "smart";
  const isOn = mode !== "direct";
  const bypassTextarea = el("textarea", {}, (settings.bypassList || []).join("\n"));

  const profileSelect = el(
    "select",
    {
      "aria-label": t("activeProfileTitle"),
      onchange: (e) => save({ activeProfileId: e.target.value }),
    },
    ...(settings.profiles || []).map((p) =>
      el("option", { value: p.id, selected: settings.activeProfileId === p.id }, `${p.name} (${p.type.toUpperCase()} ${p.host}:${p.port})`),
    ),
  );

  return [
    card(
      t("routingTitle"),
      "shield",
      t("routingDesc"),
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
            el("span", {}, mode === "global" ? t("heroGlobal") : mode === "smart" ? t("heroSmart") : t("heroDirect")),
          ),
        ),
        el(
          "div",
          { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("modeLabel"))),
          el(
            "div",
            { class: "row wrap" },
            ...[
              ["smart", t("modeSmart")],
              ["global", t("modeGlobal")],
              ["direct", t("modeDirect")],
            ].map(([val, label]) =>
              el(
                "label",
                { class: "radio" },
                el("input", { type: "radio", name: "proxyMode", checked: mode === val, onchange: () => save({ mode: val }) }),
                ` ${label}`,
              ),
            ),
          ),
        ),
        el(
          "div",
          { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("activeProfileTitle")), el("span", { class: "hint" }, t("activeProfileDesc"))),
          profileSelect,
        ),
        el(
          "div",
          { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("bypassLocalTitle")), el("span", { class: "hint" }, t("bypassLocalDesc"))),
          el("input", {
            type: "checkbox",
            class: "switch",
            checked: settings.bypassLocal !== false,
            onchange: (e) => save({ bypassLocal: e.target.checked }),
          }),
        ),
      ),
    ),
    card(
      t("bypassListTitle"),
      "lock",
      t("bypassListDesc"),
      el(
        "div",
        { class: "fx-group" },
        el(
          "div",
          { class: "bypass-area" },
          bypassTextarea,
          el(
            "div",
            { class: "row" },
            el(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                onclick: () => {
                  const list = bypassTextarea.value
                    .split(/\r?\n/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  save({ bypassList: list });
                },
              },
              icon("check", 14),
              t("saveBypass"),
            ),
          ),
        ),
      ),
    ),
  ];
}

function renderProfiles() {
  const editing = (settings.profiles || []).find((p) => p.id === editingProfileId) || null;
  const nameIn = el("input", { type: "text", value: editing?.name || "", placeholder: "Germany SOCKS5" });
  const typeSel = el(
    "select",
    {},
    ...["socks", "socks4", "http", "https"].map((tp) =>
      el("option", { value: tp, selected: (editing?.type || "socks") === tp }, tp === "socks" ? "SOCKS5" : tp.toUpperCase()),
    ),
  );
  const hostIn = el("input", { type: "text", value: editing?.host || "127.0.0.1", placeholder: "127.0.0.1" });
  const portIn = el("input", { type: "number", value: String(editing?.port || 10808), min: "1", max: "65535" });
  const dnsChk = el("input", { type: "checkbox", class: "switch", checked: editing ? editing.proxyDNS !== false : true });

  const formCard = card(
    t("addProfileTitle"),
    "plus",
    t("addProfileDesc"),
    el(
      "div",
      { class: "fx-group" },
      el(
        "div",
        { class: "form-grid" },
        el("div", { class: "field" }, el("label", {}, t("nameLabel")), nameIn),
        el("div", { class: "field" }, el("label", {}, t("typeLabel")), typeSel),
        el("div", { class: "field" }, el("label", {}, t("hostLabel")), hostIn),
        el("div", { class: "field port-field" }, el("label", {}, t("portLabel")), portIn),
      ),
      el(
        "div",
        { class: "switch-row" },
        el("div", { class: "switch-text" }, el("strong", {}, t("proxyDnsLabel"))),
        dnsChk,
      ),
      el(
        "div",
        { class: "fx-actions-bar" },
        el(
          "button",
          {
            type: "button",
            class: "btn btn-primary",
            onclick: async () => {
              const name = nameIn.value.trim();
              const host = hostIn.value.trim();
              if (!name || !host) return;
              settings = await send("proxy:saveProfile", {
                id: editing?.id,
                name,
                type: typeSel.value,
                host,
                port: Number(portIn.value) || 1080,
                proxyDNS: dnsChk.checked,
              });
              editingProfileId = null;
              toast(t("saved"), "success");
              render();
            },
          },
          icon("check", 14),
          t("saveProfile"),
        ),
        editing
          ? el(
              "button",
              {
                type: "button",
                class: "btn",
                onclick: () => {
                  editingProfileId = null;
                  render();
                },
              },
              t("cancelEdit"),
            )
          : null,
      ),
    ),
  );

  const tbody = el("tbody");
  for (const p of settings.profiles || []) {
    tbody.append(
      el(
        "tr",
        {},
        el("td", {}, el("strong", {}, p.name)),
        el("td", {}, el("span", { class: "badge" }, p.type === "socks" ? "SOCKS5" : p.type.toUpperCase())),
        el("td", { class: "mono" }, `${p.host}:${p.port}`),
        el(
          "td",
          {},
          el(
            "div",
            { class: "row" },
            el(
              "button",
              {
                type: "button",
                class: "icon-btn outlined",
                title: "Edit",
                onclick: () => {
                  editingProfileId = p.id;
                  render();
                },
              },
              icon("edit", 14),
            ),
            el(
              "button",
              {
                type: "button",
                class: "icon-btn outlined",
                title: "Delete",
                onclick: async () => {
                  settings = await send("proxy:saveProfile", { _delete: true, id: p.id });
                  toast(t("saved"), "success");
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

  return [
    formCard,
    card(
      t("profilesTitle"),
      "shield",
      null,
      el(
        "div",
        { class: "fx-group" },
        el(
          "table",
          { class: "rules-table" },
          el("thead", {}, el("tr", {}, el("th", {}, t("nameLabel")), el("th", {}, t("typeLabel")), el("th", {}, t("hostLabel")), el("th", {}, ""))),
          tbody,
        ),
      ),
    ),
  ];
}

function renderRules() {
  const lang = currentLang();
  const hostIn = el("input", { type: "text", placeholder: t("domainPlaceholder") });
  const profSel = el(
    "select",
    {},
    el("option", { value: "direct" }, t("directOption")),
    ...(settings.profiles || []).map((p) => el("option", { value: p.id, selected: p.id === settings.activeProfileId }, p.name)),
  );
  const modeSel = el(
    "select",
    {},
    el("option", { value: "subdomains" }, t("matchSubdomains")),
    el("option", { value: "exact" }, t("matchExact")),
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
        { class: "form-grid has-action" },
        el("div", { class: "field" }, el("label", {}, t("domainLabel")), hostIn),
        el("div", { class: "field" }, el("label", {}, t("profileLabel")), profSel),
        el("div", { class: "field" }, el("label", {}, t("matchLabel")), modeSel),
        el(
          "button",
          {
            type: "button",
            class: "btn btn-primary",
            onclick: async () => {
              const host = hostIn.value.trim();
              if (!host) return;
              settings = await send("proxy:setRule", { host, profileId: profSel.value, mode: modeSel.value, enabled: true });
              hostIn.value = "";
              toast(t("saved"), "success");
              render();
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
    for (const r of rules) {
      const prof = r.profileId === "direct" ? { name: t("directOption") } : (settings.profiles || []).find((p) => p.id === r.profileId);
      tbody.append(
        el(
          "tr",
          {},
          el("td", { class: "mono" }, r.host),
          el("td", {}, prof?.name || r.profileId),
          el("td", {}, r.mode === "exact" ? t("matchExact") : t("matchSubdomains")),
          el(
            "td",
            {},
            el("input", {
              type: "checkbox",
              class: "switch",
              checked: r.enabled !== false,
              onchange: async () => {
                settings = await send("proxy:toggleRule", { host: r.host });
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
                  settings = await send("proxy:removeRule", { host: r.host });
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
        el("thead", {}, el("tr", {}, el("th", {}, t("domainLabel")), el("th", {}, t("profileLabel")), el("th", {}, t("matchLabel")), el("th", {}, ""), el("th", {}, ""))),
        tbody,
      ),
    );
  }

  // Country / Geo-location rules builder & list
  const geoCountrySel = el(
    "select",
    { "aria-label": t("countryLabel") },
    ...COUNTRY_OPTIONS.map((c) => el("option", { value: c.code }, lang === "fa" ? c.nameFa : c.name)),
  );
  const geoTargetSel = el(
    "select",
    { "aria-label": t("routeViaLabel") },
    el("option", { value: "direct" }, t("directOption")),
    ...(settings.profiles || []).map((p) => el("option", { value: p.id }, p.name)),
  );

  const geoRules = settings.countryRules || [];
  let geoTableNode;
  if (!geoRules.length) {
    geoTableNode = el("div", { class: "fx-group" }, el("div", { class: "empty", text: t("noGeoRules") }));
  } else {
    const geoTbody = el("tbody");
    for (const gr of geoRules) {
      const cMeta = COUNTRY_OPTIONS.find((c) => c.code === gr.countryCode);
      const prof = gr.profileId === "direct" ? { name: t("directOption") } : (settings.profiles || []).find((p) => p.id === gr.profileId);
      geoTbody.append(
        el(
          "tr",
          {},
          el("td", {}, el("strong", {}, cMeta ? (lang === "fa" ? cMeta.nameFa : cMeta.name) : gr.countryCode)),
          el("td", {}, prof?.name || gr.profileId),
          el(
            "td",
            {},
            el("input", {
              type: "checkbox",
              class: "switch",
              checked: gr.enabled !== false,
              onchange: async () => {
                settings = await send("proxy:toggleCountryRule", { countryCode: gr.countryCode });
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
                  settings = await send("proxy:removeCountryRule", { countryCode: gr.countryCode });
                  render();
                },
              },
              icon("trash", 14),
            ),
          ),
        ),
      );
    }
    geoTableNode = el(
      "div",
      { class: "fx-group" },
      el(
        "table",
        { class: "rules-table" },
        el("thead", {}, el("tr", {}, el("th", {}, t("countryLabel")), el("th", {}, t("routeViaLabel")), el("th", {}, ""), el("th", {}, ""))),
        geoTbody,
      ),
    );
  }

  const geoCard = card(
    t("geoAddTitle"),
    "flag",
    t("geoAddDesc"),
    el(
      "div",
      { class: "fx-group" },
      el(
        "div",
        { class: "form-grid geo-grid" },
        el("div", { class: "field" }, el("label", {}, t("countryLabel")), geoCountrySel),
        el("div", { class: "field" }, el("label", {}, t("routeViaLabel")), geoTargetSel),
        el(
          "button",
          {
            type: "button",
            class: "btn btn-primary",
            onclick: async () => {
              settings = await send("proxy:setCountryRule", {
                countryCode: geoCountrySel.value,
                profileId: geoTargetSel.value,
                enabled: true,
              });
              toast(t("saved"), "success");
              render();
            },
          },
          icon("plus", 14),
          t("addGeoBtn"),
        ),
      ),
    ),
    el("div", { style: { marginTop: "12px" } }, geoTableNode),
  );

  return [
    addCard,
    card(
      t("rulesTitle"),
      "globe",
      null,
      listNode,
      el(
        "div",
        { class: "row", style: { marginTop: "12px" } },
        el(
          "button",
          {
            type: "button",
            class: "btn btn-sm",
            onclick: () =>
              download(
                "j-proxy-config.json",
                JSON.stringify(
                  {
                    profiles: settings.profiles,
                    rules: settings.rules,
                    countryRules: settings.countryRules,
                    dnsSettings: settings.dnsSettings,
                    bypassList: settings.bypassList,
                  },
                  null,
                  2,
                ),
              ),
          },
          icon("download", 14),
          t("exportJson"),
        ),
      ),
    ),
    geoCard,
  ];
}

function renderDns() {
  const dns = { ...DEFAULT_DNS_SETTINGS, ...(settings.dnsSettings || {}) };

  const proxyPresetSel = el(
    "select",
    { "aria-label": t("dnsProxyTitle") },
    ...DNS_PRESETS.proxy.map((p) => el("option", { value: p.id, selected: dns.proxyDnsMode === p.id }, p.label)),
  );
  const proxyCustomIn = el("input", {
    type: "text",
    value: dns.proxyDnsCustom || "",
    placeholder: t("dnsCustomPlaceholder"),
    disabled: dns.proxyDnsMode !== "custom",
  });
  proxyPresetSel.addEventListener("change", () => {
    proxyCustomIn.disabled = proxyPresetSel.value !== "custom";
  });

  const forceChk = el("input", {
    type: "checkbox",
    class: "switch",
    checked: dns.forceProxyDns !== false,
  });

  const directPresetSel = el(
    "select",
    { "aria-label": t("dnsDirectTitle") },
    ...DNS_PRESETS.direct.map((p) => el("option", { value: p.id, selected: dns.directDnsMode === p.id }, p.label)),
  );
  const directCustomIn = el("input", {
    type: "text",
    value: dns.directDnsCustom || "",
    placeholder: t("dnsCustomPlaceholder"),
    disabled: dns.directDnsMode !== "custom",
  });
  directPresetSel.addEventListener("change", () => {
    directCustomIn.disabled = directPresetSel.value !== "custom";
  });

  const saveAllDns = async () => {
    settings = await send("proxy:saveDns", {
      proxyDnsMode: proxyPresetSel.value,
      proxyDnsCustom: proxyCustomIn.value.trim(),
      directDnsMode: directPresetSel.value,
      directDnsCustom: directCustomIn.value.trim(),
      forceProxyDns: forceChk.checked,
    });
    toast(t("saved"), "success");
    render();
  };

  return [
    card(
      t("dnsProxyTitle"),
      "shield",
      t("dnsProxyDesc"),
      el(
        "div",
        { class: "fx-group" },
        el(
          "div",
          { class: "form-grid dns-grid" },
          el("div", { class: "field" }, el("label", {}, t("dnsPresetLabel")), proxyPresetSel),
          el("div", { class: "field" }, el("label", {}, t("dnsCustomLabel")), proxyCustomIn),
        ),
        el(
          "div",
          { class: "switch-row" },
          el("div", { class: "switch-text" }, el("strong", {}, t("forceProxyDnsTitle")), el("span", { class: "hint" }, t("forceProxyDnsDesc"))),
          forceChk,
        ),
      ),
    ),
    card(
      t("dnsDirectTitle"),
      "globe",
      t("dnsDirectDesc"),
      el(
        "div",
        { class: "fx-group" },
        el(
          "div",
          { class: "form-grid dns-grid" },
          el("div", { class: "field" }, el("label", {}, t("dnsPresetLabel")), directPresetSel),
          el("div", { class: "field" }, el("label", {}, t("dnsCustomLabel")), directCustomIn),
        ),
        el(
          "div",
          { class: "fx-actions-bar" },
          el(
            "button",
            { type: "button", class: "btn btn-primary", onclick: saveAllDns },
            icon("check", 14),
            t("saveDns"),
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
            ].map(([val, label]) =>
              el("label", { class: "radio" }, el("input", { type: "radio", name: "theme", checked: (settings.theme || "system") === val, onchange: () => save({ theme: val }) }), ` ${label}`),
            ),
          ),
        ),
      ),
    ),
  ];
}

function renderAbout() {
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
        kvRow(t("extensionIdLabel"), el("span", { class: "mono small" }, "jtools-proxy@jdevloper.id")),
        kvRow(t("engineLabel"), el("span", { class: "mono small" }, "browser.proxy.onRequest + Split DNS & GeoIP")),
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
  else if (activeTab === "profiles") nodes = renderProfiles();
  else if (activeTab === "rules") nodes = renderRules();
  else if (activeTab === "dns") nodes = renderDns();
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
