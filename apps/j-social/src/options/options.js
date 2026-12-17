import { createI18n } from "../shared/i18n.js";
import { send, el, icon, applyTheme, resolvedThemeScheme, toast, wireSettingsSearch } from "../shared/ui.js";
import { DEFAULT_SOCIAL_SETTINGS } from "../modules/social.js";
import { DEFAULT_SOURCE_CONFIGS } from "../modules/adapters/registry.js";
import { normalizeInvidiousInstances, DEFAULT_INVIDIOUS_INSTANCES } from "../modules/invidious.js";
import { STRINGS } from "../strings.js";

const i18n = createI18n(STRINGS, "en");
const { t } = i18n;

let settings = null;
let sourceHealthData = { sources: [], invidious: [] };
let invidiousProbes = new Map();
let activeTab = "focus";
let searchQuery = "";

const TABS = [
  { id: "focus", key: "tabFocus", icon: "shield", desc: "focusDesc" },
  { id: "sources", key: "tabSources", icon: "globe", desc: "tabSourcesDesc" },
  { id: "player", key: "tabPlayer", icon: "sparkles", desc: "playerDesc" },
  { id: "network", key: "tabNetwork", icon: "sliders", desc: "tabNetworkDesc" },
  { id: "appearance", key: "tabAppearance", icon: "sun", desc: "appearanceDesc" },
  { id: "about", key: "tabAbout", icon: "info", desc: "aboutDesc" },
];

function switchRow(title, desc, checked, onChange) {
  return el("div", { class: "switch-row" }, [
    el("div", { class: "switch-text" }, [
      el("strong", {}, [title]),
      desc ? el("span", { class: "hint" }, [desc]) : null,
    ]),
    el("input", {
      type: "checkbox",
      class: "switch",
      checked: Boolean(checked),
      "aria-label": title,
      onchange: (e) => onChange(e.target.checked),
    }),
  ]);
}

function settingRow(title, desc, control) {
  return el("div", { class: "switch-row" }, [
    el("div", { class: "switch-text" }, [
      el("strong", {}, [title]),
      desc ? el("span", { class: "hint" }, [desc]) : null,
    ]),
    control,
  ]);
}

async function savePatch(patch) {
  settings = await send("settings:set", patch);
}

function getSourceConfigs() {
  const existing = Array.isArray(settings?.sourceConfigs) && settings.sourceConfigs.length > 0
    ? settings.sourceConfigs
    : DEFAULT_SOURCE_CONFIGS;
  const byId = new Map(existing.map((c) => [c.id, c]));
  return DEFAULT_SOURCE_CONFIGS.map((def, idx) => {
    const found = byId.get(def.id);
    return found ? { ...def, ...found } : { ...def, priority: def.priority ?? idx + 1 };
  }).sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
}

async function refreshHealth() {
  try {
    sourceHealthData = await send("social:health");
  } catch {
    // keep current
  }
}

function renderChrome() {
  document.getElementById("app-name").textContent = t("appName");
  document.getElementById("app-family").textContent = t("settingsTitle");
  document.getElementById("settings-search").placeholder = t("findSettings");
  document.getElementById("search-icon").replaceChildren(icon("search", 15));
  document.getElementById("settings-search-clear").replaceChildren(icon("x", 13));

  const launchTop = document.getElementById("launch-studio-top");
  launchTop.textContent = t("openStudio");

  const themeBtn = document.getElementById("theme-toggle");
  const curTheme = settings.theme || "system";
  const scheme = resolvedThemeScheme(curTheme);
  themeBtn.replaceChildren(
    icon(scheme === "dark" ? "moon" : "sun", 14),
    document.createTextNode(" " + (curTheme === "system" ? t("themeSystem") : curTheme === "dark" ? t("themeDark") : t("themeLight"))),
  );

  const nav = document.getElementById("nav");
  nav.replaceChildren();
  for (const tab of TABS) {
    const btn = el(
      "button",
      {
        type: "button",
        class: "nav-item" + (activeTab === tab.id ? " active" : ""),
        onclick: async () => {
          activeTab = tab.id;
          if (tab.id === "sources") await refreshHealth();
          render();
        },
      },
      [el("span", { class: "nav-icon" }, [icon(tab.icon, 16)]), el("span", {}, [t(tab.key)])],
    );
    nav.append(btn);
  }

  const cur = TABS.find((x) => x.id === activeTab) || TABS[0];
  document.getElementById("page-icon").replaceChildren(icon(cur.icon, 20));
  document.getElementById("page-title").textContent = t(cur.key);
  document.getElementById("page-subtitle").textContent = t(cur.desc);
}

function renderFocusTab() {
  const focusOn = settings.focusEnabled !== false;
  const launchBtn = el("button", {
    type: "button",
    class: "btn btn-primary",
    onclick: () => send("social:openStudio"),
  }, [t("openStudio")]);

  const studioBanner = el("section", { class: "card", "data-search-card": "" }, [
    el("div", { class: "fx-group" }, [
      el("div", { class: "fx-status-row" }, [
        el("div", { class: "fx-status-indicator" }, [
          el("span", { class: `fx-status-dot ${focusOn ? "" : "off"}` }, icon(focusOn ? "check" : "close", 12)),
          el("span", {}, focusOn ? t("focusActive") : t("focusPaused")),
        ]),
        launchBtn,
      ]),
      switchRow(t("masterFocus"), t("masterFocusDesc"), focusOn, async (v) => {
        await savePatch({ focusEnabled: v });
        render();
      }),
    ]),
  ]);

  const rulesCard = el("section", { class: "card", "data-search-card": "" }, [
    el("div", { class: "card-title" }, [
      el("h3", {}, [icon("shield", 16), t("focusHeading")]),
    ]),
    el("p", { class: "card-desc" }, [t("focusDesc")]),
    el("div", { class: "fx-group" }, [
      switchRow(t("hideYtShorts"), t("hideYtShortsDesc"), settings.hideYoutubeShorts !== false, (v) => savePatch({ hideYoutubeShorts: v })),
      switchRow(t("hideYtRecs"), t("hideYtRecsDesc"), settings.hideYoutubeRecommendations !== false, (v) => savePatch({ hideYoutubeRecommendations: v })),
      switchRow(t("hideYtComments"), t("hideYtCommentsDesc"), Boolean(settings.hideYoutubeComments), (v) => savePatch({ hideYoutubeComments: v })),
      switchRow(t("hideXTrends"), t("hideXTrendsDesc"), settings.hideXTrends !== false, (v) => savePatch({ hideXTrends: v })),
      switchRow(t("hideIgReels"), t("hideIgReelsDesc"), settings.hideInstagramReels !== false, (v) => savePatch({ hideInstagramReels: v })),
      switchRow(t("cleanReddit"), t("cleanRedditDesc"), settings.cleanRedditFeed !== false, (v) => savePatch({ cleanRedditFeed: v })),
    ]),
  ]);

  const domainInput = el("input", {
    type: "text",
    placeholder: t("interceptDomainHost"),
    "aria-label": t("interceptDomainHost"),
  });
  const modeSelect = el("select", { "aria-label": t("interceptDomainAction") }, [
    el("option", { value: "allow" }, [t("interceptAllow")]),
    el("option", { value: "bypass" }, [t("interceptBypass")]),
  ]);
  const addOverrideBtn = el("button", {
    type: "button",
    class: "btn btn-primary",
    onclick: async () => {
      const host = domainInput.value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
      if (!host) return;
      const nextMap = { ...(settings.interceptDomains || {}), [host]: modeSelect.value === "allow" };
      await savePatch({ interceptDomains: nextMap });
      render();
    },
  }, [icon("plus", 14), " ", t("createPlaylist") === "Create" ? "Add" : "افزودن"]);

  const domainRows = Object.entries(settings.interceptDomains || {}).map(([host, allow]) =>
    el("div", { class: "fx-status-row" }, [
      el("div", { class: "switch-text" }, [
        el("strong", { class: "mono" }, [host]),
        el("span", { class: "hint" }, [allow ? t("interceptAllow") : t("interceptBypass")]),
      ]),
      el("div", { class: "social-opt-row-actions" }, [
        el("span", { class: `badge ${allow ? "badge-ok" : "badge-warn"}` }, [allow ? t("interceptAllow") : t("interceptBypass")]),
        el("button", {
          type: "button",
          class: "btn btn-sm btn-ghost",
          "aria-label": `Remove ${host}`,
          onclick: async () => {
            const nextMap = { ...(settings.interceptDomains || {}) };
            delete nextMap[host];
            await savePatch({ interceptDomains: nextMap });
            render();
          },
        }, [icon("trash", 14)]),
      ]),
    ]),
  );

  const interceptCard = el("section", { class: "card", "data-search-card": "" }, [
    el("div", { class: "card-title" }, [
      el("h3", {}, [icon("link", 16), t("interceptHeading")]),
    ]),
    el("p", { class: "card-desc" }, [t("interceptDesc")]),
    el("div", { class: "fx-group" }, [
      switchRow(t("interceptEnabled"), t("interceptEnabledDesc"), settings.interceptEnabled !== false, (v) =>
        savePatch({ interceptEnabled: v }),
      ),
    ]),
    el("div", { class: "form-grid social-domain-form" }, [
      el("div", { class: "field" }, [el("label", {}, [t("interceptDomainTitle")]), domainInput]),
      el("div", { class: "field" }, [el("label", {}, [t("interceptDomainAction")]), modeSelect]),
      addOverrideBtn,
    ]),
    domainRows.length ? el("div", { class: "fx-group" }, domainRows) : null,
  ]);

  return [studioBanner, rulesCard, interceptCard];
}

function healthPill(status, latencyMs) {
  const cls =
    status === "healthy"
      ? "badge-ok"
      : status === "degraded"
        ? "badge-warn"
        : "badge-err";
  const label = status === "healthy" ? t("healthy") : status === "degraded" ? t("degraded") : t("unhealthy");
  const text = latencyMs ? `${label} · ${latencyMs}ms` : label;
  return el("span", { class: `badge ${cls}` }, [text]);
}

function renderSourcesTab() {
  const cfgs = getSourceConfigs();
  const healthMap = new Map((sourceHealthData.sources || []).map((s) => [s.id, s]));

  const probeAllBtn = el("button", {
    type: "button",
    class: "btn btn-sm btn-outline",
    onclick: async () => {
      probeAllBtn.disabled = true;
      for (const cfg of cfgs) {
        if (!cfg.enabled) continue;
        try {
          await send("social:probeSource", { sourceId: cfg.id });
        } catch {
          // continue probing others
        }
      }
      await refreshHealth();
      probeAllBtn.disabled = false;
      render();
      toast(t("healthy"));
    },
  }, [icon("refresh", 14), " ", t("probeAllSources")]);

  const sourceRows = cfgs.map((cfg, idx) => {
    const h = healthMap.get(cfg.id) || {};
    const status = h.status || "healthy";
    const metaDesc = [
      (h.hosts || []).slice(0, 2).join(", "),
      h.lastError ? `· ${h.lastError}` : "",
    ].filter(Boolean).join(" ");

    const moveSource = async (dir) => {
      const next = [...cfgs];
      const swap = idx + dir;
      if (swap < 0 || swap >= next.length) return;
      [next[idx], next[swap]] = [next[swap], next[idx]];
      const reindexed = next.map((c, i) => ({ ...c, priority: i + 1 }));
      await savePatch({ sourceConfigs: reindexed });
      await refreshHealth();
      render();
    };

    return el("div", { class: "fx-status-row social-source-row" }, [
      el("div", { class: "switch-text" }, [
        el("div", { class: "social-source-title-row" }, [
          el("strong", {}, [h.name || cfg.id]),
          healthPill(status, h.latencyMs),
        ]),
        el("span", { class: "hint mono" }, [metaDesc]),
      ]),
      el("div", { class: "social-opt-row-actions" }, [
        el("button", {
          type: "button",
          class: "btn btn-sm btn-ghost",
          disabled: idx === 0,
          title: "Move up",
          onclick: () => moveSource(-1),
        }, ["↑"]),
        el("button", {
          type: "button",
          class: "btn btn-sm btn-ghost",
          disabled: idx === cfgs.length - 1,
          title: "Move down",
          onclick: () => moveSource(1),
        }, ["↓"]),
        el("button", {
          type: "button",
          class: "btn btn-sm btn-outline",
          title: "Test source",
          onclick: async () => {
            await send("social:probeSource", { sourceId: cfg.id });
            await refreshHealth();
            render();
          },
        }, [icon("refresh", 13)]),
        el("input", {
          type: "checkbox",
          class: "switch",
          checked: cfg.enabled !== false,
          "aria-label": `Enable ${h.name || cfg.id}`,
          onchange: async (e) => {
            const next = cfgs.map((c) => (c.id === cfg.id ? { ...c, enabled: e.target.checked } : c));
            await savePatch({ sourceConfigs: next });
            await refreshHealth();
            render();
          },
        }),
      ]),
    ]);
  });

  const sourcesCard = el("section", { class: "card", "data-search-card": "" }, [
    el("div", { class: "card-title social-card-head-flex" }, [
      el("h3", {}, [icon("globe", 16), t("sourcesHeading")]),
      probeAllBtn,
    ]),
    el("p", { class: "card-desc" }, [t("sourcesDesc")]),
    el("div", { class: "fx-group" }, sourceRows),
  ]);

  // YouTube Invidious instances manager
  const instances = normalizeInvidiousInstances(settings.invidiousInstances || DEFAULT_INVIDIOUS_INSTANCES);
  const invUrlInput = el("input", {
    type: "url",
    placeholder: t("invidiousPlaceholder"),
    "aria-label": t("invidiousPlaceholder"),
  });
  const invLabelInput = el("input", {
    type: "text",
    placeholder: t("invidiousLabelPlaceholder"),
    "aria-label": t("invidiousLabelPlaceholder"),
  });
  const invAddBtn = el("button", {
    type: "button",
    class: "btn btn-primary",
    onclick: async () => {
      const url = invUrlInput.value.trim();
      if (!url) return;
      try {
        const res = await send("social:invidiousSave", {
          action: "add",
          url,
          label: invLabelInput.value.trim(),
          isDefault: instances.length === 0,
        });
        settings.invidiousInstances = res.invidiousInstances;
        render();
      } catch (err) {
        toast(err.message || "Invalid instance URL", "error");
      }
    },
  }, [icon("plus", 14), " ", t("addInstance")]);

  const probeInvBtn = el("button", {
    type: "button",
    class: "btn btn-sm btn-outline",
    onclick: async () => {
      probeInvBtn.disabled = true;
      try {
        const res = await send("social:invidiousProbe", {});
        for (const p of res.probes || []) invidiousProbes.set(p.url, p);
      } catch {
        // keep partial
      }
      probeInvBtn.disabled = false;
      render();
    },
  }, [icon("refresh", 14), " ", t("probeInstances")]);

  const invRows = instances.map((inst, idx) => {
    const probe = invidiousProbes.get(inst.url);
    return el("div", { class: "fx-status-row social-source-row" }, [
      el("div", { class: "switch-text" }, [
        el("div", { class: "social-source-title-row" }, [
          el("strong", { class: "mono" }, [inst.url.replace(/^https?:\/\//, "")]),
          inst.isDefault ? el("span", { class: "badge badge-accent" }, [t("defaultBadge")]) : null,
          probe
            ? probe.challenge
              ? el("span", { class: "badge badge-warn" }, [`${t("challengeBadge")}: ${probe.challenge}`])
              : healthPill(probe.ok ? "healthy" : "unhealthy", probe.latencyMs)
            : null,
        ]),
        el("span", { class: "hint" }, [
          [inst.label || "", probe?.version ? `Invidious ${probe.version}` : "", probe?.reason || ""].filter(Boolean).join(" · ") ||
            inst.url,
        ]),
      ]),
      el("div", { class: "social-opt-row-actions" }, [
        !inst.isDefault
          ? el("button", {
              type: "button",
              class: "btn btn-sm btn-outline",
              onclick: async () => {
                const res = await send("social:invidiousSave", { action: "setDefault", url: inst.url });
                settings.invidiousInstances = res.invidiousInstances;
                render();
              },
            }, [t("setDefault")])
          : null,
        el("button", {
          type: "button",
          class: "btn btn-sm btn-ghost",
          disabled: idx === 0,
          onclick: async () => {
            const res = await send("social:invidiousSave", { action: "reorder", url: inst.url, direction: "up" });
            settings.invidiousInstances = res.invidiousInstances;
            render();
          },
        }, ["↑"]),
        el("button", {
          type: "button",
          class: "btn btn-sm btn-ghost",
          disabled: idx === instances.length - 1,
          onclick: async () => {
            const res = await send("social:invidiousSave", { action: "reorder", url: inst.url, direction: "down" });
            settings.invidiousInstances = res.invidiousInstances;
            render();
          },
        }, ["↓"]),
        el("button", {
          type: "button",
          class: "btn btn-sm btn-ghost",
          "aria-label": `Remove ${inst.url}`,
          onclick: async () => {
            const res = await send("social:invidiousSave", { action: "remove", url: inst.url });
            settings.invidiousInstances = res.invidiousInstances;
            render();
          },
        }, [icon("trash", 14)]),
      ]),
    ]);
  });

  const invCard = el("section", { class: "card", "data-search-card": "" }, [
    el("div", { class: "card-title social-card-head-flex" }, [
      el("h3", {}, [icon("radar", 16), t("invidiousHeading")]),
      probeInvBtn,
    ]),
    el("p", { class: "card-desc" }, [t("invidiousDesc")]),
    el("div", { class: "form-grid social-inv-form" }, [
      el("div", { class: "field" }, [el("label", {}, ["Invidious URL"]), invUrlInput]),
      el("div", { class: "field" }, [el("label", {}, [t("invidiousLabelPlaceholder")]), invLabelInput]),
      invAddBtn,
    ]),
    el("div", { class: "fx-group" }, invRows),
  ]);

  return [sourcesCard, invCard];
}

function renderPlayerTab() {
  const speedSelect = el("select", { "aria-label": t("defaultSpeed") }, [
    ...[0.75, 1, 1.25, 1.5, 1.75, 2].map((s) =>
      el("option", { value: String(s), selected: Number(settings.playerDefaultSpeed || 1) === s }, [`${s}x`]),
    ),
  ]);
  speedSelect.addEventListener("change", () => savePatch({ playerDefaultSpeed: Number(speedSelect.value) }));

  const volVal = el("span", { class: "social-range-val" }, [`${Math.round((settings.playerDefaultVolume ?? 0.85) * 100)}%`]);
  const volInput = el("input", {
    type: "range",
    min: "0",
    max: "100",
    step: "5",
    value: String(Math.round((settings.playerDefaultVolume ?? 0.85) * 100)),
    "aria-label": t("defaultVolume"),
  });
  volInput.addEventListener("input", () => {
    volVal.textContent = `${volInput.value}%`;
  });
  volInput.addEventListener("change", () => {
    savePatch({ playerDefaultVolume: Number(volInput.value) / 100 });
  });

  const playerCard = el("section", { class: "card", "data-search-card": "" }, [
    el("div", { class: "card-title" }, [
      el("h3", {}, [icon("sparkles", 16), t("playerHeading")]),
    ]),
    el("p", { class: "card-desc" }, [t("playerDesc")]),
    el("div", { class: "fx-group" }, [
      settingRow(t("defaultSpeed"), "", speedSelect),
      settingRow(t("defaultVolume"), "", el("div", { class: "social-range-row" }, [volInput, volVal])),
      switchRow(t("autoplayNext"), t("autoplayNextDesc"), settings.playerAutoplayNext !== false, (v) => savePatch({ playerAutoplayNext: v })),
      switchRow(t("rememberPos"), t("rememberPosDesc"), settings.playerRememberPosition !== false, (v) => savePatch({ playerRememberPosition: v })),
      switchRow(t("theaterDefault"), t("theaterDefaultDesc"), Boolean(settings.playerTheaterDefault), (v) => savePatch({ playerTheaterDefault: v })),
    ]),
  ]);

  const privacyCard = el("section", { class: "card", "data-search-card": "" }, [
    el("div", { class: "card-title" }, [
      el("h3", {}, [icon("lock", 16), t("privacyHeading")]),
    ]),
    el("div", { class: "fx-group" }, [
      switchRow(t("privacyToggle"), t("privacyToggleDesc"), settings.privatePlayback !== false, (v) =>
        savePatch({ privatePlayback: v }),
      ),
    ]),
    el("div", { class: "social-privacy-box" }, [
      el("strong", {}, [t("privacyNoticeTitle")]),
      el("p", {}, [t("privacyNotice")]),
    ]),
  ]);

  return [playerCard, privacyCard];
}

function renderNetworkTab() {
  const maxRetriesSelect = el("select", { "aria-label": t("maxRetriesLabel") }, [
    ...[0, 1, 2, 3, 4].map((n) =>
      el("option", { value: String(n), selected: Number(settings.retryMaxRetries ?? DEFAULT_SOCIAL_SETTINGS.retryMaxRetries) === n }, [String(n)]),
    ),
  ]);
  maxRetriesSelect.addEventListener("change", () => savePatch({ retryMaxRetries: Number(maxRetriesSelect.value) }));

  const retryDelaySelect = el("select", { "aria-label": t("retryDelayLabel") }, [
    ...[200, 450, 750, 1200, 2000].map((ms) =>
      el("option", { value: String(ms), selected: Number(settings.retryDelayMs ?? DEFAULT_SOCIAL_SETTINGS.retryDelayMs) === ms }, [`${ms} ms`]),
    ),
  ]);
  retryDelaySelect.addEventListener("change", () => savePatch({ retryDelayMs: Number(retryDelaySelect.value) }));

  const timeoutSelect = el("select", { "aria-label": t("timeoutLabel") }, [
    ...[5000, 8000, 10000, 15000, 20000].map((ms) =>
      el("option", { value: String(ms), selected: Number(settings.requestTimeoutMs ?? DEFAULT_SOCIAL_SETTINGS.requestTimeoutMs) === ms }, [`${ms / 1000}s`]),
    ),
  ]);
  timeoutSelect.addEventListener("change", () => savePatch({ requestTimeoutMs: Number(timeoutSelect.value) }));

  return [
    el("section", { class: "card", "data-search-card": "" }, [
      el("div", { class: "card-title" }, [
        el("h3", {}, [icon("sliders", 16), t("retryHeading")]),
      ]),
      el("p", { class: "card-desc" }, [t("tabNetworkDesc")]),
      el("div", { class: "fx-group" }, [
        settingRow(t("maxRetriesLabel"), "", maxRetriesSelect),
        settingRow(t("retryDelayLabel"), "", retryDelaySelect),
        settingRow(t("timeoutLabel"), "", timeoutSelect),
        switchRow(t("crossSuggestionsToggle"), t("crossSuggestionsDesc"), settings.crossPlatformSuggestions !== false, (v) =>
          savePatch({ crossPlatformSuggestions: v }),
        ),
      ]),
    ]),
  ];
}

function renderAppearanceTab() {
  const langSelect = el("select", { "aria-label": t("language") }, [
    el("option", { value: "en", selected: (settings.lang || "en") === "en" }, ["English"]),
    el("option", { value: "fa", selected: settings.lang === "fa" }, ["فارسی (Persian)"]),
  ]);
  langSelect.addEventListener("change", async () => {
    await savePatch({ lang: langSelect.value });
    i18n.setLang(langSelect.value);
    i18n.applyDocument();
    render();
  });

  const themeSelect = el("select", { "aria-label": t("themeLabel") }, [
    el("option", { value: "system", selected: (settings.theme || "system") === "system" }, [t("themeSystem")]),
    el("option", { value: "dark", selected: settings.theme === "dark" }, [t("themeDark")]),
    el("option", { value: "light", selected: settings.theme === "light" }, [t("themeLight")]),
  ]);
  themeSelect.addEventListener("change", async () => {
    await savePatch({ theme: themeSelect.value });
    applyTheme(themeSelect.value, { surface: "options" });
    renderChrome();
  });

  return [
    el("section", { class: "card", "data-search-card": "" }, [
      el("div", { class: "card-title" }, [
        el("h3", {}, [icon("sun", 16), t("appearanceHeading")]),
      ]),
      el("p", { class: "card-desc" }, [t("appearanceDesc")]),
      el("div", { class: "fx-group" }, [
        settingRow(t("language"), "", langSelect),
        settingRow(t("themeLabel"), "", themeSelect),
      ]),
    ]),
  ];
}

function renderAboutTab() {
  return [
    el("section", { class: "card", "data-search-card": "" }, [
      el("div", { class: "card-title" }, [
        el("h3", {}, [icon("info", 16), t("aboutHeading")]),
      ]),
      el("p", { class: "card-desc" }, [t("aboutDesc")]),
      el("div", { class: "fx-group" }, [
        settingRow(t("version"), "", el("span", { class: "mono small" }, ["2.1.0"])),
        settingRow(t("extensionId"), "", el("span", { class: "mono small" }, ["jtools-social@jdevloper.id"])),
        settingRow(t("playerEngine"), "", el("span", { class: "mono small" }, ["Vidstack + 10 Source Adapters + Invidious Failover"])),
        settingRow(
          t("repository"),
          "",
          el("a", { class: "mono small", href: "https://github.com/javadalmasi/J-Tools", target: "_blank", rel: "noreferrer noopener" }, ["github.com/javadalmasi/J-Tools"]),
        ),
        settingRow(t("license"), "", el("span", { class: "small" }, [t("licenseValue")])),
      ]),
    ]),
  ];
}

function applySearchFilter() {
  const content = document.getElementById("content");
  const q = searchQuery.toLowerCase();
  const cards = content.querySelectorAll("[data-search-card]");
  for (const node of cards) {
    const match = !q || node.textContent.toLowerCase().includes(q);
    node.classList.toggle("hidden", !match);
  }
}

function render() {
  renderChrome();
  const content = document.getElementById("content");
  content.replaceChildren();
  const nodes =
    activeTab === "focus"
      ? renderFocusTab()
      : activeTab === "sources"
        ? renderSourcesTab()
        : activeTab === "player"
          ? renderPlayerTab()
          : activeTab === "network"
            ? renderNetworkTab()
            : activeTab === "appearance"
              ? renderAppearanceTab()
              : renderAboutTab();
  content.append(...nodes);
  applySearchFilter();
}

document.getElementById("launch-studio-top").addEventListener("click", () => {
  send("social:openStudio");
});

document.getElementById("theme-toggle").addEventListener("click", async () => {
  const order = ["system", "dark", "light"];
  const next = order[(order.indexOf(settings.theme || "system") + 1) % order.length];
  await savePatch({ theme: next });
  applyTheme(next, { surface: "options" });
  renderChrome();
  toast(next === "system" ? t("themeSystem") : next === "dark" ? t("themeDark") : t("themeLight"));
});

async function boot() {
  settings = await send("settings:get");
  const hash = (location.hash || "").replace(/^#/, "");
  if (hash && TABS.some((tab) => tab.id === hash)) activeTab = hash;
  await refreshHealth();
  i18n.setLang(settings.lang || "en");
  i18n.applyDocument();
  applyTheme(settings.theme || "system", { surface: "options" });
  render();
  wireSettingsSearch({
    inputEl: document.getElementById("settings-search"),
    clearEl: document.getElementById("settings-search-clear"),
    onSearch: (q) => {
      searchQuery = q;
      applySearchFilter();
    },
  });
}

boot();
