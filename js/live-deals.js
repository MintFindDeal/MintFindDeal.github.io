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
    if (d.blurb) d.blurb = String(d.blurb);
    delete d.evidence;
    d.category_key = row.category || null;
    d.category = CATEGORY_LABELS[row.category] || row.category || "";
    d.url = row.affiliate_url || "";
    d.image = siteImage(row.image_url);
    d.now_price_gbp = num(row.sale_price);
    d.was_price_gbp = num(row.original_price);
    d.percent_off = num(row.discount_percent);
    d.postage = num(row.postage);
    d.seller = row.seller_name || "";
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
    var day = dayText(d.checked_at);
    var a = aff();
    var amazon = !!(a && a.isAmazonDeal(d));
    if (amazon) {
      d.hide_price = true;
      d.image = "";
      d.now_price_gbp = null; d.was_price_gbp = null; d.percent_off = null;
    }
    d.checked = day
      ? (amazon ? "We checked the 30% rule on " + day + ". See today's price on Amazon." : "Prices checked " + day + ", may have changed.")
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
  function isShowable(d, now) {
    var a = aff();
    if (!d || !a) return false;
    if (d.source === "seed") return false;
    if (!isFresh(d, now)) return false;
    return a.isListable(d, now);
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
          if (d && d.evidence) { d = Object.assign({}, d); delete d.evidence; }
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
        var ok = rows.filter(function (d) { return isShowable(d); });
        if (!ok.length) return fallback("live list empty");
        return { rows: ok.slice(0, limit), from: "live" };
      }, function (err) { return fallback(String(err && err.message || err)); });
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
        var ok = rows.filter(function (d) { return isShowable(d); });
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
    fromRow: fromRow,
    isFresh: isFresh,
    isShowable: isShowable,
    loadShortlist: loadShortlist,
    loadAll: loadAll,
    loadOne: loadOne,
    checkedRangeText: checkedRangeText
  };
  root.MintFindLive = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
