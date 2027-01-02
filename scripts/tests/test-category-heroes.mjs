import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = p => fs.readFileSync(new URL("../../" + p, import.meta.url), "utf8");
const js = read("js/deals.js");
const css = read("css/styles.css");
const html = read("deals/index.html");
const credits = read("assets/category-heroes/CREDITS.txt");
const start = js.indexOf("  var CATEGORY_HEROES = {");
const end = js.indexOf("  function categoryHeroKey()", start);
const heroes = JSON.parse(js.slice(start,end).split("=")[1].trim().replace(/;$/, ""));
const departments = [...js.slice(js.indexOf("var DEPARTMENTS = ["),js.indexOf("var FURNITURE_TYPES")).matchAll(/key: "([^"]+)"/g)].map(m=>m[1]);

test("every non-travel category and All have a local, credited hero photo", () => {
  const expected = ["all", ...departments.filter(k=>k!=="travel")];
  assert.deepEqual(Object.keys(heroes).sort(), expected.sort());
  for (const [key, hero] of Object.entries(heroes)) {
    for (const ext of ["webp","jpg"]) {
      const data=fs.readFileSync(new URL("../../assets/category-heroes/"+hero.file+"."+ext,import.meta.url));
      assert.ok(data.length>1000 && data.length<=100*1024, key+"."+ext+" "+data.length);
      if(ext==="webp") assert.equal(data.toString("ascii",8,12),"WEBP");
      else assert.equal(data.readUInt16BE(0),0xffd8);
    }
    const person=hero.credit.replace(/^Photo: /,"").replace(/ \/ Pexels$/,"");
    assert.ok(credits.includes("Photographer: "+person),key);
    assert.ok(html.includes('"' + key + '"'),key);
    assert.match(css,new RegExp('data-photo="category_'+key+'"'));
    assert.doesNotMatch(hero.sub,/£|price|sav(e|ing)|cheap|best|discount|%/i);
  }
  assert.equal((credits.match(/https:\/\/www\.pexels\.com\/photo\//g)||[]).length,expected.length);
  assert.doesNotMatch(html,/images\.pexels\.com/);
});

test("category heroes reuse the photo header and load the active image with high priority", () => {
  assert.match(js,/head\.classList\.add\("is-category-hero"\)/);
  assert.match(js,/fetchpriority: "high"/);
  assert.match(html,/cimg\.setAttribute\("fetchpriority", "high"\)/);
  assert.match(html,/cimg\.width = 1000/);
  assert.match(html,/cimg\.height = 600/);
  assert.match(css,/\.browse-head\.is-travel-hero\.is-category-hero \.wrap \{[\s\S]*?min-height: 240px/);
  assert.match(js,/if \(state\.saved \|\| state\.category === "travel"\) return null/);
});
