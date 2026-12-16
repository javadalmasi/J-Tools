/** Small id + timestamp helpers shared by all modules. */

/** @param {string} [prefix] */
export function uid(prefix = "") {
  const id =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return prefix ? `${prefix}_${id}` : id;
}

/** @returns {string} */
export function nowISO() {
  return new Date().toISOString();
}

/** @param {string} iso */
export function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const diff = Date.now() - t;
  const min = Math.round(diff / 60000);
  if (min < 1) return "همین حالا";
  if (min < 60) return `${min} دقیقه پیش`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} ساعت پیش`;
  const day = Math.round(hr / 24);
  if (day < 30) return `${day} روز پیش`;
  const month = Math.round(day / 30);
  if (month < 12) return `${month} ماه پیش`;
  return `${Math.round(month / 12)} سال پیش`;
}

/** @param {number} ms */
export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
