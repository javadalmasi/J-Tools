import { send, applyTheme, icon } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const $ = (id) => document.getElementById(id);
const { t, setLang } = createI18n(STRINGS, "en");

let state = null;
let lastActiveMode = "smart";

function render() {
  if (!state) return;
  const s = state.settings;
  const mode = s.mode || "direct";
  if (mode !== "direct") lastActiveMode = mode;

  $("app-name").textContent = t("appName");
  $("open-options").title = t("settings");
  $("open-options").setAttribute("aria-label", t("settings"));
  $("open-options").replaceChildren(icon("info", 16));
  $("open-settings").replaceChildren(icon("settings", 16), document.createTextNode(t("settings")));
  $("site-pill-chevron").replaceChildren(icon("chevron", 15));
  $("label-mode").textContent = t("modeLabel");
  $("label-profile").textContent = t("profileLabel");
  $("label-dns").textContent = t("dnsActiveLabel");
  $("hint").textContent = t("helperNote");

  const isOn = mode !== "direct";
  $("status-badge").textContent =
    mode === "global" ? t("badgeGlobal") : mode === "smart" ? t("badgeSmart") : t("badgeOff");
  $("hero-dot").className = `fx-hero-dot ${isOn ? "on" : "off"}`;
  $("hero-status").textContent =
    mode === "global" ? t("heroGlobal") : mode === "smart" ? t("heroSmart") : t("heroDirect");
  const ccTag = state.countryCode ? ` · ${state.countryCode}` : "";
  $("site-host").textContent = state.host ? `${state.host}${ccTag}` : t("noSite");

  const powerBtn = $("power-btn");
  powerBtn.textContent = isOn ? t("turnOff") : t("turnOn");
  powerBtn.classList.toggle("secondary", isOn);

  const sitePill = $("site-pill");
  const siteLabel = $("site-pill-label");
  if (!state.host) {
    sitePill.disabled = true;
    siteLabel.textContent = t("noSite");
  } else if (state.decision?.reason === "bypass") {
    sitePill.disabled = true;
    siteLabel.textContent = t("siteBypassed");
  } else if (state.decision?.reason === "geo-direct") {
    sitePill.disabled = false;
    siteLabel.textContent = t("siteGeoDirect", { cc: state.decision.countryCode || state.countryCode || "GEO" });
  } else if (state.decision?.reason === "geo-proxy" && state.decision?.profile) {
    sitePill.disabled = false;
    siteLabel.textContent = t("siteGeoProxy", {
      cc: state.decision.countryCode || state.countryCode || "GEO",
      profile: state.decision.profile.name,
    });
  } else if (state.decision?.profile) {
    sitePill.disabled = false;
    siteLabel.textContent = t("siteVia", { profile: state.decision.profile.name });
  } else {
    sitePill.disabled = false;
    siteLabel.textContent = t("siteDirect", { host: state.host });
  }

  const dnsCfg = state.decision?.dnsConfig;
  const dnsBadge = $("dns-status-pill");
  if (dnsBadge) {
    if (dnsCfg) {
      const kindTag = dnsCfg.kind === "proxy" ? t("dnsKindProxy") : t("dnsKindDirect");
      dnsBadge.textContent = `${kindTag}: ${dnsCfg.label}`;
      dnsBadge.title = `${dnsCfg.label} (${dnsCfg.endpoint})`;
    } else {
      dnsBadge.textContent = "—";
    }
  }

  const modeSel = $("mode-select");
  modeSel.replaceChildren();
  for (const [val, label] of [
    ["smart", t("modeSmart")],
    ["global", t("modeGlobal")],
    ["direct", t("modeDirect")],
  ]) {
    const opt = document.createElement("option");
    opt.value = val;
    opt.textContent = label;
    opt.selected = mode === val;
    modeSel.append(opt);
  }

  const profSel = $("profile-select");
  profSel.replaceChildren();
  for (const p of s.profiles || []) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.name;
    opt.selected = s.activeProfileId === p.id;
    profSel.append(opt);
  }
}

async function refresh() {
  state = await send("proxy:state", {});
  if (state?.settings?.lang) setLang(state.settings.lang);
  applyTheme(state?.settings?.theme || "system", { surface: "popup" });
  render();
}

async function boot() {
  applyTheme("system", { surface: "popup" });
  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());

  $("power-btn").addEventListener("click", async () => {
    const cur = state?.settings?.mode || "direct";
    const next = cur === "direct" ? lastActiveMode : "direct";
    await send("settings:set", { mode: next });
    await refresh();
  });

  $("site-pill").addEventListener("click", async () => {
    if (!state?.host) return;
    await send("proxy:toggleSite", { host: state.host });
    await refresh();
  });

  $("mode-select").addEventListener("change", async (e) => {
    await send("settings:set", { mode: e.target.value });
    await refresh();
  });

  $("profile-select").addEventListener("change", async (e) => {
    await send("settings:set", { activeProfileId: e.target.value });
    await refresh();
  });

  await refresh();
}

boot();
