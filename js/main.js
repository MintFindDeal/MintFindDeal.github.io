(function () {
  "use strict";

  var root = document.documentElement;
  var config = window.MINTFIND_CONFIG || {};

  /* ---- Contact address ---- */
  var PLACEHOLDER = "CONTACT_EMAIL";
  var email = String(config.CONTACT_EMAIL || PLACEHOLDER).trim();
  var isReal = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email !== PLACEHOLDER;

  document.querySelectorAll("[data-contact-link]").forEach(function (el) {
    el.textContent = email;
    if (el.tagName === "A") {
      el.setAttribute("href", "mailto:" + email);
    }
  });
  document.querySelectorAll("[data-contact-todo]").forEach(function (el) {
    el.hidden = isReal;
  });

  /* ---- Launch note (opens the visitor's own email app; nothing is stored) ---- */
  var form = document.getElementById("waitlist-form");
  if (form) {
    form.setAttribute("action", "mailto:" + email);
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
        "mailto:" + email + "?subject=" + encodeURIComponent("MintFind launch note") + "&body=" + encodeURIComponent(body);
      if (status) {
        status.textContent = isReal
          ? "Your email app should open with a message to " + email + ". If it does not, write to that address and ask for the launch note. Nothing is stored on this website."
          : "The contact address is still the CONTACT_EMAIL placeholder in js/config.js, so this note has nowhere real to go yet. Your email app may still open.";
      }
    });
  }

  /* ---- Light and dark mode (same two palettes as the app). Dark unless the visitor picks light. ---- */
  var THEME_KEY = "mintfind.theme";
  var themeButton = document.querySelector(".theme-toggle");
  function syncThemeButton() {
    if (!themeButton) return;
    var light = root.getAttribute("data-theme") === "light";
    themeButton.setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode");
    themeButton.setAttribute("aria-pressed", light ? "true" : "false");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", light ? "#FAF8F4" : "#0E0E0C");
  }
  if (themeButton) {
    themeButton.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
      root.setAttribute("data-theme", next);
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* private mode: keep it for this visit only */ }
      syncThemeButton();
    });
    syncThemeButton();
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
})();
