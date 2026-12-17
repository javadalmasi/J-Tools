import { send, applyTheme, icon, formatNum, toast } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const $ = (id) => document.getElementById(id);
const { t, setLang, currentLang } = createI18n(STRINGS, "en");

let state = null;

function render() {
  if (!state) return;
  const lang = currentLang();
  const s = state.settings || {};
  const resolved = state.resolved || {};
  const active = !!resolved.active;
  const globalOn = s.enabled === true;
  const aiDefaultOn = s.enableOnAiSites !== false;

  $("app-name").textContent = t("appName");
  $("open-options").title = t("settings");
  $("open-options").setAttribute("aria-label", t("settings"));
  $("open-options").replaceChildren(icon("info", 16));
  $("open-settings").replaceChildren(icon("settings", 16), document.createTextNode(t("settings")));
  $("label-font").textContent = t("quickFont");
  $("label-scale").textContent = t("fontScale");
  $("scale-down").replaceChildren(icon("minus", 13));
  $("scale-up").replaceChildren(icon("plus", 13));
  $("hint").textContent = t("reloadHint");

  $("status-badge").textContent = active ? t("on") : t("off");
  $("hero-dot").className = `fx-hero-dot ${active ? "on" : "off"}`;

  if (state.host) {
    $("hero-status").textContent = active
      ? (resolved.font?.name || "Vazirmatn")
      : (aiDefaultOn ? t("siteOffTitle") : t("pausedTitle"));
    $("site-host").textContent = state.host;
  } else {
    $("hero-status").textContent = globalOn
      ? (resolved.font?.name || "Vazirmatn")
      : (aiDefaultOn ? t("selectiveAiTitle") : t("pausedTitle"));
    $("site-host").textContent = t("noSite");
  }

  const powerBtn = $("power-btn");
  if (state.host) {
    powerBtn.textContent = active
      ? t("turnOffSite", { host: state.host })
      : t("turnOnSite", { host: state.host });
    powerBtn.classList.toggle("secondary", active);
  } else {
    powerBtn.textContent = globalOn ? t("turnOff") : t("turnOn");
    powerBtn.classList.toggle("secondary", globalOn);
  }

  const siteRow = $("site-row");
  const siteToggle = $("site-toggle");
  const siteLabel = $("site-pill-label");
  const siteSub = $("site-pill-sub");
  if (!state.host) {
    siteRow.classList.add("paused");
    siteToggle.checked = false;
    siteToggle.disabled = true;
    siteLabel.textContent = t("noSite");
    siteSub.textContent = aiDefaultOn ? t("selectiveAiHint") : "";
  } else {
    siteRow.classList.toggle("paused", !active);
    siteToggle.disabled = false;
    siteToggle.checked = active;
    siteLabel.textContent = active
      ? t("siteActive", { host: state.host })
      : t("sitePaused", { host: state.host });
    if (resolved.reason === "ai-default") siteSub.textContent = t("reasonAiDefault");
    else if (resolved.reason === "rule") siteSub.textContent = t("reasonCustomRule");
    else if (resolved.reason === "rule-disabled") siteSub.textContent = t("reasonDisabledRule");
    else if (resolved.reason === "global") siteSub.textContent = t("reasonGlobal");
    else siteSub.textContent = t("reasonOffByDefault");
  }

  const sel = $("font-select");
  sel.replaceChildren();
  for (const preset of state.presets || []) {
    const opt = document.createElement("option");
    opt.value = preset.id;
    opt.textContent = preset.name;
    opt.selected = (resolved.font?.id || s.defaultFontId) === preset.id;
    sel.append(opt);
  }

  const scale = resolved.scalePercent ?? s.scalePercent ?? 100;
  $("scale-val").textContent = `${formatNum(scale, lang)}%`;
}

async function refresh() {
  state = await send("font:state", {});
  if (state?.settings?.lang) setLang(state.settings.lang);
  applyTheme(state?.settings?.theme || "system", { surface: "popup" });
  render();
}

async function toggleCurrentSite() {
  if (!state?.host) return;
  await send("font:toggleSite", { host: state.host });
  toast(t("saved"), "success");
  await refresh();
}

async function boot() {
  applyTheme("system", { surface: "popup" });
  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());

  $("power-btn").addEventListener("click", async () => {
    if (state?.host) {
      await toggleCurrentSite();
    } else {
      const next = state?.settings?.enabled !== true;
      await send("settings:set", { enabled: next });
      await refresh();
    }
  });

  $("site-toggle").addEventListener("change", () => {
    toggleCurrentSite();
  });

  $("site-row").addEventListener("click", (e) => {
    if (e.target === $("site-toggle") || !state?.host) return;
    toggleCurrentSite();
  });

  $("font-select").addEventListener("change", async (e) => {
    const fontId = e.target.value;
    if (state?.host && state.resolved?.rule) {
      await send("font:setRule", { ...state.resolved.rule, fontId });
    } else {
      await send("settings:set", { defaultFontId: fontId });
    }
    toast(t("saved"), "success");
    await refresh();
  });

  async function stepScale(delta) {
    const cur = state?.resolved?.scalePercent ?? state?.settings?.scalePercent ?? 100;
    const next = Math.max(80, Math.min(150, cur + delta));
    await send("settings:set", { scalePercent: next });
    await refresh();
  }

  $("scale-down").addEventListener("click", () => stepScale(-5));
  $("scale-up").addEventListener("click", () => stepScale(5));

  await refresh();
}

boot();
