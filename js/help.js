/* MintFind help panel. Static shortcuts and answers only: no tracking and no external requests.
   Discount codes are never shown here; /codes/ keeps its own email sign-up gate. */
(function () {
  "use strict";
  if (document.getElementById("mf-help-button")) return;

  var SVG = "http://www.w3.org/2000/svg";
  var icons = {
    help: "M21 11.5a8.4 8.4 0 0 1-9 8.5 9.6 9.6 0 0 1-4-.9L3 21l1.9-4.6A8.3 8.3 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z",
    deals: "M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.9z",
    codes: "M20 12l-8 8-9-9V3h8zM7.5 7.5h.01",
    flights: "M3 13.5 21 8l-5.2 9.2-2.2-4.2-4.6 1.6 1.2-2.6z",
    car: "M4 15v-3l2-5h12l2 5v3M4 15h16M7 15v2M17 15v2M6.5 12h11",
    categories: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
    check: "M12 3l8 3v6c0 5-3.4 7.7-8 9-4.6-1.3-8-4-8-9V6zM8.5 12l2.4 2.4 4.6-4.8",
    email: "M3 5h18v14H3zM3 6l9 7 9-7",
    contact: "M4 5h16v11H9l-5 4zM8 10h.01M12 10h.01M16 10h.01",
    close: "M6 6l12 12M18 6 6 18",
    next: "M9 5l7 7-7 7"
  };

  var shortcuts = [
    ["Today’s best deals", "/deals/?sort=discount", "deals"],
    ["Discount codes", "/codes/", "codes"],
    ["Search flights", "/deals/?category=travel&tab=flights", "flights"],
    ["Car hire", "/deals/?category=travel&tab=car_hire", "car"],
    ["Browse categories", "/#categories", "categories"],
    ["How we check deals", "/how-we-price/", "check"],
    ["Get deals by email", "/#newsletter", "email"],
    ["Contact us", "mailto:hello@mintfind.co.uk", "contact"]
  ];

  var faqs = [
    ["Why do some deals say Ad?", "Some links are affiliate links and are labelled Ad. If you buy or book through one, we may earn a commission. This does not change the price you pay."],
    ["How do discount codes work?", "Join the deals email to reveal the codes on the Codes page. Tap a code to copy it and open the shop, and check the shop’s terms before you pay."],
    ["How do you pick deals?", "We list a deal when its price is at least 15% below the reference price we hold for that item. We never measure a discount against an RRP. Prices are checked regularly, but they can change, so always check the retailer’s page before you pay."],
    ["When is the deals email sent?", "We send the deals email on Mondays and Thursdays. You can unsubscribe at any time."],
    ["Do I book or buy through MintFind?", "No. You buy or book directly with the retailer or travel partner."]
  ];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function icon(name) {
    var s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "1.7");
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    var p = document.createElementNS(SVG, "path");
    p.setAttribute("d", icons[name]);
    s.appendChild(p);
    return s;
  }

  var button = el("button", "mf-help-button");
  button.type = "button";
  button.id = "mf-help-button";
  button.setAttribute("aria-label", "Help");
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", "mf-help-dialog");
  button.appendChild(icon("help"));

  var dialog = el("dialog", "mf-help-dialog");
  dialog.id = "mf-help-dialog";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "mf-help-title");

  var head = el("div", "mf-help-head");
  var title = el("h2", "", "How can we help?");
  title.id = "mf-help-title";
  var closeButton = el("button", "mf-help-close");
  closeButton.type = "button";
  closeButton.setAttribute("aria-label", "Close help");
  closeButton.appendChild(icon("close"));
  head.appendChild(title);
  head.appendChild(closeButton);
  dialog.appendChild(head);

  var body = el("div", "mf-help-body");

  /* Phase 2: add the conversational message area and text input inside this container,
     above the shortcuts. It stays empty and hidden in Phase 1. */
  var conversation = el("div", "mf-help-conversation");
  conversation.id = "mf-help-conversation";
  conversation.hidden = true;
  body.appendChild(conversation);

  body.appendChild(el("p", "mf-help-intro", "Choose where you’d like to go, or open a question below."));
  var list = el("ul", "mf-help-links");
  shortcuts.forEach(function (s) {
    var li = el("li");
    var a = el("a", "mf-help-link");
    a.href = s[1];
    var ic = el("span", "mf-help-icon");
    ic.appendChild(icon(s[2]));
    a.appendChild(ic);
    a.appendChild(el("span", "mf-help-label", s[0]));
    var next = icon("next");
    next.setAttribute("class", "mf-help-next");
    a.appendChild(next);
    a.addEventListener("click", function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
      var url = new URL(a.href, location.href);
      var tab = url.origin === location.origin ? url.searchParams.get("tab") : null;
      var target = tab ? document.getElementById("ts-tab-" + tab) : null;
      if (target && location.pathname === url.pathname &&
          new URLSearchParams(location.search).get("category") === "travel" &&
          target.offsetParent !== null) {
        e.preventDefault();
        close();
        history.replaceState(null, "", url.pathname + url.search);
        target.click();
        return;
      }
      close();
      if (url.origin === location.origin && url.pathname === location.pathname && url.hash &&
          url.search === location.search) {
        var anchor = document.getElementById(url.hash.slice(1));
        if (anchor) {
          /* Move keyboard and screen-reader focus to the chosen section after closing. */
          setTimeout(function () {
            if (!anchor.hasAttribute("tabindex")) {
              anchor.setAttribute("tabindex", "-1");
              anchor.addEventListener("blur", function () { anchor.removeAttribute("tabindex"); }, { once: true });
            }
            anchor.focus({ preventScroll: true });
          }, 0);
        }
      }
    });
    li.appendChild(a);
    list.appendChild(li);
  });
  body.appendChild(list);

  var faqTitle = el("h3", "mf-help-subtitle", "Common questions");
  body.appendChild(faqTitle);
  var faqList = el("div", "mf-help-faqs");
  faqs.forEach(function (f) {
    var d = el("details", "mf-help-faq");
    d.appendChild(el("summary", "", f[0]));
    d.appendChild(el("p", "", f[1]));
    faqList.appendChild(d);
  });
  body.appendChild(faqList);
  dialog.appendChild(body);

  var opener = null;
  var previousOverflow = "";
  function isOpen() { return dialog.open || dialog.hasAttribute("open"); }

  function focusable() {
    return Array.prototype.filter.call(
      dialog.querySelectorAll('a[href], button:not([disabled]), summary, input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      function (n) { return !n.closest("[hidden]") && n.getClientRects().length > 0; }
    );
  }

  function open() {
    if (isOpen()) return;
    opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : button;
    previousOverflow = document.documentElement.style.overflow;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    document.documentElement.style.overflow = "hidden";
    button.setAttribute("aria-expanded", "true");
    closeButton.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen()) return;
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
    else dialog.removeAttribute("open");
    document.documentElement.style.overflow = previousOverflow;
    button.setAttribute("aria-expanded", "false");
    var back = opener && document.contains(opener) ? opener : button;
    back.focus({ preventScroll: true });
    opener = null;
  }

  button.addEventListener("click", open);
  closeButton.addEventListener("click", close);
  dialog.addEventListener("cancel", function (e) {
    e.preventDefault();
    close();
  });
  dialog.addEventListener("close", function () {
    /* If the browser itself closes the dialog, restore the page too. */
    if (!dialog.hasAttribute("open") && button.getAttribute("aria-expanded") === "true") {
      document.documentElement.style.overflow = previousOverflow;
      button.setAttribute("aria-expanded", "false");
      var back = opener && document.contains(opener) ? opener : button;
      back.focus({ preventScroll: true });
      opener = null;
    }
  });
  dialog.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab") return;
    var items = focusable();
    if (!items.length) { e.preventDefault(); return; }
    var first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      e.preventDefault();
      first.focus();
    }
  });
  dialog.addEventListener("click", function (e) {
    if (e.target !== dialog) return;
    var r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  });

  /* Keep the button above any fixed navigation bar at the bottom of the screen. */
  function position() {
    var offset = 0;
    Array.prototype.forEach.call(document.querySelectorAll("nav, [role=navigation], [data-bottom-nav]"), function (n) {
      if (dialog.contains(n)) return;
      var cs = getComputedStyle(n);
      if (cs.position !== "fixed" || cs.display === "none" || cs.visibility === "hidden") return;
      var r = n.getBoundingClientRect();
      if (r.height > 0 && r.bottom >= window.innerHeight - 24 && r.top > window.innerHeight / 2) {
        offset = Math.max(offset, window.innerHeight - r.top);
      }
    });
    button.style.bottom = offset ? (Math.ceil(offset) + 12) + "px" : "";
    document.body.style.paddingBottom = offset ? (Math.ceil(offset) + 88) + "px" : "";
  }

  function init() {
    document.body.appendChild(button);
    document.body.appendChild(dialog);
    document.body.classList.add("mf-has-help");
    position();
    window.addEventListener("resize", position);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();