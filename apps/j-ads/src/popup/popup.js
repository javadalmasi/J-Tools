/** J ADS Blocker — popup logic. */
import { send, applyTheme, toast, fa } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const { t, setLang } = createI18n(STRINGS, "fa");
const $ = (id) => document.getElementById(id);

let state = null;
let stats = null;

async function boot() {
  applyTheme("system");
  [state, stats] = await Promise.all([send("ads:state", {}), send("stats:get", {})]);
  const settings = await send("settings:get", {});
  if (settings.lang) setLang(settings.lang);
  applyTheme(settings.theme || "system");

  document.title = t("app.name");
  $("app-name").textContent = t("app.name");
  $("open-options").title = t("popup.settings");
  $("open-options").setAttribute("aria-label", t("popup.settings"));
  $("open-settings").textContent = t("popup.settings");
  $("hint").textContent = t("popup.reloadHint");
  $("label-page").textContent = t("popup.blockedOnPage");
  $("label-total").textContent = t("popup.totalBlocked");
  $("label-protect").textContent = t("popup.protectOn");
  $("label-site").textContent = t("popup.allowSite");
  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());

  const pill = $("status-pill");
  if (!state.host) {
    pill.replaceChildren(dot(), document.createTextNode(t("popup.noSite")));
    $("stat-page").textContent = "—";
  } else {
    $("site-host").textContent = state.host;
    $("stat-page").textContent = fa(state.blockedOnPage);
    pill.classList.toggle("active", state.enabled && !state.allowed);
    pill.classList.toggle("inactive", !state.enabled || state.allowed);
    pill.replaceChildren(
      dot(),
      document.createTextNode(
        !state.enabled || state.allowed ? t("popup.protectOff") : state.ready ? t("popup.protectOn") : t("popup.loading"),
      ),
    );
  }
  $("stat-total").textContent = fa(Number(stats?.stats?.total || 0).toLocaleString("en-US"));

  $("protect-switch").checked = state.enabled !== false;
  $("protect-switch").addEventListener("change", async (event) => {
    try {
      await send("settings:set", { enabled: event.target.checked });
      window.close();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  const siteSwitch = $("site-switch");
  siteSwitch.checked = state.allowed;
  $("site-state").textContent = state.host
    ? state.allowed
      ? t("common.disabled")
      : t("common.enabled")
    : "";
  siteSwitch.addEventListener("change", async (event) => {
    try {
      const result = await send("ads:toggleSite", { host: state.host });
      if (event.target.checked) toast(t("popup.allowSiteDone"), "success");
      $("site-state").textContent = result.allowed ? t("common.disabled") : t("common.enabled");
    } catch (err) {
      toast(err.message, "error");
    }
  });
}

function dot() {
  const span = document.createElement("span");
  span.className = "dot";
  return span;
}

boot().catch((err) => {
  $("status-pill").textContent = err?.message || t("common.error");
});
