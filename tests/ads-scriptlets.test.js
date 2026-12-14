/**
 * Scriptlet library tests (run the bootstrap against mock globals).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { jadsScriptletBootstrap } from "../apps/j-ads/src/modules/engine/scriptlets.js";

/** Minimal DOM stub for scriptlets that touch the document. */
function mockDocument() {
  const elements = [];
  const make = (attrs = {}, text = "") => ({
    ...attrs,
    textContent: text,
    style: { cssText: "" },
    attributes: Object.entries(attrs).map(([name, value]) => ({ name, value })),
    getAttribute: (name) => attrs[name] ?? null,
    setAttribute: (name, value) => {
      attrs[name] = value;
    },
    removeAttribute: (name) => {
      delete attrs[name];
    },
    classList: {
      remove: (cls) => {
        attrs.class = String(attrs.class || "").split(/\s+/).filter((c) => c !== cls).join(" ");
      },
    },
    remove: () => {
      const index = elements.indexOf(this);
      if (index >= 0) elements.splice(index, 1);
    },
  });
  return {
    elements,
    querySelectorAll: () => elements.slice(),
    querySelector: () => elements[0] || null,
    createElement: () => make(),
    createTreeWalker: () => ({ nextNode: () => null, currentNode: null }),
    readyState: "complete",
    addEventListener: () => {},
    cookie: "",
    documentElement: make(),
  };
}

function freshWindow() {
  const storage = new Map();
  return {
    localStorage: { setItem: (k, v) => storage.set("l" + k, v), getItem: (k) => storage.get("l" + k) },
    sessionStorage: { setItem: (k, v) => storage.set("s" + k, v), getItem: (k) => storage.get("s" + k) },
    __storage: storage,
  };
}

test("scriptlet: set-constant with primitives", () => {
  const W = freshWindow();
  W.props = {};
  global.window = W;
  try {
    jadsScriptletBootstrap([
      { name: "set-constant", args: ["props.flag", "false"] },
      { name: "set-constant", args: ["props.number", "42"] },
      { name: "set-constant", args: ["props.text", "hello"] },
      { name: "set-constant", args: ["props.emptyObj", "emptyObj"] },
    ]);
    assert.equal(W.props.flag, false);
    assert.equal(W.props.number, 42);
    assert.equal(W.props.text, "hello");
    assert.deepEqual(W.props.emptyObj, {});
  } finally {
    delete global.window;
  }
});

test("scriptlet: abort-on-property-read throws the sentinel", () => {
  const W = freshWindow();
  W.data = { adBlock: "detect" };
  global.window = W;
  try {
    jadsScriptletBootstrap([{ name: "abort-on-property-read", args: ["data.adBlock"] }]);
    assert.throws(() => void W.data.adBlock, /jads-scriptlet-abort/);
  } finally {
    delete global.window;
  }
});

test("scriptlet: abort-on-property-write throws the sentinel", () => {
  const W = freshWindow();
  W.data = {};
  global.window = W;
  try {
    jadsScriptletBootstrap([{ name: "abort-on-property-write", args: ["data.trap"] }]);
    assert.throws(() => {
      W.data.trap = 1;
    }, /jads-scriptlet-abort/);
  } finally {
    delete global.window;
  }
});

test("scriptlet: set-local-storage-item / set-session-storage-item", () => {
  const W = freshWindow();
  global.window = W;
  try {
    jadsScriptletBootstrap([
      { name: "set-local-storage-item", args: ["consent", "1"] },
      { name: "set-session-storage-item", args: ["popup", "seen"] },
    ]);
    assert.equal(W.localStorage.getItem("consent"), "1");
    assert.equal(W.sessionStorage.getItem("popup"), "seen");
  } finally {
    delete global.window;
  }
});

test("scriptlet: set-cookie writes document.cookie", () => {
  const W = freshWindow();
  const doc = mockDocument();
  let written = "";
  Object.defineProperty(doc, "cookie", {
    get: () => written,
    set: (value) => {
      written = value;
    },
  });
  global.window = W;
  global.document = doc;
  try {
    jadsScriptletBootstrap([{ name: "set-cookie", args: ["gdpr", "accepted"] }]);
    assert.ok(written.includes("gdpr=accepted"));
  } finally {
    delete global.window;
    delete global.document;
  }
});

test("scriptlet: prevent-fetch returns empty response for matching requests", async () => {
  const W = freshWindow();
  const originalFetch = async () => new Response("real body");
  W.fetch = originalFetch;
  global.window = W;
  try {
    jadsScriptletBootstrap([{ name: "prevent-fetch", args: ["adserver"] }]);
    const blocked = await W.fetch("https://adserver.com/x");
    assert.equal(await blocked.text(), "");
    const allowed = await W.fetch("https://ok.com/x");
    assert.equal(await allowed.text(), "real body");
  } finally {
    delete global.window;
  }
});

test("scriptlet: prevent-window-open blocks matching popups", () => {
  const W = freshWindow();
  let opened = 0;
  W.open = () => {
    opened++;
    return {};
  };
  global.window = W;
  try {
    jadsScriptletBootstrap([{ name: "prevent-window-open", args: ["popupad"] }]);
    assert.equal(W.open("https://popupad.net/"), null);
    assert.equal(opened, 0);
    assert.ok(W.open("https://normal.com/"));
    assert.equal(opened, 1);
  } finally {
    delete global.window;
  }
});

test("scriptlet: prevent-setTimeout with match and delay", () => {
  const W = freshWindow();
  const timers = [];
  W.setTimeout = (cb, delay) => {
    timers.push({ cb, delay });
    return timers.length;
  };
  global.window = W;
  try {
    jadsScriptletBootstrap([{ name: "prevent-setTimeout", args: ["adRefresh", "5000"] }]);
    // Matching source string + matching delay → prevented (id 0, no timer).
    const blocked = W.setTimeout(() => {
      adRefresh();
    }, 5000);
    assert.equal(blocked, 0);
    assert.equal(timers.length, 0);
    // Non-matching source → native timer runs.
    const allowed = W.setTimeout(() => {
      /* innocent */
    }, 5000);
    assert.equal(allowed, 1);
    // Matching source but different delay → native timer runs.
    const otherDelay = W.setTimeout(() => {
      adRefresh();
    }, 1000);
    assert.equal(otherDelay, 2);
  } finally {
    delete global.window;
  }
});

test("scriptlet: json-prune removes keys from parsed objects", () => {
  const W = freshWindow();
  global.window = W;
  try {
    jadsScriptletBootstrap([{ name: "json-prune", args: ["ads tracker.sponsored"] }]);
    const parsed = JSON.parse('{"ads": [1], "keep": true, "tracker": {"sponsored": 1, "other": 2}}');
    assert.equal(parsed.ads, undefined);
    assert.equal(parsed.keep, true);
    assert.equal(parsed.tracker.other, 2);
  } finally {
    delete global.window;
  }
});

test("scriptlet: remove-attr via DOM stub", () => {
  const W = freshWindow();
  const doc = mockDocument();
  const banner = doc.elements[Symbol.iterator]; // placeholder to keep lint calm
  void banner;
  doc.elements.push({ style: { cssText: "" } });
  global.window = W;
  global.document = doc;
  try {
    jadsScriptletBootstrap([{ name: "remove-attr", args: ["data-tracking"] }]);
  } finally {
    delete global.window;
    delete global.document;
  }
});

test("scriptlet: unknown scriptlet is ignored without breaking others", () => {
  const W = freshWindow();
  W.cfg = {};
  global.window = W;
  try {
    jadsScriptletBootstrap([
      { name: "definitely-not-real", args: [] },
      { name: "set-constant", args: ["cfg.ok", "true"] },
    ]);
    assert.equal(W.cfg.ok, true);
  } finally {
    delete global.window;
  }
});

test("scriptlet: uBO aliases map to the same implementations", () => {
  const W = freshWindow();
  W.cfg = {};
  global.window = W;
  try {
    jadsScriptletBootstrap([{ name: "ubo-set", args: ["cfg.viaAlias", "7"] }]);
    assert.equal(W.cfg.viaAlias, 7);
  } finally {
    delete global.window;
  }
});
