/**
 * Unit tests for the direct-YouTube adapter (youtube.js) against real
 * captured pages: youtube.com/watch (bot-walled variant), youtube.com
 * results, plus a synthetic OK InnerTube player payload.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { getYouTubeVideo, searchYouTube } from "../apps/j-social/src/background/sources/youtube.js";

const FIX = (n) => readFileSync(join("tests/fixtures", n), "utf8");

/* A synthetic "OK" playerResponse shaped exactly like InnerTube's. */
const PLAYER_OK = {
  playabilityStatus: { status: "OK" },
  videoDetails: {
    videoId: "jNQXAC9IVRw",
    title: "Me at the zoo",
    viewCount: "451134019",
    lengthSeconds: "19",
    author: "jawed",
    channelId: "UCjMZ7GHdshBIwQ9BpHc5f8g",
    shortDescription: "The first video on YouTube.",
    isLiveContent: false,
    keywords: ["zoo"],
  },
  streamingData: {
    formats: [
      { itag: 18, mimeType: "video/mp4; codecs=\"avc1.42001E, mp4a.40.2\"", qualityLabel: "360p", height: 360, url: "https://rr1.example/videoplayback?itag=18" },
    ],
    adaptiveFormats: [
      {
        itag: 137, mimeType: "video/mp4; codecs=\"avc1.640028\"", width: 1920, height: 1080, fps: 30, bitrate: 4045000,
        url: "https://rr2.example/videoplayback?itag=137",
        initRange: { start: "0", end: "741" }, indexRange: { start: "742", end: "1021" },
      },
      {
        itag: 140, mimeType: "audio/mp4; codecs=\"mp4a.40.2\"", bitrate: 130000, audioChannels: 2,
        url: "https://rr3.example/videoplayback?itag=140",
        initRange: { start: "0", end: "531" }, indexRange: { start: "532", end: "913" },
      },
    ],
  },
  captions: {
    playerCaptionsTracklistRenderer: {
      captionTracks: [
        { languageCode: "en", vssId: "a.en", name: { runs: [{ text: "English" }] }, baseUrl: "https://www.youtube.com/api/timedtext?v=jNQXAC9IVRw&lang=en" },
      ],
    },
  },
};

/** fetch stub: serves the captured pages + the synthetic InnerTube payload. */
function makeFetch({ watchHTML = FIX("youtube-watch.html"), searchHTML = FIX("youtube-search.html"), player = PLAYER_OK } = {}) {
  return async (url) => {
    const target = String(url);
    let body = "{}";
    if (target.includes("/watch")) body = watchHTML;
    else if (target.includes("/results")) body = searchHTML;
    if (target.includes("youtubei/v1/player")) {
      return { ok: true, status: 200, text: async () => JSON.stringify(player), json: async () => player };
    }
    if (target.includes("youtubei/v1/next") || target.includes("youtubei/v1/search") || target.includes("youtubei/v1/browse")) {
      return { ok: true, status: 200, text: async () => "{}", json: async () => ({}) };
    }
    return {
      ok: true,
      status: 200,
      text: async () => body,
      json: async () => { throw new Error("json not expected here"); },
    };
  };
}

test("getYouTubeVideo falls back to InnerTube when the HTML page is bot-walled", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = makeFetch();
  try {
    const { data, streams } = await getYouTubeVideo("jNQXAC9IVRw", {});
    assert.equal(data.via, "api");
    assert.equal(data.title, "Me at the zoo");
    assert.equal(data.views, 451134019);
    assert.equal(data.duration, 19);
    assert.equal(data.author.name, "jawed");
    assert.equal(streams.kind, "adaptive-dash");
    assert.equal(streams.progressive.length, 1);
    assert.equal(streams.progressive[0].label, "360p");
    assert.equal(streams.adaptive.length, 2);
    const v1080 = streams.adaptive.find((a) => a.itag === 137);
    assert.equal(v1080.height, 1080);
    assert.deepEqual(v1080.initRange, { start: 0, end: 741 });
    assert.deepEqual(v1080.indexRange, { start: 742, end: 1021 });
    assert.equal(streams.qualities[0].label, "1080p");
    assert.equal(streams.captions.length, 1);
    assert.ok(streams.captions[0].url.endsWith("fmt=vtt"));
  } finally {
    globalThis.fetch = saved;
  }
});

test("getYouTubeVideo surfaces a bot-wall as a challenge error", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = makeFetch({ player: { playabilityStatus: { status: "LOGIN_REQUIRED" } } });
  try {
    await assert.rejects(() => getYouTubeVideo("jNQXAC9IVRw", {}), (err) => err.code === "challenge");
  } finally {
    globalThis.fetch = saved;
  }
});

test("searchYouTube parses the real results page (20 videoRenderer cards)", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = makeFetch();
  try {
    const cards = await searchYouTube("tehran", {});
    assert.ok(cards.length >= 15, `cards=${cards.length}`);
    assert.equal(cards[0].id, "HYOQ7d1EmZI");
    assert.equal(cards[0].views, 62357);
    assert.equal(cards[0].durationText, "19:00");
    assert.ok(cards[0].poster.startsWith("https://i.ytimg.com/vi/"));
    assert.ok(cards[0].title.length > 5);
    assert.ok(cards.every((c) => /^[A-Za-z0-9_-]{11}$/.test(c.id)));
  } finally {
    globalThis.fetch = saved;
  }
});
