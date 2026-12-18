/* MintFind share. Lets a visitor send a deal to friends and family.

   What is shared is always the MintFind deal page (/deal/?s=slug), never the retailer's or an
   affiliate link. On phones and any browser with the Web Share API the system share sheet opens.
   Everywhere else the link is copied and a small "Link copied" message is announced. */
(function (root) {
  "use strict";

  var doc = root.document;
  var SVG = "http://www.w3.org/2000/svg";

  /* The canonical, shareable page for a deal. */
  function dealUrl(d) {
    var origin = (root.location && root.location.origin && root.location.origin !== "null") ? root.location.origin : "https://mintfind.co.uk";
    var q = d && d.slug ? "s=" + encodeURIComponent(d.slug) : d && d.id ? "id=" + encodeURIComponent(d.id) : "";
    return origin + "/deal/" + (q ? "?" + q : "");
  }

  /* ---- Toast: one polite live region, created up front so screen readers pick the text up ---- */
  var toast = null, toastTimer = 0;
  function ensureToast() {
    if (toast || !doc) return toast;
    toast = doc.createElement("div");
    toast.className = "toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    toast.setAttribute("aria-atomic", "true");
    doc.body.appendChild(toast);
    return toast;
  }
  function say(message, ms) {
    var t = ensureToast();
    if (!t) return;
    root.clearTimeout(toastTimer);
    t.textContent = "";
    /* A short pause lets the empty-to-text change be announced even for the same words twice. */
    root.setTimeout(function () {
      t.textContent = message;
      t.classList.add("toast-on");
      toastTimer = root.setTimeout(function () { t.classList.remove("toast-on"); t.textContent = ""; }, ms || 2600);
    }, 30);
  }

  function copyText(text) {
    if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText && root.isSecureContext !== false) {
      return root.navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = doc.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
        doc.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        var ok = doc.execCommand && doc.execCommand("copy");
        doc.body.removeChild(ta);
        ok ? resolve() : reject(new Error("copy failed"));
      } catch (e) { reject(e); }
    });
  }

  /* Share a deal by its MintFind page. Resolves with "shared", "copied" or "cancelled". */
  function share(d) {
    var url = dealUrl(d);
    var title = String(d && d.title || "A deal on MintFind");
    function copy() {
      return copyText(url).then(function () { say("Link copied"); return "copied"; }, function () {
        say("Could not copy. The link is " + url, 7000);
        return "failed";
      });
    }
    var nav = root.navigator;
    if (nav && typeof nav.share === "function") {
      var data = { title: title, text: "Found on MintFind: " + title, url: url };
      if (typeof nav.canShare === "function") { try { if (!nav.canShare(data)) return copy(); } catch (e) { /* try anyway */ } }
      return nav.share(data).then(function () { return "shared"; }, function (err) {
        if (err && err.name === "AbortError") return "cancelled"; /* they closed the share sheet: say nothing */
        return copy();
      });
    }
    return copy();
  }

  /* Outline share icon (arrow out of a tray), drawn like the heart: stroke only. */
  function icon() {
    var s = doc.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    var p = doc.createElementNS(SVG, "path");
    p.setAttribute("d", "M12 15V3.5M7.5 8 12 3.5 16.5 8M5 12.5v6.2c0 .7.6 1.3 1.3 1.3h11.4c.7 0 1.3-.6 1.3-1.3v-6.2");
    s.appendChild(p);
    return s;
  }

  function label(d) { return "Share " + String(d && d.title || "this deal"); }

  /* Round icon button for a deal card. `withHeart` moves it left to sit beside the heart. */
  function iconButton(d, withHeart) {
    var b = doc.createElement("button");
    b.type = "button";
    b.className = "share-btn" + (withHeart ? " share-btn-with-heart" : "");
    b.setAttribute("aria-label", label(d));
    b.appendChild(icon());
    b.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); share(d); });
    return b;
  }

  /* Full "Share this deal" button for a deal page. */
  function pageButton(d) {
    var b = doc.createElement("button");
    b.type = "button";
    b.className = "share-deal share-deal-quiet";
    b.setAttribute("aria-label", label(d));
    b.appendChild(icon());
    var t = doc.createElement("span");
    t.textContent = "Share this deal";
    b.appendChild(t);
    b.addEventListener("click", function () { share(d); });
    return b;
  }

  /* Share any MintFind page (for example a discount code). The URL must be a page on
     this site, never a retailer or affiliate link. */
  function shareLink(opts) {
    opts = opts || {};
    var url = String(opts.url || "");
    var title = String(opts.title || "MintFind");
    var text = String(opts.text || title);
    function copy() {
      return copyText(url).then(function () { say("Link copied"); return "copied"; }, function () {
        say("Could not copy. The link is " + url, 7000);
        return "failed";
      });
    }
    var nav = root.navigator;
    if (nav && typeof nav.share === "function") {
      var data = { title: title, text: text, url: url };
      if (typeof nav.canShare === "function") { try { if (!nav.canShare(data)) return copy(); } catch (e) { /* try anyway */ } }
      return nav.share(data).then(function () { return "shared"; }, function (err) {
        if (err && err.name === "AbortError") return "cancelled";
        return copy();
      });
    }
    return copy();
  }

  function iconButtonForLink(opts) {
    var b = doc.createElement("button");
    b.type = "button";
    b.className = "share-btn";
    b.setAttribute("aria-label", String(opts && opts.label || "Share this page"));
    b.appendChild(icon());
    b.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); shareLink(opts || {}); });
    return b;
  }

  var api = { dealUrl: dealUrl, share: share, shareLink: shareLink, iconButton: iconButton, iconButtonForLink: iconButtonForLink, pageButton: pageButton, say: say, copyText: copyText };
  root.MintFindShare = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
