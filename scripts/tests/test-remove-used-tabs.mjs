#!/usr/bin/env node
/* The ALL / NEW / USED condition tabs are gone. Discount codes and the category tab underline stay.
     node --test scripts/tests/test-remove-used-tabs.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const root = new URL("../../", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const M = require("../../js/motion.js");

function htmlPages(dir = "", out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (["node_modules", ".git", "docs", "emails", "supabase", "scripts", "assets", "fonts"].includes(name)) continue;
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) htmlPages(rel, out);
    else if (name.endsWith(".html")) out.push(rel);
  }
  return out;
}
const pages = htmlPages();
const css = read("css/styles.css");
const deals = read("js/deals.js");

test("no page renders an All / New / Used condition tab bar or a ?condition= link", () => {
  assert.equal(pages.length, 14);
  for (const p of pages) {
    const s = read(p);
    assert.doesNotMatch(s, /aria-label="Condition"/, p);
    assert.doesNotMatch(s, /id="tabs"/, p);
    assert.doesNotMatch(s, /[?&]condition=/, p);
    assert.doesNotMatch(s, />\s*Used\s*<\/a>/, p);
  }
});

test("home page keeps only Filters & sort in the deals bar", () => {
  const home = read("index.html");
  const bar = home.match(/<nav class="home-deals-bar"[\s\S]*?<\/nav>/)[0];
  assert.equal((bar.match(/<a /g) || []).length, 1);
  assert.match(bar, /Filters &amp; sort/);
  assert.doesNotMatch(home, /Browse All, New or Used/);
  const head = home.match(/<div class="section-head home-deals-head">[\s\S]*?<\/div>/)[0];
  assert.doesNotMatch(head, /price-check-note|Prices checked|deals starting at 15% off/i);
  assert.match(head, /id="shortlist-heading" class="visually-hidden">Deals</);
  assert.doesNotMatch(read("js/deals.js"), /countPhrase|price-check-note|checkedRangeText/);
});

test("deals.js has no condition tab or condition filter left", () => {
  assert.doesNotMatch(deals, /getElementById\("tabs"\)/);
  assert.doesNotMatch(deals, /els\.tabs/);
  assert.doesNotMatch(deals, /\["new", "New"\]|\["used", "Used"\]/);
  assert.doesNotMatch(deals, /s\.condition|state\.condition|condition=eq\./);
  assert.doesNotMatch(deals, /condition: null/);
  assert.doesNotMatch(read("js/suggest.js"), /condition: null/);
  assert.match(deals, /var KEYS = \["category", "q",/);
});

test("no orphaned .tabs CSS, and the Used price detail styling stays for real used deals", () => {
  assert.doesNotMatch(css, /(^|[\s,])\.tabs\b/m);
  assert.match(css, /\.deal-used-detail/);
});

test("category nav keeps the sliding gold underline; condition bars are no longer tracked", () => {
  assert.deepEqual(M.TAB_BARS.split(",").map((s) => s.trim()), [".cats"]);
  assert.match(css, /\.mf-underline \{[^}]*transform-origin: 0 0;[^}]*\}/);
  assert.match(css, /\.mf-underline, \.mf-underline\.is-animated \{ transition: none; \}/);
  assert.match(css, /\.cats a\[aria-current="true"\]/);
});

test("discount codes page stays: 15% floor, active and expiry checks", () => {
  const codes = read("js/codes.js");
  assert.match(codes, /15/);
  assert.match(codes, /expir/i);
  assert.match(codes, /active/i);
  assert.ok(pages.includes(join("codes", "index.html")));
  assert.match(read("index.html"), /href="\/codes\/"/);
});

test("cache busting: every page loads CSS and JS with ?v=20261218k and nothing older", () => {
  let n = 0;
  for (const p of pages) {
    const s = read(p);
    const refs = [...s.matchAll(/(?:href|src)="\/(?:css|js)\/[a-z-]+\.(?:css|js)(\?[^"]*)?"/g)];
    assert.ok(refs.length > 0, p);
    for (const m of refs) { assert.equal(m[1], "?v=20261218k", p + " " + m[0]); n++; }
  }
  assert.ok(n >= 14 * 7);
});

test("category underline brings an off-screen active tab into view before it is drawn", () => {
  const m = read("js/motion.js");
  assert.match(m, /function revealActive\(bar\)/);
  assert.match(m, /revealActive\(bar\); placeUnderline\(rec, null, true\)/);
});
