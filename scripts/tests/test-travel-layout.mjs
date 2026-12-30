#!/usr/bin/env node
/* Browser test: the travel panel fits its content and fades when switching. */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const root = new URL("../../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const require = createRequire(import.meta.url);
const chrome = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
let chromium;
for (const name of [process.env.PLAYWRIGHT_CORE, "playwright-core", "/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core"].filter(Boolean)) {
  try { ({ chromium } = require(name)); break; } catch (e) { /* try the next location */ }
}

test("travel panel fits its content and fades when switching", { skip: !chromium || !chrome ? "playwright-core or Chrome is unavailable" : false }, async () => {
  const deals = read("js/deals.js");
  const section = (a, b) => deals.slice(deals.indexOf(a), deals.indexOf(b, deals.indexOf(a) + a.length));
  const browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox", "--lang=en-GB"] });
  try {
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, locale: "en-GB" });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.hostname !== "127.0.0.1") return route.abort();
      const file = new URL("." + decodeURIComponent(url.pathname), root);
      if (!file.href.startsWith(root.href) || !existsSync(file)) return route.fulfill({ status: 404, body: "" });
      const type = url.pathname.endsWith(".woff2") ? "font/woff2" : url.pathname.endsWith(".woff") ? "font/woff" : "application/octet-stream";
      return route.fulfill({ status: 200, body: readFileSync(file), contentType: type });
    });
    await page.route("http://127.0.0.1/", route => route.fulfill({ contentType: "text/html", body: '<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main style="padding:20px" id="travel"></main></body></html>' }));
    await page.goto("http://127.0.0.1/");
    await page.addStyleTag({ content: read("css/styles.css") });
    await page.addScriptTag({ content:
      "var SVG='http://www.w3.org/2000/svg', state={category:'travel'}, travelEl=document.getElementById('travel');" +
      "function plural(n,a,b){return n===1?a:b;} function go(){} function clear(el){el.textContent='';}" +
      section("  function h(tag, attrs, kids)", "  var SVG =") +
      section("  var travelTab = ", "  function quickGroup(") +
      "travelCounts={travel:{luggage:4}};travelEl.appendChild(travelPanel(travelCounts));"
    });
    await page.evaluate(() => document.fonts.ready);

    for (const width of [412, 320]) {
      await page.setViewportSize({ width, height: 915 });
      const result = await page.evaluate(() => {
        const states = [];
        const height = () => Math.round(document.querySelector(".ts-panel").getBoundingClientRect().height);
        const render = () => redrawTravel();
        const enter = values => {
          const inputs = [...document.querySelectorAll(".ts-panel input.ts-input")];
          values.forEach((v, i) => {
            inputs[i].value = v;
            inputs[i].dispatchEvent(new Event("input", { bubbles: true }));
          });
        };
        const record = name => {
          const panel = document.querySelector(".ts-panel");
          const body = panel.querySelector(".ts-body");
          const foot = panel.querySelector(".ts-foot");
          const form = panel.querySelector(".ts-form");
          const cs = getComputedStyle(panel);
          const pr = panel.getBoundingClientRect();
          const br = body.getBoundingClientRect();
          const fr = foot.getBoundingClientRect();
          const hasFoot = !!foot.children.length;
          states.push({
            name, height: height(), minHeight: cs.minHeight, cssHeight: cs.height,
            fade: form.classList.contains("ts-fade"),
            animation: getComputedStyle(form).animationName,
            duration: getComputedStyle(form).animationDuration,
            gap: hasFoot ? Math.round(fr.top - br.bottom) : null,
            bottom: Math.round(pr.bottom - (hasFoot ? fr.bottom : br.bottom) - parseFloat(cs.paddingBottom) - parseFloat(cs.borderBottomWidth))
          });
        };
        travelTab = "flights";
        Object.assign(travelValues, { from: "", to: "" });
        render();
        record("empty flights");
        for (const places of [["Manchester", "Malaga"], ["Unknown village", "Malaga"], ["Unknown village", "Another unknown"], ["Manchester", "Anywhere"]]) {
          for (const dates of [["2027-01-02", "2027-01-09"], ["2027-01-02", ""], ["2027-01-09", "2027-01-02"], ["", "2027-01-02"]]) {
            enter([...places, ...dates]);
            record([...places, ...dates].join(" / "));
          }
        }
        const views = [
          ["car_hire", "car_hire", "discovercars", "pickup", "Unknown village"],
          ["car_hire", "car_hire", "economybookings", "pickup", "Manchester"],
          ["car_hire", "car_hire", "getrentacar"],
          ["tours", "tours", "tiqets", "destination", "Rome"],
          ["tours", "tours", "klook"],
          ["extras"], ["luggage"]
        ];
        for (const [tab, group, partner, key, value] of views) {
          travelTab = tab;
          if (group) travelPartnerChoice[group] = partner;
          if (key) travelValues[key] = value;
          render();
          record(partner || tab);
        }
        return states;
      });
      for (const state of result) {
        const label = width + "px: " + state.name;
        assert.ok(state.minHeight === "auto" || state.minHeight === "0px", label + " min-height " + state.minHeight);
        assert.ok(Math.abs(state.bottom) <= 1, label + " unused space at bottom: " + state.bottom);
        if (state.gap !== null) assert.equal(state.gap, 14, label + " commission spacing");
        assert.equal(state.fade, true, label);
        assert.equal(state.animation, "ts-fade", label);
        assert.equal(state.duration, "0.18s", label);
      }
      const luggage = result.find(state => state.name === "luggage");
      const flights = result.find(state => state.name === "empty flights");
      assert.ok(luggage.height < flights.height, "panel height follows its content");

      const switches = await page.evaluate(() => {
        const out = [];
        const check = (name, click) => {
          click();
          const form = document.querySelector(".ts-form");
          out.push([name, form.classList.contains("ts-fade"), getComputedStyle(form).animationName]);
        };
        check("tab", () => document.getElementById("ts-tab-car_hire").click());
        check("partner", () => document.getElementById("ts-pick-economybookings").click());
        TRAVEL_MODES.hotels.enabled = true;
        TRAVEL_MODES.package.enabled = true;
        check("flights", () => document.getElementById("ts-tab-flights").click());
        check("hotels", () => document.getElementById("ts-mode-hotels").click());
        check("package", () => document.getElementById("ts-mode-package").click());
        const modes = document.querySelector(".ts-panel");
        const minHeight = getComputedStyle(modes).minHeight;
        TRAVEL_MODES.hotels.enabled = false;
        TRAVEL_MODES.package.enabled = false;
        return { out, minHeight };
      });
      for (const [name, fade, animation] of switches.out) {
        assert.equal(fade, true, name);
        assert.equal(animation, "ts-fade", name);
      }
      assert.ok(["auto", "0px"].includes(switches.minHeight));

      await page.emulateMedia({ reducedMotion: "reduce" });
      const reduced = await page.evaluate(() => {
        document.getElementById("ts-tab-flights").click();
        const form = document.querySelector(".ts-form");
        return { animation: getComputedStyle(form).animationName, opacity: getComputedStyle(form).opacity };
      });
      assert.deepEqual(reduced, { animation: "none", opacity: "1" });
      await page.emulateMedia({ reducedMotion: "no-preference" });
    }
  } finally {
    await browser.close();
  }
});
