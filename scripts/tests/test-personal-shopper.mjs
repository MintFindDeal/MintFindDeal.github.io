#!/usr/bin/env node
/* Personal Shopper v1 (js/shopper.js): plain-English parser and matcher.
     node --test scripts/tests/test-personal-shopper.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const S = require("../../js/shopper.js");
const aff = require("../../js/affiliate.js");
const live = require("../../js/live-deals.js");

const NOW = new Date("2026-12-12T12:00:00Z");
const FRESH = "2026-12-11T10:00:00Z";
const rules = {
  isAmazon: (d) => aff.isAmazonDeal(d) || d.hide_price === true,
  savingPercent: (d) => live.savingPercent(d),
  price: (d) => aff.totalToPay(d),
  isShowable: (d) => live.isShowable(d, NOW)
};
function priced(id, title, category, sale, pct, extra = {}) {
  return Object.assign({ id, title, category, condition: "new", retailer: "Dunelm", source: "manual", affiliate_url: "https://www.dunelm.com/p/" + id, sale_price: sale, original_price: Math.round(sale / (1 - pct / 100) * 100) / 100, discount_percent: pct, postage: 0, checked_at: FRESH, updated_at: FRESH }, extra);
}
function amazon(id, title, category) {
  return { id, title, category, condition: "new", retailer: "Amazon", source: "manual", affiliate_url: "https://www.amazon.co.uk/dp/B0TEST" + id.padStart(4, "0"), hide_price: true, sale_price: null, discount_percent: null, checked_at: FRESH, updated_at: FRESH };
}
const ROWS = [
  priced("b1", "Waterproof Hiking Boots", "outdoor", 60, 40, { brand: "Merrell" }),
  priced("b2", "Trail walking boots", "outdoor", 45, 30),
  priced("h1", "Sony WH-1000XM5 Noise Cancelling Headphones", "electricals", 249, 25, { retailer: "Currys" }),
  priced("h2", "Wireless earbuds", "electricals", 35, 30),
  priced("a1", "Ninja Air Fryer AF100UK", "home", 79, 33),
  priced("lo", "Air fryer liners", "home", 8, 10),
  amazon("z1", "Echo Dot smart speaker", "electricals"),
  amazon("z2", "Instant Pot air fryer lid", "home"),
  priced("old", "Air fryer deluxe", "home", 50, 40, { checked_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-01T10:00:00Z" })
];
const run = (q) => S.match(ROWS, q, { rules });

test("budget parsing", () => {
  const cases = [["gift for my dad under £50", 50, false], ["headphones below 100", 100, false], ["max £200 sofa", 200, true], ["up to £30 perfume", 30, true], ["£50 budget for a watch", 50, true], ["coat 80 pounds", 80, true], ["less than £12.50 candle", 12.5, false]];
  cases.forEach(([t, cap, inc]) => { const q = S.parse(t); assert.equal(q.maxPrice, cap, t); assert.equal(q.inclusive, inc, t); });
  assert.equal(S.parse("air fryer").maxPrice, null);
  assert.equal(S.parse("PS5 controller").maxPrice, null);
});

test("condition parsing", () => {
  ["used watch", "second hand camera", "second-hand camera", "pre-owned rolex", "preowned rolex", "refurbished laptop"].forEach((t) => assert.equal(S.parse(t).condition, "used", t));
  assert.equal(S.parse("brand new trainers").condition, "new");
  assert.equal(S.parse("kettle").condition, null);
});

test("synonyms and gift intent", () => {
  const dad = S.parse("gift for my dad under £50");
  assert.equal(dad.gift, true);
  assert.deepEqual(dad.keywords, []);
  assert.ok(dad.categories.includes("electricals"));
  assert.ok(S.parse("waterproof hiking boots").categories.includes("outdoor"));
  assert.ok(S.parse("perfume for mum").categories.includes("beauty"));
  assert.ok(S.parse("something for the gym").categories.includes("sports"));
  assert.ok(S.parse("holiday suitcase").categories.includes("travel"));
  assert.ok(S.parse("desk lamp").categories.includes("office"));
});

test("matching: ranking, 15% floor, stale deals hidden, synonyms", () => {
  const boots = run("waterproof hiking boots");
  assert.equal(boots.deals[0].id, "b1");
  assert.ok(boots.deals.some((d) => d.id === "b2"));
  const fryer = run("air fryer");
  assert.equal(fryer.deals[0].id, "a1");
  assert.ok(!fryer.deals.some((d) => d.id === "lo"));
  assert.ok(!fryer.deals.some((d) => d.id === "old"));
  assert.ok(fryer.deals.some((d) => d.id === "z2"), "Amazon may match with no budget");
  assert.equal(run("noise cancelling headphones").deals[0].id, "h1");
});

test("Amazon budget compliance: never priced or guessed under a cap, counted as left out", () => {
  const r = run("air fryer under £100");
  assert.deepEqual(r.deals.map((d) => d.id), ["a1"]);
  assert.equal(r.amazonLeftOut, 1);
  const gift = run("gift for my dad under £50");
  assert.ok(gift.deals.every((d) => !aff.isAmazonDeal(d) && d.sale_price < 50));
  assert.ok(gift.amazonLeftOut >= 1);
  const echo = run("echo");
  assert.equal(echo.deals[0].id, "z1");
  assert.equal(live.savingPercent(echo.deals[0]), null);
  assert.equal(aff.totalToPay(echo.deals[0]), null);
});

/* Live Supabase rows carry the shop label in category and the key in category_key (js/live-deals.js fromRow). */
function live2(id, title, label, key, sale, pct, extra = {}) {
  const row = priced(id, title, key, sale, pct, Object.assign({ category: label, category_key: key }, extra));
  /* eBay cards are hidden once the check is more than 7 hours old. These fixtures are current listings. */
  if (/^ebay$/i.test(row.retailer) && !extra.checked_at) {
    row.checked_at = new Date(NOW.getTime() - 2 * 3600000).toISOString();
    row.updated_at = row.checked_at;
  }
  return row;
}
const LIVE = [
  live2("l1", "Calvin Klein Eternity Eau de Parfum 100ml", "Beauty & Hair", "beauty", 24.97, 40, { retailer: "eBay" }),
  live2("l2", "Clogau Silver Pendant", "Jewellery & Watches", "jewellery", 29, 35, { retailer: "eBay" }),
  live2("l3", "HP Laptop Sleeve", "Electricals", "electricals", 34.99, 30, { retailer: "Currys" }),
  live2("l4", "Trespass 33 L Rucksack", "Outdoor & Camping", "outdoor", 33.99, 45, { retailer: "eBay" }),
  live2("l5", "Cotton Duvet Cover Set", "Home & Furniture", "home", 26.24, 30, { retailer: "Dunelm" }),
  live2("l6", "Wireless Soundbar", "Electricals", "electricals", 49.99, 25, { retailer: "eBay" }),
  live2("l7", "Dyson Hair Dryer", "Beauty & Hair", "beauty", 120, 30, { retailer: "Currys" }),
  live2("l8", "Cheap hair clip", "Beauty & Hair", "beauty", 5, 10, { retailer: "eBay" }),
  live2("l9", "Old perfume set", "Beauty & Hair", "beauty", 20, 40, { retailer: "eBay", checked_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-01T10:00:00Z" }),
  Object.assign(amazon("lz", "Echo Show", "electricals"), { category: "Electricals", category_key: "electricals" })
];
const runLive = (q) => S.match(LIVE, q, { rules });
const onlyBelow = (res, cap) => res.deals.every((d) => !aff.isAmazonDeal(d) && aff.totalToPay(d) < cap && live.savingPercent(d) >= 15);

test("gift queries are a soft category boost on live-shaped rows (label in category, key in category_key)", () => {
  ["Gift for my dad under £50", "gift under £50", "gift for mum under £40", "birthday gift under £30"].forEach((q) => {
    const parsed = S.parse(q);
    assert.deepEqual(parsed.keywords, [], q + " has no required title keywords");
    assert.equal(parsed.gift, true, q);
    const r = runLive(q);
    assert.ok(r.deals.length >= 3, q + " returns real deals (got " + r.deals.length + ")");
    assert.ok(onlyBelow(r, parsed.maxPrice), q + " all under budget, 15% or more, no Amazon");
    assert.ok(!r.deals.some((d) => d.id === "l7" || d.id === "l8" || d.id === "l9"), q + " leaves out over budget, under 15% and stale deals");
    assert.ok(r.amazonLeftOut >= 1, q + " counts Amazon as left out for the note");
  });
  assert.ok(runLive("gift for my dad under £50").deals.some((d) => d.id === "l3" || d.id === "l4"), "dad finds electricals and outdoor");
});

test("recipient hints rank their categories first (dad: electricals/outdoor, mum: beauty/jewellery/home)", () => {
  const dad = S.parse("gift for my dad");
  const mum = S.parse("gift for my mum");
  assert.ok(dad.categories.indexOf("electricals") < dad.categories.indexOf("beauty"));
  assert.ok(mum.categories.indexOf("beauty") < mum.categories.indexOf("electricals"));
  assert.ok(S.parse("present for my partner").gift && S.parse("gift for a friend").gift);
  assert.ok(S.parse("christmas present for him").categories.includes("electricals"));
  assert.ok(["l3", "l4", "l6"].includes(runLive("gift for my dad under £50").deals[0].id), "dad's best match is tech or outdoor");
  assert.ok(["l1", "l2", "l5"].includes(runLive("gift for mum under £40").deals[0].id), "mum's best match is beauty, jewellery or home");
});

test("gift queries never pull in Amazon under a budget, and show it with no budget only unpriced", () => {
  const capped = runLive("gift under £50");
  assert.ok(capped.deals.every((d) => !aff.isAmazonDeal(d)));
  assert.equal(capped.deals.some((d) => d.id === "lz"), false);
  const open = runLive("gift for my dad");
  assert.ok(open.deals.some((d) => d.id === "lz"), "no budget: Amazon may appear, unpriced");
  assert.equal(aff.totalToPay(open.deals.find((d) => d.id === "lz")), null);
});

test("a gift search with real words still needs those words to match", () => {
  const r = runLive("gift for my dad perfume");
  assert.ok(r.deals.length >= 1 && r.deals.every((d) => /perfume|parfum/i.test(d.title) || d.category_key === "beauty"));
  assert.equal(runLive("gift grand piano").deals.length, 0);
});

test("under is strict, max inclusive", () => {
  const rows = [priced("e", "Earbuds", "electricals", 50, 30)];
  assert.equal(S.match(rows, "earbuds under £50", { rules }).deals.length, 0);
  assert.equal(S.match(rows, "earbuds max £50", { rules }).deals.length, 1);
});

test("fewer than 3 matches offers Request a deal with the exact words", () => {
  const none = run("grand piano");
  assert.equal(none.deals.length, 0);
  assert.equal(none.offerRequest, true);
  const many = S.match(ROWS.concat([priced("a2", "Tower air fryer", "home", 60, 30), priced("a3", "Cosori air fryer", "home", 70, 30)]), "air fryer", { rules });
  assert.equal(many.offerRequest, false);
  const url = S.requestUrl("grand piano under £500");
  assert.ok(url.startsWith("mailto:hello@mintfind.co.uk?subject=Deal%20request%3A%20grand%20piano%20under%20%C2%A3500&body="));
  assert.equal(S.STARTER_PROMPTS.length, 5);
});

test("home page loads the shopper after deals.js", () => {
  const home = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  assert.ok(home.indexOf("js/shopper.js") > home.indexOf("js/deals.js"));
});
