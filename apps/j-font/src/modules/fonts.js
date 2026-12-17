/**
 * Pure font resolution & CSS generator for J Font.
 * Decoupled from browser APIs so it is deterministic and unit-testable.
 */
import { normalizeHostname, hostMatchesRule } from "../core/utils/domain.js";

export const BUNDLED_FONTS = [
  {
    id: "vazirmatn",
    name: "Vazirmatn",
    label: "Vazirmatn (Persian & Latin Sans)",
    family: '"JFontVazirmatn", "Vazirmatn", system-ui, sans-serif',
    bundled: true,
    faces: [
      { weight: 400, file: "src/assets/fonts/Vazirmatn-Regular.woff2" },
      { weight: 500, file: "src/assets/fonts/Vazirmatn-Medium.woff2" },
      { weight: 700, file: "src/assets/fonts/Vazirmatn-Bold.woff2" },
    ],
    faceName: "JFontVazirmatn",
  },
  {
    id: "dastkhat",
    name: "Dastkhat",
    label: "Dastkhat (Editorial Persian)",
    family: '"JFontDastkhat", "Dastkhat", "Vazirmatn", serif',
    bundled: true,
    faces: [
      { weight: 400, file: "src/assets/fonts/Dastkhat-Regular.woff2" },
      { weight: 500, file: "src/assets/fonts/Dastkhat-Medium.woff2" },
      { weight: 700, file: "src/assets/fonts/Dastkhat-Bold.woff2" },
    ],
    faceName: "JFontDastkhat",
  },
  {
    id: "system-sans",
    name: "System Sans",
    label: "System UI Sans",
    family: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    bundled: false,
  },
  {
    id: "editorial-serif",
    name: "Editorial Serif",
    label: "Georgia / Serif Reading",
    family: 'Georgia, "Times New Roman", serif',
    bundled: false,
  },
  {
    id: "mono-code",
    name: "Monospace",
    label: "UI Monospace",
    family: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    bundled: false,
  },
];

/**
 * Default AI platform hosts synchronized with J RTL's 15 AI profiles.
 * J Font is disabled globally by default and auto-enabled selectively on these hosts,
 * unless the user overrides a specific site ON/OFF.
 */
export const DEFAULT_AI_HOSTS = [
  "chatgpt.com",
  "chat.openai.com",
  "claude.ai",
  "gemini.google.com",
  "chat.deepseek.com",
  "perplexity.ai",
  "www.perplexity.ai",
  "grok.com",
  "x.com",
  "copilot.microsoft.com",
  "www.bing.com",
  "poe.com",
  "chat.qwen.ai",
  "qwen.ai",
  "tongyi.aliyun.com",
  "chat.mistral.ai",
  "lechat.mistral.ai",
  "openrouter.ai",
  "duck.ai",
  "duckduckgo.com",
  "kimi.moonshot.cn",
  "kimi.com",
  "lmarena.ai",
  "chat.z.ai",
];

export function isDefaultAiHost(host) {
  const h = normalizeHostname(host);
  if (!h) return false;
  return DEFAULT_AI_HOSTS.some((aiHost) => hostMatchesRule(h, aiHost, "subdomains"));
}

export const DEFAULT_FONT_SETTINGS = {
  enabled: false,
  enableOnAiSites: true,
  defaultFontId: "vazirmatn",
  customFontName: "",
  scalePercent: 100,
  lineHeight: 1.6,
  preserveCode: true,
  preserveIcons: true,
  lang: "en",
  theme: "system",
  rules: [],
};

/**
 * Resolve the effective font configuration for a given hostname.
 * Priority: explicit per-site rule (exact > subdomains) > AI-site default > global enabled.
 * @param {string} host
 * @param {typeof DEFAULT_FONT_SETTINGS} settings
 */
export function resolveFontForHost(host, settings = DEFAULT_FONT_SETTINGS) {
  const h = normalizeHostname(host);
  const s = { ...DEFAULT_FONT_SETTINGS, ...(settings || {}) };
  const rules = Array.isArray(s.rules) ? s.rules : [];

  let matchedRule = null;
  if (h) {
    // Exact matches win over subdomain rules
    const exact = rules.find((r) => hostMatchesRule(h, r.host, "exact"));
    const sub = rules.find((r) => r.mode === "subdomains" && hostMatchesRule(h, r.host, "subdomains"));
    matchedRule = exact || sub || null;
  }

  if (matchedRule) {
    if (matchedRule.disabled || matchedRule.enabled === false) {
      return {
        active: false,
        reason: "rule-disabled",
        isAiSite: isDefaultAiHost(h),
        host: h,
        rule: matchedRule,
        font: null,
        scalePercent: clampScale(matchedRule.scalePercent ?? s.scalePercent),
        lineHeight: clampLineHeight(matchedRule.lineHeight ?? s.lineHeight),
      };
    }
    const font = getFontPreset(matchedRule.fontId || s.defaultFontId, matchedRule.customFontName || s.customFontName);
    return {
      active: true,
      reason: "rule",
      isAiSite: isDefaultAiHost(h),
      host: h,
      rule: matchedRule,
      font,
      scalePercent: clampScale(matchedRule.scalePercent ?? s.scalePercent),
      lineHeight: clampLineHeight(matchedRule.lineHeight ?? s.lineHeight),
      preserveCode: s.preserveCode !== false,
      preserveIcons: s.preserveIcons !== false,
    };
  }

  const aiSite = isDefaultAiHost(h);
  if (aiSite && s.enableOnAiSites !== false) {
    return {
      active: true,
      reason: "ai-default",
      isAiSite: true,
      host: h,
      rule: null,
      font: getFontPreset(s.defaultFontId, s.customFontName),
      scalePercent: clampScale(s.scalePercent),
      lineHeight: clampLineHeight(s.lineHeight),
      preserveCode: s.preserveCode !== false,
      preserveIcons: s.preserveIcons !== false,
    };
  }

  if (s.enabled !== true) {
    return {
      active: false,
      reason: "off",
      isAiSite: aiSite,
      host: h,
      rule: null,
      font: null,
      scalePercent: clampScale(s.scalePercent),
      lineHeight: clampLineHeight(s.lineHeight),
    };
  }

  return {
    active: true,
    reason: "global",
    isAiSite: aiSite,
    host: h,
    rule: null,
    font: getFontPreset(s.defaultFontId, s.customFontName),
    scalePercent: clampScale(s.scalePercent),
    lineHeight: clampLineHeight(s.lineHeight),
    preserveCode: s.preserveCode !== false,
    preserveIcons: s.preserveIcons !== false,
  };
}

export function getFontPreset(fontId, customFontName = "") {
  if (fontId === "custom" && customFontName.trim()) {
    const clean = customFontName.trim().replace(/["';{}]/g, "");
    return {
      id: "custom",
      name: clean,
      label: clean,
      family: `"${clean}", system-ui, sans-serif`,
      bundled: false,
    };
  }
  return BUNDLED_FONTS.find((f) => f.id === fontId) || BUNDLED_FONTS[0];
}

export function clampScale(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 100;
  return Math.max(80, Math.min(150, Math.round(n)));
}

export function clampLineHeight(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1.6;
  return Math.max(1.1, Math.min(2.4, Math.round(n * 10) / 10));
}

/**
 * Build the injected stylesheet string for a resolved font config.
 * @param {ReturnType<typeof resolveFontForHost>} config
 * @param {(rel: string) => string} getURL
 */
export function buildInjectedCSS(config, getURL = (p) => p) {
  if (!config?.active || !config.font) return "";
  const chunks = [];
  if (config.font.bundled && Array.isArray(config.font.faces)) {
    for (const face of config.font.faces) {
      chunks.push(
        `@font-face { font-family: "${config.font.faceName}"; src: url("${getURL(face.file)}") format("woff2"); font-weight: ${face.weight}; font-style: normal; font-display: swap; }`,
      );
    }
  }

  const excludeSelectors = [];
  if (config.preserveCode) {
    excludeSelectors.push("code", "pre", "kbd", "samp", ".monaco-editor", ".CodeMirror", ".cm-editor");
  }
  if (config.preserveIcons) {
    excludeSelectors.push("i", "[class*='icon']", "[class*='fa-']", ".material-icons", ".material-symbols-outlined");
  }
  const notClause = excludeSelectors.length ? `:not(${excludeSelectors.join(", ")})` : "";
  chunks.push(`body, body *${notClause} { font-family: ${config.font.family} !important; }`);

  if (config.scalePercent && config.scalePercent !== 100) {
    chunks.push(`html { font-size: ${config.scalePercent}% !important; }`);
  }
  if (config.lineHeight && config.lineHeight !== 1.6) {
    chunks.push(`body, p, li, article { line-height: ${config.lineHeight} !important; }`);
  }
  return chunks.join("\n");
}
