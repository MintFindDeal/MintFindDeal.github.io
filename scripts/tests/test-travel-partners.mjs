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
    value: "",
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "value") this.value = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    appendChild(c) { this.children.push(c); return c; },
    querySelectorAll() { return []; },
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
    car_hire: ["discovercars"],
    tours: ["tiqets"],
    extras: ["kiwitaxi"],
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
    if (tab !== "luggage") {
      const choices = all(panel).filter(e => e.attrs["data-choice"]).map(e => e.attrs["data-choice"]);
      if (tab === "car_hire") assert.deepEqual(choices, ["discovercars", "economybookings", "getrentacar"]);
      if (tab === "tours") assert.deepEqual(choices, ["tiqets", "klook"]);
    }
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

test("URL builders encode the typed search and handle empty fields", () => {
  const { context } = renderer();
  vm.runInContext("this.api = { travelPartnerUrl, tpWrap, kiwiPlace, countrySlug, travelSearchHref };", context);
  const api = context.api;
  const filled = { from: "Manchester", to: "Malaga", out: "2027-01-02", back: "2027-01-09", pickup: "Lake District", destination: "Lake District & York", country: "Czechia" };
  assert.equal(api.travelPartnerUrl("kiwi", filled), "https://www.kiwi.com/deep?from=MAN&to=AGP&departure=2027-01-02&return=2027-01-09");
  const kiwi = api.tpWrap("kiwi", api.travelPartnerUrl("kiwi", filled));
  assert.equal(kiwi, "https://c111.travelpayouts.com/click?shmarker=832656&promo_id=3791&source_type=customlink&type=click&custom_url=" + encodeURIComponent("https://www.kiwi.com/deep?from=MAN&to=AGP&departure=2027-01-02&return=2027-01-09"));
  assert.match(kiwi, /custom_url=https%3A%2F%2Fwww\.kiwi\.com%2Fdeep%3Ffrom%3DMAN/);
  assert.equal(api.travelPartnerUrl("kiwi", { from: "lhr", to: "anywhere", out: "2027-02-06", back: "" }), "https://www.kiwi.com/deep?from=LHR&to=anywhere&departure=2027-02-06");
  assert.equal(api.travelPartnerUrl("kiwi", { from: "", to: "Rome", out: "2027-02-06", back: "2027-02-13" }), "https://www.kiwi.com/en/");
  assert.equal(api.travelPartnerUrl("kiwi", { from: "Leeds", to: "Rome", out: "2027-02-13", back: "2027-02-06" }), "https://www.kiwi.com/deep?from=LBA&to=ROM&departure=2027-02-13");

  assert.equal(api.travelPartnerUrl("economybookings", filled), "https://www.economybookings.com/en?idpick=Lake%20District");
  assert.equal(api.travelPartnerUrl("economybookings", { pickup: "MAN" }), "https://www.economybookings.com/en?idpickval=man");
  assert.equal(api.travelPartnerUrl("economybookings", { pickup: "  " }), "https://www.economybookings.com/en");
  assert.equal(api.tpWrap("economybookings", api.travelPartnerUrl("economybookings", filled)), "https://www.economybookings.com/en?idpick=Lake%20District");

  assert.equal(api.travelPartnerUrl("tiqets", filled), "https://www.tiqets.com/en/search?q=Lake%20District%20%26%20York");
  assert.equal(api.travelPartnerUrl("tiqets", { destination: "" }), "https://www.tiqets.com/en/");

  assert.equal(api.travelPartnerUrl("yesim", filled), "https://yesim.app/country/czech-republic/");
  assert.equal(api.travelPartnerUrl("airalo", { country: "United Kingdom" }), "https://www.airalo.com/united-kingdom-esim");
  assert.equal(api.travelPartnerUrl("yesim", { country: "UK" }), "https://yesim.app/country/united-kingdom/");
  assert.equal(api.travelPartnerUrl("airalo", { country: "" }), "https://www.airalo.com/");
  assert.equal(api.travelPartnerUrl("yesim", { country: "São Paulo" }), "https://yesim.app/country/sao-paulo/");

  assert.equal(api.travelPartnerUrl("discovercars", filled), "https://www.discovercars.com/?a_aid=Mintfind");
  assert.equal(api.travelPartnerUrl("getrentacar", filled), "https://getrentacar.com/");
  assert.equal(api.travelPartnerUrl("klook", filled), "https://www.klook.com/en-GB/");
  assert.equal(api.travelPartnerUrl("kiwitaxi", filled), "https://kiwitaxi.com/en");
  assert.equal(api.travelPartnerUrl("airhelp", filled), "https://www.airhelp.com/en/");
});

test("intro line no longer mentions stays", () => {
  assert.match(deals, /Flights, car hire, trips, travel extras and luggage, all in one place\./);
  assert.doesNotMatch(deals, /Flights, stays, car hire/);
});
