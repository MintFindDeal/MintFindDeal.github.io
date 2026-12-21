#!/usr/bin/env node
/* Local tests for the deals email sender.
     node scripts/tests/test-send-deals-email.mjs
   Uses in-memory Supabase and Brevo; nothing is sent and no real keys are used. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32, inflateSync } from "node:zlib";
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
  assert.ok(!text.includes("65.86") && !/\b111\b/.test(text) && !text.includes("\u00a3") && !/\d+% off/.test(text.replace("Starting at 15% off", "")));
  assert.ok(text.includes("See today's price on Amazon (Ad): https://www.amazon.co.uk/dp/B0B4PY8PWN?tag=mintfind-21"));
});

await test("non-Amazon deals show the real price, the honest earlier-price label and the saving; under 15% is dropped", async () => {
  const rows = [
    dealRow({ title: "Foam roller", retailer: "Currys", slug: "foam", sale_price: "7.99", original_price: "13.99", discount_percent: "42.90", affiliate_url: "https://www.currys.co.uk/p/foam" }),
    dealRow({ title: "Dining table", retailer: "Dunelm", slug: "table", sale_price: "299.50", original_price: "479.20", discount_percent: "37.50", ref_label: "previously" }),
    dealRow({ title: "Weak deal", slug: "weak", sale_price: "90", original_price: "100", discount_percent: "10" })
  ];
  const w = makeWorld({ deals: rows, subs: [subRow(1)] });
  await go(w);
  const html = w.sent[0].htmlContent;
  assert.ok(html.includes("\u00a37.99") && html.includes("Was \u00a313.99") && html.includes("\u221243%") && html.includes("Save 43%"));
  assert.ok(html.includes("\u00a3299.50") && html.includes("Previously \u00a3479.20") && html.includes("\u221238%") && html.includes("Save 38%"));
  assert.ok(!html.includes("Weak deal"));
  assert.ok(html.includes("Price checked 13 Dec 2026, may have changed."));
});

await test("eBay links in the email open the MintFind deal page unless EBAY_EMAIL_DIRECT_LINKS is on", async () => {
  const w = makeWorld({ deals: [ebayRow()], subs: [subRow(1)] });
  await go(w);
  const html = allHtml(w).replace(/&amp;/g, "&");
  const text = w.sent.map((s) => s.textContent).join("\n");
  assert.equal(html.includes("ebay.co.uk"), false);
  assert.equal(text.includes("ebay.co.uk"), false);
  assert.ok(html.includes("https://mintfind.co.uk/deal/?s=ebay-kettle"));
  assert.ok(html.includes("View deal on MintFind"));
  assert.ok(text.includes("View deal on MintFind: https://mintfind.co.uk/deal/?s=ebay-kettle"));
  const hrefs = [...html.matchAll(/href="(https:\/\/mintfind\.co\.uk\/deal\/\?s=ebay-kettle[^"]*)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 3, "picture, title and button: " + hrefs.length);
  assert.equal(html.includes("ebay.co.uk"), false);

  const directEnv = { EBAY_EMAIL_DIRECT_LINKS: "true" };
  const wDirect = makeWorld({ deals: [ebayRow()], subs: [subRow(1)] });
  await go(wDirect, { env: directEnv });
  const direct = allHtml(wDirect).replace(/&amp;/g, "&");
  assert.ok(/href="https:\/\/www\.ebay\.co\.uk\/itm\/1234567890\?[^"]*campid=5339274263/.test(direct), "direct links use the default campaign");
  assert.ok(!direct.includes("View deal on MintFind"));
  assert.ok(/View deal<\/a>/.test(direct) && />Ad<\/span>/.test(direct));
  const w2 = makeWorld({ deals: [ebayRow()], subs: [subRow(1)] });
  await go(w2, { env: { ...directEnv, EBAY_CAMPAIGN_ID: "5339274263" } });
  assert.ok(allHtml(w2).includes("campid=5339274263"));
  const w3 = makeWorld({ deals: [ebayRow()], subs: [subRow(1)] });
  await go(w3, { env: { ...directEnv, EBAY_CAMPAIGN_ID: "not-a-number" } });
  assert.ok(allHtml(w3).replace(/&amp;/g, "&").includes("campid=5339274263"), "a bad secret falls back to the site's ID");
  assert.ok(!allHtml(wDirect).includes("5339263666"));
});

await test("used eBay deals show the saving versus new, postage and Buyer Protection fee, like the website", async () => {
  const w = makeWorld({
    deals: [ebayRow({ title: "Used drill", slug: "drill", condition: "used", sale_price: "40", original_price: null, discount_percent: null, postage: "3.50",
      new_price_gbp: "100", new_retailer: "Screwfix", new_url: "https://www.screwfix.com/p/drill", new_checked_at: daysAgo(1), seller_type: "business", condition_label: "Good" })],
    subs: [subRow(1)]
  });
  await go(w);
  const html = allHtml(w);
  assert.ok(html.includes("Save 56% vs new") && html.includes("\u221256%"), html.match(/Save [^<]*/)?.[0]);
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
    assert.ok(mail.htmlContent.includes("MintFind, 55 Lullworth Road, Salford, M30 8WP"));
    assert.ok(mail.htmlContent.includes(">Unsubscribe</a>"));
    assert.ok(mail.htmlContent.includes(">Privacy policy</a>"));
    assert.ok(mail.textContent.includes("MintFind, 55 Lullworth Road, Salford, M30 8WP"));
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


/* ---------- redesign: photo-first order, Amazon block, dark mode, size ---------- */
const IMG = (n) => "https://mintfind.co.uk/assets/shortlist/p" + n + ".jpg";
const mixedRows = () => [
  amazonRow("B0B4PY8PWN", { category: "outdoor", title: "Camping toilet", checked_at: daysAgo(0.2) }),
  amazonRow("B09QT3TW41", { category: "home", title: "Frying pans" }),
  dealRow({ title: "No picture deal", category: "home", slug: "nopic", image_url: null, sale_price: "50", original_price: "100", discount_percent: "50", affiliate_url: "https://www.dunelm.com/product/nopic-1" }),
  dealRow({ title: "Small saving", category: "sports", retailer: "Currys", slug: "small", image_url: IMG(1), sale_price: "85", original_price: "100", discount_percent: "15", affiliate_url: "https://www.currys.co.uk/p/small" }),
  dealRow({ title: "Big saving", category: "electricals", retailer: "Argos", slug: "big", image_url: IMG(2), sale_price: "30", original_price: "100", discount_percent: "70", affiliate_url: "https://www.argos.co.uk/product/big" }),
  ebayRow({ title: "eBay mid saving", slug: "ebaymid", image_url: IMG(3), sale_price: "60", original_price: "100", discount_percent: "40" })
];
const titleIdx = (html, t) => html.indexOf(">" + t + "</a>");

await test("photo-first: deals with a picture and a saving lead (biggest saving first), Amazon picks come last in their own block", async () => {
  const { deals } = eligibleDeals(mixedRows(), NOW, {});
  const order = selectDeals(deals, [], 12).map((d) => d.title);
  assert.deepEqual(order, ["Big saving", "Small saving", "No picture deal", "eBay mid saving", "Camping toilet", "Frying pans"], "round-robin: one deal per category before a category repeats");
  const w = makeWorld({ deals: mixedRows(), subs: [subRow(1)] });
  await go(w);
  const html = w.sent[0].htmlContent;
  const top = titleIdx(html, "Big saving"), amz = html.indexOf("Amazon picks");
  assert.ok(top > 0 && html.indexOf("Today\u2019s top drops") < top, "featured slot is the best photo deal");
  assert.ok(titleIdx(html, "Big saving") < titleIdx(html, "Small saving") && titleIdx(html, "Small saving") < titleIdx(html, "No picture deal") && titleIdx(html, "No picture deal") < titleIdx(html, "eBay mid saving"));
  assert.ok(amz > titleIdx(html, "No picture deal"), "Amazon block after every priced deal");
  for (const t of ["Camping toilet", "Frying pans"]) assert.ok(titleIdx(html, t) > amz, t + " sits in the Amazon block");
  const text = w.sent[0].textContent;
  assert.ok(text.indexOf("TODAY'S TOP DROPS") < text.indexOf("Big saving") && text.indexOf("AMAZON PICKS") > text.indexOf("No picture deal"));
});

await test("selectDeals cap: Amazon takes about a third, never crowds out priced deals, and fills the gap when there are few priced deals", async () => {
  const many = [];
  for (let i = 0; i < 10; i++) many.push(dealRow({ title: "Priced " + i, slug: "p" + i, image_url: IMG(i), discount_percent: String(20 + i), sale_price: String(80 - i), original_price: "100", affiliate_url: "https://www.dunelm.com/product/p" + i }));
  for (let i = 0; i < 10; i++) many.push(amazonRow("B0AAAAAA" + String(i).padStart(2, "0"), { title: "Amz " + i, category: "home" }));
  const { deals } = eligibleDeals(many, NOW, {});
  const pick = selectDeals(deals, [], 12);
  assert.equal(pick.length, 12);
  assert.equal(pick.filter((d) => d.amazon).length, 4);
  assert.ok(pick.slice(0, 8).every((d) => !d.amazon) && pick.slice(8).every((d) => d.amazon), "priced first, Amazon last");
  const few = selectDeals(deals.filter((d) => d.amazon || d.title === "Priced 0"), [], 12);
  assert.equal(few.filter((d) => !d.amazon).length, 1);
  assert.equal(few.filter((d) => d.amazon).length, 10, "Amazon fills the rest only because nothing else is left");
  const onlyAmazon = selectDeals(deals.filter((d) => d.amazon), ["home"], 5);
  assert.equal(onlyAmazon.length, 5);
});

await test("Amazon block stays compliant: no price, no % off or minus badge, no RRP/Was, no picture, button and Ad on every card", async () => {
  const rows = mixedRows().concat([amazonRow("B075VH42YJ", { title: "Slim jeans", category: "clothing", image_url: "https://m.media-amazon.com/images/y.jpg", sale_price: "20", original_price: "50", discount_percent: "60" })]);
  const w = makeWorld({ deals: rows, subs: [subRow(1)] });
  await go(w);
  const html = w.sent[0].htmlContent;
  const block = html.slice(html.indexOf("Amazon picks"), html.indexOf("See all deals"));
  assert.ok(block.includes("Slim jeans") && block.includes("Camping toilet") && block.includes("Frying pans"));
  assert.ok(!block.includes("\u00a3") && !/\d+% off/i.test(block) && !/\u2212\s?\d/.test(block) && !/Save \d/.test(block) && !/\b(RRP|Was|Previously)\b/.test(block), "no figures");
  assert.ok(!/<img/i.test(block) && !block.includes("media-amazon") && !block.includes("29.99"), "no picture");
  assert.equal((block.match(/See today\u2019s price on Amazon/g) || []).length, 3);
  assert.equal((block.match(/>Ad<\/span>/g) || []).length, 3);
  assert.equal((block.match(/tag=mintfind-21/g) || []).length, 3);
  assert.ok(!html.slice(0, html.indexOf("Amazon picks")).includes("amazon.co.uk/dp/B0B4PY8PWN"), "Amazon links only in the Amazon block");
  assert.ok(!/\u00a3/.test(w.sent[0].textContent.slice(w.sent[0].textContent.indexOf("AMAZON PICKS"))), "text version too");
});

await test("15% floor still holds for every category and the hero says so", async () => {
  const rows = ["clothing", "home", "electricals", "jewellery", "outdoor", "travel", "sports", "beauty", "office"].flatMap((c) => [
    dealRow({ title: "Under " + c, category: c, slug: "u-" + c, discount_percent: "14", sale_price: "86", original_price: "100", affiliate_url: "https://www.dunelm.com/product/u-" + c }),
    dealRow({ title: "Over " + c, category: c, slug: "o-" + c, discount_percent: "15", sale_price: "85", original_price: "100", affiliate_url: "https://www.dunelm.com/product/o-" + c })
  ]);
  const { deals, dropped } = eligibleDeals(rows, NOW, {});
  assert.equal(deals.length, 9); assert.equal(dropped.under_floor, 9);
  const w = makeWorld({ deals: rows, subs: [subRow(1)] });
  await go(w);
  const html = w.sent[0].htmlContent;
  assert.ok(html.includes("Starting at 15% off across nine categories. Every deal price-checked before we send."));
  assert.ok(!html.includes("Under ") && html.includes("Over "));
});

await test("hero and header: date eyebrow, serif shortlist title, browse CTA, wordmark, transparent emblem (no black box)", async () => {
  const w = makeWorld({ deals: mixedRows(), subs: [subRow(1)] });
  await go(w);
  const html = w.sent[0].htmlContent;
  assert.ok(html.includes("Monday 14 Dec 2026") && html.includes("Monday\u2019s shortlist."));
  assert.ok(/Browse all live deals &rarr;/.test(html) && /href="https:\/\/mintfind.co.uk\/deals\/\?[^"]*utm_content=hero"/.test(html.replace(/&amp;/g, "&")));
  assert.ok(/MINTFIND<\/a>/.test(html) && html.includes("letter-spacing:0.28em") && html.includes("'Cormorant Garamond',Georgia"));
  assert.ok(/<img src="https:\/\/mintfind.co.uk\/assets\/email-mark\.png" width="36" height="36"/.test(html));
  const png = readFileSync(new URL("../../assets/email-mark.png", import.meta.url));
  assert.equal(png.readUInt32BE(16), 144); assert.equal(png.readUInt32BE(20), 144);
  assert.equal(png[25], 6, "RGBA PNG: has an alpha channel, so no solid background square");
});

await test("dark-mode safe: dark colour-scheme hints, Outlook overrides, brand palette, no pure white or black, gold buttons use dark or cream text", async () => {
  const w = makeWorld({ deals: mixedRows(), subs: [subRow(1)] });
  await go(w);
  const html = w.sent[0].htmlContent;
  assert.ok(html.includes('<meta name="color-scheme" content="dark">') && html.includes('<meta name="supported-color-schemes" content="dark">'));
  assert.ok(html.includes("@media (prefers-color-scheme: dark)") && html.includes("[data-ogsc]") && html.includes("[data-ogsb]"));
  assert.ok(html.includes("background-color:#0E0E0C;background-image:url('https://mintfind.co.uk/assets/email-bg-canvas.png');background-repeat:repeat") && html.includes("background-color:#161614;background-image:url('https://mintfind.co.uk/assets/email-bg-card.png');background-repeat:repeat"));
  assert.ok(!html.includes("linear-gradient(#0E0E0C") && !html.includes("linear-gradient(#161614"), "canvas and card are PNG tiles, not gradients Outlook Android strips");
  for (const hex of ["#0E0E0C", "#161614", "#2E2D28", "#F3EFE6", "#C8C2B6", "#8E887E", "#C4A574"]) assert.ok(html.includes(hex), hex);
  assert.ok(!/#fff(fff)?\b/i.test(html) && !/#000(000)?\b/i.test(html), "no pure white or black");
  assert.ok(!/background-color:#C4A574[^"]*color:#(F3EFE6|FFFFFF)/i.test(html.replace(/\s+/g, " ")), "no light text on a gold fill");
  assert.ok(/border:1px solid #C4A574[^"]*"[^>]*>\s*<a [^>]*text-transform:uppercase;[^>]*color:#F3EFE6/.test(html), "outline CTA with cream text");
  assert.ok(!/@media \(prefers-color-scheme: light\)/.test(html));
});

/* Decode a tiny RGB PNG (no external deps) and return every pixel as [r, g, b]. */
function pngPixels(buf) {
  assert.ok(buf.length > 0, "png is non-empty");
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "png signature");
  let o = 8, width = 0, height = 0, bitDepth = 0, colorType = -1;
  const idats = [];
  while (o + 12 <= buf.length) {
    const len = buf.readUInt32BE(o);
    const typeBuf = buf.subarray(o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    assert.equal(buf.readUInt32BE(o + 8 + len), crc32(Buffer.concat([typeBuf, data])) >>> 0, "png crc");
    const type = typeBuf.toString("latin1");
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") idats.push(data);
    else if (type === "IEND") break;
    o += 12 + len;
  }
  assert.equal(bitDepth, 8);
  assert.equal(colorType, 2, "RGB, no alpha channel to invert");
  assert.ok(width > 0 && height > 0);
  const raw = inflateSync(Buffer.concat(idats));
  const stride = width * 3;
  const pixels = [];
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (stride + 1)], 0, "row filter is None");
    for (let x = 0; x < width; x++) {
      const i = y * (stride + 1) + 1 + x * 3;
      pixels.push([raw[i], raw[i + 1], raw[i + 2]]);
    }
  }
  return pixels;
}

await test("outlook android: canvas and card PNG tiles are the exact hex, and product photos have no cream gutter", async () => {
  const canvas = pngPixels(readFileSync(new URL("../../assets/email-bg-canvas.png", import.meta.url)));
  const card = pngPixels(readFileSync(new URL("../../assets/email-bg-card.png", import.meta.url)));
  assert.ok(canvas.length >= 1 && canvas.every((p) => p[0] === 14 && p[1] === 14 && p[2] === 12), "email-bg-canvas.png is #0E0E0C");
  assert.ok(card.length >= 1 && card.every((p) => p[0] === 22 && p[1] === 22 && p[2] === 20), "email-bg-card.png is #161614");
  const w = makeWorld({ deals: mixedRows(), subs: [subRow(1)] });
  await go(w);
  const html = w.sent[0].htmlContent;
  assert.ok(html.includes('background="https://mintfind.co.uk/assets/email-bg-canvas.png"'));
  assert.ok(html.includes('background="https://mintfind.co.uk/assets/email-bg-card.png"'));
  assert.ok(!/#ECE8DF/i.test(html), "no cream photo frame");
  assert.ok(!/bgcolor="#F3EFE6"/i.test(html) && !/background-color\s*:\s*#F3EFE6/i.test(html), "no #F3EFE6 cream image-gutter background");
  assert.ok(!/class="frame"/.test(html));
  const photo = html.match(/<img class="deal-img"[^>]*>/);
  assert.ok(photo, "a priced deal still shows its photo");
  assert.match(photo[0], /display:block;width:100%/);
  assert.match(photo[0], /max-height:240px/);
  assert.match(photo[0], /border:1px solid #2E2D28/);
  assert.match(photo[0], /border-radius:8px/);
  assert.ok(!/#(?:FFF|FFFFFF)\b/i.test(photo[0]), "photo is not on a pure white plate");
  const cell = html.slice(Math.max(0, html.indexOf(photo[0]) - 600), html.indexOf(photo[0]));
  assert.ok(!/#F3EFE6|#ECE8DF/.test(cell), "photo wrapper is not a cream gutter");
  assert.ok(cell.includes("email-bg-card.png") && /padding:0/.test(cell), "photo sits flush on the card tile");
});

await test("outlook android: card text cells and amazon cells carry the card PNG, and nested layout cells are not bare dark fills", async () => {
  const w = makeWorld({ deals: mixedRows(), subs: [subRow(1)] });
  await go(w);
  const html = w.sent[0].htmlContent;
  const cardPng = "https://mintfind.co.uk/assets/email-bg-card.png";
  const textCells = html.match(/<td background="https:\/\/mintfind.co.uk\/assets\/email-bg-card.png" bgcolor="#161614" style="padding:22px 22px 24px;[^"]*">/g) || [];
  const amazonCells = html.match(/<td background="https:\/\/mintfind.co.uk\/assets\/email-bg-card.png" bgcolor="#161614" style="padding:20px 22px 22px;[^"]*">/g) || [];
  assert.ok(textCells.length >= 1, "priced card text cell");
  assert.ok(amazonCells.length >= 1, "amazon card text cell");
  for (const cell of textCells.concat(amazonCells)) {
    assert.ok(cell.includes("background-image:url('" + cardPng + "')") && cell.includes("background-repeat:repeat") && cell.includes("background-color:#161614"), "text cell carries the card tile: " + cell);
  }
  const tags = html.match(/<(?:table|td|body)\b[^>]*>/gi) || [];
  for (const tag of tags) {
    if (/background-color:\s*#161614/i.test(tag) || /bgcolor="#161614"/i.test(tag)) {
      assert.ok(tag.includes("email-bg-card.png"), "bare #161614 without card png: " + tag.slice(0, 240));
    }
    if (/background-color:\s*#0E0E0C/i.test(tag) || /bgcolor="#0E0E0C"/i.test(tag)) {
      assert.ok(tag.includes("email-bg-canvas.png"), "bare #0E0E0C without canvas png: " + tag.slice(0, 240));
    }
  }
  const priceTables = html.match(/<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:transparent;">/g) || [];
  assert.ok(priceTables.length >= textCells.length, "price row tables stay transparent");
  const buttonTables = html.match(/<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:16px 0 0;background-color:transparent;">/g) || [];
  assert.ok(buttonTables.length >= textCells.length + amazonCells.length, "CTA button tables stay transparent");
  const adRows = html.match(/<td style="padding:10px 0 0;background-color:transparent;">/g) || [];
  assert.ok(adRows.length >= amazonCells.length, "Ad disclosure rows stay transparent");
  const buttons = html.match(/<td class="cta"[^>]*>/g) || [];
  assert.ok(buttons.length >= textCells.length + amazonCells.length + 2, "card, hero and see-all outline buttons");
  for (const b of buttons) {
    assert.match(b, /background-color:transparent/);
    assert.match(b, /border:1px solid #C4A574/);
    assert.ok(!/background-color:\s*#(?:161614|0E0E0C)/i.test(b) && !/bgcolor="#(?:161614|0E0E0C)"/i.test(b), "outline button has no opaque dark fill: " + b);
  }
  for (const label of ["View deal", "See today\u2019s price on Amazon", "Browse all live deals"]) {
    const anchor = html.match(new RegExp("<a [^>]*>" + label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.ok(anchor, label);
    assert.match(anchor[0], /background-color:transparent/);
    assert.match(anchor[0], /color:#F3EFE6/);
  }
});

await test("size: a full 12-deal email with pictures stays well under Gmail's 102 KB clip, and is table based", async () => {
  const rows = [];
  for (let i = 0; i < 9; i++) rows.push(dealRow({ title: "A fairly long product title for deal number " + i + " with extra words", slug: "s" + i, category: ["home", "clothing", "sports"][i % 3], image_url: IMG(i), discount_percent: String(20 + i), sale_price: String(80 - i), original_price: "100", affiliate_url: "https://www.dunelm.com/product/s" + i }));
  for (let i = 0; i < 6; i++) rows.push(amazonRow("B0BBBBBB" + String(i).padStart(2, "0"), { title: "Amazon product " + i, category: "outdoor" }));
  const w = makeWorld({ deals: rows, subs: [subRow(1, { categories: ["home", "clothing", "sports", "outdoor"] })] });
  await go(w);
  const html = w.sent[0].htmlContent;
  const bytes = Buffer.byteLength(html, "utf8");
  console.log("   12-deal email HTML: " + bytes + " bytes");
  assert.ok((html.match(/<table class="card"/g) || []).length === 12);
  assert.ok(bytes < 80 * 1024, "size " + bytes);
  assert.ok(!/<div[^>]*(display:flex|display:grid)/.test(html) && !/display:flex|display:grid/.test(html));
});


await test("round-robin across categories: the top visual deals do not bunch up in one category when other categories have deals", async () => {
  const mk = (title, category, pct, image = IMG(1)) => dealRow({ title, category, slug: title.toLowerCase().replace(/\W+/g, "-"), image_url: image, discount_percent: String(pct), sale_price: String(100 - pct), original_price: "100", affiliate_url: "https://www.dunelm.com/product/" + title.length + "-" + pct + "-" + category });
  const rows = [
    mk("Perfume A", "beauty", 79), mk("Perfume B", "beauty", 78), mk("Perfume C", "beauty", 77), mk("Perfume D", "beauty", 76),
    mk("Tent A", "outdoor", 74), mk("Tent B", "outdoor", 73),
    mk("Cabinet", "home", 69), mk("Desk", "office", 63), mk("Trainers", "sports", 62), mk("No pic watch", "jewellery", 80, null),
    amazonRow("B0B4PY8PWN", { category: "outdoor", title: "Camping toilet" })
  ];
  const { deals } = eligibleDeals(rows, NOW, {});
  const pick = selectDeals(deals, [], 9);
  const visual = pick.filter((d) => !d.amazon);
  assert.deepEqual(visual.map((d) => d.title), ["Perfume A", "Tent A", "Cabinet", "Desk", "Trainers", "No pic watch", "Perfume B", "Tent B"], "8 visual + 1 Amazon under the cap of 9: each category once, then second picks");
  for (let i = 1; i < 5; i++) assert.notEqual(visual[i].category, visual[i - 1].category, "no two of the first five share a category");
  assert.equal(pick[pick.length - 1].amazon, true, "Amazon picks still last");
  assert.equal(pick.filter((d) => d.amazon).length, 1);
  assert.deepEqual(selectDeals(deals, ["beauty"], 12).filter((d) => !d.amazon).map((d) => d.title), ["Perfume A", "Perfume B", "Perfume C", "Perfume D"], "a beauty-only subscriber gets beauty deals, biggest saving first");
  assert.deepEqual(selectDeals(deals, ["outdoor", "home"], 12).filter((d) => !d.amazon).map((d) => d.title), ["Tent A", "Cabinet", "Tent B"]);
  const capped = selectDeals(deals, [], 6);
  assert.equal(capped.length, 6);
  assert.deepEqual(capped.filter((d) => !d.amazon).map((d) => d.category), ["beauty", "outdoor", "home", "office", "sports"], "the cap keeps one per category before repeats");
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
