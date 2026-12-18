#!/usr/bin/env node
/* Theme follows the device unless the visitor used the toggle.
   A value left in mintfind.theme by the old dark-by-default site is deleted, not honoured.
     node --test scripts/tests/test-theme-follow.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");

function htmlPages(dir = "", out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (["node_modules", ".git", "docs", "emails", "supabase", "scripts", "assets", "fonts"].includes(name)) continue;
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) htmlPages(rel, out);
    else if (name.endsWith(".html")) out.push(rel);
  }
  return out;
}

const pages = htmlPages();
const css = read("css/styles.css");
const main = read("js/main.js");

test("no service worker is shipped or registered", () => {
  assert.equal(existsSync(join(root, "sw.js")), false);
  assert.equal(existsSync(join(root, "service-worker.js")), false);
  assert.doesNotMatch(main, /serviceWorker\.register/);
  for (const p of pages) assert.doesNotMatch(read(p), /serviceWorker\.register/, p);
});

test("every page follows prefers-color-scheme: dark and ignores the legacy theme key", () => {
  assert.equal(pages.length, 14);
  for (const p of pages) {
    const s = read(p);
    assert.match(s, /^<html lang="en-GB">/m, p);
    assert.match(s, /^<body>/m, p);
    assert.doesNotMatch(s, /<(html|body)[^>]*(data-theme|class="[^"]*dark)/, p);
    assert.match(s, /<meta name="color-scheme" content="light dark">/, p);
    assert.doesNotMatch(s, /content="dark light"/, p);
    assert.match(s, /<meta name="theme-color" content="#FAF8F4" media="\(prefers-color-scheme: light\)">/, p);
    assert.match(s, /<meta name="theme-color" content="#0E0E0C" media="\(prefers-color-scheme: dark\)">/, p);
    assert.doesNotMatch(s, /<meta name="theme-color" content="#0E0E0C">/, p);
    const script = s.slice(s.indexOf("<script>(function()"), s.indexOf("</script>", s.indexOf("<script>(function()")));
    assert.match(script, /localStorage\.removeItem\("mintfind\.theme"\)/);
    assert.match(script, /localStorage\.getItem\("mf-theme-choice"\)/);
    assert.doesNotMatch(script, /getItem\("mintfind\.theme"\)/);
    assert.match(script, /matchMedia\("\(prefers-color-scheme: dark\)"\)/);
    assert.doesNotMatch(script, /prefers-color-scheme: light/);
    assert.doesNotMatch(script, /t="dark"|t = "dark"|'dark'\)/);
    const choice = script.indexOf('getItem("mf-theme-choice")');
    const scheme = script.indexOf('prefers-color-scheme: dark');
    assert.ok(choice < scheme, p);
  }
  assert.doesNotMatch(read("site.webmanifest"), /"theme_color"/);
});

test("styles map data-theme=light to cream and data-theme=dark to obsidian", () => {
  const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf(":root[data-theme=\"dark\"]"));
  const lightBlock = css.slice(css.indexOf(":root[data-theme=\"light\"] {"), css.indexOf(":root[data-theme=\"light\"] .theme-toggle"));
  assert.match(rootBlock, /color-scheme: light dark;/);
  assert.match(rootBlock, /--bg: #0e0e0c;/);
  assert.match(lightBlock, /color-scheme: light;/);
  assert.match(lightBlock, /--bg: #faf8f4;/);
  assert.match(css, /:root\[data-theme="dark"\] \{ color-scheme: dark; \}/);
});

test("the toggle writes only mf-theme-choice, and a system change is ignored once that choice exists", () => {
  assert.match(main, /var THEME_KEY = "mf-theme-choice"/);
  assert.match(main, /localStorage\.removeItem\("mintfind\.theme"\)/);
  assert.match(main, /matchMedia\("\(prefers-color-scheme: dark\)"\)/);
  assert.match(main, /return dark \? "dark" : "light"/);
  assert.match(main, /if \(!storedTheme\(\)\) applyTheme\(e\.matches \? "dark" : "light"\)/);
  assert.match(main, /addEventListener\("change", onScheme\)/);
  const click = main.slice(main.indexOf("themeButton.addEventListener"));
  assert.ok(click.indexOf("localStorage.setItem(THEME_KEY, next)") < click.indexOf("applyTheme(next)"));
});
