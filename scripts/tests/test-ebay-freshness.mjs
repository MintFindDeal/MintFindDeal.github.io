#!/usr/bin/env node
/* eBay listings older than 7 hours stay off the site, and dead-link checks include eBay.
     node --test scripts/tests/test-ebay-freshness.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { shouldCheckLink } from "../deals-health.mjs";

const require = createRequire(import.meta.url);
require("../../js/affiliate.js");
require("../../js/travel.js");
const live = require("../../js/live-deals.js");

const NOW = new Date("2026-12-18T12:00:00Z");
function ebay(hoursAgo, extra = {}) {
  const checked = new Date(NOW.getTime() - hoursAgo * 3600000).toISOString();
  return live.fromRow({
    source: "ebay",
    title: "Cordless trimmer",
    retailer: "eBay",
    category: "beauty",
    condition: "new",
    sale_price: 25.99,
    original_price: 86.99,
    discount_percent: 70,
    affiliate_url: "https://www.ebay.co.uk/itm/123456789012",
    image_url: "https://i.ebayimg.com/images/g/x/s-l1600.jpg",
    published: true,
    checked_at: checked,
    slug: "ebay-123",
    ...extra
  });
}

test("an eBay deal checked within 7 hours is shown, with the hours on the card", () => {
  const recent = ebay(2);
  assert.equal(live.isShowable(recent, NOW), true);
  assert.equal(live.ebayCheckedLabel(recent, NOW), "Price checked 2 hours ago");
  assert.equal(live.ebayCheckedLabel(ebay(0.4), NOW), "Price checked less than an hour ago");
  assert.equal(live.ebayCheckedLabel(ebay(1), NOW), "Price checked 1 hour ago");
});

test("an eBay deal last checked more than 7 hours ago, or with no time, is hidden", () => {
  assert.equal(live.isShowable(ebay(8), NOW), false);
  const dayOnly = ebay(1);
  dayOnly.checked_iso = "2026-12-18";
  assert.equal(live.isShowable(dayOnly, NOW), false);
  assert.equal(live.ebayCheckedLabel(dayOnly, NOW), "");
});

test("a non-eBay deal is not held to the 7-hour eBay limit", () => {
  const row = ebay(30, { source: "manual", retailer: "Dunelm", affiliate_url: "https://www.dunelm.com/product/x" });
  assert.equal(live.ebayCheckedLabel(row, NOW), "");
  assert.equal(live.isShowable(row, NOW), true);
});

test("dead-link checks include eBay and still skip Amazon", () => {
  assert.equal(shouldCheckLink("https://www.ebay.co.uk/itm/123456789012"), true);
  assert.equal(shouldCheckLink("https://www.ebay.com/itm/123"), true);
  assert.equal(shouldCheckLink("https://www.dunelm.com/product/x"), true);
  assert.equal(shouldCheckLink("https://www.amazon.co.uk/dp/B0B4PY8PWN"), false);
  assert.equal(shouldCheckLink("https://amzn.eu/d/abc"), false);
  assert.equal(shouldCheckLink("not a url"), false);
});
