#!/usr/bin/env node
/* Seasonal Picks calendar and curation (js/seasonal.js) and the motion helpers (js/motion.js).
     node --test scripts/tests/test-seasonal-motion.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const S = require("../../js/seasonal.js");
const M = require("../../js/motion.js");
const aff = require("../../js/affiliate.js");
const live = require("../../js/live-deals.js");

const EXPECTED = { 1: "January Sales", 2: "Late Winter Picks", 3: "Spring & Easter Picks", 4: "Spring & Easter Picks", 5: "Summer & Holiday Picks", 6: "Summer & Holiday Picks", 7: "Summer & Holiday Picks", 8: "Summer & Holiday Picks", 9: "Autumn Picks", 10: "Autumn Picks", 11: "Black Friday Picks", 12: "Winter & Christmas Picks" };

test("every month maps to the right UK retail season", () => {
  for (let m = 1; m <= 12; m++) {
    assert.equal(S.seasonForMonth(m).label, EXPECTED[m]);
    assert.equal(S.seasonFor(new Date(Date.UTC(2026, m - 1, 15, 12))).label, EXPECTED[m]);
  }
  const months = S.SEASONS.flatMap((s) => s.months).sort((a, b) => a - b);
  assert.deepEqual(months, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test("12 December 2026 shows Winter & Christmas Picks; boundaries follow Europe/London", () => {
  assert.equal(S.seasonFor(new Date("2026-12-12T14:00:00Z")).label, "Winter & Christmas Picks");
  assert.equal(S.ukMonth(new Date("2026-08-31T22:30:00Z")), 8);
  assert.equal(S.ukMonth(new Date("2026-09-30T23:30:00Z")), 10, "00:30 BST on 1 October");
  assert.equal(S.seasonFor(new Date("2027-01-01T00:01:00Z")).label, "January Sales");
});

const rules = { isAmazon: (d) => aff.isAmazonDeal(d), savingPercent: (d) => live.savingPercent(d) };
const DEC = S.seasonForMonth(12);
function amazon(id, title, category) {
  return { id, title, category, condition: "new", retailer: "Amazon", source: "manual", affiliate_url: "https://www.amazon.co.uk/dp/B0TEST" + id.padStart(4, "0"), hide_price: true, sale_price: null, discount_percent: null };
}
function priced(id, title, category, pct) {
  const sale = 40;
  return { id, title, category, condition: "new", retailer: "Dunelm", source: "manual", affiliate_url: "https://www.dunelm.com/p/" + id, sale_price: sale, original_price: Math.round(sale / (1 - pct / 100) * 100) / 100, discount_percent: pct, created_at: "2026-12-05T10:00:00Z" };
}

test("keyword matching is word-start only", () => {
  assert.equal(S.keywordHits(priced("1", "Cashmere Scarf Gift Set", "clothing", 30), DEC), 3);
  assert.equal(S.keywordHits(priced("2", "Samsung Spring Mattress", "home", 30), S.seasonForMonth(7)), 0);
});

test("December curation: real rows only, gifts and winter comforts first", () => {
  const rows = [priced("a", "Office chair", "office", 40), priced("b", "Wool winter coat", "clothing", 35), priced("c", "Scented candle", "home", 20), amazon("d", "Echo Dot smart speaker", "electricals"), priced("e", "Garden hose", "outdoor", 50), priced("f", "Fragrance gift set", "beauty", 25)];
  const picks = S.curate(rows, DEC, Object.assign({ limit: 4 }, rules));
  assert.equal(picks.length, 4);
  picks.forEach((p) => assert.ok(rows.includes(p)));
  assert.deepEqual(new Set(picks.map((d) => d.id)), new Set(["b", "c", "d", "f"]));
});

test("15% floor for priced deals; Amazon passes untouched with no price or saving shown", () => {
  const low = priced("x", "Christmas gift hamper", "home", 10);
  const ok = priced("y", "Christmas gift hamper", "home", 15);
  const amz = amazon("z", "Fire TV Stick gift", "electricals");
  const before = JSON.stringify(amz);
  const picks = S.curate([low, ok, amz], DEC, rules);
  assert.deepEqual(picks.map((d) => d.id).sort(), ["y", "z"]);
  const a = picks.find((d) => d.id === "z");
  assert.equal(a, amz);
  assert.equal(JSON.stringify(a), before);
  assert.equal(aff.isAmazonDeal(a), true);
  assert.equal(live.savingPercent(a), null);
});

test("falls back to season categories, then any deal; prefers deals not in Top deals", () => {
  const rows = [priced("h1", "Bath mat", "home", 30), priced("o1", "Pen set", "office", 30), priced("j1", "Gold necklace gift", "jewellery", 30)];
  const picks = S.curate(rows, DEC, Object.assign({ limit: 3 }, rules));
  assert.deepEqual(picks.map((d) => d.id), ["j1", "h1", "o1"]);
  const noTop = S.curate(rows, DEC, Object.assign({ limit: 2, excludeIds: ["j1"] }, rules));
  assert.ok(!noTop.some((d) => d.id === "j1"));
  assert.equal(S.curate([rows[2]], DEC, Object.assign({ excludeIds: ["j1"] }, rules)).length, 1);
  assert.deepEqual(S.curate([], DEC, rules), []);
});

test("motion: capped stagger, subtle values, reduced motion respected in CSS", () => {
  assert.ok(M.STAGGER_STEP_MS >= 35 && M.STAGGER_STEP_MS <= 45);
  assert.equal(M.staggerDelay(0), 0);
  assert.equal(M.staggerDelay(2), 2 * M.STAGGER_STEP_MS);
  assert.equal(M.staggerDelay(M.STAGGER_CAP), 0);
  assert.equal(M.staggerDelay(4, true), 0);
  const css = readFileSync(new URL("../../css/styles.css", import.meta.url), "utf8");
  const block = css.slice(css.indexOf("/* ---------- Motion"));
  assert.match(block, /translate3d\(0, 14px, 0\) scale\(\.985\)/);
  assert.match(block, /scale\(\.982\)/);
  assert.match(block, /scale\(\.96\)/);
  assert.match(block, /scale\(1\.16\)/);
  assert.match(block, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.mf-sheen::after \{ display: none; \}/);
  /* Only transform and opacity are animated in the motion layer. */
  const animated = [...block.matchAll(/transition:\s*([^;]+);/g)].map((m) => m[1]);
  animated.forEach((t) => t.split(/,(?![^(]*\))/).forEach((part) => assert.match(part.trim(), /^(none|transform|opacity|color|border-color|background-color|fill|stroke)\b/)));
  const motionJs = readFileSync(new URL("../../js/motion.js", import.meta.url), "utf8");
  assert.match(motionJs, /prefers-reduced-motion: reduce/);
  assert.match(motionJs, /IntersectionObserver/);
});

test("pages load the motion and seasonal scripts", () => {
  const home = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  assert.match(home, /js\/seasonal\.js/);
  assert.match(home, /js\/motion\.js/);
  assert.match(home, /id="seasonal-picks"/);
  for (const p of ["deals/index.html", "codes/index.html", "deal/index.html"]) {
    assert.match(readFileSync(new URL("../../" + p, import.meta.url), "utf8"), /js\/motion\.js/, p);
  }
});
