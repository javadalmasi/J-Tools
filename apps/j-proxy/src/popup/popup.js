/** J Proxy Toggle — popup logic. */
import { send, applyTheme, toast, el } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";
import { typeLabel, REASON_KEYS } from "../constants.js";

const { t, setLang, num } = createI18n(STRINGS, "fa");
const $ = (id) => document.getElementById(id);

let state = null;

function renderState() {
  const on = state.enabled;
  const card = $("proxy-card");
  card.classList.toggle("on", on);

  $("proxy-state").textContent = on
    ? t("popup.proxyOn")
    : state.configured
      ? t("popup.proxyOff")
      : t("popup.notConfigured");

  $("proxy-config").textContent = state.configured
    ? `${typeLabel(state.type)}${state.proxyDNS ? " +DNS" : ""} · ${state.host}:${num(state.port)}`
    : t("popup.direct");

  $("proxy-switch").checked = on;

  const siteNote = $("site-note");
  if (state.siteHost && on && state.siteBypassed) {
    siteNote.textContent = t("popup.bypassed");
    siteNote.classList.remove("hidden");
  } else if (state.siteHost && on && state.siteLocal && state.skipLocal) {
    siteNote.textContent = t("popup.localSite");
    siteNote.classList.remove("hidden");
  } else {
    siteNote.classList.add("hidden");
  }

  const errorNote = $("error-note");
  if (on && state.lastError) {
    errorNote.textContent = `${t("popup.proxyError")}: ${state.lastError}`;
    errorNote.classList.remove("hidden");
  } else {
    errorNote.classList.add("hidden");
  }

  renderSiteRoute();
  renderDnsCard();
}

/** Active DNS chip: which resolver is in effect right now. */
function renderDnsCard() {
  const box = $("dns-card");
  const dns = state?.dns;
  if (!dns) {
    box.classList.add("hidden");
    return;
  }
  $("dns-title").textContent = t("popup.dnsTitle");
  $("dns-value").textContent = dns.label || dns.provider || "—";
  const badge = $("dns-mode-badge");
  badge.textContent = dns.activeMode === "proxy" ? t("popup.dnsViaProxy") : t("popup.dnsViaDirect");
  badge.className = dns.activeMode === "proxy" ? "badge badge-accent" : "badge badge-muted";
  box.classList.remove("hidden");
}

/** Current-site routing decision chip (smart routing). */
function renderSiteRoute() {
  const box = $("site-route");
  const decision = state?.siteDecision;
  if (!state?.siteHost || !decision || decision.reason === "proxy-off") {
    box.classList.add("hidden");
    return;
  }
  const reasonKey = REASON_KEYS[decision.reason] || "routing.reasonDefault";
  $("site-route-label").textContent = t("popup.siteRoute");
  $("site-route-reason").textContent = decision.matched
    ? `${t(reasonKey)} · ${decision.matched}`
    : t(reasonKey);
  const badge = $("site-route-badge");
  badge.className = decision.useProxy ? "badge badge-accent" : "badge badge-muted";
  badge.textContent = decision.useProxy ? t("popup.siteViaProxy") : t("popup.siteDirect");
  box.classList.remove("hidden");
}

/** Proxy server IP-location card. */
async function renderLocation({ force = false } = {}) {
  const card = $("location-card");
  const body = $("location-body");

  if (!state?.configured) {
    card.classList.add("hidden");
    return;
  }
  card.classList.remove("hidden");
  body.replaceChildren(el("span", { class: "spinner" }));
  let data = null;
  try {
    data = await send("proxy:location", { force });
  } catch {
    data = null;
  }

  if (!data || !data.available) {
    body.replaceChildren(
      el("span", { class: "small muted" }, t(data?.reason === "not-configured" ? "popup.locationOff" : "popup.locationFailed")),
    );
    return;
  }

  const bits = [];
  if (data.ip) bits.push(el("span", { class: "location-ip mono" }, data.ip));
  if (data.asn != null) {
    bits.push(
      el("span", { class: "small muted", dir: "ltr" },
        data.asnName ? `AS${data.asn} · ${data.asnName}` : `AS${data.asn}`),
    );
  }
  body.replaceChildren(
    el("img", {
      class: "location-flag",
      src: browser.runtime.getURL(data.flag || "src/assets/flags/zz.svg"),
      alt: "",
      width: "24",
      height: "16",
    }),
    el("div", { class: "location-text" },
      el("strong", {}, data.country || t("popup.locationUnknown")),
      bits.length ? el("div", { class: "location-bits" }, ...bits) : null,
    ),
  );
}

async function boot() {
  applyTheme("system");
  state = await send("proxy:state", {});
  const settings = await send("settings:get", {});
  if (settings.lang) setLang(settings.lang);
  applyTheme(settings.theme || "system");

  document.title = t("app.name");
  $("app-name").textContent = t("app.name");
  $("open-options").title = t("popup.settings");
  $("open-options").setAttribute("aria-label", t("popup.settings"));
  $("open-settings").textContent = t("popup.settings");
  $("label-toggle").textContent = t("popup.mainToggle");
  $("toggle-hint").textContent = t("popup.mainToggleHint");
  $("hint").textContent = t("popup.hint");
  $("site-host").textContent = state.siteHost || "";
  $("location-title").textContent = t("popup.proxyLocation");
  const refreshBtn = $("location-refresh");
  refreshBtn.title = t("popup.locationRefresh");
  refreshBtn.setAttribute("aria-label", t("popup.locationRefresh"));
  refreshBtn.addEventListener("click", () => renderLocation({ force: true }));

  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());

  renderState();
  renderDnsCard();
  renderLocation().catch(() => {});

  $("proxy-switch").addEventListener("change", async (event) => {
    const box = event.target;
    const wantOn = box.checked;
    box.disabled = true;
    try {
      const result = await send(wantOn ? "proxy:enable" : "proxy:disable", {});
      state = { ...state, ...result };
      renderState();
      renderDnsCard();
      renderLocation().catch(() => {});
      toast(result.enabled ? t("common.enabled") : t("common.disabled"), "success");
    } catch (err) {
      box.checked = !box.checked;
      toast(err.message, "error");
    } finally {
      box.disabled = false;
    }
  });
}

boot().catch((err) => {
  $("proxy-state").textContent = t("common.error");
  $("proxy-config").textContent = err?.message || "";
});
