/** J Font — options page logic. */
import { el, send, toast, applyTheme, formatBytes, readFileAsDataURL, confirmDialog } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";
import { MAX_CUSTOM_FONTS, MAX_CUSTOM_FONT_BYTES } from "../modules/fonts.js";

const { t, setLang, currentLang } = createI18n(STRINGS, "fa");

const nav = document.getElementById("nav");
const content = document.getElementById("content");
const pageTitle = document.getElementById("page-title");
const pageSubtitle = document.getElementById("page-subtitle");

let settings = {};
let activeTab = "rules";

const TABS = [
  { id: "rules", title: () => t("options.tabRules") },
  { id: "fonts", title: () => t("options.tabFonts") },
  { id: "appearance", title: () => t("options.tabAppearance") },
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

/* --------------------------------------------------------------- rules tab */

async function renderRules() {
  const state = await send("fonts:state", {});
  const fonts = state.fonts || [];
  const rules = state.rules || [];
  const fontName = (id) => fonts.find((f) => f.id === id)?.name || id;

  const hostInput = el("input", { class: "input", type: "text", placeholder: "example.com", dir: "ltr" });
  const fontSelect = el("select", { class: "input" },
    ...fonts.map((f) => Object.assign(document.createElement("option"), { value: f.id, textContent: f.name })),
  );
  const modeSelect = el("select", { class: "input" },
    Object.assign(document.createElement("option"), { value: "subdomains", textContent: t("popup.modeSubdomains") }),
    Object.assign(document.createElement("option"), { value: "exact", textContent: t("popup.modeExact") }),
  );
  const addBtn = el("button", {
    class: "btn btn-primary",
    onclick: async () => {
      try {
        await send("fonts:setRule", {
          host: hostInput.value.trim(),
          mode: modeSelect.value,
          fontId: fontSelect.value,
          weight: 400,
          enabled: true,
        });
        toast(t("common.saved"), "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  }, t("rules.add"));

  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("rules.subtitle")),
    card(
      t("rules.addTitle"),
      el("div", { class: "inline-form", style: { gridTemplateColumns: "minmax(180px,1.6fr) 190px 150px auto" } },
        el("div", { class: "field" }, el("label", { class: "label" }, t("rules.host")), hostInput),
        el("div", { class: "field" }, el("label", { class: "label" }, t("rules.font")), fontSelect),
        el("div", { class: "field" }, el("label", { class: "label" }, t("rules.mode")), modeSelect),
        el("div", { class: "field" }, addBtn),
      ),
    ),
    card(
      t("options.tabRules"),
      rules.length
        ? el("table", { class: "rules-table" },
            el("thead", {}, el("tr", {},
              el("th", {}, t("rules.host")),
              el("th", {}, t("rules.font")),
              el("th", {}, t("rules.mode")),
              el("th", {}, t("rules.status")),
              el("th", {}, ""),
            )),
            el("tbody", {},
              ...rules.map((rule) =>
                el("tr", {},
                  el("td", { class: "mono-cell" }, rule.host),
                  el("td", {}, fontName(rule.fontId)),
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
                          await send("fonts:toggleRule", { host: rule.host });
                          render();
                        } catch (err) {
                          toast(err.message, "error");
                          render();
                        }
                      },
                    }),
                  ),
                  el("td", {},
                    el("div", { class: "row", style: { gap: "4px", flexWrap: "nowrap" } },
                      el("button", {
                        class: "btn btn-danger btn-sm",
                        onclick: async () => {
                          try {
                            await send("fonts:removeRule", { host: rule.host });
                            render();
                          } catch (err) {
                            toast(err.message, "error");
                          }
                        },
                      }, t("common.delete")),
                    ),
                  ),
                ),
              ),
            ),
          )
        : el("p", { class: "muted" }, t("rules.empty")),
    ),
  );
}

/* --------------------------------------------------------------- fonts tab */

/** Inject a @font-face so the gallery sample can render each font. */
function ensureFaceStyle() {
  let style = document.getElementById("face-style");
  if (!style) {
    style = el("style", { id: "face-style" });
    document.head.appendChild(style);
  }
  return style;
}

async function renderFonts() {
  const [custom, state] = await Promise.all([send("fonts:customFonts", {}), send("fonts:state", {})]);
  const fonts = state.fonts || [];

  const style = ensureFaceStyle();
  const rules = [];
  for (const font of custom) {
    const fmt = font.type === "font/ttf" ? "truetype" : font.type === "font/otf" ? "opentype" : "woff2";
    rules.push(`@font-face{font-family:"GF ${font.id}";src:url("${font.dataUrl}") format("${fmt}");}`);
  }
  style.textContent = rules.join("\n");

  const nameInput = el("input", { class: "input", type: "text", placeholder: t("fonts.uploadName") });
  const fileInput = el("input", { class: "input", type: "file", accept: ".woff,.woff2,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf" });
  const fileName = el("span", { class: "file-name" });
  fileInput.addEventListener("change", () => {
    fileName.textContent = fileInput.files?.[0]?.name || "";
  });
  const uploadBtn = el("button", {
    class: "btn btn-primary",
    onclick: async () => {
      const file = fileInput.files?.[0];
      if (!file) {
        toast(t("fonts.customHint"), "error");
        return;
      }
      if (file.size > MAX_CUSTOM_FONT_BYTES) {
        toast(`> ${Math.round(MAX_CUSTOM_FONT_BYTES / 1024 / 1024)} MB`, "error");
        return;
      }
      try {
        const dataUrl = await readFileAsDataURL(file);
        await send("fonts:addCustomFont", {
          name: nameInput.value.trim() || file.name.replace(/\.[^.]+$/, ""),
          family: (nameInput.value.trim() || file.name.replace(/\.[^.]+$/, "")).slice(0, 60),
          dataUrl,
          size: file.size,
          type: file.type || "font/woff2",
        });
        toast(t("common.saved"), "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  }, t("fonts.upload"));

  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("fonts.subtitle")),
    card(
      t("fonts.customTitle"),
      el("p", { class: "small muted" }, t("fonts.customHint")),
      el("p", { class: "small muted" }, t("fonts.limit").replace("{count}", String(custom.length)).replace("{max}", String(MAX_CUSTOM_FONTS))),
      el("div", { class: "upload-form" },
        nameInput,
        fileInput,
        el("div", { class: "row" }, uploadBtn, fileName),
      ),
      custom.length
        ? el("div", { style: { marginTop: "12px", display: "grid", gap: "6px" } },
            ...custom.map((font) =>
              el("div", { class: "switch-row" },
                el("div", { class: "switch-text" },
                  el("strong", {}, font.name),
                  el("span", {}, `${font.type} — ${formatBytes(font.size)}`),
                ),
                el("button", {
                  class: "btn btn-danger btn-sm",
                  onclick: async () => {
                    const yes = await confirmDialog({
                      title: t("common.delete"),
                      message: font.name,
                      danger: true,
                      confirmText: t("common.delete"),
                    });
                    if (!yes) return;
                    try {
                      await send("fonts:removeCustomFont", { id: font.id });
                      render();
                    } catch (err) {
                      toast(err.message, "error");
                    }
                  },
                }, t("common.delete")),
              ),
            ),
          )
        : el("p", { class: "muted small" }, t("fonts.empty")),
    ),
    card(
      t("fonts.galleryTitle"),
      el("div", { class: "font-gallery" },
        ...fonts.map((font) => {
          let family = "";
          if (font.source === "bundled" && font.family === "Vazirmatn") family = '"JF Vazirmatn", Vazirmatn, sans-serif';
          else if (font.source === "bundled" && font.family === "Dastkhat") family = '"JF Dastkhat", Dastkhat, sans-serif';
          else if (font.source === "custom") family = `"GF ${font.id}", sans-serif`;
          else if (font.source === "system") family = `${font.family}, sans-serif`;
          const canRender = font.source !== "default" && (font.source !== "bundled" || family);
          return el("div", { class: "font-card" },
            el("div", { class: "font-name" },
              el("span", {}, font.name),
              el("span", { class: "badge badge-muted" }, font.source),
            ),
            canRender
              ? el("div", { class: "font-sample", style: { fontFamily: family } }, t("fonts.sample"))
              : el("div", { class: "font-sample muted" }, t("common.none")),
          );
        }),
      ),
    ),
  );
}

/* --------------------------------------------------------- appearance tab */

function renderAppearance() {
  content.replaceChildren(
    card(
      t("appearance.lang"),
      el("div", { class: "row" },
        el("label", { class: "radio" }, el("input", {
          type: "radio", name: "lang", checked: currentLang() === "fa",
          onchange: () => saveAndRender({ lang: "fa" }),
        }), " فارسی"),
        el("label", { class: "radio" }, el("input", {
          type: "radio", name: "lang", checked: currentLang() === "en",
          onchange: () => saveAndRender({ lang: "en" }),
        }), " English"),
      ),
    ),
    card(
      t("appearance.theme"),
      el("div", { class: "row" },
        ...[["system", t("appearance.themeSystem")], ["dark", t("appearance.themeDark")], ["light", t("appearance.themeLight")]].map(
          ([value, label]) =>
            el("label", { class: "radio" }, el("input", {
              type: "radio", name: "theme", checked: (settings.theme || "system") === value,
              onchange: () => saveAndRender({ theme: value }),
            }), ` ${label}`),
        ),
      ),
    ),
    card(
      t("appearance.badge"),
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text" },
          el("strong", {}, t("appearance.badge")),
          el("span", {}, t("appearance.badgeHint")),
        ),
        el("input", {
          type: "checkbox", class: "switch", checked: settings.badgeEnabled !== false,
          onchange: (event) => saveAndRender({ badgeEnabled: event.target.checked }),
        }),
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
          el("p", { class: "small soft", style: { margin: "4px 0 0" } },
            "Vazirmatn & Dastkhat — SIL Open Font License 1.1"),
        ),
      ),
    ),
  );
}

/* ----------------------------------------------------------------- engine */

async function saveAndRender(patch) {
  try {
    settings = await send("settings:set", patch);
    if (patch.lang) setLang(patch.lang);
    if (patch.theme) applyTheme(patch.theme);
    render();
  } catch (err) {
    toast(err.message, "error");
  }
}

function render() {
  document.title = `${t("app.name")} — ${t("options.title")}`;
  document.getElementById("app-name").textContent = t("app.name");
  document.getElementById("app-family").textContent = t("app.family");
  renderNav();
  const tab = TABS.find((x) => x.id === activeTab);
  pageTitle.textContent = tab.title();
  pageSubtitle.textContent = t("app.family");
  if (activeTab === "rules") renderRules();
  else if (activeTab === "fonts") renderFonts();
  else if (activeTab === "appearance") renderAppearance();
  else renderAbout();
}

document.getElementById("theme-toggle").addEventListener("click", () => {
  const next = (settings.theme || "system") === "dark" ? "light" : "dark";
  saveAndRender({ theme: next });
});

(async () => {
  settings = await send("settings:get", {});
  if (settings.lang) setLang(settings.lang);
  applyTheme(settings.theme || "system");
  render();
})().catch((err) => {
  content.replaceChildren(el("p", { class: "muted" }, err.message));
});
