#!/usr/bin/env node
/* Category rails stay inside the shelf, and All returns to the homepage.
     node --test scripts/tests/test-category-rails.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
require("../../js/affiliate.js");
const live = require("../../js/live-deals.js");
const root = new URL("../../", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");

function htmlPages(dir = "", out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (["node_modules", ".git", "docs", "emails", "supabase", "scripts", "assets", "fonts"].includes(name)) continue;
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) htmlPages(rel, out);
    else if (name.endsWith(".html")) out.push(rel);
  }
  return out;
}

const NOW = new Date();
function deal(id, cat, title) {
  return live.fromRow({
    id: id, source: "manual", title: title, retailer: "Dunelm", category: cat, condition: "new",
    sale_price: 40, original_price: 80, discount_percent: 50,
    affiliate_url: "https://www.dunelm.com/p/" + id,
    checked_at: NOW.toISOString(), published: true, slug: id
  });
}

test("Top deals on a category stay in that category and hide below three", () => {
  const rows = [
    deal("h1", "home", "Oak dining table"),
    deal("h2", "home", "Linen cushion"),
    deal("h3", "home", "Ceramic lamp"),
    deal("e1", "electricals", "Rainbow LED USB gaming keyboard")
  ];
  const home = live.topDeals(rows, { category: "home", limit: 8, min: 3, now: NOW });
  assert.equal(home.length, 3);
  assert.ok(home.every((d) => live.categoryKeyOf(d) === "home"));
  assert.ok(!home.some((d) => /keyboard/i.test(d.title)));
  const thin = live.topDeals(rows.slice(0, 2), { category: "home", limit: 8, min: 3, now: NOW });
  assert.deepEqual(thin, []);
});

test("Top deals with no category can mix shelves", () => {
  const rows = [
    deal("h1", "home", "Oak dining table"),
    deal("e1", "electricals", "Instant Pot"),
    deal("b1", "beauty", "Hair dryer")
  ];
  const all = live.topDeals(rows, { limit: 3, now: NOW });
  const cats = all.map((d) => live.categoryKeyOf(d));
  assert.ok(cats.includes("home") && cats.includes("electricals"));
});

test("All in the category row is a real link home, and the homepage marks it current", () => {
  const pages = htmlPages();
  assert.equal(pages.length, 14);
  for (const p of pages) {
    const s = read(p);
    assert.match(s, /data-cat="all" href="\/"/, p);
    assert.doesNotMatch(s, /data-cat="all" href="\/deals\/"/, p);
  }
  assert.match(read("index.html"), /data-cat="all" href="\/" aria-current="true"/);
  const deals = read("js/deals.js");
  const click = deals.slice(deals.indexOf("Header category links"));
  assert.ok(click.indexOf('key === "all"') < click.indexOf("e.preventDefault()"));
  assert.match(read("css/styles.css"), /\.browse-head \.crumb a\[href="\/"\]::before/);
  assert.doesNotMatch(read("css/styles.css"), /\.browse-head \.crumb \{ display: none/);
  assert.match(read("css/styles.css"), /\.top-deals\.is-compact/);
  assert.match(read("css/styles.css"), /@keyframes cat-glow/);
});
