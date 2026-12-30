#!/usr/bin/env node
/* Travel partner links: each one is a labelled affiliate link, and locked brands stay out. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const root = new URL("../../", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const deals = read("js/deals.js");

function section(start, end) {
  const a = deals.indexOf(start), b = deals.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return deals.slice(a, b);
}

function element(tag) {
  return {
    tag, attrs: {}, children: [], className: "", listeners: {}, ownText: "",
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(k, f) { this.listeners[k] = f; },
    set textContent(v) { this.ownText = String(v); this.children = []; },
    get textContent() { return this.ownText + this.children.map(c => typeof c === "string" ? c : c.textContent).join(""); }
  };
}
function all(el) {
  if (!el || typeof el === "string") return [];
  return [el, ...el.children.flatMap(all)];
}
const locked = /booking\.com|trip\.com|\bbooking-|\btrip-com/i;

function renderer() {
  const calls = [];
  const context = {
    document: { createElement: element, createElementNS: (_, tag) => element(tag), createTextNode: t => t },
    SVG: "http://www.w3.org/2000/svg",
    state: { category: "travel" },
    plural: n => n + (n === 1 ? " deal" : " deals"),
    go: patch => calls.push(patch),
    redrawTravel() {}
  };
  vm.createContext(context);
  vm.runInContext(section("  function h(tag, attrs, kids)", "  var SVG =") +
    section("  var travelTab = ", "  var travelCounts = null;") +
    "\nthis.renderTab = function(tab){ if(tab) travelTab=tab; return travelPanel({travel:{luggage:4}}); };" +
    "\nthis.tabs = TRAVEL_TABS.map(t => t[0]);", context);
  return { context, calls };
}

function checkLink(link) {
  const ads = all(link).filter(e => e.className.split(/\s+/).includes("ts-ad"));
  assert.equal(ads.length, 1, link.attrs["data-partner"]);
  assert.equal(ads[0].textContent, "Ad");
  const rel = (link.attrs.rel || "").split(/\s+/);
  assert.ok(rel.includes("sponsored"));
  assert.ok(rel.includes("noopener"));
  assert.equal(link.attrs.target, "_blank");
  assert.ok(link.attrs.href);
  assert.doesNotMatch(link.attrs.href + " " + link.textContent, locked);
}

test("every travel partner link has a visible Ad label and sponsored rel", () => {
  const { context } = renderer();
  const expected = {
    flights: ["kiwi"],
    car_hire: ["discovercars", "economybookings", "getrentacar"],
    tours: ["tiqets", "klook"],
    extras: ["kiwitaxi", "airhelp", "yesim", "airalo"],
    luggage: []
  };
  assert.deepEqual([...context.tabs], Object.keys(expected));
  for (const tab of context.tabs) {
    const panel = context.renderTab(tab);
    const links = all(panel).filter(e => e.tag === "a");
    assert.deepEqual(links.map(e => e.attrs["data-partner"]), expected[tab], tab);
    links.forEach(checkLink);
    assert.doesNotMatch(panel.textContent, locked);
    assert.doesNotMatch(panel.textContent, /£|\d+(?:\.\d+)?\s*%\s*(?:commission)/);
    if (links.length) assert.match(panel.textContent, /MintFind may earn a commission/);
    if (tab === "car_hire") assert.equal(links[0].attrs.href, "https://www.discovercars.com/?a_aid=Mintfind");
    if (tab === "luggage") assert.doesNotMatch(panel.textContent, /commission/);
  }
});

test("site pages add no Booking.com or Trip.com links, and homepage DiscoverCars stays labelled", () => {
  function files(dir = "", out = []) {
    for (const name of readdirSync(join(root, dir))) {
      if (["node_modules", ".git", "docs", "emails", "supabase", "scripts", "assets", "fonts"].includes(name)) continue;
      const rel = join(dir, name);
      if (statSync(join(root, rel)).isDirectory()) files(rel, out);
      else if (/\.(html|js)$/.test(name)) out.push(rel);
    }
    return out;
  }
  for (const p of files()) assert.doesNotMatch(read(p), /booking\.com|trip\.com/i, p);
  const home = read("index.html");
  const card = home.match(/<a class="partner-card-link"[^>]*>[\s\S]*?<\/a>/);
  assert.ok(card, "homepage DiscoverCars link");
  assert.match(card[0], /href="https:\/\/www\.discovercars\.com\/\?a_aid=Mintfind"/);
  assert.match(card[0], /class="ad-tag">Ad</);
  assert.match(card[0], /rel="[^"]*\bsponsored\b[^"]*"/);
  assert.match(card[0], /target="_blank"/);
});

test("Luggage still filters travel deals and can show all travel deals again", () => {
  const { context, calls } = renderer();
  let panel = context.renderTab("luggage");
  all(panel).find(e => e.tag === "button" && e.className === "ts-search").listeners.click();
  context.state = { category: "travel", travel: "luggage" };
  panel = context.renderTab("luggage");
  all(panel).find(e => e.tag === "button" && e.className === "ts-search").listeners.click();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ travel: "luggage" }, { travel: null }]);
});
