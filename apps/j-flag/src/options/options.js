/** J Flag — options page logic. */
import { el, send, toast, applyTheme, timeAgo, formatBytes, fa } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const { t, setLang, currentLang } = createI18n(STRINGS, "fa");

const nav = document.getElementById("nav");
const content = document.getElementById("content");
const pageTitle = document.getElementById("page-title");
const pageSubtitle = document.getElementById("page-subtitle");

let settings = { badgeEnabled: true, lang: "fa", theme: "system" };
let dbStatus = null;

const TABS = [
  { id: "database", title: () => t("options.tabDatabase") },
  { id: "appearance", title: () => t("options.tabAppearance") },
  { id: "about", title: () => t("options.tabAbout") },
];

let activeTab = "database";

function renderNav() {
  nav.replaceChildren(
    ...TABS.map((tab) =>
      el(
        "button",
        {
          class: tab.id === activeTab ? "active" : "",
          onclick: () => {
            activeTab = tab.id;
            render();
          },
        },
        tab.title(),
      ),
    ),
  );
}

function card(titleText, ...body) {
  return el("section", { class: "card" }, el("div", { class: "card-title" }, el("h3", {}, titleText)), ...body);
}

/* ------------------------------------------------------------ database tab */

function statusCell(label, value) {
  return el(
    "div",
    { class: "db-status-cell" },
    el("span", { class: "cell-label" }, label),
    el("span", { class: "cell-value" }, value),
  );
}

async function renderDatabase() {
  const status = dbStatus?.status || {};
  const counts = status.counts || {};
  const total = (counts.ipv4 || 0) + (counts.ipv6 || 0);

  const progressWrap = el("div", { class: "progress-wrap", id: "db-progress" },
    el("div", { class: "progress-track" }, el("div", { class: "progress-fill", id: "db-progress-fill" })),
    el("span", { class: "progress-label", id: "db-progress-label" }),
  );

  const updateBtn = el(
    "button",
    {
      class: "btn btn-primary",
      onclick: async () => {
        updateBtn.disabled = true;
        progressWrap.classList.add("active");
        try {
          const result = await send("flag:updateDB", {});
          toast(t("db.updateDone") + ` (${fa((result.counts?.ipv4 || 0) + (result.counts?.ipv6 || 0))} رکورد)`, "success");
          await refresh();
          render();
        } catch (err) {
          toast(`${t("db.updateFailed")} ${err.message}`, "error");
        } finally {
          updateBtn.disabled = false;
          progressWrap.classList.remove("active");
        }
      },
    },
    t("db.update"),
  );

  const fileInput = el("input", {
    type: "file",
    accept: ".csv,text/csv,.gz",
    class: "input",
    style: { maxWidth: "300px" },
    onchange: async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        let text = await file.text();
        if (file.name.endsWith(".gz")) {
          const stream = new Blob([await file.arrayBuffer()]).stream().pipeThrough(new DecompressionStream("gzip"));
          text = await new Response(stream).text();
        }
        await send("flag:importCSV", { text });
        toast(t("db.updateDone"), "success");
        await refresh();
        render();
      } catch (err) {
        toast(`${t("db.updateFailed")} ${err.message}`, "error");
      }
    },
  });

  const history = await send("flag:history", {});
  const backups = history.filter((r) => String(r.id).startsWith("backup-"));

  content.replaceChildren(
    card(
      t("db.status"),
      el(
        "div",
        { class: "db-status-grid" },
        statusCell(t("db.source"), status.source === "imported" ? t("db.imported") : t("db.bundled")),
        statusCell(t("db.builtAt"), status.builtAt ? timeAgo(status.builtAt) : t("common.none")),
        statusCell(
          t("db.importedAt"),
          status.importedAt ? timeAgo(status.importedAt) : t("common.none"),
        ),
        statusCell(
          t("db.records"),
          fa(Number(total || 0).toLocaleString("en-US")) + ` (IPv4: ${fa(counts.ipv4 || 0)} / IPv6: ${fa(counts.ipv6 || 0)})`,
        ),
        statusCell(t("db.countries"), fa(status.countries || 0)),
        statusCell(t("db.size"), formatBytes(status.sizeBytes || 0)),
      ),
      el("p", { class: "small muted" }, `${t("db.attribution")} — https://db-ip.com/`),
    ),
    card(
      t("db.update"),
      el("div", { class: "row" }, updateBtn),
      progressWrap,
    ),
    card(
      t("db.importCsv"),
      el("p", { class: "small muted" }, t("db.importCsvHint")),
      fileInput,
    ),
    card(
      t("db.backups"),
      backups.length
        ? el(
            "div",
            {},
            ...backups.map((backup) =>
              el(
                "div",
                { class: "backup-row" },
                el("div", {},
                  el("strong", {}, backup.name || "DB"),
                  el("div", { class: "backup-meta" }, `${backup.importedAt ? timeAgo(backup.importedAt) : ""} — ${fa((backup.counts?.ipv4 || 0) + (backup.counts?.ipv6 || 0))} رکورد`),
                ),
                el("button", {
                  class: "btn btn-sm",
                  onclick: async () => {
                    try {
                      await send("flag:rollback", { id: backup.id });
                      toast(t("db.updateDone"), "success");
                      await refresh();
                      render();
                    } catch (err) {
                      toast(err.message, "error");
                    }
                  },
                }, t("db.rollback")),
              ),
            ),
          )
        : el("p", { class: "small muted" }, t("db.noBackups")),
    ),
  );
}

/* --------------------------------------------------------- appearance tab */

function renderAppearance() {
  content.replaceChildren(
    card(
      t("appearance.lang"),
      el(
        "div",
        { class: "row" },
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
      el(
        "div",
        { class: "row" },
        ...[
          ["system", t("appearance.themeSystem")],
          ["dark", t("appearance.themeDark")],
          ["light", t("appearance.themeLight")],
        ].map(([value, label]) =>
          el("label", { class: "radio" }, el("input", {
            type: "radio", name: "theme", checked: (settings.theme || "system") === value,
            onchange: () => saveAndRender({ theme: value }),
          }, ), ` ${label}`),
        ),
      ),
    ),
    card(
      t("appearance.iconMode"),
      el("p", { class: "small muted" }, t("appearance.iconModeHint")),
      el(
        "div",
        { class: "row" },
        el("label", { class: "radio" }, el("input", {
          type: "radio", name: "iconmode", checked: (settings.iconMode || "flag") !== "code",
          onchange: () => saveAndRender({ iconMode: "flag" }),
        }), ` ${t("appearance.iconModeFlag")}`),
        el("label", { class: "radio" }, el("input", {
          type: "radio", name: "iconmode", checked: settings.iconMode === "code",
          onchange: () => saveAndRender({ iconMode: "code" }),
        }), ` ${t("appearance.iconModeCode")}`),
      ),
    ),
    card(
      t("appearance.badge"),
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text" },
          el("strong", {}, t("common.on") + " / " + t("common.off")),
          el("span", {}, t("appearance.badgeHint")),
        ),
        el("input", {
          type: "checkbox", class: "switch", checked: settings.badgeEnabled === true,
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
          el("p", { class: "small muted", style: { margin: 0 } }, t("about.license") + " — " + t("app.family")),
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

async function refresh() {
  const data = await send("flag:status", {});
  settings = data.settings || settings;
  dbStatus = data;
  applyTheme(settings.theme || "system");
}

function render() {
  document.title = `${t("app.name")} — ${t("options.title")}`;
  document.getElementById("app-name").textContent = t("app.name");
  document.getElementById("app-family").textContent = t("app.family");
  renderNav();
  const tab = TABS.find((x) => x.id === activeTab);
  pageTitle.textContent = tab.title();
  pageSubtitle.textContent = t("app.family");
  if (activeTab === "database") renderDatabase();
  else if (activeTab === "appearance") renderAppearance();
  else renderAbout();
}

document.getElementById("theme-toggle").addEventListener("click", () => {
  const next = (settings.theme || "system") === "dark" ? "light" : "dark";
  saveAndRender({ theme: next });
});

refresh()
  .then(() => {
    if (settings.lang) setLang(settings.lang);
    render();
  })
  .catch((err) => {
    content.replaceChildren(el("p", { class: "muted" }, err.message));
  });
