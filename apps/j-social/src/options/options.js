/** J Social Player — options dashboard. */
import { send, toast, el, applyTheme } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";
import { SOURCE_META, SOURCES } from "../constants.js";

const { t, setLang, currentLang, num } = createI18n(STRINGS, "fa");
const $ = (id) => document.getElementById(id);

const nav = document.getElementById("nav");
const content = document.getElementById("content");
const pageTitle = $("page-title");
const pageSubtitle = $("page-subtitle");
let activeTab = "general";

let settings = null;

const TABS = [
  { id: "general", title: () => t("options.tabGeneral") },
  { id: "sources", title: () => t("options.tabSources") },
  { id: "player", title: () => t("options.tabPlayer") },
  { id: "about", title: () => t("options.tabAbout") },
];

function renderNav() {
  nav.replaceChildren(
    ...TABS.map((tab) =>
      el("button", {
        class: `nav-item ${tab.id === activeTab ? "active" : ""}`,
        type: "button",
        onclick: () => {
          activeTab = tab.id;
          renderNav();
          renderTab();
        },
      }, tab.title()),
    ),
  );
}

function card(titleText, ...body) {
  return el("section", { class: "card" },
    titleText ? el("h3", { class: "card-title" }, titleText) : null,
    ...body,
  );
}

function renderTab() {
  const tab = TABS.find((x) => x.id === activeTab);
  pageTitle.textContent = tab ? tab.title() : "";
  if (activeTab === "general") return renderGeneral();
  if (activeTab === "sources") return renderSources();
  if (activeTab === "player") return renderPlayer();
  return renderAbout();
}

/* --------------------------------------------------------------- helpers */

function switchRow(labelKey, hintKey, checked, onchange) {
  return el("div", { class: "switch-row" },
    el("div", { class: "switch-text" },
      el("strong", {}, t(labelKey)),
      hintKey ? el("span", { class: "small muted" }, t(hintKey)) : null,
    ),
    el("input", { type: "checkbox", class: "switch", checked, onchange: (e) => onchange(e.target.checked) }),
  );
}

function selectField(labelKey, options, value, onchange) {
  return el("label", { class: "field" },
    el("span", { class: "label" }, t(labelKey)),
    el("select", { class: "input", onchange: (e) => onchange(e.target.value) },
      ...options.map((o) => el("option", { value: o.value, selected: o.value === value }, o.label)),
    ),
  );
}

function numberField(labelKey, value, { min, max, step }) {
  const input = el("input", {
    class: "input num-input", type: "number", value: String(value), min, max, step,
  });
  input.addEventListener("change", () => {
    input.dataset.dirty = "1";
  });
  return el("label", { class: "field" },
    el("span", { class: "label" }, t(labelKey)),
    input,
  );
}

async function saveSettings(patch = {}) {
  try {
    settings = await send("settings:set", { ...settings, ...patch });
    toast(t("common.saved"), "success");
    return true;
  } catch (err) {
    toast(err.message || String(err), "error");
    return false;
  }
}

/* ------------------------------------------------------------- general tab */

function renderGeneral() {
  pageSubtitle.textContent = t("general.subtitle");
  content.replaceChildren(
    card(null,
      switchRow("general.enable", "general.enableHint", settings.enabled, async (v) => {
        settings.enabled = v;
        await saveSettings();
      }),
    ),
    card(null,
      selectField("general.lang", [
        { value: "fa", label: "فارسی (RTL)" },
        { value: "en", label: "English (LTR)" },
      ], settings.lang, async (v) => {
        settings.lang = v;
        await saveSettings({ lang: v });
        setLang(v);
        document.documentElement.dir = v === "fa" ? "rtl" : "ltr";
        renderNav();
        renderTab();
      }),
      el("p", { class: "inst-note" }, t("general.langHint")),
    ),
    card(t("general.theme"),
      el("div", { class: "field-grid" },
        selectField("general.theme", [
          { value: "system", label: t("general.themeSystem") },
          { value: "light", label: t("general.themeLight") },
          { value: "dark", label: t("general.themeDark") },
        ], settings.theme, async (v) => {
          settings.theme = v;
          applyTheme(v);
          await saveSettings({ theme: v });
        }),
      ),
      switchRow("general.badge", null, settings.badge, async (v) => {
        settings.badge = v;
        await saveSettings();
      }),
    ),
    card(t("options.tabGeneral"),
      switchRow("general.redirectYouTube", "general.redirectYouTubeHint", settings.redirectYouTube, async (v) => {
        settings.redirectYouTube = v;
        await saveSettings();
      }),
      switchRow("general.redirectAparat", "general.redirectAparatHint", settings.redirectAparat, async (v) => {
        settings.redirectAparat = v;
        await saveSettings();
      }),
      switchRow("general.keepTime", "general.keepTimeHint", settings.keepTime, async (v) => {
        settings.keepTime = v;
        await saveSettings();
      }),
    ),
    card(t("options.resetTitle"),
      el("p", { class: "inst-note" }, t("options.resetHint")),
      el("button", {
        class: "btn btn-danger",
        type: "button",
        onclick: async (event) => {
          const btn = event.currentTarget;
          if (!window.confirm(t("options.resetConfirm"))) return;
          btn.disabled = true;
          try {
            await send("social:reset");
            toast(t("options.resetDone"), "success");
            settings = await send("settings:get");
            setLang(settings.lang === "en" ? "en" : "fa");
            document.documentElement.dir = currentLang() === "fa" ? "rtl" : "ltr";
            applyTheme(settings.theme || "system");
            renderNav();
            renderTab();
          } catch (err) {
            toast(err.message, "error");
          } finally {
            btn.disabled = false;
          }
        },
      }, t("options.reset")),
    ),
  );
}

/* -------------------------------------------------------------- sources tab */

function renderSources() {
  pageSubtitle.textContent = t("sources.subtitle");
  const sources = settings.sources || {};
  const redirects = settings.redirectSites || {};
  const rows = SOURCES.map((src) => {
    const meta = SOURCE_META[src] || { fa: src, en: src, color: "#888" };
    const name = currentLang() === "fa" ? meta.fa : meta.en;
    const redirectKey = src === "youtube" ? "redirectYouTube" : src === "aparat" ? "redirectAparat" : null;
    const redirectOn = redirectKey ? settings[redirectKey] !== false : redirects[src] !== false;
    return el("tr", {},
      el("td", { class: "status-cell" },
        el("span", { class: "vp-src-badge", style: { background: meta.color } }, name),
      ),
      el("td", { class: "status-cell" },
        el("input", {
          type: "checkbox", class: "switch",
          checked: sources[src] !== false,
          onchange: async (e) => {
            settings.sources = { ...sources, [src]: e.target.checked };
            await saveSettings({ sources: settings.sources });
          },
        }),
      ),
      el("td", { class: "status-cell" },
        el("input", {
          type: "checkbox", class: "switch",
          checked: redirectOn,
          onchange: async (e) => {
            const patch = {};
            if (redirectKey) patch[redirectKey] = e.target.checked;
            else {
              settings.redirectSites = { ...redirects, [src]: e.target.checked };
              patch.redirectSites = settings.redirectSites;
            }
            Object.assign(settings, patch);
            await saveSettings(patch);
          },
        }),
      ),
    );
  });
  content.replaceChildren(
    card(null, el("p", { class: "inst-note" }, t("sources.subtitle"))),
    card(t("sources.redirects"),
      el("div", { class: "table-wrap" },
        el("table", { class: "health-table" },
          el("thead", {}, el("tr", {},
            el("th", {}, t("options.tabSources")),
            el("th", {}, t("common.enabled")),
            el("th", {}, t("sources.redirects")),
          )),
          el("tbody", {}, ...rows),
        ),
      ),
      el("p", { class: "inst-note" }, t("sources.redirectHint")),
    ),
  );
}

/* -------------------------------------------------------------- player tab */

function renderPlayer() {
  pageSubtitle.textContent = t("player.subtitle");
  const cacheInput = numberField("player.cache", settings.cacheTTL, { min: 10, max: 1440, step: 10 });
  const timeoutInput = numberField("player.timeout", settings.requestTimeout, { min: 2000, max: 30000, step: 500 });

  const saveNumbers = async () => {
    settings.cacheTTL = Number(cacheInput.value) || 360;
    settings.requestTimeout = Number(timeoutInput.value) || 8000;
    await saveSettings();
    renderPlayer();
  };

  content.replaceChildren(
    card(null,
      switchRow("player.autoplay", "player.autoplayHint", settings.autoplay, async (v) => {
        settings.autoplay = v;
        await saveSettings();
      }),
    ),
    card(t("player.mode"),
      selectField("player.mode", [
        { value: "native", label: t("player.modeNative") },
        { value: "embed", label: t("player.modeEmbed") },
      ], settings.playerMode || "native", async (v) => {
        settings.playerMode = v;
        await saveSettings({ playerMode: v });
      }),
      el("p", { class: "inst-note" }, t("player.modeHint")),
    ),
    card(null,
      switchRow("general.challenge", "general.challengeHint", settings.challengeSolver !== false, async (v) => {
        settings.challengeSolver = v;
        await saveSettings({ challengeSolver: v });
      }),
    ),
    card(null,
      el("div", { class: "field-grid" },
        el("div", {}, cacheInput),
        el("div", {}, timeoutInput),
      ),
      el("p", { class: "inst-note" }, `${t("player.cacheHint")}`),
      el("button", { class: "btn btn-primary", type: "button", onclick: saveNumbers }, t("common.save")),
    ),
    card(null, el("p", { class: "about-desc" }, t("player.note"))),
  );
}

/* ---------------------------------------------------------------- about tab */

function renderAbout() {
  pageSubtitle.textContent = t("app.family");
  const manifest = browser.runtime.getManifest();
  content.replaceChildren(
    card(t("app.name"),
      el("p", { class: "about-desc" }, t("about.description")),
      el("div", { class: "kv-list" },
        el("div", { class: "kv" }, el("span", {}, "Version"), el("span", {}, `v${manifest.version}`)),
        el("div", { class: "kv" }, el("span", {}, t("about.firefox")), el("span", {}, "140+")),
        el("div", { class: "kv" }, el("span", {}, t("about.family")), el("span", {}, "J Tools")),
      ),
    ),
  );
}

/* ------------------------------------------------------------------ theme */

$("theme-toggle").addEventListener("click", async () => {
  const order = ["system", "light", "dark"];
  const next = order[(order.indexOf(settings.theme || "system") + 1) % order.length];
  settings.theme = next;
  applyTheme(next);
  await saveSettings({ theme: next });
});

$("app-version").textContent = `v${browser.runtime.getManifest().version}`;

/* ------------------------------------------------------------------ boot */

(async () => {
  try {
    settings = await send("settings:get");
  } catch {
    toast("پس‌زمینه در دسترس نیست.", "error");
    settings = { lang: "fa", theme: "system" };
  }
  setLang(settings.lang === "en" ? "en" : "fa");
  document.documentElement.dir = currentLang() === "fa" ? "rtl" : "ltr";
  applyTheme(settings.theme || "system");
  $("app-name").textContent = t("app.name");
  $("app-family").textContent = t("app.family");
  renderNav();
  renderTab();
})();
