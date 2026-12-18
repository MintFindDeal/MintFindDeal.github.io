/* MintFind deals email sign-up (Mondays and Thursdays).
   Handles the home-page box, a dismissible in-feed card in deal lists, and
   the footer form on every page. Submits a pending request to the public
   subscribers table only. No email is sent from this file, and no Brevo
   key is used in the browser. Confirmation and a later sync to Brevo are
   server-side steps, switched off until keys exist.

   The consent wording here must match the checkbox label and the database
   check constraint, character for character. */
(function () {
  "use strict";

  var CONSENT_TEXT = "Email me the best deals twice a week, on Mondays and Thursdays. Unsubscribe any time.";
  var SUCCESS = "Thank you. We\u2019ve recorded your request. We\u2019ll send a short email to confirm before the first send, and you can unsubscribe at any time.";
  var REPEAT_TITLE = "You\u2019re already signed up.";
  var REPEAT_BODY = "That email address is already on our list. Check your inbox and spam folder for our confirmation email, or look out for our deals on Mondays and Thursdays. If you unsubscribed and would like to rejoin, write to hello@mintfind.co.uk.";
  var REPEAT_RETRY = "Use a different email address";
  var UNAVAILABLE = "The deals email isn\u2019t taking sign-ups just yet. Please try again later, or write to hello@mintfind.co.uk.";
  var RATE = "Please wait a moment before trying again.";
  var EMAIL_ERROR = "Please enter a valid email address.";
  var CONSENT_ERROR = "Please tick the box if you\u2019d like the deals email.";
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var MIN_MS = 1500;
  var COOLDOWN_MS = 30000;
  var DISMISS_KEY = "mintfind.newsletter.infeed-hidden";
  var INFEED_AFTER = 6;
  var PREFIX = { home: "newsletter", footer: "newsletter-footer", infeed: "newsletter-infeed" };
  var HEADING_ID = { home: "newsletter-heading", footer: "newsletter-footer-heading", infeed: "newsletter-infeed-heading" };
  var CATEGORIES = [
    ["clothing", "Clothing & Shoes"],
    ["home", "Home & Furniture"],
    ["electricals", "Electricals"],
    ["jewellery", "Jewellery & Watches"],
    ["outdoor", "Outdoor & Camping"],
    ["travel", "Travel & Holiday"],
    ["sports", "Sports & Fitness"],
    ["beauty", "Beauty & Hair"],
    ["office", "Office"]
  ];

  function config() {
    var c = window.MINTFIND_CONFIG || {};
    var url = String(c.SUPABASE_URL || "").replace(/\/+$/, "");
    var key = String(c.SUPABASE_ANON_KEY || "");
    if (!url || !key) return null;
    return { url: url, key: key };
  }

  function $(root, sel) { return root.querySelector(sel); }

  function setError(input, message, errorEl) {
    if (!input) return;
    if (message) {
      input.setAttribute("aria-invalid", "true");
      if (errorEl) {
        errorEl.hidden = false;
        errorEl.textContent = message;
        input.setAttribute("aria-describedby", errorEl.id);
      }
    } else {
      input.removeAttribute("aria-invalid");
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = "";
        input.removeAttribute("aria-describedby");
      }
    }
  }

  function setStatus(form, message, kind) {
    var status = $(form, ".newsletter-status");
    if (!status) return;
    status.textContent = message || "";
    status.classList.toggle("is-ok", kind === "ok");
    status.classList.toggle("is-error", kind === "error");
    if (kind === "error") status.setAttribute("role", "alert");
    else status.setAttribute("role", "status");
  }

  function validEmail(value) {
    var email = String(value || "").trim();
    return email.length <= 254 && EMAIL_RE.test(email);
  }

  function selectedCategories(form) {
    var boxes = form.querySelectorAll('input[name="categories"]:checked');
    var allowed = {};
    var i;
    for (i = 0; i < CATEGORIES.length; i++) allowed[CATEGORIES[i][0]] = true;
    var out = [];
    for (i = 0; i < boxes.length; i++) {
      var value = boxes[i].value;
      if (allowed[value] && out.indexOf(value) === -1) out.push(value);
    }
    return out;
  }

  function categoriesMarkup(prefix) {
    var hintId = prefix + "-cats-hint";
    var chips = "";
    var i;
    for (i = 0; i < CATEGORIES.length; i++) {
      var key = CATEGORIES[i][0];
      var label = CATEGORIES[i][1];
      var id = prefix + "-cat-" + key;
      chips += '<li><label for="' + id + '"><input id="' + id + '" type="checkbox" name="categories" value="' + key + '"><span>' + label + "</span></label></li>";
    }
    return (
      '<details class="newsletter-cats">' +
        '<summary>Choose categories <span class="newsletter-cats-optional">(optional)</span></summary>' +
        '<fieldset class="newsletter-cats-fieldset">' +
          '<legend class="visually-hidden">Categories to include in the email</legend>' +
          '<p class="newsletter-cats-hint" id="' + hintId + '">Leave these unticked to get all deals.</p>' +
          '<ul class="newsletter-cats-list">' + chips + "</ul>" +
        "</fieldset>" +
      "</details>"
    );
  }

  function bind(form) {
    if (!form || form.getAttribute("data-newsletter-bound") === "1") return;
    form.setAttribute("data-newsletter-bound", "1");
    form.setAttribute("novalidate", "");
    form.dataset.readyAt = String(Date.now());

    var emailInput = $(form, 'input[name="email"]');
    var consentInput = $(form, 'input[name="consent"]');
    var emailError = $(form, ".newsletter-email-error");
    var consentError = $(form, ".newsletter-consent-error");
    var button = $(form, 'button[type="submit"]');
    var card = form.closest(".newsletter-card") || form;

    function clearFieldErrors() {
      setError(emailInput, "", emailError);
      setError(consentInput, "", consentError);
    }

    if (emailInput) {
      emailInput.addEventListener("input", function () {
        if (emailInput.getAttribute("aria-invalid") === "true" && validEmail(emailInput.value)) {
          setError(emailInput, "", emailError);
        }
      });
    }
    if (consentInput) {
      consentInput.addEventListener("change", function () {
        if (consentInput.checked) setError(consentInput, "", consentError);
      });
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      clearFieldErrors();
      setStatus(form, "", "");

      var email = emailInput ? emailInput.value.trim() : "";
      var honeypot = $(form, 'input[name="company"]');
      var sourceInput = $(form, 'input[name="source"]');
      var raw = sourceInput ? sourceInput.value : "";
      var source = PREFIX[raw] ? raw : "home";
      var ok = true;

      if (!validEmail(email)) {
        setError(emailInput, EMAIL_ERROR, emailError);
        ok = false;
      }
      if (!consentInput || !consentInput.checked) {
        setError(consentInput, CONSENT_ERROR, consentError);
        ok = false;
      }
      if (!ok) {
        var first = form.querySelector('[aria-invalid="true"]');
        if (first) first.focus();
        return;
      }

      /* Honeypot: pretend it worked, and do not send anything. */
      if (honeypot && String(honeypot.value || "").trim() !== "") {
        showSuccess(form, card, button);
        return;
      }

      /* Too-fast submit is likely a bot; same success, no request. */
      var readyAt = Number(form.dataset.readyAt || 0);
      if (readyAt && Date.now() - readyAt < MIN_MS) {
        showSuccess(form, card, button);
        return;
      }

      var codesUnlock = form.getAttribute("data-codes-unlock") === "1";
      var last = 0;
      try { last = Number(sessionStorage.getItem("mintfind.newsletter.last") || 0); } catch (e) { last = 0; }
      if (!codesUnlock && last && Date.now() - last < COOLDOWN_MS) {
        setStatus(form, RATE, "error");
        return;
      }

      var cfg = config();
      if (!cfg) {
        setStatus(form, UNAVAILABLE, "error");
        return;
      }

      if (button) {
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
      }

      fetch(cfg.url + "/rest/v1/subscribers", {
        method: "POST",
        headers: {
          "apikey": cfg.key,
          "Authorization": "Bearer " + cfg.key,
          "Content-Type": "application/json",
          "Accept": "application/json",
          "Prefer": "return=minimal"
        },
        body: JSON.stringify({
          email: email,
          consent_text: CONSENT_TEXT,
          source: source,
          categories: selectedCategories(form)
        })
      }).then(function (res) {
        /* 201 = inserted: show the thank-you. 409 = this address is already
           on the list: say so plainly and point to the confirmation email,
           instead of repeating the thank-you. The message does not say
           whether the address is pending, confirmed or unsubscribed. */
        if (res.ok || res.status === 409) {
          try { sessionStorage.setItem("mintfind.newsletter.last", String(Date.now())); } catch (e) { /* private mode */ }
          /* Discount codes: a new sign-up or an address already on the list unlocks the codes.
             The thank-you and the "already signed up" note stay on the other forms. */
          if (form.getAttribute("data-codes-unlock") === "1") {
            notifySubscribed(form, res.status === 409 ? "repeat" : "created");
            if (button) {
              button.disabled = false;
              button.removeAttribute("aria-busy");
            }
            return;
          }
          if (res.status === 409) showRepeat(form, card, button);
          else showSuccess(form, card, button);
          return;
        }
        setStatus(form, res.status === 429 || res.status === 400 ? RATE : UNAVAILABLE, "error");
        if (button) {
          button.disabled = false;
          button.removeAttribute("aria-busy");
        }
      }).catch(function () {
        setStatus(form, UNAVAILABLE, "error");
        if (button) {
          button.disabled = false;
          button.removeAttribute("aria-busy");
        }
      });
    });
  }

  function notifySubscribed(form, status) {
    try {
      form.dispatchEvent(new CustomEvent("mintfind-newsletter", { bubbles: true, detail: { status: status } }));
    } catch (e) { /* ignore */ }
  }

  function showSuccess(form, card, button) {
    if (card) card.classList.add("is-success");
    form.hidden = true;
    var done = (card || form.parentNode) && (card || form.parentNode).querySelector(".newsletter-success");
    if (done) {
      done.hidden = false;
      if (!done.textContent.trim()) done.textContent = SUCCESS;
      if (typeof done.focus === "function") {
        done.setAttribute("tabindex", "-1");
        done.focus();
      }
    } else {
      setStatus(form, SUCCESS, "ok");
      form.hidden = false;
    }
    if (button) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
    rememberDismissed();
  }

  /* Shown when the address is already on the list (HTTP 409). It has its own
     element so it never reuses the thank-you text, and a button to try
     another address. Built here so every form (home, footer, in-feed) gets it. */
  function showRepeat(form, card, button) {
    var host = card || form.parentNode;
    var note = host && host.querySelector(".newsletter-repeat");
    if (!note) {
      note = document.createElement("div");
      note.className = "newsletter-repeat";
      note.setAttribute("role", "status");
      note.setAttribute("aria-live", "polite");
      var title = document.createElement("p");
      title.className = "newsletter-repeat-title";
      title.textContent = REPEAT_TITLE;
      var body = document.createElement("p");
      body.className = "newsletter-repeat-body";
      body.textContent = REPEAT_BODY;
      var retry = document.createElement("button");
      retry.type = "button";
      retry.className = "newsletter-repeat-retry";
      retry.textContent = REPEAT_RETRY;
      retry.addEventListener("click", function () {
        note.hidden = true;
        if (host) host.classList.remove("is-repeat");
        form.hidden = false;
        var email = $(form, 'input[name="email"]');
        if (email) { email.value = ""; email.focus(); }
        try { sessionStorage.removeItem("mintfind.newsletter.last"); } catch (e) { /* private mode */ }
      });
      note.appendChild(title);
      note.appendChild(body);
      note.appendChild(retry);
      if (form.nextSibling) form.parentNode.insertBefore(note, form.nextSibling);
      else form.parentNode.appendChild(note);
    }
    if (host) host.classList.add("is-repeat");
    form.hidden = true;
    note.hidden = false;
    note.setAttribute("tabindex", "-1");
    if (typeof note.focus === "function") note.focus();
    if (button) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
    rememberDismissed();
  }

  function isDismissed() {
    try { return localStorage.getItem(DISMISS_KEY) === "1"; } catch (e) { return false; }
  }

  function rememberDismissed() {
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch (e) { /* private mode */ }
  }

  function footerMarkup() {
    return (
      '<div class="newsletter-footer-grid">' +
        '<div class="newsletter-copy">' +
          '<p class="eyebrow">Deals email</p>' +
          '<h2 id="newsletter-footer-heading">The best deals, twice a week.</h2>' +
          '<p>Deals starting at 15% off, sent on Mondays and Thursdays. You can unsubscribe at any time.</p>' +
        "</div>" +
        formMarkup("footer") +
      "</div>"
    );
  }

  function formMarkup(source) {
    var prefix = PREFIX[source] || PREFIX.home;
    var heading = HEADING_ID[source] || HEADING_ID.home;
    return (
      '<div class="newsletter-card">' +
        '<form class="newsletter-form" method="post" action="#" data-source="' + source + '" aria-describedby="' + heading + '">' +
          '<input type="hidden" name="source" value="' + source + '">' +
          '<div class="newsletter-pot" aria-hidden="true">' +
            '<label for="' + prefix + '-company">Company</label>' +
            '<input id="' + prefix + '-company" name="company" type="text" tabindex="-1" autocomplete="off">' +
          "</div>" +
          '<div class="field">' +
            '<label for="' + prefix + '-email"><span>Your email</span></label>' +
            '<input id="' + prefix + '-email" name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" maxlength="254" required>' +
            '<p class="newsletter-email-error" id="' + prefix + '-email-error" hidden></p>' +
          "</div>" +
          categoriesMarkup(prefix) +
          '<div class="newsletter-consent">' +
            '<input id="' + prefix + '-consent" name="consent" type="checkbox" value="yes" required>' +
            '<label for="' + prefix + '-consent">' +
              '<span>' + CONSENT_TEXT + '</span> ' +
              '<a href="/privacy/#newsletter">Privacy policy</a>.' +
            "</label>" +
            '<p class="newsletter-consent-error" id="' + prefix + '-consent-error" hidden></p>' +
          "</div>" +
          '<button class="primary" type="submit">Subscribe</button>' +
          '<p class="newsletter-status" role="status"></p>' +
        "</form>" +
        '<p class="newsletter-success" role="status" hidden>' + SUCCESS + "</p>" +
      "</div>"
    );
  }

  function infeedMarkup() {
    return (
      '<li class="newsletter-infeed">' +
        '<div class="newsletter-infeed-card">' +
          '<button class="newsletter-infeed-dismiss" type="button" aria-label="Hide this sign-up">&times;</button>' +
          '<p class="eyebrow">Deals email</p>' +
          '<h2 id="newsletter-infeed-heading">Want the best deals, twice a week?</h2>' +
          '<p class="newsletter-infeed-lede">A short list of deals starting at 15% off, sent on Mondays and Thursdays. You can unsubscribe at any time.</p>' +
          formMarkup("infeed") +
        "</div>" +
      "</li>"
    );
  }

  function placeInfeed(grid) {
    if (!grid) return;
    var existing = grid.querySelector(":scope > .newsletter-infeed");
    if (isDismissed()) {
      if (existing) existing.remove();
      return;
    }
    var cards = grid.querySelectorAll(":scope > .deal-card:not([aria-hidden])");
    if (cards.length < INFEED_AFTER) {
      if (existing) existing.remove();
      return;
    }
    var after = cards[INFEED_AFTER - 1];
    if (existing) {
      if (existing.previousElementSibling !== after) after.after(existing);
      return;
    }
    var wrap = document.createElement("div");
    wrap.innerHTML = infeedMarkup();
    var li = wrap.firstElementChild;
    after.after(li);
    bind(li.querySelector("form"));
    var hide = li.querySelector(".newsletter-infeed-dismiss");
    if (hide) {
      hide.addEventListener("click", function () {
        rememberDismissed();
        li.remove();
      });
    }
  }

  function injectFooter() {
    if (document.getElementById("newsletter-footer")) return;
    var footer = document.querySelector(".site-footer .wrap");
    var base = footer && footer.querySelector(".footer-base");
    if (!footer || !base) return;
    var aside = document.createElement("aside");
    aside.id = "newsletter-footer";
    aside.className = "newsletter-footer";
    aside.setAttribute("aria-labelledby", "newsletter-footer-heading");
    aside.innerHTML = footerMarkup();
    footer.insertBefore(aside, base);
  }

  injectFooter();
  document.querySelectorAll("form.newsletter-form").forEach(bind);

  window.MintFindNewsletter = {
    bind: bind,
    placeInfeed: placeInfeed,
    formMarkup: formMarkup,
    consentText: CONSENT_TEXT,
    repeatText: REPEAT_TITLE + " " + REPEAT_BODY
  };
})();
