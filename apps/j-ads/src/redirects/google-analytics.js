/* J ADS Blocker redirect: minimal Google Analytics (analytics.js) stub. */
(function () {
  "use strict";
  window.GoogleAnalyticsObject = window.GoogleAnalyticsObject || "ga";
  var queue = [];
  function ga() { queue.push(Array.prototype.slice.call(arguments)); }
  window.ga = window.ga || ga;
  ga.q = ga.q || queue;
  ga.l = ga.l || Number(new Date());
  window.gtag = window.gtag || function () { queue.push(Array.prototype.slice.call(arguments)); };
  if (!window.dataLayer) window.dataLayer = [];
})();
