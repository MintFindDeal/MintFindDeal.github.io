#!/usr/bin/env node
/* Travel prices, MintFind picks and student offers. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
    removeAttribute(k) { delete this.attrs[k]; },
    replaceChild(next, old) {
      this.children.splice(this.children.indexOf(old), 1, next);
      return old;
    },
    addEventListener(k, f) {
      const prev = this.listeners[k];
      this.listeners[k] = prev ? function (...args) { prev.apply(this, args); f.apply(this, args); } : f;
    },
    set textContent(v) { this.ownText = String(v); this.children = []; },
    get textContent() { return this.ownText + this.children.map(c => typeof c === "string" ? c : c.textContent).join(""); }
  };
}
function all(el) {
  if (!el || typeof el === "string") return [];
  return [el, ...el.children.flatMap(all)];
}

const locked = /booking[.]com|trip[.]com/i;

function renderer() {
  const calls = [];
  const context = {
    document: { createElement: element, createElementNS: (_, tag) => element(tag), createTextNode: t => t },
    SVG: "http://www.w3.org/2000/svg",
    state: { category: "travel" },
    plural: n => n + (n === 1 ? " deal" : " deals"),
    go: patch => calls.push(patch),
    redrawTravel() {},
    travelEl: null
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



const snapshot = JSON.parse(read("assets/airalo-esim.json"));

test("Airalo snapshot records GBP and the checked date, with ordered country plans", () => {
  assert.equal(snapshot.currency, "GBP");
  assert.equal(snapshot.source, "https://www.airalo.com/products.xml?currency=GBP");
  assert.match(snapshot.checked, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(snapshot.feedPackageCount >= snapshot.countryPackageCount);
  assert.ok(Object.keys(snapshot.countries).length > 150);
  for (const [key, country] of Object.entries(snapshot.countries)) {
    assert.match(key, /^[a-z0-9-]+$/);
    assert.ok(country.name);
    assert.ok(country.plans.length >= 1 && country.plans.length <= 3, key);
    country.plans.forEach((p, i) => {
      assert.equal(typeof p[0], "string");
      assert.ok(Number.isInteger(p[1]) && p[1] > 0, key);
      assert.ok(Number.isInteger(p[2]) && p[2] > 0, key);
      assert.match(p[3], /^[A-Za-z0-9._+-]+$/);
      if (i) assert.ok(country.plans[i - 1][2] <= p[2], key);
    });
  }
});

function dayAfter(days) {
  return new Date(Date.parse(snapshot.checked + "T12:00:00Z") + days * 86400000).toISOString();
}
const settle = () => new Promise(resolve => setImmediate(resolve));

async function esimView(data, country, options = {}) {
  const { context } = renderer();
  const now = options.now || dayAfter(0);
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return Date.parse(now); }
  }
  context.Date = Clock;
  Object.assign(context, { URL, Intl, setTimeout, clearTimeout, AbortController });
  const calls = [];
  if (options.cache !== undefined) {
    context.window = { MINTFIND_CONFIG: { SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-test-key" } };
  }
  context.fetch = async (url, init) => {
    calls.push({ url, init });
    const value = String(url).includes("/rest/v1/airalo_prices") ? options.cache : data;
    if (value instanceof Error) throw value;
    if (value === null) return { ok: false, json: async () => null };
    return { ok: true, json: async () => String(url).includes("/rest/v1/airalo_prices") ? [{ data: value }] : value };
  };
  vm.runInContext('travelExtra="esims"; travelPartnerChoice.esims=' + JSON.stringify(options.partner || "airalo") +
    '; travelValues.country=' + JSON.stringify(country) + ';', context);
  const panel = context.renderTab("extras");
  for (let i = 0; i < 5; i++) await settle();
  return { context, panel, calls, plans: all(panel).filter(e => e.className === "ts-esim-plan") };
}

test("choosing a country shows its three Airalo plans with tracked, labelled links", async () => {
  const { panel, plans, context } = await esimView(snapshot, "Spain");
  assert.equal(plans.length, 3);
  plans.forEach((link, i) => {
    const p = snapshot.countries.spain.plans[i];
    checkLink(link);
    const url = new URL(link.attrs.href);
    assert.equal(url.origin + url.pathname, "https://tp.media/r");
    assert.equal(url.searchParams.get("campaign_id"), "541");
    assert.equal(url.searchParams.get("marker"), "832656");
    assert.equal(url.searchParams.get("p"), "8310");
    assert.equal(url.searchParams.get("trs"), "628065");
    assert.equal(url.searchParams.get("u"), "https://www.airalo.com/spain-esim/" + p[3] + "?currency=GBP");
    assert.ok(link.textContent.includes("£" + (p[2] / 100).toFixed(2)));
    assert.ok(link.textContent.includes(p[0]));
    assert.ok(link.textContent.includes(p[1] + " days"));
  });
  assert.ok(panel.textContent.includes("Prices from Airalo, checked " + vm.runInContext("airaloDate", context)(snapshot.checked)));
  assert.equal((await esimView(snapshot, "Puerto Rico")).plans.length, snapshot.countries["puerto-rico-us"].plans.length);
  assert.equal((await esimView(snapshot, "UK")).plans.length, snapshot.countries["united-kingdom"].plans.length);
  assert.equal((await esimView(snapshot, "Unknown country")).plans.length, 0);
  assert.equal((await esimView(snapshot, "")).plans.length, 0);
  const wrong = await esimView({ ...snapshot, currency: "USD" }, "Spain");
  assert.equal(wrong.plans.length, 0);
  assert.doesNotMatch(wrong.panel.textContent, /£/);
});

test("every available travel partner has its MintFind pick, without GetYourGuide", () => {
  const { context } = renderer();
  const seen = new Set();
  const views = [
    ["flights", null, null],
    ...["discovercars", "economybookings", "getrentacar"].map(p => ["car_hire", "car_hire", p]),
    ...["tiqets", "klook"].map(p => ["tours", "tours", p]),
    ...["yesim", "airalo"].map(p => ["extras", "esims", p]),
    ["extras", "extra", "transfers"], ["extras", "extra", "claims"]
  ];
  for (const [tab, group, partner] of views) {
    if (group === "extra") vm.runInContext("travelExtra=" + JSON.stringify(partner), context);
    else if (group) {
      vm.runInContext("travelPartnerChoice[" + JSON.stringify(group) + "]=" + JSON.stringify(partner), context);
      if (group === "esims") vm.runInContext('travelExtra="esims"', context);
    }
    const panel = context.renderTab(tab);
    const tips = all(panel).filter(e => e.className === "ts-pick-tip");
    if (tab === "tours") {
      assert.equal(tips.length, 2, tab + " " + partner);
      const keys = tips.map(t => Object.values(t.attrs).find(v => v === "tiqets" || v === "klook"));
      assert.deepEqual(keys, ["tiqets", "klook"]);
      tips.forEach(t => assert.match(t.textContent, /^MintFind pick: .{20,}/));
      seen.add("tiqets"); seen.add("klook");
      assert.doesNotMatch(panel.textContent + JSON.stringify(all(panel).map(e => e.attrs)), /getyourguide|internal note/i);
      continue;
    }
    assert.equal(tips.length, 1, tab + " " + partner);
    const search = all(panel).find(e => e.className === "ts-search");
    assert.equal(tips[0].attrs["data-mintfind-pick"], search.attrs["data-partner"]);
    assert.match(tips[0].textContent, /^MintFind pick: .{20,}/);
    seen.add(search.attrs["data-partner"]);
    assert.doesNotMatch(panel.textContent + JSON.stringify(all(panel).map(e => e.attrs)), /getyourguide|internal note/i);
  }
  assert.equal(seen.size, 10);
});

test("travel deals show only the two student offers, labelled, with no codes", () => {
  const { context } = renderer();
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : ["2027-01-01T12:00:00Z"])); }
  }
  context.Date = FixedDate;
  const strip = vm.runInContext("travelDeals()", context);
  const offers = all(strip).filter(e => e.className === "ts-deal");
  assert.equal(offers.length, 2);
  assert.match(offers[0].textContent, /25% off a student's first eSIM purchase, through Student Beans/);
  assert.match(offers[1].textContent, /18% off tours and activities, excluding Japan, for verified students, through Student Beans, until 31 May 2027/);
  assert.deepEqual(offers.map(o => all(o).find(e => e.tag === "a").attrs.href), [
    "https://yesim.app/student-discount/",
    "https://www.studentbeans.com/student-discount/uk/klook"
  ]);
  offers.forEach(o => {
    assert.equal(all(o).filter(e => e.className === "ts-ad" && e.textContent === "Ad").length, 1);
    const link = all(o).find(e => e.tag === "a");
    assert.equal(link.attrs.rel, "sponsored noopener");
  });
  assert.doesNotMatch(strip.textContent, /cheapest|best price|RRP|\bwas\b|£/i);

  class AfterEnd extends Date {
    constructor(...args) { super(...(args.length ? args : ["2027-06-01T12:00:00Z"])); }
  }
  context.Date = AfterEnd;
  const later = vm.runInContext("travelDeals()", context);
  assert.equal(all(later).filter(e => e.className === "ts-deal").length, 1);
});

function hidden(el) { return el.getAttribute("hidden") !== null; }

test("Airalo prices appear only when Airalo is selected", async () => {
  const yesim = await esimView(snapshot, "Spain", { partner: "yesim" });
  assert.equal(yesim.plans.length, 0);
  assert.doesNotMatch(yesim.panel.textContent, /£|Airalo plans for|Prices from Airalo/);
  const hint = all(yesim.panel).find(e => e.className.split(" ").includes("ts-esim-availability"));
  assert.ok(hint);
  assert.equal(hidden(hint), false);
  assert.equal(hint.textContent, "Choose Airalo to see its plans and prices for Spain.");
  const choice = all(yesim.panel).find(e => e.className === "ts-choice");
  assert.equal(choice.children[2], hint);

  const airalo = await esimView(snapshot, "Spain", { partner: "airalo" });
  assert.equal(airalo.plans.length, 3);
  const unknown = await esimView(snapshot, "Unknown country", { partner: "yesim" });
  assert.equal(hidden(all(unknown.panel).find(e => e.className.split(" ").includes("ts-esim-availability"))), true);
});

test("eSIM prices remain on day 3 and disappear after 3 days, including the snapshot fallback", async () => {
  const boundary = await esimView(snapshot, "Spain", { now: dayAfter(3) });
  assert.equal(boundary.plans.length, 3);
  for (const partner of ["airalo", "yesim"]) {
    const old = await esimView(snapshot, "Spain", { now: dayAfter(4), partner, cache: null });
    assert.equal(old.plans.length, 0);
    assert.doesNotMatch(old.panel.textContent, /£|Airalo plans for|Prices from Airalo|plans and prices|couldn't be loaded/);
    const search = all(old.panel).find(e => e.className === "ts-search");
    assert.equal(search.attrs["data-partner"], partner);
    for (const el of all(old.panel).filter(e => e.className === "ts-esim" || e.className.split(" ").includes("ts-esim-availability"))) {
      assert.equal(hidden(el), true);
    }
  }
  assert.equal((await esimView({ ...snapshot, checked: "2027-02-30" }, "Spain")).plans.length, 0);
});

test("the site reads the daily cache and falls back to the committed snapshot", async () => {
  const cached = structuredClone(snapshot);
  cached.checked = dayAfter(4).slice(0, 10);
  cached.countries.spain.plans[0][2] = 375;
  const live = await esimView(snapshot, "Spain", { now: dayAfter(4), cache: cached });
  assert.equal(live.plans.length, 3);
  assert.match(live.plans[0].textContent, /£3.75/);
  assert.equal(live.calls.length, 1);
  assert.match(live.calls[0].url, /\/rest\/v1\/airalo_prices\?id=eq\.1&select=data$/);
  assert.equal(live.calls[0].init.headers.apikey, "public-test-key");

  for (const cache of [null, new Error("offline"), { ...snapshot, currency: "USD" }]) {
    const fallback = await esimView(snapshot, "Spain", { cache });
    assert.equal(fallback.plans.length, 3);
    assert.equal(fallback.calls.length, 2);
    assert.match(fallback.calls[1].url, /^\/assets\/airalo-esim\.json/);
  }
  const staleCache = await esimView({ ...snapshot, checked: dayAfter(4).slice(0, 10) }, "Spain", {
    now: dayAfter(4), cache: snapshot
  });
  assert.equal(staleCache.plans.length, 3);
  assert.equal(staleCache.calls.length, 2);
});

test("MintFind picks sit below the search buttons and disclosure in every travel tab", () => {
  const { context } = renderer();
  const views = [
    ["flights", null, null],
    ...["discovercars", "economybookings", "getrentacar"].map(p => ["car_hire", "car_hire", p]),
    ["tours", null, null],
    ...["yesim", "airalo"].map(p => ["extras", "esims", p]),
    ["extras", "extra", "transfers"], ["extras", "extra", "claims"]
  ];
  for (const [tab, group, partner] of views) {
    if (group === "extra") vm.runInContext("travelExtra=" + JSON.stringify(partner), context);
    else if (group) {
      vm.runInContext("travelPartnerChoice[" + JSON.stringify(group) + "]=" + JSON.stringify(partner), context);
      if (group === "esims") vm.runInContext('travelExtra="esims"', context);
    }
    const els = all(context.renderTab(tab));
    const buttons = els.flatMap((e, i) => String(e.className).split(" ").includes("ts-search") ? [i] : []);
    const disclosures = els.flatMap((e, i) => e.className === "ts-partner" ? [i] : []);
    const tips = els.flatMap((e, i) => e.className === "ts-pick-tip" ? [i] : []);
    assert.ok(buttons.length && disclosures.length && tips.length, tab + " " + partner);
    for (const t of tips) {
      assert.ok(t > Math.max(...buttons), tab + " " + partner + ": pick after search");
      assert.ok(t > Math.max(...disclosures), tab + " " + partner + ": pick after disclosure");
    }
  }
});

test("empty flight dates show the UK placeholder", () => {
  const { context } = renderer();
  let panel = context.renderTab("flights");
  const date = all(panel).find(e => e.tag === "input" && e.attrs.type === "date");
  assert.ok(date);
  date.value = "";
  date.listeners.change();
  const shown = all(panel).filter(e => e.className === "ts-date-shown");
  assert.equal(shown[0].textContent, "dd/mm/yyyy");
  assert.equal(shown[0].attrs["data-empty"], "true");
  date.value = "2027-03-25";
  date.listeners.change();
  assert.equal(shown[0].textContent, "25/03/2027");
  assert.equal(shown[0].attrs["data-empty"], undefined);
});
