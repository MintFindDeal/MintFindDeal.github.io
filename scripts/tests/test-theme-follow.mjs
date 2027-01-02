#!/usr/bin/env node
/* Theme is light by default unless the visitor used the toggle.
   A value left in mintfind.theme by the old dark-by-default site is deleted, not honoured.
     node --test scripts/tests/test-theme-follow.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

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

test("every page opens in light mode by default and ignores the legacy theme key", () => {
  assert.equal(pages.length, 17);
  for (const p of pages) {
    const s = read(p);
    assert.match(s, /^<html lang="en-GB">/m, p);
    assert.match(s, /^<body>/m, p);
    assert.doesNotMatch(s, /<(html|body)[^>]*(data-theme|class="[^"]*dark)/, p);
    assert.match(s, /<meta name="color-scheme" content="light dark">/, p);
    assert.doesNotMatch(s, /prefers-color-scheme/, p);
    assert.match(s, /<meta name="theme-color" content="#FAF8F4">/, p);
    const start = s.indexOf("<script>(function()");
    const script = s.slice(start + "<script>".length, s.indexOf("</script>", start));
    assert.ok(start < s.indexOf("</head>"), p + " theme is set before the page is painted");
    assert.match(script, /localStorage\.removeItem\("mintfind\.theme"\)/);
    assert.match(script, /localStorage\.getItem\("mf-theme-choice"\)/);
    assert.doesNotMatch(script, /getItem\("mintfind\.theme"\)/);
    for (const [stored, expected] of [[null, "light"], ["light", "light"], ["dark", "dark"], ["invalid", "light"]]) {
      const attrs = {};
      const meta = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } };
      vm.runInNewContext(script, {
        localStorage: { removeItem() {}, getItem(k) { return k === "mf-theme-choice" ? stored : "dark"; } },
        window: { matchMedia() { return { matches: true }; } },
        document: { documentElement: { setAttribute(k, v) { attrs[k] = v; } }, querySelectorAll() { return [meta]; } }
      });
      assert.equal(attrs["data-theme"], expected, p);
      assert.equal(meta.attrs.content, expected === "light" ? "#FAF8F4" : "#0E0E0C", p);
    }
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

test("the toggle remembers mf-theme-choice and defaults to light", () => {
  assert.match(main, /var THEME_KEY = "mf-theme-choice"/);
  assert.match(main, /localStorage\.removeItem\("mintfind\.theme"\)/);
  assert.doesNotMatch(main, /prefers-color-scheme/);
  assert.match(main, /applyTheme\(storedTheme\(\) \|\| "light"\)/);
  const click = main.slice(main.indexOf("themeButton.addEventListener"));
  assert.ok(click.indexOf("localStorage.setItem(THEME_KEY, next)") < click.indexOf("applyTheme(next)"));
});
