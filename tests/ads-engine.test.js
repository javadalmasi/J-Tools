/**
 * J ADS Blocker engine tests: parser, matcher, cosmetic, htmlfilter.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { parseFilterList, parseFilterRule, compilePattern } from "../apps/j-ads/src/modules/engine/parse.js";

const rx = (line) => compilePattern(parseFilterRule(line).pattern, parseFilterRule(line).matchCase).regex;
import { createNetworkEngine, isThirdParty, hostChain } from "../apps/j-ads/src/modules/engine/matcher.js";
import { createCosmeticEngine } from "../apps/j-ads/src/modules/engine/cosmetic.js";
import { applyReplacements, applyHtmlFilters } from "../apps/j-ads/src/modules/engine/htmlfilter.js";

/* ------------------------------------------------------------------ parse */

test("parser: network rule families", () => {
  const r = parseFilterRule("||example.com^");
  assert.equal(r.kind, "network");
  assert.equal(r.host, "example.com");
  assert.ok(r.hostAnchor);
  assert.ok(rx("||example.com^").test("https://example.com/x"));
  assert.ok(rx("||example.com^").test("https://sub.example.com/x"));
  assert.ok(!rx("||example.com^").test("https://notexample.com/x"));
  assert.ok(!rx("||example.com^").test("https://evil.com/?ref=example.com/"));
});

test("parser: pattern regex escapes and separators", () => {
  const re = rx("||ads.com/banner^img*.png");
  assert.ok(re.test("https://ads.com/banner/img/x.png"));
  // "-" is not a separator character in adblock syntax
  assert.ok(!re.test("https://ads.com/banner-img-big.png"));
  assert.ok(!re.test("https://ads.com/bannerXimg.png"));
  // "." is also not a separator character
  assert.ok(!re.test("https://ads.com/banner.img/x.png"));
  assert.ok(re.test("https://ads.com/banner/img.png"));
});

test("parser: full regex rule", () => {
  const r = parseFilterRule("/banner\\d{2,3}/$script");
  assert.equal(r.options.typesMask & 2, 2); // script bit
  const re = compilePattern(r.pattern, r.matchCase).regex;
  assert.ok(re.test("https://x.com/banner234.js"));
  assert.ok(!re.test("https://x.com/banner1.js"));
});

test("parser: option modifiers", () => {
  const r = parseFilterRule("||tracker.io^$third-party,script,domain=~safe.com|a.com,important");
  assert.equal(r.options.thirdParty, 1);
  assert.equal(r.important, true);
  assert.deepEqual(r.options.domains, ["a.com"]);
  assert.deepEqual(r.options.negateDomains, ["safe.com"]);
});

test("parser: uBO aliases", () => {
  const r = parseFilterRule("*$3p,image");
  assert.equal(r.options.thirdParty, 1);
  assert.equal(r.options.typesMask & 4, 4);
  const r2 = parseFilterRule("*$1p");
  assert.equal(r2.options.thirdParty, 0);
});

test("parser: cosmetic families", () => {
  assert.equal(parseFilterRule("example.com##.ad").kind, "cosmetic");
  assert.equal(parseFilterRule("example.com#@#.ad").exception, true);
  assert.equal(parseFilterRule("example.com#?#div:has(.x)").extended, true);
  assert.equal(parseFilterRule("example.com##div:has-text(Ad)").extended, true);
  assert.equal(parseFilterRule("example.com#$#body{background:none}").kind, "cssInject");
  assert.equal(parseFilterRule("example.com#$?#div.ad { height: 0; }").kind, "cssInject");
  assert.equal(parseFilterRule("example.com#$?#div.ad { remove: true; }").remove, true);
  assert.equal(parseFilterRule("example.com#%#//scriptlet('set-constant','a','1')", { trusted: true }).kind, "scriptlet");
  assert.equal(parseFilterRule("example.com#%#//scriptlet('set-constant','a','1')", { trusted: false }), null);
  assert.equal(parseFilterRule("example.com$$script[tag-content=\"ads\"]").kind, "html");
});

test("parser: :style and :remove suffixes", () => {
  const styled = parseFilterRule("example.com##.banner:style(display: none)");
  assert.equal(styled.style, "display: none");
  const removed = parseFilterRule("example.com##.banner:remove()");
  assert.equal(removed.remove, true);
});

test("parser: [$path=] domain modifier", () => {
  const rule = parseFilterRule("[$path=/marketplace/]example.com##.ad");
  assert.deepEqual(rule.domains.include, ["example.com"]);
  assert.ok(rule.domains.pathPattern);
});

test("parser: action-only rules flagged", () => {
  assert.equal(parseFilterRule("$removeparam=utm_source").actionOnly, true);
  assert.equal(parseFilterRule("||x.com^$cookie=sid").actionOnly, true);
  assert.equal(parseFilterRule("||x.com^$csp=script-src 'none'").actionOnly, true);
  assert.equal(parseFilterRule("||x.com^$script").actionOnly, false);
  assert.equal(parseFilterRule("||x.com^$redirect=noopjs").actionOnly, false);
});

test("parser: badfilter and unknown modifiers", () => {
  assert.equal(parseFilterRule("||x.com^$badfilter").badfilter, true);
  assert.equal(parseFilterRule("||x.com^$dnstype=AAAA"), null);
});

/* ---------------------------------------------------------------- matcher */

function build(list, config) {
  const parsed = { network: [], exceptions: [] };
  for (const line of list) {
    const rule = parseFilterRule(line, { trusted: true });
    if (!rule) continue;
    if (rule.kind !== "network") continue;
    if (rule.exception) parsed.exceptions.push(rule);
    else parsed.network.push(rule);
  }
  return createNetworkEngine(parsed, config || {});
}

test("matcher: block, exception and important priority", () => {
  const engine = build([
    "||ads.com^",
    "@@||ads.com^$script",
    "||strong.com^$important",
    "@@||strong.com^",
    "@@||vip.com^$important",
    "||vip.com^$important",
  ]);
  assert.equal(engine.match({ url: "https://ads.com/x.js", type: "script", siteHost: "site.com" }).blocked, false);
  assert.equal(engine.match({ url: "https://ads.com/x.png", type: "image", siteHost: "site.com" }).blocked, true);
  assert.equal(engine.match({ url: "https://strong.com/x", type: "script", siteHost: "site.com" }).blocked, true);
  assert.equal(engine.match({ url: "https://vip.com/x", type: "script", siteHost: "site.com" }).blocked, false);
});

test("matcher: third-party and domain modifiers", () => {
  const engine = build([
    "||cdn.com^$third-party",
    "||first.com^$domain=allowed.example",
  ]);
  assert.equal(engine.match({ url: "https://cdn.com/x.js", type: "script", siteHost: "other.com" }).blocked, true);
  assert.equal(engine.match({ url: "https://cdn.com/x.js", type: "script", siteHost: "cdn.com" }).blocked, false);
  assert.equal(engine.match({ url: "https://first.com/x", type: "script", siteHost: "allowed.example" }).blocked, true);
  assert.equal(engine.match({ url: "https://first.com/x", type: "script", siteHost: "other.example" }).blocked, false);
});

test("matcher: wildcard domains (yandex.*)", () => {
  const engine = build(["yandex.*##dummy", "||ads.yandex.*^"]);
  assert.equal(engine.match({ url: "https://ads.yandex.ru/x", type: "script", siteHost: "yandex.ru" }).blocked, true);
  assert.equal(engine.match({ url: "https://ads.yandex.com/x", type: "script", siteHost: "yandex.com" }).blocked, true);
  assert.equal(engine.match({ url: "https://ads.yandexevil.com/x", type: "script", siteHost: "x.com" }).blocked, false);
});

test("matcher: redirect token surfaces in result", () => {
  const engine = build(["||doubleclick.net^$script,redirect=noopjs"]);
  const result = engine.match({ url: "https://doubleclick.net/x.js", type: "script", siteHost: "site.com" });
  assert.equal(result.blocked, true);
  assert.equal(result.redirect, "noopjs");
});

test("matcher: removeparam/cookie never block", () => {
  const engine = build(["$removeparam=utm_", "||x.com^$cookie=sid"]);
  const rp = engine.match({ url: "https://plain.com/page?utm_source=a", type: "sub_frame", siteHost: "plain.com" });
  assert.equal(rp.blocked, false);
  assert.deepEqual(rp.removeparams, ["utm_"]);
  const r2 = engine.match({ url: "https://x.com/y", type: "script", siteHost: "site.com" });
  assert.equal(r2.blocked, false);
  assert.deepEqual(r2.cookies, ["sid"]);
});

test("matcher: $document exception allowlists the page", () => {
  const engine = build(["||ads.com^", "@@||site.com^$document"]);
  const result = engine.match({ url: "https://site.com/page", type: "main_frame", siteHost: "site.com" });
  assert.equal(result.allowed, true);
});

test("matcher: user allowlist", () => {
  const engine = build(["||ads.com^"], { allowlist: ["friend.com"] });
  assert.equal(engine.match({ url: "https://ads.com/x", type: "script", siteHost: "friend.com" }).blocked, false);
});

test("matcher: popup rules", () => {
  const engine = build(["||popupads.net^$popup"]);
  assert.equal(engine.matchPopup({ url: "https://popupads.net/x", siteHost: "opener.com" }).blocked, true);
  assert.equal(engine.matchPopup({ url: "https://normal.com/x", siteHost: "opener.com" }).blocked, false);
});

test("matcher: badfilter disables the base rule", () => {
  const engine = build(["||ads.com^", "||ads.com^$badfilter"]);
  assert.equal(engine.match({ url: "https://ads.com/x", type: "script", siteHost: "site.com" }).blocked, false);
});

test("matcher: cosmetic exception flags", () => {
  const engine = build(["@@||example.com^$generichide", "@@||elemhide.com^$elemhide"]);
  assert.equal(engine.cosmeticExceptions("example.com").generichide, true);
  assert.equal(engine.cosmeticExceptions("elemhide.com").elemhide, true);
  assert.equal(engine.cosmeticExceptions("sub.example.com").generichide, true);
  assert.equal(engine.cosmeticExceptions("other.com").generichide, false);
});

test("matcher: method and header modifiers", () => {
  const engine = build(["||api.com^$method=POST", "||hdr.com^$header=x-secret=1"]);
  assert.equal(engine.match({ url: "https://api.com/x", type: "xmlhttprequest", siteHost: "s.com", method: "POST" }).blocked, true);
  assert.equal(engine.match({ url: "https://api.com/x", type: "xmlhttprequest", siteHost: "s.com", method: "GET" }).blocked, false);
  assert.equal(
    engine.match({ url: "https://hdr.com/x", type: "xmlhttprequest", siteHost: "s.com", requestHeaders: { "X-Secret": "1" } }).blocked,
    true,
  );
});

test("helpers: isThirdParty and hostChain", () => {
  assert.equal(isThirdParty("a.com", "a.com"), false);
  assert.equal(isThirdParty("sub.a.com", "a.com"), false);
  assert.equal(isThirdParty("b.com", "a.com"), true);
  assert.deepEqual(hostChain("x.sub.example.com"), ["x.sub.example.com", "sub.example.com", "example.com"]);
});

/* ---------------------------------------------------------------- cosmetic */

function buildCosmetic(lines) {
  const parsed = parseFilterList(lines.join("\n"), { trusted: true });
  return createCosmeticEngine(parsed);
}

test("cosmetic: specific vs generic with exceptions", () => {
  const engine = buildCosmetic([
    "##.generic-ad",
    "example.com##.site-ad",
    "example.com#@#.site-ad",
    "other.com##div:has-text(Sponsored)",
    "example.com##.styled:style(color: red)",
  ]);
  const payload = engine.compile("example.com");
  assert.ok(!payload.hideCSS.includes(".generic-ad") || payload.hideCSS.includes(".site-ad") === false);
  // exception cancelled the specific selector
  assert.ok(!payload.hideCSS.includes(".site-ad"));
  // generic applied on a clean host
  const generic = engine.compile("fresh.com");
  assert.ok(generic.hideCSS.includes(".generic-ad"));
  // extended rule lands in the extended bucket
  const extended = engine.compile("other.com");
  assert.equal(extended.extended.length, 1);
  // style rules carry their declaration
  const styled = engine.compile("example.com");
  assert.ok(styled.hideCSS.includes(".styled{color: red"));
});

test("cosmetic: generichide flag suppresses generic rules", () => {
  const engine = buildCosmetic(["##.generic-ad", "example.com##.site-ad"]);
  const payload = engine.compile("example.com", { generichide: true });
  assert.ok(!payload.hideCSS.includes(".generic-ad"));
  assert.ok(payload.hideCSS.includes(".site-ad"));
});

test("cosmetic: scriptlets with exception and jsinject flag", () => {
  const engine = buildCosmetic([
    "example.com#%#//scriptlet('set-constant', 'a', '1')",
    "blocked.com#%#//scriptlet('set-constant', 'b', '2')",
    "example.com#@%#//scriptlet('set-constant', 'a', '1')",
  ]);
  const payload = engine.compile("example.com");
  assert.equal(payload.scriptlets.length, 0);
  const payload2 = engine.compile("blocked.com");
  assert.equal(payload2.scriptlets.length, 1);
  const payload3 = engine.compile("blocked.com", { jsinject: true });
  assert.equal(payload3.scriptlets.length, 0);
});

test("cosmetic: css inject + extended inject", () => {
  const engine = buildCosmetic([
    "example.com#$#body { background: none }",
    "example.com#$?#div.ad { height: 0 !important; }",
    "example.com#@$#body { background: none }",
  ]);
  const payload = engine.compile("example.com");
  assert.equal(payload.cssInject.length, 0); // cancelled by exception
  assert.equal(payload.cssInjectExt.length, 1);
  assert.equal(payload.cssInjectExt[0].decls, "height: 0 !important;");
});

/* -------------------------------------------------------------- htmlfilter */

test("htmlfilter: $replace", () => {
  const { body, changed } = applyReplacements("hello world ad", [{ regex: /ad/g, replacement: "" }]);
  assert.ok(changed);
  assert.equal(body.trim(), "hello world");
});

test("htmlfilter: $$ element removal", () => {
  const rules = [{ tag: "script", attrs: [{ name: "src", matcher: { op: "*", value: "ad" } }], content: null, wildcard: null, maxLength: 0 }];
  const html = '<html><body><script src="/ads/x.js">bad()</script><script src="/ok.js">fine()</script></body></html>';
  const { html: out, changed } = applyHtmlFilters(html, rules);
  assert.ok(changed);
  assert.ok(out.includes("/ok.js"));
  assert.ok(!out.includes("bad()"));
});

test("htmlfilter: tag-content matching", () => {
  const rules = [{ tag: "div", attrs: [], content: "Sponsored", wildcard: null, maxLength: 0 }];
  const html = "<div>Good</div><div>Sponsored by X</div>";
  const { html: out } = applyHtmlFilters(html, rules);
  assert.ok(out.includes("Good"));
  assert.ok(!out.includes("Sponsored"));
});
