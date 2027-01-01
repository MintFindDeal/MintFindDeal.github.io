#!/usr/bin/env node
/* Travel place autocomplete: Travelpayouts places API, with the built-in list as fallback. */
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
    appendChild(c) { this.children.push(c); return c; },
    querySelectorAll() { return []; },
    removeAttribute(k) { delete this.attrs[k]; },
    replaceChild(next, old) { this.children.splice(this.children.indexOf(old), 1, next); return old; },
    addEventListener(k, f) {
      const prev = this.listeners[k];
      this.listeners[k] = prev ? function (...args) { prev.apply(this, args); f.apply(this, args); } : f;
    },
    contains(node) { return all(this).includes(node); },
    set textContent(v) { this.ownText = String(v); this.children = []; },
    get textContent() { return this.ownText + this.children.map(c => typeof c === "string" ? c : c.textContent).join(""); }
  };
}
function all(el) {
  if (!el || typeof el === "string") return [];
  return [el, ...el.children.flatMap(all)];
}

function harness(fetchImpl) {
  const timers = [];
  let nextId = 1;
  const context = {
    document: { createElement: element, createElementNS: (_, tag) => element(tag), createTextNode: t => t },
    SVG: "http://www.w3.org/2000/svg",
    state: { category: "travel" },
    plural: n => n + (n === 1 ? " deal" : " deals"),
    go() {},
    redrawTravel() {},
    travelEl: null,
    AbortController,
    fetch: fetchImpl,
    setTimeout(fn, ms) { const id = nextId++; timers.push({ id, fn, ms, due: ms }); return id; },
    clearTimeout(id) { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); }
  };
  vm.createContext(context);
  vm.runInContext(section("  function h(tag, attrs, kids)", "  var SVG =") +
    section("  var travelTab = ", "  var travelCounts = null;") +
    "\nthis.renderTab = function(tab){ if(tab) travelTab=tab; return travelPanel({travel:{luggage:4}}); };" +
    "\nthis.api = { travelValues, travelPartnerUrl, travelSearchHref, placesUrl, kiwiResolvedCode, kiwiUnresolved, travelResolvePending, travelPicked, travelAuto, discoverCarsUrl, economybookingsUrl, tiqetsUrl };", context);
  return {
    context,
    timers,
    flushTimers(ms) {
      const ready = timers.filter(t => t.ms <= ms);
      for (const t of ready) {
        const i = timers.indexOf(t);
        if (i >= 0) timers.splice(i, 1);
        t.fn();
      }
    },
    pendingDelays() { return timers.map(t => t.ms); }
  };
}

const places = {
  london: [{ type: "city", code: "LON", name: "London", country_name: "United Kingdom", main_airport_name: "Heathrow Airport" }],
  malaga: [{ type: "city", code: "AGP", name: "Malaga", country_name: "Spain", main_airport_name: "Malaga Airport" }, { type: "airport", code: "AGP", name: "Malaga Airport", country_name: "Spain", city_name: "Malaga" }],
  heathrow: [{ type: "airport", code: "LHR", name: "Heathrow Airport", country_name: "United Kingdom", city_name: "London", city_code: "LON" }],
  empty: []
};

function jsonResponse(data) {
  return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
}

function flush() { return new Promise(r => setImmediate(r)); }

test("places request sends only the typed term, locale and place types", () => {
  const h = harness(() => jsonResponse([]));
  const url = h.context.api.placesUrl("malag");
  assert.equal(url, "https://autocomplete.travelpayouts.com/places2?term=malag&locale=en&types[]=city&types[]=airport");
});

test("typing waits about 200ms, starts from 2 characters, and aborts the previous request", async () => {
  const calls = [];
  const h = harness((url, opts) => {
    calls.push({ url, signal: opts && opts.signal });
    return new Promise(() => {});
  });
  const panel = h.context.renderTab("flights");
  const input = all(panel).filter(e => e.tag === "input")[1];
  input.value = "m";
  input.listeners.input();
  assert.deepEqual(h.pendingDelays(), []);
  assert.equal(calls.length, 0);

  input.value = "ma";
  input.listeners.input();
  assert.deepEqual(h.pendingDelays(), [200]);
  assert.equal(calls.length, 0);
  h.flushTimers(200);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /term=ma&/);
  const first = calls[0].signal;
  assert.equal(first.aborted, false);

  input.value = "mal";
  input.listeners.input();
  assert.equal(first.aborted, true);
  h.flushTimers(200);
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /term=mal&/);
});

test("submit without a pick uses the top API result, and a city keeps its city code", async () => {
  const h = harness((url) => {
    const term = new URL(url).searchParams.get("term");
    if (term.toLowerCase() === "london") return jsonResponse(places.london);
    if (term.toLowerCase().startsWith("malag")) return jsonResponse(places.malaga);
    return jsonResponse([]);
  });
  h.context.api.travelValues.from = "London";
  h.context.api.travelValues.to = "malag";
  h.context.api.travelValues.out = "2027-01-02";
  h.context.api.travelValues.back = "2027-01-09";
  await h.context.api.travelResolvePending("kiwi");
  assert.equal(h.context.api.kiwiResolvedCode("from"), "LON");
  assert.equal(h.context.api.kiwiResolvedCode("to"), "AGP");
  const href = h.context.api.travelSearchHref("kiwi");
  assert.equal(href, "https://c111.travelpayouts.com/click?shmarker=832656&promo_id=3791&source_type=customlink&type=click&custom_url=" + encodeURIComponent("https://www.kiwi.com/deep?from=LON&to=AGP&departure=2027-01-02&return=2027-01-09") + "&trs=628065");
});

test("choosing an airport uses the airport code, while the city result uses the city code", async () => {
  const h = harness((url) => {
    const term = new URL(url).searchParams.get("term").toLowerCase();
    if (term.includes("heathrow")) return jsonResponse(places.heathrow);
    if (term.includes("london")) return jsonResponse(places.london);
    return jsonResponse(places.malaga);
  });
  const panel = h.context.renderTab("flights");
  const inputs = all(panel).filter(e => e.tag === "input" && e.attrs.role === "combobox");
  inputs[0].listeners.focus();
  inputs[0].value = "Heathrow";
  inputs[0].listeners.input();
  h.flushTimers(200);
  await flush(); await flush();
  const list = all(panel).find(e => e.attrs.id === "ts-suggest-from");
  assert.equal(list.hidden, false);
  assert.match(list.children[0].textContent, /Heathrow/);
  assert.match(list.children[0].textContent, /LHR/);
  list.children[0].listeners.click();
  assert.equal(h.context.api.kiwiResolvedCode("from"), "LHR");

  h.context.api.travelValues.to = "London";
  await h.context.api.travelResolvePending("kiwi");
  assert.equal(h.context.api.kiwiResolvedCode("to"), "LON");
});

test("API errors fall back to the built-in list, and unmatched shows only when both are empty", async () => {
  const h = harness(() => Promise.reject(new Error("offline")));
  h.context.api.travelValues.from = "London";
  h.context.api.travelValues.to = "Paris";
  await h.context.api.travelResolvePending("kiwi");
  assert.equal(h.context.api.kiwiResolvedCode("from"), "LON");
  assert.equal(h.context.api.kiwiResolvedCode("to"), "PAR");
  assert.equal(h.context.api.kiwiUnresolved("to"), false);

  h.context.api.travelValues.to = "barcelna";
  await h.context.api.travelResolvePending("kiwi");
  assert.equal(h.context.api.kiwiResolvedCode("to"), "BCN");

  h.context.api.travelValues.to = "Unknown village";
  await h.context.api.travelResolvePending("kiwi");
  assert.equal(h.context.api.kiwiResolvedCode("to"), "");
  assert.equal(h.context.api.kiwiUnresolved("to"), true);
  assert.equal(h.context.api.travelPartnerUrl("kiwi"), "https://www.kiwi.com/en/");
});

test("an empty API answer is unmatched only when the built-in list also fails", async () => {
  const h = harness(() => jsonResponse([]));
  h.context.api.travelValues.from = "London";
  h.context.api.travelValues.to = "Unknown village";
  await h.context.api.travelResolvePending("kiwi");
  assert.equal(h.context.api.kiwiUnresolved("from"), false);
  assert.equal(h.context.api.kiwiUnresolved("to"), true);

  h.context.api.travelValues.to = "Malaga";
  await h.context.api.travelResolvePending("kiwi");
  assert.equal(h.context.api.kiwiResolvedCode("to"), "AGP");
  assert.equal(h.context.api.kiwiUnresolved("to"), false);
});


const commaCases = [
  { name: "Flights From", tab: "flights", index: 0, key: "from", text: "London  , UK, England", prefix: "London" },
  { name: "Flights To", tab: "flights", index: 1, key: "to", text: "Malaga, Unlisted country", prefix: "Malaga" },
  { name: "DiscoverCars", tab: "car_hire", index: 0, key: "pickup", text: "Malaga, Unlisted country", prefix: "Malaga" },
  { name: "Economybookings", tab: "car_hire", partner: "economybookings", index: 0, key: "pickup", text: "Malaga, Unlisted country", prefix: "Malaga" },
  { name: "Tours", tab: "tours", index: 0, key: "destination", text: "Malaga, Unlisted country", prefix: "Malaga" }
];

for (const c of commaCases) {
  test(c.name + " retries unmatched comma text with the part before the first comma", async () => {
    const calls = [];
    const h = harness(url => {
      const term = new URL(url).searchParams.get("term");
      calls.push(term);
      return jsonResponse(places[term.toLowerCase()] && !term.includes(",") ? places[term.toLowerCase()] : []);
    });
    if (c.partner) {
      const initial = h.context.renderTab(c.tab);
      all(initial).find(e => e.attrs && e.attrs.id === "ts-pick-" + c.partner).listeners.click();
    }
    const panel = h.context.renderTab(c.tab);
    const inputs = all(panel).filter(e => e.tag === "input");
    const input = inputs[c.index];
    input.value = c.text;
    input.listeners.input();
    h.flushTimers(200);
    await flush();
    assert.deepEqual(calls, [c.text, c.prefix]);
    assert.equal(h.context.api.travelAuto[c.key].place.name, c.prefix);
    assert.equal(input.value, c.text);
    const list = all(panel).find(e => e.attrs && e.attrs.id === "ts-suggest-" + c.key);
    assert.equal(list.hidden, false);
    assert.match(list.textContent, new RegExp(c.prefix));
  });
}

test("submitting London, UK to Malaga, Spain resolves both before opening Kiwi", async () => {
  const calls = [];
  const h = harness(url => {
    const term = new URL(url).searchParams.get("term");
    calls.push(term);
    return jsonResponse(term === "London" ? places.london : term === "Malaga" ? places.malaga : []);
  });
  Object.assign(h.context.api.travelValues, { from: "London, UK", to: "Malaga, Spain", out: "2027-01-02", back: "2027-01-09" });
  await h.context.api.travelResolvePending("kiwi");
  assert.equal(h.context.api.kiwiResolvedCode("from"), "LON");
  assert.equal(h.context.api.kiwiResolvedCode("to"), "AGP");
  assert.deepEqual(calls.sort(), ["London", "London, UK", "Malaga", "Malaga, Spain"]);
});

test("comma retry is skipped when the API or built-in list already finds the full text", async () => {
  const calls = [];
  const h = harness(url => {
    const term = new URL(url).searchParams.get("term");
    calls.push(term);
    return jsonResponse(term === "Somewhere, UK" ? places.london : []);
  });
  h.context.api.travelValues.from = "Somewhere, UK";
  h.context.api.travelValues.to = "London (all airports),";
  await h.context.api.travelResolvePending("kiwi");

  const c = harness(url => {
    calls.push(new URL(url).searchParams.get("term"));
    return jsonResponse([]);
  });
  c.context.api.travelValues.pickup = "Malaga, Spain";
  await c.context.api.travelResolvePending("discovercars");
  assert.deepEqual(calls, ["Somewhere, UK", "London (all airports),", "Malaga, Spain"]);
  assert.equal(c.context.api.discoverCarsUrl(), "https://www.discovercars.com/uk/spain/malaga?a_aid=Mintfind&currency=gbp");
});

test("comma retry uses the built-in list offline and leaves unknown places unmatched", async () => {
  const h = harness(() => Promise.reject(new Error("offline")));
  Object.assign(h.context.api.travelValues, { from: "London, UK", to: "Malaga, Spain", pickup: "Lanzarote, Unlisted country" });
  await h.context.api.travelResolvePending("kiwi");
  await h.context.api.travelResolvePending("discovercars");
  assert.equal(h.context.api.kiwiResolvedCode("from"), "LON");
  assert.equal(h.context.api.kiwiResolvedCode("to"), "AGP");
  assert.match(h.context.api.discoverCarsUrl(), /lanzarote/);

  const calls = [];
  const u = harness(url => {
    calls.push(new URL(url).searchParams.get("term"));
    return jsonResponse([]);
  });
  Object.assign(u.context.api.travelValues, { from: "Unknown village, Somewhere", to: ", UK", pickup: "London, UK" });
  await u.context.api.travelResolvePending("kiwi");
  assert.deepEqual(calls, ["Unknown village, Somewhere", ", UK", "Unknown village"]);
  assert.equal(u.context.api.kiwiResolvedCode("from"), "");
  assert.equal(u.context.api.kiwiResolvedCode("to"), "");
});

test("comma retry also resolves pending car hire and tour searches", async () => {
  const h = harness(url => {
    const term = new URL(url).searchParams.get("term");
    return jsonResponse(term === "Malaga" ? places.malaga : []);
  });
  h.context.api.travelValues.pickup = "Malaga, Unlisted country";
  h.context.api.travelValues.destination = "Malaga, Unlisted country";
  await h.context.api.travelResolvePending("economybookings");
  await h.context.api.travelResolvePending("tiqets");
  assert.match(h.context.api.economybookingsUrl(), /idpick=Malaga/);
  assert.match(h.context.api.tiqetsUrl(), /q=Malaga/);
});

test("Tours & Trips suggestions are cities only, with no airports or airport codes", async () => {
  const h = harness(() => jsonResponse([
    { type: "city", code: "PAR", name: "Paris", country_name: "France" },
    { type: "airport", code: "CDG", name: "Charles de Gaulle Airport", country_name: "France", city_name: "Paris", city_code: "PAR" },
    { type: "airport", code: "ORY", name: "Paris Orly Airport", country_name: "France", city_name: "Paris", city_code: "PAR" },
    { type: "airport", code: "BVA", name: "Beauvais-Tille Airport", country_name: "France", city_name: "Paris", city_code: "PAR" }
  ]));
  const panel = h.context.renderTab("tours");
  const input = all(panel).filter(e => e.tag === "input")[0];
  input.value = "Par";
  input.listeners.input();
  h.flushTimers(200);
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  const suggestions = all(panel).filter(e => e.className === "ts-suggestion");
  const text = suggestions.map(e => e.textContent).join(" | ");
  assert.ok(suggestions.length >= 1, text);
  assert.match(text, /Paris/);
  assert.doesNotMatch(text, /Airport|CDG|ORY|BVA|\bPAR\b/);
  suggestions.forEach(e => {
    const detail = all(e).find(c => c.className === "ts-suggestion-detail");
    assert.equal(detail.textContent, "");
  });
});
