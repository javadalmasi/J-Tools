/** J Agent — native Firefox toolbar popup logic. */
import { send, applyTheme, toast, icon } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const { t, setLang } = createI18n(STRINGS, "en");
const $ = (id) => document.getElementById(id);

let state = null;

function updateUaPreview() {
  const uaBox = $("current-ua");
  const profile = (state?.profiles || []).find((p) => p.id === $("profile-select").value);
  if (profile) {
    uaBox.hidden = false;
    uaBox.textContent = profile.ua;
  } else {
    uaBox.hidden = true;
  }
}

function render() {
  document.title = t("app.name");
  $("app-name").textContent = t("app.name");

  const openOpts = $("open-options");
  openOpts.title = t("popup.settings");
  openOpts.setAttribute("aria-label", t("popup.settings"));
  openOpts.replaceChildren(icon("info", 16));

  const openSettings = $("open-settings");
  openSettings.replaceChildren(icon("settings", 16), document.createTextNode(t("popup.settings")));

  $("hint").textContent = t("popup.hint");
  $("label-profile").textContent = t("popup.profile");
  $("label-mode").textContent = t("popup.mode");
  $("option-subdomains").textContent = t("popup.modeSubdomains");
  $("option-exact").textContent = t("popup.modeExact");

  const host = state.host;
  const rule = state.rule;
  const isActive = !!(rule && rule.enabled);

  $("site-host").textContent = host || t("popup.noSite");
  $("status-badge").textContent = isActive ? t("common.on") : t("common.off");
  $("hero-dot").className = `fx-hero-dot ${isActive ? "on" : "off"}`;

  if (!host) {
    $("hero-status").textContent = t("popup.inactiveTitle");
    $("rule-controls").hidden = true;
    $("rule-actions").hidden = true;
    $("current-ua").hidden = true;
    return;
  }

  $("hero-status").textContent = isActive ? t("popup.activeTitle") : t("popup.inactiveTitle");
  $("rule-controls").hidden = false;

  const profileSelect = $("profile-select");
  if (!profileSelect.options.length) {
    profileSelect.replaceChildren(
      ...(state.profiles || []).map((profile) =>
        Object.assign(document.createElement("option"), {
          value: profile.id,
          textContent: profile.name,
        }),
      ),
    );
  }

  if (rule) {
    profileSelect.value = rule.uaProfileId;
    $("mode-select").value = rule.mode;
    $("apply-btn").textContent = t("popup.update");
    $("apply-btn").classList.toggle("secondary", isActive);
    $("rule-actions").hidden = false;
    $("toggle-pill-label").textContent = isActive ? t("popup.turnOff") : t("popup.turnOn");
    $("toggle-pill-chevron").replaceChildren(icon("chevron", 15));
    $("remove-btn").textContent = t("popup.remove");
  } else {
    $("apply-btn").textContent = t("popup.apply");
    $("apply-btn").classList.remove("secondary");
    $("rule-actions").hidden = true;
  }
  updateUaPreview();
}

async function boot() {
  applyTheme("system", { surface: "popup" });
  state = await send("agent:state", {});
  if (state.settings?.lang) setLang(state.settings.lang);
  applyTheme(state.settings?.theme || "system", { surface: "popup" });

  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("profile-select").addEventListener("change", updateUaPreview);

  $("apply-btn").addEventListener("click", async () => {
    if (!state.host) return;
    try {
      const saved = await send("agent:setRule", {
        host: state.rule?.host || state.host,
        mode: $("mode-select").value,
        uaProfileId: $("profile-select").value,
        enabled: true,
      });
      state.rule = saved;
      render();
      toast(t("common.saved"), "success");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("toggle-pill").addEventListener("click", async () => {
    if (!state.host) return;
    try {
      const updated = await send("agent:toggleRule", { host: state.rule?.host || state.host });
      state.rule = updated;
      render();
      toast(updated.enabled ? t("popup.activeTitle") : t("popup.inactiveTitle"), "success");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("remove-btn").addEventListener("click", async () => {
    if (!state.host) return;
    try {
      await send("agent:removeRule", { host: state.rule?.host || state.host });
      state.rule = null;
      render();
      toast(t("common.saved"), "success");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  render();
}

boot().catch((err) => {
  $("hero-status").textContent = err?.message || t("common.error");
});
