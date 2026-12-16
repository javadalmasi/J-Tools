import { send, applyTheme, icon, formatNum, toast } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const $ = (id) => document.getElementById(id);
const { t, setLang, currentLang } = createI18n(STRINGS, "en");

let state = null;

function render() {
  if (!state) return;
  const lang = currentLang();
  const s = state.settings;
  const active = !!state.resolved?.active;
  const globalOn = s.enabled !== false;

  $("app-name").textContent = t("appName");
  $("open-options").title = t("settings");
  $("open-options").setAttribute("aria-label", t("settings"));
  $("open-options").replaceChildren(icon("info", 16));
  $("open-settings").replaceChildren(icon("settings", 16), document.createTextNode(t("settings")));
  $("site-pill-chevron").replaceChildren(icon("chevron", 15));
  $("label-font").textContent = t("quickFont");
  $("label-scale").textContent = t("fontScale");
  $("scale-down").replaceChildren(icon("minus", 13));
  $("scale-up").replaceChildren(icon("plus", 13));
  $("hint").textContent = t("reloadHint");

  $("status-badge").textContent = active ? t("on") : t("off");
  $("hero-dot").className = `fx-hero-dot ${active ? "on" : "off"}`;
  $("hero-status").textContent = globalOn
    ? `${state.resolved?.font?.name || "Vazirmatn"}`
    : t("pausedTitle");
  $("site-host").textContent = state.host || t("noSite");

  const powerBtn = $("power-btn");
  powerBtn.textContent = globalOn ? t("turnOff") : t("turnOn");
  powerBtn.classList.toggle("secondary", globalOn);

  const sitePill = $("site-pill");
  const siteLabel = $("site-pill-label");
  if (!state.host) {
    sitePill.disabled = true;
    sitePill.classList.remove("paused");
    siteLabel.textContent = t("noSite");
  } else {
    sitePill.disabled = false;
    sitePill.classList.toggle("paused", !active);
    siteLabel.textContent = active
      ? t("siteActive", { host: state.host })
      : t("sitePaused", { host: state.host });
  }

  const sel = $("font-select");
  sel.replaceChildren();
  for (const preset of state.presets || []) {
    const opt = document.createElement("option");
    opt.value = preset.id;
    opt.textContent = preset.name;
    opt.selected = (state.resolved?.font?.id || s.defaultFontId) === preset.id;
    sel.append(opt);
  }

  const scale = state.resolved?.scalePercent ?? s.scalePercent ?? 100;
  $("scale-val").textContent = `${formatNum(scale, lang)}%`;
}

async function refresh() {
  state = await send("font:state", {});
  if (state?.settings?.lang) setLang(state.settings.lang);
  applyTheme(state?.settings?.theme || "system", { surface: "popup" });
  render();
}

async function boot() {
  applyTheme("system", { surface: "popup" });
  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());

  $("power-btn").addEventListener("click", async () => {
    const next = state?.settings?.enabled === false;
    await send("settings:set", { enabled: next });
    await refresh();
  });

  $("site-pill").addEventListener("click", async () => {
    if (!state?.host) return;
    await send("font:toggleSite", { host: state.host });
    await refresh();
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
