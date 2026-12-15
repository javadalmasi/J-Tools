/**
 * Firefox Theme & Dark/Light Mode Synchronizer for J Tools.
 *
 * Syncs extension UI with:
 *  1. Firefox Light / Dark color scheme (prefers-color-scheme + explicit user override)
 *  2. Active Firefox Theme color palette via `browser.theme.getCurrent()` and `browser.theme.onUpdated`
 *
 * Pure token extraction (`extractFirefoxThemeTokens`) is exported for unit tests.
 */

/**
 * Parse a CSS color string (#rgb, #rrggbb, #rrggbbaa, rgb(), rgba()) into {r, g, b, a}.
 * @param {string|number[]|null|undefined} input
 * @returns {{r:number,g:number,b:number,a:number}|null}
 */
export function parseColor(input) {
  if (!input) return null;
  if (Array.isArray(input) && input.length >= 3) {
    return {
      r: clampByte(input[0]),
      g: clampByte(input[1]),
      b: clampByte(input[2]),
      a: input.length >= 4 ? Number(input[3]) : 1,
    };
  }
  const str = String(input).trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(str);
  if (hex) {
    const raw = hex[1];
    if (raw.length === 3 || raw.length === 4) {
      const r = parseInt(raw[0] + raw[0], 16);
      const g = parseInt(raw[1] + raw[1], 16);
      const b = parseInt(raw[2] + raw[2], 16);
      const a = raw.length === 4 ? parseInt(raw[3] + raw[3], 16) / 255 : 1;
      return { r, g, b, a };
    }
    if (raw.length === 6 || raw.length === 8) {
      const r = parseInt(raw.slice(0, 2), 16);
      const g = parseInt(raw.slice(2, 4), 16);
      const b = parseInt(raw.slice(4, 6), 16);
      const a = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : 1;
      return { r, g, b, a };
    }
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(str);
  if (rgb) {
    let a = 1;
    if (rgb[4] !== undefined) {
      a = rgb[4].endsWith("%") ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
    }
    return {
      r: clampByte(rgb[1]),
      g: clampByte(rgb[2]),
      b: clampByte(rgb[3]),
      a: Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1,
    };
  }
  return null;
}

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(Number(n) || 0)));
}

/**
 * Relative WCAG luminance [0..1].
 * @param {{r:number,g:number,b:number}} c
 */
export function luminance(c) {
  const srgb = [c.r, c.g, c.b].map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

/**
 * Contrast ratio between two parsed colors [1..21].
 */
export function contrastRatio(c1, c2) {
  const l1 = luminance(c1);
  const l2 = luminance(c2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Mix two parsed colors: weight 0 = a, weight 1 = b.
 */
export function mixColor(a, b, weight) {
  const w = Math.max(0, Math.min(1, weight));
  return {
    r: Math.round(a.r + (b.r - a.r) * w),
    g: Math.round(a.g + (b.g - a.g) * w),
    b: Math.round(a.b + (b.b - a.b) * w),
    a: 1,
  };
}

/**
 * Format parsed color as #rrggbb.
 */
export function toHex(c) {
  return (
    "#" +
    [c.r, c.g, c.b]
      .map((v) => clampByte(v).toString(16).padStart(2, "0"))
      .join("")
  );
}

/**
 * Format parsed color as rgba(r, g, b, a).
 */
export function toRgba(c, alpha = c.a) {
  return `rgba(${clampByte(c.r)}, ${clampByte(c.g)}, ${clampByte(c.b)}, ${Number(alpha).toFixed(3)})`;
}

/**
 * Compute CSS variable overrides from a Firefox `browser.theme.getCurrent()` object.
 * Works purely in JS (no DOM needed) so it is deterministic and unit-testable.
 *
 * @param {any} themeInfo Result of browser.theme.getCurrent()
 * @param {{ mode?: "system"|"dark"|"light", systemDark?: boolean, surface?: "options"|"popup" }} [opts]
 * @returns {{ scheme: "dark"|"light", hasFirefoxTheme: boolean, vars: Record<string, string> }}
 */
export function extractFirefoxThemeTokens(themeInfo, opts = {}) {
  const mode = opts.mode || "system";
  const systemDark = !!opts.systemDark;
  const surfaceKind = opts.surface || "options";
  const colors = themeInfo?.colors || null;
  const props = themeInfo?.properties || null;

  // Determine effective color scheme (light / dark).
  let scheme = mode === "dark" || mode === "light" ? mode : systemDark ? "dark" : "light";

  if (mode === "system" && colors) {
    const schemeHint = props?.color_scheme || props?.content_color_scheme;
    if (schemeHint === "dark" || schemeHint === "light") {
      scheme = schemeHint;
    } else {
      const sampleBg = parseColor(
        surfaceKind === "popup"
          ? colors.popup || colors.ntp_background || colors.toolbar || colors.frame
          : colors.ntp_background || colors.sidebar || colors.popup || colors.toolbar || colors.frame,
      );
      if (sampleBg) {
        scheme = luminance(sampleBg) < 0.35 ? "dark" : "light";
      }
    }
  }

  // If no custom Firefox theme colors exist, return clean defaults so CSS native Firefox palette applies.
  if (!colors || Object.keys(colors).length === 0) {
    return { scheme, hasFirefoxTheme: false, vars: {} };
  }

  // Respect explicit dark/light override if the Firefox theme is opposite polarity:
  // still inherit the Firefox theme's accent color, but keep safe surface polarity!
  const rawBg = parseColor(
    surfaceKind === "popup"
      ? colors.popup || colors.toolbar || colors.ntp_background
      : colors.ntp_background || colors.sidebar || colors.popup || colors.frame,
  );
  const themeBgIsDark = rawBg ? luminance(rawBg) < 0.35 : scheme === "dark";
  const polarityMatches = (scheme === "dark") === themeBgIsDark;

  const vars = {};

  // 1. Extract Firefox Theme Accent color (prioritizing attention/highlight/focus tokens)
  const rawAccent = parseColor(
    colors.icons_attention ||
      colors.toolbar_field_border_focus ||
      colors.tab_line ||
      colors.popup_highlight ||
      colors.sidebar_highlight ||
      colors.button_background_active,
  );

  const black = { r: 18, g: 18, b: 22, a: 1 };
  const white = { r: 251, g: 251, b: 254, a: 1 };

  if (rawAccent) {
    // Ensure accent has good readability on the active scheme surface
    const targetSurface = scheme === "dark" ? { r: 28, g: 28, b: 32, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
    let adjustedAccent = rawAccent;
    if (contrastRatio(adjustedAccent, targetSurface) < 3.4) {
      adjustedAccent = mixColor(adjustedAccent, scheme === "dark" ? white : black, 0.42);
    }
    const accentHover = mixColor(adjustedAccent, scheme === "dark" ? white : black, 0.14);
    const onAccent = contrastRatio(adjustedAccent, white) >= contrastRatio(adjustedAccent, black)
      ? "#ffffff"
      : "#15141a";

    // Nav pill active fill (Firefox Nova style: luminous soft accent pill with dark ink in dark mode,
    // or crisp accent tint in light mode)
    const navPillBg =
      scheme === "dark"
        ? mixColor(adjustedAccent, white, 0.28)
        : mixColor(adjustedAccent, white, 0.82);
    const navPillText =
      contrastRatio(navPillBg, black) >= contrastRatio(navPillBg, white) ? "#15141a" : "#ffffff";

    // Popup primary CTA pill (vibrant saturated accent like Firefox VPN blue/accent pill)
    const ctaBg = rawAccent;
    const ctaText = contrastRatio(ctaBg, white) >= contrastRatio(ctaBg, black) ? "#ffffff" : "#15141a";

    vars["--accent"] = toHex(adjustedAccent);
    vars["--accent-hover"] = toHex(accentHover);
    vars["--accent-soft"] = toRgba(adjustedAccent, scheme === "dark" ? 0.18 : 0.12);
    vars["--accent-border"] = toRgba(adjustedAccent, scheme === "dark" ? 0.65 : 0.55);
    vars["--on-accent"] = onAccent;
    vars["--nav-active-bg"] = toHex(navPillBg);
    vars["--nav-active-text"] = navPillText;
    vars["--cta-bg"] = toHex(ctaBg);
    vars["--cta-hover"] = toHex(mixColor(ctaBg, scheme === "dark" ? white : black, 0.12));
    vars["--cta-text"] = ctaText;
  }

  // 2. If polarity matches (e.g., Auto mode or user chose matching scheme), sync surfaces & text too!
  if (polarityMatches && rawBg) {
    const rawText = parseColor(
      surfaceKind === "popup"
        ? colors.popup_text || colors.ntp_text || colors.toolbar_text
        : colors.ntp_text || colors.sidebar_text || colors.popup_text || colors.toolbar_text,
    );
    const rawCard = parseColor(
      surfaceKind === "popup"
        ? colors.popup || colors.toolbar
        : colors.ntp_card_background || colors.popup || colors.toolbar,
    );
    const rawBorder = parseColor(colors.popup_border || colors.sidebar_border || colors.toolbar_bottom_separator);

    const baseBg = rawBg;
    const cardBg = rawCard && contrastRatio(rawCard, baseBg) > 1.04
      ? rawCard
      : mixColor(baseBg, scheme === "dark" ? white : black, scheme === "dark" ? 0.06 : 0.02);
    const raisedBg = mixColor(cardBg, scheme === "dark" ? white : black, scheme === "dark" ? 0.06 : 0.03);
    const hoverBg = mixColor(baseBg, scheme === "dark" ? white : black, scheme === "dark" ? 0.1 : 0.06);
    const safeText =
      rawText && contrastRatio(rawText, baseBg) >= 4.5
        ? rawText
        : scheme === "dark"
          ? white
          : black;
    const mutedText = mixColor(safeText, baseBg, 0.34);
    const softText = mixColor(safeText, baseBg, 0.52);

    vars["--bg"] = toHex(baseBg);
    vars["--bg-subtle"] = toHex(mixColor(baseBg, scheme === "dark" ? white : black, 0.035));
    vars["--bg-hover"] = toHex(hoverBg);
    vars["--surface"] = toHex(cardBg);
    vars["--surface-raised"] = toHex(raisedBg);
    vars["--text"] = toHex(safeText);
    vars["--text-muted"] = toHex(mutedText);
    vars["--text-soft"] = toHex(softText);
    vars["--border"] = rawBorder
      ? toRgba(rawBorder, scheme === "dark" ? 0.45 : 0.35)
      : toRgba(safeText, scheme === "dark" ? 0.14 : 0.14);
    vars["--border-strong"] = toRgba(safeText, scheme === "dark" ? 0.28 : 0.26);
  }

  return { scheme, hasFirefoxTheme: true, vars };
}

const MANAGED_VARS = [
  "--bg",
  "--bg-subtle",
  "--bg-hover",
  "--surface",
  "--surface-raised",
  "--text",
  "--text-muted",
  "--text-soft",
  "--border",
  "--border-strong",
  "--accent",
  "--accent-hover",
  "--accent-soft",
  "--accent-border",
  "--on-accent",
  "--nav-active-bg",
  "--nav-active-text",
  "--cta-bg",
  "--cta-hover",
  "--cta-text",
];

let currentMode = "system";
let currentSurface = "options";
let currentFirefoxTheme = null;
let listenersBound = false;

function renderThemeToDOM() {
  const root = document.documentElement;
  const systemDark =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;

  const { scheme, hasFirefoxTheme, vars } = extractFirefoxThemeTokens(currentFirefoxTheme, {
    mode: currentMode,
    systemDark,
    surface: currentSurface,
  });

  if (currentMode === "dark" || currentMode === "light") {
    root.dataset.theme = currentMode;
  } else {
    root.dataset.theme = scheme;
  }
  root.dataset.themeMode = currentMode;
  root.dataset.firefoxTheme = hasFirefoxTheme ? "synced" : "default";

  for (const key of MANAGED_VARS) {
    if (vars[key]) root.style.setProperty(key, vars[key]);
    else root.style.removeProperty(key);
  }
}

/**
 * Apply theme mode ("system" | "dark" | "light") and bind live Firefox theme + system scheme listeners.
 * @param {string} [mode]
 * @param {{ surface?: "options"|"popup" }} [options]
 */
export function syncFirefoxTheme(mode = "system", options = {}) {
  currentMode = mode === "dark" || mode === "light" ? mode : "system";
  if (options.surface) currentSurface = options.surface;

  renderThemeToDOM();

  if (!listenersBound && typeof window !== "undefined") {
    listenersBound = true;

    // 1. OS / Firefox Dark-Light mode changes
    if (typeof window.matchMedia === "function") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener?.("change", () => renderThemeToDOM());
    }

    // 2. Firefox browser.theme live sync (works in real Firefox + dev workbench shim)
    if (typeof browser !== "undefined" && browser.theme?.getCurrent) {
      browser.theme
        .getCurrent()
        .then((themeInfo) => {
          currentFirefoxTheme = themeInfo || null;
          renderThemeToDOM();
        })
        .catch(() => {});

      browser.theme.onUpdated?.addListener?.((updateInfo) => {
        currentFirefoxTheme = updateInfo?.theme || null;
        renderThemeToDOM();
      });
    }
  } else if (typeof browser !== "undefined" && browser.theme?.getCurrent) {
    browser.theme
      .getCurrent()
      .then((themeInfo) => {
        currentFirefoxTheme = themeInfo || null;
        renderThemeToDOM();
      })
      .catch(() => {});
  }
}

/** Query current resolved color scheme ("dark" | "light"). */
export function resolvedThemeScheme() {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}
