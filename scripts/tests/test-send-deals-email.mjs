#!/usr/bin/env node
/* Local tests for the deals email sender.
     node scripts/tests/test-send-deals-email.mjs
   Uses in-memory Supabase and Brevo; nothing is sent and no real keys are used. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { run } from "../send-deals-email.mjs";
import { eligibleDeals, selectDeals } from "../deals-digest.mjs";
import { makeWorld, dealRow, amazonRow, ebayRow, subRow, daysAgo, NOW, ENV } from "./digest-mock.mjs";

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log("ok - " + name); }
const go = (world, { env = {}, argv = [], now = NOW } = {}) =>
  run({ env: { ...ENV, ...env }, argv, fetch: world.fetch, now, quiet: true, pause: async () => {} });

const baseDeals = () => [
  amazonRow("B0B4PY8PWN", { category: "outdoor", title: "Camping toilet" }),
  amazonRow("B09QT3TW41", { category: "home", title: "Frying pans" }),
  amazonRow("B075VH42YJ", { category: "clothing", title: "Slim jeans" }),
  dealRow({ title: "Foam roller", category: "sports", retailer: "Currys", slug: "foam", sale_price: "7.99", original_price: "13.99", discount_percent: "42.90", affiliate_url: "https://www.currys.co.uk/products/foam" }),
  dealRow({ title: "Dining table", category: "home", retailer: "Dunelm", slug: "table", sale_price: "299.50", original_price: "479.20", discount_percent: "37.50", ref_label: "previously" })
];
const allHtml = (w) => w.sent.map((s) => s.htmlContent).join("\n");
const to = (w) => w.sent.map((s) => s.to[0].email);

await test("sends only to confirmed, not-unsubscribed people who are on Brevo list 3 and not blocked", async () => {
  const subs = [subRow(1), subRow(2), subRow(3, { status: "unsubscribed", unsubscribed_at: daysAgo(2) }), subRow(4), subRow(5), subRow(6, { status: "pending", confirmed_at: null })];
  const w = makeWorld({ deals: baseDeals(), subs });
  w.brevoBlocked.add(subs[3].email);          // blocked in Brevo
  w.brevoUnsubscribed.add(subs[4].email);     // unsubscribed from list 3 in Brevo
  const r = await go(w);
  assert.equal(r.exitCode, 0);
  assert.deepEqual(to(w).sort(), [subs[0].email, subs[1].email]);
  assert.equal(r.skipped.brevo_blocked, 1);
  assert.equal(r.skipped.brevo_unsubscribed, 1);
});

await test("a confirmed person who is not on the Brevo list yet is skipped, not emailed", async () => {
  const subs = [subRow(1), subRow(2)];
  const w = makeWorld({ deals: baseDeals(), subs, brevoContacts: [{ email: subs[0].email, id: 1, listIds: [3], emailBlacklisted: false, listUnsubscribed: [] }] });
  const r = await go(w);
  assert.deepEqual(to(w), [subs[0].email]);
  assert.equal(r.skipped.not_on_brevo_list, 1);
});

await test("if Brevo cannot be read, nothing is sent and the run fails", async () => {
  const w = makeWorld({ deals: baseDeals(), subs: [subRow(1)] });
  w.failBrevoList = true;
  const r = await go(w);
  assert.equal(r.exitCode, 1);
  assert.equal(w.sent.length, 0);
  assert.equal(w.ledger.length, 0);
});

await test("category filtering: none ticked gets every deal, ticked gets only those, no match gets no email", async () => {
  const subs = [subRow(1), subRow(2, { categories: ["outdoor"] }), subRow(3, { categories: ["home", "clothing"] }), subRow(4, { categories: ["office"] })];
  const w = makeWorld({ deals: baseDeals(), subs });
  const r = await go(w);
  const by = Object.fromEntries(w.sent.map((s) => [s.to[0].email, s.htmlContent]));
  assert.equal(Object.keys(by).length, 3, "the office-only person gets nothing");
  assert.ok(!by[subs[3].email]);
  assert.equal(r.skipped.no_matching_deals, 1);
  for (const t of ["Camping toilet", "Frying pans", "Slim jeans", "Foam roller", "Dining table"]) assert.ok(by[subs[0].email].includes(t), "all-deals person has " + t);
  assert.ok(by[subs[1].email].includes("Camping toilet"));
  for (const t of ["Frying pans", "Slim jeans", "Foam roller", "Dining table"]) assert.ok(!by[subs[1].email].includes(t), "outdoor-only person must not have " + t);
  assert.ok(by[subs[2].email].includes("Frying pans") && by[subs[2].email].includes("Slim jeans") && by[subs[2].email].includes("Dining table"));
  assert.ok(!by[subs[2].email].includes("Camping toilet") && !by[subs[2].email].includes("Foam roller"));
  assert.ok(by[subs[1].email].includes("You chose these categories: Outdoor &amp; Camping"));
  assert.ok(!by[subs[0].email].includes("You chose these categories"));
});

await test("selectDeals: empty match is empty, unknown categories are ignored, cap is respected", async () => {
  const { deals } = eligibleDeals(baseDeals(), NOW, {});
  assert.equal(deals.length, 5);
  assert.deepEqual(selectDeals(deals, ["office"], 12), []);
  assert.equal(selectDeals(deals, ["nonsense"], 12).length, 5, "only unknown slugs behaves like none ticked");
  assert.equal(selectDeals(deals, [], 3).length, 3);
  const mix = selectDeals(deals, [], 4).map((d) => d.amazon);
  assert.ok(mix.includes(true) && mix.includes(false), "a capped email mixes Amazon and other deals");
});

await test("Amazon rule: no price, no % off, no picture; See today's price on Amazon button, labelled Ad, with the mintfind-21 tag", async () => {
  const w = makeWorld({
    deals: [amazonRow("B0B4PY8PWN", { title: "Camping toilet", category: "outdoor", image_url: "https://m.media-amazon.com/images/x.jpg", sale_price: "65.86", original_price: "111", discount_percent: "41" })],
    subs: [subRow(1)]
  });
  await go(w);
  const html = w.sent[0].htmlContent, text = w.sent[0].textContent;
  assert.ok(html.includes("See today\u2019s price on Amazon"));
  assert.ok(html.includes('href="https://www.amazon.co.uk/dp/B0B4PY8PWN?tag=mintfind-21"'));
  assert.ok(/>Ad<\/span>/.test(html), "Ad label");
  const card = html.slice(html.indexOf("Camping toilet"));
  assert.ok(!card.includes("\u00a3"), "no price: " + card.slice(0, 200));
  assert.ok(!/\d+% off/.test(card.split("See all deals")[0]), "no % off on the card");
  assert.ok(!card.includes("media-amazon") && !/<img[^>]+deal-img/.test(html), "no product picture");
  assert.ok(!text.includes("65.86") && !/\b111\b/.test(text) && !text.includes("\u00a3") && !/\d+% off/.test(text.replace("at least 30% off", "")));
  assert.ok(text.includes("See today's price on Amazon (Ad): https://www.amazon.co.uk/dp/B0B4PY8PWN?tag=mintfind-21"));
});

await test("non-Amazon deals show the real price, the honest earlier-price label and the saving; under 30% is dropped", async () => {
  const rows = [
    dealRow({ title: "Foam roller", retailer: "Currys", slug: "foam", sale_price: "7.99", original_price: "13.99", discount_percent: "42.90", affiliate_url: "https://www.currys.co.uk/p/foam" }),
    dealRow({ title: "Dining table", retailer: "Dunelm", slug: "table", sale_price: "299.50", original_price: "479.20", discount_percent: "37.50", ref_label: "previously" }),
    dealRow({ title: "Weak deal", slug: "weak", sale_price: "80", original_price: "100", discount_percent: "20" })
  ];
  const w = makeWorld({ deals: rows, subs: [subRow(1)] });
  await go(w);
  const html = w.sent[0].htmlContent;
  assert.ok(html.includes("\u00a37.99") && html.includes("Was \u00a313.99") && html.includes("43% off"));
  assert.ok(html.includes("\u00a3299.50") && html.includes("Previously \u00a3479.20") && html.includes("38% off"));
  assert.ok(!html.includes("Weak deal"));
  assert.ok(html.includes("Price checked 13 Dec 2026, may have changed."));
});

await test("eBay links carry campaign ID 5339274263 by default and the EBAY_CAMPAIGN_ID secret when it is a valid number", async () => {
  const w = makeWorld({ deals: [ebayRow()], subs: [subRow(1)] });
  await go(w);
  assert.ok(allHtml(w).includes("campid=5339274263"), "default campaign");
  assert.ok(!allHtml(w).includes("5339263666"));
  const w2 = makeWorld({ deals: [ebayRow()], subs: [subRow(1)] });
  await go(w2, { env: { EBAY_CAMPAIGN_ID: "5339274263" } });
  assert.ok(allHtml(w2).includes("campid=5339274263"));
  const w3 = makeWorld({ deals: [ebayRow()], subs: [subRow(1)] });
  await go(w3, { env: { EBAY_CAMPAIGN_ID: "not-a-number" } });
  assert.ok(allHtml(w3).includes("campid=5339274263"), "a bad secret falls back to the site's ID");
  const html = allHtml(w);
  assert.ok(/href="https:\/\/www\.ebay\.co\.uk\/itm\/1234567890\?[^"]*campid=5339274263/.test(html.replace(/&amp;/g, "&")));
  assert.ok(/View deal<\/a>/.test(html) && />Ad<\/span>/.test(html));
});

await test("used eBay deals show the saving versus new, postage and Buyer Protection fee, like the website", async () => {
  const w = makeWorld({
    deals: [ebayRow({ title: "Used drill", slug: "drill", condition: "used", sale_price: "40", original_price: null, discount_percent: null, postage: "3.50",
      new_price_gbp: "100", new_retailer: "Screwfix", new_url: "https://www.screwfix.com/p/drill", new_checked_at: daysAgo(1), seller_type: "business", condition_label: "Good" })],
    subs: [subRow(1)]
  });
  await go(w);
  const html = allHtml(w);
  assert.ok(html.includes("Save 56% vs new"), html.match(/Save [^<]*/)?.[0]);
  assert.ok(html.includes("+ \u00a33.50 postage"));
});

await test("seed rows, stale rows, expired rows, travel packages and unpublished rows never go in the email", async () => {
  const rows = [
    dealRow({ title: "Seed", source: "seed", slug: "s", affiliate_url: "https://example.com/x" }),
    dealRow({ title: "Stale", slug: "st", checked_at: daysAgo(9) }),
    dealRow({ title: "Expired", slug: "ex", expires_at: daysAgo(1) }),
    dealRow({ title: "Hotel", slug: "h", travel_type: "hotel" }),
    dealRow({ title: "Draft", slug: "dr", published: false }),
    dealRow({ title: "Good one", slug: "g" })
  ];
  const w = makeWorld({ deals: rows, subs: [subRow(1)] });
  await go(w);
  const html = allHtml(w);
  assert.ok(html.includes("Good one"));
  for (const t of ["Seed", "Stale", "Expired", "Hotel", "Draft"]) assert.ok(!html.includes(">" + t) && !html.includes(t + "</a>"), t);
  const { dropped } = eligibleDeals(rows, NOW, {});
  assert.equal(dropped.stale_or_unlisted, 1); assert.equal(dropped.travel, 1); assert.equal(dropped.expired, 1);
});

await test("with no deals that pass, nothing is sent (no made-up filler)", async () => {
  const w = makeWorld({ deals: [dealRow({ checked_at: daysAgo(20) })], subs: [subRow(1)] });
  const r = await go(w);
  assert.equal(r.exitCode, 0); assert.equal(w.sent.length, 0); assert.equal(w.ledger.length, 0);
});

await test("each email has the person's own unsubscribe link, List-Unsubscribe header, sender and Brevo tag", async () => {
  const subs = [subRow(1), subRow(2)];
  const w = makeWorld({ deals: baseDeals(), subs });
  await go(w);
  for (const s of subs) {
    const mail = w.sent.find((m) => m.to[0].email === s.email);
    assert.ok(mail.htmlContent.includes("https://mintfind.co.uk/unsubscribe/?t=" + s.unsubscribe_token));
    assert.ok(mail.textContent.includes("Unsubscribe: https://mintfind.co.uk/unsubscribe/?t=" + s.unsubscribe_token));
    assert.ok(mail.headers["List-Unsubscribe"].includes("?t=" + s.unsubscribe_token));
    assert.deepEqual(mail.sender, { name: "MintFind", email: "hello@mintfind.co.uk" });
    assert.deepEqual(mail.tags, ["mintfind-digest"]);
    assert.ok(!mail.htmlContent.includes("{{") && !mail.textContent.includes("{{"));
    assert.equal(mail.to.length, 1);
    assert.match(mail.subject, /^MintFind deals: Monday 14 Dec$/);
  }
  assert.ok(!w.sent[0].htmlContent.includes(subs[1].unsubscribe_token), "no one else's link");
});

await test("dry run sends nothing, claims nothing, and can write a preview", async () => {
  const w = makeWorld({ deals: baseDeals(), subs: [subRow(1), subRow(2)] });
  const file = path.join(tmpdir(), "digest-preview-test.html");
  rmSync(file, { force: true });
  const r = await go(w, { argv: ["--dry-run", "--preview-out=" + file] });
  assert.equal(r.exitCode, 0); assert.equal(w.sent.length, 0); assert.equal(w.ledger.length, 0);
  assert.equal(r.wouldSend, 2);
  assert.ok(!w.calls.some((c) => c.startsWith("POST") || c.startsWith("PATCH") || c.startsWith("DELETE")), "no writes: " + w.calls.join(","));
  assert.ok(existsSync(file) && readFileSync(file, "utf8").includes("See today\u2019s price on Amazon"));
  assert.ok(!readFileSync(file, "utf8").includes("person1@"));
  rmSync(file, { force: true });
});

await test("no double sends: a second run on the same London day sends nobody again", async () => {
  const w = makeWorld({ deals: baseDeals(), subs: [subRow(1), subRow(2), subRow(3)] });
  await go(w);
  assert.equal(w.sent.length, 3);
  assert.ok(w.ledger.every((r) => r.send_date === "2026-12-14" && r.sent_at));
  const again = await go(w, { now: new Date(NOW.getTime() + 3 * 3600 * 1000) });
  assert.equal(w.sent.length, 3, "still 3");
  assert.equal(again.skipped.already_sent_today, 3);
  const thursday = await go(w, { now: new Date("2026-12-17T08:00:00Z") });
  assert.equal(w.sent.length, 6, "the next edition does send");
  assert.equal(thursday.sent, 3);
});

await test("a claim already held by another run stops the send for that person", async () => {
  const subs = [subRow(1), subRow(2)];
  const w = makeWorld({ deals: baseDeals(), subs });
  const real = w.fetch;
  w.fetch = async (url, opts = {}) => {
    // Another runner claims person 1 in the moment between our read and our claim.
    if ((opts.method || "GET") === "POST" && String(url).includes("digest_sends") && !w.raced) {
      w.raced = true;
      w.ledger.push({ subscriber_id: subs[0].id, send_date: "2026-12-14", claimed_at: new Date().toISOString(), sent_at: null });
    }
    return real(url, opts);
  };
  const r = await go(w);
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].to[0].email, subs[1].email);
  assert.equal(r.skipped.already_sent_today, 1);
});

await test("daily cap: a run sends at most DIGEST_RUN_CAP (default 200), warns about the rest, and a re-run finishes them without repeats", async () => {
  const subs = Array.from({ length: 230 }, (_, i) => subRow(i + 1));
  const w = makeWorld({ deals: baseDeals(), subs });
  const r = await go(w);
  assert.equal(w.sent.length, 200);
  assert.ok(r.output.some((l) => l.startsWith("::warning::30 subscriber(s) were not reached")));
  const rest = await go(w, { now: new Date(NOW.getTime() + 3600 * 1000) });
  assert.equal(rest.sent, 30, "a later run the same day picks up the rest (200 used + 10 spare leaves room under 300)");
  assert.equal(w.sent.length, 230);
  assert.equal(new Set(to(w)).size, 230, "nobody twice");
});

await test("daily cap: confirmation emails and earlier digests in the last 24 hours use up the 300 a day (10 spare)", async () => {
  const subs = Array.from({ length: 40 }, (_, i) => subRow(i + 1, { confirm_sent_at: i < 15 ? new Date(NOW.getTime() - 3600 * 1000).toISOString() : daysAgo(20) }));
  const w = makeWorld({ deals: baseDeals(), subs });
  const r = await go(w, { env: { DIGEST_DAILY_LIMIT: "50" } });
  assert.equal(w.sent.length, 25, "50 - 10 safety - 15 confirmations");
  assert.equal(r.exitCode, 0);
  const w2 = makeWorld({ deals: baseDeals(), subs: Array.from({ length: 5 }, (_, i) => subRow(i + 1)) });
  await go(w2, { env: { DIGEST_DAILY_LIMIT: "10" } });
  assert.equal(w2.sent.length, 0, "no room at all means no sends");
  const w3 = makeWorld({ deals: baseDeals(), subs: Array.from({ length: 260 }, (_, i) => subRow(i + 1)) });
  await go(w3);
  assert.equal(w3.sent.length, 200);
  const more = await go(w3, { env: { DIGEST_RUN_CAP: "500" }, now: new Date(NOW.getTime() + 600000) });
  assert.equal(more.sent, 60, "200 used + 10 spare leaves 90 under the 300 a day; 60 are left to send");
});

await test("people who missed the last edition go first when the cap bites", async () => {
  const subs = Array.from({ length: 6 }, (_, i) => subRow(i + 1));
  const ledger = subs.slice(0, 3).map((s) => ({ subscriber_id: s.id, send_date: "2026-12-11", claimed_at: daysAgo(3), sent_at: daysAgo(3) }));
  const w = makeWorld({ deals: baseDeals(), subs, ledger });
  await go(w, { env: { DIGEST_RUN_CAP: "3" } });
  assert.deepEqual(to(w).sort(), subs.slice(3).map((s) => s.email).sort());
});

await test("a refused send frees the claim so a re-run can try again; a network error keeps it so nobody is emailed twice", async () => {
  const w = makeWorld({ deals: baseDeals(), subs: [subRow(1)] });
  w.sendStatus = 400;
  const r = await go(w);
  assert.equal(r.exitCode, 1); assert.equal(w.ledger.length, 0);
  w.sendStatus = null;
  const ok = await go(w);
  assert.equal(ok.sent, 1);
  const w2 = makeWorld({ deals: baseDeals(), subs: [subRow(1)] });
  w2.sendNetworkError = true;
  const r2 = await go(w2);
  assert.equal(r2.exitCode, 1); assert.equal(w2.ledger.length, 1, "claim stays");
  w2.sendNetworkError = false;
  assert.equal((await go(w2)).sent, 0);
});

await test("a missing digest_sends table stops a real send before anything is sent, and a dry run explains", async () => {
  const w = makeWorld({ deals: baseDeals(), subs: [subRow(1)] });
  w.noLedger = true;
  const r = await go(w);
  assert.equal(r.exitCode, 1); assert.equal(w.sent.length, 0);
  assert.ok(r.output.join("\n").includes("20261211120000_digest_sends.sql"));
  const d = await go(w, { argv: ["--dry-run"] });
  assert.equal(d.exitCode, 0); assert.equal(d.wouldSend, 1);
});

await test("test email: one real email to that address only, no claim, subject marked [Test]", async () => {
  const w = makeWorld({ deals: baseDeals(), subs: [subRow(1), subRow(2)] });
  const r = await go(w, { argv: ["--test-email=steven@example.org"] });
  assert.equal(r.exitCode, 0);
  assert.equal(w.sent.length, 1);
  assert.deepEqual(w.sent[0].to, [{ email: "steven@example.org" }]);
  assert.ok(w.sent[0].subject.startsWith("[Test] "));
  assert.equal(w.ledger.length, 0);
  const d = await go(makeWorld({ deals: baseDeals(), subs: [] }), { argv: ["--dry-run", "--test-email=steven@example.org"] });
  assert.equal(d.exitCode, 0);
  const bad = await go(w, { argv: ["--test-email=nope"] });
  assert.equal(bad.exitCode, 1);
});

await test("DIGEST_ONLY_DAYS: a scheduled run on the wrong London weekday does nothing", async () => {
  const w = makeWorld({ deals: baseDeals(), subs: [subRow(1)] });
  const tue = await go(w, { env: { DIGEST_ONLY_DAYS: "Monday,Thursday" }, now: new Date("2026-12-15T08:00:00Z") });
  assert.equal(tue.exitCode, 0); assert.equal(w.sent.length, 0);
  const mon = await go(w, { env: { DIGEST_ONLY_DAYS: "Monday,Thursday" } });
  assert.equal(mon.sent, 1);
});

await test("off by default and fails clearly without keys", async () => {
  const w = makeWorld({ deals: baseDeals(), subs: [subRow(1)] });
  const off = await run({ env: { BREVO_API_KEY: "k" }, argv: [], fetch: w.fetch, now: NOW, quiet: true });
  assert.equal(off.exitCode, 0); assert.equal(w.sent.length, 0); assert.equal(w.calls.length, 0);
  const nokey = await run({ env: { MINTFIND_DIGEST_ENABLED: "true" }, argv: [], fetch: w.fetch, now: NOW, quiet: true });
  assert.equal(nokey.exitCode, 1);
});

await test("logs never contain email addresses or keys", async () => {
  const w = makeWorld({ deals: baseDeals(), subs: [subRow(1), subRow(2)] });
  w.sendStatus = 500;
  const r = await go(w);
  const w2 = makeWorld({ deals: baseDeals(), subs: [subRow(1)] });
  const r2 = await go(w2);
  const text = (r.output.concat(r2.output)).join("\n");
  assert.ok(!/@example\.org/.test(text) && !text.includes("test-brevo-key") && !text.includes("test-secret"));
});

await test("workflow and migration are wired up as described", async () => {
  const wf = readFileSync(new URL("../../.github/workflows/newsletter-digest.yml", import.meta.url), "utf8");
  assert.ok(/cron: "0 8 \* \* 1,4"/.test(wf));
  assert.ok(/workflow_dispatch:/.test(wf) && /dry_run:[\s\S]*default: true/.test(wf) && /test_email:/.test(wf));
  assert.ok(!/^\s*push:/m.test(wf), "never runs on push");
  for (const s of ["BREVO_API_KEY", "SUPABASE_URL", "SUPABASE_SECRET_KEY", "EBAY_CAMPAIGN_ID"]) assert.ok(wf.includes("secrets." + s));
  const sql = readFileSync(new URL("../../supabase/migrations/20261211120000_digest_sends.sql", import.meta.url), "utf8");
  assert.ok(/primary key \(subscriber_id, send_date\)/.test(sql) && /enable row level security/.test(sql) && /revoke all on public\.digest_sends from public, anon, authenticated/.test(sql));
  const aff = readFileSync(new URL("../../js/affiliate.js", import.meta.url), "utf8");
  assert.ok(aff.includes('var EBAY_CAMPID = "5339274263";'));
});

console.log("\n" + passed + " tests passed.");
