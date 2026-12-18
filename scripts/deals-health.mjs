#!/usr/bin/env node
/* MintFind scheduled deal checks. Run by .github/workflows/deal-checks.yml, off the box.

   1. Expire: marks published deals whose price check (or, for used deals, the new-price
      check) is more than 7 London calendar days old. The site already hides them through
      the database rule; this records when and why.
   2. Dead links: a deal whose page answers 404 or 410 is unpublished, including eBay.
      Amazon is still skipped (its pages block this check). Other answers (for example
      403 from a bot blocker) are only noted, never acted on.
   3. Discount floors: unpublishes a hotel, flight or holiday deal that is no longer
      15% below its 30-day usual price, or a product deal (with a stored percentage)
      that is no longer 15% off. Amazon cards have no stored percentage and are skipped.
   4. Alerts: exits with an error, so GitHub emails the account owner, when
      - the database cannot be reached or a step fails, or
      - EXPECT_DAILY_DEALS is "true" and no deal was added or re-checked in the last 24 hours, or
      - EXPECT_DAILY_DEALS is "true" and the site has no deals to show.

   Environment:
     SUPABASE_URL          https://<project>.supabase.co
     SUPABASE_SECRET_KEY   secret (or service_role) key. Never printed.
     EXPECT_DAILY_DEALS    "true" once the eBay and Awin importer runs every day.
     DRY_RUN               "true" to report what would change without changing it.
     CHECK_TIME            testing only: pretend it is this time (ISO), for example 2026-12-14T09:00:00Z.
*/

const BASE = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const EXPECT_DAILY = String(process.env.EXPECT_DAILY_DEALS || "").toLowerCase() === "true";
const DRY = String(process.env.DRY_RUN || "").toLowerCase() === "true";
const MAX_AGE_DAYS = 7;
const LINK_TIMEOUT_MS = 15000;
const SKIP_LINK_HOSTS = /(^|\.)(amazon\.co\.uk|amazon\.com|amzn\.eu)$/i;

/* Amazon pages block a simple fetch. eBay item pages are checked: a 404 or 410 unpublishes the deal. */
export function shouldCheckLink(url) {
  let host = "";
  try { host = new URL(url).hostname; } catch { return false; }
  return !SKIP_LINK_HOSTS.test(host);
}

const problems = [];
const notes = [];
const summary = [];

function londonDay(date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/* Start of the London day MAX_AGE_DAYS ago, as an ISO time. Same rule as the database. */
export function freshCutoff(now = new Date()) {
  const [y, m, d] = londonDay(now).split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1, d - MAX_AGE_DAYS, 0, 0, 0));
  // London is UTC+0 or UTC+1. Find the UTC instant of London midnight on that day.
  for (const offsetHours of [0, -1]) {
    const t = new Date(target.getTime() + offsetHours * 3600000);
    if (londonDay(t) === target.toISOString().slice(0, 10) && londonDay(new Date(t.getTime() - 1)) !== londonDay(t)) return t.toISOString();
  }
  return target.toISOString();
}

/* Values inside or=(...) are quoted, so the dots and colons in a time are read as a value. */
const v = (x) => `"${x}"`;

async function api(method, pathAndQuery, body, prefer) {
  const headers = { apikey: KEY, Accept: "application/json", "Content-Type": "application/json" };
  if (KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${KEY}`;
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${BASE}/rest/v1/${pathAndQuery}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${pathAndQuery.split("?")[0]} answered ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function expireStale(now) {
  const cutoff = freshCutoff(now);
  const stale = `or=(checked_at.lt.${v(cutoff)},and(condition.eq.used,or(new_checked_at.is.null,new_checked_at.lt.${v(cutoff)})))`;
  const filter = `published=is.true&expires_at=is.null&source=neq.seed&${stale}`;
  const rows = await api("GET", `deals?select=id,slug,title,checked_at&${filter}`);
  summary.push(`Stale deals to expire (checked before ${cutoff}): ${rows.length}`);
  if (rows.length && !DRY) {
    await api("PATCH", `deals?${filter}`, { expires_at: now.toISOString(), expired_reason: `Price not checked within ${MAX_AGE_DAYS} days` }, "return=minimal");
  }
  rows.slice(0, 20).forEach((r) => notes.push(`expired: ${r.slug || r.id} (checked ${r.checked_at})`));
}

async function checkLinks(now) {
  const cutoff = freshCutoff(now);
  const rows = await api("GET", `deals?select=id,slug,affiliate_url&published=is.true&source=neq.seed&checked_at=gte.${cutoff}&or=(expires_at.is.null,expires_at.gt.${v(now.toISOString())})&limit=500`);
  let checked = 0, gone = 0;
  for (const r of rows) {
    if (!shouldCheckLink(r.affiliate_url)) continue;
    checked++;
    let status = 0;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), LINK_TIMEOUT_MS);
      const res = await fetch(r.affiliate_url, { method: "GET", redirect: "follow", signal: ctrl.signal, headers: { "User-Agent": "MintFind deal checker (+https://mintfind.co.uk/how-we-price/)" } });
      clearTimeout(t);
      status = res.status;
      try { await res.body?.cancel(); } catch {}
    } catch (e) {
      notes.push(`link not reached: ${r.slug || r.id} (${e.name})`);
      continue;
    }
    if (status === 404 || status === 410) {
      gone++;
      notes.push(`retailer page gone (${status}): ${r.slug || r.id}`);
      if (!DRY) await api("PATCH", `deals?id=eq.${r.id}`, { published: false, expired_reason: `Retailer page answered ${status} on ${londonDay(now)}` }, "return=minimal");
    } else if (status >= 400) {
      notes.push(`link answered ${status}, left as it is: ${r.slug || r.id}`);
    }
  }
  summary.push(`Retailer links checked: ${checked}, gone and unpublished: ${gone}`);
}

async function checkDiscountFloors(now) {
  const cutoff = freshCutoff(now);
  const travelCols = "id,slug,category,travel_type,hide_price,discount_percent,sale_price,price_per_person,usual_price_gbp,usual_checked_at,usual_history_from,condition";
  const basicCols = "id,slug,category,hide_price,discount_percent,sale_price,condition";
  const q = (cols) => `deals?select=${cols}&published=is.true&source=neq.seed&checked_at=gte.${cutoff}&or=(expires_at.is.null,expires_at.gt.${v(now.toISOString())})&limit=1000`;
  let rows;
  try {
    rows = await api("GET", q(travelCols));
  } catch (e) {
    notes.push(`Travel columns not on the database yet (${String(e && e.message || e).slice(0, 120)}). Checking the 15% floor only.`);
    rows = await api("GET", q(basicCols));
  }
  const travelTypes = new Set(["hotel", "flight", "holiday"]);
  let travelFail = 0, otherFail = 0;
  for (const r of rows) {
    const travel = travelTypes.has(String(r.travel_type || "").toLowerCase());
    if (travel) {
      const price = Number(r.price_per_person != null ? r.price_per_person : r.sale_price);
      const usual = Number(r.usual_price_gbp);
      const pct = (isFinite(usual) && usual > 0 && isFinite(price)) ? ((usual - price) / usual) * 100 : Number(r.discount_percent);
      const historyFrom = r.usual_history_from ? new Date(r.usual_history_from) : null;
      const usualChecked = r.usual_checked_at ? new Date(r.usual_checked_at) : null;
      const spanOk = historyFrom && usualChecked && (usualChecked - historyFrom) >= 30 * 24 * 3600 * 1000;
      if (!isFinite(pct) || pct < 15 || !spanOk) {
        travelFail++;
        notes.push(`travel deal below 15% or missing 30-day usual price: ${r.slug || r.id}`);
        if (!DRY) await api("PATCH", `deals?id=eq.${r.id}`, { published: false, expired_reason: `Travel deal no longer 15% below the 30-day usual price on ${londonDay(now)}` }, "return=minimal");
      }
      continue;
    }
    if (r.hide_price === true || r.discount_percent == null) continue;
    if (Number(r.discount_percent) < 15) {
      otherFail++;
      notes.push(`deal below 15%: ${r.slug || r.id} (${r.discount_percent}%)`);
      if (!DRY) await api("PATCH", `deals?id=eq.${r.id}`, { published: false, expired_reason: `Deal no longer 15% off on ${londonDay(now)}` }, "return=minimal");
    }
  }
  summary.push(`Discount floor: travel below 15% unpublished ${travelFail}, other deals below 15% unpublished ${otherFail}`);
}

async function checkFlow(now) {
  const since = new Date(now.getTime() - 24 * 3600000).toISOString();
  /* New or re-checked only. Expiry bookkeeping also changes updated_at, so it is not counted. */
  const recent = await api("GET", `deals?select=id&source=neq.seed&or=(created_at.gte.${v(since)},checked_at.gte.${v(since)})&limit=1000`);
  const cutoff = freshCutoff(now);
  const showing = await api("GET", `deals?select=id,condition,new_checked_at&published=is.true&source=neq.seed&checked_at=gte.${cutoff}&or=(expires_at.is.null,expires_at.gt.${v(now.toISOString())})&limit=1000`);
  const visible = showing.filter((r) => r.condition !== "used" || (r.new_checked_at && r.new_checked_at >= cutoff)).length;
  summary.push(`Deals added or re-checked in the last 24 hours: ${recent.length}`);
  summary.push(`Deals the site can show now: ${visible}`);
  if (EXPECT_DAILY && recent.length === 0) problems.push("No deals were added or re-checked in the last 24 hours. Check the importer run and the eBay and Awin keys.");
  if (EXPECT_DAILY && visible === 0) problems.push("The site has no deals to show.");
  if (!EXPECT_DAILY && visible === 0) notes.push("The site has no deals to show (alerts for this start once EXPECT_DAILY_DEALS is true).");
}

async function main() {
  if (!BASE || !KEY) {
    console.error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set (as GitHub Actions secrets).");
    process.exit(1);
  }
  /* CHECK_TIME is only for testing the rules against another date. */
  const now = process.env.CHECK_TIME ? new Date(process.env.CHECK_TIME) : new Date();
  const steps = [["expire", expireStale], ["links", checkLinks], ["floors", checkDiscountFloors], ["flow", checkFlow]];
  for (const [name, fn] of steps) {
    try { await fn(now); } catch (e) { problems.push(`Step "${name}" failed: ${String(e && e.message || e)}`); }
  }
  const lines = [`MintFind deal checks, ${now.toISOString()}${DRY ? " (dry run: nothing changed)" : ""}`, ...summary.map((s) => `- ${s}`)];
  if (notes.length) lines.push("", "Notes:", ...notes.map((n) => `- ${n}`));
  if (problems.length) lines.push("", "PROBLEMS:", ...problems.map((p) => `- ${p}`));
  const text = lines.join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, text.replace(/^MintFind/, "## MintFind") + "\n");
  }
  if (problems.length) {
    problems.forEach((p) => console.log(`::error::${p}`));
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
