/** J App Detector — options page logic. */
import { el, send, toast, applyTheme, timeAgo, fa, readFileAsText } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const { t, setLang, currentLang } = createI18n(STRINGS, "fa");

const nav = document.getElementById("nav");
const content = document.getElementById("content");
const pageTitle = document.getElementById("page-title");
const pageSubtitle = document.getElementById("page-subtitle");

let settings = {};
let activeTab = "detection";

const TABS = [
  { id: "detection", title: () => t("options.tabDetection") },
  { id: "database", title: () => t("options.tabDatabase") },
  { id: "cve", title: () => t("options.tabCve") },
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

async function saveSettings(patch) {
  try {
    settings = await send("settings:set", patch);
    if (patch.lang) setLang(patch.lang);
    if (patch.theme) applyTheme(patch.theme);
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
    style: { maxWidth: "120px" },
    onchange: (event) => saveSettings({ minConfidence: Math.min(0.9, Math.max(0, Number(event.target.value) || 0)) }),
  });
  content.replaceChildren(
    card(
      t("options.tabDetection"),
      switchRow(t("detection.enable"), t("detection.enableHint"), settings.enabled !== false,
        (checked) => saveSettings({ enabled: checked })),
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text" },
          el("strong", {}, t("detection.minConfidence")),
          el("span", {}, t("detection.minConfidenceHint")),
        ),
        confidenceInput,
      ),
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text" }, el("strong", {}, "زبان رابط")),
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
        el("div", { class: "switch-text" }, el("strong", {}, "پوسته")),
        el("div", { class: "row" },
          ...[["system", "هم‌گام با سیستم"], ["dark", "تاریک"], ["light", "روشن"]].map(([value, label]) =>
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

/* ---------------------------------------------------------- database tab */

async function renderDatabase() {
  const status = await send("db:status", {});
  const fileInput = el("input", {
    type: "file",
    accept: ".json,application/json",
    class: "input",
    style: { maxWidth: "320px" },
    onchange: async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        const json = JSON.parse(await readFileAsText(file));
        const result = await send("db:import", { json });
        toast(`${t("common.saved")} (${fa(result.technologyCount)})`, "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  });
  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("database.subtitle")),
    card(
      t("options.tabDatabase"),
      el("div", { class: "db-status-grid" },
        el("div", { class: "db-status-cell" }, el("span", { class: "cell-label" }, t("database.source")),
          el("span", { class: "cell-value" }, status.source === "imported" ? t("database.imported") : t("database.bundled"))),
        el("div", { class: "db-status-cell" }, el("span", { class: "cell-label" }, t("database.count")),
          el("span", { class: "cell-value" }, fa(status.technologyCount))),
        el("div", { class: "db-status-cell" }, el("span", { class: "cell-label" }, t("database.importedAt")),
          el("span", { class: "cell-value" }, status.importedAt ? timeAgo(status.importedAt) : t("common.none"))),
      ),
      el("div", { class: "row", style: { marginTop: "10px" } }, fileInput),
      el("div", { class: "row", style: { marginTop: "8px" } },
        el("button", {
          class: "btn btn-ghost btn-sm",
          onclick: async () => {
            try {
              await send("db:reset", {});
              toast(t("common.saved"), "success");
              render();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        }, t("database.reset")),
      ),
    ),
  );
}

/* --------------------------------------------------------------- cve tab */

function renderCve() {
  const keyInput = el("input", {
    class: "input",
    type: "password",
    placeholder: "…",
    value: settings.nvdApiKey || "",
    style: { maxWidth: "340px" },
    dir: "ltr",
    onchange: (event) => saveSettings({ nvdApiKey: event.target.value.trim() }),
  });
  content.replaceChildren(
    card(
      t("options.tabCve"),
      switchRow(t("cve.enable"), t("cve.enableHint"), settings.cveEnabled !== false,
        (checked) => saveSettings({ cveEnabled: checked })),
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text", style: { minWidth: "0" } },
          el("strong", {}, t("cve.apiKey")),
          el("span", {}, t("cve.apiKeyHint")),
        ),
        keyInput,
      ),
      el("div", { class: "row", style: { marginTop: "10px" } },
        el("button", {
          class: "btn btn-ghost btn-sm",
          onclick: async () => {
            try {
              await send("cve:clearCache", {});
              toast(t("cve.cacheCleared"), "success");
            } catch (err) {
              toast(err.message, "error");
            }
          },
        }, t("cve.clearCache")),
      ),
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
          el("p", { class: "small muted", style: { margin: 0 } }, `${t("about.license")} — ${t("app.family")}`),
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
  if (activeTab === "detection") renderDetection();
  else if (activeTab === "database") renderDatabase();
  else if (activeTab === "cve") renderCve();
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
