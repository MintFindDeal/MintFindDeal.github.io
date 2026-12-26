#!/usr/bin/env node
/* Theme, category circles, deal-page button and gated discount codes.
     node --test scripts/tests/test-visitor-changes.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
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

const pages = htmlPages();
const css = read("css/styles.css");
const main = read("js/main.js");
const deal = read("js/deal.js");
const codes = read("js/codes.js");
const newsletter = read("js/newsletter.js");
const Codes = require("../../js/codes.js");

test("every page follows the device theme unless a choice is already stored", () => {
  assert.equal(pages.length, 14);
  for (const p of pages) {
    const s = read(p);
    assert.match(s, /matchMedia\("\(prefers-color-scheme: dark\)"\)/, p);
    assert.match(s, /localStorage\.getItem\("mf-theme-choice"\)/, p);
    assert.match(s, /localStorage\.removeItem\("mintfind\.theme"\)/, p);
    assert.match(s, /dedupe\.js\?v=20261226c/, p);
    const dedupeAt = s.indexOf("/js/dedupe.js");
    const liveAt = s.indexOf("/js/live-deals.js");
    assert.ok(dedupeAt > 0 && dedupeAt < liveAt, p);
  }
  assert.match(main, /matchMedia\("\(prefers-color-scheme: dark\)"\)/);
  assert.match(main, /addEventListener\("change"/);
  assert.match(main, /localStorage\.setItem\(THEME_KEY, next\)/);
});

test("category bar is a compact swipeable row of round tiles with a short label", () => {
  assert.match(css, /\.cat-thumb \{[^}]*width: 64px;[^}]*height: 64px;[^}]*border-radius: 50%/);
  assert.match(css, /\.cats \{[^}]*scroll-snap-type: x mandatory;[^}]*scrollbar-width: none/);
  assert.match(css, /\.cats a\[aria-current="true"\]/);
  assert.match(css, /\.cats a\[aria-current="true"\] \.cat-thumb \{[^}]*border-color: var\(--gold\)/);
  for (const p of pages) {
    const s = read(p);
    assert.match(s, /<nav class="cats" aria-label="Categories">/, p);
    assert.match(s, /aria-label="Clothing &amp; Shoes"/, p);
    assert.match(s, /<span class="cat-label">Clothing<\/span>/, p);
    assert.match(s, /class="cat-thumb"/, p);
    assert.equal((s.match(/data-cat="/g) || []).length, 10, p);
    const order = [...s.matchAll(/data-cat="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(order, ["all", "clothing", "beauty", "jewellery", "home", "electricals", "sports", "outdoor", "travel", "office"], p);
    assert.match(s, /data-cat="sports"[^>]*href="\/deals\/\?category=sports"/, p);
    assert.match(s, /<span class="cat-label">Sport<\/span>/, p);
  }
});

test("Amazon and eBay deal pages use a solid gold primary button above the explanation", () => {
  const copy = deal.slice(deal.indexOf('class: "deal-detail-copy"'));
  const ctaAt = copy.indexOf("\n      cta,");
  const captionAt = copy.indexOf("\n      caption,");
  assert.ok(ctaAt > 0 && captionAt > ctaAt);
  assert.match(deal, /view-deal view-deal-primary/);
  assert.match(css, /a\.view-deal\.view-deal-primary[\s\S]*background: var\(--gold\);[\s\S]*color: var\(--on-gold\)/);
  assert.match(read("js/share.js"), /share-deal share-deal-quiet/);
  assert.match(css, /\.share-deal\.share-deal-quiet \{[^}]*background: transparent/);
  assert.match(deal, /class: "deal-flags"/);
  assert.match(deal, /MintFindShare\.iconButton\(d, false\)/);
  assert.doesNotMatch(copy, /pageButton/);
  assert.match(css, /\.deal-flags \{[^}]*bottom: 10px;[^}]*left: 10px;[^}]*z-index: 3/);
  assert.match(css, /\.share-btn \{[^}]*left: 8px/);
  assert.match(css, /\.heart \{[^}]*right: 8px/);
  assert.match(css, /\.deal-card > \.share-btn, \.deal-card > \.heart,\s*\.top-deals-thumb > \.share-btn[\s\S]*background: transparent/);
  assert.match(css, /\.deal-card > \.share-btn svg, \.top-deals-thumb > \.share-btn svg \{[^}]*width: 16px; height: 16px/);
  assert.match(css, /\.deal-detail-media > \.share-btn svg \{[^}]*width: 20px; height: 20px/);
  assert.match(css, /border: 1\.5px solid #C4A574/);
  assert.match(css, /background: rgba\(12, 11, 9, \.62\)/);
  assert.match(css, /color: #D9BC86/);
  assert.match(css, /\.deal-card > \.share-btn, \.deal-card > \.heart,\s*\.top-deals-thumb > \.share-btn[\s\S]*filter: none/);
  assert.match(css, /\.top-deals-thumb > \.share-btn::before \{ top: 6px; left: 6px; width: 28px; height: 28px; \}/);
  assert.match(css, /\.deal-detail-media > \.share-btn::before \{ top: 8px; left: 8px; width: 34px; height: 34px; \}/);
  assert.match(css, /min-width: 44px; min-height: 44px/);
  assert.match(css, /\.deal-flags \.deal-badge, \.deal-flags \.deal-cond \{[^}]*position: static/);
});

test("discount codes stay masked until the deals-email sign-up is remembered", () => {
  assert.equal(Codes.UNLOCK_KEY, "mintfind.codes.unlocked");
  assert.equal(Codes.selectColumns(false).includes("code"), false);
  assert.match(Codes.selectColumns(true), /,code$/);
  assert.match(codes, /Reveal code/);
  assert.match(codes, /data-codes-unlock/);
  assert.match(codes, /formMarkup\("home"\)/);
  assert.match(codes, /code_hidden/);
  assert.match(newsletter, /data-codes-unlock/);
  assert.match(newsletter, /mintfind-newsletter/);
  assert.match(newsletter, /Email me the best deals twice a week, on Mondays and Thursdays\. Unsubscribe any time\./);
  assert.match(newsletter, /href="\/privacy\/#newsletter"/);
  assert.doesNotMatch(newsletter, /name="consent"[^>]*\schecked/);
  assert.match(read("codes/index.html"), /Codes stay hidden until you join the deals email/);
  assert.doesNotMatch(read("codes/index.html"), /codes-copy-code/);
  assert.equal(read("assets/codes/codes.json").trim(), "[]");
});
