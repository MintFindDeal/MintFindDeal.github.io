/* MintFind affiliate URL helpers.
   Data files store plain ebay.co.uk and amazon.co.uk addresses.
   This file adds tracking parameters at display time, so campaign IDs
   do not have to be baked into the shortlist JSON.

   eBay UK (EBAY-GB) tracking format, from the eBay Partner Network:
   https://partnerhelp.ebay.com/helpcenter/s/article/What-are-the-parameters-of-an-EPN-link
   [TARGET][?|&]mkevt=1&mkcid=1&mkrid=[ROTATION-ID]&siteid=[SITE-ID]&campid=[CAMPAIGN]&toolid=[TOOL-ID]
   eBay UK rotation ID: 710-53481-19255-0 (also listed at
   https://partnerhelp.ebay.com/helpcenter/s/article/Rotation-ID).
   eBay UK site ID: 3 (EBAY-GB). toolid 10001 is the website / Smart Links tool.

   Amazon UK Associates text-link format, from Amazon's own help:
   https://affiliate-program.amazon.co.uk/help/node/topic/GP38PJ6EUR6PFBEC
   https://www.amazon.co.uk/dp/ASIN/ref=nosim?tag=YOURASSOCIATEID
   (Amazon's example uses http; we use https. tag mintfind-21.)
*/
(function (root) {
  "use strict";

  var EBAY_CAMPID = "5339274263";
  var EBAY_MKRID = "710-53481-19255-0";
  var EBAY_SITEID = "3";
  var EBAY_TOOLID = "10001";
  var EBAY_PARAMS = ["mkevt", "mkcid", "mkrid", "siteid", "campid", "toolid", "customid"];
  var AMAZON_TAG = "mintfind-21";
  var ASIN_RE = /(?:\/(?:dp|gp\/product|gp\/aw\/d)\/)([A-Z0-9]{10})(?:[/?]|$)/i;
  var ASIN_BARE = /^[A-Z0-9]{10}$/i;
  var AMAZON_IMAGE_HOST = /(^|\.)((ssl-)?images-amazon\.com|media-amazon\.com|amazon\.(co\.uk|com))$/i;

  function asUrl(value) {
    try { return new URL(value); } catch (e) { return null; }
  }

  function hostOf(value) {
    var u = asUrl(value);
    return u ? u.hostname.replace(/^www\./, "").toLowerCase() : "";
  }

  function isEbayUkUrl(value) {
    var host = hostOf(value);
    return host === "ebay.co.uk" || host.slice(-11) === ".ebay.co.uk";
  }

  function isAmazonUkUrl(value) {
    var host = hostOf(value);
    return host === "amazon.co.uk" || host.slice(-13) === ".amazon.co.uk" || host === "amzn.eu";
  }

  function retailerName(deal) {
    return String((deal && (deal.retailer || deal.source)) || "").trim().toLowerCase();
  }

  function isEbayDeal(deal) {
    if (!deal) return false;
    var name = retailerName(deal);
    if (name === "ebay") return true;
    return isEbayUkUrl(deal.url || deal.affiliate_url || "");
  }

  function isAmazonDeal(deal) {
    if (!deal) return false;
    var name = retailerName(deal);
    if (name === "amazon" || name === "amazon uk" || name === "amazon.co.uk") return true;
    return isAmazonUkUrl(deal.url || deal.affiliate_url || "");
  }

  function isAffiliateDeal(deal) {
    if (!deal) return false;
    if (deal.affiliate === true) return true;
    if (deal.affiliate === false) return false;
    if (isEbayDeal(deal) || isAmazonDeal(deal)) return true;
    return !!(deal.affiliate_url && String(deal.affiliate_url).indexOf("http") === 0);
  }

  function extractAsin(value) {
    if (!value) return "";
    var raw = String(value).trim();
    if (ASIN_BARE.test(raw)) return raw.toUpperCase();
    var m = raw.match(ASIN_RE);
    if (m) return m[1].toUpperCase();
    var u = asUrl(raw);
    if (u) {
      var q = u.searchParams.get("asin") || u.searchParams.get("ASIN");
      if (q && ASIN_BARE.test(q)) return q.toUpperCase();
    }
    return "";
  }

  function ebayTrackedUrl(value) {
    if (!value || !isEbayUkUrl(value)) return value || "";
    var u = asUrl(value);
    if (!u) return value;
    EBAY_PARAMS.forEach(function (key) { u.searchParams.delete(key); });
    u.searchParams.set("mkevt", "1");
    u.searchParams.set("mkcid", "1");
    u.searchParams.set("mkrid", EBAY_MKRID);
    u.searchParams.set("siteid", EBAY_SITEID);
    u.searchParams.set("campid", EBAY_CAMPID);
    u.searchParams.set("toolid", EBAY_TOOLID);
    return u.toString();
  }

  function amazonTrackedUrl(value) {
    var asin = extractAsin(value);
    if (asin) return "https://www.amazon.co.uk/dp/" + asin + "/ref=nosim?tag=" + encodeURIComponent(AMAZON_TAG);
    if (!value) return "";
    if (!isAmazonUkUrl(value)) return value;
    var u = asUrl(value);
    if (!u) return value;
    u.searchParams.set("tag", AMAZON_TAG);
    return u.toString();
  }

  /* A deal may carry the exact share link issued by eBay (field share_url). It is used
     exactly as issued, because it holds the tracking ids for that share. */
  function exactShareUrl(deal) {
    var u = deal && deal.share_url;
    return u && isEbayUkUrl(u) && /^https:\/\//i.test(u) ? String(u) : "";
  }

  function trackedUrl(deal) {
    var exact = exactShareUrl(deal);
    if (exact) return exact;
    var raw = (deal && (deal.url || deal.affiliate_url)) || "";
    if (isAmazonDeal(deal) || isAmazonUkUrl(raw) || extractAsin(raw)) return amazonTrackedUrl(raw || (deal && deal.asin) || "");
    if (isEbayDeal(deal) || isEbayUkUrl(raw)) return ebayTrackedUrl(raw);
    return raw;
  }

  function isAmazonImage(value) {
    var host = hostOf(value);
    return !!host && AMAZON_IMAGE_HOST.test(host);
  }

  /* Hand-copied Amazon prices and % off figures are not shown.
     Associates rules only license product data obtained via PA-API,
     the Creators API, or an approved data feed. A % off badge is
     pricing information derived from those figures, so it is omitted too. */
  function hideAmazonPrice() { return true; }
  function showAmazonBadge() { return false; }

  /* Parse a calendar date from "5 Dec 2026", "5 December 2026", or YYYY-MM-DD.
     Returns a local Date at midnight, or null. */
  var MONTH_INDEX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  var MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var USED_MAX_AGE_DAYS = 7;

  function parseDay(value) {
    if (value == null || value === "") return null;
    var s = String(value).trim();
    // A bare word-boundary after the day would miss 2026-12-07T08:25:00Z, because T is a word character.
    var iso = s.match(/\b(\d{4})-(\d{2})-(\d{2})(?:[T\s]|$|\b)/);
    if (iso) {
      var y = Number(iso[1]), m = Number(iso[2]) - 1, d = Number(iso[3]);
      var dt = new Date(y, m, d);
      return (dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d) ? dt : null;
    }
    var named = s.match(/\b(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})\b/);
    if (named) {
      var mon = MONTH_INDEX[named[2].toLowerCase().slice(0, 3)];
      if (mon == null) return null;
      var day = Number(named[1]), year = Number(named[3]);
      var date = new Date(year, mon, day);
      return (date.getFullYear() === year && date.getMonth() === mon && date.getDate() === day) ? date : null;
    }
    return null;
  }

  function formatDay(date) {
    return date.getDate() + " " + MONTH_SHORT[date.getMonth()] + " " + date.getFullYear();
  }

  function ageInDays(date, now) {
    now = now || new Date();
    var a = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    var b = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    return Math.round((a - b) / 86400000);
  }

  function isFreshCheck(date, now) {
    if (!date) return false;
    var age = ageInDays(date, now);
    return age >= 0 && age <= USED_MAX_AGE_DAYS;
  }

  function optionalMoney(value) {
    if (value === null || value === undefined || value === "") return null;
    var n = Number(value);
    return isFinite(n) && n >= 0 ? n : undefined;
  }

  function roundPence(value) {
    return Math.round(value * 100) / 100;
  }

  /* eBay UK Buyer Protection fee charged to the buyer on items from UK private
     sellers (not business sellers). Applied to the item price only, not postage.
     £0.10 plus: 7% of the price up to £20, 4% of the portion from £20 to £300,
     2% of the portion from £300 to £4,000, nothing on the amount above £4,000.
     Rounded to the nearest penny. Returns 0 when the price is not a positive number. */
  function ebayBuyerProtectionFee(itemPrice) {
    var price = Number(itemPrice);
    if (!isFinite(price) || price <= 0) return 0;
    function band(from, to, rate) {
      if (price <= from) return 0;
      return (Math.min(price, to) - from) * rate;
    }
    return roundPence(0.10 + band(0, 20, 0.07) + band(20, 300, 0.04) + band(300, 4000, 0.02));
  }

  /* Buyer Protection applies to used eBay listings from private sellers.
     If seller_type is missing on a used eBay item, it is treated as private. */
  function usedBuyerFee(deal) {
    if (!deal || deal.condition !== "used" || !isEbayDeal(deal)) return 0;
    var kind = String(deal.seller_type || "").trim().toLowerCase();
    if (kind === "business") return 0;
    return ebayBuyerProtectionFee(deal.now_price_gbp);
  }

  /* What the visitor pays in total, for the "Under £10 / £20 / £50" quick filters: the price, plus
     postage when it is recorded, plus the eBay Buyer Protection fee on used items from private
     sellers. Amazon cards carry no price at all (Associates rules), so they have no total and are
     never matched by a price filter. Returns null when there is no usable price. */
  function totalToPay(deal) {
    if (!deal || isAmazonDeal(deal) || deal.hide_price === true) return null;
    var price = Number(deal.now_price_gbp != null ? deal.now_price_gbp : deal.sale_price);
    if (deal.now_price_gbp == null && deal.sale_price == null) return null;
    if (!isFinite(price) || price <= 0) return null;
    var postage = optionalMoney(deal.postage);
    if (postage === undefined) return null;
    return roundPence(price + (postage == null ? 0 : postage) + usedBuyerFee(deal));
  }

  /* Used and refurbished deals are compared with what the same model costs new today at a
     linkable UK retailer (never an RRP, never Amazon, never eBay). The saving is worked out
     here from the two totals, not read from the file, and a deal below 15% is rejected.
     Postage on the used item is added when a postage field is present (0 means free).
     An eBay Buyer Protection fee is added for used items from private sellers.
     The new price is taken as including delivery unless used_compare.delivery is set.
     A deal is also rejected when either check date is missing or more than 7 days old.
     Returns null when the comparison is missing or does not hold. */
  function usedCompare(deal, now) {
    var c = deal && deal.used_compare;
    if (!c || typeof c !== "object") return null;
    var usedPrice = Number(deal.now_price_gbp);
    var newPrice = Number(c.new_price_gbp);
    var retailer = String(c.retailer || "").trim();
    var u = asUrl(c.url);
    var postage = optionalMoney(deal.postage);
    var delivery = optionalMoney(c.delivery);
    if (postage === undefined || delivery === undefined) return null;
    if (!isFinite(usedPrice) || !isFinite(newPrice) || usedPrice <= 0 || newPrice <= 0) return null;
    if (!retailer || !u || u.protocol !== "https:") return null;
    if (isAmazonUkUrl(c.url) || isEbayUkUrl(c.url) || /^(amazon|ebay)/i.test(retailer)) return null;
    var buyerFee = usedBuyerFee(deal);
    var usedTotal = roundPence(usedPrice + (postage == null ? 0 : postage) + buyerFee);
    var newTotal = roundPence(newPrice + (delivery == null ? 0 : delivery));
    if (usedTotal >= newTotal) return null;
    var newChecked = parseDay(c.checked);
    var usedChecked = parseDay(deal.checked_at || deal.checked);
    if (!isFreshCheck(newChecked, now) || !isFreshCheck(usedChecked, now)) return null;
    var pct = (newTotal - usedTotal) / newTotal * 100;
    if (pct < 15) return null;
    return {
      pct: Math.floor(pct),
      newPrice: newPrice,
      newDelivery: delivery,
      newTotal: newTotal,
      usedPrice: usedPrice,
      postage: postage,
      buyerFee: buyerFee || 0,
      usedTotal: usedTotal,
      retailer: retailer,
      checked: formatDay(newChecked),
      usedChecked: formatDay(usedChecked),
      url: u.toString()
    };
  }

  /* A used deal is only listed when its comparison holds. A hotel, flight or
     holiday deal is only listed when it is at least 15% below the same seller's
     30-day usual price (js/travel.js). Every deal has the same 15% floor. */
  function isListable(deal, now) {
    if (!deal) return false;
    var travel = root.MintFindTravel;
    if (travel && travel.isTravelDeal(deal)) return !!travel.travelCompare(deal, now);
    if (deal.condition === "used") return !!usedCompare(deal, now);
    return true;
  }

  /* Show "Good – Refurbished" with an en dash, even if the file uses a hyphen-minus. */
  function conditionLabel(deal) {
    if (!deal) return "";
    if (deal.condition === "new") return "New";
    if (deal.condition === "used") {
      var label = String(deal.condition_label || "").trim() || "Used";
      return label.replace(/\s+-\s+/g, " \u2013 ");
    }
    return "";
  }

  function displayRetailer(deal) {
    if (!deal) return "";
    var retailer = (deal.retailer || "").trim();
    var seller = (deal.seller || deal.seller_name || "").trim();
    if (isEbayDeal(deal)) {
      var name = retailer || "eBay";
      return seller ? name + " · " + seller : name;
    }
    return retailer;
  }

  function ctaLabel(deal) {
    return isAmazonDeal(deal) ? "See today's price on Amazon" : "View deal";
  }

  /* A short line on Amazon cards, taken only from words already in the official title.
     A deal may also carry an explicit blurb; that is used if present. */
  /* If a brand is stored in all caps (for example ULTRAHUMAN), show it in title case
     on the card (Ultrahuman), like Ninja. Mixed-case brands are left as they are. */
  function displayBrand(deal) {
    var b = String(deal && deal.brand || "").trim();
    if (!b) return "";
    if (b !== b.toUpperCase() || !/[A-Z]/.test(b)) return b;
    return b.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, function (_, lead, ch) { return lead + ch.toUpperCase(); });
  }

  function amazonBlurb(deal) {
    if (deal && deal.blurb) return String(deal.blurb);
    var t = String(deal && deal.title || "").toLowerCase();
    if (t.indexOf("smart ring") !== -1 && t.indexOf("no subscription") !== -1) return "A smart ring with no subscription.";
    if (t.indexOf("cordless steam iron") !== -1) return "A cordless steam iron.";
    if (t.indexOf("frozen drinks maker") !== -1) return "A frozen drinks maker.";
    if (t.indexOf("air fryer") !== -1) return t.indexOf("11l") !== -1 ? "An 11L air fryer." : "An air fryer.";
    if (t.indexOf("frying pan set of 2") !== -1) return "A non-stick frying pan set of 2.";
    if (t.indexOf("hair mask") !== -1) return t.indexOf("brightening") !== -1 ? "A brightening hair mask." : "A hair mask.";
    if (t.indexOf("logo sweatshirt") !== -1) return (t.indexOf("men's") !== -1 || t.indexOf("mens ") !== -1) ? "A men's logo sweatshirt." : "A logo sweatshirt.";
    if (t.indexOf("slim fit jeans") !== -1) return "Slim fit jeans.";
    if (t.indexOf("portable camping toilet") !== -1) return t.indexOf("22l") !== -1 ? "A 22L portable camping toilet." : "A portable camping toilet.";
    if (t.indexOf("fire tv stick 4k select") !== -1) return "A Fire TV Stick 4K Select.";
    if (t.indexOf("battery video doorbell") !== -1) return "A battery video doorbell.";
    if (t.indexOf("3-in-1 ultimate snack maker") !== -1) return "A 3-in-1 snack maker.";
    if (t.indexOf("ear climber") !== -1) return t.indexOf("sterling silver") !== -1 ? "Sterling silver ear climber earrings." : "Ear climber earrings.";
    if (t.indexOf("wireless gaming headset") !== -1) return "A wireless gaming headset.";
    if (t.indexOf("echo dot (2022") !== -1) return "An Echo Dot smart speaker.";
    if (t.indexOf("outdoor camera 2k") !== -1) return "A plug-in outdoor camera.";
    if (t.indexOf("pulse oximeter") !== -1) return "A Bluetooth pulse oximeter.";
    if (t.indexOf("instant pot duo 5.7l") !== -1) return "A 5.7L 7-in-1 multi cooker.";
    if (t.indexOf("wenko base ironing board") !== -1) return "An ironing board.";
    if (t.indexOf("501 original fit jeans") !== -1) return "Original fit jeans.";
    if (t.indexOf("512 slim taper") !== -1) return "Slim taper jeans.";
    if (t.indexOf("flannel check shirt") !== -1) return "A flannel check shirt.";
    if (t.indexOf("maze star") !== -1) return "A sterling silver pendant.";
    if (t.indexOf("h2081") !== -1) return "Sterling silver stud earrings.";
    if (t.indexOf("tinted moisturiser spf30") !== -1) return "A tinted moisturiser with SPF30.";
    if (t.indexOf("bye bye pores") !== -1) return "A pressed powder.";
    if (t.indexOf("fc-mt210") !== -1) return "A 9-speed chainset.";
    if (t.indexOf("sx eagle") !== -1) return "A 12-speed rear derailleur.";
    if (t.indexOf("happy sammies") !== -1) return "A kids' upright cabin suitcase.";
    if (t.indexOf("rite in the rain") !== -1) return "A weatherproof notebook.";
    if (t.indexOf("moleskine 18-month weekly planner") !== -1) return "An 18-month weekly planner.";
    if (t.indexOf("mini whiteboards") !== -1) return "A pack of 30 mini whiteboards.";
    return "";
  }

  function ctaRel(deal) {
    return isAffiliateDeal(deal) ? "sponsored nofollow noopener noreferrer" : "noopener noreferrer";
  }

  function imageUrl(deal) {
    if (!deal) return "";
    var image = String(deal.image || deal.image_url || "").trim();
    if (!image) return "";
    if (isAmazonDeal(deal) || isAmazonImage(image)) return "";
    return image;
  }

  var api = {
    EBAY_CAMPID: EBAY_CAMPID,
    EBAY_MKRID: EBAY_MKRID,
    EBAY_SITEID: EBAY_SITEID,
    EBAY_TOOLID: EBAY_TOOLID,
    AMAZON_TAG: AMAZON_TAG,
    isEbayUkUrl: isEbayUkUrl,
    isAmazonUkUrl: isAmazonUkUrl,
    isEbayDeal: isEbayDeal,
    isAmazonDeal: isAmazonDeal,
    isAffiliateDeal: isAffiliateDeal,
    isAmazonImage: isAmazonImage,
    extractAsin: extractAsin,
    ebayTrackedUrl: ebayTrackedUrl,
    amazonTrackedUrl: amazonTrackedUrl,
    trackedUrl: trackedUrl,
    exactShareUrl: exactShareUrl,
    usedCompare: usedCompare,
    totalToPay: totalToPay,
    parseDay: parseDay,
    formatDay: formatDay,
    isFreshCheck: isFreshCheck,
    USED_MAX_AGE_DAYS: USED_MAX_AGE_DAYS,
    ebayBuyerProtectionFee: ebayBuyerProtectionFee,
    usedBuyerFee: usedBuyerFee,
    isListable: isListable,
    minDiscountPercent: function (deal) {
      return root.MintFindTravel ? root.MintFindTravel.minDiscountPercent(deal) : 15;
    },
    conditionLabel: conditionLabel,
    hideAmazonPrice: hideAmazonPrice,
    showAmazonBadge: showAmazonBadge,
    displayRetailer: displayRetailer,
    ctaLabel: ctaLabel,
    displayBrand: displayBrand,
    amazonBlurb: amazonBlurb,
    ctaRel: ctaRel,
    imageUrl: imageUrl
  };

  if (root) root.MintFindAffiliate = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
