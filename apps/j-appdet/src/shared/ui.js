/** Shared UI helpers for popup, options and the new-tab dashboard. */

/** @param {string} type @param {any} [payload] */
export async function send(type, payload = undefined) {
  const response = await browser.runtime.sendMessage({ type, payload });
  if (!response?.ok) {
    const err = new Error(response?.error?.message || "خطای ارتباط با پس‌زمینه.");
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

/** @param {number} n */
export function faNum(n) {
  return fa(Number(n).toLocaleString("en-US"));
}

/** @param {string} name */
export function categoryLabel(name) {
  const map = {
    cms: "سیستم مدیریت محتوا",
    framework: "فریم‌ورک",
    programmingLanguage: "زبان برنامه‌نویسی",
    jsFramework: "فریم‌ورک JavaScript",
    jsLibrary: "کتابخانه JavaScript",
    cssFramework: "فریم‌ورک CSS",
    webServer: "وب سرور",
    database: "پایگاه داده",
    ecommerce: "فروشگاه‌ساز",
    analytics: "تحلیل و آمار",
    cdn: "CDN",
    hosting: "میزبانی",
    security: "امنیت",
    marketing: "بازاریابی",
    payment: "پرداخت",
    tagManager: "مدیریت تگ",
    advertising: "تبلیغات",
    api: "API",
    buildTool: "ابزار ساخت",
    other: "سایر",
  };
  return map[name] || name;
}

/** @param {string} priority */
export function priorityLabel(priority) {
  return { low: "کم", normal: "معمولی", high: "زیاد", urgent: "فوری" }[priority] || "معمولی";
}

/** @param {string} priority */
export function priorityClass(priority) {
  return { low: "badge-muted", normal: "badge-accent", high: "badge-warning", urgent: "badge-danger" }[priority] || "badge-muted";
}

/** @param {number} bytes */
export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${fa(n)} بایت`;
  if (n < 1024 * 1024) return `${fa((n / 1024).toFixed(1))} کیلوبایت`;
  if (n < 1024 * 1024 * 1024) return `${fa((n / 1024 / 1024).toFixed(1))} مگابایت`;
  return `${fa((n / 1024 / 1024 / 1024).toFixed(2))} گیگابایت`;
}

/** @param {number} seconds */
export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${fa(String(m).padStart(2, "0"))}:${fa(String(r).padStart(2, "0"))}`;
}

/** @param {string} theme */
export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === "dark" || theme === "light") root.dataset.theme = theme;
  else delete root.dataset.theme;
}

/** @param {string} message @param {"info"|"success"|"error"} [type] */
export function toast(message, type = "info") {
  let root = document.querySelector(".toast-root");
  if (!root) {
    root = el("div", { class: "toast-root" });
    document.body.appendChild(root);
  }
  const node = el("div", { class: `toast ${type}` }, message);
  root.appendChild(node);
  setTimeout(() => {
    node.style.opacity = "0";
    node.style.transition = "opacity .2s ease";
    setTimeout(() => node.remove(), 220);
  }, 2600);
}

/**
 * @param {{title: string, message?: string, body?: Node, confirmText?: string, cancelText?: string, danger?: boolean}} options
 * @returns {Promise<boolean>}
 */
export function confirmDialog(options) {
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
      { class: "btn", onclick: () => close(false) },
      options.cancelText || "انصراف"
    );
    const confirm = el(
      "button",
      {
        class: `btn ${options.danger ? "btn-danger" : "btn-primary"}`,
        onclick: () => close(true),
      },
      options.confirmText || "تأیید"
    );
    const body = el(
      "div",
      {},
      options.message ? el("p", { class: "muted" }, options.message) : null,
      options.body || null
    );
    const backdrop = el(
      "div",
      { class: "modal-backdrop", onclick: (e) => e.target === backdrop && close(false) },
      el("div", { class: "modal", role: "dialog", "aria-modal": "true" },
        el("h3", {}, options.title),
        body,
        el("div", { class: "modal-actions" }, cancel, confirm)
      )
    );
    document.body.appendChild(backdrop);
    document.addEventListener("keydown", onKey);
    setTimeout(() => confirm.focus(), 30);
  });
}

/** @param {string} text */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("در کلیپ‌بورد کپی شد.", "success");
  } catch {
    toast("کپی انجام نشد؛ دسترسی کلیپ‌بورد مسدود است.", "error");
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
    reader.onerror = () => reject(new Error("خواندن فایل ناموفق بود."));
    reader.readAsText(file);
  });
}

/** @param {File} file */
export function readFileAsBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("خواندن فایل ناموفق بود."));
    reader.readAsArrayBuffer(file);
  });
}

/** @param {File} file */
export function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("خواندن فایل ناموفق بود."));
    reader.readAsDataURL(file);
  });
}

/** @param {string} iso */
export function timeAgo(iso) {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return "همین حالا";
  if (min < 60) return `${fa(min)} دقیقه پیش`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${fa(hr)} ساعت پیش`;
  const day = Math.round(hr / 24);
  if (day < 30) return `${fa(day)} روز پیش`;
  const month = Math.round(day / 30);
  if (month < 12) return `${fa(month)} ماه پیش`;
  return `${fa(Math.round(month / 12))} سال پیش`;
}

/** @param {string} iso */
export function jalaliDate(iso) {
  if (!iso) return "";
  const j = toJalaliFromISO(iso);
  if (!j) return iso;
  const months = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
  return `${fa(String(j.jd).padStart(2, "0"))} ${months[j.jm - 1]} ${fa(j.jy)}`;
}

/** Minimal Jalali conversion for display-only helpers. */
function toJalaliFromISO(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const gy = Number(m[1]);
  const gm = Number(m[2]);
  const gd = Number(m[3]);
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  let gy2 = gy <= 1600 ? gy : gy - 621;
  let jday =
    365 * gy2 +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) -
    80 +
    gd +
    g_d_m[gm - 1];
  jy += 33 * Math.floor(jday / 12053);
  jday %= 12053;
  jy += 4 * Math.floor(jday / 1461);
  jday %= 1461;
  if (jday > 365) {
    jy += Math.floor((jday - 1) / 365);
    jday = (jday - 1) % 365;
  }
  const jm = jday < 186 ? 1 + Math.floor(jday / 31) : 7 + Math.floor((jday - 186) / 30);
  const jd = 1 + (jday < 186 ? jday % 31 : (jday - 186) % 30);
  return { jy, jm, jd };
}

/** @param {string} name */
export function icon(name) {
  const paths = {
    plus: '<path d="M10 4v12M4 10h12"/>',
    trash: '<path d="M4 7h12M9 7V5h2v2m-5 0 1 9h4l1-9"/>',
    edit: '<path d="M4 13h6l6-6-2-2-6 6v2z"/>',
    check: '<path d="M4 10l4 4 8-8"/>',
    close: '<path d="M5 5l10 10M15 5L5 15"/>',
    copy: '<rect x="7" y="7" width="8" height="8" rx="1"/><path d="M5 13V5h8"/>',
    external: '<path d="M10 5h5v5M15 5l-7 7M13 15H5V7"/>',
    refresh: '<path d="M4 10a6 6 0 1 1 2 4.5M4 15v-5h5"/>',
    search: '<circle cx="9" cy="9" r="5"/><path d="m13 13 4 4"/>',
    settings: '<circle cx="10" cy="10" r="2.5"/><path d="M10 3v2M10 15v2M3 10h2M15 10h2M5 5l1.5 1.5M13.5 13.5 15 15M15 5l-1.5 1.5M6.5 13.5 5 15"/>',
    download: '<path d="M10 3v9m0 0 4-4m-4 4L6 8M4 15v2h12v-2"/>',
    upload: '<path d="M10 14V5m0 0 4 4m-4-4L6 9M4 15v2h12v-2"/>',
    globe: '<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c3 3 3 11 0 14M10 3c-3 3-3 11 0 14"/>',
    clock: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4l3 2"/>',
    note: '<path d="M5 3h7l3 3v11H5z"/><path d="M12 3v4h4M7 10h6M7 13h6"/>',
    link: '<path d="M8 12a4 4 0 0 1 0-6l2-2a4 4 0 0 1 6 6l-1 1M12 8a4 4 0 0 1 0 6l-2 2a4 4 0 0 1-6-6l1-1"/>',
    palette: '<path d="M10 3a7 7 0 1 0 0 14h1a2 2 0 0 0 0-4h-1a2 2 0 0 1 0-4h3a4 4 0 0 0 4-4 7 7 0 0 0-7-2z"/>',
    shield: '<path d="M10 3 4 5v5c0 4 3 6 6 7 3-1 6-3 6-7V5z"/>',
    database: '<ellipse cx="10" cy="5" rx="6" ry="2.5"/><path d="M4 5v10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V5M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5"/>',
    backup: '<path d="M4 7h12v8H4z"/><path d="M7 7V4h6v3M7 11h6"/>',
    info: '<circle cx="10" cy="10" r="7"/><path d="M10 9v4M10 6.5v.5"/>',
    flag: '<path d="M5 17V3m0 1h10l-2 3 2 3H5"/>',
    cpu: '<rect x="5" y="5" width="10" height="10" rx="2"/><path d="M8 2v3M12 2v3M8 15v3M12 15v3M2 8h3M2 12h3M15 8h3M15 12h3"/>',
    list: '<path d="M7 5h9M7 10h9M7 15h9M4 5h.5M4 10h.5M4 15h.5"/>',
    sun: '<circle cx="10" cy="10" r="4"/><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.5 4.5l1.4 1.4M14.1 14.1l1.4 1.4M15.5 4.5l-1.4 1.4M5.9 14.1l-1.4 1.4"/>',
    moon: '<path d="M16 12A7 7 0 0 1 8 3a7 7 0 1 0 8 9z"/>',
    calendar: '<rect x="3" y="5" width="14" height="12" rx="2"/><path d="M3 9h14M7 3v4M13 3v4"/>',
    grid: '<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="11" y="3" width="6" height="6" rx="1"/><rect x="3" y="11" width="6" height="6" rx="1"/><rect x="11" y="11" width="6" height="6" rx="1"/>',
    chat: '<path d="M4 5h12v8H8l-4 3z"/><path d="M7 8h6M7 11h4"/>',
    dashboard: '<path d="M3 3h6v6H3zM11 3h6v4h-6zM3 11h6v6H3zM11 9h6v8h-6z"/>',
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.info}</svg>`;
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  return doc.documentElement;
}

/** @param {string} text */
export function initials(text) {
  return String(text || "?").trim().charAt(0).toUpperCase();
}

/** @param {string} iso */
export function dateInputValue(iso) {
  return iso || "";
}
