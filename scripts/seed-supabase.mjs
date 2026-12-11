#!/usr/bin/env node
/* Copy the hand-kept shortlist (assets/shortlist/items.json) into the Supabase deals table.

   It never invents anything: every price, date and link comes from items.json as it is.
   Rows are matched by slug. An older manual row with the same retailer link and no slug
   is given the slug and updated, so nothing is listed twice.

   Usage (from the repository root):
     node scripts/seed-supabase.mjs              Print the SQL. Paste it into the Supabase
                                                 SQL editor to run it. Nothing is sent.
     node scripts/seed-supabase.mjs --json       Print the rows as JSON, for a check.
     node scripts/seed-supabase.mjs --apply      Write the rows through the Supabase API.
                                                 Needs SUPABASE_URL and SUPABASE_SECRET_KEY
                                                 (the secret or service_role key) in the
                                                 environment. The key is never printed.

   Run the live-deals migration (supabase/migrations) first. */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ITEMS = path.join(ROOT, "assets", "shortlist", "items.json");
const SITE_ORIGIN = "https://mintfind.co.uk";

/* The nine locked category names, and the key the database stores. */
export const CATEGORY_KEYS = {
  "Clothing & Shoes": "clothing",
  "Home & Furniture": "home",
  "Electricals": "electricals",
  "Jewellery & Watches": "jewellery",
  "Outdoor & Camping": "outdoor",
  "Travel & Holiday": "travel",
  "Sports & Fitness": "sports",
  "Beauty & Hair": "beauty",
  "Office": "office"
};

/* Who a deal is for. Blank means "not set": the deal shows under All only. Unisex shows
   under both Men and Women. The legacy value kids shows under both Boys and Girls. */
export const GENDERS = ["men", "women", "boys", "girls", "baby", "kids", "unisex"];

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/* "5 Dec 2026", "5 December 2026" or "2026-12-05", anywhere in the text, as YYYY-MM-DD. */
export function isoDay(value) {
  if (value == null || value === "") return null;
  const s = String(value);
  let m = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/\b(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})\b/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (!mon) return null;
    return `${m[3]}-${String(mon).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
  }
  return null;
}

/* A full timestamp is kept as given. A date only becomes midday UTC, which
   stays on the same London calendar day all year round. */
export function checkTime(value) {
  if (value == null || value === "") return null;
  const s = String(value).trim();
  const ts = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?(Z|[+-]\d{2}:\d{2})?$/);
  if (ts) return `${ts[1]}T${ts[2]}${ts[3] || ":00"}${ts[4] || "Z"}`;
  const day = isoDay(s);
  return day ? `${day}T12:00:00Z` : null;
}

function money(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Not a price: ${v}`);
  return Math.round(n * 100) / 100;
}

function isAmazon(item) {
  const r = String(item.retailer || "").trim().toLowerCase();
  return r.startsWith("amazon") || /(^|\.)amazon\.co\.uk$|^amzn\.eu$/i.test(hostOf(item.url));
}
function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; }
}

/* One items.json entry as a deals row. Throws on anything that would break a rule. */
export function toRow(item) {
  if (!item.slug) throw new Error("Every item needs a slug");
  const category = CATEGORY_KEYS[item.category];
  if (!category) throw new Error(`${item.slug}: unknown category "${item.category}"`);
  const condition = item.condition === "used" ? "used" : "new";
  const amazon = isAmazon(item);
  const checkedAt = checkTime(item.checked_at || item.checked);
  if (!checkedAt) throw new Error(`${item.slug}: no check date`);
  let image = String(item.image || "").trim();
  if (image.startsWith("/")) image = SITE_ORIGIN + image;
  if (amazon) image = "";

  const gender = item.gender == null || item.gender === "" ? null : String(item.gender).trim().toLowerCase();
  if (gender !== null && !GENDERS.includes(gender)) throw new Error(`${item.slug}: gender must be one of ${GENDERS.join(", ")} (or left out)`);

  const row = {
    slug: item.slug,
    title: item.title,
    brand: item.brand || null,
    retailer: item.retailer || null,
    category,
    gender,
    condition,
    affiliate_url: item.url || null,
    share_url: item.share_url || null,
    asin: item.asin || null,
    image_url: image || null,
    /* Amazon: no prices are stored or shown (Associates rules). */
    sale_price: amazon ? null : money(item.now_price_gbp),
    original_price: amazon ? null : money(item.was_price_gbp),
    discount_percent: amazon ? null : (item.percent_off == null ? null : Number(item.percent_off)),
    hide_price: amazon || item.hide_price === true,
    affiliate: typeof item.affiliate === "boolean" ? item.affiliate : null,
    rrp: item.rrp === true,
    ref_label: item.ref_label || null,
    ref_caption: item.ref_caption || null,
    condition_label: item.condition_label || null,
    seller_name: item.seller || item.seller_name || null,
    seller_type: item.seller_type || null,
    postage: money(item.postage),
    checked_at: checkedAt,
    published: true,
    expires_at: null,
    new_price_gbp: null,
    new_delivery_gbp: null,
    new_retailer: null,
    new_url: null,
    new_checked_at: null,
    travel_type: null,
    travel_key: null,
    destination: null,
    stay_from: null,
    stay_to: null,
    nights: null,
    price_per_person: null,
    travel_total_gbp: null,
    party_size: null,
    included: null,
    departure_airport: null,
    usual_price_gbp: null,
    usual_source_name: null,
    usual_source_url: null,
    usual_checked_at: null,
    usual_history_from: null
  };
  if (row.rrp) throw new Error(`${item.slug}: RRP comparisons are not listed`);
  const travelType = item.travel_type == null || item.travel_type === "" ? null : String(item.travel_type).trim().toLowerCase();
  if (travelType && !["hotel", "flight", "holiday"].includes(travelType)) {
    throw new Error(`${item.slug}: travel_type must be hotel, flight or holiday`);
  }
  if (travelType) {
    row.travel_type = travelType;
    row.travel_key = item.travel_key || item.slug;
    row.destination = item.destination || null;
    row.stay_from = item.stay_from || item.check_in || null;
    row.stay_to = item.stay_to || item.check_out || null;
    row.nights = item.nights == null ? null : Number(item.nights);
    row.price_per_person = money(item.price_per_person);
    row.travel_total_gbp = money(item.travel_total_gbp != null ? item.travel_total_gbp : item.total_price);
    row.party_size = item.party_size == null ? null : Number(item.party_size);
    row.included = item.included || null;
    row.departure_airport = item.departure_airport || item.departure || null;
    row.usual_price_gbp = money(item.usual_price != null ? item.usual_price : item.usual_price_gbp);
    row.usual_source_name = item.usual_source_name || item.retailer || null;
    row.usual_source_url = item.usual_source_url || null;
    row.usual_checked_at = checkTime(item.usual_checked_at || item.usual_checked);
    row.usual_history_from = checkTime(item.usual_history_from);
    const headline = row.price_per_person != null ? row.price_per_person : row.sale_price;
    if (!row.usual_price_gbp || !row.usual_source_name || !row.usual_source_url || !row.usual_checked_at || !row.usual_history_from || !row.stay_from || !row.stay_to) {
      throw new Error(`${item.slug}: a travel deal needs usual_price, usual_source_name, usual_source_url, usual_checked_at, usual_history_from, stay_from and stay_to`);
    }
    if (headline == null || headline >= row.usual_price_gbp || ((row.usual_price_gbp - headline) / row.usual_price_gbp) * 100 < 20) {
      throw new Error(`${item.slug}: a travel deal must be at least 20% below the 30-day usual price`);
    }
    const from = new Date(row.usual_history_from);
    const checked = new Date(row.usual_checked_at);
    if (!isFinite(from.getTime()) || !isFinite(checked.getTime()) || (checked - from) < 30 * 24 * 3600 * 1000) {
      throw new Error(`${item.slug}: a travel deal needs at least 30 days of recorded price checks before it can be listed`);
    }
  }

  const c = item.used_compare;
  if (condition === "used") {
    if (!c) throw new Error(`${item.slug}: a used deal needs used_compare`);
    row.new_price_gbp = money(c.new_price_gbp);
    row.new_delivery_gbp = money(c.delivery);
    row.new_retailer = c.retailer || null;
    row.new_url = c.url || null;
    row.new_checked_at = checkTime(c.checked);
    if (!row.new_price_gbp || !row.new_retailer || !row.new_url || !row.new_checked_at) {
      throw new Error(`${item.slug}: used_compare needs new_price_gbp, retailer, url and checked`);
    }
  }
  return row;
}

export function evidenceOf(item) {
  const e = item.evidence;
  if (!e || typeof e !== "object") return null;
  return {
    checked_at: checkTime(e.checked_at) || checkTime(item.checked_at || item.checked),
    used_price_seen: money(e.used_price_seen),
    new_price_seen: money(e.new_price_seen),
    postage_seen: money(e.postage_seen),
    screenshot: e.screenshot || null,
    notes: e.notes || null
  };
}

const DEFAULT_AMAZON_SHORTLIST = "/workspace/mintfind-deals/amazon-shortlist-2026-12-07.json";

/* Private Amazon evidence: prices and Camel notes from the Deal Scout file.
   Never written to the public deals row or to items.json. */
/* Later Amazon batches are kept in their own private evidence files, so the 7 Dec
   file (and the evidence for the deals already listed) stays as it is. Set
   AMAZON_SHORTLIST_EXTRA to a comma-separated list to point somewhere else. */
const EXTRA_AMAZON_SHORTLISTS = [
  "/workspace/patches/amazon-2026-12-11-batch1-evidence.json",
  "/workspace/patches/amazon-2026-12-11-batch2-evidence.json"
];

function readScout(p) {
  try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; }
}
function scoutRows(data) {
  if (!data) return [];
  return Array.isArray(data) ? data : data.deals || [];
}
function loadAmazonScout() {
  const base = readScout(process.env.AMAZON_SHORTLIST || DEFAULT_AMAZON_SHORTLIST);
  const extraPaths = process.env.AMAZON_SHORTLIST_EXTRA != null
    ? process.env.AMAZON_SHORTLIST_EXTRA.split(",").map((s) => s.trim()).filter(Boolean)
    : EXTRA_AMAZON_SHORTLISTS;
  const extra = extraPaths.flatMap((p) => scoutRows(readScout(p)));
  if (!extra.length) return base;
  // Later batches win for the same ASIN.
  const byAsin = new Map();
  for (const row of [...scoutRows(base), ...extra]) {
    if (row && row.asin) byAsin.set(String(row.asin).toUpperCase(), row);
  }
  return { deals: [...byAsin.values()] };
}

export function amazonEvidence(item, scout) {
  if (!item || !item.asin || !scout) return null;
  const deals = Array.isArray(scout) ? scout : scout.deals || [];
  const row = deals.find((d) => String(d.asin || "").toUpperCase() === String(item.asin).toUpperCase());
  if (!row) return null;
  const price = row.live_price != null ? row.live_price : row.price;
  const seller = row.seller || row["seller/dispatch"];
  const ev = String(row.evidence || "");
  const shot = (ev.match(/evidence\/[^\s,)]+?\.png/) || [])[0] || (row.asin ? `evidence/big_${row.asin}_3m.png` : null);
  const filesNote = ev.includes("evidence/")
    ? `Scout files: ${ev}.`
    : `Scout files: evidence/pg_${row.asin}.html and evidence/big_${row.asin}_3m.png in mintfind-deals.`;
  const notes = [
    price != null ? `Live Amazon price seen: £${price}.` : null,
    row.reference_price != null ? `Reference price used: £${row.reference_price}${row.pct_off != null ? ` (${row.pct_off}% off)` : ""}.` : null,
    seller ? `Seller: ${seller}.` : null,
    row.stock ? `Stock: ${row.stock}.` : null,
    row.reference_source || null,
    row.reason || null,
    ev && !ev.includes("evidence/") ? ev : null,
    row.live_check_note || null,
    filesNote
  ].filter(Boolean).join(" ");
  return {
    checked_at: checkTime(item.checked_at || item.checked) || checkTime(row.checked_at),
    used_price_seen: money(price),
    new_price_seen: money(row.reference_price),
    postage_seen: null,
    screenshot: shot,
    notes
  };
}

function lit(v) {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return String(v);
  return "'" + String(v).replace(/'/g, "''") + "'";
}

/* Columns refreshed on every run. source, external_id and created_at are left alone,
   and so are the app's extra fields (subcategory, item_type and so on). gender is handled
   on its own below: it is only written when items.json sets it, so a value set in the
   database is never wiped by a blank. */
const UPDATE_COLUMNS = [
  "title", "brand", "retailer", "category", "condition", "affiliate_url", "share_url", "asin",
  "image_url", "sale_price", "original_price", "discount_percent", "hide_price", "affiliate", "rrp",
  "ref_label", "ref_caption", "condition_label", "seller_name", "seller_type", "postage",
  "checked_at", "published", "expires_at", "new_price_gbp", "new_delivery_gbp", "new_retailer",
  "new_url", "new_checked_at",
  "travel_type", "travel_key", "destination", "stay_from", "stay_to", "nights",
  "price_per_person", "travel_total_gbp", "party_size", "included", "departure_airport",
  "usual_price_gbp", "usual_source_name", "usual_source_url", "usual_checked_at", "usual_history_from"
];

export function toSql(items) {
  const scout = loadAmazonScout();
  const out = ["-- MintFind: copy assets/shortlist/items.json into public.deals.", "-- Made by scripts/seed-supabase.mjs. Every value comes from items.json. Amazon prices go only to deal_evidence.", "begin;", ""];
  for (const item of items) {
    const row = toRow(item);
    const cols = ["slug", ...UPDATE_COLUMNS, "source", "external_id"];
    const withGender = row.gender !== null;
    if (withGender) cols.splice(cols.indexOf("source"), 0, "gender");
    const vals = cols.map((c) => c === "source" ? lit("manual") : c === "external_id" ? lit("site-" + row.slug) : lit(row[c]));
    const updates = UPDATE_COLUMNS.concat(withGender ? ["gender"] : []);
    out.push(`-- ${row.slug}`);
    out.push(`update public.deals set slug = ${lit(row.slug)} where slug is null and source = 'manual' and affiliate_url = ${lit(row.affiliate_url)} and not exists (select 1 from public.deals where slug = ${lit(row.slug)});`);
    out.push(`insert into public.deals (${cols.join(", ")})\nvalues (${vals.join(", ")})\non conflict (slug) do update set ${updates.map((c) => `${c} = excluded.${c}`).join(", ")};`);
    const ev = evidenceOf(item) || (isAmazon(item) ? amazonEvidence(item, scout) : null);
    if (ev) {
      out.push(`insert into public.deal_evidence (deal_id, checked_at, used_price_seen, new_price_seen, postage_seen, screenshot, notes)\nselect id, ${lit(ev.checked_at)}, ${lit(ev.used_price_seen)}, ${lit(ev.new_price_seen)}, ${lit(ev.postage_seen)}, ${lit(ev.screenshot)}, ${lit(ev.notes)} from public.deals where slug = ${lit(row.slug)}\nand not exists (select 1 from public.deal_evidence e join public.deals d on d.id = e.deal_id where d.slug = ${lit(row.slug)} and e.checked_at = ${lit(ev.checked_at)});`);
    }
    out.push("");
  }
  out.push("commit;");
  return out.join("\n") + "\n";
}

async function api(base, key, method, pathAndQuery, body, prefer) {
  const headers = { apikey: key, "Content-Type": "application/json", Accept: "application/json" };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${base}/rest/v1/${pathAndQuery}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${pathAndQuery.split("?")[0]} answered ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function apply(items) {
  const scout = loadAmazonScout();
  const base = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SECRET_KEY first.");
  const enc = encodeURIComponent;
  for (const item of items) {
    const row = toRow(item);
    if (row.gender === null) delete row.gender;
    let found = await api(base, key, "GET", `deals?select=id&slug=eq.${enc(row.slug)}`);
    if (!found.length && row.affiliate_url) {
      found = await api(base, key, "GET", `deals?select=id&slug=is.null&source=eq.manual&affiliate_url=eq.${enc(row.affiliate_url)}&limit=1`);
    }
    let id;
    if (found.length) {
      id = found[0].id;
      await api(base, key, "PATCH", `deals?id=eq.${id}`, { ...row }, "return=minimal");
      console.log(`updated  ${row.slug}`);
    } else {
      const made = await api(base, key, "POST", "deals?select=id", { ...row, source: "manual", external_id: `site-${row.slug}` }, "return=representation");
      id = made[0].id;
      console.log(`added    ${row.slug}`);
    }
    const ev = evidenceOf(item) || (isAmazon(item) ? amazonEvidence(item, scout) : null);
    if (ev) await api(base, key, "POST", "deal_evidence", { deal_id: id, ...ev }, "return=minimal");
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const items = JSON.parse(readFileSync(process.argv.find((a) => a.endsWith(".json")) || ITEMS, "utf8"));
  const mode = process.argv.includes("--apply") ? "apply" : process.argv.includes("--json") ? "json" : "sql";
  try {
    if (mode === "json") console.log(JSON.stringify(items.map(toRow), null, 2));
    else if (mode === "sql") process.stdout.write(toSql(items));
    else await apply(items);
  } catch (err) {
    console.error(String(err && err.message || err));
    process.exit(1);
  }
}
