import test from "node:test";
import assert from "node:assert/strict";

import {
  ErrorKind,
  SourceError,
  HealthMonitor,
  retryWithBackoff,
  redactSensitive,
  createResilienceContext,
} from "../apps/j-social/src/modules/resilience.js";
import {
  DEFAULT_INVIDIOUS_INSTANCES,
  addInvidiousInstance,
  removeInvidiousInstance,
  setDefaultInvidiousInstance,
  reorderInvidiousInstance,
  detectAccessChallenge,
  requestWithInvidiousFailover,
  parseInvidiousVideoPayload,
} from "../apps/j-social/src/modules/invidious.js";
import {
  EphemeralCookieJar,
  sanitizeHeaders,
  buildIsolatedFetchOptions,
  getPrivatePlaybackConfig,
} from "../apps/j-social/src/modules/privacy.js";
import { defaultRegistry } from "../apps/j-social/src/modules/adapters/registry.js";
import {
  classifySearchInput,
  deduplicateSearchResults,
  sortSearchResults,
  filterSearchResults,
  runUnifiedSearch,
} from "../apps/j-social/src/modules/search.js";
import {
  interleaveBySource,
  buildCrossPlatformRecommendations,
} from "../apps/j-social/src/modules/recommend.js";
import {
  buildBypassUrl,
  shouldInterceptVideoLink,
} from "../apps/j-social/src/modules/links.js";
import {
  ensureStoreState,
  createUserProfile,
  switchUserProfile,
  toggleFavorite,
  createPlaylist,
  renamePlaylist,
  addVideoToPlaylist,
  removeVideoFromPlaylist,
  reorderPlaylistItems,
  getPlaylistsWithMeta,
  recordPlaybackProgress,
  deleteHistoryItem,
  clearHistory,
  getHistoryItems,
  getResumePosition,
  listLibraryItemsForUser,
} from "../apps/j-social/src/modules/userStore.js";

function mockResponse({ status = 200, headers = { "content-type": "application/json" }, body = "{}" } = {}) {
  const hdrMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (k) => hdrMap.get(String(k).toLowerCase()) || null,
      forEach: (cb) => hdrMap.forEach((v, k) => cb(v, k)),
    },
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    json: async () => (typeof body === "string" ? JSON.parse(body) : body),
  };
}

test("Resilience: retries transient failures with backoff, halts on permanent errors & loop guard, redacts secrets", async () => {
  let calls = 0;
  const { value, attempts } = await retryWithBackoff(
    async () => {
      calls++;
      if (calls < 3) {
        const e = new Error("Upstream 503");
        e.status = 503;
        throw new SourceError("Rate limit retry", { kind: ErrorKind.TRANSIENT, status: 503, retryable: true });
      }
      return "ok";
    },
    { maxRetries: 3, retryDelayMs: 50, maxTotalAttempts: 5 },
  );
  assert.equal(value, "ok");
  assert.equal(attempts, 3);

  // Permanent error (404 / CHALLENGE) stops immediately after 1 attempt
  let permCalls = 0;
  await assert.rejects(
    () =>
      retryWithBackoff(
        async () => {
          permCalls++;
          throw new SourceError("Blocked gate", { kind: ErrorKind.CHALLENGE, status: 403, retryable: false });
        },
        { maxRetries: 4, retryDelayMs: 50 },
      ),
    (err) => err.kind === ErrorKind.CHALLENGE,
  );
  assert.equal(permCalls, 1);

  // Hard cap prevents infinite retry loops
  let capCalls = 0;
  await assert.rejects(() =>
    retryWithBackoff(
      async () => {
        capCalls++;
        throw new SourceError("Retryable net err", { kind: ErrorKind.NETWORK, retryable: true });
      },
      { maxRetries: 99, maxTotalAttempts: 3, retryDelayMs: 50 },
    ),
  );
  assert.equal(capCalls, 3);

  // Sensitive token/cookie redaction
  const clean = redactSensitive("https://example.com/v?token=secret999&sig=abc Cookie: session=xyz Bearer tok123");
  assert.equal(clean.includes("secret999"), false);
  assert.equal(clean.includes("xyz"), false);
  assert.equal(clean.includes("tok123"), false);
  assert.match(clean, /\[REDACTED\]/);

  // HealthMonitor cooldown -> expiry recovery -> healthy reset
  const hm = new HealthMonitor({ cooldownMs: 5000, maxFailureCount: 2 });
  const t0 = 1_000_000;
  hm.recordFailure("aparat", new Error("net"), 120, t0);
  assert.equal(hm.get("aparat", t0).status, "degraded");
  assert.equal(hm.isInCooldown("aparat", t0), false);
  hm.recordFailure("aparat", new Error("net"), 120, t0 + 100);
  assert.equal(hm.get("aparat", t0 + 100).status, "unhealthy");
  assert.equal(hm.isInCooldown("aparat", t0 + 200), true);
  assert.equal(hm.isInCooldown("aparat", t0 + 6000), false);
  assert.equal(hm.get("aparat", t0 + 6000).status, "degraded");
  hm.recordSuccess("aparat", 85, t0 + 6100);
  assert.equal(hm.get("aparat", t0 + 6100).status, "healthy");
});

test("Invidious & Challenge Detection: detects Anubis/Go-Away/Ansible/Cloudflare/Cookie challenges safely without eval and fails over cleanly", async () => {
  const anubis = detectAccessChallenge({
    status: 200,
    contentType: "text/html",
    body: "<!doctype html><html><script>const msg='Making sure you\\'re not a bot';</script><div>techaro.lol/anubis</div></html>",
  });
  assert.equal(anubis.detected, true);
  assert.equal(anubis.challengeType, "anubis");

  const goAway = detectAccessChallenge({ status: 403, contentType: "text/html", body: "<html>__go_away_challenge</html>" });
  assert.equal(goAway.detected, true);
  assert.equal(goAway.challengeType, "go-away");

  const ansible = detectAccessChallenge({ status: 200, contentType: "text/html", body: "<html>Ansible Anti-Bot Gate ansible-challenge</html>" });
  assert.equal(ansible.detected, true);
  assert.equal(ansible.challengeType, "ansible");

  const cf = detectAccessChallenge({
    status: 503,
    headers: { "cf-mitigated": "challenge", "content-type": "text/html" },
    body: "<html>Just a moment... cf-challenge</html>",
  });
  assert.equal(cf.detected, true);
  assert.equal(cf.challengeType, "cloudflare");

  // Failover across instances: instance 1 returns Anubis HTML challenge, instance 2 returns real JSON
  const hm = new HealthMonitor({ cooldownMs: 60_000, maxFailureCount: 2 });
  const mockFetch = async (url) => {
    if (url.startsWith("https://inst-bad.example")) {
      return mockResponse({
        status: 200,
        headers: { "content-type": "text/html" },
        body: "<!doctype html><div>anubis_challenge Making sure you're not a bot</div>",
      });
    }
    return mockResponse({
      status: 200,
      headers: { "content-type": "application/json" },
      body: {
        videoId: "dQw4w9WgXcQ",
        title: "Failover Success Video",
        author: "Channel X",
        lengthSeconds: 212,
        formatStreams: [
          { url: "https://cdn.example/720.mp4", type: "video/mp4", qualityLabel: "720p", container: "mp4" },
        ],
        captions: [{ url: "/api/v1/captions/1?label=English", label: "English", languageCode: "en" }],
        recommendedVideos: [{ videoId: "abc1234567", title: "Next Clip", author: "Creator Y", lengthSeconds: 90 }],
      },
    });
  };

  const instances = [
    { url: "https://inst-bad.example", label: "Bad Gate", isDefault: true, priority: 1, enabled: true },
    { url: "https://inst-good.example", label: "Good Node", isDefault: false, priority: 2, enabled: true },
  ];
  const res = await requestWithInvidiousFailover("/api/v1/videos/dQw4w9WgXcQ", {
    fetchImpl: mockFetch,
    healthMonitor: hm,
    invidiousInstances: instances,
    maxRetries: 0,
    retryDelayMs: 50,
  });
  assert.equal(res.instanceUrl, "https://inst-good.example");
  assert.equal(hm.get("invidious:https://inst-bad.example").status, "unhealthy");

  const parsed = parseInvidiousVideoPayload(res.data, res.instanceUrl);
  assert.equal(parsed.title, "Failover Success Video");
  assert.equal(parsed.streams[0].src, "https://cdn.example/720.mp4");
  assert.equal(parsed.subtitles[0].src, "https://inst-good.example/api/v1/captions/1?label=English");
  assert.ok(parsed.expiresAt > Date.now());

  // CRUD helpers
  let list = addInvidiousInstance(DEFAULT_INVIDIOUS_INSTANCES, "https://custom.inv.org", "Custom", true);
  assert.equal(list[0].url, "https://custom.inv.org");
  assert.equal(list[0].isDefault, true);
  list = setDefaultInvidiousInstance(list, "https://yewtu.be");
  assert.equal(list.find((i) => i.url === "https://yewtu.be")?.isDefault, true);
  list = reorderInvidiousInstance(list, "https://custom.inv.org", 1);
  list = removeInvidiousInstance(list, "https://custom.inv.org");
  assert.equal(list.some((i) => i.url === "https://custom.inv.org"), false);
});

test("Private Playback: defaults ON, omits credentials, strips Cookie/Authorization/Referer, and isolates EphemeralCookieJar", () => {
  const cfg = getPrivatePlaybackConfig({});
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.credentials, "omit");
  assert.match(cfg.noticeEn, /NOT mask your IP/i);

  const sanitized = sanitizeHeaders({
    Cookie: "session=secret",
    Authorization: "Bearer topsecret",
    Referer: "https://private.local/",
    Accept: "application/json",
  }, { privatePlayback: true });
  assert.equal(sanitized.Cookie, undefined);
  assert.equal(sanitized.Authorization, undefined);
  assert.equal(sanitized.Referer, undefined);
  assert.equal(sanitized.Accept, "application/json");

  const jar = new EphemeralCookieJar();
  jar.setFromHeaders("ifilo.net", ["ephemeral_token=abc123; Path=/; HttpOnly"]);
  const opts = buildIsolatedFetchOptions(
    { headers: { Cookie: "browser_user=bob" }, ephemeralJar: jar, targetHost: "ifilo.net" },
    { privatePlayback: true },
  );
  assert.equal(opts.credentials, "omit");
  assert.equal(opts.referrerPolicy, "no-referrer");
  assert.equal(opts.headers.Cookie, "ephemeral_token=abc123");
});

test("All 10 Source Adapters: URL matching, ID extraction, and mocked stream/metadata resolution", async () => {
  const cases = [
    ["youtube", "https://www.youtube.com/watch?v=M7lc1UVf-VE", "M7lc1UVf-VE"],
    ["vimeo", "https://vimeo.com/76979871", "76979871"],
    ["aparat", "https://www.aparat.com/v/AbCd123", "AbCd123"],
    ["namasha", "https://www.namasha.com/v/NmSh9988", "NmSh9988"],
    ["ifilo", "https://ifilo.net/v/Ifl4242", "Ifl4242"],
    ["tamasha", "https://tamasha.com/v/TmSh7711", "TmSh7711"],
    ["jabeh", "https://jabeh.com/v/Jbh5511", "Jbh5511"],
    ["cafevideo", "https://cafevdo.zarebin.ir/v/CfV2026", "CfV2026"],
    ["cafevideo", "https://cafevdo.ir/v/CfV2027", "CfV2027"],
    ["varzesh3video", "https://video.varzesh3.ir/video/412345", "412345"],
    ["direct", "https://files.vidstack.io/sprite-fight/720p.mp4", "720p.mp4"],
  ];

  for (const [expectedId, url, expectedVid] of cases) {
    const adapter = defaultRegistry.matchUrl(url);
    assert.ok(adapter, `Expected adapter for ${url}`);
    assert.equal(adapter.id, expectedId);
    assert.equal(adapter.extractVideoId(url), expectedVid);
  }

  // Test CafeVDO + Jabeh + Varzesh3 HTML resolution with progressive MP4 extraction
  const resCtx = createResilienceContext({ retryMaxRetries: 0, requestTimeoutMs: 2500 });
  const mockHtmlFetch = async (url) =>
    mockResponse({
      status: 200,
      headers: { "content-type": "text/html" },
      body: `<!doctype html><html><head>
        <meta property="og:title" content="Sample Extracted Video for ${url}" />
        <meta property="og:image" content="https://cdn.example/poster.jpg" />
      </head><body>
        <video><source src="https://cdn.example/stream-720p.mp4" type="video/mp4" /></video>
      </body></html>`,
    });

  for (const url of [
    "https://cafevdo.zarebin.ir/v/CfV2026",
    "https://jabeh.com/v/Jbh5511",
    "https://video.varzesh3.ir/video/412345",
  ]) {
    const ad = defaultRegistry.matchUrl(url);
    const plan = await ad.resolveStreams(url, { ...resCtx, fetchImpl: mockHtmlFetch });
    assert.equal(plan.mode, "direct");
    assert.equal(plan.sources[0].src, "https://cdn.example/stream-720p.mp4");
    assert.match(plan.title, /Sample Extracted Video/);
  }
});

test("Unified Search & Recommendations: classifies URL vs query, tolerates partial errors, aborts cleanly, and diversifies recommendations", async () => {
  assert.equal(classifySearchInput("https://jabeh.com/v/xyz123").kind, "url");
  assert.equal(classifySearchInput("https://cafevdo.zarebin.ir/v/abc").adapterId, "cafevideo");
  assert.equal(classifySearchInput("firefox privacy architecture").kind, "query");

  // Fake registry w/ one working source, one failing source, verifying progressive search + error reporting
  const fakeRegistry = {
    getEnabled: () => [
      {
        id: "aparat",
        name: "Aparat",
        searchSupported: true,
        async search(q) {
          return [
            { id: "ap:1", sourceId: "aparat", videoId: "1", title: `${q} Tutorial`, creator: "Ali", durationSec: 320, publishedAt: 200 },
            { id: "ap:1-dup", sourceId: "aparat", videoId: "1", title: `${q} Tutorial`, creator: "Ali", durationSec: 320, publishedAt: 200 },
          ];
        },
      },
      {
        id: "jabeh",
        name: "Jabeh",
        searchSupported: true,
        async search() {
          throw new SourceError("Rate limited", { kind: ErrorKind.RATE_LIMIT, status: 429 });
        },
      },
      {
        id: "varzesh3video",
        name: "Varzesh3 Video",
        searchSupported: true,
        async search(q) {
          return [
            { id: "v3:9", sourceId: "varzesh3video", videoId: "9", title: `${q} Match Highlights`, creator: "Sport", durationSec: 600, publishedAt: 500 },
          ];
        },
      },
    ],
    get: () => null,
  };

  const progressHits = [];
  const res = await runUnifiedSearch({
    query: "Firefox",
    registry: fakeRegistry,
    sortBy: "relevance",
    onProgress: (p) => progressHits.push(p.sourceId),
  });
  assert.equal(res.items.length, 2, "Duplicate videoId within aparat should be deduplicated");
  assert.equal(res.sourceErrors.length, 1);
  assert.equal(res.sourceErrors[0].sourceId, "jabeh");
  assert.ok(progressHits.includes("aparat"));

  const byDur = sortSearchResults(res.items, "duration");
  assert.equal(byDur[0].sourceId, "varzesh3video");
  assert.equal(filterSearchResults(res.items, "aparat").length, 1);

  // AbortController cancels cleanly without throwing
  const ac = new AbortController();
  ac.abort();
  const aborted = await runUnifiedSearch({ query: "Firefox", registry: fakeRegistry, signal: ac.signal });
  assert.equal(aborted.aborted, true);
  assert.equal(aborted.items.length, 0);

  // Cross-platform recommendations interleave multiple sources and filter active video
  const rec = await buildCrossPlatformRecommendations({
    activeItem: { id: "ap:1", sourceId: "aparat", videoId: "1", title: "Firefox Tutorial" },
    library: [
      { id: "ap:1", sourceId: "aparat", videoId: "1", title: "Firefox Tutorial" },
      { id: "ap:2", sourceId: "aparat", videoId: "2", title: "Firefox DevTools" },
      { id: "v3:2", sourceId: "varzesh3video", videoId: "2", title: "Firefox Speed Comparison" },
    ],
    fallbackCatalog: [],
    registry: fakeRegistry,
    enableRemoteSearch: false,
    limit: 5,
  });
  assert.equal(rec.items.some((x) => x.videoId === "1" && x.sourceId === "aparat"), false);
  assert.equal(interleaveBySource(rec.items, 5).length, 2);
});

test("Smart Link Interception & Loop Guard: redirects video links cleanly while respecting bypass, channels, modifiers & downloads", () => {
  const settings = { interceptEnabled: true, interceptDomains: { "vimeo.com": false } };

  const okYt = shouldInterceptVideoLink({ href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", settings });
  assert.equal(okYt.intercept, true);
  assert.equal(okYt.sourceId, "youtube");

  const okCafe = shouldInterceptVideoLink({ href: "https://cafevdo.zarebin.ir/v/TestVid", settings });
  assert.equal(okCafe.intercept, true);
  assert.equal(okCafe.sourceId, "cafevideo");

  // Loop guard bypass
  const bypassUrl = buildBypassUrl("https://www.aparat.com/v/abc123");
  assert.match(bypassUrl, /jsocial_bypass=1/);
  assert.equal(shouldInterceptVideoLink({ href: bypassUrl, settings }).intercept, false);

  // Inside studio must never intercept
  assert.equal(
    shouldInterceptVideoLink({ href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", currentPageUrl: "moz-extension://id/src/studio/index.html", settings }).intercept,
    false,
  );

  // Channel, playlist, download, modifier keys & disabled domain must NOT intercept
  assert.equal(shouldInterceptVideoLink({ href: "https://www.youtube.com/channel/UC123", settings }).intercept, false);
  assert.equal(shouldInterceptVideoLink({ href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", ctrlKey: true, settings }).intercept, false);
  assert.equal(shouldInterceptVideoLink({ href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", hasDownloadAttr: true, settings }).intercept, false);
  assert.equal(shouldInterceptVideoLink({ href: "https://vimeo.com/76979871", settings }).intercept, false);
});

test("Per-User Store: strict profile isolation, multi-playlists with reorder, and genuine-playback-only history & resume", () => {
  const store = ensureStoreState(null, [
    { id: "v1", sourceId: "aparat", videoId: "a1", title: "Video One", sourceUrl: "https://aparat.com/v/a1", durationSec: 200 },
    { id: "v2", sourceId: "jabeh", videoId: "j2", title: "Video Two", sourceUrl: "https://jabeh.com/v/j2", durationSec: 100 },
  ]);

  // User 1 favorites + creates two playlists + adds same video to both + reorders
  toggleFavorite(store, "aparat:a1");
  const plA = createPlaylist(store, "Course A");
  const plB = createPlaylist(store, "Weekend Mix");
  renamePlaylist(store, plA.id, "Frontend Course");
  addVideoToPlaylist(store, plA.id, "aparat:a1");
  addVideoToPlaylist(store, plA.id, "jabeh:j2");
  addVideoToPlaylist(store, plB.id, "aparat:a1");
  reorderPlaylistItems(store, plA.id, "jabeh:j2", 0);

  let metas = getPlaylistsWithMeta(store);
  const fetchedA = metas.find((p) => p.id === plA.id);
  assert.equal(fetchedA.name, "Frontend Course");
  assert.deepEqual(fetchedA.items, ["jabeh:j2", "aparat:a1"]);

  // Remove from plA does NOT delete from plB
  removeVideoFromPlaylist(store, plA.id, "aparat:a1");
  metas = getPlaylistsWithMeta(store);
  assert.deepEqual(metas.find((p) => p.id === plB.id).items, ["aparat:a1"]);

  // History MUST ignore playbackStarted: false
  const blocked = recordPlaybackProgress(store, {
    item: { sourceId: "aparat", videoId: "a1", title: "Video One" },
    positionSec: 15,
    durationSec: 200,
    playbackStarted: false,
  });
  assert.equal(blocked.recorded, false);
  assert.equal(getHistoryItems(store).length, 0);

  // Genuine playback progress records and sets resume position + completion >= 90%
  const recorded = recordPlaybackProgress(store, {
    item: { sourceId: "aparat", videoId: "a1", title: "Video One" },
    positionSec: 45,
    durationSec: 200,
    playbackStarted: true,
  });
  assert.equal(recorded.recorded, true);
  assert.equal(getResumePosition(store, { sourceId: "aparat", videoId: "a1" }), 45);

  const completed = recordPlaybackProgress(store, {
    item: { sourceId: "aparat", videoId: "a1", title: "Video One" },
    positionSec: 185,
    durationSec: 200,
    playbackStarted: true,
  });
  assert.equal(completed.entry.completed, true);

  // Switch to User 2: complete isolation (favorites, custom playlists, history are clean!)
  const user2 = createUserProfile(store, "Guest Reviewer");
  assert.notEqual(user2.id, "user-default");
  assert.equal(listLibraryItemsForUser(store).filter((i) => i.favorite).length, 0);
  assert.equal(getHistoryItems(store).length, 0);
  assert.equal(getPlaylistsWithMeta(store).some((p) => p.name === "Frontend Course"), false);

  // Switch back to Default User and verify history delete + clear works
  switchUserProfile(store, "user-default");
  assert.equal(getHistoryItems(store).length, 1);
  deleteHistoryItem(store, "aparat:a1");
  assert.equal(getHistoryItems(store).length, 0);
  recordPlaybackProgress(store, {
    item: { sourceId: "jabeh", videoId: "j2", title: "Video Two" },
    positionSec: 30,
    durationSec: 100,
    playbackStarted: true,
  });
  clearHistory(store);
  assert.equal(getHistoryItems(store).length, 0);
});
