#!/usr/bin/env node
/* MintFind eBay UK deals importer. Run by .github/workflows/import-ebay-deals.yml every
   6 hours, on GitHub's computers (never on the website, never in the browser).

   What it does
   1. Asks the eBay Browse API (marketplace EBAY_GB, ebay.co.uk, GBP) for NEW, fixed-price
      listings in the nine locked categories, from UK sellers, shipped to the UK.
   2. Keeps only listings where eBay itself shows a previous ("Was") price and the price is
      at least 15% below it. Price treatments MINIMUM_ADVERTISED_PRICE (price hidden until
      checkout) and anything without eBay's own previous price are skipped. No RRP is ever
      invented or typed in here.
   3. Writes the survivors to public.deals (source = 'ebay', upsert key source + external_id),
      with a private row in public.deal_evidence, and sets checked_at on every run.
   4. Hides eBay rows that have not been seen for 7 days (expires_at + expired_reason, the
      same fields scripts/deals-health.mjs uses). The database also hides any row whose
      checked_at is more than 7 London days old, so a stopped importer cannot leave old
      prices on the site.

   USED ITEMS ARE NOT IMPORTED. The rule for used deals is a saving of at least 15% against
   the same model sold new, in stock, at a linkable UK shop (never Amazon or eBay), including
   postage and the eBay Buyer Protection fee. There is no automated new-price lookup yet, so
   every used listing is skipped and counted in the log. Add a verified new-price source
   before changing that.

   Links: affiliate_url is the item's ebay.co.uk address with the UK eBay Partner Network
   tracking added (campid from EBAY_CAMPAIGN_ID, mkrid 710-53481-19255-0, siteid 3, toolid
   10001, mkevt 1, mkcid 1). js/affiliate.js re-applies the same parameters when a card is
   drawn, so the site and this file agree.

   Environment (secrets are never printed):
     EBAY_CLIENT_ID, EBAY_CLIENT_SECRET   eBay developer app keys (production). If either is
                                          empty the run ends quietly with exit code 0.
     EBAY_CAMPAIGN_ID                     EPN campaign id (digits). Without it links are stored
                                          untracked (the site still tracks them at display time).
     SUPABASE_URL                         https://<project>.supabase.co
     SUPABASE_SECRET_KEY                  secret (or service_role) key. Not needed for DRY_RUN.
     DRY_RUN                              "true": read from eBay, write nothing anywhere.
     EBAY_MAX_PER_CATEGORY                most deals kept per category per run (default 25).
     EBAY_PAGE_SIZE                       listings read per search, 1 to 200 (default 100).
     EBAY_STALE_DAYS                      hide eBay rows not seen for this many days (default 7).

   Quality rules added 11 Dec 2026 after the first dry run (86 passed, but the top of the list
   was cheap generic "TWS" earbuds with inflated was-prices and near-duplicate listings):
   at least £15, no generic / dropship / keyword-stuffed titles, no "Unbranded" brand, more
   than 75% off only for a named brand at £25 or more, near-duplicate titles collapsed, and at
   most 2 deals from one seller in one category.

   Same product, many sellers (added 18 Dec 2026): before insert, candidates and the eBay
   rows already published are grouped by normalised title (token-set similarity 0.8),
   identical image URL, and eBay epid or item group when the listing has one. Only the
   cheapest stays (seller feedback breaks a tie). The others are skipped, and a published
   row that loses is hidden.

   Freshness (eBay API licence): every published eBay row is re-read with Browse API
   getItems, whether or not it was in this run's search. Price, was-price and the check
   time are updated. A listing that has ended, is out of stock, or is no longer at least
   15% off is unpublished. Calls are batched (20, the API maximum) with a pause between
   batches, and HTTP 429 is retried.
*/
import { appendFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const dedupe = require("../js/dedupe.js");

export const MARKETPLACE = "EBAY_GB";
export const MIN_DISCOUNT = 15;          // floor in all nine categories since 12 Dec 2026 (was 30)
export const MAX_DISCOUNT = 90;          // above this the "was" price is not believable
export const MIN_SALE_PRICE = 15;        // pounds; under £15 is mostly cheap marketplace tat (was £5)
export const MIN_FEEDBACK_PERCENT = 98;
export const MIN_FEEDBACK_SCORE = 50;
export const SOURCE = "ebay";
export const EPN = { mkevt: "1", mkcid: "1", mkrid: "710-53481-19255-0", siteid: "3", toolid: "10001" };
/* eBay's own previous-price treatments. LIST_PRICE is eBay's strike-through ("Was") price,
   the price the seller recently listed the item for or sold it for. MARKDOWN is a seller
   promotion with a Was price and an end date. MINIMUM_ADVERTISED_PRICE hides the real price. */
export const ACCEPTED_TREATMENTS = new Set(["LIST_PRICE", "MARKDOWN"]);
export const CATEGORIES = ["clothing", "home", "electricals", "jewellery", "outdoor", "travel", "sports", "beauty", "office"];

/* eBay UK top-level category ids (null = search by words only). Each entry is one Browse
   search. A search that eBay rejects is logged and skipped; the run carries on. */
const CLOTHING = "11450", HOME = "11700", PHONES = "15032", COMPUTERS = "58058", ELECTRONICS = "293",
  GAMES = "1249", JEWELLERY = "281", SPORT = "888", BEAUTY = "26395", BUSINESS = "12576";
export const SEARCHES = [
  ["clothing", CLOTHING, "women dress coat jumper"], ["clothing", CLOTHING, "men jacket hoodie trousers"],
  ["clothing", CLOTHING, "trainers boots shoes"], ["clothing", CLOTHING, "handbag wallet scarf"],
  ["home", HOME, "sofa armchair"], ["home", HOME, "mattress bed frame"], ["home", HOME, "duvet bedding set"],
  ["home", HOME, "rug curtains"], ["home", HOME, "lamp ceiling light"], ["home", HOME, "cookware pan set"],
  ["home", HOME, "storage cabinet shelf"], ["home", HOME, "garden furniture"], ["home", HOME, "power tool drill"],
  ["electricals", PHONES, "smartphone"], ["electricals", PHONES, "wireless earbuds"], ["electricals", COMPUTERS, "laptop tablet"],
  ["electricals", ELECTRONICS, "television soundbar headphones"], ["electricals", GAMES, "games console controller"],
  ["electricals", HOME, "air fryer kettle coffee machine"], ["electricals", ELECTRONICS, "smart plug bulb camera"],
  ["jewellery", JEWELLERY, "ring gold silver"], ["jewellery", JEWELLERY, "necklace pendant"], ["jewellery", JEWELLERY, "earrings bracelet"],
  ["jewellery", JEWELLERY, "watch"],
  ["outdoor", SPORT, "camping tent"], ["outdoor", SPORT, "sleeping bag camping mat"], ["outdoor", SPORT, "hiking backpack rucksack"],
  ["outdoor", SPORT, "camping stove cooking"], ["outdoor", SPORT, "torch headlamp lantern"], ["outdoor", SPORT, "camping chair table"],
  ["outdoor", CLOTHING, "hiking boots waterproof jacket"],
  ["travel", null, "suitcase luggage"], ["travel", null, "cabin bag carry on"], ["travel", null, "travel adapter packing cubes"],
  ["travel", CLOTHING, "swimsuit bikini beachwear"],
  ["sports", SPORT, "dumbbell weights yoga mat"], ["sports", SPORT, "bicycle cycling"], ["sports", SPORT, "golf clubs"],
  ["sports", SPORT, "tennis badminton racket"], ["sports", SPORT, "running shoes"], ["sports", CLOTHING, "sportswear gym leggings"],
  ["beauty", BEAUTY, "hair dryer straighteners"], ["beauty", BEAUTY, "electric shaver hair clippers"], ["beauty", BEAUTY, "skincare serum moisturiser"],
  ["beauty", BEAUTY, "perfume eau de parfum"], ["beauty", BEAUTY, "makeup palette"],
  ["office", BUSINESS, "office chair"], ["office", BUSINESS, "office desk"], ["office", COMPUTERS, "computer monitor"],
  ["office", COMPUTERS, "keyboard mouse"], ["office", COMPUTERS, "printer"]
].map(([category, ebayCategoryId, query]) => ({ category, ebayCategoryId, query }));

/* Generic, dropship and keyword-stuffed listings. "TWS" (true wireless stereo) is the usual
   marker of unbranded budget earbuds. */
export const GENERIC_TITLE = new RegExp([
  "\\btws\\b",
  "\\bair[\\s-]?in[\\s-]?ear[\\s-]?pods?\\b",
  "\\bpods?[\\s-]?buds\\b",
  "\\bunbranded\\b",
  "\\bgeneric\\b",
  "\\bno[\\s-]?brand\\b",
  "\\bcompatible\\s+(with|for)\\b",
  "\\breplacement\\s+(for|of)\\b",
  "\\b(fits|fit)\\s+for\\b",
  "\\bdropship(ping)?\\b"
].join("|"), "i");

/* Phone and tablet makers. A title naming two or more different ones ("for iPhone Samsung",
   "iPhone & Android", "iPhone/Samsung/Huawei") is compatibility keyword stuffing. */
const DEVICE_MAKERS = [
  ["apple", /\b(iphone|ipad|airpods|apple)\b/i],
  ["samsung", /\b(samsung|galaxy)\b/i],
  ["android", /\bandroid\b/i],
  ["huawei", /\bhuawei\b/i],
  ["xiaomi", /\b(xiaomi|redmi|poco)\b/i],
  ["oppo", /\boppo\b/i],
  ["vivo", /\bvivo\b/i],
  ["oneplus", /\boneplus\b/i],
  ["google", /\b(google pixel|pixel)\b/i],
  ["motorola", /\b(motorola|moto)\b/i],
  ["honor", /\bhonor\b/i],
  ["nokia", /\bnokia\b/i],
  ["sony", /\bxperia\b/i],
  ["lg", /\blg\b/i]
];
export function isKeywordStuffed(title) {
  return DEVICE_MAKERS.filter(([, re]) => re.test(String(title || ""))).length >= 2;
}

/* eBay brand values that mean "no brand". */
const NO_BRAND = /^(unbranded|generic|does not apply|doesn'?t apply|not applicable|n\/?a|none|no brand|unknown|-+|\.)$/i;
export function brandOf(item) {
  const b = cleanText(item && item.brand);
  return b || "";
}

/* Deep discounts: over 75% off is only believable for a named brand at a sensible price.
   Anything over 75% off under £25, or over 75% off without a named brand, is skipped.
   Over MAX_DISCOUNT (90%) is always skipped.

   Search results from the eBay Browse API may not include the brand field, so a listing also
   counts as branded when its title names a well-known brand (below). This keeps genuine deep
   discounts such as a Clogau ring at £29 (was £139, 79% off). */
export const KNOWN_BRANDS = [
  "clogau", "pandora", "swarovski", "links of london", "monica vinader", "tiffany", "cartier", "tag heuer", "seiko",
  "citizen", "casio", "g-shock", "garmin", "fitbit", "apple", "samsung", "sony", "bose", "sennheiser", "jbl", "beats",
  "marshall", "lg", "panasonic", "philips", "dyson", "shark", "ninja", "delonghi", "de'longhi", "kitchenaid",
  "kenwood", "breville", "nespresso", "russell hobbs", "bosch", "siemens", "neff", "miele", "hoover", "vax", "karcher",
  "makita", "dewalt", "stanley", "ryobi", "hisense", "tcl", "sonos", "microsoft", "xbox", "nintendo", "logitech",
  "lenovo", "hp", "dell", "asus", "acer", "canon", "nikon", "gopro", "google", "huawei", "nike", "adidas",
  "puma", "under armour", "new balance", "asics", "reebok", "the north face", "columbia", "berghaus",
  "craghoppers", "jack wolfskin", "salomon", "merrell", "timberland", "ugg", "clarks", "dr. martens",
  "dr martens", "levi's", "levis", "ralph lauren", "tommy hilfiger", "calvin klein", "hugo boss", "ted baker",
  "barbour", "superdry", "joules", "fatface", "fat face", "michael kors", "samsonite",
  "antler", "eastpak", "osprey", "deuter", "vango", "coleman", "outwell", "yeti", "hydro flask",
  "bowers & wilkins", "bowers and wilkins", "bang & olufsen", "oral-b", "oral b", "braun", "remington",
  "ghd", "babyliss", "revlon", "clarins", "estee lauder", "clinique", "lancome", "chanel", "dior", "ysl",
  "yves saint laurent", "gucci", "armani", "jo malone", "elemis", "charlotte tilbury", "nars",
  "olaplex", "kerastase", "silentnight", "silent night", "dunelm", "john lewis", "emma",
  "herman miller", "steelcase", "epson", "brother", "le creuset", "staub", "pyrex",
  "joseph joseph", "wedgwood", "villeroy", "royal doulton", "waterford", "mulberry", "radley", "cath kidston",
  "bowflex", "everlast", "peloton", "specialized", "titleist", "callaway", "wilson",
  "yonex", "speedo", "oakley", "ray-ban", "ray ban"
];
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const KNOWN_BRAND_RE = new RegExp("(^|[^a-z0-9])(" + KNOWN_BRANDS.map(escapeRe).join("|") + ")(?=$|[^a-z0-9])", "i");
export function titleHasKnownBrand(title) {
  return KNOWN_BRAND_RE.test(String(title || ""));
}
export const DEEP_DISCOUNT = 75;
export const DEEP_DISCOUNT_MIN_PRICE = 25;

const JUNK_TITLE = /\b(job\s?lot|spares?|repairs?|faulty|damaged|for parts|not working|read (the )?description|replica|counterfeit|fake|refurb(ished)?|pre-?owned|used|open box|ex-?display|grade [abc])\b/i;

/* ---------- small helpers ---------- */

export function money(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export function legacyId(item) {
  const raw = String((item && (item.legacyItemId || item.itemId)) || "");
  const m = raw.match(/^v1\|(\d{9,})\|\d+$/) || raw.match(/^(\d{9,})$/);
  return m ? m[1] : "";
}

/* The plain, untracked ebay.co.uk item address: https://www.ebay.co.uk/itm/<id>. */
export function plainItemUrl(item) {
  let u;
  try { u = new URL(item.itemWebUrl); } catch { return ""; }
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  if (u.protocol !== "https:" || !(host === "ebay.co.uk" || host.endsWith(".ebay.co.uk"))) return "";
  const id = legacyId(item);
  if (!id) return "";
  return `https://www.ebay.co.uk/itm/${id}`;
}

export function trackedUrl(plain, campaignId) {
  if (!plain || !/^\d{6,}$/.test(String(campaignId || ""))) return plain || "";
  const u = new URL(plain);
  u.searchParams.set("mkevt", EPN.mkevt);
  u.searchParams.set("mkcid", EPN.mkcid);
  u.searchParams.set("mkrid", EPN.mkrid);
  u.searchParams.set("siteid", EPN.siteid);
  u.searchParams.set("campid", String(campaignId));
  u.searchParams.set("toolid", EPN.toolid);
  return u.toString();
}

function cleanText(v) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
}

function slugOf(id) {
  return `ebay-${id}`;
}

export function genderOf(title) {
  const t = String(title || "").toLowerCase();
  if (/\b(women'?s?|womens|ladies|lady'?s)\b/.test(t)) return "women";
  if (/\b(men'?s|mens)\b/.test(t)) return "men";
  if (/\b(girls?'?s?)\b/.test(t)) return "girls";
  if (/\b(boys?'?s?)\b/.test(t)) return "boys";
  if (/\b(baby|infant|newborn)\b/.test(t)) return "baby";
  if (/\bkids?'?s?\b|\bchildren'?s?\b/.test(t)) return "kids";
  if (/\bunisex\b/.test(t)) return "unisex";
  return null;
}

/* Cheapest fixed postage in pounds, 0 for free, null when not known or worked out at checkout. */
export function postageOf(item) {
  const opts = Array.isArray(item.shippingOptions) ? item.shippingOptions : [];
  let best = null;
  for (const o of opts) {
    if (o && o.shippingCostType && String(o.shippingCostType).toUpperCase() !== "FIXED") continue;
    const c = o && o.shippingCost;
    if (!c || (c.currency && c.currency !== "GBP")) continue;
    const v = money(c.value);
    if (v !== null && (best === null || v < best)) best = v;
  }
  return best;
}

/* ---------- the rules, one listing at a time ---------- */

/* Returns { deal } when the listing passes, or { skip: "reason" }. Pure: no network, no clock. */
export function evaluateListing(item, search, ctx) {
  const id = legacyId(item);
  const title = cleanText(item && item.title);
  if (!id || !title) return { skip: "no id or title" };
  const isNew = String(item.conditionId || "") === "1000" || /^new( with tags)?$/i.test(cleanText(item.condition));
  if (!isNew) return { skip: "used" };   // used deals need a verified new-price comparison, see header
  if (JUNK_TITLE.test(title)) return { skip: "junk title" };
  if (GENERIC_TITLE.test(title) || isKeywordStuffed(title)) return { skip: "generic or keyword-stuffed title" };
  const brand = brandOf(item);
  if (brand && NO_BRAND.test(brand)) return { skip: "unbranded" };
  if (item.priceDisplayCondition) return { skip: "price hidden until checkout" };
  if (!item.price || item.price.currency !== "GBP") return { skip: "not GBP" };
  const mp = item.marketingPrice;
  if (!mp || !mp.originalPrice) return { skip: "no eBay was-price" };
  if (!ACCEPTED_TREATMENTS.has(String(mp.priceTreatment || "").toUpperCase())) return { skip: "was-price type not accepted" };
  if (mp.originalPrice.currency && mp.originalPrice.currency !== "GBP") return { skip: "not GBP" };
  const sale = money(item.price.value);
  const was = money(mp.originalPrice.value);
  if (sale === null || was === null || was <= 0 || sale >= was) return { skip: "no real saving" };
  if (sale < MIN_SALE_PRICE) return { skip: "price too low" };
  const exact = ((was - sale) / was) * 100;
  if (exact < MIN_DISCOUNT) return { skip: "under " + MIN_DISCOUNT + "%" };
  if (exact > MAX_DISCOUNT) return { skip: "was-price not believable" };
  if (exact > DEEP_DISCOUNT && (sale < DEEP_DISCOUNT_MIN_PRICE || !(brand || titleHasKnownBrand(title)))) return { skip: "deep discount not believable" };
  const country = item.itemLocation && item.itemLocation.country;
  if (country && country !== "GB") return { skip: "not in the UK" };
  const seller = item.seller || {};
  const pct = Number(seller.feedbackPercentage), score = Number(seller.feedbackScore);
  if (!(pct >= MIN_FEEDBACK_PERCENT) || !(score >= MIN_FEEDBACK_SCORE)) return { skip: "seller feedback too low" };
  const image = cleanText(item.image && item.image.imageUrl) || cleanText(item.thumbnailImages && item.thumbnailImages[0] && item.thumbnailImages[0].imageUrl);
  if (!/^https:\/\//i.test(image)) return { skip: "no image" };
  const plain = plainItemUrl(item);
  if (!plain) return { skip: "not an ebay.co.uk link" };
  if (!CATEGORIES.includes(search.category)) return { skip: "unknown category" };

  const postage = postageOf(item);
  const discount = Math.round(exact * 100) / 100;
  const row = {
    source: SOURCE,
    external_id: id,
    slug: slugOf(id),
    title: title.slice(0, 180),
    brand: brand || null,
    retailer: "eBay",
    category: search.category,
    gender: ["clothing", "travel", "sports"].includes(search.category) ? genderOf(title) : null,
    condition: "new",
    condition_label: "New",
    affiliate_url: trackedUrl(plain, ctx.campaignId),
    share_url: null,
    image_url: image,
    sale_price: sale,
    original_price: was,
    discount_percent: discount,
    ref_label: "Was",
    ref_caption: null,
    rrp: false,
    hide_price: false,
    affiliate: true,
    seller_name: cleanText(seller.username) || null,
    seller_type: null,
    postage,
    checked_at: ctx.nowIso,
    published: true,
    expires_at: null,
    expired_reason: null,
    new_price_gbp: null, new_delivery_gbp: null, new_retailer: null, new_url: null, new_checked_at: null
  };
  const evidence = {
    used_price_seen: sale,
    new_price_seen: was,
    postage_seen: postage,
    screenshot: null,
    notes: `eBay Browse API, ${MARKETPLACE}, item ${id}. Price £${sale.toFixed(2)}; eBay was-price £${was.toFixed(2)} (${String(mp.priceTreatment).toUpperCase()}); ${discount}% off. Seller ${cleanText(seller.username) || "unknown"} (${pct}% positive, ${score} feedback). Condition: New. No RRP used.`
  };
  return {
    deal: {
      row, evidence, discount,
      feedbackPercent: pct,
      feedbackScore: score,
      epid: epidOf(item),
      itemGroup: itemGroupOf(item)
    }
  };
}

function epidOf(item) {
  const e = cleanText(item && item.epid);
  return e && e !== "0" ? e : "";
}

/* Browse API item summaries expose the catalogue group as itemGroupHref
   (.../item_group/123) or, less often, a bare itemGroupId. */
function itemGroupOf(item) {
  const raw = cleanText(item && (item.itemGroupId || item.itemGroupHref || ""));
  if (!raw) return "";
  const fromHref = raw.match(/item_group\/([^/?#]+)/i);
  if (fromHref) return fromHref[1];
  return /^[A-Za-z0-9|-]{4,}$/.test(raw) && !/^https?:/i.test(raw) ? raw : "";
}

/* ---------- near-duplicate titles (shared with the website, js/dedupe.js) ---------- */

export const NEAR_DUPLICATE_SIMILARITY = dedupe.NEAR_DUPLICATE_SIMILARITY;
export const PRODUCT_SIMILARITY = dedupe.PRODUCT_SIMILARITY;
export const titleTokens = dedupe.titleTokens;
export const titleSimilarity = dedupe.titleSimilarity;
export const isNearDuplicate = dedupe.isNearDuplicate;
export const planDuplicates = dedupe.planDuplicates;
export const idsToUnpublish = dedupe.idsToUnpublish;
export const MAX_PER_SELLER_PER_CATEGORY = 2;

/* Several searches can return the same listing. Keep one of each listing, then one of each
   group of near-duplicate titles, then the best savings first; at most
   MAX_PER_SELLER_PER_CATEGORY deals from one seller in one category, and at most `perCategory`
   per category so no shelf is flooded. */
export function selectDeals(found, perCategory) {
  const byId = new Map();
  for (const d of found) if (!byId.has(d.row.external_id) || byId.get(d.row.external_id).discount < d.discount) byId.set(d.row.external_id, d);
  const ranked = [...byId.values()].sort((a, b) => b.discount - a.discount || a.row.external_id.localeCompare(b.row.external_id));

  /* Near-duplicates: the best (biggest saving) of each group survives. Compared across
     categories too, so the same product is not shown on two shelves. */
  const kept = [];
  const keptTokens = [];
  for (const d of ranked) {
    const t = titleTokens(d.row.title);
    if (keptTokens.some((k) => isNearDuplicate(k, t))) continue;
    kept.push(d);
    keptTokens.push(t);
  }

  const counts = {};
  const sellerCounts = new Map();
  const out = [];
  for (const d of kept) {
    const c = d.row.category;
    const seller = cleanText(d.row.seller_name).toLowerCase();
    const sk = seller ? `${c}|${seller}` : "";
    if (sk && (sellerCounts.get(sk) || 0) >= MAX_PER_SELLER_PER_CATEGORY) continue;
    if ((counts[c] || 0) + 1 > perCategory) continue;
    counts[c] = (counts[c] || 0) + 1;
    if (sk) sellerCounts.set(sk, (sellerCounts.get(sk) || 0) + 1);
    out.push(d);
  }
  return out;
}

/* ---------- eBay ---------- */

const API = "https://api.ebay.com";
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchRetry(fetchImpl, url, init, sleep, tries = 3) {
  let res;
  for (let i = 1; i <= tries; i++) {
    res = await fetchImpl(url, init);
    if (res.status !== 429 && res.status < 500) return res;
    if (i < tries) await sleep(500 * 2 ** (i - 1));
  }
  return res;
}

async function snippet(res) {
  try { return (await res.text()).replace(/\s+/g, " ").trim().slice(0, 200); } catch { return ""; }
}

export async function getToken(env, fetchImpl, sleep) {
  const clientId = String(env.EBAY_CLIENT_ID || "").trim();
  const clientSecret = String(env.EBAY_CLIENT_SECRET || "").trim();
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetchRetry(fetchImpl, `${API}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials&scope=" + encodeURIComponent(`${API}/oauth/api_scope`)
  }, sleep);
  if (!res.ok) throw new Error(`eBay sign-in failed (HTTP ${res.status}): ${await snippet(res)}. Check EBAY_CLIENT_ID and EBAY_CLIENT_SECRET are the Production keys.`);
  const body = await res.json();
  if (!body || !body.access_token) throw new Error("eBay sign-in answered without an access token.");
  return body.access_token;
}

export async function searchEbay(token, search, limit, fetchImpl, sleep) {
  const params = new URLSearchParams({
    q: search.query,
    limit: String(limit),
    filter: "buyingOptions:{FIXED_PRICE},conditionIds:{1000},deliveryCountry:GB,itemLocationCountry:GB"
  });
  if (search.ebayCategoryId) params.set("category_ids", search.ebayCategoryId);
  const res = await fetchRetry(fetchImpl, `${API}/buy/browse/v1/item_summary/search?${params}`, {
    headers: { Authorization: `Bearer ${token}`, "X-EBAY-C-MARKETPLACE-ID": MARKETPLACE, Accept: "application/json" }
  }, sleep);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await snippet(res)}`);
  const body = await res.json();
  return Array.isArray(body && body.itemSummaries) ? body.itemSummaries : [];
}

/* ---------- Supabase (REST, secret key, server side only) ---------- */

function makeDb(base, key, fetchImpl) {
  async function api(method, pathAndQuery, body, prefer) {
    const headers = { apikey: key, Accept: "application/json", "Content-Type": "application/json" };
    if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
    if (prefer) headers.Prefer = prefer;
    const res = await fetchImpl(`${base}/rest/v1/${pathAndQuery}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${pathAndQuery.split("?")[0]} answered ${res.status}: ${text.replace(/\s+/g, " ").slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  return { api };
}

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/* Published eBay rows, so a new listing can be compared with what is already on the site. */
/* Browse getItems accepts at most 20 RESTful item ids per call. */
export const REFRESH_BATCH = 20;
export const REFRESH_PAUSE_MS = 300;

export function itemRestId(externalId) {
  const id = String(externalId || "").trim();
  return /^\d{9,}$/.test(id) ? `v1|${id}|0` : "";
}

/* What to do with one Browse API item that is already published.
   action "update" keeps it and refreshes the price. action "unpublish" takes it down. */
export function assessRefresh(item, now = new Date()) {
  const nowIso = now.toISOString();
  if (!item || typeof item !== "object") return { action: "unpublish", reason: "Ended or no longer listed on eBay" };
  const end = item.itemEndDate ? new Date(item.itemEndDate) : null;
  if (end && Number.isFinite(end.getTime()) && end.getTime() <= now.getTime()) {
    return { action: "unpublish", reason: "Listing ended on eBay" };
  }
  const avail = Array.isArray(item.estimatedAvailabilities) ? item.estimatedAvailabilities : [];
  const states = avail.map((a) => String(a && a.estimatedAvailabilityStatus || "").toUpperCase());
  const inStock = states.some((s) => s === "IN_STOCK" || s === "LIMITED_STOCK");
  const outOfStock = states.includes("OUT_OF_STOCK") && !inStock;
  const qty = avail.reduce((n, a) => n + (Number(a && a.estimatedAvailableQuantity) || 0), 0);
  if (outOfStock || (avail.length && !inStock && qty <= 0 && states.length)) {
    return { action: "unpublish", reason: "Out of stock on eBay" };
  }
  const price = item.price;
  const mp = item.marketingPrice;
  const sale = price ? money(price.value) : null;
  const was = mp && mp.originalPrice ? money(mp.originalPrice.value) : null;
  const treatment = String(mp && mp.priceTreatment || "").toUpperCase();
  const wasGbp = !mp || !mp.originalPrice || !mp.originalPrice.currency || mp.originalPrice.currency === "GBP";
  const saleGbp = price && price.currency === "GBP";
  if (!saleGbp || sale == null || was == null || was <= 0 || sale >= was || !wasGbp || !ACCEPTED_TREATMENTS.has(treatment)) {
    return { action: "unpublish", reason: "No longer at least 15% off" };
  }
  const exact = ((was - sale) / was) * 100;
  if (exact < MIN_DISCOUNT || exact > MAX_DISCOUNT) {
    return { action: "unpublish", reason: exact > MAX_DISCOUNT ? "Was-price no longer believable" : "No longer at least 15% off" };
  }
  return {
    action: "update",
    patch: {
      sale_price: sale,
      original_price: was,
      discount_percent: Math.round(exact * 100) / 100,
      checked_at: nowIso,
      published: true,
      expires_at: null,
      expired_reason: null
    }
  };
}

export async function fetchItemsBatch(token, itemIds, fetchImpl, sleep) {
  const query = itemIds.map((id) => encodeURIComponent(id)).join(",");
  const res = await fetchRetry(fetchImpl, `${API}/buy/browse/v1/item?item_ids=${query}`, {
    headers: { Authorization: `Bearer ${token}`, "X-EBAY-C-MARKETPLACE-ID": MARKETPLACE, Accept: "application/json" }
  }, sleep);
  if (res.status === 404) return { items: [] };
  if (!res.ok) throw new Error(`getItems HTTP ${res.status}: ${await snippet(res)}`);
  const body = await res.json();
  return { items: Array.isArray(body && body.items) ? body.items : [] };
}

/* Re-check every published eBay row. Returns the rows that are still for sale,
   with the new prices copied onto them so de-duplication sees the fresh price. */
export async function refreshPublished(db, token, rows, now, fetchImpl, sleep, log) {
  const targets = (rows || []).filter((r) => r && r.id && itemRestId(r.external_id));
  const still = [];
  const dropped = new Set();
  let updated = 0, unpublished = 0, failed = 0;
  for (let i = 0; i < targets.length; i += REFRESH_BATCH) {
    const part = targets.slice(i, i + REFRESH_BATCH);
    const ids = part.map((r) => itemRestId(r.external_id));
    let found;
    try {
      const batch = await fetchItemsBatch(token, ids, fetchImpl, sleep);
      found = new Map();
      for (const item of batch.items) {
        const id = legacyId(item);
        if (id) found.set(id, item);
      }
    } catch (e) {
      failed += part.length;
      log(`::warning::Could not re-check ${part.length} eBay listing(s): ${e.message}`);
      for (const row of part) still.push(row);
      if (i + REFRESH_BATCH < targets.length) await sleep(REFRESH_PAUSE_MS);
      continue;
    }
    for (const row of part) {
      const item = found.get(String(row.external_id));
      const decision = item ? assessRefresh(item, now) : { action: "unpublish", reason: "Ended or no longer listed on eBay" };
      try {
        if (decision.action === "update") {
          await db.api("PATCH", `deals?id=eq.${row.id}`, decision.patch, "return=minimal");
          still.push({ ...row, ...decision.patch });
          updated++;
        } else {
          await db.api("PATCH", `deals?id=eq.${row.id}`, {
            published: false,
            expires_at: now.toISOString(),
            expired_reason: decision.reason
          }, "return=minimal");
          dropped.add(String(row.external_id));
          unpublished++;
        }
      } catch (e) {
        failed++;
        still.push(row);
        log(`::warning::Could not update eBay item ${row.external_id}: ${e.message}`);
      }
    }
    if (i + REFRESH_BATCH < targets.length) await sleep(REFRESH_PAUSE_MS);
  }
  const untouched = (rows || []).filter((r) => r && !itemRestId(r.external_id) && !dropped.has(String(r.external_id)));
  log(`Re-checked ${targets.length} published eBay listing(s) with getItems: ${updated} updated, ${unpublished} unpublished, ${failed} not reached.`);
  return { rows: still.concat(untouched), updated, unpublished, failed };
}

export async function fetchPublishedEbay(db) {
  const rows = [];
  const page = 500;
  for (let offset = 0; ; offset += page) {
    const part = await db.api("GET",
      `deals?source=eq.${SOURCE}&published=is.true&expires_at=is.null&select=id,external_id,title,image_url,sale_price&order=id.asc&limit=${page}&offset=${offset}`);
    const list = Array.isArray(part) ? part : [];
    rows.push(...list);
    if (list.length < page) break;
    if (offset > 20000) break;
  }
  return rows;
}

/* Hide the dearer copies. published = false is what the site and the app filter on;
   expires_at matches the way a stale eBay row is taken down. */
export async function hideDuplicates(db, ids, nowIso, log) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  let n = 0;
  for (const part of chunk(unique, 40)) {
    const saved = await db.api("PATCH",
      `deals?id=in.(${part.join(",")})&select=id`,
      { published: false, expires_at: nowIso, expired_reason: "Same product as a cheaper listing" },
      "return=representation");
    n += (saved || []).length;
  }
  if (n) log(`Hid ${n} duplicate listing${n === 1 ? "" : "s"}, keeping the cheapest.`);
  return n;
}

export async function writeDeals(db, selected, nowIso, staleDays, log) {
  const result = { upserted: 0, evidence: 0, expired: 0 };
  const idByExternal = new Map();
  for (const part of chunk(selected, 50)) {
    const saved = await db.api("POST", "deals?on_conflict=source,external_id&select=id,external_id",
      part.map((d) => d.row), "resolution=merge-duplicates,return=representation");
    for (const r of saved || []) idByExternal.set(r.external_id, r.id);
    result.upserted += (saved || []).length;
  }

  /* Evidence: one private row per deal per day, or sooner when the price or was-price moved. */
  const since = new Date(new Date(nowIso).getTime() - 24 * 3600000).toISOString();
  const recent = new Map();
  const ids = [...idByExternal.values()];
  for (const part of chunk(ids, 40)) {
    const rows = await db.api("GET", `deal_evidence?select=deal_id,used_price_seen,new_price_seen&checked_at=gte.${encodeURIComponent(since)}&deal_id=in.(${part.join(",")})&order=checked_at.desc`);
    for (const r of rows || []) if (!recent.has(r.deal_id)) recent.set(r.deal_id, r);
  }
  const evidenceRows = [];
  for (const d of selected) {
    const dealId = idByExternal.get(d.row.external_id);
    if (!dealId) continue;
    const last = recent.get(dealId);
    if (last && Number(last.used_price_seen) === d.evidence.used_price_seen && Number(last.new_price_seen) === d.evidence.new_price_seen) continue;
    evidenceRows.push({ deal_id: dealId, checked_at: nowIso, ...d.evidence });
  }
  for (const part of chunk(evidenceRows, 100)) {
    await db.api("POST", "deal_evidence", part, "return=minimal");
    result.evidence += part.length;
  }

  /* Hide eBay rows not seen for `staleDays` days. */
  const cutoff = new Date(new Date(nowIso).getTime() - staleDays * 24 * 3600000).toISOString();
  const stale = await db.api("PATCH",
    `deals?source=eq.${SOURCE}&published=is.true&expires_at=is.null&checked_at=lt.${encodeURIComponent(cutoff)}&select=id`,
    { expires_at: nowIso, expired_reason: `Not seen on eBay for ${staleDays} days` }, "return=representation");
  result.expired = (stale || []).length;
  log(`Saved ${result.upserted} deals, ${result.evidence} evidence rows; hid ${result.expired} not seen for ${staleDays} days.`);
  return result;
}

/* ---------- the run ---------- */

function secretsIn(env) {
  return ["EBAY_CLIENT_ID", "EBAY_CLIENT_SECRET", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"]
    .map((k) => String(env[k] || "").trim()).filter((v) => v.length >= 6);
}

/* Returns { code, summary }. Never throws for a missing key. Everything printed goes through
   `log`, which blanks out any secret value. */
export async function run({ env = process.env, fetchImpl = globalThis.fetch, now = new Date(), sleep = sleepMs, out = console.log } = {}) {
  const secrets = secretsIn(env);
  const clean = (s) => secrets.reduce((t, v) => t.split(v).join("***"), String(s));
  const log = (s) => out(clean(s));
  const val = (k) => String(env[k] || "").trim();

  if (!val("EBAY_CLIENT_ID") || !val("EBAY_CLIENT_SECRET")) {
    log("::notice::eBay import skipped: EBAY_CLIENT_ID and/or EBAY_CLIENT_SECRET are not set in GitHub secrets yet. Nothing was read or written. This is not an error.");
    return { code: 0, summary: "skipped (eBay keys not set)" };
  }
  const dry = val("DRY_RUN").toLowerCase() === "true";
  const base = val("SUPABASE_URL").replace(/\/$/, "");
  const key = val("SUPABASE_SECRET_KEY") || val("SUPABASE_SERVICE_ROLE_KEY");
  if (!dry && (!base || !key)) {
    log("::error::SUPABASE_URL and SUPABASE_SECRET_KEY must be set as GitHub Actions secrets.");
    return { code: 1, summary: "failed (Supabase secrets missing)" };
  }
  const campaignId = /^\d{6,}$/.test(val("EBAY_CAMPAIGN_ID")) ? val("EBAY_CAMPAIGN_ID") : "";
  if (!campaignId) log("::warning::EBAY_CAMPAIGN_ID is missing or not a number; links are stored without tracking (the site still adds it when shown).");
  const perCategory = Math.max(1, Math.min(100, Number(val("EBAY_MAX_PER_CATEGORY")) || 25));
  const pageSize = Math.max(1, Math.min(200, Number(val("EBAY_PAGE_SIZE")) || 100));
  const staleDays = Math.max(1, Math.min(30, Number(val("EBAY_STALE_DAYS")) || 7));
  const nowIso = now.toISOString();
  const ctx = { campaignId, nowIso };

  let token;
  try {
    token = await getToken(env, fetchImpl, sleep);
  } catch (e) {
    log(`::error::${e.message}`);
    return { code: 1, summary: "failed (eBay sign-in)" };
  }

  const found = [];
  const skips = {};
  let searchesOk = 0, searchesFailed = 0, listings = 0;
  for (const search of SEARCHES) {
    let items;
    try {
      items = await searchEbay(token, search, pageSize, fetchImpl, sleep);
      searchesOk++;
    } catch (e) {
      searchesFailed++;
      log(`::warning::Search "${search.query}" (${search.category}) failed: ${e.message}`);
      continue;
    }
    for (const item of items) {
      listings++;
      const r = evaluateListing(item, search, ctx);
      if (r.deal) found.push(r.deal); else skips[r.skip] = (skips[r.skip] || 0) + 1;
    }
    await sleep(120);
  }
  if (searchesOk === 0) {
    log("::error::Every eBay search failed, so nothing was changed. See the warnings above.");
    return { code: 1, summary: "failed (all searches failed)" };
  }

  let published = [];
  let db = null;
  if (!dry) {
    db = makeDb(base, key, fetchImpl);
    try {
      published = await fetchPublishedEbay(db);
      if (published.length) {
        const refreshed = await refreshPublished(db, token, published, now, fetchImpl, sleep, log);
        published = refreshed.rows;
      }
    } catch (e) {
      log(`::error::Could not save to Supabase: ${e.message}`);
      return { code: 1, summary: "failed (could not read published deals)" };
    }
  }
  const productPlan = planDuplicates(found, published);
  const selected = selectDeals(productPlan.kept, perCategory);
  const unpublishIds = idsToUnpublish(productPlan, selected.map((d) => d.row.external_id));
  const byCat = {};
  for (const d of selected) byCat[d.row.category] = (byCat[d.row.category] || 0) + 1;
  const lines = [
    `eBay UK import, ${nowIso}${dry ? " (dry run: nothing written)" : ""}`,
    `- Searches: ${searchesOk} ok, ${searchesFailed} failed. Listings read: ${listings}.`,
    `- Passed every rule: ${found.length}. Kept after de-duplicating and the ${perCategory}-per-category cap: ${selected.length}.`,
    `- Same product (title, photo or eBay catalogue id): ${found.length - productPlan.kept.length} dearer listing${found.length - productPlan.kept.length === 1 ? "" : "s"} set aside. ${published.length} published eBay row${published.length === 1 ? "" : "s"} compared. ${unpublishIds.length} to hide.`,
    `- By category: ${Object.entries(byCat).map(([c, n]) => `${c} ${n}`).join(", ") || "none"}.`,
    `- Skipped: ${Object.entries(skips).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(", ") || "none"}.`,
    "- Used items are not imported (no automated new-price check yet)."
  ];
  lines.forEach(log);
  if (dry) for (const d of selected.slice(0, 15)) log(`  ${d.row.category}: ${d.discount}% off, £${d.row.sale_price} (was £${d.row.original_price}) ${d.row.title.slice(0, 70)}`);

  let summary = lines.join("\n");
  if (!dry) {
    try {
      const hiddenDupes = await hideDuplicates(db, unpublishIds, nowIso, log);
      const w = await writeDeals(db, selected, nowIso, staleDays, log);
      summary += `\n- Saved ${w.upserted}, evidence ${w.evidence}, hidden as duplicates ${hiddenDupes}, hidden as stale ${w.expired}.`;
    } catch (e) {
      log(`::error::Could not save to Supabase: ${e.message}`);
      return { code: 1, summary: summary + "\n- FAILED to save." };
    }
  }
  return { code: 0, summary };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { code, summary } = await run();
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${summary.replace(/\n- /g, "\n- ")}\n`);
  process.exit(code);
}
