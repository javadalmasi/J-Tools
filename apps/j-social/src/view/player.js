/**
 * J Social Player — the extension's own player, built on Shaka Player.
 *
 * The control template is a faithful YouTube clone and always LTR ("چپ‌چین"),
 * even on the RTL Persian pages:
 *   - slim red progress bar with buffered layer, hover knob and a floating
 *     time bubble that follows the pointer while scrubbing,
 *   - left cluster: play, next, volume (expanding slider), current/total time,
 *   - right cluster: CC (when the source ships caption tracks), settings
 *     gear (speed + quality, YouTube's two-section menu), fullscreen,
 *   - big red-tinted center play button while paused, red spinner while
 *     buffering, controls auto-hide after 3s of idle while playing,
 *   - single click pauses, double click toggles fullscreen (YouTube's
 *     desktop behaviour), keyboard shortcuts space/k j/l/arrows/m/f/c.
 *
 * Streams are tried hls → client-built DASH manifest (from the source's
 * adaptive format list — real quality switching like YouTube) → progressive
 * MP4, and the engine swaps options automatically when one errors out; the
 * caller may hot-swap a whole new streams payload via replaceStreams().
 */
import { t, el, i18n, toast } from "./view.js";

const SPEEDS = [2, 1.5, 1.25, 1, 0.75, 0.5];

export function createPlayer({ container, streams, video, autoplay = false, startTime = 0, nextHref = "", onProgress, onBackendSwitch, onExhausted }) {
  let engine = null; // shaka.Player — never named `shaka` (it would shadow the global)
  let videoEl = null;
  let ui = null;
  let destroyed = false;
  let currentOption = null;
  let menuOpen = false;
  let idleTimer = 0;
  let scrubbing = false;
  let switching = false; // true while the caller fetches the next backend
  let ccOn = false;
  let ccTrackURL = "";
  let manifestBlobURL = "";

  /* Order of things to try: hls, client DASH (adaptive), progressive (best first). */
  function options() {
    const list = [];
    if (streams?.hls) list.push({ kind: "hls", url: streams.hls, label: "HLS" });
    if (Array.isArray(streams?.adaptive) && streams.adaptive.length && streams.adaptive.some((a) => a.initRange && a.indexRange)) {
      list.push({ kind: "adaptive", url: "", label: "DASH" });
    }
    for (const p of streams?.progressive || []) {
      if (p?.url) list.push({ kind: "progressive", url: p.url, label: p.label || "MP4" });
    }
    return list;
  }

  async function install() {
    videoEl = el("video", {
      class: "vp-video",
      playsinline: "",
      preload: "metadata",
      poster: video?.poster || undefined,
      crossorigin: "anonymous",
    });
    const overlay = el("div", { class: "vp-player-ui", dir: "ltr" }); // چپ‌چین — always LTR like YouTube
    container.replaceChildren(videoEl, overlay);
    ui = buildUI(overlay);
    bindEvents();

    const list = options();
    for (const option of list) {
      try {
        await load(option);
        paintPlayback(); // initial paint: paused → big center play button visible (YouTube behaviour)
        paintMute();
        return true;
      } catch (err) {
        if (destroyed) return false;
        console.warn("[jsocial] stream failed:", option.kind, option.url, err?.message || err);
        if (onBackendSwitch) onBackendSwitch({ from: option, reason: String(err?.message || err).slice(0, 80) });
      }
    }
    return false;
  }

  async function load(option) {
    currentOption = option;
    if (option.kind === "progressive") {
      await destroyEngine();
      videoEl.src = option.url;
      applyStartTime();
      if (autoplay) {
        try { await videoEl.play(); } catch { /* needs gesture */ }
      }
      paintQuality();
      return true;
    }
    // DASH (client-built manifest) / HLS via Shaka
    await ensureEngine();
    if (destroyed) return false;
    if (engine) {
      try { await engine.unload(); } catch { /* noop */ }
    } else {
      engine = new shaka.Player(videoEl); // the UMD global from shaka-player.compiled.js
      engine.configure({
        streaming: {
          retryParameters: { timeout: 8000, maxAttempts: 2, baseRetryDelayMs: 500 },
        },
        manifest: {
          retryParameters: { timeout: 8000, maxAttempts: 2, baseRetryDelayMs: 500 },
        },
      });
      engine.addEventListener("error", onShakaError);
    }
    const url = option.kind === "adaptive" ? await buildManifestURL() : option.url;
    if (!url) throw new Error("no adaptive manifest could be built");
    await engine.load(url, startTime > 0 ? startTime : undefined);
    if (autoplay) {
      try { await videoEl.play(); } catch { /* needs gesture */ }
    }
    paintQuality();
    return true;
  }

  /** Client-built DASH manifest over the source's adaptive format list. */
  async function buildManifestURL() {
    const adaptive = (streams?.adaptive || []).filter((a) => a.url && a.initRange && a.indexRange);
    if (!adaptive.length) return "";
    const duration = Math.max(1, Number(video?.duration) || 0);
    const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const rep = (a) => [
      `      <Representation id="${a.itag}" bandwidth="${a.bitrate || 1000000}" codecs="${esc(a.codecs)}"${a.width ? ` width="${a.width}"` : ""}${a.height ? ` height="${a.height}"` : ""}${a.fps ? ` frameRate="${a.fps}"` : ""}>`,
      `        <BaseURL>${esc(a.url)}</BaseURL>`,
      `        <SegmentBase timescale="1000" indexRange="${a.indexRange.start}-${a.indexRange.end}">`,
      `          <Initialization range="${a.initRange.start}-${a.initRange.end}"/>`,
      `        </SegmentBase>`,
      `      </Representation>`,
    ].join("\n");
    const videoReps = adaptive.filter((a) => a.height && !a.audioChannels).sort((a, b) => (b.height || 0) - (a.height || 0));
    const audioReps = adaptive.filter((a) => !a.height || a.audioChannels || /^audio\//.test(a.mime || ""));
    const parts = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" type="static" mediaPresentationDuration="PT${duration}S">`,
      `  <Period id="1">`,
    ];
    if (videoReps.length) {
      parts.push(
        `    <AdaptationSet id="0" contentType="video" mimeType="video/mp4" segmentAlignment="true" startWithSAP="1">`,
        ...videoReps.map(rep),
        `    </AdaptationSet>`,
      );
    }
    if (audioReps.length) {
      parts.push(
        `    <AdaptationSet id="1" contentType="audio" mimeType="audio/mp4" segmentAlignment="true" startWithSAP="1">`,
        ...audioReps.map(rep),
        `    </AdaptationSet>`,
      );
    }
    parts.push(`  </Period>`, `</MPD>`, "");
    const blob = new Blob([parts.join("\n")], { type: "application/dash+xml" });
    manifestBlobURL = URL.createObjectURL(blob);
    return manifestBlobURL;
  }

  async function destroyEngine() {
    if (manifestBlobURL) {
      try { URL.revokeObjectURL(manifestBlobURL); } catch { /* noop */ }
      manifestBlobURL = "";
    }
    if (engine) {
      try { await engine.destroy(); } catch { /* noop */ }
      engine = null;
    }
  }

  async function ensureEngine() {
    if (destroyed) return;
    if (typeof shaka === "undefined") {
      throw new Error("shaka-player not loaded");
    }
    if (!shaka.Player.isBrowserSupported()) {
      throw new Error("browser cannot play this stream");
    }
  }

  function onShakaError(event) {
    const detail = event?.detail;
    if (detail?.severity === "CRITICAL") failover();
  }

  /* Every option of this backend failed — ask for the next one. */
  async function failover() {
    if (destroyed || switching) return false;
    const list = options();
    const idx = list.findIndex((o) => o.url === currentOption?.url && o.kind === currentOption?.kind);
    for (const option of list.slice(idx + 1)) {
      try {
        await load(option);
        toast(t("player.switched", { kind: option.label }), "success");
        return true;
      } catch {
        /* keep walking */
      }
    }
    if (onExhausted) {
      switching = true;
      paintSwitching();
      let ok = false;
      try {
        ok = Boolean(await onExhausted());
      } catch {
        ok = false;
      }
      switching = false;
      if (ok) return true; // caller will replaceStreams()
    }
    paintError();
    return false;
  }

  function applyStartTime() {
    if (startTime > 0 && videoEl) {
      const once = () => {
        try { videoEl.currentTime = startTime; } catch { /* noop */ }
        videoEl.removeEventListener("loadedmetadata", once);
      };
      if (videoEl.readyState >= 1) once();
      else videoEl.addEventListener("loadedmetadata", once);
    }
  }

  /** Hot-swap to another backend's streams (keeps the position). */
  async function replaceStreams(next) {
    streams = next;
    switching = false;
    const at = Number.isFinite(videoEl?.currentTime) && videoEl.currentTime > 1 ? videoEl.currentTime : startTime;
    const wasPaused = videoEl?.paused !== false;
    for (const option of options()) {
      try {
        await load(option);
        if (at > 0) {
          const seek = () => {
            try { videoEl.currentTime = at; } catch { /* noop */ }
            videoEl.removeEventListener("loadedmetadata", seek);
          };
          if (videoEl.readyState >= 1) seek();
          else videoEl.addEventListener("loadedmetadata", seek);
        }
        if (!wasPaused) videoEl.play().catch(() => {});
        return true;
      } catch (err) {
        if (destroyed) return false;
        console.warn("[jsocial] stream failed:", option.kind, option.url, err?.message || err);
        if (onBackendSwitch) onBackendSwitch({ from: option, reason: String(err?.message || err).slice(0, 80) });
      }
    }
    paintError();
    return false;
  }

  /* ------------------------------------------------------------------- UI */

  /** Inline SVG icon (YouTube-style outline set) — DOMParser, no innerHTML. */
  function svgIco(paths, extraClass = "") {
    const doc = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="vp-ico-svg ${extraClass}" aria-hidden="true">${paths}</svg>`,
      "image/svg+xml",
    );
    return doc.documentElement;
  }

  const ICO = {
    play: '<path fill="currentColor" d="M8 5.14v13.72c0 .41.45.66.8.44l11.1-6.86a.52.52 0 0 0 0-.88L8.8 4.7a.52.52 0 0 0-.8.44z"/>',
    pause: '<path fill="currentColor" d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/>',
    next: '<path fill="currentColor" d="M6 5.14v13.72c0 .41.45.66.8.44l11.1-6.86a.52.52 0 0 0 0-.88L6.8 4.7a.52.52 0 0 0-.8.44z" transform="scale(-1,1) translate(-24,0)"/><rect fill="currentColor" x="4" y="5" width="2" height="14"/>',
    volBase: '<path fill="currentColor" d="M4 9.5v5h3.2L12 19V5L7.2 9.5H4z"/>',
    volWaves: '<path fill="currentColor" d="M15.5 8.2a4.8 4.8 0 0 1 0 7.6l1.2 1.6a6.8 6.8 0 0 0 0-10.8l-1.2 1.6z"/>',
    volX: '<path fill="currentColor" d="M16.2 9.4 14.8 10.8M14.8 13.2l1.4 1.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    gear: '<path fill="currentColor" d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"/>',
    fs: '<path fill="currentColor" d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>',
    cc: '<path fill="currentColor" d="M3 5h18a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm8.6 4.2a3.3 3.3 0 1 0 0 5.6l.8 1.4a5 5 0 1 1 0-8.4l-.8 1.4zm7 0a3.3 3.3 0 1 0 0 5.6l.8 1.4a5 5 0 1 1 0-8.4l-.8 1.4z" fill-rule="evenodd"/>',
  };

  function buildUI(overlay) {
    /* --- YouTube-like progress bar (slim, red, buffered, hover knob + bubble) --- */
    const bubble = el("div", { class: "vp-bubble" }, "0:00");
    const barHit = el("div", { class: "vp-bar-hit" });
    const bar = el("div", { class: "vp-bar" },
      el("div", { class: "vp-bar-buf" }),
      el("div", { class: "vp-bar-fill" }),
      el("div", { class: "vp-bar-knob" }),
    );
    barHit.append(bar, bubble);

    /* --- left cluster: play · next · volume · time --- */
    const playBtn = el("button", { class: "vp-pb", type: "button", title: t("player.play"), "aria-label": t("player.play") },
      svgIco(ICO.play, "vp-ico-play"),
      svgIco(ICO.pause, "vp-ico-pause"),
    );
    const nextBtn = nextHref
      ? el("a", { class: "vp-ctl", href: nextHref, title: t("player.next"), "aria-label": t("player.next") }, svgIco(ICO.next))
      : null;
    const muteBtn = el("button", { class: "vp-ctl", type: "button", title: t("player.mute"), "aria-label": t("player.mute") },
      el("span", { class: "vp-ico-vol", "aria-hidden": "true" },
        svgIco(ICO.volBase),
        svgIco(ICO.volWaves, "vp-ico-vol-waves"),
        svgIco(ICO.volX, "vp-ico-vol-x"),
      ),
    );
    const vol = el("input", { class: "vp-vol", type: "range", min: "0", max: "1", step: "0.05", value: "1", title: t("player.volume"), "aria-label": t("player.volume") });
    const time = el("span", { class: "vp-time" }, "0:00 / 0:00");

    /* --- right cluster: CC · settings gear · fullscreen --- */
    const captions = streams?.captions || [];
    const ccBtn = captions.length
      ? el("button", { class: "vp-ctl vp-cc", type: "button", title: t("player.cc"), "aria-label": t("player.cc"), "aria-pressed": "false" }, svgIco(ICO.cc))
      : null;
    if (captions.length) ccTrackURL = captions[0].url;
    const gearBtn = el("button", { class: "vp-ctl", type: "button", title: t("player.settings"), "aria-label": t("player.settings") },
      svgIco(ICO.gear),
    );
    const fsBtn = el("button", { class: "vp-ctl", type: "button", title: t("player.fullscreen"), "aria-label": t("player.fullscreen") },
      svgIco(ICO.fs),
    );

    const menu = el("div", { class: "vp-menu", role: "menu" });
    const spinner = el("div", { class: "vp-spinner", "aria-hidden": "true" });
    const bigPlay = el("button", { class: "vp-big-play", type: "button", "aria-label": t("player.play") },
      svgIco(ICO.play, "big"),
    );
    const errorBox = el("div", { class: "vp-player-error" });
    const note = el("div", { class: "vp-player-note" });

    const row = el("div", { class: "vp-controls" },
      barHit,
      el("div", { class: "vp-buttons" },
        playBtn,
        nextBtn,
        el("span", { class: "vp-vol-wrap" }, muteBtn, vol),
        time,
        el("span", { class: "vp-grow" }),
        ccBtn,
        gearBtn,
        fsBtn,
      ),
    );
    overlay.append(note, errorBox, spinner, bigPlay, menu, row);

    /* ------------------------------------------------------------- events */
    playBtn.addEventListener("click", togglePlay);
    bigPlay.addEventListener("click", togglePlay);

    /* click = pause, double click = fullscreen (YouTube desktop behaviour) */
    let clickTimer = 0;
    const surfaceClick = () => {
      if (clickTimer) return;
      clickTimer = setTimeout(() => {
        clickTimer = 0;
        togglePlay();
      }, 220);
    };
    const surfaceDbl = () => {
      clearTimeout(clickTimer);
      clickTimer = 0;
      toggleFullscreen();
    };
    videoEl?.addEventListener("click", surfaceClick);
    videoEl?.addEventListener("dblclick", surfaceDbl);

    muteBtn.addEventListener("click", () => {
      videoEl.muted = !videoEl.muted;
      vol.value = videoEl.muted ? "0" : String(videoEl.volume || 1);
      paintMute();
    });
    vol.addEventListener("input", () => {
      if (videoEl) {
        videoEl.volume = Number(vol.value);
        videoEl.muted = Number(vol.value) === 0;
        paintMute();
      }
    });

    fsBtn.addEventListener("click", toggleFullscreen);
    ccBtn?.addEventListener("click", () => toggleCC());

    gearBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      setMenuOpen(!menuOpen);
      paintMenu();
    });
    document.addEventListener("click", () => setMenuOpen(false));

    /* progress bar scrubbing + hover time bubble */
    barHit.addEventListener("pointerdown", (event) => {
      if (!videoEl || !Number.isFinite(videoEl.duration)) return;
      scrubbing = true;
      barHit.setPointerCapture(event.pointerId);
      seekTo(clientXToRatio(event, barHit));
    });
    barHit.addEventListener("pointermove", (event) => {
      paintBar();
      const ratio = clientXToRatio(event, barHit);
      paintBubble(event, ratio);
      if (scrubbing && videoEl && Number.isFinite(videoEl.duration)) seekTo(ratio, true);
    });
    const endScrub = (event) => {
      if (!scrubbing) return;
      scrubbing = false;
      bubble.classList.remove("shown");
      try { barHit.releasePointerCapture(event.pointerId); } catch { /* noop */ }
    };
    barHit.addEventListener("pointerup", endScrub);
    barHit.addEventListener("pointercancel", endScrub);
    barHit.addEventListener("pointerleave", () => {
      if (!scrubbing) {
        paintBar();
        bubble.classList.remove("shown");
      }
    });

    /* idle auto-hide (YouTube behaviour) */
    const wake = () => pokeIdle();
    container.addEventListener("pointermove", wake);
    container.addEventListener("pointerdown", wake);
    container.addEventListener("keydown", wake);

    return {
      bar, barHit, playBtn, bigPlay, gearBtn, fsBtn, muteBtn, vol, time, ccBtn, nextBtn,
      menu, spinner, errorBox, note, bubble, barFill: bar.querySelector(".vp-bar-fill"),
      barBuf: bar.querySelector(".vp-bar-buf"), barKnob: bar.querySelector(".vp-bar-knob"),
    };
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await container.requestFullscreen();
    } catch { /* noop */ }
  }

  /* ------------------------------------------------------------------- CC */

  async function toggleCC() {
    if (!ccTrackURL) return;
    ccOn = !ccOn;
    ui.ccBtn.classList.toggle("on", ccOn);
    ui.ccBtn.setAttribute("aria-pressed", String(ccOn));
    if (!ccOn) {
      for (const track of videoEl.textTracks || []) track.mode = "disabled";
      return;
    }
    let trackEl = videoEl.querySelector("track");
    if (!trackEl) {
      // fetch the WebVTT through the extension (host permissions) → blob URL,
      // because a cross-origin <track> would be CORS-blocked.
      try {
        const res = await fetch(ccTrackURL, { credentials: "include" });
        const text = await res.text();
        if (!/^WEBVTT/m.test(text)) throw new Error("not vtt");
        const url = URL.createObjectURL(new Blob([text], { type: "text/vtt" }));
        trackEl = el("track", { kind: "subtitles", srclang: "en", label: t("player.cc"), src: url, default: "" });
        videoEl.append(trackEl);
      } catch {
        ccOn = false;
        ui.ccBtn.classList.remove("on");
        toast(t("player.ccFailed"), "error");
        return;
      }
    }
    for (const track of videoEl.textTracks || []) track.mode = "showing";
  }

  function setMenuOpen(open) {
    menuOpen = open;
    ui?.menu.classList.toggle("open", open);
    // recount the idle countdown from now — while the menu is up the
    // controls stay visible; once it closes a fresh 3s timer starts.
    pokeIdle(0);
  }

  function clientXToRatio(event, node) {
    const rect = node.getBoundingClientRect();
    const x = Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
    return rect.width ? x / rect.width : 0;
  }

  function seekTo(ratio, previewOnly = false) {
    if (!videoEl || !Number.isFinite(videoEl.duration) || videoEl.duration <= 0) return;
    const target = Math.min(Math.max(ratio, 0), 1) * videoEl.duration;
    if (!previewOnly) {
      try { videoEl.currentTime = target; } catch { /* noop */ }
    }
    paintBar(target / videoEl.duration);
    ui.time.textContent = `${fmt(target)} / ${fmt(videoEl.duration)}`;
  }

  function togglePlay() {
    if (!videoEl) return;
    if (videoEl.paused) videoEl.play().catch(() => {});
    else videoEl.pause();
  }

  /* -------------------------------------------------------- paint helpers */

  function paintBar(forcedRatio = null) {
    if (!ui || !videoEl) return;
    const dur = videoEl.duration;
    if (!Number.isFinite(dur) || dur <= 0) return;
    const ratio = scrubbing && forcedRatio !== null ? forcedRatio : videoEl.currentTime / dur;
    ui.barFill.style.width = `${(ratio * 100).toFixed(2)}%`;
    ui.barKnob.style.insetInlineStart = `calc(${(ratio * 100).toFixed(2)}% - 6.5px)`;
    // buffered: the range that covers the playhead
    let bufEnd = videoEl.currentTime;
    for (let i = 0; i < videoEl.buffered.length; i++) {
      if (videoEl.buffered.start(i) <= videoEl.currentTime && videoEl.buffered.end(i) > bufEnd) {
        bufEnd = videoEl.buffered.end(i);
      }
    }
    ui.barBuf.style.width = `${Math.min(100, (bufEnd / dur) * 100).toFixed(2)}%`;
  }

  /** Floating time bubble that follows the pointer over the bar (YouTube). */
  function paintBubble(event, ratio) {
    if (!ui || !videoEl) return;
    const dur = videoEl.duration;
    if (!Number.isFinite(dur) || dur <= 0) return;
    const rect = ui.barHit.getBoundingClientRect();
    const x = Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
    ui.bubble.textContent = fmt(Math.min(Math.max(ratio, 0), 1) * dur);
    ui.bubble.style.transform = `translateX(${x - rect.width / 2}px)`;
    ui.bubble.classList.add("shown");
  }

  function paintMute() {
    if (!ui) return;
    ui.muteBtn.classList.toggle("muted", Boolean(videoEl?.muted));
  }

  function paintPlayback() {
    if (!ui || !videoEl) return;
    const paused = videoEl.paused;
    ui.playBtn.classList.toggle("playing", !paused);
    ui.bigPlay.classList.toggle("shown", paused && !switching);
    pokeIdle();
  }

  function paintBuffering() {
    if (!ui) return;
    const loading = videoEl && videoEl.readyState < 3 && !videoEl.paused && videoEl.readyState !== 0;
    ui.spinner.classList.toggle("shown", Boolean(loading));
  }

  function paintSwitching() {
    if (!ui) return;
    ui.note.textContent = t("player.tryingBackend");
    ui.note.classList.add("shown");
    ui.spinner.classList.add("shown");
    ui.bigPlay.classList.remove("shown");
    ui.errorBox.classList.remove("shown");
  }

  function paintError() {
    if (!ui) return;
    ui.spinner.classList.remove("shown");
    ui.note.classList.remove("shown");
    ui.errorBox.replaceChildren(
      el("div", { class: "vp-player-error-title" }, t("player.noStream")),
      el("div", { class: "vp-player-error-text" }, t("player.noStreamHint")),
    );
    ui.errorBox.classList.add("shown");
    ui.bigPlay.classList.remove("shown");
  }

  /** Gear menu: Speed section + Quality section (YouTube settings style). */
  function paintMenu() {
    if (!ui) return;
    const mk = (label, active, action) => el("button", {
      class: `vp-menu-item ${active ? "active" : ""}`,
      type: "button",
      role: "menuitem",
      onclick: (event) => {
        event.stopPropagation();
        action();
        setMenuOpen(false);
      },
    }, label);

    /* speed */
    const speedItems = SPEEDS.map((s) => mk(
      s === 1 ? t("player.normalSpeed") : `${s}x`,
      Math.abs((videoEl?.playbackRate || 1) - s) < 0.001,
      () => { if (videoEl) videoEl.playbackRate = s; },
    ));

    /* quality */
    const qualityItems = [];
    if (currentOption?.kind === "progressive" && streams?.progressive?.length) {
      for (const p of streams.progressive) {
        qualityItems.push(mk(p.label || `${p.height}p`, p.url === currentOption?.url, () => {
          load({ kind: "progressive", url: p.url, label: p.label });
        }));
      }
    } else if (engine?.getVariantTracks) {
      let tracks = [];
      try { tracks = engine.getVariantTracks(); } catch { tracks = []; }
      const seen = new Set();
      const list = [];
      for (const track of tracks) {
        if (!track.height || seen.has(track.height)) continue;
        seen.add(track.height);
        list.push({ label: `${track.height}p`, track });
      }
      list.sort((a, b) => parseInt(b.label, 10) - parseInt(a.label, 10));
      for (const { label, track } of list) {
        qualityItems.push(mk(label, track.active, () => {
          try {
            engine.configure({ abr: { enabled: false } });
            engine.selectVariantTrack(track, true);
          } catch { /* noop */ }
        }));
      }
    }
    qualityItems.push(mk(t("player.qualityAuto"), false, () => {
      if (currentOption?.kind === "progressive") return; // nothing adaptive about a single mp4
      try { engine.configure({ abr: { enabled: true } }); } catch { /* noop */ }
    }));

    ui.menu.replaceChildren(
      el("div", { class: "vp-menu-head" }, t("player.speedSection")),
      ...speedItems,
      el("div", { class: "vp-menu-head" }, t("player.qualitySection")),
      ...qualityItems,
    );
  }

  function paintQuality() { /* kept for the public surface */ paintMenu(); }

  /** Controls auto-hide: 3s idle while playing (YouTube behaviour). */
  function pokeIdle(extraMs = 0) {
    if (!ui) return;
    const idle = videoEl && !videoEl.paused && !videoEl.seeking && !menuOpen && !scrubbing;
    ui.menu.closest(".vp-player-ui")?.classList.toggle("idle", false);
    container.classList.remove("vp-cursor-none");
    clearTimeout(idleTimer);
    if (!idle) return;
    idleTimer = setTimeout(() => {
      if (!videoEl || videoEl.paused || menuOpen || scrubbing || switching) return;
      overlayOf()?.classList.add("idle");
      container.classList.add("vp-cursor-none");
    }, 3000 + extraMs);
  }

  function overlayOf() {
    return container.querySelector(".vp-player-ui");
  }

  /* --------------------------------------------------------------- events */

  function bindEvents() {
    videoEl.addEventListener("play", paintPlayback);
    videoEl.addEventListener("pause", paintPlayback);
    videoEl.addEventListener("waiting", paintBuffering);
    videoEl.addEventListener("playing", paintBuffering);
    videoEl.addEventListener("canplay", paintBuffering);
    videoEl.addEventListener("loadedmetadata", () => { paintBar(); paintQuality(); });
    videoEl.addEventListener("timeupdate", () => {
      if (!videoEl) return;
      if (!scrubbing) paintBar();
      ui.time.textContent = `${fmt(videoEl.currentTime)} / ${fmt(videoEl.duration)}`;
      if (onProgress && Number.isFinite(videoEl.currentTime)) onProgress(videoEl.currentTime);
    });
    videoEl.addEventListener("volumechange", paintMute);
    videoEl.addEventListener("error", () => failover());

    /* keyboard — YouTube shortcuts; the bar is LTR so → is always forward */
    container.tabIndex = 0;
    container.addEventListener("keydown", (event) => {
      if (!videoEl) return;
      const k = event.key;
      if (k === " " || k === "k") { event.preventDefault(); togglePlay(); }
      else if (k === "ArrowRight" || k === "l") { event.preventDefault(); videoEl.currentTime += 5; }
      else if (k === "ArrowLeft" || k === "j") { event.preventDefault(); videoEl.currentTime -= 5; }
      else if (k === "ArrowUp") { event.preventDefault(); videoEl.volume = Math.min(1, videoEl.volume + 0.05); }
      else if (k === "ArrowDown") { event.preventDefault(); videoEl.volume = Math.max(0, videoEl.volume - 0.05); }
      else if (k === "m") { videoEl.muted = !videoEl.muted; paintMute(); }
      else if (k === "f") { toggleFullscreen(); }
      else if (k === "c") { toggleCC(); }
      else return;
      pokeIdle();
    });
  }

  function fmt(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const pad = (x) => String(x).padStart(2, "0");
    const text = h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
    return i18n.currentLang() === "fa" ? i18n.num(text) : text;
  }

  return {
    install,
    failover,
    replaceStreams,
    destroy() {
      destroyed = true;
      clearTimeout(idleTimer);
      if (manifestBlobURL) {
        try { URL.revokeObjectURL(manifestBlobURL); } catch { /* noop */ }
      }
      try { engine?.destroy(); } catch { /* noop */ }
      engine = null;
      try { videoEl?.pause(); } catch { /* noop */ }
      container.replaceChildren();
    },
    get videoEl() {
      return videoEl;
    },
    getCurrentTime() {
      return Number.isFinite(videoEl?.currentTime) ? videoEl.currentTime : 0;
    },
  };
}
