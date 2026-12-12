/* MintFind motion: quiet, premium movement for deal cards, chips, hearts and gold badges.
   - Cards rise 12px, fade in and grow from 98.5% as they scroll into view (IntersectionObserver),
     40ms apart for the first 9 in each batch, then no extra wait, so long lists never feel slow.
   - Hearts get a small spring pop when a deal is saved. Press-in on cards and chips is pure CSS (:active).
   - Only transform and opacity move (GPU composited). Nothing runs when prefers-reduced-motion is set,
     and turning it on mid-visit shows everything at rest straight away. */
(function (root) {
  "use strict";

  var STAGGER_STEP_MS = 40;
  var STAGGER_CAP = 9;
  var SELECTOR = ".deal-card, .top-deals-item, .codes-card";

  function staggerDelay(index, reduced) {
    if (reduced || !isFinite(index) || index < 0 || index >= STAGGER_CAP) return 0;
    return Math.floor(index) * STAGGER_STEP_MS;
  }

  var api = { STAGGER_STEP_MS: STAGGER_STEP_MS, STAGGER_CAP: STAGGER_CAP, SELECTOR: SELECTOR, staggerDelay: staggerDelay };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MintFindMotion = api;
  if (typeof document === "undefined" || typeof window === "undefined") return;

  var media = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function reduced() { return !!(media && media.matches); }
  api.reduced = reduced;

  var html = document.documentElement;
  var io = null;
  var batch = 0;
  var batchTimer = null;

  function show(el) { el.classList.add("is-in"); }
  function settleAll() {
    var list = document.querySelectorAll(".mf-enter");
    for (var i = 0; i < list.length; i++) show(list[i]);
  }

  function enterVisible(entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      var el = entry.target;
      io.unobserve(el);
      el.style.setProperty("--mf-delay", staggerDelay(batch++, reduced()) + "ms");
      show(el);
    });
    /* A new batch starts once this frame's cards are placed. */
    clearTimeout(batchTimer);
    batchTimer = setTimeout(function () { batch = 0; }, 120);
  }

  function prepare(el) {
    if (el.classList.contains("mf-enter") || el.getAttribute("aria-hidden") === "true") return;
    el.classList.add("mf-enter");
    if (io) io.observe(el); else show(el);
  }

  function scan(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.matches && node.matches(SELECTOR)) prepare(node);
    var found = node.querySelectorAll ? node.querySelectorAll(SELECTOR) : [];
    for (var i = 0; i < found.length; i++) prepare(found[i]);
  }

  function start() {
    if (reduced()) return;
    html.classList.add("mf-motion");
    io = "IntersectionObserver" in window ? new IntersectionObserver(enterVisible, { rootMargin: "0px 0px -6% 0px", threshold: 0.05 }) : null;
    scan(document.body);
    if ("MutationObserver" in window) {
      new MutationObserver(function (records) {
        if (!html.classList.contains("mf-motion")) return;
        records.forEach(function (r) { for (var i = 0; i < r.addedNodes.length; i++) scan(r.addedNodes[i]); });
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  /* Heart pop: only when a deal becomes saved. */
  document.addEventListener("click", function (event) {
    var heart = event.target && event.target.closest ? event.target.closest(".heart") : null;
    if (!heart || reduced()) return;
    setTimeout(function () {
      if (heart.getAttribute("aria-pressed") !== "true") return;
      heart.classList.remove("is-popping");
      void heart.offsetWidth;
      heart.classList.add("is-popping");
    }, 0);
  });
  document.addEventListener("animationend", function (event) {
    var heart = event.target && event.target.closest ? event.target.closest(".heart") : null;
    if (heart) heart.classList.remove("is-popping");
  });

  if (media) {
    var onChange = function () {
      if (reduced()) { html.classList.remove("mf-motion"); settleAll(); }
      else if (!html.classList.contains("mf-motion")) start();
    };
    if (media.addEventListener) media.addEventListener("change", onChange); else if (media.addListener) media.addListener(onChange);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})(typeof window !== "undefined" ? window : globalThis);
