#!/usr/bin/env node
/* Motion v2 helpers (js/motion.js): scroll reveals, sliding underline, heart burst, header and reduced motion.
     node --test scripts/tests/test-motion-v2.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const M = require("../../js/motion.js");
const css = readFileSync(new URL("../../css/styles.css", import.meta.url), "utf8");
const dealsJs = readFileSync(new URL("../../js/deals.js", import.meta.url), "utf8");

const R = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

test("scroll reveal: stagger stays short and switches off under reduced motion", () => {
  assert.equal(M.staggerDelay(0, false), 0);
  assert.equal(M.staggerDelay(3, false), 120);
  assert.equal(M.staggerDelay(8, false), 320);
  assert.equal(M.staggerDelay(9, false), 0, "cards after the first 9 do not wait");
  assert.equal(M.staggerDelay(250, false), 0, "whole list, no long tail");
  assert.equal(M.staggerDelay(4, true), 0);
  assert.equal(M.staggerDelay(-1, false), 0);
  assert.equal(M.staggerDelay(NaN, false), 0);
});

test("scroll reveal covers every card type: home, /deals/, Seasonal Picks, Personal Shopper, codes", () => {
  for (const sel of [".deal-card", ".top-deals-item", ".codes-card"]) assert.ok(M.SELECTOR.includes(sel));
});

test("safety sweep: inViewport finds cards already on screen and ignores off-screen or collapsed ones", () => {
  assert.equal(M.inViewport(R(0, 100, 200, 300), 800, 400), true);
  assert.equal(M.inViewport(R(0, -299, 200, 300), 800, 400), true, "a sliver at the top counts");
  assert.equal(M.inViewport(R(0, 800, 200, 300), 800, 400), false, "just below the fold");
  assert.equal(M.inViewport(R(0, -400, 200, 300), 800, 400), false, "scrolled past");
  assert.equal(M.inViewport(R(500, 100, 200, 300), 800, 400), false, "off to the right in a strip");
  assert.equal(M.inViewport(R(0, 0, 0, 0), 800, 400), false, "display:none");
  assert.equal(M.inViewport(null, 800, 400), false);
});

test("reveal CSS: 14px rise, fade and 98.5% scale; once-only class; no card hidden without JS or under reduced motion", () => {
  assert.match(css, /html\.mf-motion \.mf-enter \{ opacity: 0; transform: translate3d\(0, 14px, 0\) scale\(\.985\); \}/);
  assert.match(css, /\.mf-enter, html\.mf-motion \.mf-enter \{ opacity: 1 !important; transform: none !important; \}/);
  assert.doesNotMatch(css, /(^|\n)\.mf-enter \{[^}]*opacity: 0/, "hidden state only applies under html.mf-motion");
});

test("sliding underline: measured to the active tab, relative to its host", () => {
  const host = R(10, 200, 400, 60), bar = R(10, 210, 400, 44), tab = R(90, 210, 80, 44);
  const g = M.underlineGeometry(tab, host, bar, 100);
  assert.equal(g.visible, true);
  assert.equal(g.x, 80);
  assert.equal(g.y, 52);
  assert.equal(g.width, 80);
  assert.equal(g.scale, 0.8);
  assert.equal(M.underlineTransform(g), "translate3d(80px, 52px, 0) scaleX(0.8)");
});

test("sliding underline: clipped to a sideways-scrolled tab bar, hidden when off it", () => {
  const host = R(0, 0, 360, 100), bar = R(0, 50, 360, 40);
  const half = M.underlineGeometry(R(320, 50, 80, 40), host, bar, 100);
  assert.equal(half.visible, true);
  assert.equal(half.width, 40);
  assert.equal(half.x, 320);
  const gone = M.underlineGeometry(R(400, 50, 80, 40), host, bar, 100);
  assert.equal(gone.visible, false);
  assert.equal(M.underlineTransform(gone), "translate3d(0, 0, 0) scaleX(0)");
  assert.equal(M.underlineGeometry(null, host, bar).visible, false);
});

test("sliding underline CSS: transform-only motion, snaps under reduced motion", () => {
  assert.match(css, /\.mf-underline \{[^}]*transform-origin: 0 0;[^}]*\}/);
  assert.match(css, /\.mf-underline\.is-animated \{ transition: transform [^;]+, opacity [^;]+; \}/);
  assert.match(css, /\.mf-underline, \.mf-underline\.is-animated \{ transition: none; \}/);
  for (const bar of [".cats"]) assert.ok(M.TAB_BARS.includes(bar));
});

test("heart burst: only when saving, never when unsaving, never under reduced motion", () => {
  assert.equal(M.shouldBurst(false, true, false), true);
  assert.equal(M.shouldBurst(true, false, false), false);
  assert.equal(M.shouldBurst(true, true, false), false);
  assert.equal(M.shouldBurst(false, false, false), false);
  assert.equal(M.shouldBurst(false, true, true), false);
  assert.ok(M.BURST_MS >= 280 && M.BURST_MS <= 360);
});

test("heart burst sparks: evenly spaced, first straight up, at the given radius", () => {
  const v = M.sparkVectors(6, 19);
  assert.equal(v.length, 6);
  assert.deepEqual(v[0], { x: 0, y: -19 });
  assert.deepEqual(v[3], { x: 0, y: 19 });
  v.forEach((p) => assert.ok(Math.abs(Math.hypot(p.x, p.y) - 19) < 0.2));
  assert.deepEqual(M.sparkVectors(0, 19), []);
  assert.match(css, /@keyframes mf-burst-ring \{[^}]*scale\(\.45\)/);
  assert.match(css, /\.mf-burst-ring \{[^}]*animation: mf-burst-ring \.32s/);
});

test("header polish: scrolled after a few pixels only", () => {
  assert.equal(M.isScrolled(0), false);
  assert.equal(M.isScrolled(8), false);
  assert.equal(M.isScrolled(9), true);
  assert.equal(M.isScrolled(40, 50), false);
});

test("reduced motion plan: nothing animates", () => {
  assert.deepEqual(M.motionPlan(true), { reveal: false, stagger: false, underlineAnimates: false, burst: false, shimmer: false, sheetSpring: false, catDrift: false });
  assert.equal(M.CAT_DRIFT_PX_PER_S, 20);
  assert.ok(M.CAT_DRIFT_PX_PER_S >= 15 && M.CAT_DRIFT_PX_PER_S <= 25);
  assert.equal(M.catDriftStep(0, 400, 1, 1).scrollLeft, 20);
  assert.equal(M.catDriftStep(390, 400, 1, 1).dir, -1);
  assert.equal(M.catDriftStep(390, 400, 1, 1).scrollLeft, 400);
  assert.equal(M.catDriftStep(10, 400, -1, 1).dir, 1);
  const motion = readFileSync(new URL("../../js/motion.js", import.meta.url), "utf8");
  assert.match(motion, /prefers-reduced-motion: reduce/);
  assert.match(motion, /revealActive\(bar\)/);
  Object.values(M.motionPlan(false)).forEach((on) => assert.equal(on, true));
});

test("skeletons: card-shaped, aria-hidden, GPU shimmer that stops under reduced motion, both themes", () => {
  assert.match(dealsJs, /class: "deal-card deal-card-skeleton", "aria-hidden": "true"/);
  assert.match(dealsJs, /skeleton skeleton-media/);
  assert.match(dealsJs, /restoreFallback\(\)/, "home falls back to the HTML cards if loading fails");
  assert.match(css, /\.skeleton::after \{[^}]*transform: translate3d\(-100%, 0, 0\);[^}]*animation: mf-skel-sweep/);
  assert.match(css, /@keyframes mf-skel-sweep \{ to \{ transform: translate3d\(100%, 0, 0\); \} \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.skeleton::after \{ display: none; animation: none; \} \}/);
  assert.match(css, /:root\[data-theme="light"\] \{ --mf-skel-base:/);
  assert.doesNotMatch(css, /background-position: -200% 0/, "old background-position shimmer is gone");
});

test("sheets: spring entrance and backdrop fade for Personal Shopper, spring drawer for Filters, all off under reduced motion", () => {
  assert.match(css, /\.shopper\[open\] \{ animation: mf-dialog-in /);
  assert.match(css, /\.shopper\[open\]::backdrop \{ animation: mf-backdrop-in /);
  assert.match(css, /\.shopper\[open\], \.shopper\[open\]::backdrop \{ animation: none; \}/);
  assert.match(css, /\.filters\[open\] \.filters-body \{ animation: mf-sheet-in /);
  assert.match(css, /\.filters\[open\] \.filters-body \{ animation: none; \}/);
});

test("new motion keyframes only move transform and opacity", () => {
  const names = ["mf-skel-sweep", "mf-dialog-in", "mf-backdrop-in", "mf-burst-ring", "mf-spark", "mf-sheet-in", "mf-heart-pop", "mf-sheen"];
  for (const name of names) {
    const start = css.indexOf("@keyframes " + name);
    assert.ok(start >= 0, name);
    let depth = 0, i = css.indexOf("{", start), end = i;
    for (; end < css.length; end++) { if (css[end] === "{") depth++; else if (css[end] === "}") { depth--; if (depth === 0) break; } }
    const body = css.slice(i + 1, end);
    const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
    props.forEach((p) => assert.ok(p === "transform" || p === "opacity", name + " animates " + p));
  }
});
