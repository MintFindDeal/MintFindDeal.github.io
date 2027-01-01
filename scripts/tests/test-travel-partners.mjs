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
const locked = /booking\.com|trip\.com|\bbooking-|\btrip-com/i;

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

test("every travel partner link has a visible Ad label and sponsored rel", () => {
  const { context } = renderer();
  const expected = {
    flights: ["kiwi"],
    car_hire: ["discovercars"],
    tours: ["tiqets", "klook"],
    extras: ["kiwitaxi"]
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
      if (tab === "tours") assert.deepEqual(choices, []);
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

test("Luggage & Travel Gear reuses travel deals and keeps the luggage filter", async () => {
  const { context } = renderer();
  const rows = [
    { id: 1, category: "travel", travel_subtype: "luggage" },
    { id: 2, category: "travel", subcategory: "Swimwear", travel_subtype: null },
    { id: 3, category: "travel", travel_type: "flight" }
  ];
  context.enc = encodeURIComponent;
  context.cleanTerm = t => t || "";
  context.SORTS = [[ "newest", "Newest", "id" ]];
  context.PAGE_SIZE = 24;
  context.AUDIENCE = [];
  context.UNDER = [];
  context.travelOf = d => d.travel_type ? d : null;
  context.fetchView = async () => rows;
  context.sectionOf = () => '';
  vm.runInContext(
    deals.slice(deals.indexOf("  function buildQuery("), deals.indexOf("  /* Every deal in the current view")) +
    deals.slice(deals.indexOf("  var TRAVEL_TYPES ="), deals.indexOf("  var optionCache =")) +
    "\nthis.filterApi = { buildQuery, fetchPage, quickCounts };", context);
  const api = context.filterApi;
  const state = { category: "luggage" };
  assert.match(api.buildQuery(state, 0).qs, /category=eq\.travel(&|$)/);
  assert.deepEqual([... (await api.fetchPage(state, 0)).rows].map(d => d.id), [1, 2]);
  assert.deepEqual([... (await api.fetchPage({ category: "luggage", travel: "luggage" }, 0)).rows].map(d => d.id), [1]);
  assert.equal(api.quickCounts(rows, state).travel.luggage, 1);
});

test("URL builders encode the typed search and handle empty fields", () => {
  const { context } = renderer();
  vm.runInContext("this.api = { travelPartnerUrl, tpWrap, kiwiPlace, countrySlug, travelSearchHref };", context);
  const api = context.api;
  const filled = { from: "Manchester", to: "Malaga", out: "2027-01-02", back: "2027-01-09", pickup: "Lake District", destination: "Lake District & York", country: "Czechia" };
  assert.equal(api.travelPartnerUrl("kiwi", filled), "https://www.kiwi.com/deep?from=MAN&to=AGP&departure=2027-01-02&return=2027-01-09");
  const kiwi = api.tpWrap("kiwi", api.travelPartnerUrl("kiwi", filled));
  assert.equal(kiwi, "https://c111.travelpayouts.com/click?shmarker=832656&promo_id=3791&source_type=customlink&type=click&custom_url=" + encodeURIComponent("https://www.kiwi.com/deep?from=MAN&to=AGP&departure=2027-01-02&return=2027-01-09") + "&trs=628065");
  assert.match(kiwi, /custom_url=https%3A%2F%2Fwww\.kiwi\.com%2Fdeep%3Ffrom%3DMAN/);
  assert.equal(api.travelPartnerUrl("kiwi", { from: "lhr", to: "anywhere", out: "2027-02-06", back: "" }), "https://www.kiwi.com/deep?from=LHR&to=anywhere&departure=2027-02-06");
  assert.equal(api.travelPartnerUrl("kiwi", { from: "", to: "Rome", out: "2027-02-06", back: "2027-02-13" }), "https://www.kiwi.com/en/");
  assert.equal(api.travelPartnerUrl("kiwi", { from: "Leeds", to: "Rome", out: "2027-02-13", back: "2027-02-06" }), "https://www.kiwi.com/deep?from=LBA&to=ROM&departure=2027-02-13");

  assert.equal(api.travelPartnerUrl("economybookings", filled), "https://www.economybookings.com/en?idpick=Lake%20District");
  assert.equal(api.travelPartnerUrl("economybookings", { pickup: "MAN" }), "https://www.economybookings.com/en?idpickval=man");
  assert.equal(api.travelPartnerUrl("economybookings", { pickup: "  " }), "https://www.economybookings.com/en");
  assert.equal(api.tpWrap("economybookings", api.travelPartnerUrl("economybookings", filled)), "https://tp.media/r?campaign_id=10&marker=832656&p=2018&trs=628065&u=https%3A%2F%2Fwww.economybookings.com%2Fen%3Fidpick%3DLake%2520District");

  assert.equal(api.travelPartnerUrl("tiqets", filled), "https://www.tiqets.com/en/search?q=Lake%20District%20%26%20York");
  assert.equal(api.travelPartnerUrl("tiqets", { destination: "" }), "https://www.tiqets.com/en/");

  assert.equal(api.travelPartnerUrl("yesim", filled), "https://yesim.app/country/czech-republic/");
  assert.equal(api.travelPartnerUrl("airalo", { country: "United Kingdom" }), "https://www.airalo.com/united-kingdom-esim");
  assert.equal(api.travelPartnerUrl("yesim", { country: "UK" }), "https://yesim.app/country/united-kingdom/");
  assert.equal(api.travelPartnerUrl("airalo", { country: "" }), "https://www.airalo.com/");
  assert.equal(api.travelPartnerUrl("yesim", { country: "São Paulo" }), "https://yesim.app/country/sao-paulo/");

  assert.equal(api.travelPartnerUrl("discovercars", filled), "https://www.discovercars.com/?a_aid=Mintfind");
  assert.equal(api.travelPartnerUrl("getrentacar", filled), "https://getrentacar.com/");
  assert.equal(api.travelPartnerUrl("klook", filled), "https://www.klook.com/en-GB/search/result/?q=Lake%20District%20%26%20York");
  assert.equal(api.travelPartnerUrl("klook", { destination: "" }), "https://www.klook.com/en-GB/");
  assert.equal(api.travelPartnerUrl("kiwitaxi", filled), "https://kiwitaxi.com/en");
  assert.equal(api.travelPartnerUrl("airhelp", filled), "https://www.airhelp.com/en/");
});

test("intro line no longer mentions stays", () => {
  assert.match(deals, /Book flights, car hire, trips and travel extras\./);
  assert.doesNotMatch(deals, /Flights, stays, car hire/);
});

test("Kiwi.com matches UK airports, popular destinations, metro codes and three-letter codes", () => {
  const { context } = renderer();
  vm.runInContext("this.place = kiwiPlace;", context);
  const expected = {
    London: "LON", "London Heathrow": "LHR", "London Gatwick": "LGW", "London Stansted": "STN",
    "London Luton": "LTN", "London City": "LCY", "London Southend": "SEN",
    Manchester: "MAN", Birmingham: "BHX", Edinburgh: "EDI", Glasgow: "GLA", Bristol: "BRS",
    Newcastle: "NCL", Leeds: "LBA", Liverpool: "LPL", "East Midlands": "EMA",
    Belfast: "BFS", "Belfast City": "BHD", Aberdeen: "ABZ", Inverness: "INV", Cardiff: "CWL",
    Southampton: "SOU", Exeter: "EXT", Newquay: "NQY", Bournemouth: "BOH", Norwich: "NWI",
    Jersey: "JER", Guernsey: "GCI", "Isle of Man": "IOM", Barra: "BRR", Kirkwall: "KOI",
    Malaga: "AGP", "Málaga": "AGP", Tenerife: "TCI", "Gran Canaria": "LPA", Menorca: "MAH",
    Lisbon: "LIS", Madeira: "FNC", Santorini: "JTR", Kos: "KGS", Rome: "ROM", Paris: "PAR",
    Antalya: "AYT", Paphos: "PFO", Malta: "MLA", Dubrovnik: "DBV", Amsterdam: "AMS",
    Berlin: "BER", Dublin: "DUB", Reykjavik: "REK", Warsaw: "WAW", Dubai: "DXB",
    "New York": "NYC", Orlando: "MCO", "Las Vegas": "LAS", Toronto: "YTO", Bangkok: "BKK",
    Bali: "DPS", Sydney: "SYD", "Cape Town": "CPT", Cancun: "CUN", Barbados: "BGI", Maldives: "MLE",
    "Edinburgh Airport": "EDI", Anywhere: "anywhere"
  };
  for (const [name, code] of Object.entries(expected)) assert.equal(context.place(name), code, name);
  assert.equal(context.place(" cdg "), "CDG");
  assert.equal(context.place("XYZ"), "XYZ");
  assert.equal(context.place("A made-up village"), "");
  assert.equal(context.place("Doncaster Sheffield"), "");
  assert.equal(context.place("constructor"), "");
  assert.equal(context.place(""), "");
});

test("flights show an inline note before searching when a place cannot be matched", () => {
  const { context } = renderer();
  const panel = context.renderTab("flights");
  const elements = all(panel);
  const inputs = elements.filter(e => e.tag === "input");
  const note = elements.find(e => e.attrs.id === "ts-flight-note");
  assert.ok(note);
  assert.equal(note.hidden, true);
  inputs[0].value = "London"; inputs[0].listeners.input();
  inputs[1].value = "Unknown village"; inputs[1].listeners.input();
  assert.equal(note.hidden, false);
  assert.equal(note.textContent, "We couldn't match that place, so this will open Kiwi.com for you to finish the search.");
  vm.runInContext("this.api = { travelPartnerUrl };", context);
  assert.equal(context.api.travelPartnerUrl("kiwi"), "https://www.kiwi.com/en/");
  inputs[1].value = "Paris"; inputs[1].listeners.input();
  assert.equal(note.hidden, true);
  assert.match(context.api.travelPartnerUrl("kiwi"), /from=LON&to=PAR/);
});

test("every travel tab shows only fields that carry through to the selected partner", () => {
  const { context } = renderer();
  const cases = [
    ["flights", null, null, 4],
    ["car_hire", null, null, 1],
    ["car_hire", "car_hire", "economybookings", 1],
    ["car_hire", "car_hire", "discovercars", 1],
    ["car_hire", "car_hire", "getrentacar", 0],
    ["tours", null, null, 1],
    ["tours", "tours", "klook", 1],
    ["extras", "extra", "transfers", 0],
    ["extras", "extra", "esims", 1],
    ["extras", "esims", "airalo", 1],
    ["extras", "extra", "claims", 0]
  ];
  for (const [tab, group, choice, count] of cases) {
    if (group === "extra") vm.runInContext("travelExtra = " + JSON.stringify(choice), context);
    else if (group) vm.runInContext("travelPartnerChoice[" + JSON.stringify(group) + "] = " + JSON.stringify(choice), context);
    const panel = context.renderTab(tab);
    const inputs = all(panel).filter(e => e.tag === "input");
    assert.equal(inputs.length, count, tab + " " + (choice || ""));
    const links = all(panel).filter(e => e.tag === "a");
    assert.equal(links.length, tab === "tours" ? 2 : 1);
    links.forEach(checkLink);
    if (tab === "car_hire") assert.equal(inputs.filter(e => e.attrs.type === "date").length, 0);
    if (choice === "discovercars") {
      assert.equal(links[0].attrs.href, "https://www.discovercars.com/?a_aid=Mintfind");
      assert.match(panel.textContent, /Opens DiscoverCars\. Search there\./);
    }
  }
});

const dcFixture = JSON.parse(read("scripts/tests/fixtures/discovercars-destinations.json"));
const dcFallback = "https://www.discovercars.com/?a_aid=Mintfind";
function dcRenderer() {
  const { context } = renderer();
  vm.runInContext("this.api = { DISCOVERCARS_DESTINATIONS, discoverCarsMatch, discoverCarsSuggestions, travelPartnerUrl, tpWrap, travelValues, travelSearchHref };", context);
  return context;
}

test("DiscoverCars is the first and preselected Car Hire partner", () => {
  const context = dcRenderer();
  const panel = context.renderTab("car_hire");
  const choices = all(panel).filter(e => e.attrs["data-choice"]);
  assert.deepEqual(choices.map(e => e.attrs["data-choice"]), ["discovercars", "economybookings", "getrentacar"]);
  assert.deepEqual(choices.filter(e => e.attrs["aria-checked"] === "true").map(e => e.attrs["data-choice"]), ["discovercars"]);
});

test("all 65 DiscoverCars destinations use the exact supplied URLs and match names and airport codes", () => {
  const { api } = dcRenderer();
  assert.equal(dcFixture.length, 65);
  assert.deepEqual(Array.from(api.DISCOVERCARS_DESTINATIONS, d => d.url), dcFixture.map(d => d.url));
  const seen = new Map();
  dcFixture.forEach((d, i) => {
    const wired = api.DISCOVERCARS_DESTINATIONS[i];
    const name = d.title.replace(/^Car Hire (in|at) /, "");
    assert.equal(wired.name, name);
    for (const value of [name, name.toUpperCase(), ...wired.aliases, ...(wired.code ? [wired.code, wired.code.toLowerCase()] : [])]) {
      assert.equal(api.travelPartnerUrl("discovercars", { pickup: value }), d.url, value);
    }
    for (const term of wired.terms) {
      if (seen.has(term)) assert.equal(seen.get(term), d.url, "ambiguous alias: " + term);
      seen.set(term, d.url);
    }
    if (d.title.startsWith("Car Hire at ")) assert.equal(wired.code, d.path.split("/").pop().toUpperCase());
    assert.ok(api.discoverCarsSuggestions(name).some(x => x.url === d.url), name);
  });
  const cases = {
    "  MÁLAGA  ": "spain/malaga", "Malaga, Spain": "spain/malaga", AGP: "spain/malaga/agp",
    Mallorca: "spain-balearic-islands/mallorca", Majorca: "spain-balearic-islands/mallorca",
    Zante: "greece/zakynthos", Schiphol: "netherlands/amsterdam/ams",
    "Tenerife South": "spain-canary-islands/tenerife/tfs", TFN: "spain-canary-islands/tenerife/tfn"
  };
  for (const [value, path] of Object.entries(cases)) {
    assert.equal(api.travelPartnerUrl("discovercars", { pickup: value }), dcFixture.find(d => d.path === path).url, value);
  }
});

test("unmatched DiscoverCars places fall back to its affiliate homepage", () => {
  const { api } = dcRenderer();
  for (const pickup of ["", "   ", undefined, null, "Little Somewhere", "XYZ", "Mal", "Marbella", "constructor", "__proto__", "https://example.com/"]) {
    assert.equal(api.travelPartnerUrl("discovercars", { pickup }), dcFallback, String(pickup));
  }
});

test("DiscoverCars suggestions, selection and fallback note update the labelled search link", () => {
  const context = dcRenderer();
  const panel = context.renderTab("car_hire");
  const find = (p, fn) => all(p).find(fn);
  const input = find(panel, e => e.tag === "input");
  const list = find(panel, e => e.attrs.id === "ts-suggest-pickup");
  const note = find(panel, e => e.attrs.id === "ts-note-discovercars");
  const link = find(panel, e => e.tag === "a");
  context.travelEl = { querySelectorAll: selector => selector === "a.ts-search[data-partner]" ? [link] : all(panel).filter(e => e.className === "ts-hint") };
  const type = value => { input.value = value; input.listeners.input(); };
  assert.equal(input.attrs.role, "combobox");
  assert.equal(input.attrs["aria-controls"], list.attrs.id);
  assert.equal(note.hidden, true);

  type("Malaga");
  assert.equal(list.hidden, false);
  assert.equal(input.attrs["aria-expanded"], "true");
  assert.deepEqual(list.children.map(o => o.children[0].textContent), ["Malaga, Spain", "Malaga Airport, Spain"]);
  assert.equal(link.attrs.href, dcFixture[0].url);
  assert.equal(note.hidden, true);
  checkLink(link);

  const event = key => ({ key, preventDefault() {} });
  input.listeners.keydown(event("ArrowDown"));
  input.listeners.keydown(event("ArrowDown"));
  assert.equal(input.attrs["aria-activedescendant"], list.children[1].attrs.id);
  input.listeners.keydown(event("Enter"));
  assert.equal(input.value, "Malaga Airport");
  assert.equal(link.attrs.href, dcFixture[1].url);
  assert.equal(list.hidden, true);

  type("Little Somewhere");
  assert.equal(list.hidden, true);
  assert.equal(note.hidden, false);
  assert.equal(note.textContent, "We couldn't match that place, so this will open DiscoverCars for you to choose it.");
  assert.equal(link.attrs.href, dcFallback);
  checkLink(link);
  assert.match(panel.textContent, /MintFind may earn a commission/);

  const redrawn = context.renderTab("car_hire");
  assert.equal(find(redrawn, e => e.attrs.id === "ts-note-discovercars").hidden, false);

  type("cdg");
  assert.equal(note.hidden, true);
  list.children[0].listeners.click();
  assert.equal(input.value, "Paris Charles de Gaulle Airport");
  assert.equal(link.attrs.href, dcFixture.find(d => d.path === "france/paris/cdg").url);

  type("Paris");
  input.listeners.keydown(event("Escape"));
  assert.equal(list.hidden, true);
  assert.equal(input.attrs["aria-expanded"], "false");
  type("");
  assert.equal(note.hidden, true);
  assert.equal(link.attrs.href, dcFallback);
  assert.equal(all(panel).filter(e => e.tag === "input" && e.attrs.type === "date").length, 0);
  assert.match(panel.textContent, /Opens DiscoverCars\. Search there\./);
});

test("every DiscoverCars URL keeps a_aid=Mintfind", () => {
  const { api } = dcRenderer();
  const urls = [];
  function files(dir = "") {
    for (const name of readdirSync(join(root, dir))) {
      if ([".git", "node_modules", "scripts"].includes(name)) continue;
      const rel = join(dir, name);
      if (statSync(join(root, rel)).isDirectory()) files(rel);
      else if (/\.(html|js|mjs|json|xml|webmanifest)$/.test(name)) {
        const content = read(rel).replace(/&amp;/g, "&");
        urls.push(...(content.match(/(?:https?:)?\/\/(?:[a-z0-9-]+\.)*discovercars\.com[^\s"'<>\\]*/gi) || []));
      }
    }
  }
  files();
  assert.ok(urls.length >= 66);
  for (const d of api.DISCOVERCARS_DESTINATIONS) urls.push(api.tpWrap("discovercars", api.travelPartnerUrl("discovercars", { pickup: d.name })));
  urls.push(api.tpWrap("discovercars", api.travelPartnerUrl("discovercars", { pickup: "Unknown place" })));
  for (const href of urls) {
    const url = new URL(href.startsWith("//") ? "https:" + href : href);
    assert.equal(url.protocol, "https:", href);
    assert.deepEqual(url.searchParams.getAll("a_aid"), ["Mintfind"], href);
  }
});

function wordingView(tab, partner, extra) {
  const { context } = renderer();
  vm.runInContext("this.api = { travelValues, travelPartnerUrl, travelHelperText, TRAVEL_PARTNER_NAMES };", context);
  if (tab === "car_hire") vm.runInContext("travelPartnerChoice.car_hire = " + JSON.stringify(partner), context);
  if (tab === "tours") vm.runInContext("travelPartnerChoice.tours = " + JSON.stringify(partner), context);
  if (partner === "yesim" || partner === "airalo") vm.runInContext("travelPartnerChoice.esims = " + JSON.stringify(partner), context);
  if (extra) vm.runInContext("travelExtra = " + JSON.stringify(extra), context);
  const panel = context.renderTab(tab);
  const elements = all(panel);
  const link = tab === "tours" ? elements.find(e => e.tag === "a" && e.attrs["data-partner"] === partner) : elements.find(e => e.tag === "a");
  const helper = tab === "tours" ? elements.find(e => e.className === "ts-hint" && e.attrs["data-helper"] === partner) : elements.find(e => e.className === "ts-hint");
  context.travelEl = {
    querySelectorAll(selector) {
      if (selector === "a.ts-search[data-partner]") return link ? [link] : [];
      if (selector === ".ts-hint[data-helper]") return helper ? [helper] : [];
      return [];
    }
  };
  const set = values => {
    Object.assign(context.api.travelValues, values);
    vm.runInContext("travelRefreshLinks()", context);
    for (const el of elements.filter(e => e.tag === "input")) {
      const label = elements.find(e => e.tag === "label" && e.attrs.for === el.attrs.id);
      const text = label ? label.textContent : "";
      const key = {
        "Where from?": "from", "Pick-up location": "pickup", "Which country are you visiting?": "country",
        "Out": "out", "Back": "back", "Where are you going?": tab === "flights" ? "to" : "destination"
      }[text];
      if (key) {
        el.value = context.api.travelValues[key];
        el.listeners.input();
      }
    }
  };
  return { context, panel, elements, link, helper, set, api: context.api };
}
const wordingViews = [
  ["flights", "kiwi"],
  ["car_hire", "discovercars"], ["car_hire", "economybookings"], ["car_hire", "getrentacar"],
  ["tours", "tiqets"], ["tours", "klook"],
  ["extras", "kiwitaxi", "transfers"], ["extras", "yesim", "esims"], ["extras", "airalo", "esims"],
  ["extras", "airhelp", "claims"]
];

test("every partner helper describes only what its current URL opens", () => {
  const expected = {
    kiwi: "Opens Kiwi.com with your airports and dates filled in.",
    discovercars: "Opens DiscoverCars car hire for Malaga Airport. Choose your dates there.",
    economybookings: "Opens Economybookings car hire for AGP. Choose your dates there.",
    getrentacar: "Opens GetRentacar. Search there.",
    tiqets: "Opens Tiqets search results for Rome.",
    klook: "Opens Klook search results for Rome.",
    kiwitaxi: "Opens Kiwitaxi. Search there.",
    yesim: "Opens Yesim's eSIMs for United Kingdom.",
    airalo: "Opens Airalo's eSIMs for United Kingdom.",
    airhelp: "Opens AirHelp. Search there."
  };
  const plain = { getrentacar: 1, kiwitaxi: 1, airhelp: 1 };
  for (const [tab, partner, extra] of wordingViews) {
    const view = wordingView(tab, partner, extra);
    const { api, helper, link, panel } = view;
    assert.ok(helper, partner);
    assert.equal(link.attrs["aria-describedby"], helper.attrs.id);
    const name = api.TRAVEL_PARTNER_NAMES[partner];
    const empty = partner === "kiwi" ? "Opens Kiwi.com without your search details. Search there." : "Opens " + name + ". Search there.";
    assert.equal(helper.textContent, empty, partner + " initially empty");
    view.set({ from: "London", to: "Malaga", out: "2027-01-02", back: "2027-01-09", pickup: "agp", destination: " Rome ", country: "Scotland" });
    assert.equal(helper.textContent, expected[partner], partner);
    checkLink(link);
    assert.match(panel.textContent, /MintFind may earn a commission/);
    view.set({ from: "", to: "", pickup: "Little Somewhere", destination: "", country: "123" });
    if (partner === "discovercars") {
      const note = view.elements.find(e => e.attrs.id === "ts-note-discovercars");
      assert.equal(note.hidden, false);
      assert.equal(note.textContent, "We couldn't match that place, so this will open DiscoverCars for you to choose it.");
      assert.equal(link.attrs.href, dcFallback);
    }
    if (partner !== "economybookings" && !plain[partner]) assert.equal(helper.textContent, empty, partner + " fallback");
  }
  const dc = wordingView("car_hire", "discovercars");
  dc.set({ pickup: "Zante" });
  assert.equal(dc.helper.textContent, "Opens DiscoverCars car hire for Zakynthos. Choose your dates there.");
  all(dc.panel).find(e => e.className === "ts-suggestion").listeners.click();
  assert.equal(dc.helper.textContent, "Opens DiscoverCars car hire for Zakynthos. Choose your dates there.");

  const k = wordingView("flights", "kiwi");
  k.set({ from: "London", to: "Malaga", out: "2027-01-02", back: "" });
  assert.equal(k.helper.textContent, "Opens Kiwi.com with your airports and departure date filled in. Shows one-way flights.");
  k.set({ back: "2027-01-01" });
  assert.equal(k.helper.textContent, "Opens Kiwi.com with your airports and departure date filled in. Shows one-way flights.");
  k.set({ out: "", back: "2027-01-09" });
  assert.equal(k.helper.textContent, "Opens Kiwi.com with your airports filled in. Check the dates there.");
  k.set({ to: "Anywhere", out: "2027-01-02", back: "2027-01-09" });
  assert.equal(k.helper.textContent, "Opens Kiwi.com with your departure place and dates filled in, showing flights to anywhere.");
  k.set({ to: "Unknown village" });
  assert.equal(k.helper.textContent, "Opens Kiwi.com without your search details. Search there.");
});

test("no travel helper claims anything is filled in except for verified Kiwi.com searches", () => {
  const travel = section("  var travelTab = ", "  var travelCounts = null;");
  for (const line of travel.split("\n")) {
    if (/filled[\s-]*in|pre-?filled/i.test(line)) {
      assert.match(line, /Opens Kiwi\.com with your /, line);
    }
  }
  const states = [
    {},
    { from: "London", to: "Malaga", out: "2027-01-02", back: "2027-01-09", pickup: "Malaga", destination: "Rome", country: "Spain" },
    { from: "London", to: "Anywhere", out: "", back: "2027-01-09", pickup: "Unknown village", destination: "", country: "" },
    { from: "Unknown village", to: "Malaga", out: "2027-01-09", back: "2027-01-02", pickup: "AGP" }
  ];
  for (const [tab, partner, extra] of wordingViews) {
    const view = wordingView(tab, partner, extra);
    const helpers = view.elements.filter(e => ["ts-hint", "ts-note", "ts-lead", "ts-status", "ts-partner"].includes(e.className));
    for (const state of states) {
      view.set(state);
      for (const el of helpers.filter(e => !e.hidden)) {
        if (/filled[\s-]*in|pre-?filled/i.test(el.textContent)) {
          assert.equal(partner, "kiwi", partner + ": " + el.textContent);
          assert.match(view.api.travelPartnerUrl(partner), /^https:\/\/www\.kiwi\.com\/deep\?from=/);
        }
      }
    }
  }
  const { context } = renderer();
  assert.equal(all(context.renderTab("luggage")).filter(e => /filled in/i.test(e.textContent)).length, 0);
});

test("flight modes default to flights only, with no switch or hotel fields in the DOM", () => {
  const { context } = renderer();
  vm.runInContext("this.modes = TRAVEL_MODES;", context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.modes)), {
    flights: { enabled: true, partners: ["kiwi"] },
    hotels: { enabled: false, partners: [] },
    package: { enabled: false, partners: [] }
  });
  vm.runInContext("travelMode = 'hotels';", context);
  const panel = context.renderTab("flights");
  const elements = all(panel);
  assert.equal(elements.filter(e => e.attrs["data-mode"] || e.attrs["data-guests"]).length, 0);
  assert.deepEqual(elements.filter(e => e.tag === "label").map(e => e.textContent), ["Where from?", "Where are you going?", "Out", "Back"]);
  assert.doesNotMatch(panel.textContent, /Hotels|Flight \+ Hotel|Check-in|Check-out|Guests|coming soon/i);
  assert.deepEqual(elements.filter(e => e.tag === "a").map(e => e.attrs["data-partner"]), ["kiwi"]);
  assert.equal(panel.className, "ts");
});

test("enabled flight modes render only configured options and hotel modes have no live links", () => {
  const labels = panel => all(panel).filter(e => e.tag === "label").map(e => e.textContent);
  const { context } = renderer();
  vm.runInContext("TRAVEL_MODES.hotels.enabled = true; TRAVEL_MODES.package.enabled = true;", context);
  let panel = context.renderTab("flights");
  assert.deepEqual(all(panel).filter(e => e.attrs["data-mode"]).map(e => e.textContent), ["Flights", "Hotels", "Flight + Hotel"]);
  assert.equal(all(panel).find(e => e.attrs["data-mode"] === "flights").attrs["aria-checked"], "true");

  all(panel).find(e => e.attrs["data-mode"] === "hotels").listeners.click();
  panel = context.renderTab("flights");
  assert.deepEqual(labels(panel), ["Where are you going?", "Check-in", "Check-out"]);
  assert.deepEqual(all(panel).filter(e => e.tag === "input").map(e => e.attrs.type), ["text", "date", "date"]);
  const elements = all(panel);
  const count = elements.find(e => e.className === "ts-guests-count");
  const minus = elements.find(e => e.attrs.id === "ts-guests-minus");
  const plus = elements.find(e => e.attrs.id === "ts-guests-plus");
  assert.equal(count.textContent, "2 adults");
  plus.listeners.click();
  assert.equal(count.textContent, "3 adults");
  minus.listeners.click(); minus.listeners.click(); minus.listeners.click();
  assert.equal(count.textContent, "1 adult");
  assert.equal(all(panel).filter(e => e.tag === "a" || "href" in e.attrs || e.attrs["data-partner"]).length, 0);
  assert.doesNotMatch(panel.textContent, /MintFind may earn a commission/);

  elements.find(e => e.attrs["data-mode"] === "package").listeners.click();
  panel = context.renderTab("flights");
  assert.deepEqual(labels(panel), ["From", "To", "Out", "Back"]);
  assert.equal(all(panel).find(e => e.className === "ts-guests-count").textContent, "2 adults");
  assert.equal(all(panel).filter(e => e.tag === "a" || "href" in e.attrs || e.attrs["data-partner"]).length, 0);

  vm.runInContext("TRAVEL_MODES.hotels.enabled = false;", context);
  panel = context.renderTab("flights");
  assert.deepEqual(all(panel).filter(e => e.attrs["data-mode"]).map(e => e.attrs["data-mode"]), ["flights", "package"]);

  vm.runInContext("TRAVEL_MODES.flights.enabled = false; TRAVEL_MODES.package.enabled = false; TRAVEL_MODES.hotels.enabled = true;", context);
  panel = context.renderTab("flights");
  assert.equal(all(panel).filter(e => e.attrs["data-mode"]).length, 0);
  assert.deepEqual(labels(panel), ["Where are you going?", "Check-in", "Check-out"]);
  assert.equal(all(panel).filter(e => e.tag === "a").length, 0);

  vm.runInContext("TRAVEL_MODES.hotels.enabled = false;", context);
  panel = context.renderTab("flights");
  assert.equal(all(panel).filter(e => e.tag === "a" || e.tag === "input" || e.attrs["data-mode"]).length, 0);
});

test("mode preview flag works only on a local copy and only when explicitly requested", () => {
  const cases = [
    ["mintfind.co.uk", "?category=travel", false],
    ["mintfind.co.uk", "?category=travel&preview-modes=1", false],
    ["localhost", "?category=travel", false],
    ["localhost", "?preview-modes=0", false],
    ["localhost", "?preview-modes=10", false],
    ["localhost", "?category=travel&preview-modes=1", true],
    ["127.0.0.1", "?preview-modes=1", true]
  ];
  for (const [hostname, search, expected] of cases) {
    const { context } = renderer();
    context.window = { location: { hostname, search } };
    const panel = context.renderTab("flights");
    assert.equal(all(panel).some(e => e.attrs["data-mode"]), expected, hostname + search);
    assert.equal(vm.runInContext("TRAVEL_MODES.hotels.enabled", context), false);
  }
});


test("Travelpayouts wrapper encodes destination URLs and supports newly configured partners", () => {
  const { context } = renderer();
  vm.runInContext("this.api = { tpWrap, TP_PARTNERS };", context);
  const destination = "https://example.com/search?q=São Paulo & Rio+?#fragment=1/2";
  const wrapped = context.api.tpWrap("economybookings", destination);
  const url = new URL(wrapped);
  assert.deepEqual([...url.searchParams.keys()], ["campaign_id", "marker", "p", "trs", "u"]);
  assert.equal(url.searchParams.get("u"), destination);
  assert.equal(url.hash, "");
  assert.equal(wrapped, "https://tp.media/r?campaign_id=10&marker=832656&p=2018&trs=628065&u=" + encodeURIComponent(destination));

  context.api.TP_PARTNERS.future = { p: "123", campaign_id: "456" };
  assert.equal(context.api.tpWrap("future", destination), "https://tp.media/r?campaign_id=456&marker=832656&p=123&trs=628065&u=" + encodeURIComponent(destination));
  assert.equal(context.api.tpWrap("constructor", destination), destination);
});

test("every travel partner renders its exact tracked, Kiwi.com or direct URL, filled and empty", () => {
  const cases = [
    ["economybookings", "car_hire", null, "10", "2018", "https://www.economybookings.com/en?idpick=Lake%20District", "https://www.economybookings.com/en"],
    ["getrentacar", "car_hire", null, "222", "5996", "https://getrentacar.com/", "https://getrentacar.com/"],
    ["tiqets", "tours", null, "89", "2074", "https://www.tiqets.com/en/search?q=York%20%26%20Bath", "https://www.tiqets.com/en/"],
    ["klook", "tours", null, "137", "4110", "https://www.klook.com/en-GB/search/result/?q=York%20%26%20Bath", "https://www.klook.com/en-GB/"],
    ["kiwitaxi", "extras", "transfers", "1", "647", "https://kiwitaxi.com/en", "https://kiwitaxi.com/en"],
    ["airhelp", "extras", "claims", "120", "9139", "https://www.airhelp.com/en/", "https://www.airhelp.com/en/"],
    ["yesim", "extras", "esims", "224", "5998", "https://yesim.app/country/czech-republic/", "https://yesim.app/"],
    ["airalo", "extras", "esims", "541", "8310", "https://www.airalo.com/czech-republic-esim", "https://www.airalo.com/"]
  ];
  const filled = { from: "Manchester", to: "Malaga", out: "2027-01-02", back: "2027-01-09", pickup: "Lake District", destination: "York & Bath", country: "Czechia" };
  const empty = { from: "", to: "", out: "2027-01-02", back: "2027-01-09", pickup: "", destination: "", country: "" };
  const tracked = (c, p, u) => "https://tp.media/r?campaign_id=" + c + "&marker=832656&p=" + p + "&trs=628065&u=" + encodeURIComponent(u);

  for (const [partner, tab, extra, c, p, fullUrl, plainUrl] of cases) {
    const view = wordingView(tab, partner, extra);
    const actualEmpty = empty;
    assert.equal(view.link.attrs.href, tracked(c, p, plainUrl), partner + " initial");
    view.set(filled);
    assert.equal(view.link.attrs.href, tracked(c, p, fullUrl), partner + " filled");
    checkLink(view.link);
    view.set(actualEmpty);
    assert.equal(view.link.attrs.href, tracked(c, p, plainUrl), partner + " cleared");
  }

  const economy = wordingView("car_hire", "economybookings");
  economy.set({ pickup: "MAN" });
  assert.equal(economy.link.attrs.href, "https://tp.media/r?campaign_id=10&marker=832656&p=2018&trs=628065&u=https%3A%2F%2Fwww.economybookings.com%2Fen%3Fidpickval%3Dman");
  economy.set({ pickup: "Lake District" });
  assert.equal(economy.link.attrs.href, "https://tp.media/r?campaign_id=10&marker=832656&p=2018&trs=628065&u=https%3A%2F%2Fwww.economybookings.com%2Fen%3Fidpick%3DLake%2520District");

  const kiwi = wordingView("flights", "kiwi");
  kiwi.set(filled);
  assert.equal(kiwi.link.attrs.href, "https://c111.travelpayouts.com/click?shmarker=832656&promo_id=3791&source_type=customlink&type=click&custom_url=" + encodeURIComponent("https://www.kiwi.com/deep?from=MAN&to=AGP&departure=2027-01-02&return=2027-01-09") + "&trs=628065");

  const dc = wordingView("car_hire", "discovercars");
  dc.set({ pickup: "Malaga" });
  assert.equal(dc.link.attrs.href, "https://www.discovercars.com/uk/spain/malaga?a_aid=Mintfind&currency=gbp");
  dc.set({ pickup: "" });
  assert.equal(dc.link.attrs.href, "https://www.discovercars.com/?a_aid=Mintfind");
});

test("flight warnings share one note when places and dates cannot be used", () => {
  const view = wordingView("flights", "kiwi");
  const notes = () => view.elements.filter(e => e.className === "ts-note" && !e.hidden);
  view.set({ from: "Unknown village", to: "Another unknown", out: "2027-01-02", back: "2027-01-09" });
  assert.equal(notes().length, 1);
  assert.equal(notes()[0].textContent, "We couldn't match those places, so this will open Kiwi.com for you to finish the search.");
  view.set({ back: "2027-01-01" });
  assert.equal(notes().length, 1);
  assert.match(notes()[0].textContent, /those places.*return date is before your departure date/);
  view.set({ from: "London", to: "Paris", back: "2027-01-09" });
  assert.equal(notes().length, 0);
  const css = read("css/styles.css");
  for (const rule of css.matchAll(/([^{}]*(?:\.ts-panel|\.ts-form|\.ts-foot)[^{}]*)\{([^}]*)\}/g)) {
    assert.doesNotMatch(rule[2], /(?:^|[;\s])(?:min-height|height|max-height)\s*:/, rule[1].trim());
  }
  assert.match(css, /\.ts-foot\s*\{\s*margin-top:\s*0;/);
});

test("Kiwi.com uses the exact verified tracked link with the project ID last", () => {
  const view = wordingView("flights", "kiwi");
  view.set({ from: "MAN", to: "AGP", out: "2027-02-01", back: "2027-02-09" });
  const expected = "https://c111.travelpayouts.com/click?shmarker=832656&promo_id=3791&source_type=customlink&type=click&custom_url=https%3A%2F%2Fwww.kiwi.com%2Fdeep%3Ffrom%3DMAN%26to%3DAGP%26departure%3D2027-02-01%26return%3D2027-02-09&trs=628065";
  assert.equal(view.link.attrs.href, expected);
  checkLink(view.link);
});
