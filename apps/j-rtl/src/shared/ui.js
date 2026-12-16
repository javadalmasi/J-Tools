/** Shared UI helpers for popup and options pages across the J Tools family. */
import { syncFirefoxTheme, resolvedThemeScheme } from "./theme.js";

export { syncFirefoxTheme, resolvedThemeScheme };

/** @param {string} type @param {any} [payload] */
export async function send(type, payload = undefined) {
  const response = await browser.runtime.sendMessage({ type, payload });
  if (!response?.ok) {
    const err = new Error(response?.error?.message || "Background communication error.");
    err.code = response?.error?.code;
    throw err;
  }
  return response.data;
}

/**
 * Tiny DOM builder.
 * @param {string} tag
 * @param {Record<string, any>} [props]
 * @param {any[]} children
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "disabled" || key === "checked" || key === "selected") node[key] = !!value;
    else node.setAttribute(key, value);
  }
  append(node, children);
  return node;
}

/** @param {Node} parent @param {any[]} children */
export function append(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** @param {string} value */
export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** @param {number|string} value */
export function fa(value) {
  return String(value).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
}

/** Format number respecting active document language. */
export function formatNum(value, lang = document.documentElement.lang || "en") {
  const formatted = typeof value === "number" ? value.toLocaleString("en-US") : String(value);
  return lang === "fa" ? fa(formatted) : formatted;
}

/** @param {number} n */
export function faNum(n) {
  return formatNum(Number(n));
}

/** @param {number} bytes */
export function formatBytes(bytes, lang = document.documentElement.lang || "en") {
  const n = Number(bytes) || 0;
  const units = lang === "fa" ? ["بایت", "کیلوبایت", "مگابایت", "گیگابایت"] : ["B", "KB", "MB", "GB"];
  if (n < 1024) return `${formatNum(n, lang)} ${units[0]}`;
  if (n < 1024 * 1024) return `${formatNum((n / 1024).toFixed(1), lang)} ${units[1]}`;
  if (n < 1024 * 1024 * 1024) return `${formatNum((n / 1024 / 1024).toFixed(1), lang)} ${units[2]}`;
  return `${formatNum((n / 1024 / 1024 / 1024).toFixed(2), lang)} ${units[3]}`;
}

/**
 * Apply theme ("system" | "dark" | "light") and synchronize with Firefox's active theme palette.
 * @param {string} theme
 * @param {{ surface?: "options"|"popup" }} [options]
 */
export function applyTheme(theme = "system", options = {}) {
  syncFirefoxTheme(theme, options);
}

/** @param {string} message @param {"info"|"success"|"error"} [type] */
export function toast(message, type = "info") {
  let root = document.querySelector(".toast-root");
  if (!root) {
    root = el("div", { class: "toast-root", role: "status", "aria-live": "polite" });
    document.body.appendChild(root);
  }
  const node = el("div", { class: `toast ${type}` }, message);
  root.appendChild(node);
  setTimeout(() => {
    node.style.opacity = "0";
    node.style.transition = "opacity .2s ease";
    setTimeout(() => node.remove(), 220);
  }, 2400);
}

/**
 * @param {{title: string, message?: string, body?: Node, confirmText?: string, cancelText?: string, danger?: boolean}} options
 * @returns {Promise<boolean>}
 */
export function confirmDialog(options) {
  const isFa = document.documentElement.lang === "fa";
  return new Promise((resolve) => {
    const close = (value) => {
      backdrop.remove();
      document.removeEventListener("keydown", onKey);
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === "Escape") close(false);
    };
    const cancel = el(
      "button",
      { class: "btn btn-ghost", onclick: () => close(false) },
      options.cancelText || (isFa ? "انصراف" : "Cancel"),
    );
    const confirm = el(
      "button",
      {
        class: `btn ${options.danger ? "btn-danger" : "btn-primary"}`,
        onclick: () => close(true),
      },
      options.confirmText || (isFa ? "تأیید" : "Confirm"),
    );
    const body = el(
      "div",
      {},
      options.message ? el("p", { class: "muted" }, options.message) : null,
      options.body || null,
    );
    const backdrop = el(
      "div",
      { class: "modal-backdrop", onclick: (e) => e.target === backdrop && close(false) },
      el("div", { class: "modal", role: "dialog", "aria-modal": "true" },
        el("h3", {}, options.title),
        body,
        el("div", { class: "modal-actions" }, cancel, confirm),
      ),
    );
    document.body.appendChild(backdrop);
    document.addEventListener("keydown", onKey);
    setTimeout(() => confirm.focus(), 30);
  });
}

/** @param {string} text */
export async function copyText(text) {
  const isFa = document.documentElement.lang === "fa";
  try {
    await navigator.clipboard.writeText(text);
    toast(isFa ? "در کلیپ‌بورد کپی شد." : "Copied to clipboard.", "success");
  } catch {
    toast(isFa ? "کپی انجام نشد." : "Could not copy to clipboard.", "error");
  }
}

/** @param {string} filename @param {string} content @param {string} [mime] */
export function download(filename, content, mime = "application/json") {
  const blob = new Blob([content], { type: mime + ";charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** @param {File} file */
export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsText(file);
  });
}

/** @param {File} file */
export function readFileAsBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsArrayBuffer(file);
  });
}

/** @param {string} iso */
export function timeAgo(iso, lang = document.documentElement.lang || "en") {
  if (!iso) return "";
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const min = Math.round(diff / 60000);
  const isFa = lang === "fa";
  if (min < 1) return isFa ? "همین حالا" : "Just now";
  if (min < 60) return isFa ? `${fa(min)} دقیقه پیش` : `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return isFa ? `${fa(hr)} ساعت پیش` : `${hr}h ago`;
  const day = Math.round(hr / 24);
  if (day < 30) return isFa ? `${fa(day)} روز پیش` : `${day}d ago`;
  const month = Math.round(day / 30);
  if (month < 12) return isFa ? `${fa(month)} ماه پیش` : `${month}mo ago`;
  return isFa ? `${fa(Math.round(month / 12))} سال پیش` : `${Math.round(month / 12)}y ago`;
}

/** Crisp 16px Firefox-style outline icons. */
export function icon(name, size = 16) {
  const paths = {
    plus: '<path d="M10 4v12M4 10h12"/>',
    trash: '<path d="M4 6.5h12M8.5 6.5V4.5h3v2m-6 0 .9 9.5h7.2l.9-9.5"/>',
    edit: '<path d="M13.5 3.5l3 3L7 16H4v-3z"/>',
    check: '<path d="M4.5 10.5l3.5 3.5 7.5-8"/>',
    close: '<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>',
    chevron: '<path d="M7.5 4.5L13 10l-5.5 5.5"/>',
    copy: '<rect x="7" y="7" width="8" height="8" rx="1.5"/><path d="M5 13V5.5A1.5 1.5 0 0 1 6.5 4H13"/>',
    external: '<path d="M11 4.5h4.5V9M15.5 4.5L9 11M13 13.5v2H4.5V7h2"/>',
    refresh: '<path d="M4.5 10a5.5 5.5 0 1 1 1.6 3.9M4.5 15v-4.5H9"/>',
    search: '<circle cx="9" cy="9" r="5.2"/><path d="m13 13 3.5 3.5"/>',
    settings: '<circle cx="10" cy="10" r="2.7"/><path d="M10 2.8v2M10 15.2v2M2.8 10h2M15.2 10h2M4.9 4.9l1.4 1.4M13.7 13.7l1.4 1.4M15.1 4.9l-1.4 1.4M6.3 13.7l-1.4 1.4"/>',
    download: '<path d="M10 3.5v8.5m0 0 3.5-3.5M10 12 6.5 8.5M4 15.5h12"/>',
    upload: '<path d="M10 13.5V5m0 0 3.5 3.5M10 5 6.5 8.5M4 15.5h12"/>',
    globe: '<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2.8 3 2.8 11 0 14M10 3c-2.8 3-2.8 11 0 14"/>',
    palette: '<path d="M10 3a7 7 0 1 0 0 14h1.2a1.8 1.8 0 0 0 0-3.6H10a2 2 0 0 1 0-4h2.8A4.2 4.2 0 0 0 17 5.2 7 7 0 0 0 10 3z"/>',
    shield: '<path d="M10 3 4.5 5.2v4.6c0 3.6 2.5 5.9 5.5 7.2 3-1.3 5.5-3.6 5.5-7.2V5.2z"/>',
    database: '<ellipse cx="10" cy="5.5" rx="6" ry="2.3"/><path d="M4 5.5v9c0 1.3 2.7 2.3 6 2.3s6-1 6-2.3v-9M4 10c0 1.3 2.7 2.3 6 2.3s6-1 6-2.3"/>',
    info: '<circle cx="10" cy="10" r="7"/><path d="M10 9.2v4.2M10 6.5v.4"/>',
    flag: '<path d="M5 17V3.5m0 .8h9.5l-1.8 2.9 1.8 2.9H5"/>',
    cpu: '<rect x="5" y="5" width="10" height="10" rx="2"/><path d="M8 2.5v2.5M12 2.5v2.5M8 15v2.5M12 15v2.5M2.5 8H5M2.5 12H5M15 8h2.5M15 12h2.5"/>',
    list: '<path d="M7 5.5h9M7 10h9M7 14.5h9M4 5.5h.5M4 10h.5M4 14.5h.5"/>',
    code: '<path d="M7 6.5 3.5 10 7 13.5M13 6.5 16.5 10 13 13.5M11.2 4.5 8.8 15.5"/>',
    chart: '<path d="M4 15.5h12M6 15.5V10M10 15.5V6M14 15.5V8.5"/>',
    lock: '<rect x="4.5" y="9" width="11" height="7.5" rx="2"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>',
    user: '<circle cx="10" cy="7" r="3"/><path d="M4.5 16.5a5.5 5.5 0 0 1 11 0"/>',
    sun: '<circle cx="10" cy="10" r="3.6"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4"/>',
    moon: '<path d="M15.5 12A6.5 6.5 0 0 1 8 4.5a6.5 6.5 0 1 0 7.5 7.5z"/>',
    sparkles: '<path d="M10 3l1.3 4.2L15.5 8.5l-4.2 1.3L10 14l-1.3-4.2L4.5 8.5l4.2-1.3z"/>',
    star: '<path d="M10 3.2l2 4.2 4.6.6-3.4 3.2.8 4.6L10 13.6l-4 2.2.8-4.6L3.4 8l4.6-.6z"/>',
    starFilled: '<path d="M10 3.2l2 4.2 4.6.6-3.4 3.2.8 4.6L10 13.6l-4 2.2.8-4.6L3.4 8l4.6-.6z" fill="currentColor"/>',
    bookmark: '<path d="M5.5 3.5h9a1 1 0 0 1 1 1v12l-5.5-3.2L4.5 16.5v-12a1 1 0 0 1 1-1z"/>',
    link: '<path d="M8.5 11.5l3-3M7 13.5l-1.5 1.5a2.8 2.8 0 0 1-4-4L3 9.5M13 6.5l1.5-1.5a2.8 2.8 0 0 1 4 4L17 10.5" transform="scale(.82) translate(2.2 2.2)"/>',
    radar: '<circle cx="10" cy="10" r="6.8"/><circle cx="10" cy="10" r="3.4"/><path d="M10 10l4.8-4.8M10 2.5v1.8"/>',
    sliders: '<path d="M4 6h12M4 14h12"/><circle cx="7.5" cy="6" r="1.8" fill="var(--bg)"/><circle cx="12.5" cy="14" r="1.8" fill="var(--bg)"/>',
    minus: '<path d="M4.5 10h11"/>',
    maximize: '<path d="M4 7.5V4h3.5M16 7.5V4h-3.5M4 12.5V16h3.5M16 12.5V16h-3.5"/>',
    x: '<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>',
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.info}</svg>`;
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  return doc.documentElement;
}

/**
 * Wire up the native Firefox "Find in Settings" search bar + theme toggle pill on an options page.
 * @param {{ inputEl: HTMLInputElement, clearEl?: HTMLElement, onSearch: (q: string) => void }} opts
 */
export function wireSettingsSearch({ inputEl, clearEl, onSearch }) {
  if (!inputEl) return;
  const update = () => {
    const q = inputEl.value.trim();
    if (clearEl) clearEl.classList.toggle("hidden", !q);
    onSearch(q);
  };
  inputEl.addEventListener("input", update);
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && inputEl.value) {
      inputEl.value = "";
      update();
    }
  });
  if (clearEl) {
    clearEl.addEventListener("click", () => {
      inputEl.value = "";
      inputEl.focus();
      update();
    });
  }
}
