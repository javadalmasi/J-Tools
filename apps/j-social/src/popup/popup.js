import { createI18n } from "../shared/i18n.js";
import { send, icon, applyTheme, toast } from "../shared/ui.js";
import { STRINGS } from "../strings.js";
import { PLATFORMS } from "../modules/social.js";

const i18n = createI18n(STRINGS, "en");
const { t } = i18n;

let state = null;

async function render() {
  state = await send("social:state");
  const s = state.settings || {};

  i18n.setLang(s.lang || "en");
  i18n.applyDocument();
  applyTheme(s.theme || "system", { surface: "popup" });

  document.getElementById("app-name").textContent = t("appName");

  const optBtn = document.getElementById("open-options");
  optBtn.title = t("settingsTitle");
  optBtn.setAttribute("aria-label", t("settingsTitle"));
  optBtn.replaceChildren(icon("info", 17));

  const focusOn = s.focusEnabled !== false;
  document.getElementById("hero-status").textContent = focusOn ? t("focusActive") : t("focusPaused");
  const platName = PLATFORMS.find((p) => p.id === state.active?.platform)?.name || "Direct Media";
  document.getElementById("hero-sub").textContent = `${platName} · ${state.libraryCount || 0} ${t("savedItems")}`;

  const dot = document.getElementById("hero-dot");
  dot.className = "fx-hero-dot " + (focusOn ? "on" : "off");

  document.getElementById("open-studio-btn").textContent = t("openStudio");
  document.getElementById("save-page-label").textContent = t("saveCurrentPage");
  document.getElementById("save-page-chevron").replaceChildren(icon("chevronRight", 16));

  document.getElementById("lbl-focus").textContent = t("masterFocus");
  document.getElementById("chk-focus").checked = focusOn;
  document.getElementById("lbl-shorts").textContent = t("hideYtShorts");
  document.getElementById("chk-shorts").checked = s.hideYoutubeShorts !== false;
  document.getElementById("lbl-recs").textContent = t("hideYtRecs");
  document.getElementById("chk-recs").checked = s.hideYoutubeRecommendations !== false;

  const settingsLink = document.getElementById("open-settings");
  settingsLink.replaceChildren(icon("settings", 17), document.createTextNode(" " + t("settingsTitle")));
}

document.getElementById("open-studio-btn").addEventListener("click", async () => {
  await send("social:openStudio");
  window.close();
});

document.getElementById("save-page-pill").addEventListener("click", async () => {
  await send("social:saveCurrentTab");
  toast(t("savedToast"));
  await render();
});

document.getElementById("chk-focus").addEventListener("change", async (e) => {
  await send("settings:set", { focusEnabled: e.target.checked });
  await render();
});

document.getElementById("chk-shorts").addEventListener("change", async (e) => {
  await send("settings:set", { hideYoutubeShorts: e.target.checked });
});

document.getElementById("chk-recs").addEventListener("change", async (e) => {
  await send("settings:set", { hideYoutubeRecommendations: e.target.checked });
});

for (const id of ["open-options", "open-settings"]) {
  document.getElementById(id).addEventListener("click", () => {
    browser.runtime.openOptionsPage();
    window.close();
  });
}

render();
