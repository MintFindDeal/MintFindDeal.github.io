#!/usr/bin/env node
/* Same-product duplicates: cheapest listing wins, on the importer and in the browser.
     node --test scripts/tests/test-dedupe-deals.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { planDuplicates, idsToUnpublish, PRODUCT_SIMILARITY } from "../import-ebay-deals.mjs";

const require = createRequire(import.meta.url);
const dedupe = require("../../js/dedupe.js");

const photo = "https://i.ebayimg.com/images/g/mat/s-l1600.jpg";

function deal(id, title, price, extra = {}) {
  return {
    discount: extra.discount || 40,
    feedbackPercent: extra.feedbackPercent || 99,
    feedbackScore: extra.feedbackScore || 100,
    epid: extra.epid || "",
    itemGroup: extra.itemGroup || "",
    row: {
      external_id: id,
      title,
      category: extra.category || "beauty",
      seller_name: extra.seller || ("shop-" + id),
      sale_price: price,
      image_url: extra.image === undefined ? photo : extra.image
    }
  };
}

test("the website and the importer share one similarity threshold", () => {
  assert.equal(PRODUCT_SIMILARITY, 0.8);
  assert.equal(dedupe.PRODUCT_SIMILARITY, 0.8);
  assert.equal(dedupe.dedupeList, require("../../js/dedupe.js").dedupeList);
});

test("identical clipper titles keep the best seller feedback when the price matches", () => {
  const title = "Cordless Men Hair Clippers Beard Trimmer";
  const rows = [
    deal("1", title, 25.99, { seller: "fr_elec666", feedbackPercent: 98.2, feedbackScore: 120, image: photo }),
    deal("2", title, 25.99, { seller: "wowproduct_uk", feedbackPercent: 99.8, feedbackScore: 4000, image: photo }),
    deal("3", title, 25.99, { seller: "topwinet", feedbackPercent: 99.1, feedbackScore: 800, image: photo }),
    deal("4", title, 25.99, { seller: "j_vtin", feedbackPercent: 98.6, feedbackScore: 200, image: photo })
  ];
  const plan = planDuplicates(rows, []);
  assert.deepEqual(plan.kept.map((d) => d.row.seller_name), ["wowproduct_uk"]);
});

test("two camping mats keep the cheaper price, including a different eBay image size", () => {
  const title = "Inflatable Double Camping Mat Green";
  const plan = planDuplicates([
    deal("a", title, 22.89, { category: "outdoor", image: "https://i.ebayimg.com/images/g/mat/s-l500.jpg" }),
    deal("b", title, 21.89, { category: "outdoor", image: "https://i.ebayimg.com/images/g/mat/s-l1600.jpg?set_id=1" })
  ], []);
  assert.equal(plan.kept.length, 1);
  assert.equal(plan.kept[0].row.sale_price, 21.89);
  assert.equal(dedupe.normaliseImageUrl("https://i.ebayimg.com/images/g/mat/s-l500.jpg"), dedupe.normaliseImageUrl("https://i.ebayimg.com/images/g/mat/s-l1600.jpg?set_id=1"));
});

test("a men's coat and a women's coat stay separate", () => {
  const plan = planDuplicates([
    deal("m", "Men's Wool Blend Coat", 40, { category: "clothing", image: "" }),
    deal("w", "Women's Wool Blend Coat", 30, { category: "clothing", image: "https://i.ebayimg.com/images/g/other/s-l1600.jpg" })
  ], []);
  assert.equal(plan.kept.length, 2);
});

test("the same eBay epid collapses listings even when the titles differ", () => {
  const plan = planDuplicates([
    deal("1", "Garden Kneeler Seat", 28, { epid: "EPID-9", image: "" }),
    deal("2", "Folding Garden Stool With Pouch", 19, { epid: "EPID-9", image: "https://i.ebayimg.com/images/g/stool/s-l1600.jpg" })
  ], []);
  assert.deepEqual(plan.kept.map((d) => d.row.external_id), ["2"]);
});

test("a dearer published row is hidden and a cheaper one already stored is kept", () => {
  const title = "Cordless Men Hair Clippers Beard Trimmer";
  const incoming = deal("new", title, 24.5, { feedbackPercent: 99.4, feedbackScore: 500 });
  const plan = planDuplicates([incoming], [
    { id: "row-dear", external_id: "old-dear", title, image_url: photo, sale_price: 27 },
    { id: "row-cheap", external_id: "old-cheap", title, image_url: photo, sale_price: 22 }
  ]);
  assert.equal(plan.kept.length, 0);
  const ids = idsToUnpublish(plan, []);
  assert.deepEqual(ids, ["row-dear"]);
});

test("a category cap does not hide the stored row when the replacement is dropped", () => {
  const title = "Cordless Men Hair Clippers Beard Trimmer";
  const plan = planDuplicates([
    deal("new", title, 20, { feedbackPercent: 99, feedbackScore: 10 })
  ], [
    { id: "stay", external_id: "old", title, image_url: photo, sale_price: 25 }
  ]);
  assert.equal(plan.kept.length, 1);
  assert.deepEqual(idsToUnpublish(plan, []), []);
  assert.deepEqual(idsToUnpublish(plan, ["new"]), ["stay"]);
});

test("the deal list keeps the cheapest card and leaves a different product alone", () => {
  const rows = [
    { id: "1", title: "Cordless Men Hair Clippers Beard Trimmer", sale_price: 25.99, image_url: photo, seller: "fr_elec666" },
    { id: "2", title: "Cordless Men Hair Clippers Beard Trimmer", sale_price: 25.99, image_url: photo, feedback_percent: 99.9, feedback_score: 5000, seller: "wowproduct_uk" },
    { id: "3", title: "Oak Dining Table Six Seater", sale_price: 140, image_url: "https://i.ebayimg.com/images/g/table/s-l1600.jpg" }
  ];
  const out = dedupe.dedupeList(rows).kept;
  assert.deepEqual(out.map((d) => d.id), ["2", "3"]);
});
