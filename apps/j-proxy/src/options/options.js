/** J Proxy Toggle — options page logic. */
import { el, send, toast, applyTheme } from "../shared/ui.js";
import { createI18n } from "../shared/i18n.js";
import { STRINGS } from "../strings.js";
import { PROXY_TYPES, RULE_MODES, REASON_KEYS, isSocks, DEFAULT_SETTINGS } from "../constants.js";
import { DNS_PROVIDERS } from "../core/net/doh.js";
import { validateHost, normalizeHostname } from "../core/utils/domain.js";
import { parseCIDR } from "../core/net/cidr.js";

const { t, setLang } = createI18n(STRINGS, "fa");
const $ = (id) => document.getElementById(id);

const nav = document.getElementById("nav");
const content = document.getElementById("content");
const pageTitle = document.getElementById("page-title");
const pageSubtitle = document.getElementById("page-subtitle");

let settings = {};
let state = null;
let activeTab = "server";
let lang = "fa";

const TABS = [
  { id: "server", title: () => t("options.tabServer") },
  { id: "smart", title: () => t("options.tabSmart") },
  { id: "dns", title: () => t("options.tabDns") },
  { id: "appearance", title: () => t("options.tabAppearance") },
  { id: "about", title: () => t("options.tabAbout") },
];

function renderNav() {
  nav.replaceChildren(
    ...TABS.map((tab) =>
      el("button", {
        class: tab.id === activeTab ? "active" : "",
        onclick: () => {
          activeTab = tab.id;
          render();
        },
      }, tab.title()),
    ),
  );
}

function card(titleText, ...body) {
  return el("section", { class: "card" }, el("div", { class: "card-title" }, el("h3", {}, titleText)), ...body);
}

/* -------------------------------------------------------------- server tab */

function renderServer() {
  const errorLine = el("p", { class: "form-error", role: "alert" }, "");

  const typeSelect = el("select", { class: "input", id: "proxy-type" },
    ...PROXY_TYPES.map((type) =>
      Object.assign(document.createElement("option"), {
        value: type.value,
        textContent: type.labelEn,
        selected: state.type === type.value,
      }),
    ),
  );

  const hostInput = el("input", {
    class: "input host-input",
    type: "text",
    id: "proxy-host",
    placeholder: t("server.hostPlaceholder"),
    value: state.host || "",
    dir: "ltr",
  });
  const portInput = el("input", {
    class: "input port-input",
    type: "number",
    min: "1",
    max: "65535",
    id: "proxy-port",
    value: state.port ? String(state.port) : "",
  });
  const userInput = el("input", {
    class: "input cred-input",
    type: "text",
    id: "proxy-username",
    autocomplete: "off",
    value: state.hasAuth ? "••••••••" : "",
    placeholder: "",
  });
  const passInput = el("input", {
    class: "input cred-input",
    type: "password",
    id: "proxy-password",
    autocomplete: "new-password",
    value: state.hasAuth ? "••••••••" : "",
    placeholder: "",
  });

  const dnsRow = el("div", { class: "switch-row", id: "dns-row" },
    el("div", { class: "switch-text" },
      el("strong", {}, t("server.proxyDNS")),
      el("span", {}, t("server.proxyDNSHint")),
    ),
    el("input", {
      type: "checkbox",
      class: "switch",
      id: "proxy-dns",
      checked: state.proxyDNS,
    }),
  );

  function syncDnsRow() {
    dnsRow.style.display = isSocks(typeSelect.value) ? "" : "none";
  }
  typeSelect.addEventListener("change", syncDnsRow);
  syncDnsRow();

  const saveBtn = el("button", {
    class: "btn btn-primary",
    onclick: async () => {
      errorLine.textContent = "";
      const host = hostInput.value.trim();
      const port = Number(portInput.value);
      if (host && !/^[a-z0-9.\-:_\[\]]+$/i.test(host)) {
        errorLine.textContent = t("server.invalidHost");
        return;
      }
      if (host && (!Number.isFinite(port) || port < 1 || port > 65535)) {
        errorLine.textContent = t("server.invalidPort");
        return;
      }
      const keepAuth = userInput.value === "••••••••" && passInput.value === "••••••••";
      try {
        state = await send("proxy:set", {
          type: typeSelect.value,
          host,
          port: host ? port : 0,
          username: keepAuth ? undefined : userInput.value.trim(),
          password: keepAuth ? undefined : passInput.value,
          proxyDNS: isSocks(typeSelect.value) ? $("proxy-dns").checked : false,
        });
        toast(t("server.saved"), "success");
      } catch (err) {
        errorLine.textContent = err.message;
      }
    },
  }, t("server.save"));

  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("server.subtitle")),
    el("section", { class: "card server-form" },
      el("div", { class: "grid grid-2" },
        el("div", { class: "field" },
          el("label", { class: "label", for: "proxy-type" }, t("server.type")),
          typeSelect,
        ),
        el("div", { class: "field" },
          el("label", { class: "label", for: "proxy-port" }, t("server.port")),
          portInput,
        ),
        el("div", { class: "field", style: { gridColumn: "1 / -1" } },
          el("label", { class: "label", for: "proxy-host" }, t("server.host")),
          hostInput,
        ),
        el("div", { class: "field" },
          el("label", { class: "label", for: "proxy-username" }, t("server.username")),
          userInput,
        ),
        el("div", { class: "field" },
          el("label", { class: "label", for: "proxy-password" }, t("server.password")),
          passInput,
        ),
      ),
      dnsRow,
      errorLine,
      el("div", { class: "row", style: { marginTop: "14px" } }, saveBtn),
    ),
  );
}

/* ---------------------------------------------------------- smart routing */

/** Localized country names for the picker. */
function countryDisplayName(entry) {
  if (lang !== "fa" && typeof Intl !== "undefined" && Intl.DisplayNames) {
    try {
      return new Intl.DisplayNames([lang], { type: "region" }).of(entry.code) || entry.name;
    } catch {
      /* fall through */
    }
  }
  return entry.name;
}

function modeSelect(defaultMode = "force") {
  return el("select", { class: "input input-sm mode-select" },
    ...RULE_MODES.map((mode) =>
      Object.assign(document.createElement("option"), {
        value: mode.value,
        textContent: lang === "en" ? mode.labelEn : mode.labelFa,
        selected: mode.value === defaultMode,
      }),
    ),
  );
}

/**
 * A compact chip list of rules with remove buttons.
 * @param {any[]} entries
 * @param {(entry: any) => Node|string} renderEntry
 * @param {(entry: any) => void} onRemove
 */
function chipList(entries, renderEntry, onRemove) {
  if (!entries.length) {
    return el("p", { class: "small muted list-empty" }, t("routing.empty"));
  }
  return el("div", { class: "chips" },
    ...entries.map((entry) =>
      el("span", { class: "chip" },
        el("span", { class: "chip-label" }, renderEntry(entry)),
        el("button", {
          class: "chip-x",
          title: t("routing.remove"),
          "aria-label": t("routing.remove"),
          onclick: () => onRemove(entry),
        }, "×"),
      ),
    ),
  );
}

/**
 * Generic rule card: add form (input + mode + button) and two chip lists.
 * @param {{title: string, hint: string, addLabel: string, placeholder: string,
 *          buildInput: () => Node, readInput: (node: Node) => {value:any, error:string}|null,
 *          display: (entry:any) => Node|string}} spec
 * @param {{force: any[], exempt: any[]}} lists
 * @param {(category: any) => void} onChange
 */
function ruleCard(spec, lists, onChange) {
  const errorLine = el("p", { class: "form-error", role: "alert" }, "");
  const inputWrap = spec.buildInput();
  const mode = modeSelect(spec.defaultMode || "force");

  const addBtn = el("button", {
    class: "btn btn-primary btn-sm",
    onclick: () => {
      errorLine.textContent = "";
      const parsed = spec.readInput(inputWrap);
      if (!parsed) return;
      const target = mode.value === "exempt" ? "exempt" : "force";
      const exists = lists[target].some((item) => spec.sameEntry(item, parsed.value));
      if (exists) {
        errorLine.textContent = t("routing.exists");
        return;
      }
      onChange({ [target]: [...lists[target], parsed.value], [target === "force" ? "exempt" : "force"]: lists[target === "force" ? "exempt" : "force"] });
    },
  }, t("routing.add"));

  return card(
    spec.title,
    el("p", { class: "small muted" }, spec.hint),
    el("div", { class: "add-row" },
      el("div", { class: "field add-input" }, inputWrap),
      mode,
      addBtn,
    ),
    errorLine,
    el("div", { class: "rule-lists" },
      el("div", { class: "rule-list" },
        el("div", { class: "rule-list-head" },
          el("strong", {}, t("routing.forceList")),
          el("span", { class: "badge badge-muted" }, String(lists.force.length)),
        ),
        chipList(lists.force, spec.display, (entry) =>
          onChange({ force: lists.force.filter((x) => x !== entry), exempt: lists.exempt }),
        ),
      ),
      el("div", { class: "rule-list" },
        el("div", { class: "rule-list-head" },
          el("strong", {}, t("routing.exemptList")),
          el("span", { class: "badge badge-muted" }, String(lists.exempt.length)),
        ),
        chipList(lists.exempt, spec.display, (entry) =>
          onChange({ force: lists.force, exempt: lists.exempt.filter((x) => x !== entry) }),
        ),
      ),
    ),
  );
}

function countryFlagImg(cc, name) {
  return el("span", { class: "country-chip" },
    el("img", {
      src: `../assets/flags/${String(cc).toLowerCase()}.svg`,
      alt: "",
      width: "16",
      height: "11",
      class: "flag-mini",
    }),
    ` ${name}`,
  );
}

async function renderSmart() {
  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("common.loading")),
  );

  const [routingData, countries, packages] = await Promise.all([
    send("routing:get", {}),
    send("geo:countries", {}).catch(() => []),
    send("packages:list", {}).catch(() => []),
  ]);
  let routing = routingData.routing;

  const countryNames = new Map(countries.map((c) => [c.code, countryDisplayName(c)]));

  async function applyChange(patch, category) {
    try {
      const result = await send("routing:set", { [category]: patch });
      routing = result.routing;
      render();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  /* ---------------------------------------------------------- packages -- */
  const packagesCard = card(
    t("routing.packages.title"),
    el("p", { class: "small muted" }, t("routing.packages.hint")),
    ...packages
      .filter((pkg) => !pkg.error)
      .map((pkg) => {
        const imported = Boolean(pkg.importedAt);
        const sample = pkg.domains.slice(0, 6).join("، ") + (pkg.domains.length > 6 ? "، …" : "");
        return el("div", { class: "pkg" },
          el("div", { class: "pkg-main" },
            el("div", { class: "pkg-head" },
              el("strong", {}, lang === "en" ? pkg.nameEn : pkg.name),
              el("span", { class: "badge badge-muted" }, `${pkg.count} ${t("routing.packages.domains")}`),
              imported ? el("span", { class: "badge badge-success" }, t("routing.packages.imported")) : null,
            ),
            el("p", { class: "small muted", style: { margin: "4px 0 6px" } }, lang === "en" ? pkg.descriptionEn : pkg.description),
            el("p", { class: "small soft pkg-sample", dir: "ltr" }, sample),
          ),
          el("button", {
            class: `btn ${imported ? "btn-ghost" : "btn-primary"} btn-sm`,
            onclick: async (event) => {
              const btn = event.target;
              btn.disabled = true;
              try {
                const result = await send("packages:import", { id: pkg.id });
                toast(
                  `${result.added} ${t("routing.packages.added")}${result.already ? ` (${result.already} — ${t("routing.exists")})` : ""}`,
                  "success",
                );
                const fresh = await send("routing:get", {});
                routing = fresh.routing;
                render();
              } catch (err) {
                toast(err.message, "error");
                btn.disabled = false;
              }
            },
          }, imported ? t("routing.packages.importAgain") : t("routing.packages.import")),
        );
      }),
  );

  /* ------------------------------------------------------------ domains -- */
  const domainsCard = ruleCard(
    {
      title: t("routing.domains.title"),
      hint: t("routing.domains.hint"),
      placeholder: t("routing.domainPlaceholder"),
      buildInput: () =>
        el("input", { class: "input", type: "text", placeholder: t("routing.domainPlaceholder"), dir: "ltr" }),
      readInput: (input) => {
        const check = validateHost(input.value.trim());
        if (!check.ok) {
          toast(t("routing.invalidDomain"), "error");
          return null;
        }
        return { value: check.host };
      },
      sameEntry: (item, value) => normalizeHostname(String(item)) === normalizeHostname(value),
      display: (entry) => String(entry),
    },
    routing.domains,
    (patch) => applyChange(patch, "domains"),
  );

  /* ----------------------------------------------------------- countries -- */
  const countriesCard = ruleCard(
    {
      title: t("routing.countries.title"),
      hint: t("routing.countries.hint"),
      buildInput: () =>
        el("select", { class: "input" },
          Object.assign(document.createElement("option"), {
            value: "",
            textContent: t("routing.countryPlaceholder"),
            selected: true,
            disabled: true,
          }),
          ...countries.map((c) =>
            Object.assign(document.createElement("option"), {
              value: c.code,
              textContent: `${countryDisplayName(c)} (${c.code})`,
            }),
          ),
        ),
      readInput: (input) => {
        const code = String(input.value || "").toUpperCase();
        if (!/^[A-Z]{2}$/.test(code) || !countryNames.has(code)) {
          toast(t("routing.invalidCountry"), "error");
          return null;
        }
        return { value: code };
      },
      sameEntry: (item, value) => String(item).toUpperCase() === String(value).toUpperCase(),
      display: (entry) => countryFlagImg(entry, countryNames.get(entry) || entry),
    },
    routing.countries,
    (patch) => applyChange(patch, "countries"),
  );

  /* ---------------------------------------------------------- ip ranges -- */
  const ipCard = ruleCard(
    {
      title: t("routing.ip.title"),
      hint: t("routing.ip.hint"),
      buildInput: () =>
        el("input", { class: "input mono-input", type: "text", placeholder: t("routing.ipPlaceholder"), dir: "ltr" }),
      readInput: (input) => {
        const entry = parseCIDR(input.value.trim());
        if (!entry) {
          toast(t("routing.invalidCIDR"), "error");
          return null;
        }
        return { value: { cidr: entry.cidr } };
      },
      sameEntry: (item, value) => String(item?.cidr ?? item) === String(value.cidr),
      display: (entry) => String(entry?.cidr ?? entry),
    },
    routing.ipRanges,
    (patch) => applyChange(patch, "ipRanges"),
  );

  /* ---------------------------------------------------------------- asn -- */
  let asnCache = new Map(); // asn number -> org name (for autocomplete picks)
  const asnCard = ruleCard(
    {
      title: t("routing.asn.title"),
      hint: t("routing.asn.hint"),
      buildInput: () => {
        const input = el("input", {
          class: "input mono-input",
          type: "text",
          placeholder: t("routing.asnPlaceholder"),
          dir: "ltr",
          list: "asn-datalist",
        });
        const datalist = el("datalist", { id: "asn-datalist" });
        let timer = null;
        input.addEventListener("input", () => {
          clearTimeout(timer);
          const query = input.value.trim();
          if (query.length < 2) return;
          timer = setTimeout(async () => {
            try {
              const hits = await send("geo:asnSearch", { query });
              asnCache = new Map(hits.map((h) => [h.asn, h.name]));
              datalist.replaceChildren(
                ...hits.map((h) =>
                  Object.assign(document.createElement("option"), {
                    value: `AS${h.asn}`,
                    label: h.name,
                  }),
                ),
              );
            } catch {
              /* autocomplete is best-effort */
            }
          }, 180);
        });
        const wrap = el("div", { style: { position: "relative" } }, input, datalist);
        return wrap;
      },
      readInput: (wrap) => {
        const input = wrap.querySelector("input");
        const match = /(\d{1,10})/.exec(input.value.trim());
        const asn = match ? Number(match[1]) : NaN;
        if (!Number.isInteger(asn) || asn <= 0 || asn > 4294967295) {
          toast(t("routing.invalidASN"), "error");
          return null;
        }
        const name = asnCache.get(asn) || "";
        return { value: { asn, name } };
      },
      sameEntry: (item, value) => Number(item?.asn ?? item) === Number(value.asn),
      display: (entry) =>
        String(
          entry?.name
            ? `AS${entry.asn} — ${entry.name}`
            : `AS${entry?.asn ?? entry}`,
        ),
    },
    routing.asn,
    (patch) => applyChange(patch, "asn"),
  );

  /* ------------------------------------------------------------ skipLocal */
  const localCard = card(
    t("routing.skipLocal"),
    el("div", { class: "switch-row" },
      el("div", { class: "switch-text" },
        el("strong", {}, t("routing.skipLocal")),
        el("span", {}, t("routing.skipLocalHint")),
      ),
      el("input", {
        type: "checkbox",
        class: "switch",
        checked: state.skipLocal,
        onchange: async (event) => {
          event.target.disabled = true;
          try {
            state = await send("proxy:set", { skipLocal: event.target.checked });
          } catch (err) {
            toast(err.message, "error");
          }
          event.target.disabled = false;
        },
      }),
    ),
  );

  /* ------------------------------------------------------------ test box -- */
  const testInput = el("input", {
    class: "input",
    type: "text",
    placeholder: t("routing.domainPlaceholder"),
    dir: "ltr",
  });
  const testResult = el("div", { class: "test-result" });
  const testBtn = el("button", {
    class: "btn btn-primary btn-sm",
    onclick: async () => {
      const host = normalizeHostname(testInput.value.trim());
      testResult.replaceChildren(el("span", { class: "spinner" }));
      if (!host) {
        testResult.replaceChildren();
        return;
      }
      try {
        const outcome = await send("routing:decide", { host });
        const reasonKey = REASON_KEYS[outcome.decision.reason] || "routing.reasonDefault";
        const geoBits = [];
        if (outcome.geo?.ip) geoBits.push(outcome.geo.ip);
        if (outcome.geo?.cc) geoBits.push(outcome.geo.cc);
        if (outcome.geo?.asn != null) geoBits.push("AS" + outcome.geo.asn);
        testResult.replaceChildren(
          el("span", {
            class: outcome.decision.useProxy ? "badge badge-accent" : "badge badge-muted",
          }, outcome.decision.useProxy ? t("routing.test.viaProxy") : t("routing.test.direct")),
          el("span", { class: "small muted" }, ` ${t(reasonKey)}${outcome.decision.matched ? ` (${outcome.decision.matched})` : ""}`),
          geoBits.length
            ? el("span", { class: "small soft mono", style: { direction: "ltr", display: "inline-block" } }, ` · ${geoBits.join(" · ")}`)
            : null,
        );
      } catch (err) {
        testResult.replaceChildren(el("span", { class: "small muted" }, err.message));
      }
    },
  }, t("routing.test.run"));
  const testCard = card(
    t("routing.test.title"),
    el("p", { class: "small muted" }, t("routing.test.hint")),
    el("div", { class: "add-row" },
      el("div", { class: "field add-input" }, testInput),
      testBtn,
    ),
    testResult,
  );

  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("routing.subtitle")),
    routingData.hasIPRules
      ? el("div", { class: "tab-banner" },
          el("span", { class: "banner-icon" }, "ⓘ"),
          el("span", {}, t("routing.hasIPRules")),
        )
      : null,
    packagesCard,
    domainsCard,
    countriesCard,
    ipCard,
    asnCard,
    localCard,
    testCard,
    el("p", { class: "small soft geo-note" }, t("routing.geoNote")),
  );
}

/* -------------------------------------------------------------- DNS tab */

/** One profile editor (direct or proxy): provider select + custom URL + test. */
function dnsProfileCard(titleKey, hintKey, profile, which) {
  const customInput = el("input", {
    class: "input mono-input",
    type: "url",
    placeholder: t("dns.customPlaceholder"),
    value: profile.customUrl || "",
    dir: "ltr",
    disabled: (profile.provider || "system") !== "custom",
  });
  const select = el("select", {
    class: "input",
    onchange: (event) => {
      const provider = event.target.value;
      customInput.disabled = provider !== "custom";
      saveDNSProfile(which, { provider });
    },
  },
    ...DNS_PROVIDERS.map((p) =>
      Object.assign(document.createElement("option"), {
        value: p.id,
        textContent: lang === "en" ? p.en : p.fa,
        selected: p.id === (profile.provider || "system"),
      }),
    ),
  );
  customInput.addEventListener("change", () => saveDNSProfile(which, { customUrl: customInput.value.trim() }));

  const testBtn = el("button", { class: "btn btn-sm", type: "button" }, t("dns.test"));
  const testOut = el("span", { class: "small muted" });
  testBtn.addEventListener("click", async () => {
    testOut.textContent = t("dns.testing");
    testOut.classList.remove("form-error");
    try {
      const res = await send("dns:test", { host: "example.com", provider: profile.provider || "system", customUrl: customInput.value.trim() });
      testOut.textContent = res.ips?.length
        ? res.ips.slice(0, 2).join(" · ")
        : t("dns.testEmpty");
    } catch (err) {
      testOut.textContent = err.message;
      testOut.classList.add("form-error");
    }
  });

  return card(
    titleKey,
    el("p", { class: "small muted" }, t(hintKey)),
    el("div", { class: "field" },
      el("label", { class: "label" }, t("dns.provider")),
      select,
    ),
    el("div", { class: "add-row"},
      el("div", { class: "field add-input" },
        el("label", { class: "label" }, t("dns.customUrl")),
        customInput,
      ),
      testBtn,
    ),
    testOut,
  );
}

async function saveDNSProfile(which, patch) {
  const dns = {
    mode: (settings.dns || DEFAULT_SETTINGS.dns).mode || "auto",
    direct: { ...(settings.dns?.direct || DEFAULT_SETTINGS.dns.direct) },
    proxy: { ...(settings.dns?.proxy || DEFAULT_SETTINGS.dns.proxy) },
  };
  dns[which] = { ...dns[which], ...patch };
  try {
    settings = await send("settings:set", { dns });
    toast(t("common.saved"), "success");
  } catch (err) {
    toast(err.message, "error");
  }
}

function renderDns() {
  const dns = settings.dns || DEFAULT_SETTINGS.dns;
  const modeRow = (value, labelKey) => el("label", { class: "radio" },
    el("input", {
      type: "radio", name: "dnsmode", checked: (dns.mode || "auto") === value,
      onchange: async () => {
        try {
          settings = await send("settings:set", { dns: { ...dns, mode: value } });
          toast(t("common.saved"), "success");
          render();
        } catch (err) {
          toast(err.message, "error");
        }
      },
    }), ` ${t(labelKey)}`,
  );
  content.replaceChildren(
    el("p", { class: "small muted", style: { marginTop: "0" } }, t("dns.subtitle")),
    card(
      t("dns.mode"),
      el("div", { class: "row" },
        modeRow("auto", "dns.modeAuto"),
        modeRow("direct", "dns.modeDirect"),
        modeRow("proxy", "dns.modeProxy"),
      ),
      el("p", { class: "small muted" }, t("dns.modeHint")),
    ),
    dnsProfileCard(t("dns.directTitle"), "dns.directHint", dns.direct || {}, "direct"),
    dnsProfileCard(t("dns.proxyTitle"), "dns.proxyHint", dns.proxy || {}, "proxy"),
    card(
      t("dns.whyTitle"),
      el("p", { class: "small muted", style: { margin: 0 } }, t("dns.why")),
    ),
  );
}

/* ---------------------------------------------------------- appearance tab */

function renderAppearance() {
  content.replaceChildren(
    card(
      t("appearance.lang"),
      el("div", { class: "row" },
        ...[["fa", t("appearance.langFa")], ["en", t("appearance.langEn")]].map(([value, label]) =>
          el("label", { class: "radio" }, el("input", {
            type: "radio", name: "lang", checked: (settings.lang || "fa") === value,
            onchange: () => saveAndRender({ lang: value }),
          }), ` ${label}`),
        ),
      ),
    ),
    card(
      t("appearance.theme"),
      el("div", { class: "row" },
        ...[["system", t("appearance.themeSystem")], ["dark", t("appearance.themeDark")], ["light", t("appearance.themeLight")]].map(
          ([value, label]) =>
            el("label", { class: "radio" }, el("input", {
              type: "radio", name: "theme", checked: (settings.theme || "system") === value,
              onchange: () => saveAndRender({ theme: value }),
            }), ` ${label}`),
        ),
      ),
    ),
    card(
      t("appearance.badge"),
      el("div", { class: "switch-row" },
        el("div", { class: "switch-text" },
          el("strong", {}, t("appearance.badge")),
          el("span", {}, t("appearance.badgeHint")),
        ),
        el("input", {
          type: "checkbox", class: "switch", checked: settings.badge !== false,
          onchange: (event) => saveAndRender({ badge: event.target.checked }),
        }),
      ),
    ),
  );
}

/* -------------------------------------------------------------- about tab */

function renderAbout() {
  content.replaceChildren(
    card(
      t("app.name"),
      el("div", { class: "row", style: { alignItems: "center", gap: "14px" } },
        el("img", { class: "about-logo", src: "../assets/icons/icon-96.png", alt: "" }),
        el("div", {},
          el("p", { class: "muted", style: { margin: "0 0 8px", lineHeight: "1.9" } }, t("about.text")),
          el("p", { class: "small muted", style: { margin: "0 0 4px" } },
            `${t("about.license")} — ${t("app.family")}`),
          el("p", { class: "small muted", style: { margin: 0 } },
            `${t("about.shortcut")}: `,
            el("span", { class: "shortcut-kbd" }, t("about.shortcutValue"))),
        ),
      ),
    ),
    card(
      t("about.geoTitle"),
      el("p", { class: "small muted", style: { margin: 0 } }, t("routing.geoNote")),
    ),
  );
}

/* ----------------------------------------------------------------- engine */

async function saveAndRender(patch) {
  try {
    settings = await send("settings:set", patch);
    if (patch.lang) {
      setLang(patch.lang);
      lang = patch.lang;
    }
    if (patch.theme) applyTheme(patch.theme);
    render();
  } catch (err) {
    toast(err.message, "error");
  }
}

function render() {
  document.title = `${t("app.name")} — ${t("options.title")}`;
  document.getElementById("app-name").textContent = t("app.name");
  document.getElementById("app-family").textContent = t("app.family");
  const versionNode = document.getElementById("app-version");
  if (versionNode) {
    try {
      versionNode.textContent = `v${browser.runtime.getManifest().version}`;
    } catch {
      /* keep placeholder */
    }
  }
  renderNav();
  const tab = TABS.find((x) => x.id === activeTab);
  pageTitle.textContent = tab.title();
  pageSubtitle.textContent = t("app.family");
  if (activeTab === "server") renderServer();
  else if (activeTab === "smart") renderSmart();
  else if (activeTab === "dns") renderDns();
  else if (activeTab === "appearance") renderAppearance();
  else renderAbout();
}

document.getElementById("theme-toggle").addEventListener("click", async () => {
  const order = ["system", "light", "dark"];
  const current = settings.theme || "system";
  const next = order[(order.indexOf(current) + 1) % order.length];
  await saveAndRender({ theme: next });
});

(async () => {
  settings = await send("settings:get", {});
  if (settings.lang) {
    setLang(settings.lang);
    lang = settings.lang;
  }
  applyTheme(settings.theme || "system");
  state = await send("proxy:state", {});
  render();
})();
