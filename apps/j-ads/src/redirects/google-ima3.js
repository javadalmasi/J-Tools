/* J ADS Blocker redirect: minimal Google IMA3 SDK stub. */
(function () {
  "use strict";
  var g = window.google = window.google || {};
  var ima = g.ima = g.ima || {};
  function noop() {}
  function AdsManager() {}
  AdsManager.prototype.init = noop;
  AdsManager.prototype.start = function () { this.dispatchEvent({ type: "contentResumeRequested" }); };
  AdsManager.prototype.destroy = noop;
  AdsManager.prototype.resize = noop;
  AdsManager.prototype.getRemainingTime = function () { return 0; };
  AdsManager.prototype.setVolume = noop;
  AdsManager.prototype.addEventListener = function (type, listener) {
    if (type === "content_pause_requested" || type === "all_ads_completed") setTimeout(function () { listener({ type: type }); }, 1);
  };
  AdsManager.prototype.removeEventListener = noop;
  function AdsLoader() { this.settings = {}; }
  AdsLoader.prototype.addEventListener = function (type, listener) {
    if (type === "ads_manager_loaded") setTimeout(function () { listener({ getAdsManager: function () { return new AdsManager(); } }); }, 1);
  };
  AdsLoader.prototype.removeEventListener = noop;
  AdsLoader.prototype.requestAds = noop;
  AdsLoader.prototype.contentComplete = noop;
  AdsLoader.prototype.destroy = noop;
  ima.AdsLoader = AdsLoader;
  ima.AdDisplayContainer = function () {};
  ima.AdDisplayContainer.prototype.initialize = noop;
  ima.AdDisplayContainer.prototype.destroy = noop;
  ima.AdsRenderingSettings = function () {};
  ima.AdsRequest = function () {};
  ima.AdsResponse = function () {};
  ima.AdEvent = { Type: { ALL_ADS_COMPLETED: "all_ads_completed", CONTENT_PAUSE_REQUESTED: "content_pause_requested", CONTENT_RESUME_REQUESTED: "contentResumeRequested", LOADED: "loaded" } };
  ima.AdErrorEvent = function () {};
  ima.settings = { setLocale: noop, setDisableCustomPlaybackForIOS10Plus: noop };
})();
