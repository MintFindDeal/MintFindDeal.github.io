/* MintFind deal detail: the same flow as the app. The card leads here;
   View deal opens the retailer's page in a new tab. Dunelm shortlist deals use
   ordinary (non-affiliate) links. eBay and Amazon shortlist deals use tracked
   affiliate links built at display time from a plain URL. */
(function () {
  "use strict";

  var root = document.getElementById("deal-detail");
  if (!root) return;

  var params = new URLSearchParams(window.location.search);
  var slug = params.get("s");
  var id = params.get("id");
  var gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

  function money(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isFinite(n) ? gbp.format(n) : null;
  }
  function mark(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return null;
    var pct = Math.round(n);
    return { text: "\u2212" + pct + "%", label: pct + "% off" };
  }
  function badgeEl(spec) {
    if (!spec) return null;
    return h("span", { class: "deal-badge", "aria-label": spec.label, text: spec.text });
  }
  function extrasEl(uc) {
    if (!uc) return null;
    var bits = [];
    if (uc.postage != null) bits.push(h("span", { class: "deal-postage", text: uc.postage === 0 ? "Free postage" : "+ " + money(uc.postage) + " postage" }));
    if (uc.buyerFee) bits.push(h("span", { class: "deal-postage", text: "+ " + money(uc.buyerFee) + " eBay Buyer Protection fee" }));
    if (!bits.length) return null;
    return bits.length === 1 ? bits[0] : h("span", { class: "deal-extras" }, bits);
  }
  function usedRefEl(d, uc) {
    var bits = ["New: " + money(uc.newPrice)];
    if (uc.newDelivery != null && uc.newDelivery > 0) bits[0] += " + " + money(uc.newDelivery) + " delivery";
    var who = String((d && d.retailer) || "Seller").trim() || "Seller";
    return h("p", { class: "deal-newref" }, [
      bits[0] + " at ",
      h("a", { href: uc.url, target: "_blank", rel: "noopener noreferrer", "aria-label": "See the new price at " + uc.retailer + ". Opens in a new tab." }, [uc.retailer]),
      ", checked " + uc.checked + ". " + who + " price checked " + uc.usedChecked + "."
    ]);
  }
  function safeUrl(u) {
    try { var x = new URL(u); return x.protocol === "https:" || x.protocol === "http:"; } catch (e) { return false; }
  }
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }

  /* Link previews. The page is drawn in the browser, so these tags are updated once the deal is
     known: that covers search engines and apps that run scripts. Chat apps that read only the raw
     HTML will show the general MintFind card instead. Never an affiliate link: the canonical
     address is this MintFind deal page. Amazon deals: no price text and no image. */
  function setMeta(selector, attr, value) {
    var el = document.querySelector(selector);
    if (el) el.setAttribute(attr, value);
  }
  function setShareMeta(d, x) {
    var pageUrl = window.MintFindShare ? window.MintFindShare.dealUrl(d) : window.location.href;
    var title = x.title + " \u2014 MintFind";
    var text;
    if (x.amazon) text = "A deal of at least 15% off on Amazon, found by MintFind. See today's price on Amazon. Prices change.";
    else if (x.uc) text = (x.sale ? x.sale + " used" : "Used") + (x.retailer ? " at " + x.retailer : "") + ", " + x.uc.pct + "% below the same model new. Checked by MintFind; prices may have changed.";
    else text = (x.sale ? x.sale : "A deal") + (x.retailer ? " at " + x.retailer : "") + (x.badge ? ", " + x.badge.label : "") + ". Checked by MintFind; prices may have changed.";
    var img = "";
    if (!x.amazon && x.image) img = x.image.charAt(0) === "/" ? window.location.origin + x.image : (safeUrl(x.image) ? x.image : "");
    setMeta('meta[name="description"]', "content", text);
    setMeta('link[rel="canonical"]', "href", pageUrl);
    setMeta('meta[name="robots"]', "content", "index, follow");
    setMeta('meta[property="og:title"]', "content", title);
    setMeta('meta[property="og:description"]', "content", text);
    setMeta('meta[property="og:url"]', "content", pageUrl);
    setMeta('meta[property="og:type"]', "content", "article");
    setMeta('meta[name="twitter:title"]', "content", title);
    setMeta('meta[name="twitter:description"]', "content", text);
    if (img) {
      setMeta('meta[property="og:image"]', "content", img);
      setMeta('meta[name="twitter:image"]', "content", img);
      setMeta('meta[property="og:image:alt"]', "content", x.title);
      var w = document.querySelector('meta[property="og:image:width"]'); if (w) w.remove();
      var hh = document.querySelector('meta[property="og:image:height"]'); if (hh) hh.remove();
    }
  }

  function render(d) {
    var aff = window.MintFindAffiliate;
    var amazon = !!(aff && aff.isAmazonDeal(d));
    var affiliate = aff ? aff.isAffiliateDeal(d) : (!d.slug && !!(d.affiliate_url && safeUrl(d.affiliate_url)));
    var url = aff ? aff.trackedUrl(d) : (d.url || d.affiliate_url || "");
    var sale = amazon ? null : money(d.now_price_gbp != null ? d.now_price_gbp : d.sale_price);
    var orig = amazon ? null : money(d.was_price_gbp != null ? d.was_price_gbp : d.original_price);
    var badge = amazon ? null : mark(d.percent_off != null ? d.percent_off : d.discount_percent);
    var rrp = !!d.rrp;
    var linkOk = url && safeUrl(url);
    var image = aff ? aff.imageUrl(d) : String(d.image || d.image_url || "").trim();
    var retailer = aff ? aff.displayRetailer(d) : (d.retailer || "");
    var title = d.title || "Deal";
    var ctaText = aff ? aff.ctaLabel(d) : "View deal";
    var travel = window.MintFindTravel;
    var uc = aff && d.condition === "used" ? aff.usedCompare(d) : null;
    var tv = !amazon && !uc && travel && travel.isTravelDeal(d) ? travel.travelCompare(d) : null;
    var showCond = !tv && !!(aff && (aff.isEbayDeal(d) || amazon || uc) && (d.condition === "new" || d.condition === "used"));
    if (uc) badge = { text: "\u2212" + uc.pct + "% vs new", label: uc.pct + "% off versus new" };
    if (tv) badge = { text: travel.COPY.badgeText(tv.pct), label: travel.COPY.badgeLabel(tv.pct) };

    document.title = title + " — MintFind";
    var h1 = document.querySelector('meta[name="description"]');

    var media = h("div", { class: "deal-detail-media" });
    media.appendChild(amazon
      ? h("span", { class: "deal-placeholder deal-placeholder-amazon" }, [
          h("span", { class: "ph-shop", text: retailer || "Amazon" }),
          (aff && aff.displayBrand ? aff.displayBrand(d) : d.brand) ? h("span", { class: "ph-brand", lang: "en-GB", text: aff && aff.displayBrand ? aff.displayBrand(d) : d.brand }) : null,
          d.category ? h("span", { class: "ph-cat", text: d.category }) : null
        ])
      : h("span", { class: "deal-placeholder", text: retailer || "MintFind" }));
    if (!amazon && image && (image.charAt(0) === "/" || safeUrl(image) || (d.example && typeof location !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /^data:image\//.test(image)))) {
      var img = h("img", { src: image, alt: title, width: "800", height: "1066", decoding: "async" });
      img.addEventListener("error", function () { img.remove(); });
      media.appendChild(img);
    }
    var flags = h("div", { class: "deal-flags" });
    if (badge) flags.appendChild(badgeEl(badge));
    if (d.example) flags.appendChild(h("span", { class: "deal-cond deal-example", text: travel ? travel.COPY.exampleBadge : "Example" }));
    else if (showCond) flags.appendChild(h("span", { class: "deal-cond", text: aff.conditionLabel(d) }));
    if (flags.childNodes.length) media.appendChild(flags);
    if (window.MintFindShare) media.appendChild(window.MintFindShare.iconButton(d, false));
    var favs = window.MintFindFavs;
    if (favs && d.id) {
      var saved = favs.has(d.id);
      var heart = h("button", { class: "heart", type: "button", "aria-pressed": saved ? "true" : "false", "aria-label": (saved ? "Remove from saved: " : "Save: ") + title }, [
        (function () {
          var s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false");
          var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
          p.setAttribute("d", "M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z");
          s.appendChild(p);
          return s;
        })()
      ]);
      heart.addEventListener("click", function (e) {
        e.preventDefault();
        var now = favs.toggle(d.id);
        heart.setAttribute("aria-pressed", now ? "true" : "false");
        heart.setAttribute("aria-label", (now ? "Remove from saved: " : "Save: ") + title);
      });
      media.appendChild(heart);
    }

    var refLabel = d.ref_label || (rrp ? "RRP" : "Was");
    var previously = String(refLabel).toLowerCase() === "previously";
    var prices = tv
      ? travel.pricesEl(h, tv)
      : h("p", { class: "deal-detail-prices" }, [
      h("span", { class: "deal-now", text: sale || "—" }),
      extrasEl(uc),
      uc ? h("span", { class: "deal-save", text: "Save " + uc.pct + "% vs new" }) : null,
      !uc && !tv && orig && orig !== sale
        ? (rrp
            ? h("span", { class: "deal-rrp", text: "RRP " + orig })
            : previously
              ? h("span", { class: "deal-prev", text: "Previously " + orig })
              : h("s", { class: "deal-was" }, [h("span", { class: "visually-hidden", text: "Previous price " }), "Was " + orig]))
        : null,
      !uc && !tv && badge ? h("span", { class: "deal-detail-mark", text: badge.text }) : null
    ]);

    var caption = null;
    if (tv) {
      caption = h("div", { class: "deal-used-detail deal-travel-detail" }, [
        travel.usualRefEl(h, tv)
      ].concat(travel.travelFactsEls(h, tv)).concat([
        h("p", { class: "deal-detail-caption" }, [
          "The saving is against the same seller's 30-day average price for these dates, never a list price or a 'from' price. ",
          h("a", { href: travel.COPY.howWePriceHref }, [travel.COPY.howWePriceLabel])
        ])
      ]));
    } else if (uc) {
      var cond = aff.conditionLabel(d);
      caption = h("div", { class: "deal-used-detail" }, [
        usedRefEl(d, uc),
        h("p", { class: "deal-detail-caption" }, [
          (cond && cond !== "Used" ? cond + ". " : "Used or refurbished. ") + "The saving is against the same model sold new today, never an RRP. The seller\u2019s own price is not used. Postage and any eBay Buyer Protection fee are included in the percentage when they are shown. ",
          h("a", { href: "/how-we-price/#used" }, ["How we price used deals"])
        ])
      ]);
    } else if (amazon) {
      caption = h("p", { class: "deal-detail-caption" }, [
        "We do not show a fixed Amazon price here. We checked that this listing met the 15% rule when it was added. The price, stock and any comparison price on Amazon at the time you buy are the ones that apply. ",
        h("a", { href: "/how-we-price/#amazon" }, ["How Amazon deals are shown"])
      ]);
    } else if (orig && orig !== sale) {
      var captionText = d.ref_caption
        ? d.ref_caption + " "
        : rrp
          ? "RRP, as given on the retailer's page. An RRP is not always a price that was recently charged. "
          : previously
            ? "Previously " + orig + ", from a recent earlier price. This is not always the 'was' price shown on the retailer's page. "
            : "Retailer's previous price (crossed out), taken from their listing data. ";
      caption = h("p", { class: "deal-detail-caption" }, [
        captionText,
        h("a", { href: "/how-we-price/" }, ["How we work out a discount"])
      ]);
    }

    var checked = d.checked || null;
    if (!checked && d.updated_at && window.MintFindFavs) { /* use local text below */ }
    if (!checked && d.updated_at) {
      /* reuse a simple phrase if we cannot import ago(); keep honest */
      checked = "The price was last checked at the most recent refresh, and may have changed.";
    }

    var pricesBlock = amazon
      ? h("p", { class: "deal-price-note", text: "The live price is on Amazon." })
      : prices;

    var cta = linkOk
      ? h("a", {
          class: "view-deal view-deal-primary" + (amazon ? " view-deal-wide" : ""),
          href: url,
          rel: affiliate ? "sponsored nofollow noopener noreferrer" : "noopener noreferrer",
          target: "_blank",
          "aria-label": (affiliate ? "Ad. " : "") + (amazon ? ctaText + ": " + title + ". Opens in a new tab." : ctaText + " on the seller's site: " + title + ". Opens in a new tab.")
        }, [ctaText])
      : h("span", { class: "view-deal view-deal-primary", "aria-disabled": "true" }, ["Unavailable"]);

    var note = affiliate
      ? h("p", { class: "deal-detail-ad" }, [
          h("span", { class: "ad-tag" }, ["Ad"]),
          " We may earn a commission from some retailers if you buy. It costs you nothing extra. ",
          h("a", { href: "/affiliate-disclosure/" }, ["Read the disclosure"]),
          "."
        ])
      : h("p", { class: "deal-detail-ad" }, [
          "This is an ordinary link to the retailer's page, not an affiliate link. Check the price there before you pay."
        ]);

    var crumb = h("nav", { "aria-label": "Breadcrumb" }, [
      h("ol", { class: "crumb" }, [
        h("li", null, [h("a", { href: "/" }, ["Home"])]),
        h("li", null, [h("a", { href: "/#shortlist" }, ["Current shortlist"])]),
        h("li", { "aria-current": "page", text: title })
      ])
    ]);

    var copy = h("div", { class: "deal-detail-copy" }, [
      crumb,
      d.brand || d.category || (tv && tv.destination)
        ? h("p", { class: "deal-brand", text: [tv && tv.destination ? tv.destination : (amazon && aff && aff.displayBrand ? aff.displayBrand(d) : d.brand), d.category].filter(Boolean).join("  ·  ") })
        : null,
      h("h1", { class: "deal-detail-title", text: title }),
      (function () { var b = aff && aff.amazonBlurb ? aff.amazonBlurb(d) : d.blurb; return b ? h("p", { class: "deal-blurb", text: b }) : null; })(),
      pricesBlock,
      cta,
      caption,
      !uc && !tv && checked ? h("p", { class: "deal-detail-caption", text: checked }) : null,
      (function () {
        var live = window.MintFindLive;
        var text = live && live.ebayCheckedLabel ? live.ebayCheckedLabel(d) : "";
        return text ? h("p", { class: "deal-checked", text: text }) : null;
      })(),
      retailer ? h("p", { class: "deal-detail-meta", text: retailer }) : null,
      d.sizes && d.sizes.length ? h("p", { class: "deal-detail-meta", text: d.sizes.join(" · ") }) : null,
      note
    ]);
    setShareMeta(d, { title: title, amazon: amazon, sale: sale, retailer: retailer, uc: uc, image: image, badge: badge });

    root.replaceChildren(h("div", { class: "wrap deal-detail-grid" }, [media, copy]));
  }

  function fail(msg) {
    root.replaceChildren(
      h("div", { class: "wrap", style: "padding:64px 0" }, [
        h("h1", { text: "That deal is not here." }),
        h("p", { text: msg || "It may have been taken down, or the link may be out of date." }),
        h("p", null, [h("a", { class: "btn", href: "/" }, ["Back to the homepage"])])
      ])
    );
    try { location.replace("/"); } catch (e) { /* the not-here markup stays if the redirect cannot run */ }
  }

  /* Live deals list first (js/live-deals.js). items.json is only read if the deals
     service cannot be reached. Hidden, expired or stale deals are not shown. */
  var live = window.MintFindLive;
  if (live && (slug || id)) {
    live.loadOne(slug ? "slug" : "id", slug || id)
      .then(function (r) { if (r.deal) render(r.deal); else fail(); })
      .catch(function () { fail(); });
    return;
  }

  fail("Choose a deal from the current shortlist.");
})();
