#!/usr/bin/env node
/* Fill emails/weekly.html from real shortlist deals that were checked
   within the last 7 days. The filename is kept; the campaign is sent
   on Mondays and Thursdays. It never invents a deal, a price or a date.
   Deals are grouped by category, and deal links carry UTM tags.

   Usage (from the repository root):
     node scripts/build-weekly-email.mjs
     node scripts/build-weekly-email.mjs --json path/to/items.json
     node scripts/build-weekly-email.mjs --limit 6 --out emails/weekly.html
     node scripts/build-weekly-email.mjs --category office

   Deals come from assets/shortlist/items.json unless --json is given.
   Amazon cards are included without a price or an image. If fewer than
   the limit are still fresh, only those are used. If none are fresh,
   the email says so honestly and still writes a valid file.
*/

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ebayEmailDirectLinks } from "./deals-digest.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://mintfind.co.uk";
const MAX_AGE_DAYS = 7;
const CONSENT_UNSUB = SITE + "/privacy/#newsletter";
const MONTH_INDEX = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
};
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  if (i === -1) return fallback;
  return process.argv[i + 1] || fallback;
}

const itemsPath = path.resolve(arg("--json", path.join(ROOT, "assets", "shortlist", "items.json")));
const templatePath = path.resolve(arg("--template", path.join(ROOT, "emails", "weekly.template.html")));
const outPath = path.resolve(arg("--out", path.join(ROOT, "emails", "weekly.html")));
const limit = Math.max(1, Number(arg("--limit", "6")) || 6);
const categoryFilter = String(arg("--category", "") || "").trim().toLowerCase();


function parseDay(value) {
  if (value == null || value === "") return null;
  const s = String(value).trim();
  const iso = s.match(/\b(\d{4})-(\d{2})-(\d{2})(?:[T\s]|$|\b)/);
  if (iso) {
    const y = Number(iso[1]), m = Number(iso[2]) - 1, d = Number(iso[3]);
    const dt = new Date(y, m, d);
    return (dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d) ? dt : null;
  }
  const named = s.match(/\b(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})\b/);
  if (named) {
    const mon = MONTH_INDEX[named[2].toLowerCase().slice(0, 3)];
    if (mon == null) return null;
    const day = Number(named[1]), year = Number(named[3]);
    const date = new Date(year, mon, day);
    return (date.getFullYear() === year && date.getMonth() === mon && date.getDate() === day) ? date : null;
  }
  return null;
}

function formatDay(date) {
  return date.getDate() + " " + MONTH_SHORT[date.getMonth()] + " " + date.getFullYear();
}

function ageInDays(date, now) {
  const a = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const b = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((a - b) / 86400000);
}

function isFreshCheck(date, now) {
  if (!date) return false;
  const age = ageInDays(date, now);
  return age >= 0 && age <= MAX_AGE_DAYS;
}

function isAmazon(deal) {
  if (!deal) return false;
  if (deal.hide_price === true) return true;
  const name = String(deal.retailer || "").trim().toLowerCase();
  return name === "amazon" || name === "amazon uk" || name === "amazon.co.uk";
}

function money(value) {
  const n = Number(value);
  if (!isFinite(n)) return null;
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(n);
}

function percentOff(value) {
  const n = Number(value);
  if (!isFinite(n) || n <= 0) return null;
  return Math.round(n) + "% off";
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}


const CATEGORY_ORDER = [
  ["clothing", "Clothing & Shoes"],
  ["home", "Home & Furniture"],
  ["electricals", "Electricals"],
  ["jewellery", "Jewellery & Watches"],
  ["outdoor", "Outdoor & Camping"],
  ["travel", "Travel & Holiday"],
  ["sports", "Sports & Fitness"],
  ["beauty", "Beauty & Hair"],
  ["office", "Office"]
];
const LABEL_TO_KEY = Object.fromEntries(CATEGORY_ORDER.map(([key, label]) => [label.toLowerCase(), key]));
const KEY_TO_LABEL = Object.fromEntries(CATEGORY_ORDER);

function categoryKey(deal) {
  const raw = String((deal && (deal.category_key || deal.category)) || "").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (KEY_TO_LABEL[lower]) return lower;
  return LABEL_TO_KEY[lower] || "";
}

function campaignStamp(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + d;
}

function withUtm(url, campaign, content) {
  const u = new URL(url, SITE);
  u.searchParams.set("utm_source", "newsletter");
  u.searchParams.set("utm_medium", "email");
  u.searchParams.set("utm_campaign", campaign);
  u.searchParams.set("utm_content", content);
  return u.toString();
}

function absoluteUrl(value) {
  if (!value) return "";
  const s = String(value);
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("//")) return "https:" + s;
  if (s.startsWith("/")) return SITE + s;
  return SITE + "/" + s.replace(/^\.\//, "");
}

function dealPage(deal) {
  if (deal && deal.slug) return SITE + "/deal/?s=" + encodeURIComponent(deal.slug);
  return SITE + "/deals/";
}

function isEbayItem(deal) {
  const retailer = String(deal && deal.retailer || "").trim();
  if (/^ebay$/i.test(retailer)) return true;
  const raw = String(deal && (deal.url || deal.affiliate_url) || "");
  try {
    const host = new URL(raw).hostname.replace(/^www\./, "").toLowerCase();
    return host === "ebay.co.uk" || host.endsWith(".ebay.co.uk");
  } catch (e) {
    return false;
  }
}

/* Same flag as the sent digest. Off by default: eBay picture, title and any
   button open the MintFind deal page. True uses the eBay address again. */
function cardHref(deal, campaign, key) {
  if (isEbayItem(deal) && ebayEmailDirectLinks(process.env.EBAY_EMAIL_DIRECT_LINKS)) {
    const raw = String(deal.url || deal.affiliate_url || "");
    if (/^https:\/\/([a-z0-9-]+\.)*ebay\.co\.uk\//i.test(raw)) return raw;
  }
  return withUtm(dealPage(deal), campaign, key);
}

function ebayButtonLabel(deal) {
  if (!isEbayItem(deal)) return "";
  return ebayEmailDirectLinks(process.env.EBAY_EMAIL_DIRECT_LINKS) ? "View deal" : "View deal on MintFind";
}

function checkedLabel(deal, date, amazon) {
  const day = date ? formatDay(date) : null;
  if (amazon) return day ? "We checked the 15% rule on " + day + "." : "The live price is on Amazon.";
  return day ? "Price checked " + day : "Price checked recently";
}

function cardHtml(deal, href) {
  const amazon = isAmazon(deal);
  const title = escapeHtml(deal.title || "Deal");
  const retailer = escapeHtml(deal.retailer || "");
  href = escapeHtml(href || dealPage(deal));
  const date = parseDay(deal.checked_at || deal.checked);
  const image = !amazon && deal.image ? absoluteUrl(deal.image) : "";
  const price = amazon ? null : money(deal.now_price_gbp);
  const off = amazon ? null : percentOff(deal.percent_off);
  const check = escapeHtml(checkedLabel(deal, date, amazon));

  const imageRow = image
    ? `<tr>
                  <td style="padding:0;">
                    <a href="${href}" style="text-decoration:none;">
                      <img class="deal-img" src="${escapeHtml(image)}" width="536" alt="${title}" style="display:block;width:100%;max-width:536px;height:auto;border:0;background-color:#161614;">
                    </a>
                  </td>
                </tr>`
    : "";

  const priceBlock = amazon
    ? `<p class="soft" style="margin:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.45;color:#C9C3B7;">The live price is on Amazon.</p>`
    : `<p class="ink" style="margin:0 0 6px;font-family:Georgia,'Times New Roman',Times,serif;font-size:24px;line-height:1.2;color:#F3EFE6;">
                    ${escapeHtml(price || "")}${off ? ` <span class="gold" style="font-family:Arial,Helvetica,sans-serif;font-size:14px;letter-spacing:0.04em;color:#C4A574;">${escapeHtml(off)}</span>` : ""}
                  </p>`;

  const imageBlock = imageRow ? imageRow + "\n                " : "";
  return `<table class="card" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#161614" style="width:100%;background-color:#161614;border:1px solid #2E2D28;margin:0 0 16px;">
                ${imageBlock}<tr>
                  <td style="padding:20px 20px 22px;">
                    <p class="muted" style="margin:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#A39C90;">${retailer}</p>
                    <p class="ink" style="margin:0 0 12px;font-family:Georgia,'Times New Roman',Times,serif;font-size:20px;line-height:1.3;color:#F3EFE6;">
                      <a href="${href}" class="ink" style="color:#F3EFE6;text-decoration:none;">${title}</a>
                    </p>
                    ${priceBlock}
                    <p class="muted" style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#A39C90;">${check}</p>
                    ${ebayButtonLabel(deal) ? `<p style="margin:14px 0 0;"><a href="${href}" style="font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#C4A574;text-decoration:none;">${escapeHtml(ebayButtonLabel(deal))}</a></p>` : ""}
                  </td>
                </tr>
              </table>`;
}

function emptyHtml() {
  return `<table class="card" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#161614" style="width:100%;background-color:#161614;border:1px solid #2E2D28;">
                <tr>
                  <td style="padding:24px 20px;">
                    <p class="ink" style="margin:0 0 8px;font-family:Georgia,'Times New Roman',Times,serif;font-size:22px;color:#F3EFE6;">New deals are on their way.</p>
                    <p class="soft" style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#C9C3B7;">Every deal in this email has its price checked within the last 7 days. Nothing has passed that check just now, and we do not invent deals to fill a gap.</p>
                  </td>
                </tr>
              </table>`;
}

const raw = readFileSync(itemsPath, "utf8");
const items = JSON.parse(raw);
if (!Array.isArray(items)) {
  console.error("items.json must be a list of deals.");
  process.exit(1);
}

const now = new Date();
const fresh = items.filter((deal) => {
  const date = parseDay(deal.checked_at || deal.checked);
  if (!isFreshCheck(date, now)) return false;
  if (!categoryFilter) return true;
  return categoryKey(deal) === categoryFilter;
});
const chosen = fresh.slice(0, limit);

const campaign = campaignStamp(now);

function groupedDealsHtml(deals) {
  if (!deals.length) return emptyHtml();
  const buckets = {};
  const other = [];
  deals.forEach((deal) => {
    const key = categoryKey(deal);
    if (key) {
      if (!buckets[key]) buckets[key] = [];
      buckets[key].push(deal);
    } else {
      other.push(deal);
    }
  });
  const sections = [];
  CATEGORY_ORDER.forEach(([key, label]) => {
    const rows = buckets[key];
    if (!rows || !rows.length) return;
    const heading = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:8px 0 4px;">
                <tr>
                  <td style="padding:8px 0 12px;">
                    <p class="gold" style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:#C4A574;">${escapeHtml(label)}</p>
                  </td>
                </tr>
              </table>`;
    const cards = rows.map((deal) => cardHtml(deal, cardHref(deal, campaign, key))).join("\n              ");
    sections.push(heading + "\n              " + cards);
  });
  if (other.length) {
    const heading = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:8px 0 4px;">
                <tr>
                  <td style="padding:8px 0 12px;">
                    <p class="gold" style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:#C4A574;">Other deals</p>
                  </td>
                </tr>
              </table>`;
    const cards = other.map((deal) => cardHtml(deal, cardHref(deal, campaign, "other"))).join("\n              ");
    sections.push(heading + "\n              " + cards);
  }
  return sections.join("\n              ");
}

const weekday = now.toLocaleDateString("en-GB", { weekday: "long" });
const weekLabel = weekday + " " + formatDay(now);
const intro = chosen.length
  ? "Here are the latest shortlisted deals, each at least 15% off. Prices can change, so check at the retailer before you pay."
  : "We only send deals whose prices have been checked in the last 7 days. There are none to show today, so this email has no made-up listings.";
const preheader = chosen.length
  ? "The latest shortlisted deals, each at least 15% off."
  : "No fresh deals to show today. We do not invent listings to fill a gap.";
const dealsHtml = groupedDealsHtml(chosen);

let html = readFileSync(templatePath, "utf8");
const vars = {
  preheader,
  week_label: weekLabel,
  intro,
  deals: dealsHtml,
  see_all_url: escapeHtml(withUtm(SITE + "/deals/", campaign, "all")),
  unsubscribe_url: CONSENT_UNSUB,
  privacy_url: SITE + "/privacy/#newsletter",
  logo_url: SITE + "/assets/logo.png"
};
for (const [key, value] of Object.entries(vars)) {
  html = html.split("{{" + key + "}}").join(value);
}

const banner = "<!-- Generated by scripts/build-weekly-email.mjs on " + formatDay(now) +
  ". " + chosen.length + " deal" + (chosen.length === 1 ? "" : "s") +
  " from " + path.relative(ROOT, itemsPath) +
  ". Do not invent deals or prices. Unsubscribe is a placeholder until a sending service is appointed. -->\n";
if (!html.startsWith("<!DOCTYPE") && !html.startsWith("<!--")) {
  /* keep as-is */
}
html = banner + html;

writeFileSync(outPath, html);
const names = chosen.map((d) => d.slug || d.title).join(", ") || "(none)";
console.log("Wrote " + path.relative(ROOT, outPath) + " with " + chosen.length + " deal(s): " + names);
if (fresh.length < items.length) {
  console.log("Skipped " + (items.length - fresh.length) + " deal(s) whose check date is older than 7 days.");
}
if (!chosen.length) process.exitCode = 0;
