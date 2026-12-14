/** J App Detector — popup logic. */
import { el, send, applyTheme, toast, fa, esc } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";
import { monogramIcon } from "../modules/icons.js";

const { t, setLang } = createI18n(STRINGS, "fa");
const $ = (id) => document.getElementById(id);

const CATEGORY_ORDER = [
  "cms",
  "ecommerce",
  "websiteBuilder",
  "blog",
  "forum",
  "wiki",
  "lms",
  "crm",
  "dms",
  "calendar",
  "programmingLanguage",
  "webFramework",
  "jsFramework",
  "jsLibrary",
  "uiFramework",
  "cssFramework",
  "richText",
  "graphics",
  "videoPlayer",
  "maps",
  "fontScript",
  "webServer",
  "reverseProxy",
  "loadBalancer",
  "cache",
  "cdn",
  "database",
  "searchEngine",
  "ssl",
  "dns",
  "security",
  "captcha",
  "auth",
  "hosting",
  "buildTool",
  "staticSiteGenerator",
  "pwa",
  "api",
  "devTool",
  "monitoring",
  "analytics",
  "tagManager",
  "advertising",
  "marketing",
  "email",
  "payment",
  "chat",
  "commentSystem",
  "abTesting",
  "personalisation",
  "cookieCompliance",
  "reviewSystem",
  "mobileFramework",
  "other",
];

async function boot() {
  applyTheme("system");
  const state = await send("detect:forTab", {});
  if (state.settings?.lang) setLang(state.settings.lang);
  applyTheme(state.settings?.theme || "system");

  document.title = t("app.name");
  $("app-name").textContent = t("app.name");
  $("open-options").title = t("popup.settings");
  $("open-options").setAttribute("aria-label", t("popup.settings"));
  $("open-settings").textContent = t("popup.settings");
  $("cve-note").textContent = state.settings?.cveEnabled === false ? t("popup.cveDisabled") : t("popup.cveNote");
  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());

  const pill = $("status-pill");
  const host = state.host;
  $("site-host").textContent = host || "";
  if (!host) {
    pill.textContent = t("popup.noSite");
    return;
  }
  pill.classList.add("active");
  pill.textContent = t("popup.detecting");

  const technologies = state.technologies || [];
  if (!technologies.length) {
    pill.textContent = t("popup.noTech");
    return;
  }
  pill.textContent = t("popup.count").replace("{count}", fa(technologies.length));

  const list = $("tech-list");
  const groups = new Map();
  for (const tech of technologies) {
    const category = tech.categories?.[0] || "other";
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(tech);
  }
  const ordered = [...groups.keys()].sort((a, b) => rank(a) - rank(b));
  function rank(category) {
    const index = CATEGORY_ORDER.indexOf(category);
    return index < 0 ? 99 : index;
  }

  let totalCves = 0;

  for (const category of ordered) {
    list.appendChild(el("div", { class: "tech-group-title" }, t(`category.${category}`)));
    for (const tech of groups.get(category)) {
      const iconSrc = `../assets/technology-icons/${tech.id}.svg`;
      const cveBtn =
        tech.cpe && tech.version && state.settings?.cveEnabled !== false
          ? el("button", { class: "cve-btn", onclick: (event) => checkCve(event, tech) }, t("popup.cveCheck"))
          : tech.cpe && !tech.version
            ? el("span", { class: "small soft", title: t("popup.cveNeeds") }, "CVE?")
            : null;
      list.appendChild(
        el("div", { class: "tech-row" },
          el("img", { src: iconSrc, alt: "", onerror: (event) => (event.target.src = monogramIcon(tech)) }),
          el("span", { class: "tech-name", title: tech.description || tech.name }, tech.name),
          tech.version ? el("span", { class: "tech-version" }, tech.version) : null,
          el("span", { class: "tech-actions" }, cveBtn),
        ),
      );
    }
  }

  async function checkCve(event, tech) {
    const button = event.target;
    const row = button.closest(".tech-row");
    let results = row.querySelector(".cve-results");
    if (results) {
      results.remove();
      return;
    }
    button.disabled = true;
    button.textContent = t("popup.cveChecking");
    try {
      const result = await send("cve:forTech", { id: tech.id, cpe: tech.cpe, version: tech.version });
      results = el("div", { class: "cve-results" });
      if (!result.cves.length) {
        results.appendChild(el("div", { class: "small muted" }, t("popup.cveNone")));
      } else {
        totalCves += result.cves.length;
        const summary = $("cve-summary");
        summary.classList.remove("hidden");
        summary.textContent = t("popup.cveFound").replace("{count}", fa(totalCves)) + ` — ${tech.name} ${tech.version}`;
        for (const vuln of result.cves.slice(0, 12)) {
          results.appendChild(
            el("div", { class: "cve-item" },
              el("div", { class: "cve-head" },
                el("a", { class: "cve-id", href: vuln.url, target: "_blank", rel: "noreferrer noopener" }, vuln.id),
                vuln.score !== undefined ? el("span", {
                  class: `badge ${severityClass(vuln.severity)}`,
                }, `${vuln.severity} ${vuln.score}`) : null,
                vuln.affected_range ? el("span", { class: "small soft", dir: "ltr" }, vuln.affected_range) : null,
              ),
              vuln.description ? el("div", { class: "cve-desc" }, vuln.description) : null,
            ),
          );
        }
        if (result.cves.length > 12) {
          results.appendChild(el("div", { class: "small soft" }, `+${fa(result.cves.length - 12)}`));
        }
      }
      row.appendChild(results);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      button.disabled = false;
      button.textContent = t("popup.cveCheck");
    }
  }
}

function severityClass(severity) {
  switch (String(severity).toUpperCase()) {
    case "CRITICAL":
    case "HIGH":
      return "badge-danger";
    case "MEDIUM":
      return "badge-warning";
    case "LOW":
      return "badge-muted";
    default:
      return "badge-muted";
  }
}

boot().catch((err) => {
  $("status-pill").textContent = err?.message || t("common.error");
});
