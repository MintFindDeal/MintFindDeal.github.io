#!/usr/bin/env node
/* The homepage must never carry deal links in its static HTML, and must not fall
   back to old deal cards when the live list fails.
     node --test scripts/tests/test-home-stale-links.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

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

test("no site page has deal links baked into its static HTML", () => {
  for (const p of htmlPages()) {
    assert.doesNotMatch(read(p), /\/deal\/\?(s|id)=/, p + " links to a specific deal in static HTML");
  }
});

test("homepage grid starts as skeletons, with a noscript note", () => {
  const html = read("index.html");
  const grid = html.match(/<ul class="deal-grid shortlist-grid"[^>]*>([\s\S]*?)<\/ul>/);
  assert.ok(grid, "shortlist grid exists");
  assert.match(grid[0], /aria-busy="true"/);
  assert.match(grid[1], /deal-card-skeleton/);
  assert.doesNotMatch(grid[1], /<a\s/, "no links inside the static grid");
  assert.match(html, /<noscript>/);
});

test("homepage shortlist reads live deals only and shows a neutral state on failure", () => {
  const deals = read("js/deals.js");
  const live = read("js/live-deals.js");
  assert.match(live, /function loadHomeShortlist\(/);
  assert.match(live, /loadHomeShortlist: loadHomeShortlist/);
  const fnStart = live.indexOf("function loadHomeShortlist(");
  const fn = live.slice(fnStart, live.indexOf("\n  }", fnStart));
  assert.doesNotMatch(fn, /fallback|items\.json|fetchFallback/);
  assert.match(deals, /MintFindLive\.loadHomeShortlist\(60\)/);
  assert.doesNotMatch(deals, /restoreFallback|fallbackCards/);
  assert.match(deals, /Deals could not be loaded/);
  assert.match(deals, /href: "\/deals\/", ghost: true/);
});
