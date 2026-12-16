import { send, applyTheme, icon, toast, formatNum } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const $ = (id) => document.getElementById(id);
const { t, setLang, currentLang } = createI18n(STRINGS, "en");

let state = null;

function render() {
  if (!state) return;
  const lang = currentLang();
  const s = state.settings || {};
  const res = state.resolved || {};
  const globalOn = s.enabled !== false;
  const supported = Boolean(res.supported);
  const active = Boolean(res.active);

  $("app-name").textContent = t("appName");
  $("open-options").title = t("settings");
  $("open-options").setAttribute("aria-label", t("settings"));
  $("open-options").replaceChildren(icon("info", 16));
  $("open-settings").replaceChildren(icon("settings", 16), document.createTextNode(t("settings")));
  $("site-pill-chevron").replaceChildren(icon("chevron", 15));
  $("hint").textContent = t("popupHint");

  if (!globalOn) {
    $("status-badge").textContent = t("off");
    $("hero-dot").className = "fx-hero-dot off";
    $("hero-status").textContent = t("off");
  } else if (!state.host) {
    $("status-badge").textContent = t("off");
    $("hero-dot").className = "fx-hero-dot off";
    $("hero-status").textContent = t("noSite");
  } else if (!supported) {
    $("status-badge").textContent = t("unsupported");
    $("hero-dot").className = "fx-hero-dot";
    $("hero-status").textContent = t("unsupportedTitle");
  } else {
    $("status-badge").textContent = active ? t("on") : t("off");
    $("hero-dot").className = `fx-hero-dot ${active ? "on" : "off"}`;
    $("hero-status").textContent =
      res.source === "custom"
        ? t("customProfile")
        : t("activeProfile", { name: res.profile?.name || state.host });
  }

  $("site-host").textContent = state.host || t("noSite");

  const powerBtn = $("power-btn");
  powerBtn.textContent = globalOn ? t("turnOff") : t("turnOn");
  powerBtn.classList.toggle("secondary", globalOn);

  const sitePill = $("site-pill");
  const siteLabel = $("site-pill-label");
  if (!state.host) {
    sitePill.disabled = true;
    siteLabel.textContent = t("noSite");
  } else if (!supported || res.source !== "custom") {
    sitePill.disabled = false;
    siteLabel.textContent = res.supported && res.source === "custom"
      ? t("manageCustomCss", { host: state.host })
      : t("addCurrentSite");
  } else {
    sitePill.disabled = false;
    siteLabel.textContent = t("manageCustomCss", { host: state.host });
  }

  // Interactive J Font bridge card (J RTL delegates fonts exclusively to J Font)
  $("jfont-title").textContent = t("fontBridgeTitle");
  $("jfont-desc").textContent = t("fontBridgeDesc");
  const jf = state.jfont || {};
  const badge = $("jfont-badge");
  if (jf.installed && jf.resolved?.font) {
    badge.className = "badge badge-accent";
    badge.textContent = t("jfontActiveSummary", {
      font: jf.resolved.font.name,
      scale: formatNum(jf.resolved.scalePercent || 100, lang),
    });
  } else {
    badge.className = "badge badge-muted";
    badge.textContent = t("jfontNotInstalled");
  }

  const openJFont = $("open-jfont");
  openJFont.replaceChildren(icon("external", 14), document.createTextNode(t("openJFont")));
}

async function refresh() {
  state = await send("rtl:state", {});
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
    if (!state.resolved?.customSite) {
      await send("rtl:saveCustomSite", {
        host: state.host,
        mode: "subdomains",
        customCss: "",
        enabled: true,
      });
      toast(t("saved"), "success");
    }
    const url = browser.runtime.getURL("src/options/index.html") + `#custom:${encodeURIComponent(state.host)}`;
    await browser.tabs.create({ url });
  });

  $("open-jfont").addEventListener("click", async () => {
    try {
      const res = await send("jfont:open", {});
      if (res?.needsJFont) toast(t("jfontNotInstalled"), "info");
    } catch {
      toast(t("jfontNotInstalled"), "info");
    }
  });

  await refresh();
}

boot();
