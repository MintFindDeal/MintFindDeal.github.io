import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");

const pages = [
  ["esim/spain/index.html", "https://mintfind.co.uk/esim/spain/", "Cheap eSIM for Spain"],
  ["january-sales/index.html", "https://mintfind.co.uk/january-sales/", "January sales UK 2027"],
  ["car-hire-spain-portugal/index.html", "https://mintfind.co.uk/car-hire-spain-portugal/", "Car hire in Spain and Portugal"]
];

test("each evergreen page has SEO tags, disclosure, last updated and shared chrome", () => {
  for (const [p, url, titleBit] of pages) {
    const s = read(p);
    assert.match(s, new RegExp("<title>[^<]*" + titleBit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), p);
    assert.match(s, /<meta name="description" content="[^"]{40,}"/, p);
    assert.match(s, new RegExp('<link rel="canonical" href="' + url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '"'), p);
    assert.match(s, /property="og:title"/, p);
    assert.match(s, /property="og:description"/, p);
    assert.match(s, /property="og:url"/, p);
    assert.doesNotMatch(s, /aggregateRating|reviewRating|"@type":\s*"Review"/, p);
    assert.match(s, /seo-disclosure/, p);
    assert.match(s, /Last updated: 2 January 2027/, p);
    assert.match(s, /theme-toggle/, p);
    assert.match(s, /site-header/, p);
    assert.match(s, /site-footer/, p);
    assert.match(s, /newsletter\.js\?v=20270102a/, p);
    assert.match(s, /help\.js\?v=20270102a/, p);
    assert.doesNotMatch(s, /signup-form-v2/, p);
    assert.doesNotMatch(s, /hand[- ]*checked/i, p);
    assert.doesNotMatch(s, /best price|cheapest guaranteed|\bRRP\b/i, p);
    assert.match(s, /Every deal checked/, p);
    assert.match(s, /\/esim\/spain\//, p);
    assert.match(s, /\/january-sales\//, p);
    assert.match(s, /\/car-hire-spain-portugal\//, p);
  }
});

test("sitemap lists the three evergreen pages", () => {
  const s = read("sitemap.xml");
  for (const [, url] of pages) assert.match(s, new RegExp(url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("Spain eSIM page uses the country template, live Airalo prices and tracked partners", () => {
  const js = read("js/esim-country.js");
  assert.match(js, /spain:/);
  assert.match(js, /airalo_prices/);
  assert.match(js, /airalo-esim\.json/);
  assert.match(js, /age <= 3/);
  assert.match(js, /campaign_id: "541"/);
  assert.match(js, /p: "8310"/);
  assert.match(js, /campaign_id: "224"/);
  assert.match(js, /p: "5998"/);
  assert.match(js, /832656/);
  assert.match(js, /628065/);
  assert.match(read("esim/spain/index.html"), /data-esim-country="spain"/);
  assert.match(read("esim/spain/index.html"), /ofcom\.org\.uk/);
});

test("sales page keeps season copy easy to change and filters live deals", () => {
  const season = read("js/sales-season.js");
  assert.match(season, /January sales/);
  assert.match(season, /Winter sales or Black Friday/);
  const js = read("js/sales-page.js");
  assert.match(js, /loadAll/);
  assert.match(js, /pct >= 15|>= 15/);
  assert.match(js, /isShowable/);
  assert.match(js, /amazon/i);
  assert.match(js, /expires_at/);
  assert.match(read("january-sales/index.html"), /how-we-price/);
  assert.match(read("january-sales/index.html"), /How we check discounts/);
});

test("car hire page uses DiscoverCars a_aid=Mintfind and the Travel page pick", () => {
  const s = read("car-hire-spain-portugal/index.html");
  assert.match(s, /a_aid=Mintfind/);
  assert.match(s, /Full to Full/);
  assert.match(s, /discovercars\.com\/help/);
  assert.match(s, /MintFind pick/);
  assert.match(read("js/deals.js"), /href: "\/esim\/spain\/"/);
  assert.match(read("js/deals.js"), /href: "\/car-hire-spain-portugal\/"/);
});
