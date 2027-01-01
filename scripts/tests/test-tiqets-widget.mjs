#!/usr/bin/env node
/* Tiqets Popular Tours widget: GBP URL and city-ID mapping. */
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
    appendChild(c) {
      if (c && typeof c === "object") {
        if (c.parentNode && c.parentNode !== this) {
          const i = c.parentNode.children.indexOf(c);
          if (i >= 0) c.parentNode.children.splice(i, 1);
        }
        c.parentNode = this;
      }
      this.children.push(c);
      return c;
    },
    removeChild(c) { this.children.splice(this.children.indexOf(c), 1); if (c && typeof c === "object") c.parentNode = null; return c; },
    get firstChild() { return this.children[0] || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    removeAttribute(k) { delete this.attrs[k]; },
    replaceChild(next, old) { this.children.splice(this.children.indexOf(old), 1, next); return old; },
    addEventListener(k, f) { this.listeners[k] = f; },
    set textContent(v) { this.ownText = String(v); this.children = []; },
    get textContent() { return this.ownText + this.children.map(c => typeof c === "string" ? c : c.textContent).join(""); }
  };
}
function all(el) {
  if (!el || typeof el === "string") return [];
  return [el, ...el.children.flatMap(all)];
}
function renderer() {
  const context = {
    document: { createElement: element, createElementNS: (_, tag) => element(tag), createTextNode: t => t },
    SVG: "http://www.w3.org/2000/svg",
    state: { category: "travel" },
    plural: n => n + " deals",
    go() {},
    redrawTravel() {},
    travelEl: null,
    window: { location: { hostname: "mintfind.co.uk", search: "?category=travel" } }
  };
  vm.createContext(context);
  vm.runInContext(section("  function h(tag, attrs, kids)", "  var SVG =") +
    section("  var travelTab = ", "  var travelCounts = null;") +
    "\nthis.renderTab = function(tab){ if(tab) travelTab=tab; return travelPanel({travel:{luggage:4}}); };" +
    "\nthis.api = { travelValues, tiqetsCityId, tiqetsWidgetUrl };", context);
  return context;
}

test("Tiqets widget URL uses GBP and keeps Steven's tracking IDs", () => {
  const api = renderer().api;
  assert.equal(
    api.tiqetsWidgetUrl("66746", "vertical", 3),
    "https://tpwidg.com/content?currency=GBP&trs=628065&shmarker=832656&language=en&locale=66746&layout=vertical&cards=3&powered_by=true&campaign_id=89&promo_id=3947"
  );
  assert.equal(api.tiqetsWidgetUrl(""), "");
  assert.doesNotMatch(api.tiqetsWidgetUrl("66746"), /currency=USD/);
});

test("locale is the Tiqets city ID, mapped for the eight chip cities", () => {
  const api = renderer().api;
  const expected = {
    Paris: "66746",
    Barcelona: "66342",
    Rome: "71631",
    Amsterdam: "75061",
    London: "67458",
    Edinburgh: "21",
    Dublin: "68616",
    "New York": "260932"
  };
  for (const [city, id] of Object.entries(expected)) {
    assert.equal(api.tiqetsCityId(city), id, city);
    assert.equal(api.tiqetsCityId(city + ", Somewhere"), id, city + " with country");
  }
  assert.equal(api.tiqetsCityId("Malaga"), "32");
  assert.equal(api.tiqetsCityId("Málaga"), "32");
  assert.equal(api.tiqetsCityId("Cambridge"), "");
  assert.equal(api.tiqetsCityId("Porto"), "");
  assert.equal(api.tiqetsCityId("Niagara Falls"), "");
  assert.equal(api.tiqetsCityId("Unknown village"), "");
  assert.equal(api.tiqetsCityId(""), "");
});

test("a mapped city loads one Tiqets widget, and an unmapped city does not", () => {
  const context = renderer();
  vm.runInContext('travelValues.destination = "Rome"', context);
  const rome = context.renderTab("tours");
  const scripts = all(rome).filter(e => e.tag === "script");
  assert.equal(scripts.length, 1);
  assert.match(scripts[0].src || scripts[0].attrs.src || "", /locale=71631/);
  assert.match(scripts[0].src || scripts[0].attrs.src || "", /currency=GBP/);
  assert.match(rome.textContent, /Prices shown by Tiqets in £\. Prices may change\./);
  assert.match(rome.textContent, /Ad/);

  vm.runInContext('travelValues.destination = "Unknown village"', context);
  const unknown = context.renderTab("tours");
  assert.equal(all(unknown).filter(e => e.tag === "script").length, 0);
  assert.match(unknown.textContent, /Activity prices are not available here yet/);
  assert.doesNotMatch(unknown.textContent, /Prices shown by Tiqets/);

  vm.runInContext('travelValues.destination = ""', context);
  const empty = context.renderTab("tours");
  assert.equal(all(empty).filter(e => e.tag === "script").length, 0);
  assert.equal(all(empty).filter(e => e.className === "ts-tour-chip").length, 8);
});

test("only one Tiqets widget exists, and stale script output is discarded", () => {
  const context = renderer();
  context.document.body = element("body");
  context.document.querySelectorAll = selector => all(context.document.body).filter(e => {
    const src = e.attrs.src || e.src || "";
    const id = e.attrs.id || "";
    return (e.tag === "script" && (src.includes("tpwidg.com/content") || src.includes("widgets.tiqets.com/loader.js"))) ||
      (e.tag === "iframe" && src.includes("tiqets.com/widgets")) ||
      !!e.attrs["data-tiqets-widget"] || id.startsWith("powered_by_3947_") ||
      id.startsWith("tiqets_widget_wrapper") || e.className === "tp_powered_by" || e.className === "ts-tiqets-widget";
  });
  const host = element("div");
  context.document.body.appendChild(host);
  context.host = host;
  vm.runInContext('travelTab = "tours"; tourResultsHost = host;', context);
  const pick = city => {
    context.api.travelValues.destination = city;
    vm.runInContext("refreshTourResults()", context);
  };
  const find = cls => all(context.document.body).filter(e => e.className === cls);
  const scripts = () => all(context.document.body).filter(e => e.tag === "script" && /tpwidg/.test(e.src || ""));
  const renderOutput = (script, cityId) => {
    const slot = find("ts-tiqets-widget-slot")[0];
    const widget = element("div");
    widget.setAttribute("data-tiqets-widget", "discovery");
    const frame = element("iframe");
    frame.setAttribute("src", "https://www.tiqets.com/widgets/discovery/?cityId=" + cityId);
    widget.appendChild(frame);
    slot.appendChild(widget);
    const loader = element("script");
    loader.setAttribute("src", "https://widgets.tiqets.com/loader.js");
    slot.appendChild(loader);
    for (let i = 0; i < 2; i++) {
      const credit = element("div");
      credit.className = "tp_powered_by";
      slot.appendChild(credit);
    }
    script.listeners.load({ type: "load" });
  };

  pick("Paris");
  const paris = scripts()[0];
  assert.equal(scripts().length, 1);
  assert.match(paris.src, /locale=66746/);
  const parisBox = find("ts-tiqets-widget")[0];

  pick("Paris");
  pick("Paris, France");
  assert.equal(scripts()[0], paris);
  assert.equal(find("ts-tiqets-widget")[0], parisBox);

  pick("Rome");
  assert.equal(find("ts-tiqets-widget").length, 1);
  assert.notEqual(find("ts-tiqets-widget")[0].getAttribute("data-tiqets-token"), parisBox.getAttribute("data-tiqets-token"));
  assert.equal(scripts().length, 0, "next script waits until the removed script has finished");
  pick("London");
  pick("Barcelona");
  assert.equal(find("ts-tiqets-widget").length, 1);

  /* A late old script inserts a credit into the page after the city changed. */
  const stale = element("div");
  stale.className = "tp_powered_by";
  context.document.body.appendChild(stale);
  paris.listeners.load({ type: "load" });
  assert.equal(find("tp_powered_by").length, 0);
  assert.equal(scripts().length, 1);
  const barcelona = scripts()[0];
  assert.match(barcelona.src, /locale=66342/);
  renderOutput(barcelona, "66342");
  assert.equal(all(context.document.body).filter(e => e.tag === "iframe").length, 1);
  assert.equal(find("tp_powered_by").length, 1);

  pick("Barcelona");
  assert.equal(scripts()[0], barcelona);

  pick("Unknown village");
  assert.equal(find("ts-tiqets-widget").length, 0);
  assert.equal(context.document.querySelectorAll("").length, 0);
  assert.match(host.textContent, /Activity prices are not available here yet/);

  pick("Rome");
  renderOutput(scripts()[0], "71631");
  assert.equal(all(context.document.body).filter(e => e.tag === "iframe").length, 1);
  pick("Rome");
  assert.equal(find("ts-tiqets-widget").length, 1);
  assert.equal(scripts().length, 1);

  const redrawn = context.renderTab("tours");
  assert.equal(all(redrawn).filter(e => e.className === "ts-tiqets-widget").length, 1);
  assert.equal(all(redrawn).filter(e => e.tag === "iframe").length, 1);
  while (host.firstChild) host.removeChild(host.firstChild);
  host.appendChild(redrawn);
  context.renderTab("flights");
  assert.equal(context.document.querySelectorAll("").length, 0);
});
