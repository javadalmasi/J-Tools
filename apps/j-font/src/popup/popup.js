/** J Font — popup logic. */
import { send, applyTheme, toast } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";
import { MAX_CUSTOM_FONTS } from "../modules/fonts.js";

const { t, setLang } = createI18n(STRINGS, "fa");
const $ = (id) => document.getElementById(id);

let state = null;

/** Inject @font-face so the preview can render bundled/custom fonts. */
function injectPreviewFace(font) {
  document.getElementById("preview-face")?.remove();
  if (!font) return;
  const style = document.createElement("style");
  style.id = "preview-face";
  if (font.source === "bundled" && font.family === "Vazirmatn") {
    style.textContent =
      `@font-face{font-family:"PV";src:url("${browser.runtime.getURL("src/assets/fonts/Vazirmatn-Regular.woff2")}") format("woff2");font-weight:400;}` +
      `@font-face{font-family:"PV";src:url("${browser.runtime.getURL("src/assets/fonts/Vazirmatn-Bold.woff2")}") format("woff2");font-weight:700;}`;
  } else if (font.source === "bundled" && font.family === "Dastkhat") {
    style.textContent =
      `@font-face{font-family:"PV";src:url("${browser.runtime.getURL("src/assets/fonts/Dastkhat-Regular.woff2")}") format("woff2");font-weight:400;}` +
      `@font-face{font-family:"PV";src:url("${browser.runtime.getURL("src/assets/fonts/Dastkhat-Bold.woff2")}") format("woff2");font-weight:700;}`;
  } else if (font.source === "custom" && font.dataUrl) {
    style.textContent = `@font-face{font-family:"PV";src:url("${font.dataUrl}");}`;
  } else {
    return;
  }
  document.head.appendChild(style);
}

async function boot() {
  applyTheme("system");
  state = await send("fonts:state", {});
  if (state.settings?.lang) setLang(state.settings.lang);
  applyTheme(state.settings?.theme || "system");

  document.title = t("app.name");
  $("app-name").textContent = t("app.name");
  $("open-options").title = t("popup.settings");
  $("open-options").setAttribute("aria-label", t("popup.settings"));
  $("open-settings").textContent = t("popup.settings");
  $("hint").textContent = t("popup.reloadHint");
  $("label-font").textContent = t("popup.font");
  $("label-weight").textContent = t("popup.weight");
  $("label-mode").textContent = t("popup.mode");
  $("label-digits").textContent = t("popup.digits");
  $("label-rule-state").textContent = t("popup.ruleState");
  $("option-subdomains").textContent = t("popup.modeSubdomains");
  $("option-exact").textContent = t("popup.modeExact");
  $("open-options").addEventListener("click", () => browser.runtime.openOptionsPage());
  $("open-settings").addEventListener("click", () => browser.runtime.openOptionsPage());

  const host = state.host;
  $("site-host").textContent = host || "";
  const pill = $("status-pill");

  if (!host) {
    pill.replaceChildren(dot(), document.createTextNode(t("popup.noSite")));
    return;
  }

  // Custom fonts need their dataUrl for preview: fetch them once.
  const custom = await send("fonts:customFonts", {});
  const fonts = (state.fonts || []).map((f) => {
    const match = custom.find((c) => c.id === f.id);
    return match ? { ...f, dataUrl: match.dataUrl } : f;
  });
  state.fonts = fonts;

  const fontSelect = $("font-select");
  fontSelect.replaceChildren(
    ...fonts.map((f) => Object.assign(document.createElement("option"), { value: f.id, textContent: f.name })),
  );

  const rule = state.rule;
  if (rule) {
    fontSelect.value = rule.fontId;
    $("weight-select").value = String(rule.weight || 400);
    $("mode-select").value = rule.mode;
    $("digits-switch").checked = !!rule.digits;
    $("apply-btn").textContent = t("popup.update");
    $("rule-toggle-row").hidden = false;
    $("rule-switch").checked = rule.enabled;
    $("rule-state-text").textContent = rule.enabled ? t("common.enabled") : t("common.disabled");
    $("remove-btn").textContent = t("popup.remove");
    $("remove-btn").classList.remove("hidden");
    pill.classList.toggle("active", rule.enabled);
    pill.replaceChildren(dot(), document.createTextNode(rule.enabled ? t("popup.active") : t("popup.inactive")));
  } else {
    $("apply-btn").textContent = t("popup.apply");
    $("rule-toggle-row").hidden = true;
    pill.classList.remove("active");
    pill.replaceChildren(dot(), document.createTextNode(t("popup.inactive")));
  }
  $("rule-card").hidden = false;
  updatePreview();

  fontSelect.addEventListener("change", updatePreview);
  $("weight-select").addEventListener("change", updatePreview);

  $("apply-btn").addEventListener("click", async () => {
    try {
      await send("fonts:setRule", {
        host,
        mode: $("mode-select").value,
        fontId: fontSelect.value,
        weight: Number($("weight-select").value),
        digits: $("digits-switch").checked,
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
      const updated = await send("fonts:toggleRule", { host });
      box.checked = updated.enabled;
      $("rule-state-text").textContent = updated.enabled ? t("common.enabled") : t("common.disabled");
      pill.classList.toggle("active", updated.enabled);
      pill.replaceChildren(
        dot(),
        document.createTextNode(updated.enabled ? t("popup.active") : t("popup.inactive")),
      );
    } catch (err) {
      box.checked = !box.checked;
      toast(err.message, "error");
    }
  });

  $("remove-btn").addEventListener("click", async () => {
    try {
      await send("fonts:removeRule", { host });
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

function updatePreview() {
  const font = (state.fonts || []).find((f) => f.id === $("font-select").value);
  injectPreviewFace(font);
  const preview = $("font-preview");
  preview.textContent = font && font.source !== "default" ? t("popup.preview") : "";
  preview.style.fontFamily = font && font.source !== "default" ? '"PV", sans-serif' : "";
  preview.style.fontWeight = $("weight-select").value || "400";
}

boot().catch((err) => {
  $("status-pill").textContent = err?.message || t("common.error");
});
