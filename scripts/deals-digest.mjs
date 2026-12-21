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
     (Was, RRP or Previously) and the saving.
   - eBay: until eBay has approved affiliate links in email, every eBay link
     in the email (picture, title and button) goes to the MintFind deal page.
     Set EBAY_EMAIL_DIRECT_LINKS=true to use the eBay affiliate URL again.
     eBay listings also have to have been checked within the last 7 hours.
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

/* False unless explicitly switched on. eBay has not approved affiliate links
   in email, so the default keeps every eBay link on the MintFind deal page. */
export function ebayEmailDirectLinks(value) {
  const raw = String(value == null ? "" : value).trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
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
    const ebay = !!aff.isEbayDeal(d);
    const directEbay = ebay && ebayEmailDirectLinks(opts && opts.ebayEmailDirectLinks);
    const href = directEbay || !ebay ? outboundUrl(d, opts) : dealPageUrl(d);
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
      ebay,
      directEbay,
      mintfindLink: ebay && !directEbay,
      affiliate: ebay && !directEbay ? false : !!aff.isAffiliateDeal(d),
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
   empty result means nothing is sent to that person.

   Photo-first order: deals with a picture, a real price and a saving come
   first (picture first, then the biggest saving), then other priced deals,
   spread round-robin across categories so similar deals do not bunch up.
   Amazon deals never show a picture or a price, so they always come after,
   in their own short "Amazon picks" block: about a third of the email at
   most (and more only when there are not enough other deals to fill it),
   newest check first. The cap keeps the email short. */
export function selectDeals(deals, categories, max) {
  const wanted = cleanCategories(categories);
  const pool = wanted.length ? deals.filter((d) => wanted.indexOf(d.category) !== -1) : deals.slice();
  const byPhotoThenSaving = (a, b) => (b.image ? 1 : 0) - (a.image ? 1 : 0) || (b.pct || 0) - (a.pct || 0) || a.title.localeCompare(b.title);
  /* Spread across categories: one list per category (photo first, then the
     biggest saving), categories ordered by their best deal, then round-robin:
     the best deal from each category, then the second best from each, and so on. */
  const groups = new Map();
  for (const d of pool.filter((x) => !x.amazon)) {
    if (!groups.has(d.category)) groups.set(d.category, []);
    groups.get(d.category).push(d);
  }
  const lists = [...groups.values()].map((list) => list.sort(byPhotoThenSaving)).sort((a, b) => byPhotoThenSaving(a[0], b[0]));
  const visual = [];
  for (let pass = 0; lists.some((list) => pass < list.length); pass++) {
    for (const list of lists) if (pass < list.length) visual.push(list[pass]);
  }
  const amazon = pool
    .filter((d) => d.amazon)
    .sort((a, b) => String(b.checkedDay).localeCompare(String(a.checkedDay)) || a.title.localeCompare(b.title));
  const limit = Math.max(1, Number(max) || 12);
  const amazonSlots = Math.max(1, Math.floor(limit / 3));
  const visualTake = Math.min(visual.length, limit - Math.min(amazon.length, amazonSlots));
  const amazonTake = Math.min(amazon.length, limit - visualTake);
  return visual.slice(0, visualTake).concat(amazon.slice(0, amazonTake));
}

/* ---------- HTML and text ---------- */

/* MintFind palette. Never pure white or pure black: mail apps invert those.
   Canvas and card are PNG tiles. Outlook Android strips linear-gradient and
   lightens #0E0E0C and #161614 to grey; it cannot invert a real PNG. */
const C = { canvas: "#0E0E0C", card: "#161614", line: "#2E2D28", ink: "#F3EFE6", soft: "#C8C2B6", muted: "#8E887E", gold: "#C4A574" };
const FONT_SANS = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif";
const FONT_SERIF = "'Cormorant Garamond',Georgia,'Times New Roman',serif";
const BG_CANVAS = SITE + "/assets/email-bg-canvas.png";
const BG_CARD = SITE + "/assets/email-bg-card.png";
const solid = (hex) => "background-color:" + hex + ";background-image:linear-gradient(" + hex + "," + hex + ");";
const pngFill = (hex, url) => "background-color:" + hex + ";background-image:url('" + url + "');background-repeat:repeat;";
/* Nested layout cells must not set a dark hex on their own. Outlook Android greys any td that has #0E0E0C or #161614 without a PNG tile, which would paint over the parent tile. */
const CLEAR = "background-color:transparent;";

/* Outline gold button: gold hairline, cream text, transparent so the card or canvas PNG shows through. */
function buttonHtml(href, label, ad) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:16px 0 0;${CLEAR}">
                      <tr>
                        <td class="cta" align="center" style="${CLEAR}border:1px solid ${C.gold};text-align:center;">
                          <a href="${escapeHtml(href)}" class="ink" rel="sponsored nofollow noopener" style="display:block;padding:14px 12px;font-family:${FONT_SANS};font-size:12px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;text-decoration:none;${CLEAR}color:${C.ink};">${escapeHtml(label)}</a>
                        </td>
                      </tr>${ad ? `
                      <tr>
                        <td style="padding:10px 0 0;${CLEAR}">
                          <span class="adtag muted" style="display:inline-block;padding:2px 6px;border:1px solid ${C.muted};font-family:${FONT_SANS};font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:${C.muted};${CLEAR}">Ad</span>
                          <span class="muted" style="font-family:${FONT_SANS};font-size:12px;line-height:1.5;color:${C.muted};${CLEAR}">&nbsp;Affiliate link. We may earn a commission; you do not pay more.</span>
                        </td>
                      </tr>` : ""}
                    </table>`;
}

function cardOpen() {
  return `<table class="card" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" background="${BG_CARD}" bgcolor="${C.card}" style="width:100%;${pngFill(C.card, BG_CARD)}border:1px solid ${C.line};margin:0 0 18px;">`;
}

/* Photo-first deal card (eBay and other retailers): picture, price, saving. */
function visualCardHtml(d, mediaHref, buttonHref, buttonLabel, showAd) {
  const title = escapeHtml(d.title);
  const category = CATEGORY_LABEL[d.category] || "";
  const meta = [d.retailer, d.used ? "Used" : "", category].filter(Boolean).map(escapeHtml).join(" &middot; ");
  const image = d.image
    ? `<tr>
                  <td align="center" background="${BG_CARD}" bgcolor="${C.card}" style="padding:0;${pngFill(C.card, BG_CARD)}line-height:0;font-size:0;border-radius:8px;">
                    <a href="${escapeHtml(mediaHref)}" style="text-decoration:none;">
                      <img class="deal-img" src="${escapeHtml(d.image)}" width="544" alt="${title}" style="display:block;width:100%;max-width:100%;height:auto;max-height:240px;border:1px solid ${C.line};border-radius:8px;object-fit:contain;box-sizing:border-box;">
                    </a>
                  </td>
                </tr>
                `
    : "";
  const pctNow = d.used ? d.used.pct : d.pct;
  const badge = pctNow != null
    ? `<table role="presentation" align="right" cellpadding="0" cellspacing="0" border="0" style="${CLEAR}"><tr><td class="badge" bgcolor="${C.gold}" style="${solid(C.gold)}border-radius:999px;padding:5px 12px;"><span class="badge-text" style="font-family:${FONT_SANS};font-size:13px;font-weight:600;letter-spacing:0.02em;color:${C.canvas};">\u2212${pctNow}%</span></td></tr></table>`
    : "";
  const was = d.was && d.was !== d.price
    ? `<span class="muted" style="font-family:${FONT_SANS};font-size:14px;color:${C.muted};${d.wasLabel === "Was" ? "text-decoration:line-through;" : ""}">${escapeHtml(d.wasLabel)} ${escapeHtml(d.was)}</span>`
    : "";
  const saving = pctNow != null
    ? `<span class="gold" style="font-family:${FONT_SANS};font-size:14px;font-weight:600;color:${C.gold};">Save ${pctNow}%${d.used ? " vs new" : ""}</span>`
    : "";
  const bits = [];
  if (d.used) {
    if (d.used.postage != null) bits.push(d.used.postage === 0 ? "Free postage" : "+ " + money(d.used.postage) + " postage");
    if (d.used.buyerFee) bits.push("+ " + money(d.used.buyerFee) + " eBay Buyer Protection fee");
  }
  return cardOpen() + `
                ${image}<tr>
                  <td background="${BG_CARD}" bgcolor="${C.card}" style="padding:22px 22px 24px;${pngFill(C.card, BG_CARD)}">
                    <p class="muted" style="margin:0 0 8px;font-family:${FONT_SANS};font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:${C.muted};">${meta}</p>
                    <p class="ink" style="margin:0 0 14px;font-family:${FONT_SERIF};font-size:23px;line-height:1.25;font-weight:500;color:${C.ink};">
                      <a href="${escapeHtml(mediaHref)}" class="ink" style="color:${C.ink};text-decoration:none;${CLEAR}">${title}</a>
                    </p>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;${CLEAR}">
                      <tr>
                        <td valign="middle" style="padding:0;${CLEAR}"><span class="ink" style="font-family:${FONT_SANS};font-size:26px;font-weight:700;line-height:1.2;color:${C.ink};${CLEAR}">${escapeHtml(d.price || "")}</span></td>
                        <td valign="middle" align="right" style="padding:0;${CLEAR}">${badge}</td>
                      </tr>
                    </table>
                    <p style="margin:6px 0 0;font-family:${FONT_SANS};font-size:14px;line-height:1.5;">${[was, saving].filter(Boolean).join(" &nbsp;&middot;&nbsp; ")}</p>${bits.length ? `
                    <p class="muted" style="margin:6px 0 0;font-family:${FONT_SANS};font-size:13px;line-height:1.5;color:${C.muted};">${escapeHtml(bits.join(" \u00b7 "))}</p>` : ""}
                    <p class="muted" style="margin:8px 0 0;font-family:${FONT_SANS};font-size:12px;line-height:1.5;color:${C.muted};">${d.checkedLabel ? "Price checked " + escapeHtml(d.checkedLabel) + ", may have changed." : "Price checked recently, may have changed."}</p>
                    ${buttonHtml(buttonHref, buttonLabel, showAd)}
                  </td>
                </tr>
              </table>`;
}

/* Amazon picks: compact, text only. No price, no % off, no RRP, no picture (Amazon Associates UK rules). */
function amazonCardHtml(d, utm) {
  const meta = [d.retailer || "Amazon", CATEGORY_LABEL[d.category] || ""].filter(Boolean).map(escapeHtml).join(" &middot; ");
  return cardOpen() + `
                <tr>
                  <td background="${BG_CARD}" bgcolor="${C.card}" style="padding:20px 22px 22px;${pngFill(C.card, BG_CARD)}">
                    <p class="muted" style="margin:0 0 8px;font-family:${FONT_SANS};font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:${C.muted};">${meta}</p>
                    <p class="ink" style="margin:0 0 10px;font-family:${FONT_SERIF};font-size:21px;line-height:1.25;font-weight:500;color:${C.ink};">
                      <a href="${escapeHtml(utm)}" class="ink" style="color:${C.ink};text-decoration:none;${CLEAR}">${escapeHtml(d.title)}</a>
                    </p>${d.blurb ? `
                    <p class="soft" style="margin:0 0 6px;font-family:${FONT_SANS};font-size:14px;line-height:1.55;color:${C.soft};">${escapeHtml(d.blurb)}</p>` : ""}
                    <p class="muted" style="margin:0;font-family:${FONT_SANS};font-size:12px;line-height:1.5;color:${C.muted};">${d.checkedLabel ? "We checked the 15% rule on " + escapeHtml(d.checkedLabel) + ". " : ""}The live price is on Amazon.</p>
                    ${buttonHtml(d.href, "See today\u2019s price on Amazon", true)}
                  </td>
                </tr>
              </table>`;
}

export function cardHtml(d, campaign) {
  const page = withUtm(d.pageUrl, campaign, d.category);
  if (d.amazon) return amazonCardHtml(d, page);
  /* eBay, until written approval: picture, title and button all open the MintFind
     deal page. EBAY_EMAIL_DIRECT_LINKS puts the eBay affiliate URL back on all three. */
  const media = d.directEbay ? d.href : page;
  const button = d.mintfindLink ? page : d.href;
  const label = d.mintfindLink ? "View deal on MintFind" : "View deal";
  const showAd = d.mintfindLink ? false : !!d.affiliate;
  return visualCardHtml(d, media, button, label, showAd);
}

function headingHtml(label, note) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" background="${BG_CANVAS}" bgcolor="${C.canvas}" style="width:100%;margin:6px 0 4px;${pngFill(C.canvas, BG_CANVAS)}">
                <tr>
                  <td class="hair" background="${BG_CANVAS}" bgcolor="${C.canvas}" style="padding:10px 0 14px;border-top:1px solid ${C.line};${pngFill(C.canvas, BG_CANVAS)}">
                    <p class="gold" style="margin:0;font-family:${FONT_SANS};font-size:11px;font-weight:600;letter-spacing:0.22em;text-transform:uppercase;color:${C.gold};">${escapeHtml(label)}</p>${note ? `
                    <p class="muted" style="margin:6px 0 0;font-family:${FONT_SANS};font-size:13px;line-height:1.5;color:${C.muted};">${escapeHtml(note)}</p>` : ""}
                  </td>
                </tr>
              </table>`;
}

let templateCache = null;
function template() {
  if (templateCache == null) templateCache = readFileSync(path.join(ROOT, "emails", "digest.template.html"), "utf8");
  return templateCache;
}

const INTRO = "Starting at 15% off across nine categories. Every deal price-checked before we send.";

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
  /* Photo-first: priced deals (in the order given), then the Amazon picks. */
  const visual = deals.filter((d) => !d.amazon);
  const amazon = deals.filter((d) => d.amazon);
  const blocks = [];
  if (visual.length) blocks.push(headingHtml("Today\u2019s top drops", visual.length + (visual.length === 1 ? " deal" : " deals") + ", each with its price checked in the last 7 days.") + "\n              " + visual.map((d) => cardHtml(d, campaign)).join("\n              "));
  if (amazon.length) blocks.push(headingHtml("Amazon picks", "Amazon prices move all day, so tap through to see today\u2019s price.") + "\n              " + amazon.map((d) => cardHtml(d, campaign)).join("\n              "));
  const dealsHtml = blocks.join("\n              ");
  const n = deals.length;
  const cats = cleanCategories(ctx.categories);
  const categoriesNote = cats.length
    ? ` You chose these categories: ${escapeHtml(cats.map((k) => CATEGORY_LABEL[k]).join(", "))}. To change them, write to <a href="mailto:${SENDER.email}" style="color:#C4A574;text-decoration:underline;">${SENDER.email}</a>.`
    : "";
  const allUrl = escapeHtml(withUtm(SITE + "/deals/", campaign, "all"));
  const vars = {
    title: weekday + "\u2019s deals",
    preheader: n + " hand-picked UK deal" + (n === 1 ? "" : "s") + ", starting at 15% off. Every price checked in the last 7 days.",
    week_label: londonLabel(now),
    heading: weekday + "\u2019s shortlist.",
    intro: INTRO,
    deals: dealsHtml,
    hero_url: escapeHtml(withUtm(SITE + "/deals/", campaign, "hero")),
    see_all_url: allUrl,
    privacy_url: SITE + "/privacy/#newsletter",
    logo_url: SITE + "/assets/email-mark.png",
    categories_note: categoriesNote
  };
  let html = template();
  for (const [key, value] of Object.entries(vars)) html = html.split("{{" + key + "}}").join(value);

  const text = [];
  text.push("MintFind deals, " + londonLabel(now));
  text.push("");
  text.push(INTRO + " Prices can change, so check at the retailer before you pay.");
  const textBlock = (label, rows) => {
    text.push("");
    text.push(label);
    for (const d of rows) {
      text.push("");
      text.push(d.title + (d.retailer ? " (" + d.retailer + ")" : ""));
      if (d.amazon) {
        text.push("See today's price on Amazon (Ad): " + d.href);
      } else {
        const line = [d.price, d.was && d.was !== d.price ? d.wasLabel + " " + d.was : "", d.used ? "Save " + d.used.pct + "% vs new" : d.pct != null ? d.pct + "% off" : ""].filter(Boolean).join(" | ");
        text.push(line);
        text.push(d.mintfindLink ? "View deal on MintFind: " + d.href : (d.affiliate ? "View deal (Ad): " : "View deal: ") + d.href);
      }
    }
  };
  if (visual.length) textBlock("TODAY'S TOP DROPS", visual);
  if (amazon.length) textBlock("AMAZON PICKS", amazon);
  text.push("");
  text.push("See all deals: " + withUtm(SITE + "/deals/", campaign, "all"));
  text.push("");
  text.push("Links marked Ad are affiliate links: we may earn a commission, and you do not pay more. As an Amazon Associate I earn from qualifying purchases.");
  text.push(SENDER.name + ", " + SENDER.email);
  text.push("MintFind, 55 Lullworth Road, Salford, M30 8WP");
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
