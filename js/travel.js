/* MintFind travel deals (hotels including B&Bs, flights, holidays).
   Copy constants live here so Brand can change wording in one place.
   Since 12 Dec 2026 every deal, in all nine categories, has a 15% floor. For these
   booking types the 15% is measured against the usual price below; luggage and holiday
   clothing in Travel & Holiday use the standard reference-price rule.
   The usual price is the same seller's average for those same dates over the
   last 30 days, and a deal is only listed after at least 30 days of recorded
   checks for that seller, hotel or route, and dates. */
(function (root) {
  "use strict";

  var TYPES = ["hotel", "flight", "holiday"];
  var MIN_PERCENT = 15;
  var DEFAULT_MIN_PERCENT = 15;
  var HISTORY_DAYS = 30;
  var FRESH_DAYS = 7;
  var MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /* Visitor-facing copy. Change these strings when Brand updates the wording. */
  var COPY = {
    badgeText: function (pct) { return "\u2212" + pct + "%"; },
    badgeLabel: function (pct) { return pct + "% off"; },
    saveLine: function (pct) { return "Save " + pct + "% vs usual price"; },
    usualPrefix: "Usual: ",
    usualMid: ", 30-day average for these dates, checked ",
    pageNote: "Travel works a little differently. Hotel, flight and holiday deals list at 15% or more below the usual price for the same hotel or route on the same dates. We check on the day we list the deal and show the usual price, where it came from and when we checked. We never use a list price or a 'from' price we can't show you.",
    howWePriceHref: "/how-we-price/#travel",
    howWePriceLabel: "How we price travel deals",
    qualifier: "",
    atLeast: "starting at 15% off",
    perPerson: " per person",
    totalSuffix: " total",
    fliesFrom: "Flies from ",
    exampleBadge: "Example"
  };

  var gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

  function present(v) { return v !== null && v !== undefined && v !== ""; }
  function num(v) {
    if (!present(v)) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function money(v) {
    var n = num(v);
    return n === null ? null : gbp.format(n);
  }
  function asUrl(value) {
    try { return new URL(value); } catch (e) { return null; }
  }

  function aff() { return root.MintFindAffiliate || null; }

  function parseDay(value) {
    if (value instanceof Date && isFinite(value.getTime())) {
      return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    }
    var a = aff();
    if (a && a.parseDay) return a.parseDay(value);
    if (!present(value)) return null;
    var s = String(value).trim();
    var iso = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (!iso) return null;
    var y = Number(iso[1]), m = Number(iso[2]) - 1, d = Number(iso[3]);
    var dt = new Date(y, m, d);
    return (dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d) ? dt : null;
  }
  function formatDay(date) {
    var a = aff();
    if (a && a.formatDay) return a.formatDay(date);
    return date.getDate() + " " + MONTH_SHORT[date.getMonth()] + " " + date.getFullYear();
  }
  function isFreshCheck(date, now) {
    var a = aff();
    if (a && a.isFreshCheck) return a.isFreshCheck(date, now);
    if (!date) return false;
    now = now || new Date();
    var x = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    var y = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    var age = Math.round((x - y) / 86400000);
    return age >= 0 && age <= FRESH_DAYS;
  }
  function daysBetween(from, to) {
    if (!from || !to) return null;
    var a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
    var b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
    return Math.round((b - a) / 86400000);
  }

  function isTravelDeal(deal) {
    if (!deal) return false;
    var t = String(deal.travel_type || deal.travelType || "").trim().toLowerCase();
    return TYPES.indexOf(t) !== -1;
  }
  function minDiscountPercent(deal) {
    return isTravelDeal(deal) ? MIN_PERCENT : DEFAULT_MIN_PERCENT;
  }

  function historyOk(from, checked, now) {
    var start = parseDay(from);
    var end = parseDay(checked);
    if (!end && now) end = now instanceof Date && isFinite(now.getTime()) ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : parseDay(now);
    if (!start || !end) return false;
    return daysBetween(start, end) >= HISTORY_DAYS;
  }

  /* Returns the comparison used on the card, or null when the 15% / 30-day rule does not hold. */
  function travelCompare(deal, now) {
    if (!isTravelDeal(deal)) return null;
    var perPerson = num(deal.price_per_person);
    var total = num(deal.travel_total_gbp != null ? deal.travel_total_gbp : deal.total_price);
    var headline = perPerson != null ? perPerson : num(deal.now_price_gbp != null ? deal.now_price_gbp : deal.sale_price);
    var usual = num(deal.usual_price != null ? deal.usual_price : deal.usual_price_gbp);
    var seller = String(deal.usual_source_name || deal.retailer || "").trim();
    var u = asUrl(deal.usual_source_url);
    if (headline == null || usual == null || headline <= 0 || usual <= 0) return null;
    if (!seller || !u || u.protocol !== "https:") return null;
    var usualChecked = parseDay(deal.usual_checked_at || deal.usual_checked);
    var listedChecked = parseDay(deal.checked_at || deal.checked);
    if (!isFreshCheck(usualChecked, now) || !isFreshCheck(listedChecked, now)) return null;
    if (!historyOk(deal.usual_history_from || deal.usual_history_start, usualChecked, now)) return null;
    if (headline >= usual) return null;
    var pct = (usual - headline) / usual * 100;
    if (pct < MIN_PERCENT) return null;
    var from = parseDay(deal.stay_from || deal.check_in);
    var to = parseDay(deal.stay_to || deal.check_out);
    var nights = num(deal.nights);
    if (nights == null && from && to) nights = daysBetween(from, to);
    return {
      pct: Math.floor(pct),
      price: headline,
      perPerson: perPerson,
      total: total,
      usualPrice: usual,
      seller: seller,
      checked: formatDay(usualChecked),
      url: u.toString(),
      destination: String(deal.destination || "").trim(),
      included: String(deal.included || "").trim(),
      departure: String(deal.departure_airport || deal.departure || "").trim(),
      stayFrom: from,
      stayTo: to,
      nights: nights,
      travelType: String(deal.travel_type).trim().toLowerCase()
    };
  }

  function stayText(tv) {
    if (!tv) return "";
    var range = "";
    if (tv.stayFrom && tv.stayTo) {
      var a = tv.stayFrom, b = tv.stayTo;
      var sameYear = a.getFullYear() === b.getFullYear();
      var sameMonth = sameYear && a.getMonth() === b.getMonth();
      if (sameMonth) range = a.getDate() + "\u2013" + b.getDate() + " " + MONTH_SHORT[b.getMonth()] + " " + b.getFullYear();
      else if (sameYear) range = a.getDate() + " " + MONTH_SHORT[a.getMonth()] + "\u2013" + b.getDate() + " " + MONTH_SHORT[b.getMonth()] + " " + b.getFullYear();
      else range = formatDay(a) + "\u2013" + formatDay(b);
    }
    var n = tv.nights;
    var nights = n && n > 0 ? (n === 1 ? "1 night" : n + " nights") : "";
    if (range && nights) return range + " \u00b7 " + nights;
    return range || nights;
  }

  function usualRefEl(h, tv) {
    if (!h || !tv) return null;
    return h("p", { class: "deal-newref deal-usualref" }, [
      COPY.usualPrefix + money(tv.usualPrice) + " at ",
      h("a", { href: tv.url, target: "_blank", rel: "noopener noreferrer", "aria-label": "See the usual price at " + tv.seller + ". Opens in a new tab." }, [tv.seller]),
      COPY.usualMid + tv.checked + "."
    ]);
  }

  function travelFactsEls(h, tv) {
    if (!h || !tv) return [];
    var stay = stayText(tv);
    var bits = [];
    if (stay) bits.push(h("p", { class: "deal-stay", text: stay }));
    if (tv.included) bits.push(h("p", { class: "deal-included", text: tv.included }));
    if (tv.departure) bits.push(h("p", { class: "deal-fly", text: COPY.fliesFrom + tv.departure }));
    return bits;
  }

  function pricesEl(h, tv) {
    if (!h || !tv) return null;
    var nowBits = [money(tv.price) || "\u2014"];
    if (tv.perPerson != null) nowBits.push(h("span", { class: "deal-pp", text: COPY.perPerson }));
    return h("div", { class: "deal-travel" }, [
      h("p", { class: "deal-prices" }, [
        h("span", { class: "deal-now" }, nowBits),
        tv.total != null && tv.perPerson != null ? h("span", { class: "deal-total", text: money(tv.total) + COPY.totalSuffix }) : null,
        h("span", { class: "deal-save", text: COPY.saveLine(tv.pct) })
      ])
    ]);
  }

  /* Local design preview only. Never runs on mintfind.co.uk. Example data must be
     injected by a local screenshot or preview script (window.MINTFIND_EXAMPLE_TRAVEL).
     It is never read from items.json or the live database. */
  function localExampleTravel() {
    if (typeof location === "undefined") return [];
    if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return [];
    var list = root.MINTFIND_EXAMPLE_TRAVEL;
    return Array.isArray(list) ? list.filter(Boolean) : [];
  }

  var api = {
    TYPES: TYPES,
    MIN_PERCENT: MIN_PERCENT,
    DEFAULT_MIN_PERCENT: DEFAULT_MIN_PERCENT,
    HISTORY_DAYS: HISTORY_DAYS,
    COPY: COPY,
    money: money,
    isTravelDeal: isTravelDeal,
    minDiscountPercent: minDiscountPercent,
    travelCompare: travelCompare,
    historyOk: historyOk,
    stayText: stayText,
    usualRefEl: usualRefEl,
    travelFactsEls: travelFactsEls,
    pricesEl: pricesEl,
    localExampleTravel: localExampleTravel
  };
  root.MintFindTravel = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
