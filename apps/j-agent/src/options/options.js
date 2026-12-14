/** J Agent — options page logic. */
import { el, send, toast, applyTheme, timeAgo, download, readFileAsText } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";
import { PLATFORMS, DEFAULT_UA_PROFILES } from "../modules/profiles.js";

const { t, setLang, currentLang } = createI18n(STRINGS, "fa");

const nav = document.getElementById("nav");
const content = document.getElementById("content");
const pageTitle = document.getElementById("page-title");
const pageSubtitle = document.getElementById("page-subtitle");

let settings = {};
let activeTab = "rules";

const TABS = [
  { id: "rules", title: () => t("options.tabRules") },
  { id: "profiles", title: () => t("options.tabProfiles") },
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
    class: "btn btn-primary",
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
  }, t("rules.add"));

  const table = el("table", { class: "rules-table" },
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
                el("div", { class: "row", style: { gap: "4px", flexWrap: "nowrap" } },
                  el("button", {
                    class: "btn btn-danger btn-sm",
                    onclick: async () => {
                      try {
                        await send("agent:removeRule", { host: rule.host });
                        render();
                      } catch (err) {
                        toast(err.message, "error");
                      }
                    },
                  }, t("profiles.delete")),
                ),
              ),
            ),
          )
        : [el("tr", {}, el("td", { colspan: "5", class: "muted" }, t("rules.empty")))]),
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
        toast(`+${result.added} / ${result.skipped} skip`, "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  });

  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("rules.subtitle")),
    card(
      t("rules.addTitle"),
      el("div", { class: "inline-form", style: { gridTemplateColumns: "minmax(180px,1.6fr) 180px 150px auto" } },
        el("div", { class: "field" }, el("label", { class: "label" }, t("rules.host")), hostInput),
        el("div", { class: "field" }, el("label", { class: "label" }, t("rules.profile")), profileSelect),
        el("div", { class: "field" }, el("label", { class: "label" }, t("rules.mode")), modeSelect),
        el("div", { class: "field" }, addBtn),
      ),
    ),
    card(
      t("options.tabRules"),
      table,
      el("div", { class: "row", style: { marginTop: "10px" } },
        el("button", {
          class: "btn btn-ghost btn-sm",
          onclick: async () => {
            const data = await send("agent:export", {});
            download(`j-agent-rules-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
          },
        }, t("rules.export")),
        importInput,
      ),
    ),
  );
}

/* ------------------------------------------------------------ profiles tab */

async function renderProfiles() {
  const state = await send("agent:state", {});
  const profiles = state.profiles || [];

  const nameInput = el("input", { class: "input", type: "text", placeholder: t("profiles.name") });
  const uaInput = el("textarea", {
    class: "input",
    placeholder: "Mozilla/5.0 (…) …",
  });
  const platformSelect = el("select", { class: "input" },
    ...PLATFORMS.map((platform) =>
      Object.assign(document.createElement("option"), {
        value: platform,
        textContent: platform === "custom" ? "custom" : platform,
      }),
    ),
  );
  const saveBtn = el("button", {
    class: "btn btn-primary",
    onclick: async () => {
      try {
        await send("agent:saveProfile", {
          id: editingId,
          name: nameInput.value.trim() || t("profiles.new"),
          ua: uaInput.value.trim(),
          platform: platformSelect.value,
        });
        toast(t("common.saved"), "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    },
  }, t("profiles.save"));

  let editingId = null;

  const list = el(
    "div",
    { class: "switch-list" },
    ...profiles.map((profile) =>
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text", style: { minWidth: "0" } },
          el("strong", {}, `${profile.name}${profile.builtin ? " •" : ""}`),
          el("span", { class: "ua-mono" }, profile.ua),
        ),
        el("div", { class: "row", style: { flexWrap: "nowrap" } },
          el("button", {
            class: "btn btn-sm",
            onclick: () => {
              editingId = profile.id;
              nameInput.value = profile.name;
              uaInput.value = profile.ua;
              platformSelect.value = profile.platform;
              saveBtn.textContent = t("profiles.save");
            },
          }, t("common.save")),
          profile.builtin
            ? el("button", {
                class: "btn btn-ghost btn-sm",
                title: t("profiles.reset"),
                onclick: async () => {
                  try {
                    await send("agent:resetProfile", { id: profile.id });
                    render();
                  } catch (err) {
                    toast(err.message, "error");
                  }
                },
              }, "↺")
            : el("button", {
                class: "btn btn-danger btn-sm",
                onclick: async () => {
                  try {
                    await send("agent:saveProfile", { _delete: true, id: profile.id });
                    render();
                  } catch (err) {
                    toast(err.message, "error");
                  }
                },
              }, t("profiles.delete")),
        ),
      ),
    ),
  );

  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("profiles.subtitle")),
    card(
      t("profiles.new"),
      el("div", { class: "profile-form", style: { display: "grid", gap: "8px", maxWidth: "640px" } },
        el("div", { class: "field" }, el("label", { class: "label" }, t("profiles.name")), nameInput),
        el("div", { class: "field" }, el("label", { class: "label" }, t("profiles.ua")), uaInput),
        el("div", { class: "row" },
          el("div", { class: "field grow" }, el("label", { class: "label" }, t("profiles.platform")), platformSelect),
          saveBtn,
        ),
      ),
    ),
    card(t("options.tabProfiles"), list),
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
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text" },
          el("strong", {}, t("appearance.jsOverride")),
          el("span", {}, t("appearance.jsOverrideHint")),
        ),
        el("input", {
          type: "checkbox", class: "switch", checked: settings.jsOverride !== false,
          onchange: (event) => saveAndRender({ jsOverride: event.target.checked }),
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
  else if (activeTab === "profiles") renderProfiles();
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
