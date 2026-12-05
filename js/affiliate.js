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

  var EBAY_CAMPID = "5339263666";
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

  /* Used and refurbished deals are compared with what the same model costs new today at a
     linkable UK retailer (never an RRP, never Amazon, never eBay). The saving is worked out
     here from the two prices, not read from the file, and a deal below 30% is rejected.
     Returns null when the comparison is missing or does not hold. */
  function usedCompare(deal) {
    var c = deal && deal.used_compare;
    if (!c || typeof c !== "object") return null;
    var now = Number(deal.now_price_gbp);
    var nw = Number(c.new_price_gbp);
    var retailer = String(c.retailer || "").trim();
    var checked = String(c.checked || "").trim();
    var u = asUrl(c.url);
    if (!isFinite(now) || !isFinite(nw) || now <= 0 || nw <= 0 || now >= nw) return null;
    if (!retailer || !checked || !u || u.protocol !== "https:") return null;
    if (isAmazonUkUrl(c.url) || isEbayUkUrl(c.url) || /^(amazon|ebay)/i.test(retailer)) return null;
    var pct = (nw - now) / nw * 100;
    if (pct < 30) return null;
    return { pct: Math.floor(pct), newPrice: nw, retailer: retailer, checked: checked, url: u.toString() };
  }

  /* A used deal is only listed when its comparison holds. New deals are unaffected. */
  function isListable(deal) {
    if (!deal) return false;
    if (deal.condition === "used") return !!usedCompare(deal);
    return true;
  }

  function conditionLabel(deal) {
    if (!deal) return "";
    if (deal.condition === "new") return "New";
    if (deal.condition === "used") return String(deal.condition_label || "").trim() || "Used";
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
    isListable: isListable,
    conditionLabel: conditionLabel,
    hideAmazonPrice: hideAmazonPrice,
    showAmazonBadge: showAmazonBadge,
    displayRetailer: displayRetailer,
    ctaLabel: ctaLabel,
    ctaRel: ctaRel,
    imageUrl: imageUrl
  };

  if (root) root.MintFindAffiliate = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
