/** J Social Player — popup logic. */
import { send, toast, el } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";

const { t, setLang, num } = createI18n(STRINGS, "fa");
const $ = (id) => document.getElementById(id);

let boot = null;

function paintStatic() {
  document.title = t("app.name");
  $("app-name").textContent = t("app.name");
  $("app-family").textContent = t("app.family");
  $("label-toggle").textContent = t("popup.mainToggle");
  $("toggle-hint").textContent = t("popup.mainToggleHint");
  $("instance-title").textContent = t("popup.instance");
  $("check-now").textContent = t("popup.checkNow");
  $("open-player").textContent = t("popup.openPlayer");
  $("reset-now").textContent = t("popup.reset");
  $("open-settings").textContent = t("popup.settings");
  $("open-options").title = t("popup.settings");
  $("open-options").setAttribute("aria-label", t("popup.settings"));
  $("hint").textContent = t("popup.hint");
}

async function refresh() {
  try {
    boot = await send("social:boot");
  } catch (err) {
    toast(err.message || String(err), "error");
    return;
  }
  renderState();
  renderInstance();
  renderStats();
}

function renderState() {
  const on = boot.enabled === true;
  const card = $("state-card");
  card.classList.toggle("on", on);
  $("state-label").textContent = on ? t("common.enabled") : t("common.disabled");
  $("state-sub").textContent = on ? t("popup.stateOn") : t("popup.off");
  $("main-switch").checked = on;
}

function renderInstance() {
  const mode = $("instance-mode");
  mode.textContent = t("popup.youtubeDirect");
  mode.className = "badge badge-accent";

  const summary = boot.instance?.summary || {};
  const ok = summary.ok > 0;
  const best = summary.best;
  const body = $("instance-body");
  body.replaceChildren(
    el("span", { class: "instance-name" }, "youtube.com"),
    ok
      ? el("span", { class: "badge badge-success" }, t("popup.latencyValue", { ms: num(String(best?.latency ?? 0)) }))
      : el("span", { class: "badge badge-warning" }, t("health.unknown")),
  );
}

function renderStats() {
  $("stats-title").textContent = t("popup.stats");
  const s = boot.stats || {};
  const box = (value, label) => el("div", { class: "stat-box" },
    el("b", {}, num(String(value ?? 0))),
    el("span", {}, label),
  );
  const redirects = Object.values(s.redirects || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  $("stats-row").replaceChildren(
    box(redirects, t("popup.statRedirects")),
    box(s.served, t("popup.statServed")),
    box(s.cacheHits, t("popup.statCache")),
  );
}

/* ---------------------------------------------------------------- wiring */

$("main-switch").addEventListener("change", async (event) => {
  try {
    await send("social:toggle", { enabled: event.target.checked });
    await refresh();
  } catch (err) {
    toast(err.message, "error");
    event.target.checked = !event.target.checked;
  }
});

$("check-now").addEventListener("click", async (event) => {
  const btn = event.currentTarget;
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = t("popup.checking");
  try {
    const summary = await send("social:check");
    if (summary?.ok) {
      toast(t("popup.checked"), "success");
    } else {
      toast(t("popup.checkFailed"), "error");
    }
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = old || t("popup.checkNow");
    await refresh();
  }
});

$("reset-now").addEventListener("click", async () => {
  if (!window.confirm(t("popup.resetConfirm"))) return;
  try {
    await send("social:reset");
    toast(t("popup.resetDone"), "success");
    await refresh();
  } catch (err) {
    toast(err.message, "error");
  }
});

$("open-player").addEventListener("click", async () => {
  await browser.tabs.create({ url: browser.runtime.getURL("src/view/watch.html"), active: true });
  window.close();
});

$("open-settings").addEventListener("click", () => {
  browser.runtime.openOptionsPage();
  window.close();
});

$("open-options").addEventListener("click", () => {
  browser.runtime.openOptionsPage();
  window.close();
});

(async () => {
  try {
    const settings = await send("settings:get");
    setLang(settings.lang === "en" ? "en" : "fa");
  } catch {
    /* defaults */
  }
  paintStatic();
  await refresh();
})();
