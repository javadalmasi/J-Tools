/** J ADS Blocker — native Firefox toolbar popup logic. */
import { send, applyTheme, toast, icon, formatNum } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const { t, setLang, currentLang } = createI18n(STRINGS, "en");
const $ = (id) => document.getElementById(id);

let state = null;
let stats = null;

function render() {
  const lang = currentLang();
  document.title = t("app.name");
  $("app-name").textContent = t("app.name");

  const openOpts = $("open-options");
  openOpts.title = t("popup.settings");
  openOpts.setAttribute("aria-label", t("popup.settings"));
  openOpts.replaceChildren(icon("info", 16));

  const openSettings = $("open-settings");
  openSettings.replaceChildren(icon("settings", 16), document.createTextNode(t("popup.settings")));

  $("hint").textContent = t("popup.reloadHint");
  $("label-page").textContent = t("popup.blockedOnPage");
  $("label-total").textContent = t("popup.totalBlocked");

  const globalOn = state.enabled !== false;
  const effectiveOn = globalOn && !state.allowed;

  $("status-badge").textContent = effectiveOn ? t("common.on") : t("common.off");
  $("hero-dot").className = `fx-hero-dot ${effectiveOn ? "on" : "off"}`;

  if (!state.host) {
    $("hero-status").textContent = globalOn ? t("popup.protectOn") : t("popup.protectOff");
    $("site-host").textContent = t("popup.noSite");
    $("stat-page").textContent = "—";
  } else {
    $("site-host").textContent = state.host;
    $("stat-page").textContent = formatNum(state.blockedOnPage || 0, lang);
    $("hero-status").textContent = !globalOn
      ? t("popup.protectOff")
      : state.allowed
        ? t("popup.protectOff")
        : state.ready
          ? t("popup.protectOn")
          : t("popup.loading");
  }

  $("stat-total").textContent = formatNum(Number(stats?.stats?.total || 0), lang);

  const powerBtn = $("power-btn");
  powerBtn.textContent = globalOn ? t("popup.turnOff") : t("popup.turnOn");
  powerBtn.classList.toggle("secondary", globalOn);

  const sitePill = $("site-pill");
  const siteLabel = $("site-pill-label");
  $("site-pill-chevron").replaceChildren(icon("chevron", 15));
  if (!state.host) {
    sitePill.disabled = true;
    sitePill.classList.remove("paused");
    siteLabel.textContent = t("popup.noSite");
  } else {
    sitePill.disabled = false;
    sitePill.classList.toggle("paused", !!state.allowed);
    siteLabel.textContent = state.allowed
      ? t("popup.siteAllowed", { host: state.host })
      : t("popup.siteProtected", { host: state.host });
  }
}

async function boot() {
  applyTheme("system", { surface: "popup" });
  const [st, stStats, settings] = await Promise.all([
    send("ads:state", {}),
    send("stats:get", {}),
    send("settings:get", {}),
  ]);
  state = st;
  stats = stStats;
  if (settings?.lang) setLang(settings.lang);
  applyTheme(settings?.theme || "system", { surface: "popup" });

  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());

  $("power-btn").addEventListener("click", async () => {
    try {
      const next = state.enabled === false;
      await send("settings:set", { enabled: next });
      state.enabled = next;
      render();
      toast(next ? t("popup.protectOn") : t("popup.protectOff"), "success");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("site-pill").addEventListener("click", async () => {
    if (!state.host) return;
    try {
      const result = await send("ads:toggleSite", { host: state.host });
      state.allowed = !!result.allowed;
      render();
      if (result.allowed) toast(t("popup.allowSiteDone"), "success");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  render();
}

boot().catch((err) => {
  $("hero-status").textContent = err?.message || t("common.error");
});
