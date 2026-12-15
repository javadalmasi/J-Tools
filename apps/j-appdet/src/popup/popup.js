/** J App Detector — native Firefox toolbar popup logic. */
import { el, send, applyTheme, toast, formatNum, icon } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";
import { monogramIcon } from "../modules/icons.js";

const { t, setLang, currentLang } = createI18n(STRINGS, "en");
const $ = (id) => document.getElementById(id);

const CATEGORY_ORDER = [
  "cms", "ecommerce", "websiteBuilder", "blog", "forum", "wiki", "lms", "crm", "dms", "calendar",
  "programmingLanguage", "webFramework", "jsFramework", "jsLibrary", "uiFramework", "cssFramework",
  "richText", "graphics", "videoPlayer", "maps", "fontScript", "webServer", "reverseProxy",
  "loadBalancer", "cache", "cdn", "database", "searchEngine", "ssl", "dns", "security", "captcha",
  "auth", "hosting", "buildTool", "staticSiteGenerator", "pwa", "api", "devTool", "monitoring",
  "analytics", "tagManager", "advertising", "marketing", "email", "payment", "chat", "commentSystem",
  "abTesting", "personalisation", "cookieCompliance", "reviewSystem", "mobileFramework", "other",
];

let state = null;
let totalCves = 0;

function rank(category) {
  const index = CATEGORY_ORDER.indexOf(category);
  return index < 0 ? 99 : index;
}

function severityClass(severity) {
  switch (String(severity).toUpperCase()) {
    case "CRITICAL":
    case "HIGH":
      return "badge-danger";
    case "MEDIUM":
      return "badge-warning";
    default:
      return "badge-muted";
  }
}

async function renderState() {
  const lang = currentLang();
  document.title = t("app.name");
  $("app-name").textContent = t("app.name");

  const openOpts = $("open-options");
  openOpts.title = t("popup.settings");
  openOpts.setAttribute("aria-label", t("popup.settings"));
  openOpts.replaceChildren(icon("info", 16));

  const openSettings = $("open-settings");
  openSettings.replaceChildren(icon("settings", 16), document.createTextNode(t("popup.settings")));

  $("cve-note").textContent = state.settings?.cveEnabled === false ? t("popup.cveDisabled") : t("popup.cveNote");

  const paused = !!state.paused || state.settings?.enabled === false;
  const host = state.host;
  const technologies = state.technologies || [];

  $("status-badge").textContent = paused ? t("common.off") : t("common.on");
  $("hero-dot").className = `fx-hero-dot ${paused || !host ? "off" : "on"}`;
  $("site-host").textContent = host || t("popup.noSite");

  const rescanBtn = $("rescan-btn");
  if (paused) {
    $("hero-status").textContent = t("popup.paused");
    rescanBtn.textContent = t("popup.turnOn");
    rescanBtn.classList.remove("secondary");
  } else {
    $("hero-status").textContent = !host
      ? t("popup.noSite")
      : technologies.length
        ? t("popup.count", { count: formatNum(technologies.length, lang) })
        : t("popup.noTech");
    rescanBtn.textContent = t("popup.rescan");
    rescanBtn.classList.add("secondary");
  }

  const list = $("tech-list");
  list.replaceChildren();
  totalCves = 0;
  $("cve-summary").classList.add("hidden");

  if (!host || paused || !technologies.length) return;

  const groups = new Map();
  for (const tech of technologies) {
    const category = tech.categories?.[0] || "other";
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(tech);
  }
  const ordered = [...groups.keys()].sort((a, b) => rank(a) - rank(b));

  for (const category of ordered) {
    const catKey = `category.${category}`;
    const catLabel = t(catKey);
    const groupBox = el("div", { class: "tech-group" },
      el("div", { class: "tech-group-title" }, catLabel === catKey ? category : catLabel),
    );
    for (const tech of groups.get(category)) {
      const iconSrc = tech.icon
        ? `../assets/technology-icons/${tech.icon}`
        : `../assets/technology-icons/${tech.id}.svg`;
      const itemWrap = el("div", { class: "tech-item" });
      const cveBtn =
        tech.cpe && tech.version && state.settings?.cveEnabled !== false
          ? el("button", { type: "button", class: "cve-btn", onclick: (event) => checkCve(event, tech, itemWrap) }, t("popup.cveCheck"))
          : tech.cpe && !tech.version
            ? el("span", { class: "small soft", title: t("popup.cveNeeds") }, "CVE?")
            : null;
      itemWrap.appendChild(
        el("div", { class: "tech-row" },
          el("img", { src: iconSrc, alt: "", onerror: (event) => (event.target.src = monogramIcon(tech)) }),
          el("span", { class: "tech-name", title: tech.description || tech.name }, tech.name),
          tech.version ? el("span", { class: "tech-version" }, tech.version) : null,
          el("span", { class: "tech-actions" }, cveBtn),
        ),
      );
      groupBox.appendChild(itemWrap);
    }
    list.appendChild(groupBox);
  }
}

async function checkCve(event, tech, itemWrap) {
  const lang = currentLang();
  const button = event.currentTarget;
  let results = itemWrap.querySelector(".cve-results");
  if (results) {
    results.remove();
    return;
  }
  button.disabled = true;
  button.textContent = t("popup.cveChecking");
  try {
    const result = await send("cve:forTech", { id: tech.id, cpe: tech.cpe, version: tech.version });
    results = el("div", { class: "cve-results" });
    if (!result.cves?.length) {
      results.appendChild(el("div", { class: "small muted" }, t("popup.cveNone")));
    } else {
      totalCves += result.cves.length;
      const summary = $("cve-summary");
      summary.classList.remove("hidden");
      summary.textContent = `${t("popup.cveFound", { count: formatNum(totalCves, lang) })} — ${tech.name} ${tech.version}`;
      for (const vuln of result.cves.slice(0, 12)) {
        results.appendChild(
          el("div", { class: "cve-item" },
            el("div", { class: "cve-head" },
              el("a", { class: "cve-id", href: vuln.url, target: "_blank", rel: "noreferrer noopener" }, vuln.id),
              vuln.score !== undefined
                ? el("span", { class: `badge ${severityClass(vuln.severity)}` }, `${vuln.severity} ${vuln.score}`)
                : null,
              vuln.affected_range ? el("span", { class: "small soft", dir: "ltr" }, vuln.affected_range) : null,
            ),
            vuln.description ? el("div", { class: "cve-desc" }, vuln.description) : null,
          ),
        );
      }
    }
    itemWrap.appendChild(results);
  } catch (err) {
    toast(err.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = t("popup.cveCheck");
  }
}

async function boot() {
  applyTheme("system", { surface: "popup" });
  state = await send("detect:forTab", {});
  if (state.settings?.lang) setLang(state.settings.lang);
  applyTheme(state.settings?.theme || "system", { surface: "popup" });

  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("rescan-btn").addEventListener("click", async () => {
    try {
      if (state.paused || state.settings?.enabled === false) {
        await send("settings:set", { enabled: true });
      }
      state = await send("detect:forTab", {});
      await renderState();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  await renderState();
}

boot().catch((err) => {
  $("hero-status").textContent = err?.message || t("common.error");
});
