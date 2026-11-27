(function () {
  "use strict";

  var PLACEHOLDER = "CONTACT_EMAIL";
  var config = window.MINTFIND_CONFIG || {};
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
      var body = [
        "Please tell me when MintFind is available.",
        "",
        "Email: " + from,
        "Phone: " + platform
      ].join("\n");
      window.location.href =
        "mailto:" +
        email +
        "?subject=" +
        encodeURIComponent("MintFind launch note") +
        "&body=" +
        encodeURIComponent(body);
      if (status) {
        status.textContent = isReal
          ? "Your email app should open with a message to " +
            email +
            ". If it does not, write to that address and ask for the launch note. Nothing is stored on this website."
          : "The contact address is still the CONTACT_EMAIL placeholder in js/config.js, so this note has nowhere real to go yet. Your email app may still open.";
      }
    });
  }

  var menu = document.querySelector(".nav-details");
  if (menu) {
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        menu.open = false;
      }
    });
    menu.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        if (window.matchMedia("(max-width: 980px)").matches) {
          menu.open = false;
        }
      });
    });
  }
})();
