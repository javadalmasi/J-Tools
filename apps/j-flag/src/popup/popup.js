/** J Flag — popup logic. */
import { send, timeAgo, applyTheme } from "../shared/ui.js";
import { createI18n, regionName } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const { t, currentLang, num } = createI18n(STRINGS, "fa");

const $ = (id) => document.getElementById(id);

async function boot() {
  applyTheme("system");
  document.title = t("app.name");
  $("app-name").textContent = t("app.name");
  $("open-options").title = t("popup.settings");
  $("open-options").setAttribute("aria-label", t("popup.settings"));
  $("open-settings").textContent = t("popup.settings");

  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());

  const data = await send("flag:forTab", {});
  const status = await send("flag:status", {});

  $("site-host").textContent = data.host || "";

  const lookup = data.lookup;
  $("loading").textContent = "";
  if (lookup) {
    const flagEl = $("country-flag");
    flagEl.src = browser.runtime.getURL(lookup.flag);
    flagEl.hidden = false;
    $("flag-placeholder").hidden = true;
    $("country-name").textContent =
      currentLang() === "fa" ? lookup.country || regionName(lookup.countryCode, "fa") : regionName(lookup.countryCode, "en");
    $("country-code").textContent = lookup.countryCode;
    $("row-ips").hidden = false;
    $("label-ips").textContent = t("popup.ipList");
    $("server-ips").textContent = (data.ips || []).join("  •  ") || "—";

    /* ASN + datacenter (ASN org) name from the local ASN database */
    const asn = data.asn;
    if (asn && asn.asn != null) {
      $("row-asn").hidden = false;
      $("label-asn").textContent = t("popup.asn");
      $("asn-value").textContent = `AS${num(String(asn.asn))}`;
      $("row-dc").hidden = false;
      $("label-dc").textContent = t("popup.datacenter");
      $("dc-name").textContent = asn.name || t("common.none");
    }

    $("row-db").hidden = false;
    $("label-db").textContent = t("popup.database");
    const built = status?.status?.builtAt;
    $("db-info").textContent = built ? timeAgo(built) : t("common.none");
    $("status-note").textContent = t("popup.privateNote");
  } else {
    $("flag-placeholder").hidden = false;
    if (data.error === "dns") {
      $("country-name").textContent = t("popup.dnsFailed");
    } else if (data.host && !(data.ips || []).length && data.error !== "dns") {
      $("country-name").textContent = t("popup.localAddress");
    } else if (data.host) {
      $("country-name").textContent = t("popup.noData");
    } else {
      $("country-name").textContent = t("popup.noData");
    }
    $("country-code").textContent = "";
    $("status-note").textContent = "";
  }
}

boot().catch((err) => {
  $("country-name").textContent = t("common.error");
  $("status-note").textContent = err?.message || "";
});
