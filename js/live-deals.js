/* MintFind live deals.
   Reads the public `deals` table (Supabase, read-only anon key). The database only
   hands visitors rows that are published, not expired, and checked within 7 days
   (see supabase/migrations). If the deals service cannot be reached, the site falls
   back to the hand-kept list in /assets/shortlist/items.json, with the same 7-day rule.

   Rows are turned into the same shape as items.json, so js/affiliate.js (tracked links,
   Amazon rules, used-versus-new totals, postage, Buyer Protection fee) works unchanged.
   Nothing is invented: a missing price stays missing. */
(function (root) {
  "use strict";

  var cfg = root.MINTFIND_CONFIG || {};
  var ITEMS_URL = "/assets/shortlist/items.json";
  var SITE_ORIGIN = "https://mintfind.co.uk";
  var TIMEOUT_MS = 8000;

  /* The nine locked category names. The database stores the short key. */
  var CATEGORY_LABELS = {
    clothing: "Clothing & Shoes",
    home: "Home & Furniture",
    electricals: "Electricals",
    jewellery: "Jewellery & Watches",
    outdoor: "Outdoor & Camping",
    travel: "Travel & Holiday",
    sports: "Sports & Fitness",
    beauty: "Beauty & Hair",
    office: "Office"
  };

  /* Who a deal is for: men, women, boys, girls, baby, unisex, or the legacy value kids
     (treated as both Boys and Girls). Anything else (including blank) is "not set",
     and the deal shows under All only. */
  var AUDIENCES = ["men", "women", "boys", "girls", "baby", "kids", "unisex"];
  function audienceOf(d) {
    var g = String(d && d.gender || "").trim().toLowerCase();
    return AUDIENCES.indexOf(g) !== -1 ? g : "";
  }

  /* Optional sections inside a locked category. These are not new top-level categories.
     garden-diy belongs only in Home & Furniture; gaming only in Electricals.
     A deal without a section, or with a value that does not match its category, is
     treated as unsectioned and appears under All on that category page. */
  var SECTIONS = {
    "garden-diy": { key: "garden-diy", label: "Garden & DIY", category: "home" },
    "gaming": { key: "gaming", label: "Gaming", category: "electricals" }
  };
  function categoryKeyOf(d) {
    var k = String(d && (d.category_key || d.category) || "").trim();
    if (CATEGORY_LABELS[k]) return k;
    var keys = Object.keys(CATEGORY_LABELS);
    for (var i = 0; i < keys.length; i++) {
      if (CATEGORY_LABELS[keys[i]] === k) return keys[i];
    }
    return "";
  }
  function sectionOf(d) {
    var s = String(d && d.section || "").trim().toLowerCase();
    var meta = SECTIONS[s];
    if (!meta) return "";
    var ck = categoryKeyOf(d);
    return !ck || ck === meta.category ? meta.key : "";
  }
  function sectionsFor(category) {
    var ck = category && CATEGORY_LABELS[category] ? category : categoryKeyOf({ category: category });
    return Object.keys(SECTIONS).map(function (k) { return SECTIONS[k]; }).filter(function (s) { return s.category === ck; });
  }

  function aff() { return root.MintFindAffiliate || null; }
  function present(v) { return v !== null && v !== undefined && v !== ""; }
  function num(v) { if (!present(v)) return null; var n = Number(v); return isFinite(n) ? n : null; }

  /* Images saved on this site are stored as full mintfind.co.uk addresses so the app can
     use them too. On the site itself they are loaded from the same origin. */
  function siteImage(u) {
    var s = String(u || "").trim();
    if (s.indexOf(SITE_ORIGIN + "/") === 0) return s.slice(SITE_ORIGIN.length);
    return s;
  }

  /* The London calendar day of a database time, as YYYY-MM-DD. */
  var londonFmt = null;
  try { londonFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }); } catch (e) { londonFmt = null; }
  function londonDay(value) {
    if (!present(value)) return "";
    var t = new Date(value);
    if (!isFinite(t.getTime())) return String(value);
    if (!londonFmt) return t.toISOString().slice(0, 10);
    return londonFmt.format(t);
  }

  function dayText(value) {
    var a = aff();
    var d = a ? a.parseDay(value) : null;
    return d ? a.formatDay(d) : "";
  }

  /* A database row, shaped like an items.json entry. The original columns are kept too. */
  function fromRow(row) {
    if (!row || typeof row !== "object") return null;
    var d = {};
    Object.keys(row).forEach(function (k) { d[k] = row[k]; });
    d.live = true;
    d.gender = audienceOf(row);
    d.category_key = row.category || categoryKeyOf(row) || null;
    var sec = sectionOf({ section: row.section, category: row.category, category_key: d.category_key });
    if (sec) d.section = sec; else delete d.section;
    if (d.blurb) d.blurb = String(d.blurb);
    delete d.evidence;
    d.category = CATEGORY_LABELS[row.category] || row.category || "";
    d.url = row.affiliate_url || "";
    d.image = siteImage(row.image_url);
    d.now_price_gbp = num(row.sale_price);
    d.was_price_gbp = num(row.original_price);
    d.percent_off = num(row.discount_percent);
    d.postage = num(row.postage);
    d.seller = row.seller_name || "";
    /* Keep the precise check time. eBay listings may only be shown for 7 hours. */
    d.checked_iso = row.checked_at || row.updated_at || "";
    /* Rows from before the live-deals migration have no checked_at; they were checked when last updated. */
    d.checked_at = londonDay(row.checked_at || row.updated_at);
    /* The plain retailer link is stored in affiliate_url, so "is this an affiliate link?"
       is decided here rather than from that column name: the row's own affiliate flag if
       set, otherwise eBay, Amazon and Awin links are affiliate links and others are not. */
    if (row.affiliate !== true && row.affiliate !== false) {
      var host = "";
      try { host = new URL(row.affiliate_url).hostname.toLowerCase(); } catch (e) { host = ""; }
      var a0 = aff();
      d.affiliate = !!((a0 && (a0.isEbayDeal(d) || a0.isAmazonDeal(d))) || /(^|\.)awin1\.com$/.test(host));
    }
    if (!row.ref_label) delete d.ref_label;
    if (!row.ref_caption) delete d.ref_caption;
    if (!row.share_url) delete d.share_url;
    if (present(row.new_price_gbp)) {
      d.used_compare = {
        new_price_gbp: num(row.new_price_gbp),
        retailer: row.new_retailer || "",
        url: row.new_url || "",
        checked: londonDay(row.new_checked_at)
      };
      if (present(row.new_delivery_gbp)) d.used_compare.delivery = num(row.new_delivery_gbp);
    }
    /* Optional travel-booking fields. Luggage and holiday clothing leave these blank. */
    if (row.travel_type) {
      d.travel_type = String(row.travel_type).trim().toLowerCase();
      d.travel_key = row.travel_key || "";
      d.destination = row.destination || "";
      d.stay_from = row.stay_from || null;
      d.stay_to = row.stay_to || null;
      d.nights = num(row.nights);
      d.price_per_person = num(row.price_per_person);
      d.travel_total_gbp = num(row.travel_total_gbp);
      d.party_size = num(row.party_size);
      d.included = row.included || "";
      d.departure_airport = row.departure_airport || "";
      d.usual_price = num(row.usual_price_gbp);
      d.usual_source_name = row.usual_source_name || "";
      d.usual_source_url = row.usual_source_url || "";
      d.usual_checked_at = londonDay(row.usual_checked_at);
      d.usual_history_from = londonDay(row.usual_history_from);
    }
    var day = dayText(d.checked_at);
    var a = aff();
    var amazon = !!(a && a.isAmazonDeal(d));
    if (amazon) {
      d.hide_price = true;
      d.image = "";
      d.now_price_gbp = null; d.was_price_gbp = null; d.percent_off = null;
    }
    d.checked = day
      ? (amazon ? "We checked the 15% rule on " + day + ". See today's price on Amazon." : "Prices checked " + day + ", may have changed.")
      : "";
    return d;
  }

  /* Every deal shown needs a check date within 7 days, whichever list it came from.
     Used deals also need their new-price comparison to hold (js/affiliate.js). */
  function checkedDate(d) {
    var a = aff();
    if (!a || !d) return null;
    return a.parseDay(d.checked_at || d.checked);
  }
  function isFresh(d, now) {
    var a = aff();
    if (!a) return false;
    return a.isFreshCheck(checkedDate(d), now);
  }
  /* eBay's licence: what we show must be no more than 6 hours older than eBay's data.
     Seven hours is the safety net on top of the 6-hour import. A date with no time
     cannot prove that, so it is hidden. */
  var EBAY_MAX_AGE_MS = 7 * 60 * 60 * 1000;
  function isEbayRow(d) {
    if (!d) return false;
    if (d.source === "ebay") return true;
    var a = aff();
    return !!(a && a.isEbayDeal && a.isEbayDeal(d));
  }
  function ebayCheckedAt(d) {
    var raw = d && d.checked_iso ? String(d.checked_iso) : (d && d.checked_at ? String(d.checked_at) : "");
    if (!raw || !/[T ]\d{2}:\d{2}/.test(raw)) return NaN;
    var t = Date.parse(raw);
    return isFinite(t) ? t : NaN;
  }
  function ebayCheckedFresh(d, now) {
    if (!isEbayRow(d)) return true;
    var t = ebayCheckedAt(d);
    if (!isFinite(t)) return false;
    var at = now instanceof Date ? now.getTime() : Date.now();
    var age = at - t;
    return age <= EBAY_MAX_AGE_MS && age >= -5 * 60 * 1000;
  }
  function ebayCheckedLabel(d, now) {
    if (!isEbayRow(d)) return "";
    var t = ebayCheckedAt(d);
    if (!isFinite(t)) return "";
    var at = now instanceof Date ? now.getTime() : Date.now();
    var hours = Math.floor(Math.max(0, at - t) / 3600000);
    if (hours < 1) return "Price checked less than an hour ago";
    if (hours === 1) return "Price checked 1 hour ago";
    return "Price checked " + hours + " hours ago";
  }

  function isShowable(d, now) {
    var a = aff();
    if (!d || !a) return false;
    if (d.source === "seed") return false;
    if (!isFresh(d, now)) return false;
    if (!ebayCheckedFresh(d, now)) return false;
    return a.isListable(d, now);
  }

  /* One card per product. The import hides new duplicates; this covers rows already stored. */
  function dedupeShowable(rows) {
    var d = root.MintFindDedupe;
    if (!d || !d.dedupeList) return rows;
    return d.dedupeList(rows).kept;
  }

  function withTimeout(promise) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error("timeout")); }, TIMEOUT_MS);
      promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  function configured() { return !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY); }

  /* published=is.true is also enforced by the database. Asking for it here means that,
     before the live-deals migration is applied, this request fails and the site
     keeps using items.json. */
  function liveQuery(extra) {
    var q = ["select=*", "source=neq.seed", "published=is.true"];
    return q.concat(extra || []).join("&");
  }

  function fetchRows(query) {
    if (!configured()) return Promise.reject(new Error("not configured"));
    var headers = { apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY, Accept: "application/json" };
    return withTimeout(fetch(cfg.SUPABASE_URL + "/rest/v1/deals?" + query, { headers: headers }))
      .then(function (res) {
        if (!res.ok) throw new Error("The deals service answered " + res.status);
        return res.json();
      })
      .then(function (rows) {
        if (!Array.isArray(rows)) throw new Error("Unexpected answer");
        return rows.map(fromRow).filter(Boolean);
      });
  }

  function fetchFallback() {
    return withTimeout(fetch(ITEMS_URL, { headers: { Accept: "application/json" } }))
      .then(function (res) { if (!res.ok) throw new Error("missing"); return res.json(); })
      .then(function (list) {
        return (Array.isArray(list) ? list.filter(Boolean) : []).map(function (d) {
          if (!d) return d;
          d = Object.assign({}, d);
          if (d.evidence) delete d.evidence;
          d.category_key = d.category_key || categoryKeyOf(d) || null;
          var sec = sectionOf(d);
          if (sec) d.section = sec; else delete d.section;
          return d;
        });
      });
  }

  /* Home shortlist. Live first; items.json if the service fails or has nothing to show. */
  function loadShortlist(limit) {
    limit = limit || 12;
    function fallback(reason) {
      return fetchFallback().then(function (list) {
        return { rows: list.filter(function (d) { return isShowable(d); }).slice(0, limit), from: "items.json", reason: reason };
      });
    }
    return fetchRows(liveQuery(["order=discount_percent.desc.nullslast,checked_at.desc,id.desc", "limit=60"]))
      .then(function (rows) {
        var ok = dedupeShowable(rows.filter(function (d) { return isShowable(d); }));
        if (!ok.length) return fallback("live list empty");
        return { rows: ok.slice(0, limit), from: "live" };
      }, function (err) { return fallback(String(err && err.message || err)); });
  }

  /* Home shortlist: live deals only. Unlike loadShortlist, this never falls back to
     items.json, and a failed request rejects so the page can show a neutral message.
     An empty live list resolves with no rows. */
  function loadHomeShortlist(limit) {
    limit = limit || 12;
    return fetchRows(liveQuery(["order=discount_percent.desc.nullslast,checked_at.desc,id.desc", "limit=60"]))
      .then(function (rows) {
        var ok = dedupeShowable(rows.filter(function (d) { return isShowable(d); }));
        return { rows: ok.slice(0, limit), from: "live" };
      });
  }

  /* Every deal that can be shown right now, for the search suggestions. Live first;
     items.json if the service fails or has nothing to show. Cached for the page visit. */
  var allCache = null;
  function loadAll(limit) {
    if (allCache) return allCache;
    limit = limit || 300;
    function fallback() {
      return fetchFallback().then(function (list) { return list.filter(function (d) { return isShowable(d); }).slice(0, limit); });
    }
    allCache = fetchRows(liveQuery(["order=discount_percent.desc.nullslast,checked_at.desc,id.desc", "limit=" + limit]))
      .then(function (rows) {
        var ok = dedupeShowable(rows.filter(function (d) { return isShowable(d); }));
        return ok.length ? ok : fallback();
      }, fallback)
      .catch(function () { return []; });
    return allCache;
  }

  /* One deal, by slug (?s=) or id (?id=). items.json is only used if the service fails,
     so a deal that was taken down does not come back from the old list. */
  function loadOne(by, value) {
    var filter = by === "id" ? "id=eq." + encodeURIComponent(value) : "slug=eq." + encodeURIComponent(value);
    return fetchRows(liveQuery([filter, "limit=1"]))
      .then(function (rows) {
        var d = rows[0];
        return { deal: d && isShowable(d) ? d : null, from: "live" };
      }, function () {
        if (by === "id") return { deal: null, from: "error" };
        return fetchFallback().then(function (list) {
          var d = list.filter(function (x) { return x && x.slug === value; })[0];
          return { deal: d && isShowable(d) ? d : null, from: "items.json" };
        });
      });
  }

  /* Verified percentage saved, used to rank Top deals.
     Used deals use the used-versus-new total (including postage and any Buyer Protection fee).
     Amazon cards have no public price or %, so they return null and are left out.
     Travel deals use their own stored percentage when one is present. */
  function savingPercent(d) {
    var a = aff();
    if (!d || !a) return null;
    if (a.isAmazonDeal(d) || d.hide_price === true) return null;
    var tr = root.MintFindTravel;
    if (tr && tr.isTravelDeal && tr.isTravelDeal(d)) {
      /* Same figure as the card badge: the verified 30-day usual price, not a stored column. */
      var tc = tr.travelCompare(d);
      return tc ? num(tc.pct) : null;
    }
    if (d.condition === "used" && a.usedCompare) {
      var uc = a.usedCompare(d);
      if (!uc) return null;
      var usedPct = num(uc.pct);
      return usedPct == null ? null : usedPct;
    }
    return num(d.percent_off != null ? d.percent_off : d.discount_percent);
  }
  function rankBySaving(d) { return savingPercent(d); }
  /* When a deal was added, in milliseconds (created_at, else updated_at). 0 if unknown. */
  function addedAt(d) {
    var t = d ? Date.parse(d.created_at || d.updated_at || "") : NaN;
    return isFinite(t) ? t : 0;
  }

  /* Top deals: everyday, click-worthy deals that most people could buy, across all retailers.
     Steven: "people don't want to spend big money", so big-ticket pieces and single-size
     clothing are kept out while better everyday deals exist.
     Each deal gets an appeal score:
     - Broad appeal: well-known household and tech names (Fire TV, Echo, Ring, Instant Pot,
       Breville, Logitech, Dyson, Sony and so on), and Electricals as a category.
     - Newest: deals added in the last 3 days get a small lift, so the panel stays fresh.
     - Priced deals (Dunelm, Currys, eBay UK and so on): the everyday £15 to £100 range is
       preferred. Over £100 is marked down, and under £15 is a last resort.
     - Single-size clothing or shoes (for example "(3XL)", "(30W/34L)", "Size L") are marked
       down, because only one size can buy them.
     Amazon deals have no public price, so price never affects them and is never shown.
     The panel takes the best deal from each category (at most one per category), highest
     appeal first. Hidden, stale and seed rows are left out. opts.rank restores a
     single-score ranking. */
  var TOP_SWEET_MIN = 15;
  var TOP_SWEET_MAX = 100;
  var TOP_MIN_SAVING = 15;
  var TOP_FRESH_MS = 3 * 24 * 60 * 60 * 1000;
  var TOP_HOT_NAMES = [
    [/fire tv/i, 30], [/\becho\b/i, 24], [/^ring\b/i, 22],
    [/instant pot/i, 22], [/ninja/i, 20], [/breville/i, 16], [/dyson/i, 20], [/shark/i, 14],
    [/logitech/i, 14], [/sony/i, 18], [/samsung/i, 16], [/apple/i, 16], [/bose/i, 14],
    [/philips/i, 12], [/tefal/i, 12], [/kitchenaid|delonghi|nespresso|bosch/i, 12],
    [/nintendo|playstation|xbox/i, 16], [/fitbit|garmin/i, 14], [/lego/i, 14]
  ];
  var TOP_APPLIANCE = /air fryer|multi cooker|coffee|kettle|toaster|microwave|vacuum|headphone|earbuds|speaker|soundbar|smart speaker|doorbell|camera|tablet|kindle|tv stick|smart tv|monitor|blender/i;
  var TOP_SINGLE_SIZE = /\((?:\d?x{1,3}[sl]|xs|s|m|l|xl)\)|\b\d{2}\s*w\s*\/\s*\d{2}\s*l\b|\bsize\s+(?:\d{1,2}(?:\.5)?|[2-6]?x{0,3}[sml]|xs|s|m|l)\b|,\s*\d{2}\/\d{2}\b|\buk\s*\d{1,2}(?:\.5)?\b/i;

  function topPrice(d) {
    var a = aff();
    if (d && d.condition === "used" && a && a.usedCompare) {
      var uc = a.usedCompare(d);
      return uc ? num(uc.usedTotal) : null;
    }
    return num(d && (d.now_price_gbp != null ? d.now_price_gbp : d.sale_price));
  }
  function isSingleSize(d) {
    var cat = categoryKeyOf(d);
    if (cat !== "clothing" && cat !== "sports" && cat !== "outdoor") return false;
    var sizes = Array.isArray(d.sizes) ? d.sizes.filter(Boolean) : [];
    if (sizes.length === 1) return true;
    if (cat !== "clothing") return false;
    return TOP_SINGLE_SIZE.test(String(d.title || ""));
  }
  function topAppeal(x, newestAdded) {
    var d = x.deal;
    var text = String(d.title || "") + " " + String(d.brand || "");
    var score = 0;
    TOP_HOT_NAMES.forEach(function (pair) { if (pair[0].test(text)) score += pair[1]; });
    if (TOP_APPLIANCE.test(text)) score += 6;
    if (x.cat === "electricals") score += 10;
    else if (x.cat === "home") score += 5;
    if (newestAdded && x.added && newestAdded - x.added <= TOP_FRESH_MS) score += 6;
    if (isSingleSize(d)) score -= 40;
    if (!x.amazon) {
      var p = x.price;
      if (p == null) score -= 20;
      else if (p < TOP_SWEET_MIN) score -= 30;
      else if (p > TOP_SWEET_MAX) score -= 35;
      else score += 4;
      if (x.pct != null && x.pct >= 50) score += 3;
    }
    return score;
  }

  function topDeals(rows, opts) {
    opts = opts || {};
    var limit = opts.limit || 3;
    var now = opts.now;
    var only = opts.category ? String(opts.category) : "";
    if (only === "luggage") {
      rows = (rows || []).filter(function (d) {
        var travel = typeof window !== "undefined" ? window.MintFindTravel : null;
        return categoryKeyOf(d) === "travel" && !(travel && travel.isTravelDeal(d)) && !["flight", "hotel", "holiday"].includes(String(d.travel_type || d.travelType || "").toLowerCase());
      });
    } else if (only) {
      rows = (rows || []).filter(function (d) { return categoryKeyOf(d) === only; });
    }
    if (opts.rank) {
      var rank = opts.rank;
      var scored = [];
      (rows || []).forEach(function (d, order) {
        if (!isShowable(d, now)) return;
        var score = rank(d);
        if (score == null || !isFinite(Number(score))) return;
        scored.push({ deal: d, score: Number(score), order: order });
      });
      scored.sort(function (a, b) { return b.score - a.score || a.order - b.order; });
      return scored.slice(0, limit).map(function (x) { return x.deal; });
    }

    var a = aff();
    var list = [];
    var newestAdded = 0;
    (rows || []).forEach(function (d, order) {
      if (!isShowable(d, now)) return;
      var amazon = !!(a && a.isAmazonDeal(d));
      var pct = amazon ? null : savingPercent(d);
      var priceNow = amazon ? null : topPrice(d);
      /* Priced deals still need a verified saving of at least 15% (the site-wide floor). */
      if (!amazon && (pct == null || pct < TOP_MIN_SAVING)) return;
      var x = {
        deal: d, order: order, amazon: amazon, added: addedAt(d), id: String(d.id || ""),
        pct: pct, price: priceNow,
        cat: categoryKeyOf(d) || String(d.category || "")
      };
      if (x.added > newestAdded) newestAdded = x.added;
      list.push(x);
    });
    list.forEach(function (x) { x.appeal = topAppeal(x, newestAdded); });

    function byAppeal(x, y) {
      return y.appeal - x.appeal || y.added - x.added ||
        (x.id < y.id ? 1 : x.id > y.id ? -1 : 0) || x.order - y.order;
    }

    var picked = [];
    var usedCats = {};
    list.slice().sort(byAppeal).forEach(function (x) {
      if (picked.length >= limit || usedCats[x.cat]) return;
      picked.push(x);
      usedCats[x.cat] = true;
    });
    /* Last resort, if there are fewer categories than slots: allow a repeated category. */
    if (picked.length < limit) {
      list.slice().sort(byAppeal).forEach(function (x) {
        if (picked.length < limit && picked.indexOf(x) === -1) picked.push(x);
      });
    }
    picked.sort(byAppeal);
    var out = picked.map(function (x) { return x.deal; });
    /* A category rail is hidden rather than filled from other shelves. */
    if (only && out.length < (opts.min || 3)) return [];
    return out;
  }
  /* "Prices checked 5 Dec 2026" or "Prices checked between 3 Dec and 5 Dec 2026". */
  function checkedRangeText(rows) {
    var a = aff();
    if (!a) return "";
    var days = rows.map(checkedDate).filter(Boolean).sort(function (x, y) { return x - y; });
    if (!days.length) return "";
    var first = days[0], last = days[days.length - 1];
    if (a.formatDay(first) === a.formatDay(last)) return "Prices checked " + a.formatDay(last) + ", may have changed.";
    var firstText = first.getFullYear() === last.getFullYear() ? a.formatDay(first).replace(/ \d{4}$/, "") : a.formatDay(first);
    return "Prices checked between " + firstText + " and " + a.formatDay(last) + ", may have changed.";
  }

  var api = {
    CATEGORY_LABELS: CATEGORY_LABELS,
    AUDIENCES: AUDIENCES,
    audienceOf: audienceOf,
    SECTIONS: SECTIONS,
    categoryKeyOf: categoryKeyOf,
    sectionOf: sectionOf,
    sectionsFor: sectionsFor,
    fromRow: fromRow,
    isFresh: isFresh,
    isShowable: isShowable,
    ebayCheckedFresh: ebayCheckedFresh,
    ebayCheckedLabel: ebayCheckedLabel,
    EBAY_MAX_AGE_MS: EBAY_MAX_AGE_MS,
    dedupeShowable: dedupeShowable,
    savingPercent: savingPercent,
    rankBySaving: rankBySaving,
    topDeals: topDeals,
    loadShortlist: loadShortlist,
    loadHomeShortlist: loadHomeShortlist,
    loadAll: loadAll,
    loadOne: loadOne,
    checkedRangeText: checkedRangeText
  };
  root.MintFindLive = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* Browse (footer) menu: list each section under its parent category. The nine
     top-level categories in the header are left unchanged. */
  function decorateShopMenu() {
    var doc = root.document;
    if (!doc) return;
    var lists = doc.querySelectorAll('nav[aria-label="Shop by category"] .footer-links');
    if (!lists.length) return;
    var keys = Object.keys(SECTIONS);
    for (var i = 0; i < lists.length; i++) {
      var ul = lists[i];
      keys.forEach(function (k) {
        var s = SECTIONS[k];
        var href = "/deals/?category=" + s.category + "&section=" + s.key;
        if (ul.querySelector('a[href="' + href + '"]')) return;
        var parent = ul.querySelector('a[href="/deals/?category=' + s.category + '"]');
        var li = parent && parent.parentElement;
        if (!li || li.parentElement !== ul) return;
        var child = doc.createElement("li");
        child.className = "footer-sub";
        var a = doc.createElement("a");
        a.href = href;
        a.textContent = s.label;
        child.appendChild(a);
        if (li.nextSibling) ul.insertBefore(child, li.nextSibling);
        else ul.appendChild(child);
      });
    }
  }
  if (root.document) decorateShopMenu();
})(typeof window !== "undefined" ? window : globalThis);
