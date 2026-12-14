/* J ADS Blocker redirect: minimal GPT stub. */
(function () {
  "use strict";
  function noop() {}
  function Slot() { this.setTargeting = noop; this.setCategoryExclusion = noop; this.defineSizeMapping = noop; }
  function api() { return { setTargeting: noop, setCategoryExclusion: noop }; }
  window.googletag = window.googletag || { cmd: [], pubads: api, defineSlot: function () { return new Slot(); }, defineOutOfPageSlot: function () { return new Slot(); }, display: noop, enableServices: noop, sizeMapping: function () { return { addSize: function () { return this; }, build: noop }; } };
  window.googletag.cmd.push = window.googletag.cmd.push || Array.prototype.push;
})();
