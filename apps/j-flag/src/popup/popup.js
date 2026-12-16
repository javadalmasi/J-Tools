import { send, el, icon, applyTheme, formatNum } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { getCountryName, getFlagAssetPath, bgpToolsUrl, heBgpUrl } from "../modules/ipdb.js";
import { STRINGS } from "../strings.js";

const appNameEl = document.getElementById("app-name");
const ccBadgeEl = document.getElementById("cc-badge");
const openOptionsBtn = document.getElementById("open-options");
const flagImgEl = document.getElementById("country-flag");
const countryNameEl = document.getElementById("country-name");
const siteHostEl = document.getElementById("site-host");
const heroDotEl = document.getElementById("hero-dot");
const copyIpBtn = document.getElementById("copy-ip-btn");
const asnPillBtn = document.getElementById("asn-pill");
const asnPillLabel = document.getElementById("asn-pill-label");
const asnPillChevron = document.getElementById("asn-pill-chevron");
const asnBgpLinksEl = document.getElementById("asn-bgp-links");
const ipListWrap = document.getElementById("ip-list-wrap");
const labelIpsEl = document.getElementById("label-ips");
const refreshBtn = document.getElementById("refresh-btn");
const ipListEl = document.getElementById("ip-list");
const dbMetaEl = document.getElementById("db-meta");
const openSettingsBtn = document.getElementById("open-settings");

const { t, setLang, currentLang } = createI18n(STRINGS, "en");
let settings;
let currentData = null;

function openOpts() {
  browser.runtime.openOptionsPage();
  window.close();
}

function render(data) {
  currentData = data;
  const lang = currentLang();
  appNameEl.textContent = t("appName");
  openOptionsBtn.title = t("settings");
  openOptionsBtn.setAttribute("aria-label", t("settings"));
  openOptionsBtn.replaceChildren(icon("info", 16));

  openSettingsBtn.replaceChildren(icon("settings", 16), el("span", { text: t("settings") }));
  asnPillChevron.replaceChildren(icon("chevron", 15));
  refreshBtn.replaceChildren(icon("refresh", 13));
  refreshBtn.title = t("refresh");
  refreshBtn.setAttribute("aria-label", t("refresh"));
  labelIpsEl.textContent = t("ipAddresses");

  const meta = data?.db;
  if (meta) {
    dbMetaEl.textContent = t("dbMeta", {
      src: meta.source || "Local DB",
      n: formatNum(meta.total || 0, lang),
    });
  } else {
    dbMetaEl.textContent = t("cdnNote");
  }

  if (!data || !data.host) {
    ccBadgeEl.textContent = "—";
    ccBadgeEl.classList.remove("active");
    flagImgEl.src = getFlagAssetPath("zz");
    countryNameEl.textContent = t("noSite");
    siteHostEl.textContent = t("noSiteSub");
    heroDotEl.className = "fx-hero-dot";
    copyIpBtn.textContent = t("refresh");
    copyIpBtn.disabled = true;
    asnPillLabel.textContent = t("asnLabel");
    asnPillBtn.disabled = true;
    asnBgpLinksEl.classList.add("hidden");
    asnBgpLinksEl.replaceChildren();
    ipListWrap.classList.add("hidden");
    return;
  }

  const primary = data.primary;
  const cc = primary?.cc || "ZZ";
  const country = getCountryName(cc, lang);

  ccBadgeEl.textContent = cc === "LOCAL" ? "LAN" : cc;
  ccBadgeEl.classList.toggle("active", cc !== "ZZ");
  flagImgEl.src = getFlagAssetPath(cc);
  flagImgEl.alt = country;
  countryNameEl.textContent = country;
  siteHostEl.textContent = data.host;
  heroDotEl.className = `fx-hero-dot ${cc !== "ZZ" ? "on" : "off"}`;

  if (primary?.ip) {
    copyIpBtn.disabled = false;
    copyIpBtn.textContent = `${t("copyIp")}: ${primary.ip}`;
  } else {
    copyIpBtn.disabled = false;
    copyIpBtn.textContent = t("refresh");
  }

  const asnText = primary?.asn
    ? primary.org
      ? `${primary.asn} · ${primary.org}`
      : primary.asn
    : t("asnUnknown");
  asnPillLabel.textContent = asnText;
  asnPillBtn.disabled = false;

  const toolsHref = bgpToolsUrl(primary?.asn);
  const heHref = heBgpUrl(primary?.asn);
  asnBgpLinksEl.replaceChildren();
  if (toolsHref && heHref) {
    asnBgpLinksEl.classList.remove("hidden");
    asnBgpLinksEl.append(
      el(
        "a",
        {
          class: "asn-bgp-link",
          href: toolsHref,
          target: "_blank",
          rel: "noreferrer noopener",
        },
        icon("external", 12),
        el("span", { text: `bgp.tools (${primary.asn})` }),
      ),
      el(
        "a",
        {
          class: "asn-bgp-link",
          href: heHref,
          target: "_blank",
          rel: "noreferrer noopener",
        },
        icon("external", 12),
        el("span", { text: "bgp.he.net" }),
      ),
    );
  } else {
    asnBgpLinksEl.classList.add("hidden");
  }

  const ips = Array.isArray(data.ips) ? data.ips : [];
  ipListWrap.classList.toggle("hidden", ips.length === 0);
  ipListEl.replaceChildren();
  for (const ip of ips) {
    ipListEl.append(el("span", { class: "ip-chip", text: ip }));
  }
}

async function init() {
  settings = await send("settings:get", {});
  setLang(settings?.lang || "en");
  applyTheme(settings?.theme || "system", { surface: "popup" });

  openOptionsBtn.addEventListener("click", openOpts);
  openSettingsBtn.addEventListener("click", openOpts);
  asnPillBtn.addEventListener("click", openOpts);

  copyIpBtn.addEventListener("click", async () => {
    const ip = currentData?.primary?.ip;
    if (!ip) {
      const refreshed = await send("flag:refreshTab", {});
      render(refreshed);
      return;
    }
    try {
      await navigator.clipboard.writeText(ip);
      copyIpBtn.textContent = `${t("copied")} (${ip})`;
      setTimeout(() => render(currentData), 1400);
    } catch {
      const refreshed = await send("flag:refreshTab", {});
      render(refreshed);
    }
  });

  refreshBtn.addEventListener("click", async () => {
    refreshBtn.disabled = true;
    const refreshed = await send("flag:refreshTab", {});
    refreshBtn.disabled = false;
    render(refreshed);
  });

  const data = await send("flag:forTab", {});
  render(data);
}

init();
