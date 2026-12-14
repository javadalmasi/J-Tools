/** J Agent — popup logic. */
import { send, applyTheme, toast } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const { t, setLang } = createI18n(STRINGS, "fa");
const $ = (id) => document.getElementById(id);

let state = null;

async function boot() {
  applyTheme("system");
  state = await send("agent:state", {});
  if (state.settings?.lang) setLang(state.settings.lang);
  applyTheme(state.settings?.theme || "system");

  document.title = t("app.name");
  $("app-name").textContent = t("app.name");
  $("open-options").title = t("popup.settings");
  $("open-options").setAttribute("aria-label", t("popup.settings"));
  $("open-settings").textContent = t("popup.settings");
  $("hint").textContent = t("popup.hint");
  $("label-profile").textContent = t("popup.profile");
  $("label-mode").textContent = t("popup.mode");
  $("label-rule-state").textContent = t("popup.ruleState");
  $("option-subdomains").textContent = t("popup.modeSubdomains");
  $("option-exact").textContent = t("popup.modeExact");
  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());

  const host = state.host;
  $("site-host").textContent = host || "";

  const pill = $("status-pill");
  if (!host) {
    pill.classList.remove("active");
    pill.replaceChildren(dot(), document.createTextNode(t("popup.noSite")));
    return;
  }

  const profileSelect = $("profile-select");
  profileSelect.replaceChildren(
    ...(state.profiles || []).map((profile) =>
      Object.assign(document.createElement("option"), {
        value: profile.id,
        textContent: profile.name,
      }),
    ),
  );
  const rule = state.rule;
  if (rule) {
    profileSelect.value = rule.uaProfileId;
    $("mode-select").value = rule.mode;
    $("apply-btn").textContent = t("popup.update");
    $("rule-toggle-row").hidden = false;
    $("rule-switch").checked = rule.enabled;
    $("rule-state-text").textContent = rule.enabled ? t("common.enabled") : t("common.disabled");
    $("remove-btn").textContent = t("popup.remove");
    $("remove-btn").classList.remove("hidden");
    pill.classList.toggle("active", rule.enabled);
    pill.replaceChildren(dot(), document.createTextNode(rule.enabled ? t("popup.ruleActive") : t("popup.ruleInactive")));
  } else {
    $("apply-btn").textContent = t("popup.apply");
    $("rule-toggle-row").hidden = true;
    pill.classList.remove("active");
    pill.replaceChildren(dot(), document.createTextNode(t("popup.ruleInactive")));
  }
  $("rule-card").hidden = false;
  updateUaPreview();

  profileSelect.addEventListener("change", updateUaPreview);

  $("apply-btn").addEventListener("click", async () => {
    try {
      await send("agent:setRule", {
        host,
        mode: $("mode-select").value,
        uaProfileId: profileSelect.value,
        enabled: true,
      });
      toast(t("common.saved"), "success");
      setTimeout(() => window.close(), 350);
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("rule-switch").addEventListener("change", async (event) => {
    const box = event.target;
    try {
      const updated = await send("agent:toggleRule", { host });
      box.checked = updated.enabled;
      $("rule-state-text").textContent = updated.enabled ? t("common.enabled") : t("common.disabled");
      pill.classList.toggle("active", updated.enabled);
      pill.replaceChildren(
        dot(),
        document.createTextNode(updated.enabled ? t("popup.ruleActive") : t("popup.ruleInactive")),
      );
    } catch (err) {
      box.checked = !box.checked;
      toast(err.message, "error");
    }
  });

  $("remove-btn").addEventListener("click", async () => {
    try {
      await send("agent:removeRule", { host });
      window.close();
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

function updateUaPreview() {
  const profile = (state.profiles || []).find((p) => p.id === $("profile-select").value);
  $("current-ua").textContent = profile ? `${t("popup.currentUa")}:\n${profile.ua}` : "";
}

boot().catch((err) => {
  $("status-pill").textContent = err?.message || t("common.error");
});
