#!/usr/bin/env node
/* Send the deals email (Mondays and Thursdays) to confirmed subscribers,
   through Brevo's transactional API. Runs on GitHub Actions
   (.github/workflows/newsletter-digest.yml). The website never sees a key.

   Usage (from the repository root):
     node scripts/send-deals-email.mjs --dry-run                 Report only; nothing is sent or written
     node scripts/send-deals-email.mjs --dry-run --preview-out=/tmp/p.html
     node scripts/send-deals-email.mjs --test-email=me@example.com   One real email, to that address only
     node scripts/send-deals-email.mjs                           The real send

   Switched off unless MINTFIND_DIGEST_ENABLED=true, and needs:
     BREVO_API_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY
   Optional: EBAY_CAMPAIGN_ID, EBAY_EMAIL_DIRECT_LINKS (default false: eBay
     links in the email open the MintFind deal page; true uses the eBay
     affiliate URL once eBay has approved email), BREVO_LIST_ID (default 3),
     DIGEST_RUN_CAP (default 200), DIGEST_DAILY_LIMIT (default 300),
     DIGEST_MAX_DEALS (default 12), DIGEST_ONLY_DAYS (for example "Monday,Thursday").

   Who is emailed: a person must be confirmed and not unsubscribed in
   Supabase (the site's unsubscribe link writes there) AND be on Brevo list 3
   with no Brevo block or list unsubscribe. Anyone missing from either side
   is skipped. If Brevo cannot be read, nothing is sent.

   Each person gets the deals in the categories they chose, or all deals if
   they chose none. If none of the deals match, they get no email.

   Safety:
   - One email per person per London day: a row is claimed in digest_sends
     (primary key subscriber + day) before sending, so a re-run, a second
     runner or a retry cannot send twice.
   - Brevo's free plan allows 300 emails a day. A run sends at most
     DIGEST_RUN_CAP (200), and never more than the daily limit minus a safety
     margin (10) minus every confirmation and digest email in the last 24 hours.
   - If no deal passes the site's rules, nothing is sent.
   - Email addresses are never printed (the Actions log of a public repository
     is public).
*/

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import process from "node:process";
import {
  SENDER,
  CATEGORY_LABEL,
  cleanCategories,
  eligibleDeals,
  fillUnsubscribe,
  londonDate,
  londonWeekday,
  renderDigest,
  selectDeals,
  unsubscribeUrl
} from "./deals-digest.mjs";

const BREVO = "https://api.brevo.com/v3";
const SAFETY_MARGIN = 10;

function arg(argv, name) {
  const eq = argv.find((a) => a.startsWith(name + "="));
  if (eq) return eq.slice(name.length + 1);
  const i = argv.indexOf(name);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : "";
}

function intEnv(value, fallback, min) {
  const n = Number(value);
  return Number.isInteger(n) && n >= min ? n : fallback;
}

export async function run(opts) {
  const env = opts.env || process.env;
  const argv = opts.argv || [];
  const fetchImpl = opts.fetch || globalThis.fetch;
  const now = opts.now || new Date();
  const out = [];
  const log = (line) => { out.push(line); if (!opts.quiet) console.log(line); };
  const err = (line) => { out.push(line); if (!opts.quiet) console.error(line); };
  const result = { exitCode: 0, sent: 0, failed: 0, skipped: {}, output: out, sentTo: [] };

  const dry = argv.includes("--dry-run");
  const testEmail = String(arg(argv, "--test-email") || "").trim();
  const previewOut = arg(argv, "--preview-out");
  const apiKey = env.BREVO_API_KEY || "";
  const sbUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const sbKey = env.SUPABASE_SECRET_KEY || "";
  const listId = intEnv(env.BREVO_LIST_ID, 3, 1);
  const runCap = intEnv(env.DIGEST_RUN_CAP, 200, 1);
  const dailyLimit = intEnv(env.DIGEST_DAILY_LIMIT, 300, 1);
  const maxDeals = intEnv(env.DIGEST_MAX_DEALS, 12, 1);
  const today = londonDate(now);

  const fail = (message) => { err(message); result.exitCode = 1; return result; };

  if (String(env.MINTFIND_DIGEST_ENABLED || "").toLowerCase() !== "true") {
    log("The deals email is off. Nothing was sent. Set MINTFIND_DIGEST_ENABLED=true and provide BREVO_API_KEY, SUPABASE_URL and SUPABASE_SECRET_KEY to switch it on.");
    return result;
  }
  if (!apiKey) return fail("BREVO_API_KEY is missing. Add it as a secret, not in a file.");
  if (!sbUrl || !sbKey) return fail("SUPABASE_URL and SUPABASE_SECRET_KEY are required.");
  if (testEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) return fail("--test-email is not a valid email address.");

  const onlyDays = String(env.DIGEST_ONLY_DAYS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (onlyDays.length && !onlyDays.includes(londonWeekday(now).toLowerCase())) {
    log("Today is " + londonWeekday(now) + " in London, and the deals email only goes out on " + onlyDays.join(" and ") + ". Nothing was sent.");
    return result;
  }

  async function supabase(pathName, options) {
    const res = await fetchImpl(sbUrl + "/rest/v1/" + pathName, {
      ...options,
      headers: {
        apikey: sbKey,
        Authorization: "Bearer " + sbKey,
        Accept: "application/json",
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...(options && options.headers)
      }
    });
    if (!res.ok) {
      const body = await res.text();
      const e = new Error("Supabase " + res.status + " on " + pathName.split("?")[0] + (body ? " (" + body.slice(0, 160) + ")" : ""));
      e.status = res.status;
      throw e;
    }
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  async function brevo(method, pathName, body) {
    const res = await fetchImpl(BREVO + pathName, {
      method,
      headers: { accept: "application/json", "content-type": "application/json", "api-key": apiKey },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    if (!res.ok) {
      const e = new Error("Brevo " + res.status + " on " + pathName.split("?")[0] + (text ? ": " + text.slice(0, 160) : ""));
      e.status = res.status;
      throw e;
    }
    return text ? JSON.parse(text) : null;
  }

  async function pages(pathBuilder, size) {
    const all = [];
    for (let offset = 0; offset < 100000; offset += size) {
      const batch = await pathBuilder(offset, size);
      all.push(...batch);
      if (batch.length < size) break;
    }
    return all;
  }

  /* 1. Deals ---------------------------------------------------------------- */
  let dealRows;
  try {
    dealRows = await supabase("deals?select=*&published=is.true&source=neq.seed&order=checked_at.desc&limit=1000");
  } catch (e) {
    return fail("Could not read deals. " + e.message);
  }
  const { deals, dropped } = eligibleDeals(dealRows, now, { ebayCampaignId: env.EBAY_CAMPAIGN_ID, ebayEmailDirectLinks: env.EBAY_EMAIL_DIRECT_LINKS });
  const droppedText = Object.entries(dropped).filter(([, n]) => n).map(([k, n]) => k + " " + n).join(", ");
  log("Deals: " + deals.length + " can go in the email (" + deals.filter((d) => d.amazon).length + " Amazon, " + deals.filter((d) => !d.amazon).length + " other)" + (droppedText ? "; left out: " + droppedText : "") + ".");

  if (previewOut) {
    const preview = fillUnsubscribe(renderDigest(selectDeals(deals, [], maxDeals), { now, categories: [] }), "https://mintfind.co.uk/unsubscribe/");
    writeFileSync(previewOut, preview.html);
    log("Wrote a preview of the email with all categories to " + previewOut + ".");
  }

  if (!deals.length) {
    log("No deal passes the site's rules today, so no email is sent. We never fill a gap with made-up deals.");
    return result;
  }

  /* 2. Test email: one real email to one address, nothing else ------------- */
  if (testEmail) {
    const rendered = fillUnsubscribe(renderDigest(selectDeals(deals, [], maxDeals), { now, categories: [] }), "https://mintfind.co.uk/unsubscribe/");
    if (dry) {
      log("Dry run: would send one test email with " + selectDeals(deals, [], maxDeals).length + " deal(s). Nothing was sent.");
      return result;
    }
    try {
      await sendOne(testEmail, "[Test] " + rendered.subject, rendered, null);
      result.sent = 1;
      log("Sent one test email. The subscriber list was not touched and nothing was recorded.");
    } catch (e) {
      return fail("The test email failed. " + e.message);
    }
    return result;
  }

  /* 3. Recipients: Supabase (consent, unsubscribe) and Brevo (list, blocks) - */
  let subscribers;
  let contacts;
  try {
    subscribers = await pages(
      (offset, size) => supabase("subscribers?select=id,email,unsubscribe_token,categories,consent_at&status=eq.confirmed&confirmed_at=not.is.null&unsubscribed_at=is.null&order=consent_at.asc&limit=" + size + "&offset=" + offset),
      1000
    );
  } catch (e) {
    return fail("Could not read subscribers. " + e.message);
  }
  try {
    contacts = await pages(
      async (offset, size) => {
        const data = await brevo("GET", "/contacts/lists/" + listId + "/contacts?limit=" + size + "&offset=" + offset + "&sort=asc");
        return Array.isArray(data && data.contacts) ? data.contacts : [];
      },
      500
    );
  } catch (e) {
    return fail("Could not read Brevo list " + listId + ", so nothing was sent (we never email anyone we cannot check). " + e.message);
  }
  const brevoByEmail = new Map(contacts.map((c) => [String(c.email || "").toLowerCase(), c]));

  const skipped = { not_on_brevo_list: 0, brevo_blocked: 0, brevo_unsubscribed: 0, no_matching_deals: 0, already_sent_today: 0 };
  const eligible = [];
  for (const s of subscribers) {
    const c = brevoByEmail.get(String(s.email || "").toLowerCase());
    if (!c || !(Array.isArray(c.listIds) ? c.listIds.indexOf(listId) !== -1 : true)) { skipped.not_on_brevo_list++; continue; }
    if (c.emailBlacklisted === true) { skipped.brevo_blocked++; continue; }
    if (Array.isArray(c.listUnsubscribed) && c.listUnsubscribed.indexOf(listId) !== -1) { skipped.brevo_unsubscribed++; continue; }
    const categories = cleanCategories(s.categories);
    const chosen = selectDeals(deals, categories, maxDeals);
    if (!chosen.length) { skipped.no_matching_deals++; continue; }
    eligible.push({ id: s.id, email: s.email, token: s.unsubscribe_token, categories, chosen, consent_at: s.consent_at });
  }

  /* 4. Already sent today, fairness, and the daily cap ---------------------- */
  const since24h = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
  const fourDaysAgo = londonDate(new Date(now.getTime() - 4 * 24 * 3600 * 1000));
  let sentToday = new Set();
  let lastSent = new Map();
  let usedLast24h = 0;
  let ledgerMissing = false;
  try {
    const recent = await supabase("digest_sends?select=subscriber_id,send_date,claimed_at&send_date=gte." + fourDaysAgo + "&limit=5000");
    for (const r of recent || []) {
      if (r.send_date === today) sentToday.add(r.subscriber_id);
      if (!lastSent.has(r.subscriber_id) || lastSent.get(r.subscriber_id) < r.send_date) lastSent.set(r.subscriber_id, r.send_date);
      if (r.claimed_at >= since24h) usedLast24h++;
    }
  } catch (e) {
    if (e.status === 404 || /PGRST205|42P01/.test(e.message)) ledgerMissing = true;
    else return fail("Could not read the send record. " + e.message);
  }
  if (ledgerMissing) {
    if (!dry) return fail("The digest_sends table does not exist yet, so nothing was sent. Apply supabase/migrations/20261211120000_digest_sends.sql first.");
    log("Note: the digest_sends table does not exist yet. Apply supabase/migrations/20261211120000_digest_sends.sql before the first real send.");
  }
  try {
    const confirms = await supabase("subscribers?select=id&confirm_sent_at=gte." + encodeURIComponent(since24h) + "&limit=1000");
    usedLast24h += Array.isArray(confirms) ? confirms.length : 0;
  } catch (e) {
    return fail("Could not count today's confirmation emails. " + e.message);
  }

  const queue = eligible.filter((r) => {
    if (sentToday.has(r.id)) { skipped.already_sent_today++; return false; }
    return true;
  });
  /* People who did not get the previous edition go first if the cap bites. */
  queue.sort((a, b) => String(lastSent.get(a.id) || "").localeCompare(String(lastSent.get(b.id) || "")) || String(a.consent_at).localeCompare(String(b.consent_at)));

  const room = Math.max(0, Math.min(runCap, dailyLimit - SAFETY_MARGIN - usedLast24h));
  const batch = queue.slice(0, room);
  const overCap = queue.length - batch.length;
  result.skipped = skipped;

  const skippedText = Object.entries(skipped).filter(([, n]) => n).map(([k, n]) => k.replace(/_/g, " ") + " " + n).join(", ");
  log("Subscribers: " + subscribers.length + " confirmed in Supabase, " + contacts.length + " on Brevo list " + listId + "; " + queue.length + " to email" + (skippedText ? "; skipped: " + skippedText : "") + ".");
  log("Cap: " + usedLast24h + " email(s) already used in the last 24 hours, room for " + room + " (run cap " + runCap + ", daily limit " + dailyLimit + ", safety margin " + SAFETY_MARGIN + ").");
  const perCategory = {};
  for (const r of batch) {
    const key = r.categories.length ? r.categories.map((k) => CATEGORY_LABEL[k]).join(" + ") : "All categories";
    perCategory[key] = (perCategory[key] || 0) + 1;
  }
  for (const [key, n] of Object.entries(perCategory)) log("  " + n + " x " + key);
  if (overCap > 0) log("::warning::" + overCap + " subscriber(s) were not reached today because of the email cap. Run the workflow again after the cap allows, or they go first next time.");

  if (dry) {
    log("Dry run: would send " + batch.length + " email(s). Nothing was sent, claimed or recorded.");
    result.wouldSend = batch.length;
    return result;
  }
  if (!batch.length) {
    log("Nobody to email. Done.");
    return result;
  }

  /* 5. Send ------------------------------------------------------------------ */
  const renderedBySet = new Map();
  let consecutiveFailures = 0;
  for (const r of batch) {
    const key = r.chosen.map((d) => d.id).join(",") + "|" + r.categories.join(",");
    if (!renderedBySet.has(key)) renderedBySet.set(key, renderDigest(r.chosen, { now, categories: r.categories }));
    const rendered = fillUnsubscribe(renderedBySet.get(key), unsubscribeUrl(r.token));
    let claimed;
    try {
      claimed = await supabase("digest_sends?on_conflict=subscriber_id,send_date", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify({ subscriber_id: r.id, send_date: today, deal_count: r.chosen.length })
      });
    } catch (e) {
      result.failed++;
      err("Could not claim one send, so it was skipped: " + e.message);
      if (++consecutiveFailures >= 3) { err("Three problems in a row. Stopping."); break; }
      continue;
    }
    if (!Array.isArray(claimed) || !claimed.length) { skipped.already_sent_today++; continue; }
    try {
      await sendOne(r.email, rendered.subject, rendered, r.token);
    } catch (e) {
      result.failed++;
      err("Could not send one email (" + String(r.id).slice(0, 8) + "): " + e.message);
      /* A definite refusal from Brevo means nothing was sent: free the claim so a re-run can try again.
         A network error is ambiguous, so the claim stays and that person is not emailed twice. */
      if (e.status) {
        try { await supabase("digest_sends?subscriber_id=eq." + encodeURIComponent(r.id) + "&send_date=eq." + today, { method: "DELETE" }); } catch (e2) { /* leave the claim */ }
      }
      if (e.status === 429 || ++consecutiveFailures >= 3) { err("Stopping after a Brevo problem."); break; }
      continue;
    }
    consecutiveFailures = 0;
    result.sent++;
    result.sentTo.push(r.id);
    try {
      await supabase("digest_sends?subscriber_id=eq." + encodeURIComponent(r.id) + "&send_date=eq." + today, {
        method: "PATCH",
        body: JSON.stringify({ sent_at: new Date().toISOString() })
      });
    } catch (e) {
      err("Sent, but could not mark it as sent (the claim still stops a second email): " + e.message);
    }
    await (opts.pause ? opts.pause(150) : new Promise((resolve) => setTimeout(resolve, 150)));
  }

  log("Done. Sent " + result.sent + (result.failed ? ", failed " + result.failed : "") + (skipped.already_sent_today ? ", already sent today " + skipped.already_sent_today : "") + ".");
  if (result.failed) result.exitCode = 1;
  return result;

  async function sendOne(email, subject, rendered, token) {
    const unsub = token ? unsubscribeUrl(token) : "https://mintfind.co.uk/unsubscribe/";
    await brevo("POST", "/smtp/email", {
      sender: SENDER,
      to: [{ email }],
      subject,
      htmlContent: rendered.html,
      textContent: rendered.text,
      tags: ["mintfind-digest"],
      headers: { "List-Unsubscribe": "<" + unsub + ">, <mailto:" + SENDER.email + "?subject=Unsubscribe>" }
    });
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const result = await run({ argv: process.argv.slice(2) });
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      const { appendFileSync } = await import("node:fs");
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### Deals email\n\n" + result.output.filter((l) => !l.startsWith("::")).map((l) => "- " + l).join("\n") + "\n");
    } catch (e) { /* summary is optional */ }
  }
  process.exit(result.exitCode);
}
