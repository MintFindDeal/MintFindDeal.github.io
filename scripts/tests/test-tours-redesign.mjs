#!/usr/bin/env node
/* Tours & Trips redesign: one destination box, popular chips, Klook search deep link, local-only sample. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const root = new URL("../../", import.meta.url).pathname;
const deals = readFileSync(join(root, "js/deals.js"), "utf8");

function section(start, end) {
  const a = deals.indexOf(start), b = deals.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return deals.slice(a, b);
}
function element(tag) {
  return {
    tag, attrs: {}, children: [], className: "", listeners: {}, ownText: "", value: "",
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "value") this.value = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    appendChild(c) { if (c && typeof c === "object") c.parentNode = this; this.children.push(c); return c; },
    replaceChild(next, old) { this.children.splice(this.children.indexOf(old), 1, next); return old; },
    insertBefore(next) { this.children.push(next); return next; },
    removeChild(c) { this.children.splice(this.children.indexOf(c), 1); return c; },
    get firstChild() { return this.children[0] || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(k, f) { this.listeners[k] = f; },
    set textContent(v) { this.ownText = String(v); this.children = []; },
    get textContent() { return this.ownText + this.children.map(c => typeof c === "string" ? c : c.textContent).join(""); }
  };
}
function all(el) {
  if (!el || typeof el === "string") return [];
  return [el, ...el.children.flatMap(all)];
}
function renderer(location) {
  const context = {
    document: { createElement: element, createElementNS: (_, tag) => element(tag), createTextNode: t => t },
    SVG: "http://www.w3.org/2000/svg",
    state: { category: "travel" },
    plural: n => n + " deals",
    go() {},
    redrawTravel() {},
    travelEl: null,
    window: { location: location || { hostname: "mintfind.co.uk", search: "?category=travel" } }
  };
  vm.createContext(context);
  vm.runInContext(section("  function h(tag, attrs, kids)", "  var SVG =") +
    section("  var travelTab = ", "  var travelCounts = null;") +
    "\nthis.renderTab = function(tab){ if(tab) travelTab=tab; return travelPanel({travel:{luggage:4}}); };" +
    "\nthis.api = { travelValues, travelPartnerUrl, tpWrap };", context);
  return context;
}

test("Tours & Trips keeps one destination box and drops the partner choice", () => {
  const context = renderer();
  vm.runInContext('travelPartnerChoice.tours = "klook"', context);
  const panel = context.renderTab("tours");
  const inputs = all(panel).filter(e => e.tag === "input");
  assert.equal(inputs.length, 1);
  assert.match(panel.textContent, /Where are you going\?/);
  assert.equal(all(panel).filter(e => e.attrs["data-choice"]).length, 0);
  const chips = all(panel).filter(e => e.className === "ts-tour-chip").map(e => e.textContent);
  assert.deepEqual(chips, ["Paris", "Barcelona", "Rome", "Amsterdam", "London", "Edinburgh", "Dublin", "New York"]);
  const links = all(panel).filter(e => e.tag === "a" && e.attrs["data-partner"]);
  assert.deepEqual(links.map(e => e.attrs["data-partner"]), ["tiqets", "klook"]);
  links.forEach(link => {
    assert.match(link.attrs.rel, /sponsored/);
    assert.match(link.attrs.rel, /noopener/);
    assert.equal(all(link).filter(e => e.className.split(/\s+/).includes("ts-ad")).length, 1);
  });
  assert.doesNotMatch(panel.textContent, /best price|cheapest/i);
  assert.doesNotMatch(panel.textContent, /Sample mock-up/);
  assert.doesNotMatch(panel.textContent, /£/);
});

test("a typed destination is carried into the Klook and Tiqets search links", () => {
  const context = renderer();
  const klook = context.api.travelPartnerUrl("klook", { destination: "Paris" });
  assert.equal(klook, "https://www.klook.com/en-GB/search/result/?q=Paris");
  assert.equal(context.api.travelPartnerUrl("klook", { destination: "" }), "https://www.klook.com/en-GB/");
  assert.equal(context.api.travelPartnerUrl("tiqets", { destination: "Paris" }), "https://www.tiqets.com/en/search?q=Paris");
  const wrapped = context.api.tpWrap("klook", klook);
  assert.equal(wrapped, "https://tp.media/r?campaign_id=137&marker=832656&p=4110&trs=628065&u=" + encodeURIComponent(klook));
});

test("no sample tour cards exist in the build, even with the old preview flag", () => {
  for (const location of [
    { hostname: "mintfind.co.uk", search: "?category=travel&preview-tours=1" },
    { hostname: "localhost", search: "?category=travel" },
    { hostname: "localhost", search: "?category=travel&preview-tours=1" }
  ]) {
    const context = renderer(location);
    vm.runInContext('travelValues.destination = "Paris"', context);
    const panel = context.renderTab("tours");
    assert.doesNotMatch(panel.textContent, /Sample mock-up/, location.hostname + location.search);
    assert.match(panel.textContent, /Prices shown by Tiqets in £\. Prices may change\./);
    assert.doesNotMatch(panel.textContent, /Activity prices are not available here yet/);
  }
});
