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
