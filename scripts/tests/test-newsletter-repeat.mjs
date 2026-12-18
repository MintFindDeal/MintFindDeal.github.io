#!/usr/bin/env node
/* Browser test for the repeat sign-up message in js/newsletter.js.
     node scripts/tests/test-newsletter-repeat.mjs [--shots=/folder]
   Needs playwright-core and Chrome; it skips itself (exit 0) if either is missing.
   Serves the site from this folder on a free local port and intercepts the
   sign-up request, so nothing reaches Supabase. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const CHROME = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core")); } catch (e) { /* skipped below */ }
if (!chromium || !CHROME) {
  console.log("skip - playwright-core or Chrome not available, so the browser test did not run.");
  process.exit(0);
}
const shots = (process.argv.find((a) => a.startsWith("--shots=")) || "").slice(8);

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;

const REPEAT = "That email address is already on our list. Check your inbox and spam folder for our confirmation email, or look out for our deals on Mondays and Thursdays. If you unsubscribed and would like to rejoin, write to hello@mintfind.co.uk.";
const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log("ok - " + name); }

async function open(status, theme = "dark") {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
  const page = await ctx.newPage();
  const posts = [];
  page.setDefaultTimeout(8000);
  /* Playwright tries the most recently added route first: block everything outside this
     computer, then answer the sign-up request ourselves so nothing reaches Supabase. */
  await page.route(/^(?!http:\/\/127\.0\.0\.1).*/, (route) => route.abort());
  await page.route("**/rest/v1/subscribers**", (route) => {
    posts.push(route.request().postData());
    route.fulfill({ status, contentType: "application/json", body: status === 409 ? '{"code":"23505","message":"duplicate key"}' : "" });
  });
  await page.addInitScript((t) => { try { localStorage.setItem("mf-theme-choice", t); } catch (e) { /* ignore */ } }, theme);
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
  await page.waitForSelector("#newsletter-form");
  await page.waitForTimeout(1700); // the form ignores submits in its first 1.5 seconds
  return { ctx, page, posts };
}
async function submit(page, email = "someone@example.org") {
  await page.fill("#newsletter-email", email);
  await page.check("#newsletter-consent");
  await page.click('#newsletter-form button[type="submit"]');
}

await test("a repeat sign-up (409) shows the already-signed-up message, not the thank-you", async () => {
  const { ctx, page, posts } = await open(409);
  await submit(page);
  const card = page.locator("#newsletter-form").locator("xpath=ancestor::div[contains(@class,'newsletter-card')]");
  await card.locator(".newsletter-repeat").waitFor({ state: "visible" });
  assert.equal(await card.locator(".newsletter-repeat-title").innerText(), "You\u2019re already signed up.");
  assert.equal(await card.locator(".newsletter-repeat-body").innerText(), REPEAT);
  assert.equal(await card.locator(".newsletter-success").isVisible(), false, "no thank-you text");
  assert.equal(await page.locator("#newsletter-form").isVisible(), false);
  assert.equal(posts.length, 1);
  assert.ok(await card.evaluate((el) => el.classList.contains("is-repeat")));
  const focused = await page.evaluate(() => document.activeElement && document.activeElement.className);
  assert.ok(String(focused).includes("newsletter-repeat"), "focus moves to the message");
  assert.equal(await card.locator(".newsletter-repeat").getAttribute("role"), "status");
  if (shots) {
    await card.scrollIntoViewIfNeeded();
    await page.locator("#newsletter").scrollIntoViewIfNeeded().catch(() => {});
    const section = page.locator("section:has(#newsletter-form)").first();
    await section.screenshot({ path: path.join(shots, "newsletter-repeat-390.png") });
  }
  await ctx.close();
});

await test("a first sign-up (201) still shows the thank-you", async () => {
  const { ctx, page } = await open(201);
  await submit(page);
  const card = page.locator("#newsletter-form").locator("xpath=ancestor::div[contains(@class,'newsletter-card')]");
  const ok = card.locator(".newsletter-success");
  await ok.waitFor({ state: "visible" });
  assert.ok((await ok.innerText()).startsWith("Thank you."));
  assert.equal(await card.locator(".newsletter-repeat").count(), 0);
  await ctx.close();
});

await test("'Use a different email address' brings the form back, empty and focused", async () => {
  const { ctx, page } = await open(409);
  await submit(page);
  await page.locator("#newsletter-form").locator("xpath=ancestor::div[contains(@class,'newsletter-card')]").locator(".newsletter-repeat-retry").click();
  assert.equal(await page.locator("#newsletter-form").isVisible(), true);
  assert.equal(await page.inputValue("#newsletter-email"), "");
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), "newsletter-email");
  assert.equal(await page.locator("#newsletter-form").locator("xpath=ancestor::div[contains(@class,'newsletter-card')]").locator(".newsletter-repeat").isVisible(), false);
  await ctx.close();
});

await test("the footer form (every page) gets the same message, and the light theme is readable", async () => {
  const { ctx, page } = await open(409, "light");
  const form = page.locator("#newsletter-footer form");
  await form.scrollIntoViewIfNeeded();
  await form.locator('input[name="email"]').fill("again@example.org");
  await form.locator('input[name="consent"]').check();
  await form.locator('button[type="submit"]').click();
  const note = page.locator("#newsletter-footer .newsletter-repeat");
  await note.waitFor({ state: "visible" });
  assert.equal(await note.locator(".newsletter-repeat-body").innerText(), REPEAT);
  const colour = await note.locator(".newsletter-repeat-body").evaluate((el) => getComputedStyle(el).color);
  assert.notEqual(colour, "rgb(255, 255, 255)");
  if (shots) await page.locator("#newsletter-footer").screenshot({ path: path.join(shots, "newsletter-repeat-light-390.png") });
  await ctx.close();
});

await browser.close();
server.close();
console.log("\n" + passed + " browser tests passed.");
