#!/usr/bin/env node
/* Local tests for the eBay UK importer. Nothing real is contacted: eBay sign-in, the Browse API
   and Supabase are all mocked, and the keys below are fake.
     node --test scripts/tests/test-import-ebay-deals.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  MIN_DISCOUNT,
  run, evaluateListing, selectDeals, trackedUrl, plainItemUrl, legacyId, genderOf, postageOf,
  titleTokens, isNearDuplicate, isKeywordStuffed, SEARCHES, CATEGORIES, EPN, MIN_SALE_PRICE,
  assessRefresh, itemRestId
} from "../import-ebay-deals.mjs";

const require = createRequire(import.meta.url);
const site = require("../../js/affiliate.js");

const FAKE = { EBAY_CLIENT_ID: "fake-app-id-123", EBAY_CLIENT_SECRET: "fake-cert-secret-456", SUPABASE_URL: "https://example.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_fake_789", EBAY_CAMPAIGN_ID: site.EBAY_CAMPID };
const NOW = new Date("2026-12-11T12:00:00Z");
const ctx = { campaignId: site.EBAY_CAMPID, nowIso: NOW.toISOString() };
const search = { category: "home", ebayCategoryId: "11700", query: "x" };

/* Columns that exist on the live public.deals table (read from Supabase on 11 Dec 2026). */
const LIVE_COLUMNS = new Set("id title brand category condition sizes original_price sale_price discount_percent retailer image_url affiliate_url source external_id created_at updated_at subcategory gender metal item_type slug published checked_at expires_at expired_reason share_url asin hide_price affiliate rrp ref_label ref_caption condition_label seller_name seller_type postage new_price_gbp new_delivery_gbp new_retailer new_url new_checked_at section travel_type travel_key destination stay_from stay_to nights price_per_person travel_total_gbp party_size included departure_airport usual_price_gbp usual_source_name usual_source_url usual_checked_at usual_history_from".split(" "));

function listing(over = {}) {
  return {
    itemId: "v1|123456789012|0", legacyItemId: "123456789012", title: "Brand 2 Seater Fabric Sofa Grey",
    price: { value: "140.00", currency: "GBP" },
    marketingPrice: { originalPrice: { value: "250.00", currency: "GBP" }, discountPercentage: "44", priceTreatment: "LIST_PRICE" },
    condition: "New", conditionId: "1000",
    image: { imageUrl: "https://i.ebayimg.com/images/g/abc/s-l1600.jpg" },
    itemWebUrl: "https://www.ebay.co.uk/itm/123456789012?hash=item1&_trkparms=x&campid=1",
    seller: { username: "goodshop", feedbackPercentage: "99.5", feedbackScore: 12000 },
    itemLocation: { country: "GB" },
    shippingOptions: [{ shippingCostType: "FIXED", shippingCost: { value: "0.00", currency: "GBP" } }],
    ...over
  };
}
const skipOf = (item) => evaluateListing(item, search, ctx).skip;

test("a good listing passes and the row matches the live table", () => {
  const { deal } = evaluateListing(listing(), search, ctx);
  assert.ok(deal);
  const r = deal.row;
  for (const k of Object.keys(r)) assert.ok(LIVE_COLUMNS.has(k), `unknown column ${k}`);
  assert.equal(r.source, "ebay"); assert.equal(r.external_id, "123456789012");
  assert.equal(r.slug, "ebay-123456789012"); assert.match(r.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(r.condition, "new"); assert.ok(CATEGORIES.includes(r.category));
  assert.equal(r.sale_price, 140); assert.equal(r.original_price, 250); assert.equal(r.discount_percent, 44);
  assert.equal(r.ref_label, "Was"); assert.equal(r.rrp, false); assert.equal(r.hide_price, false); assert.equal(r.affiliate, true);
  assert.equal(r.retailer, "eBay"); assert.equal(r.seller_name, "goodshop"); assert.equal(r.postage, 0);
  assert.equal(r.published, true); assert.equal(r.expires_at, null); assert.equal(r.checked_at, ctx.nowIso);
  assert.equal(r.new_price_gbp, null);
  assert.ok(r.discount_percent >= 0 && r.discount_percent <= 100);
  assert.deepEqual(Object.keys(deal.evidence).sort(), ["new_price_seen", "notes", "postage_seen", "screenshot", "used_price_seen"]);
  assert.match(deal.evidence.notes, /No RRP used/);
});

test("the stored link is the item page with UK EPN tracking, and the site leaves it unchanged", () => {
  const { deal } = evaluateListing(listing(), search, ctx);
  const u = new URL(deal.row.affiliate_url);
  assert.equal(u.origin + u.pathname, "https://www.ebay.co.uk/itm/123456789012");
  for (const [k, v] of Object.entries(EPN)) assert.equal(u.searchParams.get(k), v);
  assert.equal(u.searchParams.get("campid"), site.EBAY_CAMPID);
  assert.equal(u.searchParams.get("hash"), null);               // eBay's own tracking junk is dropped
  assert.equal(site.ebayTrackedUrl(deal.row.affiliate_url), deal.row.affiliate_url);
  assert.equal(site.EBAY_MKRID, EPN.mkrid); assert.equal(site.EBAY_SITEID, EPN.siteid); assert.equal(site.EBAY_TOOLID, EPN.toolid);
  assert.equal(site.isListable({ ...deal.row, condition: "new", retailer: "eBay", url: deal.row.affiliate_url }, NOW), true);
});

test("without a campaign id the link is plain and a bad id is ignored", () => {
  assert.equal(trackedUrl("https://www.ebay.co.uk/itm/123456789012", ""), "https://www.ebay.co.uk/itm/123456789012");
  assert.equal(trackedUrl("https://www.ebay.co.uk/itm/123456789012", "abc"), "https://www.ebay.co.uk/itm/123456789012");
});

test("exactly 15% off passes, 14.9% does not (floor is 15% in all nine categories)", () => {
  assert.equal(MIN_DISCOUNT, 15);
  assert.ok(evaluateListing(listing({ price: { value: "85.00", currency: "GBP" }, marketingPrice: { originalPrice: { value: "100.00", currency: "GBP" }, priceTreatment: "LIST_PRICE" } }), search, ctx).deal);
  assert.equal(skipOf(listing({ price: { value: "85.10", currency: "GBP" }, marketingPrice: { originalPrice: { value: "100.00", currency: "GBP" }, priceTreatment: "LIST_PRICE" } })), "under 15%");
  /* 18% and 25% off were skipped under the old 30% floor and now pass */
  assert.ok(evaluateListing(listing({ price: { value: "82.00", currency: "GBP" }, marketingPrice: { originalPrice: { value: "100.00", currency: "GBP" }, priceTreatment: "LIST_PRICE" } }), search, ctx).deal);
  assert.ok(evaluateListing(listing({ price: { value: "75.00", currency: "GBP" }, marketingPrice: { originalPrice: { value: "100.00", currency: "GBP" }, priceTreatment: "LIST_PRICE" } }), search, ctx).deal);
});

test("MARKDOWN was-prices are accepted; MAP, missing and unknown ones are not", () => {
  const mk = (marketingPrice) => listing({ marketingPrice });
  assert.ok(evaluateListing(mk({ originalPrice: { value: "250.00", currency: "GBP" }, priceTreatment: "MARKDOWN" }), search, ctx).deal);
  assert.equal(skipOf(mk({ originalPrice: { value: "250.00", currency: "GBP" }, priceTreatment: "MINIMUM_ADVERTISED_PRICE" })), "was-price type not accepted");
  assert.equal(skipOf(mk({ originalPrice: { value: "250.00", currency: "GBP" } })), "was-price type not accepted");
  assert.equal(skipOf(listing({ marketingPrice: undefined })), "no eBay was-price");
  assert.equal(skipOf(listing({ priceDisplayCondition: "ONLY_SHOW_WHEN_IN_CART" })), "price hidden until checkout");
});

test("used, junk, foreign, no-image, low-feedback and odd listings are skipped", () => {
  assert.equal(skipOf(listing({ condition: "Used", conditionId: "3000" })), "used");
  assert.equal(skipOf(listing({ condition: "New other (see details)", conditionId: "1500" })), "used");
  assert.equal(skipOf(listing({ title: "Sofa spares or repairs" })), "junk title");
  assert.equal(skipOf(listing({ title: "Sofa ex-display" })), "junk title");
  assert.equal(skipOf(listing({ price: { value: "140.00", currency: "USD" } })), "not GBP");
  assert.equal(skipOf(listing({ marketingPrice: { originalPrice: { value: "250.00", currency: "EUR" }, priceTreatment: "LIST_PRICE" } })), "not GBP");
  assert.equal(skipOf(listing({ marketingPrice: { originalPrice: { value: "5000.00", currency: "GBP" }, priceTreatment: "LIST_PRICE" } })), "was-price not believable");
  assert.equal(skipOf(listing({ price: { value: "3.00", currency: "GBP" }, marketingPrice: { originalPrice: { value: "9.00", currency: "GBP" }, priceTreatment: "LIST_PRICE" } })), "price too low");
  assert.equal(skipOf(listing({ seller: { username: "x", feedbackPercentage: "91", feedbackScore: 5000 } })), "seller feedback too low");
  assert.equal(skipOf(listing({ seller: { username: "x", feedbackPercentage: "99", feedbackScore: 3 } })), "seller feedback too low");
  assert.equal(skipOf(listing({ seller: undefined })), "seller feedback too low");
  assert.equal(skipOf(listing({ itemLocation: { country: "CN" } })), "not in the UK");
  assert.equal(skipOf(listing({ image: undefined })), "no image");
  assert.equal(skipOf(listing({ itemWebUrl: "https://www.ebay.com/itm/123456789012" })), "not an ebay.co.uk link");
  assert.equal(skipOf(listing({ itemWebUrl: "http://www.ebay.co.uk/itm/123456789012" })), "not an ebay.co.uk link");
  assert.equal(skipOf(listing({ itemId: undefined, legacyItemId: undefined })), "no id or title");
  assert.equal(evaluateListing(listing(), { category: "toys" }, ctx).skip, "unknown category");
});

test("helpers: ids, postage, gender", () => {
  assert.equal(legacyId({ itemId: "v1|110550|0" }), "");                 // too short to be real
  assert.equal(legacyId({ itemId: "v1|123456789012|0" }), "123456789012");
  assert.equal(plainItemUrl({ itemId: "v1|123456789012|0", itemWebUrl: "https://www.ebay.co.uk/itm/Some-Title/123456789012?x=1" }), "https://www.ebay.co.uk/itm/123456789012");
  assert.equal(postageOf({}), null);
  assert.equal(postageOf({ shippingOptions: [{ shippingCostType: "CALCULATED", shippingCost: { value: "4", currency: "GBP" } }] }), null);
  assert.equal(postageOf({ shippingOptions: [{ shippingCostType: "FIXED", shippingCost: { value: "5.99", currency: "GBP" } }, { shippingCostType: "FIXED", shippingCost: { value: "3.49", currency: "GBP" } }] }), 3.49);
  assert.equal(genderOf("Women's Parka Coat"), "women"); assert.equal(genderOf("Mens Hoodie"), "men");
  assert.equal(genderOf("Girls dress"), "girls"); assert.equal(genderOf("Sofa"), null);
});

test("search catalogue only uses the nine locked categories and covers all of them", () => {
  assert.deepEqual([...new Set(SEARCHES.map((s) => s.category))].sort(), [...CATEGORIES].sort());
});

test("selectDeals de-duplicates, orders by saving and caps each category", () => {
  const mk = (id, cat, d) => ({ discount: d, row: { external_id: id, category: cat } });
  const out = selectDeals([mk("1", "home", 40), mk("1", "home", 50), mk("2", "home", 31), mk("3", "home", 60), mk("4", "beauty", 35)], 2);
  assert.deepEqual(out.map((d) => d.row.external_id), ["3", "1", "4"]);
  assert.equal(out.find((d) => d.row.external_id === "1").discount, 50);
});

/* ---------- full runs against mocks ---------- */

function world({ failToken = false, failSearch = () => false, evidence = [], items, existingDeals = [] } = {}) {
  const calls = [];
  const goodItems = items || [listing(), listing({ itemId: "v1|222222222222|0", legacyItemId: "222222222222", title: "Used lamp", condition: "Used", conditionId: "3000" }),
    listing({ itemId: "v1|333333333333|0", legacyItemId: "333333333333", title: "Oak Dining Table Six Seater", itemWebUrl: "https://www.ebay.co.uk/itm/333333333333", image: { imageUrl: "https://i.ebayimg.com/images/g/table/s-l1600.jpg" }, price: { value: "99.00", currency: "GBP" }, marketingPrice: { originalPrice: { value: "150.00", currency: "GBP" }, priceTreatment: "LIST_PRICE" } })];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method || "GET", host: u.host, path: u.pathname, search: u.search, headers: init.headers || {}, body: init.body });
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (u.host === "api.ebay.com" && u.pathname === "/identity/v1/oauth2/token") return failToken ? json(401, { error: "invalid_client" }) : json(200, { access_token: "fake-token-abc", expires_in: 7200 });
    if (u.host === "api.ebay.com" && u.pathname === "/buy/browse/v1/item") {
      const asked = decodeURIComponent(u.searchParams.get("item_ids") || "").split(",").filter(Boolean);
      const items = [];
      for (const id of asked) {
        const legacy = (id.match(/v1\|(\d+)\|/) || [])[1];
        const row = existingDeals.find((r) => String(r.external_id) === legacy);
        if (!row || row.missing) continue;
        const sale = Number(row.sale_price);
        const was = row.original_price != null ? Number(row.original_price) : Math.round(sale * 2 * 100) / 100;
        items.push({
          itemId: id,
          legacyItemId: legacy,
          title: row.title,
          price: { value: String(sale), currency: "GBP" },
          marketingPrice: { originalPrice: { value: String(was), currency: "GBP" }, priceTreatment: row.priceTreatment || "LIST_PRICE" },
          estimatedAvailabilities: [{ estimatedAvailabilityStatus: row.stock || "IN_STOCK", estimatedAvailableQuantity: row.quantity == null ? 4 : row.quantity }],
          itemEndDate: row.endedAt || null,
          image: { imageUrl: row.image_url },
          itemWebUrl: "https://www.ebay.co.uk/itm/" + legacy
        });
      }
      return json(200, { items });
    }
    if (u.host === "api.ebay.com" && u.pathname === "/buy/browse/v1/item_summary/search") {
      const q = u.searchParams.get("q");
      if (failSearch(q)) return json(400, { errors: [{ message: "bad category" }] });
      return json(200, { itemSummaries: q === SEARCHES[0].query ? goodItems : [] });
    }
    if (u.host === "example.supabase.co") {
      const p = u.pathname + u.search;
      if (init.method === "POST" && u.pathname === "/rest/v1/deals") return json(201, JSON.parse(init.body).map((r, i) => ({ id: `00000000-0000-0000-0000-00000000000${i + 1}`, external_id: r.external_id })));
      if ((init.method || "GET") === "GET" && u.pathname === "/rest/v1/deals") return json(200, existingDeals);
      if (init.method === "GET" && u.pathname === "/rest/v1/deal_evidence") return json(200, evidence);
      if (init.method === "POST" && u.pathname === "/rest/v1/deal_evidence") return json(201, null);
      if (init.method === "PATCH" && u.pathname === "/rest/v1/deals") return json(200, [{ id: "stale-1" }]);
      return json(500, { message: "unexpected " + p });
    }
    return json(404, {});
  };
  return { calls, fetchImpl };
}
const runWith = (w, env = {}) => { const out = []; return run({ env: { ...FAKE, ...env }, fetchImpl: w.fetchImpl, now: NOW, sleep: async () => {}, out: (s) => out.push(s) }).then((r) => ({ ...r, out })); };

test("missing eBay keys: quiet no-op, exit 0, no network at all", async () => {
  for (const env of [{ EBAY_CLIENT_ID: "" }, { EBAY_CLIENT_SECRET: "  " }, { EBAY_CLIENT_ID: undefined, EBAY_CLIENT_SECRET: undefined }]) {
    const w = world();
    const r = await runWith(w, env);
    assert.equal(r.code, 0);
    assert.equal(w.calls.length, 0);
    assert.match(r.out.join("\n"), /::notice::.*not set in GitHub secrets yet/);
    assert.doesNotMatch(r.out.join("\n"), /::error::/);
  }
});

test("full run: upsert, evidence, stale hide, and no secret ever printed", async () => {
  const w = world();
  const r = await runWith(w);
  assert.equal(r.code, 0);
  const sign = w.calls.find((c) => c.path === "/identity/v1/oauth2/token");
  assert.equal(sign.headers.Authorization, "Basic " + Buffer.from(`${FAKE.EBAY_CLIENT_ID}:${FAKE.EBAY_CLIENT_SECRET}`).toString("base64"));
  const searches = w.calls.filter((c) => c.path === "/buy/browse/v1/item_summary/search");
  assert.equal(searches.length, SEARCHES.length);
  assert.equal(searches[0].headers["X-EBAY-C-MARKETPLACE-ID"], "EBAY_GB");
  assert.match(decodeURIComponent(searches[0].search), /conditionIds:\{1000\}/);
  assert.match(decodeURIComponent(searches[0].search), /itemLocationCountry:GB/);
  const up = w.calls.find((c) => c.method === "POST" && c.path === "/rest/v1/deals");
  assert.match(up.search, /on_conflict=source,external_id/);
  assert.match(up.headers.Prefer, /resolution=merge-duplicates/);
  const rows = JSON.parse(up.body);
  assert.deepEqual(rows.map((x) => x.external_id).sort(), ["123456789012", "333333333333"]);   // the used one is skipped
  assert.ok(rows.every((x) => x.source === "ebay" && x.condition === "new" && x.checked_at === NOW.toISOString()));
  assert.equal(new Set(rows.map((x) => Object.keys(x).join())).size, 1);                       // same columns on every row
  const ev = JSON.parse(w.calls.find((c) => c.method === "POST" && c.path === "/rest/v1/deal_evidence").body);
  assert.equal(ev.length, 2); assert.ok(ev.every((e) => e.deal_id && e.checked_at === NOW.toISOString() && e.used_price_seen > 0 && e.new_price_seen > e.used_price_seen));
  const patch = w.calls.find((c) => c.method === "PATCH");
  assert.match(decodeURIComponent(patch.search), /source=eq\.ebay/);
  assert.match(decodeURIComponent(patch.search), /checked_at=lt\.2026-12-04T12:00:00\.000Z/);   // 7 days before the run
  assert.match(JSON.parse(patch.body).expired_reason, /7 days/);
  assert.equal(w.calls.filter((c) => c.method === "DELETE").length, 0);
  const text = r.out.join("\n") + JSON.stringify(r.summary);
  for (const s of [FAKE.EBAY_CLIENT_ID, FAKE.EBAY_CLIENT_SECRET, FAKE.SUPABASE_SECRET_KEY, "fake-token-abc"]) assert.ok(!text.includes(s), "secret leaked: " + s);
  assert.ok(w.calls.filter((c) => c.host === "example.supabase.co").every((c) => c.headers.apikey === FAKE.SUPABASE_SECRET_KEY));
});

test("evidence is not repeated within 24 hours unless the price moved", async () => {
  const same = world({ evidence: [{ deal_id: "00000000-0000-0000-0000-000000000001", used_price_seen: "140.00", new_price_seen: "250.00" }, { deal_id: "00000000-0000-0000-0000-000000000002", used_price_seen: "99.00", new_price_seen: "130.00" }] });
  await runWith(same);
  const posted = same.calls.filter((c) => c.method === "POST" && c.path === "/rest/v1/deal_evidence");
  // item one is unchanged; item two's was-price moved from 130 to 150, so only that one is recorded
  assert.equal(posted.length, 1);
  assert.equal(JSON.parse(posted[0].body).length, 1);
});

test("dry run reads eBay but never touches Supabase", async () => {
  const w = world();
  const r = await runWith(w, { DRY_RUN: "true", SUPABASE_URL: "", SUPABASE_SECRET_KEY: "" });
  assert.equal(r.code, 0);
  assert.equal(w.calls.filter((c) => c.host !== "api.ebay.com").length, 0);
  assert.match(r.out.join("\n"), /dry run: nothing written/);
});

test("a bad eBay sign-in fails clearly and writes nothing", async () => {
  const w = world({ failToken: true });
  const r = await runWith(w);
  assert.equal(r.code, 1);
  assert.equal(w.calls.filter((c) => c.host === "example.supabase.co").length, 0);
  assert.match(r.out.join("\n"), /eBay sign-in failed \(HTTP 401\)/);
});

test("one failing search is a warning; all failing is an error and nothing is expired", async () => {
  const some = world({ failSearch: (q) => q === SEARCHES[5].query });
  assert.equal((await runWith(some)).code, 0);
  const all = world({ failSearch: () => true });
  const r = await runWith(all);
  assert.equal(r.code, 1);
  assert.equal(all.calls.filter((c) => c.host === "example.supabase.co").length, 0);
});

test("missing Supabase secrets is an error (not a silent pass) when not a dry run", async () => {
  const w = world();
  const r = await runWith(w, { SUPABASE_SECRET_KEY: "" });
  assert.equal(r.code, 1);
  assert.equal(w.calls.length, 0);
});

test("a Supabase failure fails the run and the message hides keys", async () => {
  const w = world();
  const base = w.fetchImpl;
  w.fetchImpl = async (url, init = {}) => String(url).includes("/rest/v1/deals") && init.method === "POST"
    ? new Response(`permission denied for key ${FAKE.SUPABASE_SECRET_KEY}`, { status: 401 }) : base(url, init);
  const r = await runWith(w);
  assert.equal(r.code, 1);
  assert.match(r.out.join("\n"), /Could not save to Supabase/);
  assert.ok(!r.out.join("\n").includes(FAKE.SUPABASE_SECRET_KEY));
});

/* ---------- quality filters added 11 Dec 2026 ---------- */

const gbp = (v) => ({ value: v, currency: "GBP" });
const priced = (sale, was, over = {}) => listing({ price: gbp(sale), marketingPrice: { originalPrice: gbp(was), priceTreatment: "LIST_PRICE" }, ...over });
const jewellery = { category: "jewellery", ebayCategoryId: "281", query: "ring gold silver" };
const electricals = { category: "electricals", ebayCategoryId: "15032", query: "wireless earbuds" };

test("generic TWS earbuds are rejected, even above £15", () => {
  assert.equal(skipOf(priced("6.90", "56.90", { title: "Wireless Bluetooth 5.3 TWS Earphones Headphones Touch Control" })), "generic or keyword-stuffed title");
  assert.equal(skipOf(priced("19.99", "89.99", { title: "Wireless Bluetooth 5.3 TWS Earphones Headphones Touch Control" })), "generic or keyword-stuffed title");
  assert.equal(skipOf(priced("18.00", "40.00", { title: "Air In-Ear Pods Wireless Headphones" })), "generic or keyword-stuffed title");
  assert.equal(skipOf(priced("18.00", "40.00", { title: "Pods Buds Wireless Earphones" })), "generic or keyword-stuffed title");
  assert.equal(skipOf(priced("22.00", "45.00", { title: "Charger Compatible With Sony Headphones" })), "generic or keyword-stuffed title");
  assert.equal(skipOf(priced("22.00", "45.00", { title: "Replacement For Dyson Filter" })), "generic or keyword-stuffed title");
  // a branded pair without the dropship markers still passes
  assert.ok(evaluateListing(priced("89.00", "149.00", { title: "Sony WF-C700N Wireless Noise Cancelling Earbuds", brand: "Sony" }), electricals, ctx).deal);
});

test("keyword-stuffed 'for iPhone Samsung' style titles are rejected", () => {
  for (const t of ["Wireless Earbuds Bluetooth Headphones for iPhone Samsung", "Bluetooth Headphones iPhone & Android",
    "Wireless Earphones iPhone/Samsung/Huawei Sport", "Phone Case For Samsung Galaxy Apple iPhone"]) {
    assert.equal(isKeywordStuffed(t), true, t);
    assert.equal(skipOf(priced("24.00", "49.00", { title: t })), "generic or keyword-stuffed title", t);
  }
  assert.equal(isKeywordStuffed("Samsung Galaxy S23 128GB Unlocked"), false);
  assert.equal(isKeywordStuffed("Apple iPhone 14 128GB"), false);
});

test("an eBay brand of Unbranded, Generic, Does Not Apply or N/A is rejected", () => {
  for (const b of ["Unbranded", "Generic", "Does Not Apply", "N/A", "NA", "none", "No Brand"]) {
    assert.equal(skipOf(listing({ brand: b })), "unbranded", b);
  }
  const { deal } = evaluateListing(listing({ brand: "Dunelm" }), search, ctx);
  assert.equal(deal.row.brand, "Dunelm");
  assert.ok(evaluateListing(listing(), search, ctx).deal);   // no brand field: fine
});

test("items under £15 are rejected; £15 and over can pass", () => {
  assert.equal(MIN_SALE_PRICE, 15);
  assert.equal(skipOf(priced("8.90", "19.99", { title: "LED Panel Light 60x60 Ceiling" })), "price too low");
  assert.equal(skipOf(priced("14.99", "29.99")), "price too low");
  assert.ok(evaluateListing(priced("15.00", "30.00"), search, ctx).deal);
});

test("more than 75% off only passes for a named brand at £25 or more", () => {
  // unbranded deep discount, even over £15
  assert.equal(skipOf(priced("18.00", "80.00", { title: "Wireless Earbuds Bluetooth Headphones" })), "deep discount not believable");
  assert.equal(skipOf(priced("30.00", "150.00", { title: "Wireless Earbuds Bluetooth Headphones" })), "deep discount not believable");
  // branded but under £25
  assert.equal(skipOf(priced("20.00", "95.00", { title: "Clogau Silver Stud Earrings", brand: "Clogau" })), "deep discount not believable");
  // the genuine Clogau ring from dry run #3: £29, was £139 (79% off), no brand field in search results
  const ring = evaluateListing(priced("29.00", "139.00", { title: "Clogau Silver & 9ct Rose Gold Ring" }), jewellery, ctx);
  assert.ok(ring.deal);
  assert.equal(ring.deal.row.sale_price, 29); assert.equal(ring.deal.row.original_price, 139);
  assert.equal(ring.deal.row.discount_percent, 79.14);
  // branded through the eBay brand field
  assert.ok(evaluateListing(priced("40.00", "180.00", { title: "Sterling Silver Pendant Necklace", brand: "Pandora" }), jewellery, ctx).deal);
  // over 90% is still never believable
  assert.equal(skipOf(priced("29.00", "400.00", { title: "Clogau Silver Ring", brand: "Clogau" })), "was-price not believable");
  // 75% or less is unaffected by the brand rule
  assert.ok(evaluateListing(priced("20.00", "80.00", { title: "Oak Side Table" }), search, ctx).deal);
});

test("near-duplicate titles are collapsed and the best saving survives", () => {
  const mk = (id, title, d, cat = "electricals", seller = "s" + id) => ({ discount: d, row: { external_id: id, title, category: cat, seller_name: seller } });
  assert.equal(isNearDuplicate(titleTokens("Wireless Bluetooth 5.4 Earphones Headphones Noise Cancelling Black"),
    titleTokens("Wireless Bluetooth 5.3 Earphones, Headphones, Noise Cancelling - White")), true);
  assert.equal(isNearDuplicate(titleTokens("Women's Wool Blend Coat Black"), titleTokens("Men's Wool Blend Coat Black")), false);
  const out = selectDeals([
    mk("1", "Wireless Bluetooth 5.4 Earphones Headphones Noise Cancelling Black", 70),
    mk("2", "Wireless Bluetooth 5.3 Earphones Headphones Noise Cancelling White", 80),
    mk("3", "Wireless Bluetooth Earphones Headphones Noise Cancelling", 60),
    mk("4", "Sony WH-1000XM5 Wireless Headphones", 40),
    mk("5", "Oak Dining Table Six Seater", 35, "home")
  ], 25);
  assert.deepEqual(out.map((d) => d.row.external_id), ["2", "4", "5"]);
});

test("one seller gets at most 2 deals in one category, but can appear in another", () => {
  const titles = ["Oak Dining Table", "Velvet Armchair", "Wool Rug Large", "Linen Curtains Eyelet", "Ceramic Table Lamp", "Leather Footstool"];
  const mk = (id, title, d, cat, seller) => ({ discount: d, row: { external_id: id, title, category: cat, seller_name: seller } });
  const found = titles.slice(0, 4).map((t, i) => mk(String(i + 1), t, 60 - i, "home", "BigShop"));
  found.push(mk("5", titles[4], 50, "home", "OtherShop"));
  found.push(mk("6", titles[5], 45, "office", "BigShop"));
  const out = selectDeals(found, 25);
  assert.deepEqual(out.map((d) => d.row.external_id), ["1", "2", "5", "6"]);
  assert.equal(out.filter((d) => d.row.seller_name === "BigShop" && d.row.category === "home").length, 2);
});

test("same product from two sellers: the cheaper listing is stored and the dearer published row is hidden", async () => {
  const photo = "https://i.ebayimg.com/images/g/clippers/s-l1600.jpg";
  const cheap = listing({
    itemId: "v1|444444444444|0", legacyItemId: "444444444444", title: "Cordless Men Hair Clippers Beard Trimmer",
    price: { value: "25.99", currency: "GBP" },
    marketingPrice: { originalPrice: { value: "86.99", currency: "GBP" }, priceTreatment: "LIST_PRICE" },
    image: { imageUrl: photo },
    seller: { username: "topwinet", feedbackPercentage: "99.1", feedbackScore: 400 },
    itemWebUrl: "https://www.ebay.co.uk/itm/444444444444"
  });
  const dear = listing({
    itemId: "v1|555555555555|0", legacyItemId: "555555555555", title: "Cordless Men Hair Clippers Beard Trimmer",
    price: { value: "29.99", currency: "GBP" },
    marketingPrice: { originalPrice: { value: "86.99", currency: "GBP" }, priceTreatment: "LIST_PRICE" },
    image: { imageUrl: "https://i.ebayimg.com/images/g/clippers/s-l500.jpg" },
    seller: { username: "fr_elec666", feedbackPercentage: "99.9", feedbackScore: 9000 },
    epid: "1234567890",
    itemWebUrl: "https://www.ebay.co.uk/itm/555555555555"
  });
  const w = world({
    items: [cheap, dear],
    existingDeals: [{ id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", external_id: "666666666666", title: "Cordless Men Hair Clippers Beard Trimmer Green", image_url: photo, sale_price: 31.5 }]
  });
  const r = await runWith(w);
  assert.equal(r.code, 0);
  const up = w.calls.find((c) => c.method === "POST" && c.path === "/rest/v1/deals");
  assert.deepEqual(JSON.parse(up.body).map((x) => x.external_id), ["444444444444"]);
  const hides = w.calls.filter((c) => c.method === "PATCH" && decodeURIComponent(c.search).includes("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"));
  const hide = hides.map((c) => JSON.parse(c.body)).find((body) => /cheaper listing/.test(body.expired_reason || ""));
  assert.ok(hide);
  assert.equal(hide.published, false);
});

test("a published eBay listing is refreshed, and one that ended, sold out or fell under 15% is hidden", async () => {
  assert.equal(itemRestId("123456789012"), "v1|123456789012|0");
  const live = listing({ itemEndDate: "2027-01-01T00:00:00.000Z", estimatedAvailabilities: [{ estimatedAvailabilityStatus: "IN_STOCK", estimatedAvailableQuantity: 3 }] });
  const kept = assessRefresh(live, NOW);
  assert.equal(kept.action, "update");
  assert.equal(kept.patch.sale_price, 140);
  assert.equal(kept.patch.original_price, 250);
  assert.equal(kept.patch.checked_at, NOW.toISOString());
  assert.equal(assessRefresh({ ...live, itemEndDate: "2020-01-01T00:00:00.000Z" }, NOW).reason, "Listing ended on eBay");
  assert.equal(assessRefresh({ ...live, estimatedAvailabilities: [{ estimatedAvailabilityStatus: "OUT_OF_STOCK", estimatedAvailableQuantity: 0 }] }, NOW).reason, "Out of stock on eBay");
  assert.match(assessRefresh({ ...live, price: { value: "240.00", currency: "GBP" } }, NOW).reason, /15%/);

  const w = world({
    items: [],
    existingDeals: [
      { id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", external_id: "123456789012", title: "Brand 2 Seater Fabric Sofa Grey", image_url: "https://i.ebayimg.com/images/g/abc/s-l1600.jpg", sale_price: 140, original_price: 250 },
      { id: "cccccccc-cccc-cccc-cccc-cccccccccccc", external_id: "999999999999", title: "Ended lamp", image_url: "https://i.ebayimg.com/images/g/lamp/s-l1600.jpg", sale_price: 20, original_price: 40, endedAt: "2020-01-01T00:00:00.000Z" }
    ]
  });
  const r = await runWith(w);
  assert.equal(r.code, 0);
  const itemCall = w.calls.find((c) => c.path === "/buy/browse/v1/item");
  assert.ok(itemCall);
  assert.match(decodeURIComponent(itemCall.search), /v1\|123456789012\|0/);
  const patches = w.calls.filter((c) => c.method === "PATCH").map((c) => ({ q: decodeURIComponent(c.search), body: JSON.parse(c.body) }));
  const sofa = patches.find((p) => p.q.includes("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb") && p.body.checked_at);
  const lamp = patches.find((p) => p.q.includes("cccccccc-cccc-cccc-cccc-cccccccccccc"));
  assert.equal(sofa.body.sale_price, 140);
  assert.equal(sofa.body.published, true);
  assert.equal(lamp.body.published, false);
  assert.match(lamp.body.expired_reason, /ended/i);
});

test("eBay sign-in trims spaces and line breaks from the keys", async () => {
  const w = world();
  const r = await runWith(w, { EBAY_CLIENT_ID: `  ${FAKE.EBAY_CLIENT_ID}\n`, EBAY_CLIENT_SECRET: `\n${FAKE.EBAY_CLIENT_SECRET} ` });
  assert.equal(r.code, 0);
  const sign = w.calls.find((c) => c.path === "/identity/v1/oauth2/token");
  assert.equal(sign.headers.Authorization, "Basic " + Buffer.from(`${FAKE.EBAY_CLIENT_ID}:${FAKE.EBAY_CLIENT_SECRET}`).toString("base64"));
});
