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
  var cfg = window.MINTFIND_CONFIG || {};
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
    var uc = aff && d.condition === "used" ? aff.usedCompare(d) : null;
    var showCond = !!(aff && (aff.isEbayDeal(d) || amazon || uc) && (d.condition === "new" || d.condition === "used"));
    if (uc) badge = { text: "\u2212" + uc.pct + "% vs new", label: uc.pct + "% off versus new" };

    document.title = title + " — MintFind";
    var h1 = document.querySelector('meta[name="description"]');

    var media = h("div", { class: "deal-detail-media" });
    media.appendChild(h("span", { class: "deal-placeholder", text: retailer || "MintFind" }));
    if (image && (image.charAt(0) === "/" || safeUrl(image))) {
      var img = h("img", { src: image, alt: title, width: "800", height: "1066", decoding: "async" });
      img.addEventListener("error", function () { img.remove(); });
      media.appendChild(img);
    }
    if (badge) media.appendChild(badgeEl(badge));
    if (showCond) media.appendChild(h("span", { class: "deal-cond", text: aff.conditionLabel(d) }));

    var refLabel = d.ref_label || (rrp ? "RRP" : "Was");
    var previously = String(refLabel).toLowerCase() === "previously";
    var prices = h("p", { class: "deal-detail-prices" }, [
      h("span", { class: "deal-now", text: sale || "—" }),
      extrasEl(uc),
      uc ? h("span", { class: "deal-save", text: "Save " + uc.pct + "% vs new" }) : null,
      !uc && orig && orig !== sale
        ? (rrp
            ? h("span", { class: "deal-rrp", text: "RRP " + orig })
            : previously
              ? h("span", { class: "deal-prev", text: "Previously " + orig })
              : h("s", { class: "deal-was" }, [h("span", { class: "visually-hidden", text: "Previous price " }), "Was " + orig]))
        : null,
      !uc && badge ? h("span", { class: "deal-detail-mark", text: badge.text }) : null
    ]);

    var caption = null;
    if (uc) {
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
        "We do not show a fixed Amazon price here. We checked that this listing met the 30% rule when it was added. The price, stock and any comparison price on Amazon at the time you buy are the ones that apply. ",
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
      d.brand || d.category
        ? h("p", { class: "deal-brand", text: [d.brand, d.category].filter(Boolean).join("  ·  ") })
        : null,
      h("h1", { class: "deal-detail-title", text: title }),
      pricesBlock,
      caption,
      !uc && checked ? h("p", { class: "deal-detail-caption", text: checked }) : null,
      retailer ? h("p", { class: "deal-detail-meta", text: retailer }) : null,
      d.sizes && d.sizes.length ? h("p", { class: "deal-detail-meta", text: d.sizes.join(" · ") }) : null,
      note,
      cta
    ]);

    root.replaceChildren(h("div", { class: "wrap deal-detail-grid" }, [media, copy]));
  }

  function fail(msg) {
    root.replaceChildren(
      h("div", { class: "wrap", style: "padding:64px 0" }, [
        h("h1", { text: "That deal is not here." }),
        h("p", { text: msg || "It may have been taken down, or the link may be out of date." }),
        h("p", null, [h("a", { class: "btn", href: "/#shortlist" }, ["Back to the current shortlist"])])
      ])
    );
  }

  if (slug) {
    fetch("/assets/shortlist/items.json", { headers: { Accept: "application/json" } })
      .then(function (res) { if (!res.ok) throw new Error("missing"); return res.json(); })
      .then(function (list) {
        var d = (list || []).filter(function (x) { return x && x.slug === slug; })[0];
        if (!d || (window.MintFindAffiliate && !window.MintFindAffiliate.isListable(d))) fail();
        else render(d);
      })
      .catch(function () { fail(); });
    return;
  }

  if (id && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
    fetch(cfg.SUPABASE_URL + "/rest/v1/deals?id=eq." + encodeURIComponent(id) + "&select=*&source=neq.seed", {
      headers: {
        apikey: cfg.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY,
        Accept: "application/json"
      }
    })
      .then(function (res) { if (!res.ok) throw new Error("missing"); return res.json(); })
      .then(function (rows) {
        var d = (rows || [])[0];
        if (!d) fail();
        else render(d);
      })
      .catch(function () { fail(); });
    return;
  }

  fail("Choose a deal from the current shortlist.");
})();
