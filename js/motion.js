/* MintFind motion: quiet, premium movement for deal cards, tabs, hearts, skeletons, sheets and the header.
   1. Scroll reveals: every deal card (home, /deals/, Seasonal Picks, Personal Shopper) rises 14px, fades in and
      grows from 98.5% the first time it scrolls into view (IntersectionObserver), once only. The first 9 in each
      batch are 40ms apart. A safety sweep shows anything already on screen, so no card can stay hidden.
   2. Sliding gold underline under the active category tab
      (transform: translateX + scaleX only), re-measured on resize, scroll and when the tabs change.
   3. Gold ring and spark burst (~320ms) around the heart, only when a deal is saved, never when unsaved.
   4. Skeletons: refined dark-gold shimmer cards are drawn by js/deals.js; the shimmer itself is CSS.
   5. Header polish: a soft gold hairline fades in once the page is scrolled.
   Only transform and opacity move (GPU composited). Under prefers-reduced-motion nothing animates: cards are
   shown at rest, the underline snaps, no burst, skeletons are static. Turning it on mid-visit settles everything. */
(function (root) {
  "use strict";

  var STAGGER_STEP_MS = 40;
  var STAGGER_CAP = 9;
  var SELECTOR = ".deal-card, .top-deals-item, .codes-card";
  var TAB_BARS = ".cats";
  var TAB_LINKS = "a";
  var UNDERLINE_BASE = 100; /* px width of the underline before scaleX */
  var BURST_MS = 320;
  var SPARKS = 6;
  var SCROLLED_AT = 8;
  var CAT_DRIFT_PX_PER_S = 20;
  var CAT_DRIFT_RESUME_MS = 3000;

  /* One tick of the category-row drift. Ping-pongs at the ends. Speed is pixels per second. */
  function catDriftStep(scrollLeft, max, dir, dt, speed) {
    speed = speed == null ? CAT_DRIFT_PX_PER_S : speed;
    var d = dir === -1 ? -1 : 1;
    var left = scrollLeft || 0;
    if (!(max > 0) || !(dt > 0)) return { scrollLeft: left, dir: d };
    var next = left + d * speed * dt;
    if (next >= max) { next = max; d = -1; }
    else if (next <= 0) { next = 0; d = 1; }
    return { scrollLeft: next, dir: d };
  }

  function staggerDelay(index, reduced) {
    if (reduced || !isFinite(index) || index < 0 || index >= STAGGER_CAP) return 0;
    return Math.floor(index) * STAGGER_STEP_MS;
  }

  /* True when any part of the box is inside the viewport (used by the safety sweep). */
  function inViewport(rect, viewportHeight, viewportWidth) {
    if (!rect) return false;
    var vh = viewportHeight || 0, vw = viewportWidth == null ? Infinity : viewportWidth;
    if (rect.width === 0 && rect.height === 0) return false;
    return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
  }

  /* Where the underline sits, relative to its positioned host, clipped to the visible part of the tab bar. */
  function underlineGeometry(tabRect, hostRect, barRect, base) {
    base = base || UNDERLINE_BASE;
    if (!tabRect || !hostRect || tabRect.width <= 0) return { visible: false, x: 0, y: 0, width: 0, scale: 0 };
    var left = tabRect.left, right = tabRect.right;
    if (barRect) { left = Math.max(left, barRect.left); right = Math.min(right, barRect.right); }
    var width = right - left;
    if (width <= 0) return { visible: false, x: 0, y: 0, width: 0, scale: 0 };
    var x = Math.round((left - hostRect.left) * 100) / 100;
    var y = Math.round((tabRect.bottom - hostRect.top - 2) * 100) / 100;
    return { visible: true, x: x, y: y, width: width, scale: Math.round(width / base * 10000) / 10000 };
  }

  function underlineTransform(geo) {
    if (!geo || !geo.visible) return "translate3d(0, 0, 0) scaleX(0)";
    return "translate3d(" + geo.x + "px, " + geo.y + "px, 0) scaleX(" + geo.scale + ")";
  }

  /* Evenly spaced spark offsets around the heart, starting straight up. */
  function sparkVectors(n, radius) {
    var out = [];
    n = Math.max(0, Math.floor(n || 0));
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      out.push({ x: Math.round(Math.cos(a) * radius * 10) / 10 || 0, y: Math.round(Math.sin(a) * radius * 10) / 10 || 0 });
    }
    return out;
  }

  /* The burst only plays on the change to saved, and never under reduced motion. */
  function shouldBurst(wasPressed, nowPressed, reduced) {
    return !reduced && !wasPressed && !!nowPressed;
  }

  function isScrolled(y, threshold) {
    return (y || 0) > (threshold == null ? SCROLLED_AT : threshold);
  }

  /* What runs for a given reduced-motion setting. */
  function motionPlan(reduced) {
    return { reveal: !reduced, stagger: !reduced, underlineAnimates: !reduced, burst: !reduced, shimmer: !reduced, sheetSpring: !reduced, catDrift: !reduced };
  }

  var api = {
    STAGGER_STEP_MS: STAGGER_STEP_MS, STAGGER_CAP: STAGGER_CAP, SELECTOR: SELECTOR, TAB_BARS: TAB_BARS,
    UNDERLINE_BASE: UNDERLINE_BASE, BURST_MS: BURST_MS, SPARKS: SPARKS, SCROLLED_AT: SCROLLED_AT,
    CAT_DRIFT_PX_PER_S: CAT_DRIFT_PX_PER_S, CAT_DRIFT_RESUME_MS: CAT_DRIFT_RESUME_MS, catDriftStep: catDriftStep,
    staggerDelay: staggerDelay, inViewport: inViewport, underlineGeometry: underlineGeometry,
    underlineTransform: underlineTransform, sparkVectors: sparkVectors, shouldBurst: shouldBurst,
    isScrolled: isScrolled, motionPlan: motionPlan
  };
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
  var sweepTimer = null;
  var observer = null;

  /* ---------- 1. Scroll reveals ---------- */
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
    clearTimeout(batchTimer);
    batchTimer = setTimeout(function () { batch = 0; }, 120);
  }

  /* Safety net: anything on screen that has not been revealed yet is shown now. */
  function sweep() {
    var list = document.querySelectorAll(".mf-enter:not(.is-in)");
    var vh = window.innerHeight || html.clientHeight, vw = window.innerWidth || html.clientWidth;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (inViewport(el.getBoundingClientRect(), vh, vw)) { if (io) io.unobserve(el); show(el); }
    }
  }
  function scheduleSweep() { clearTimeout(sweepTimer); sweepTimer = setTimeout(sweep, 900); }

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

  function startReveals() {
    if (reduced()) return;
    html.classList.add("mf-motion");
    io = "IntersectionObserver" in window ? new IntersectionObserver(enterVisible, { rootMargin: "0px 0px -6% 0px", threshold: 0.05 }) : null;
    scan(document.body);
    scheduleSweep();
    if ("MutationObserver" in window && !observer) {
      observer = new MutationObserver(function (records) {
        if (!html.classList.contains("mf-motion")) return;
        var added = false;
        records.forEach(function (r) { for (var i = 0; i < r.addedNodes.length; i++) { scan(r.addedNodes[i]); added = true; } });
        if (added) scheduleSweep();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }
  window.addEventListener("pageshow", function () { if (html.classList.contains("mf-motion")) sweep(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && html.classList.contains("mf-motion")) sweep(); });

  /* ---------- 2. Sliding gold underline ---------- */
  var bars = [];
  function activeTab(bar) {
    var links = bar.querySelectorAll(TAB_LINKS);
    for (var i = 0; i < links.length; i++) if (links[i].getAttribute("aria-current") === "true") return links[i];
    return null;
  }
  function placeUnderline(rec, target, animate) {
    var bar = rec.bar, line = rec.line;
    var tab = target || activeTab(bar);
    var hidden = bar.hidden || !bar.offsetParent || !tab;
    var geo = hidden ? { visible: false } : underlineGeometry(tab.getBoundingClientRect(), rec.host.getBoundingClientRect(), bar.getBoundingClientRect(), UNDERLINE_BASE);
    line.classList.toggle("is-animated", !!animate && rec.placed && !reduced());
    line.style.transform = underlineTransform(geo);
    line.style.opacity = geo.visible ? "1" : "0";
    if (geo.visible) rec.placed = true;
  }
  function placeAll(animate) { for (var i = 0; i < bars.length; i++) placeUnderline(bars[i], null, animate); }

  /* A category chosen from a link lands on a tab that may sit off-screen in the sideways-scrolling bar: bring it into view. */
  function revealActive(bar) {
    var current = activeTab(bar);
    if (!current || !bar.offsetParent || bar.scrollWidth <= bar.clientWidth) return;
    var li = current.closest ? current.closest("li") : current.parentElement;
    var b = bar.getBoundingClientRect();
    var t = (li || current).getBoundingClientRect();
    var pad = 8;
    var liLeft = (t.left - b.left) + bar.scrollLeft;
    var liRight = liLeft + t.width;
    var view = bar.clientWidth;
    var target = bar.scrollLeft;
    if (liLeft < target + pad) target = liLeft - pad;
    else if (liRight > target + view - pad) target = liRight - view + pad;
    var max = Math.max(0, bar.scrollWidth - view);
    target = Math.max(0, Math.min(target, max));
    if (Math.abs(target - bar.scrollLeft) < 1) return;
    /* Mandatory snap swallows a short nudge and then pulls back, so it stays off until a finger takes over. */
    bar.classList.add("is-placing");
    bar.scrollLeft = target;
    if (bar._mfSyncDrift) bar._mfSyncDrift();
  }

  function setupUnderline(bar) {
    var host = bar.parentElement;
    if (!host || bar._mfUnderline) return;
    if (window.getComputedStyle(host).position === "static") host.classList.add("mf-underline-host");
    var line = document.createElement("span");
    line.className = "mf-underline";
    line.setAttribute("aria-hidden", "true");
    host.appendChild(line);
    var rec = { bar: bar, host: host, line: line, placed: false };
    bar._mfUnderline = rec;
    bar.classList.add("mf-has-underline");
    bars.push(rec);
    /* Move straight away on tap, before the page redraws or navigates. */
    bar.addEventListener("click", function (e) {
      var a = e.target && e.target.closest ? e.target.closest(TAB_LINKS) : null;
      if (a && bar.contains(a)) placeUnderline(rec, a, true);
    });
    bar.addEventListener("scroll", function () { placeUnderline(rec, null, false); }, { passive: true });
    if ("MutationObserver" in window) {
      new MutationObserver(function () { requestAnimationFrame(function () { revealActive(bar); placeUnderline(rec, null, true); }); })
        .observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-current", "hidden"] });
    }
    revealActive(bar);
    placeUnderline(rec, null, false);
    if (bar.classList.contains("cats")) startCatDrift(bar);
    requestAnimationFrame(function () { revealActive(bar); });
  }

  /* The circle row drifts slowly so the rest of the categories are discoverable.
     It pauses while a finger, pointer or hover is on it, then starts again a few seconds later. */
  function startCatDrift(bar) {
    if (!bar || bar._mfDrift) return;
    bar._mfDrift = true;
    var reduceQ = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    var dir = 1;
    var holding = false;
    var paused = false;
    var resumeAt = performance.now() + 700;
    var last = 0;
    var primed = false;
    var pos = bar.scrollLeft;
    var coasting = false;
    function maxScroll() { return Math.max(0, bar.scrollWidth - bar.clientWidth); }
    function pause() { paused = true; bar.classList.remove("is-drifting"); }
    bar._mfSyncDrift = function () { coasting = false; };
    function arm() { paused = false; resumeAt = performance.now() + api.CAT_DRIFT_RESUME_MS; }
    function reducedNow() { return !!(reduceQ && reduceQ.matches); }
    function tick(now) {
      requestAnimationFrame(tick);
      if (reducedNow()) { pause(); return; }
      if (!last) last = now;
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (holding || paused || now < resumeAt) { coasting = false; return; }
      var max = maxScroll();
      if (max < 12) return;
      /* The browser rounds scrollLeft, so a 20px/s step is smaller than a pixel and would be lost. */
      if (!coasting) { pos = bar.scrollLeft; coasting = true; if (!primed) { primed = true; dir = pos > max / 2 ? -1 : 1; } }
      var step = api.catDriftStep(pos, max, dir, dt, api.CAT_DRIFT_PX_PER_S);
      dir = step.dir;
      pos = step.scrollLeft;
      bar.classList.add("is-drifting");
      bar.scrollLeft = pos;
    }
    bar.addEventListener("pointerdown", function () { holding = true; pause(); bar.classList.remove("is-placing"); });
    bar.addEventListener("pointerup", function () { holding = false; arm(); });
    bar.addEventListener("pointercancel", function () { holding = false; arm(); });
    bar.addEventListener("pointerenter", function (e) { if (!e.pointerType || e.pointerType === "mouse") pause(); });
    bar.addEventListener("pointerleave", function (e) { if ((!e.pointerType || e.pointerType === "mouse") && !holding) arm(); });
    bar.addEventListener("wheel", function () { pause(); arm(); }, { passive: true });
    bar.addEventListener("focusin", pause);
    bar.addEventListener("focusout", function () { if (!holding) arm(); });
    if (reduceQ && reduceQ.addEventListener) reduceQ.addEventListener("change", function () { if (reducedNow()) pause(); });
    if (!reducedNow()) requestAnimationFrame(tick);
  }

  function startUnderlines() {
    var found = document.querySelectorAll(TAB_BARS);
    for (var i = 0; i < found.length; i++) setupUnderline(found[i]);
    var resizeFrame = 0;
    window.addEventListener("resize", function () {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(function () { placeAll(false); });
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { placeAll(false); for (var i = 0; i < bars.length; i++) revealActive(bars[i].bar); });
    window.addEventListener("load", function () { placeAll(false); for (var i = 0; i < bars.length; i++) revealActive(bars[i].bar); });
  }

  /* ---------- 3. Heart pop with gold ring and sparks, only when saving ---------- */
  function burst(heart) {
    var old = heart.querySelector(".mf-burst");
    if (old) old.remove();
    var wrap = document.createElement("span");
    wrap.className = "mf-burst";
    wrap.setAttribute("aria-hidden", "true");
    var ring = document.createElement("span");
    ring.className = "mf-burst-ring";
    wrap.appendChild(ring);
    sparkVectors(SPARKS, 19).forEach(function (v) {
      var s = document.createElement("span");
      s.className = "mf-spark";
      s.style.setProperty("--x", v.x + "px");
      s.style.setProperty("--y", v.y + "px");
      wrap.appendChild(s);
    });
    heart.appendChild(wrap);
    setTimeout(function () { if (wrap.parentNode) wrap.remove(); }, BURST_MS + 160);
  }

  document.addEventListener("click", function (event) {
    var heart = event.target && event.target.closest ? event.target.closest(".heart") : null;
    if (heart) heart._mfWasPressed = heart.getAttribute("aria-pressed") === "true";
  }, true);
  document.addEventListener("click", function (event) {
    var heart = event.target && event.target.closest ? event.target.closest(".heart") : null;
    if (!heart) return;
    var was = !!heart._mfWasPressed;
    setTimeout(function () {
      if (!shouldBurst(was, heart.getAttribute("aria-pressed") === "true", reduced())) return;
      heart.classList.remove("is-popping");
      void heart.offsetWidth;
      heart.classList.add("is-popping");
      burst(heart);
    }, 0);
  });
  document.addEventListener("animationend", function (event) {
    if (event.target && event.target.closest && event.target.closest(".mf-burst")) return;
    var heart = event.target && event.target.closest ? event.target.closest(".heart") : null;
    if (heart) heart.classList.remove("is-popping");
  });

  /* ---------- 5. Header: gold hairline once scrolled ---------- */
  var scrollFrame = 0;
  function syncHeader() { scrollFrame = 0; html.classList.toggle("mf-scrolled", isScrolled(window.pageYOffset || html.scrollTop)); }
  window.addEventListener("scroll", function () { if (!scrollFrame) scrollFrame = requestAnimationFrame(syncHeader); }, { passive: true });

  if (media) {
    var onChange = function () {
      if (reduced()) { html.classList.remove("mf-motion"); settleAll(); placeAll(false); }
      else if (!html.classList.contains("mf-motion")) startReveals();
    };
    if (media.addEventListener) media.addEventListener("change", onChange); else if (media.addListener) media.addListener(onChange);
  }

  function start() { startReveals(); startUnderlines(); syncHeader(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})(typeof window !== "undefined" ? window : globalThis);
