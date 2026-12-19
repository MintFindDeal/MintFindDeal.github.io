(function () {
  "use strict";

  var root = document.documentElement;
  /* ---- Launch note (opens the visitor's own email app; nothing is stored) ---- */
  var CONTACT_ADDRESS = "hello@mintfind.co.uk";
  var form = document.getElementById("waitlist-form");
  if (form) {
    form.setAttribute("action", "mailto:" + CONTACT_ADDRESS);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var status = document.getElementById("waitlist-status");
      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }
      var from = document.getElementById("waitlist-email").value.trim();
      var platformField = document.getElementById("waitlist-platform");
      var platform = platformField ? platformField.value : "Not specified";
      var body = ["Please tell me when MintFind is available.", "", "Email: " + from, "Phone: " + platform].join("\n");
      window.location.href =
        "mailto:" + CONTACT_ADDRESS + "?subject=" + encodeURIComponent("MintFind launch note") + "&body=" + encodeURIComponent(body);
      if (status) {
        status.textContent = "Your email app should open with a message to " + CONTACT_ADDRESS + ". If it does not, write to that address and ask for the launch note. Nothing is stored on this website.";
      }
    });
  }

  /* ---- Shortlist images: if a retailer blocks hotlinking, leave the named placeholder tile ---- */
  document.querySelectorAll(".deal-media img").forEach(function (img) {
    img.addEventListener("error", function () { img.remove(); });
    if (img.complete && img.naturalWidth === 0) img.remove();
  });

  /* ---- Light and dark mode. Follows the device until the visitor uses the toggle.
        Only mf-theme-choice counts. mintfind.theme was written by the old dark-by-default site and is removed. ---- */
  var THEME_KEY = "mf-theme-choice";
  var themeButton = document.querySelector(".theme-toggle");
  function storedTheme() {
    try {
      localStorage.removeItem("mintfind.theme");
      var s = localStorage.getItem(THEME_KEY);
      return s === "light" || s === "dark" ? s : "";
    } catch (e) { return ""; }
  }
  function systemTheme() {
    var dark = false;
    try { dark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches); } catch (e) { /* no-preference and private mode stay light */ }
    return dark ? "dark" : "light";
  }
  function syncThemeButton() {
    var light = root.getAttribute("data-theme") === "light";
    if (themeButton) {
      themeButton.setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode");
      themeButton.setAttribute("aria-pressed", light ? "true" : "false");
    }
    var chosen = storedTheme();
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta, i) {
      if (chosen) {
        meta.setAttribute("content", light ? "#FAF8F4" : "#0E0E0C");
        meta.removeAttribute("media");
      } else {
        var prefersLight = i === 0;
        meta.setAttribute("content", prefersLight ? "#FAF8F4" : "#0E0E0C");
        meta.setAttribute("media", prefersLight ? "(prefers-color-scheme: light)" : "(prefers-color-scheme: dark)");
      }
    });
  }
  function applyTheme(theme) {
    root.setAttribute("data-theme", theme === "dark" ? "dark" : "light");
    syncThemeButton();
  }
  applyTheme(storedTheme() || systemTheme());
  var themeQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  if (themeQuery) {
    var onScheme = function (e) {
      if (!storedTheme()) applyTheme(e.matches ? "dark" : "light");
    };
    if (themeQuery.addEventListener) themeQuery.addEventListener("change", onScheme);
    else if (themeQuery.addListener) themeQuery.addListener(onScheme);
  }
  if (themeButton) {
    themeButton.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* private mode: keep it for this visit only */ }
      applyTheme(next);
    });
  }
  if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      regs.forEach(function (reg) { reg.unregister(); });
    }).catch(function () {});
  }

  /* ---- Mobile menu: close on Escape or after choosing a link ---- */
  var menu = document.querySelector(".menu");
  if (menu) {
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && menu.open) { menu.open = false; menu.querySelector("summary").focus(); }
    });
    menu.querySelectorAll("a").forEach(function (a) { a.addEventListener("click", function () { menu.open = false; }); });
  }

  /* ---- Saved count in the header ---- */
  var FAV_KEY = "mintfind.favourites";
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var favs = {
    all: function () {
      try {
        var list = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
        return Array.isArray(list) ? list.filter(function (id) { return typeof id === "string" && UUID.test(id); }) : [];
      } catch (e) { return []; }
    },
    has: function (id) { return favs.all().indexOf(id) !== -1; },
    toggle: function (id) {
      var list = favs.all();
      var at = list.indexOf(id);
      if (at === -1) list.unshift(id); else list.splice(at, 1);
      try { localStorage.setItem(FAV_KEY, JSON.stringify(list)); } catch (e) { /* ignore */ }
      favs.render();
      return at === -1;
    },
    render: function () {
      var badge = document.querySelector(".saved-count");
      var link = document.querySelector(".saved-link");
      var n = favs.all().length;
      if (badge) { badge.textContent = String(n); badge.hidden = n === 0; }
      if (link) link.setAttribute("aria-label", n ? "Saved deals, " + n : "Saved deals");
    }
  };
  favs.render();
  window.MintFindFavs = favs;

  /* ---- App launch banner: stays hidden until MINTFIND_CONFIG.appLaunch.live is true and a store link is set ---- */
  var appBanner = document.getElementById("app-launch-banner");
  if (appBanner) {
    var launch = (window.MINTFIND_CONFIG && window.MINTFIND_CONFIG.appLaunch) || {};
    var storeOk = function (u, hosts) { return typeof u === "string" && hosts.some(function (h) { return u.indexOf("https://" + h + "/") === 0; }); };
    var iosOk = storeOk(launch.iosUrl, ["apps.apple.com", "itunes.apple.com"]);
    var androidOk = storeOk(launch.androidUrl, ["play.google.com"]);
    var BANNER_KEY = THEME_KEY.replace(/theme$/, "appbanner-closed");
    var bannerClosed = false;
    try { bannerClosed = localStorage.getItem(BANNER_KEY) === "1"; } catch (e) { /* ignore */ }
    if (launch.live === true && (iosOk || androidOk) && !bannerClosed) {
      [["ios", iosOk, launch.iosUrl], ["android", androidOk, launch.androidUrl]].forEach(function (s) {
        var link = appBanner.querySelector('[data-store="' + s[0] + '"]');
        if (link && s[1]) { link.setAttribute("href", s[2]); link.setAttribute("rel", "noopener"); link.hidden = false; }
      });
      appBanner.hidden = false;
    }
    var bannerClose = appBanner.querySelector(".app-banner-close");
    if (bannerClose) bannerClose.addEventListener("click", function () {
      appBanner.hidden = true;
      try { localStorage.setItem(BANNER_KEY, "1"); } catch (e) { /* keep it closed for this visit only */ }
    });
  }

  /* Header logo: intro on every load and every 30s, with a gold sweep in between. */
  (function () {
    var root = document.documentElement;
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
    var INTRO_MS = 1580;
    var FADE_MS = 400;
    var CYCLE_MS = 30000;
    var introTimer = 0, replayTimer = 0, fadeTimer = 0;
    var cycleStarted = Date.now();
    var hiddenAt = 0;
    var phaseFn = null, phaseEnds = 0, phaseLeft = 0;
    function reduced() { return !!(reduce && reduce.matches); }
    function clearTimers() {
      window.clearTimeout(introTimer);
      window.clearTimeout(replayTimer);
      window.clearTimeout(fadeTimer);
      introTimer = replayTimer = fadeTimer = 0;
    }
    function arm(fn, ms) {
      phaseFn = fn;
      phaseLeft = ms;
      phaseEnds = Date.now() + ms;
      return window.setTimeout(fn, ms);
    }
    function startSweep() {
      if (reduced() || document.hidden) return;
      root.classList.remove("mf-logo-play");
      root.classList.remove("mf-logo-fade");
      root.classList.add("mf-logo-sweep");
    }
    function scheduleReplay() {
      window.clearTimeout(replayTimer);
      var wait = Math.max(0, CYCLE_MS - (Date.now() - cycleStarted));
      replayTimer = window.setTimeout(replay, wait);
    }
    function finishIntro() {
      root.classList.remove("mf-logo-play");
      startSweep();
      scheduleReplay();
    }
    function playIntro() {
      root.classList.remove("mf-logo-sweep");
      root.classList.remove("mf-logo-fade");
      root.classList.remove("mf-logo-play");
      void root.offsetWidth;
      root.classList.add("mf-logo-play");
      cycleStarted = Date.now();
      introTimer = arm(finishIntro, INTRO_MS);
    }
    function replay() {
      if (reduced() || document.hidden) return;
      root.classList.remove("mf-logo-sweep");
      root.classList.add("mf-logo-fade");
      fadeTimer = arm(playIntro, FADE_MS);
    }
    if (reduced()) {
      root.classList.remove("mf-logo-play");
    } else {
      cycleStarted = Date.now();
      introTimer = arm(finishIntro, INTRO_MS);
    }
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        hiddenAt = Date.now();
        phaseLeft = Math.max(0, phaseEnds - Date.now());
        root.classList.add("mf-logo-paused");
        clearTimers();
      } else {
        if (hiddenAt) cycleStarted += Date.now() - hiddenAt;
        hiddenAt = 0;
        root.classList.remove("mf-logo-paused");
        if (reduced()) return;
        if (phaseFn && (root.classList.contains("mf-logo-fade") || root.classList.contains("mf-logo-play"))) {
          phaseEnds = Date.now() + phaseLeft;
          if (root.classList.contains("mf-logo-fade")) fadeTimer = window.setTimeout(phaseFn, phaseLeft);
          else introTimer = window.setTimeout(phaseFn, phaseLeft);
        } else {
          startSweep();
          scheduleReplay();
        }
      }
    });
    if (reduce && reduce.addEventListener) {
      reduce.addEventListener("change", function () {
        if (!reduced()) return;
        clearTimers();
        root.classList.remove("mf-logo-play");
        root.classList.remove("mf-logo-fade");
        root.classList.remove("mf-logo-sweep");
      });
    }
  })();

})();
