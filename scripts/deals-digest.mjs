/* Building blocks for the automated deals email (Mondays and Thursdays).
   Pure functions only: no network, no files written, no secrets. The sender
   is scripts/send-deals-email.mjs.

   The rules for what may be shown are the website's own rules. This file
   loads js/affiliate.js, js/travel.js and js/live-deals.js (the same files
   the browser uses) so the email can never list a deal the site would not,
   and never shows a price or picture the site would hide:

   - Deals must be published, not seed rows, not expired, and checked within
     the last 7 days. Used deals must still hold their 15% comparison with
     the same model new.
   - Amazon deals: no price, no % off, no picture. A gold
     "See today's price on Amazon" button, labelled Ad, links to the
     Amazon page with the MintFind tag.
   - Other deals: the stored price, the earlier price with its honest label
     (Was, RRP or Previously) and the saving. eBay links carry the UK
     campaign ID.
   - Hotel, flight and holiday packages (travel_type) are left out of the
     email; they use a different comparison and are on the website.
*/

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

export const SITE = "https://mintfind.co.uk";
export const SENDER = { name: "MintFind", email: "hello@mintfind.co.uk" };

export const CATEGORY_ORDER = [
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
export const CATEGORY_LABEL = Object.fromEntries(CATEGORY_ORDER);
export const KNOWN_CATEGORIES = CATEGORY_ORDER.map(([key]) => key);

/* Site rules, loaded once. Order matters: affiliate.js and travel.js register
   themselves on globalThis before live-deals.js looks for them. */
let rules = null;
export function siteRules() {
  if (!rules) {
    const aff = require(path.join(ROOT, "js", "affiliate.js"));
    require(path.join(ROOT, "js", "travel.js"));
    const live = require(path.join(ROOT, "js", "live-deals.js"));
    rules = { aff, live };
  }
  return rules;
}

/* ---------- small helpers ---------- */

export function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function money(value) {
  const n = Number(value);
  if (value == null || value === "" || !isFinite(n)) return null;
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(n);
}

function parts(date, opts) {
  const out = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", ...opts }).formatToParts(date)) out[p.type] = p.value;
  return out;
}

/* The London calendar day, as YYYY-MM-DD. This is the "edition" of an email,
   so two runs on the same London day can never send the same person twice. */
export function londonDate(date) {
  const p = parts(date, { year: "numeric", month: "2-digit", day: "2-digit" });
  return p.year + "-" + p.month + "-" + p.day;
}

export function londonWeekday(date) {
  return parts(date, { weekday: "long" }).weekday;
}

export function londonLabel(date) {
  const p = parts(date, { weekday: "long", day: "numeric", month: "short", year: "numeric" });
  return p.weekday + " " + p.day + " " + p.month + " " + p.year;
}

function safeHttps(value) {
  try {
    const u = new URL(String(value || ""));
    return u.protocol === "https:" ? u.toString() : "";
  } catch (e) {
    return "";
  }
}

function absolute(value) {
  const s = String(value || "").trim();
  if (!s) return "";
  if (s.startsWith("//")) return safeHttps("https:" + s);
  if (s.startsWith("/")) return safeHttps(SITE + s);
  return safeHttps(s);
}

/* ---------- eligibility and link building ---------- */

/* Same campaign ID as the website, unless the EBAY_CAMPAIGN_ID secret says
   otherwise. Only digits are accepted, so a bad secret cannot break a link. */
export function ebayCampaignId(override) {
  const raw = String(override == null ? "" : override).trim();
  return /^\d{6,}$/.test(raw) ? raw : siteRules().aff.EBAY_CAMPID;
}

export function amazonUrl(asinOrUrl) {
  const { aff } = siteRules();
  const asin = aff.extractAsin(asinOrUrl);
  if (!asin) return "";
  return "https://www.amazon.co.uk/dp/" + asin + "?tag=" + encodeURIComponent(aff.AMAZON_TAG);
}

function outboundUrl(d, opts) {
  const { aff } = siteRules();
  if (aff.isAmazonDeal(d)) return amazonUrl(d.asin || d.url || d.affiliate_url);
  const exact = aff.exactShareUrl(d);
  if (exact) return exact;
  if (aff.isEbayDeal(d)) {
    const tracked = aff.ebayTrackedUrl(d.url || d.affiliate_url || "");
    try {
      const u = new URL(tracked);
      u.searchParams.set("campid", ebayCampaignId(opts && opts.ebayCampaignId));
      return u.toString();
    } catch (e) {
      return "";
    }
  }
  return safeHttps(aff.trackedUrl(d));
}

export function dealPageUrl(d) {
  if (d.slug) return SITE + "/deal/?s=" + encodeURIComponent(d.slug);
  if (d.id) return SITE + "/deal/?id=" + encodeURIComponent(d.id);
  return SITE + "/deals/";
}

function withUtm(url, campaign, content) {
  const u = new URL(url);
  u.searchParams.set("utm_source", "newsletter");
  u.searchParams.set("utm_medium", "email");
  u.searchParams.set("utm_campaign", campaign);
  u.searchParams.set("utm_content", content);
  return u.toString();
}

/* Turn database rows into the deals that may go in the email. Nothing is
   invented: a figure that is missing stays missing, and a deal that does not
   pass is dropped (the reason is counted so a dry run can say why). */
export function eligibleDeals(rows, now, opts) {
  const { aff, live } = siteRules();
  const dropped = { seed: 0, travel: 0, expired: 0, stale_or_unlisted: 0, under_floor: 0, no_link: 0, no_category: 0, unpublished: 0 };
  const out = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.published !== true) { dropped.unpublished++; continue; }
    if (row.source === "seed") { dropped.seed++; continue; }
    if (row.travel_type) { dropped.travel++; continue; }
    if (row.expires_at && new Date(row.expires_at).getTime() <= now.getTime()) { dropped.expired++; continue; }
    const d = live.fromRow(row);
    if (!d || !live.isShowable(d, now)) { dropped.stale_or_unlisted++; continue; }
    const category = d.category_key && CATEGORY_LABEL[d.category_key] ? d.category_key : "";
    if (!category) { dropped.no_category++; continue; }
    const amazon = !!aff.isAmazonDeal(d);
    /* Used deals: the saving versus new, worked out as the site does. Others: the stored saving. */
    const uc = !amazon && d.condition === "used" ? aff.usedCompare(d, now) : null;
    const pct = amazon ? null : uc ? uc.pct : live.savingPercent(d);
    if (!amazon && !(pct != null && pct >= 15)) { dropped.under_floor++; continue; } // 15% floor in all nine categories (was 30%)
    const href = outboundUrl(d, opts);
    if (!href) { dropped.no_link++; continue; }
    let image = "";
    if (!amazon) {
      image = absolute(aff.imageUrl(d));
      if (image && aff.isAmazonImage(image)) image = "";
    }
    const refLabel = String(d.ref_label || "").trim().toLowerCase();
    out.push({
      id: d.id,
      slug: d.slug || "",
      title: String(d.title || "Deal").trim(),
      brand: aff.displayBrand ? aff.displayBrand(d) : String(d.brand || ""),
      retailer: aff.displayRetailer(d) || "",
      category,
      amazon,
      affiliate: !!aff.isAffiliateDeal(d),
      condition: d.condition || "",
      conditionLabel: aff.conditionLabel(d) || "",
      href,
      pageUrl: dealPageUrl(d),
      image,
      price: amazon ? null : money(d.now_price_gbp),
      was: amazon ? null : money(d.was_price_gbp),
      wasLabel: d.rrp ? "RRP" : refLabel === "previously" ? "Previously" : "Was",
      pct: pct == null ? null : Math.round(pct),
      used: uc
        ? { pct: uc.pct, retailer: uc.retailer, postage: uc.postage, buyerFee: uc.buyerFee }
        : null,
      blurb: amazon ? aff.amazonBlurb(d) : "",
      checkedDay: String(d.checked_at || ""),
      checkedLabel: (() => { const day = aff.parseDay(d.checked_at); return day ? aff.formatDay(day) : ""; })()
    });
  }
  return { deals: out, dropped };
}

/* ---------- who gets which deals ---------- */

export function cleanCategories(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return KNOWN_CATEGORIES.filter((key) => list.indexOf(key) !== -1);
}

/* No categories ticked: every deal. Categories ticked: only those, and an
   empty result means nothing is sent to that person. The cap keeps the email
   short and mixes Amazon and other deals fairly (biggest known saving first
   on the one side, newest check first on the other, taking turns). */
export function selectDeals(deals, categories, max) {
  const wanted = cleanCategories(categories);
  const pool = wanted.length ? deals.filter((d) => wanted.indexOf(d.category) !== -1) : deals.slice();
  const priced = pool.filter((d) => !d.amazon).sort((a, b) => (b.pct || 0) - (a.pct || 0) || a.title.localeCompare(b.title));
  const amazon = pool.filter((d) => d.amazon).sort((a, b) => String(b.checkedDay).localeCompare(String(a.checkedDay)) || a.title.localeCompare(b.title));
  const chosen = [];
  const limit = Math.max(1, Number(max) || 12);
  while (chosen.length < limit && (priced.length || amazon.length)) {
    if (priced.length) chosen.push(priced.shift());
    if (chosen.length < limit && amazon.length) chosen.push(amazon.shift());
  }
  return chosen;
}

/* ---------- HTML and text ---------- */

const FONT_SANS = "Arial,Helvetica,sans-serif";
const FONT_SERIF = "Georgia,'Times New Roman',Times,serif";

function buttonHtml(href, label, ad) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:14px 0 0;">
                      <tr>
                        <td class="btn" align="center" bgcolor="#C4A574" style="background-color:#C4A574;border:1px solid #C4A574;text-align:center;">
                          <a href="${escapeHtml(href)}" class="btn" rel="sponsored nofollow noopener" style="display:block;padding:14px 12px;font-family:${FONT_SANS};font-size:14px;letter-spacing:0.02em;text-decoration:none;color:#14120E;font-weight:bold;">${escapeHtml(label)}</a>
                        </td>
                      </tr>${ad ? `
                      <tr>
                        <td style="padding:10px 0 0;">
                          <span class="adtag muted" style="display:inline-block;padding:2px 6px;border:1px solid #6A655F;font-family:${FONT_SANS};font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#A39C90;">Ad</span>
                          <span class="muted" style="font-family:${FONT_SANS};font-size:12px;line-height:1.5;color:#A39C90;">&nbsp;Affiliate link. We may earn a commission; you do not pay more.</span>
                        </td>
                      </tr>` : ""}
                    </table>`;
}

export function cardHtml(d, campaign) {
  const utm = withUtm(d.pageUrl, campaign, d.category);
  const title = escapeHtml(d.title);
  const meta = [d.retailer, d.conditionLabel && !d.amazon ? d.conditionLabel : ""].filter(Boolean).map(escapeHtml).join(" &middot; ");
  const image = d.image
    ? `<tr>
                  <td style="padding:0;">
                    <a href="${escapeHtml(utm)}" style="text-decoration:none;">
                      <img class="deal-img" src="${escapeHtml(d.image)}" width="536" alt="${title}" style="display:block;width:100%;max-width:536px;height:auto;border:0;background-color:#161614;">
                    </a>
                  </td>
                </tr>
                `
    : "";

  let body;
  let button;
  if (d.amazon) {
    body = (d.blurb ? `<p class="soft" style="margin:0 0 6px;font-family:${FONT_SANS};font-size:15px;line-height:1.5;color:#C9C3B7;">${escapeHtml(d.blurb)}</p>\n                    ` : "") +
      `<p class="muted" style="margin:0;font-family:${FONT_SANS};font-size:13px;line-height:1.5;color:#A39C90;">${d.checkedLabel ? "We checked the 15% rule on " + escapeHtml(d.checkedLabel) + ". " : ""}The live price is on Amazon.</p>`;
    button = buttonHtml(d.href, "See today\u2019s price on Amazon", true);
  } else {
    const was = d.was && d.was !== d.price ? `<span class="muted" style="font-family:${FONT_SANS};font-size:14px;color:#A39C90;${d.wasLabel === "Was" ? "text-decoration:line-through;" : ""}">${escapeHtml(d.wasLabel)} ${escapeHtml(d.was)}</span>` : "";
    let saving = "";
    if (d.used) saving = `<span class="gold" style="font-family:${FONT_SANS};font-size:14px;letter-spacing:0.04em;color:#C4A574;">Save ${d.used.pct}% vs new</span>`;
    else if (d.pct != null) saving = `<span class="gold" style="font-family:${FONT_SANS};font-size:14px;letter-spacing:0.04em;color:#C4A574;">${d.pct}% off</span>`;
    const bits = [];
    if (d.used) {
      if (d.used.postage != null) bits.push(d.used.postage === 0 ? "Free postage" : "+ " + money(d.used.postage) + " postage");
      if (d.used.buyerFee) bits.push("+ " + money(d.used.buyerFee) + " eBay Buyer Protection fee");
    }
    body = `<p class="ink" style="margin:0 0 6px;font-family:${FONT_SERIF};font-size:26px;line-height:1.2;color:#F3EFE6;">${escapeHtml(d.price || "")}</p>
                    <p style="margin:0 0 6px;font-family:${FONT_SANS};font-size:14px;line-height:1.5;">${[was, saving].filter(Boolean).join(" &nbsp;&middot;&nbsp; ")}</p>` +
      (bits.length ? `\n                    <p class="muted" style="margin:0 0 6px;font-family:${FONT_SANS};font-size:13px;line-height:1.5;color:#A39C90;">${escapeHtml(bits.join(" \u00b7 "))}</p>` : "") +
      `\n                    <p class="muted" style="margin:0;font-family:${FONT_SANS};font-size:13px;line-height:1.5;color:#A39C90;">${d.checkedLabel ? "Price checked " + escapeHtml(d.checkedLabel) + ", may have changed." : "Price checked recently, may have changed."}</p>`;
    button = buttonHtml(d.href, "View deal", d.affiliate);
  }

  return `<table class="card" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#161614" style="width:100%;background-color:#161614;border:1px solid #2E2D28;margin:0 0 16px;">
                ${image}<tr>
                  <td style="padding:20px 20px 22px;">
                    <p class="muted" style="margin:0 0 6px;font-family:${FONT_SANS};font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#A39C90;">${meta}</p>
                    <p class="ink" style="margin:0 0 12px;font-family:${FONT_SERIF};font-size:20px;line-height:1.3;color:#F3EFE6;">
                      <a href="${escapeHtml(utm)}" class="ink" style="color:#F3EFE6;text-decoration:none;">${title}</a>
                    </p>
                    ${body}
                    ${button}
                  </td>
                </tr>
              </table>`;
}

function headingHtml(label) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:8px 0 4px;">
                <tr>
                  <td style="padding:8px 0 12px;">
                    <p class="gold" style="margin:0;font-family:${FONT_SANS};font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:#C4A574;">${escapeHtml(label)}</p>
                  </td>
                </tr>
              </table>`;
}

function groupByCategory(deals) {
  const sections = [];
  for (const [key, label] of CATEGORY_ORDER) {
    const rows = deals.filter((d) => d.category === key);
    if (rows.length) sections.push({ key, label, rows });
  }
  return sections;
}

let templateCache = null;
function template() {
  if (templateCache == null) templateCache = readFileSync(path.join(ROOT, "emails", "digest.template.html"), "utf8");
  return templateCache;
}

export const UNSUBSCRIBE_PLACEHOLDER = "{{unsubscribe_url}}";

export function subjectFor(now) {
  const p = parts(now, { weekday: "long", day: "numeric", month: "short" });
  return "MintFind deals: " + p.weekday + " " + p.day + " " + p.month;
}

/* One finished email for a set of deals. The unsubscribe link is left as
   {{unsubscribe_url}} so the same text can be reused for everyone who gets the
   same deals; fillUnsubscribe() puts each person's own link in. */
export function renderDigest(deals, ctx) {
  const now = ctx.now;
  const campaign = londonDate(now);
  const weekday = londonWeekday(now);
  const sections = groupByCategory(deals);
  const dealsHtml = sections
    .map((s) => headingHtml(s.label) + "\n              " + s.rows.map((d) => cardHtml(d, campaign)).join("\n              "))
    .join("\n              ");
  const n = deals.length;
  const cats = cleanCategories(ctx.categories);
  const categoriesNote = cats.length
    ? ` You chose these categories: ${escapeHtml(cats.map((k) => CATEGORY_LABEL[k]).join(", "))}. To change them, write to <a href="mailto:hello@mintfind.co.uk" style="color:#C4A574;text-decoration:underline;">hello@mintfind.co.uk</a>.`
    : "";
  const vars = {
    title: weekday + "\u2019s deals",
    preheader: n + " deal" + (n === 1 ? "" : "s") + ", each checked in the last 7 days.",
    week_label: londonLabel(now),
    heading: weekday + "\u2019s deals.",
    intro: "Every deal here was price-checked in the last 7 days and is at least 15% off. Prices can change, so check at the retailer before you pay.",
    deals: dealsHtml,
    see_all_url: escapeHtml(withUtm(SITE + "/deals/", campaign, "all")),
    privacy_url: SITE + "/privacy/#newsletter",
    logo_url: SITE + "/assets/logo.png",
    categories_note: categoriesNote
  };
  let html = template();
  for (const [key, value] of Object.entries(vars)) html = html.split("{{" + key + "}}").join(value);

  const text = [];
  text.push("MintFind deals, " + londonLabel(now));
  text.push("");
  text.push("Every deal here was price-checked in the last 7 days and is at least 15% off. Prices can change, so check at the retailer before you pay.");
  for (const s of sections) {
    text.push("");
    text.push(s.label.toUpperCase());
    for (const d of s.rows) {
      text.push("");
      text.push(d.title + (d.retailer ? " (" + d.retailer + ")" : ""));
      if (d.amazon) {
        text.push("See today's price on Amazon (Ad): " + d.href);
      } else {
        const line = [d.price, d.was && d.was !== d.price ? d.wasLabel + " " + d.was : "", d.used ? "Save " + d.used.pct + "% vs new" : d.pct != null ? d.pct + "% off" : ""].filter(Boolean).join(" | ");
        text.push(line);
        text.push((d.affiliate ? "View deal (Ad): " : "View deal: ") + d.href);
      }
    }
  }
  text.push("");
  text.push("See all deals: " + withUtm(SITE + "/deals/", campaign, "all"));
  text.push("");
  text.push("Links marked Ad are affiliate links: we may earn a commission, and you do not pay more. As an Amazon Associate I earn from qualifying purchases.");
  text.push("MintFind, hello@mintfind.co.uk");
  text.push("Unsubscribe: " + UNSUBSCRIBE_PLACEHOLDER);
  text.push("Privacy: " + SITE + "/privacy/#newsletter");

  return { subject: subjectFor(now), html, text: text.join("\n") };
}

export function unsubscribeUrl(token) {
  return SITE + "/unsubscribe/?t=" + encodeURIComponent(token);
}

export function fillUnsubscribe(rendered, url) {
  return {
    subject: rendered.subject,
    html: rendered.html.split(UNSUBSCRIBE_PLACEHOLDER).join(escapeHtml(url)),
    text: rendered.text.split(UNSUBSCRIBE_PLACEHOLDER).join(url)
  };
}
