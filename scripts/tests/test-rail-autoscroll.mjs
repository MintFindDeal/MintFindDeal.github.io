#!/usr/bin/env node
/* Top Deals and Seasonal Picks keep auto-sliding even while the category row drifts,
   and a short overflow still moves. Touch on a rail must not leave it paused.
     node --test scripts/tests/test-rail-autoscroll.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const deals = readFileSync(new URL("../../js/deals.js", import.meta.url), "utf8");
const motion = readFileSync(new URL("../../js/motion.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../../css/styles.css", import.meta.url), "utf8");
const start = deals.indexOf("function nextRailOffset");
const end = deals.indexOf("function bindRail");
const nextRailOffset = new Function(deals.slice(start, end) + "\nreturn nextRailOffset;")();

test("a rail that barely overflows still advances, and one that does not stays still", () => {
  assert.equal(nextRailOffset(0, 0, 160), 0);
  assert.equal(nextRailOffset(0, 8, 160), 0);
  assert.equal(nextRailOffset(0, 108, 160), 108);
  assert.equal(nextRailOffset(108, 108, 160), 0);
  assert.equal(nextRailOffset(0, 400, 150), 150);
  assert.equal(nextRailOffset(300, 400, 150), 400);
});

test("auto-slide drives scrollLeft itself and clears a touch on touchend", () => {
  const bind = deals.slice(deals.indexOf("function bindRail"), deals.indexOf("/* ---- Data layer"));
  assert.match(bind, /function slideTo/);
  assert.match(bind, /list\.scrollLeft = from \+ dist \* e/);
  assert.match(bind, /is-autoscrolling/);
  assert.match(bind, /touchend/);
  assert.match(bind, /touchcancel/);
  assert.match(bind, /nextRailOffset/);
  assert.match(bind, /overflows\(\)/);
  assert.match(bind, /prefersReducedMotion\(\)/);
  assert.doesNotMatch(bind, /scrollBy\(\{[^}]*behavior:\s*"smooth"/);
  assert.doesNotMatch(bind, /mouseenter/);
  assert.match(bind, /hover: hover\) and \(pointer: fine\)/);
  assert.match(css, /\.deal-rail\.is-autoscrolling \{[^}]*scroll-snap-type: none/);
  assert.doesNotMatch(motion, /deal-rail/);
});
