import { createI18n } from "../shared/i18n.js";
import { send, el, icon, applyTheme, resolvedThemeScheme, toast, wireSettingsSearch } from "../shared/ui.js";
import { STRINGS } from "../strings.js";

const i18n = createI18n(STRINGS, "en");
const { t } = i18n;

let settings = null;
let activeTab = "focus";
let searchQuery = "";

const TABS = [
  { id: "focus", key: "tabFocus", icon: "shield", desc: "focusDesc" },
  { id: "player", key: "tabPlayer", icon: "sparkles", desc: "playerDesc" },
  { id: "appearance", key: "tabAppearance", icon: "sun", desc: "appearanceDesc" },
  { id: "about", key: "tabAbout", icon: "info", desc: "aboutDesc" },
];

function switchRow(title, desc, checked, onChange) {
  return el("div", { class: "switch-row" }, [
    el("div", { class: "switch-text" }, [
      el("strong", {}, [title]),
      desc ? el("span", { class: "hint" }, [desc]) : null,
    ]),
    el("input", {
      type: "checkbox",
      class: "switch",
      checked: Boolean(checked),
      "aria-label": title,
      onchange: (e) => onChange(e.target.checked),
    }),
  ]);
}

function settingRow(title, desc, control) {
  return el("div", { class: "switch-row" }, [
    el("div", { class: "switch-text" }, [
      el("strong", {}, [title]),
      desc ? el("span", { class: "hint" }, [desc]) : null,
    ]),
    control,
  ]);
}

async function savePatch(patch) {
  settings = await send("settings:set", patch);
}

function renderChrome() {
  document.getElementById("app-name").textContent = t("appName");
  document.getElementById("app-family").textContent = t("settingsTitle");
  document.getElementById("settings-search").placeholder = t("findSettings");
  document.getElementById("search-icon").replaceChildren(icon("search", 15));
  document.getElementById("settings-search-clear").replaceChildren(icon("x", 13));

  const launchTop = document.getElementById("launch-studio-top");
  launchTop.textContent = t("openStudio");

  const themeBtn = document.getElementById("theme-toggle");
  const curTheme = settings.theme || "system";
  const scheme = resolvedThemeScheme(curTheme);
  themeBtn.replaceChildren(
    icon(scheme === "dark" ? "moon" : "sun", 14),
    document.createTextNode(" " + (curTheme === "system" ? t("themeSystem") : curTheme === "dark" ? t("themeDark") : t("themeLight"))),
  );

  const nav = document.getElementById("nav");
  nav.replaceChildren();
  for (const tab of TABS) {
    const btn = el(
      "button",
      {
        type: "button",
        class: "nav-item" + (activeTab === tab.id ? " active" : ""),
        onclick: () => {
          activeTab = tab.id;
          render();
        },
      },
      [icon(tab.icon, 16), el("span", {}, [t(tab.key)])],
    );
    nav.append(btn);
  }

  const cur = TABS.find((x) => x.id === activeTab) || TABS[0];
  document.getElementById("page-icon").replaceChildren(icon(cur.icon, 20));
  document.getElementById("page-title").textContent = t(cur.key);
  document.getElementById("page-subtitle").textContent = t(cur.desc);
}

function renderFocusTab() {
  const focusOn = settings.focusEnabled !== false;
  const launchBtn = el("button", {
    type: "button",
    class: "btn btn-primary",
    onclick: () => send("social:openStudio"),
  }, [t("openStudio")]);

  const studioBanner = el("section", { class: "card", "data-search-card": "" }, [
    el("div", { class: "fx-group" }, [
      el("div", { class: "fx-status-row" }, [
        el("div", { class: "fx-status-indicator" }, [
          el("span", { class: `fx-status-dot ${focusOn ? "" : "off"}` }, icon(focusOn ? "check" : "close", 12)),
          el("span", {}, focusOn ? t("focusActive") : t("focusPaused")),
        ]),
        launchBtn,
      ]),
      switchRow(t("masterFocus"), t("masterFocusDesc"), focusOn, async (v) => {
        await savePatch({ focusEnabled: v });
        render();
      }),
    ]),
  ]);

  const rulesCard = el("section", { class: "card", "data-search-card": "" }, [
    el("div", { class: "card-title" }, [
      el("h3", {}, [icon("shield", 16), t("focusHeading")]),
    ]),
    el("p", { class: "card-desc" }, [t("focusDesc")]),
    el("div", { class: "fx-group" }, [
      switchRow(t("hideYtShorts"), t("hideYtShortsDesc"), settings.hideYoutubeShorts !== false, (v) => savePatch({ hideYoutubeShorts: v })),
      switchRow(t("hideYtRecs"), t("hideYtRecsDesc"), settings.hideYoutubeRecommendations !== false, (v) => savePatch({ hideYoutubeRecommendations: v })),
      switchRow(t("hideYtComments"), t("hideYtCommentsDesc"), Boolean(settings.hideYoutubeComments), (v) => savePatch({ hideYoutubeComments: v })),
      switchRow(t("hideXTrends"), t("hideXTrendsDesc"), settings.hideXTrends !== false, (v) => savePatch({ hideXTrends: v })),
      switchRow(t("hideIgReels"), t("hideIgReelsDesc"), settings.hideInstagramReels !== false, (v) => savePatch({ hideInstagramReels: v })),
      switchRow(t("cleanReddit"), t("cleanRedditDesc"), settings.cleanRedditFeed !== false, (v) => savePatch({ cleanRedditFeed: v })),
    ]),
  ]);

  return [studioBanner, rulesCard];
}

function renderPlayerTab() {
  const speedSelect = el("select", { "aria-label": t("defaultSpeed") }, [
    ...[0.75, 1, 1.25, 1.5, 1.75, 2].map((s) =>
      el("option", { value: String(s), selected: Number(settings.playerDefaultSpeed || 1) === s }, [`${s}x`]),
    ),
  ]);
  speedSelect.addEventListener("change", () => savePatch({ playerDefaultSpeed: Number(speedSelect.value) }));

  const volVal = el("span", { class: "social-range-val" }, [`${Math.round((settings.playerDefaultVolume ?? 0.85) * 100)}%`]);
  const volInput = el("input", {
    type: "range",
    min: "0",
    max: "100",
    step: "5",
    value: String(Math.round((settings.playerDefaultVolume ?? 0.85) * 100)),
    "aria-label": t("defaultVolume"),
  });
  volInput.addEventListener("input", () => {
    volVal.textContent = `${volInput.value}%`;
  });
  volInput.addEventListener("change", () => {
    savePatch({ playerDefaultVolume: Number(volInput.value) / 100 });
  });

  return [
    el("section", { class: "card", "data-search-card": "" }, [
      el("div", { class: "card-title" }, [
        el("h3", {}, [icon("sparkles", 16), t("playerHeading")]),
      ]),
      el("p", { class: "card-desc" }, [t("playerDesc")]),
      el("div", { class: "fx-group" }, [
        settingRow(t("defaultSpeed"), "", speedSelect),
        settingRow(t("defaultVolume"), "", el("div", { class: "social-range-row" }, [volInput, volVal])),
        switchRow(t("autoplayNext"), t("autoplayNextDesc"), settings.playerAutoplayNext !== false, (v) => savePatch({ playerAutoplayNext: v })),
        switchRow(t("rememberPos"), t("rememberPosDesc"), settings.playerRememberPosition !== false, (v) => savePatch({ playerRememberPosition: v })),
        switchRow(t("theaterDefault"), t("theaterDefaultDesc"), Boolean(settings.playerTheaterDefault), (v) => savePatch({ playerTheaterDefault: v })),
      ]),
    ]),
  ];
}

function renderAppearanceTab() {
  const langSelect = el("select", { "aria-label": t("language") }, [
    el("option", { value: "en", selected: (settings.lang || "en") === "en" }, ["English"]),
    el("option", { value: "fa", selected: settings.lang === "fa" }, ["فارسی (Persian)"]),
  ]);
  langSelect.addEventListener("change", async () => {
    await savePatch({ lang: langSelect.value });
    i18n.setLang(langSelect.value);
    i18n.applyDocument();
    render();
  });

  const themeSelect = el("select", { "aria-label": t("themeLabel") }, [
    el("option", { value: "system", selected: (settings.theme || "system") === "system" }, [t("themeSystem")]),
    el("option", { value: "dark", selected: settings.theme === "dark" }, [t("themeDark")]),
    el("option", { value: "light", selected: settings.theme === "light" }, [t("themeLight")]),
  ]);
  themeSelect.addEventListener("change", async () => {
    await savePatch({ theme: themeSelect.value });
    applyTheme(themeSelect.value, { surface: "options" });
    renderChrome();
  });

  return [
    el("section", { class: "card", "data-search-card": "" }, [
      el("div", { class: "card-title" }, [
        el("h3", {}, [icon("sun", 16), t("appearanceHeading")]),
      ]),
      el("p", { class: "card-desc" }, [t("appearanceDesc")]),
      el("div", { class: "fx-group" }, [
        settingRow(t("language"), "", langSelect),
        settingRow(t("themeLabel"), "", themeSelect),
      ]),
    ]),
  ];
}

function renderAboutTab() {
  return [
    el("section", { class: "card", "data-search-card": "" }, [
      el("div", { class: "card-title" }, [
        el("h3", {}, [icon("info", 16), t("aboutHeading")]),
      ]),
      el("p", { class: "card-desc" }, [t("aboutDesc")]),
      el("div", { class: "fx-group" }, [
        settingRow(t("version"), "", el("span", { class: "mono small" }, ["2.0.0"])),
        settingRow(t("extensionId"), "", el("span", { class: "mono small" }, ["jtools-social@jdevloper.id"])),
        settingRow(t("playerEngine"), "", el("span", { class: "mono small" }, ["Vidstack Player + Multi-Platform Embed"])),
        settingRow(
          t("repository"),
          "",
          el("a", { class: "mono small", href: "https://github.com/javadalmasi/J-Tools", target: "_blank", rel: "noreferrer noopener" }, ["github.com/javadalmasi/J-Tools"]),
        ),
        settingRow(t("license"), "", el("span", { class: "small" }, [t("licenseValue")])),
      ]),
    ]),
  ];
}

function applySearchFilter() {
  const content = document.getElementById("content");
  const q = searchQuery.toLowerCase();
  const cards = content.querySelectorAll("[data-search-card]");
  for (const node of cards) {
    const match = !q || node.textContent.toLowerCase().includes(q);
    node.classList.toggle("hidden", !match);
  }
}

function render() {
  renderChrome();
  const content = document.getElementById("content");
  content.replaceChildren();
  const nodes =
    activeTab === "focus"
      ? renderFocusTab()
      : activeTab === "player"
        ? renderPlayerTab()
        : activeTab === "appearance"
          ? renderAppearanceTab()
          : renderAboutTab();
  content.append(...nodes);
  applySearchFilter();
}

document.getElementById("launch-studio-top").addEventListener("click", () => {
  send("social:openStudio");
});

document.getElementById("theme-toggle").addEventListener("click", async () => {
  const order = ["system", "dark", "light"];
  const next = order[(order.indexOf(settings.theme || "system") + 1) % order.length];
  await savePatch({ theme: next });
  applyTheme(next, { surface: "options" });
  renderChrome();
  toast(next === "system" ? t("themeSystem") : next === "dark" ? t("themeDark") : t("themeLight"));
});

async function boot() {
  settings = await send("settings:get");
  i18n.setLang(settings.lang || "en");
  i18n.applyDocument();
  applyTheme(settings.theme || "system", { surface: "options" });
  render();
  wireSettingsSearch({
    inputEl: document.getElementById("settings-search"),
    clearEl: document.getElementById("settings-search-clear"),
    onSearch: (q) => {
      searchQuery = q;
      applySearchFilter();
    },
  });
}

boot();
