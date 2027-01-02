import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(new URL("../../deals/index.html", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../../css/styles.css", import.meta.url), "utf8");
const js = fs.readFileSync(new URL("../../js/deals.js", import.meta.url), "utf8");

test("travel hero has one photo per tab, stored locally", () => {
  for (const file of [
    "flights-sunset.webp", "flights-sunset.jpg",
    "coastal-road.webp", "coastal-road.jpg",
    "tours-colosseum.webp", "tours-colosseum.jpg",
    "extras-luggage.webp", "extras-luggage.jpg"
  ]) {
    const st = fs.statSync(new URL("../../assets/travel/" + file, import.meta.url));
    assert.ok(st.size > 1000, file);
    assert.ok(st.size <= 100 * 1024, file + " is " + st.size);
  }
  assert.match(html, /id="travel-hero"/);
  assert.doesNotMatch(html, /images\.pexels\.com/);
  assert.match(js, /flights-sunset\.webp/);
  assert.match(js, /coastal-road\.webp/);
  assert.match(js, /tours-colosseum\.webp/);
  assert.match(js, /extras-luggage\.webp/);
  assert.match(js, /Photo: Garrison Gao \/ Pexels/);
  assert.match(js, /Photo: Vaibhav Sahu \/ Pexels/);
  assert.match(js, /Photo: Gammel Knecht \/ Pexels/);
  assert.match(js, /Photo: Arturo A \/ Pexels/);
});

test("hero crossfade is about 280ms and stops for reduced motion", () => {
  assert.match(css, /transition: opacity 280ms ease/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*travel-hero-layer \{ transition: none; \}/);
});

test("date fields keep a native date input and show day/month/year", () => {
  assert.match(js, /ts-date-uk/);
  assert.match(js, /ts-date-shown/);
  assert.match(js, /function ukDateText/);
  assert.match(css, /ts-date-shown/);
});

test("travel heading is split onto two lines", () => {
  assert.match(js, /Where will you /);
  assert.match(js, /createElement\("br"\)/);
});
