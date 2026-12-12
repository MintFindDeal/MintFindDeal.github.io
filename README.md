# MintFind

Static marketing site for MintFind, a UK iOS and Android app (launching soon) that lists deals starting at 15% off, new and used, across nine categories: Clothing & Shoes, Home & Furniture, Electricals, Jewellery & Watches, Outdoor & Camping, Travel & Holiday, Sports & Fitness, Beauty & Hair, and Office.

The site is plain HTML, CSS and JavaScript in the repository root. There is no build step and no server. The public domain is `mintfind.co.uk` (`CNAME` is already in the root). It can later be hosted on GitHub Pages from the root of `main` in `MintFindDeal/MintFindDeal.github.io`. Do not publish until the pages have been reviewed.

The public contact address, `hello@mintfind.co.uk`, is written directly in the HTML on every page and in the footer.

## Preview locally

From this directory:

```bash
python3 -m http.server 47321
```

Open `http://127.0.0.1:47321/`. Root-relative links such as `/css/styles.css` need a local server. Opening the HTML files directly from disk will not load the styles.

## Publish to GitHub Pages later

When Steven has approved a preview, and only then:

1. Use the repository `MintFindDeal/MintFindDeal.github.io`.
2. Merge or copy this branch onto `main`, then push `main`. The site is served from the repository root, not from a `docs/` folder. Do not push a draft branch in place of `main`.
3. In the repository settings, open Pages. Set the source to deploy from branch `main` and folder `/ (root)`.
4. A repository named `MintFindDeal.github.io` is the GitHub Pages host. `CNAME` contains `mintfind.co.uk`, so the public address is `https://mintfind.co.uk/` once DNS points at GitHub Pages.
5. `.nojekyll` is already in the root so GitHub Pages will not run Jekyll over the files.
6. After it is live, check Home (including the current shortlist), How we price, About, Privacy, Terms, Affiliate disclosure, and the email in the footer.

`sitemap.xml`, `robots.txt` and the canonical URLs use `https://mintfind.co.uk`.

## What is deliberately not here

- No analytics, advertising or other tracking scripts.
- No form backend and no third-party mailing list. The launch note opens a `mailto:` message.
- No official Apple or Google badge artwork. The store marks are text, and they are not links.
- The current shortlist on the home page uses checked retailer prices and ordinary (non-affiliate) links. We do not invent deals or prices to fill a gap.
- Worked examples of the 15% rule are labelled Example. They are not offers.

## Used and refurbished shortlist rows

A used deal is only listed when it is at least 15% below the same model sold new today, including postage when that is recorded, and including any eBay Buyer Protection fee on used items from private eBay sellers. Both the used price and the new price must have been checked within 7 days, or the deal is hidden automatically. The fields, including a private `evidence` record that is never shown on the site, are documented in `scripts/apply-shortlist.py`. The comparison is applied in `js/affiliate.js`.

## Travel deals

Hotel, flight and holiday bookings (including B&Bs listed through a booking site) use the same 15% minimum as every other deal, measured against the same seller's average price for those same dates over the last 30 days. A travel deal is only listed once we have at least 30 days of recorded price checks for that seller, hotel or route, and dates. The public card shows a `−X%` badge, “Save X% vs usual price”, and “Usual: £X at [Seller], 30-day average for these dates, checked …”, with the seller linked. Luggage and holiday clothing in Travel & Holiday use the standard reference-price rule.

Optional fields (items.json and the `deals` table) are documented in `js/travel.js` and `supabase/migrations/20261206121000_travel_deals.sql`. The 15% check is applied in `js/travel.js` (`travelCompare`) and by `scripts/deals-health.mjs`. Private price history is stored in `travel_price_checks`, not shown to visitors. Do not invent travel deals or prices; example cards used in design previews are injected only on localhost and are never written to `items.json`.

## Live deals (Supabase)

The home shortlist, deal pages and the browse page read the public `deals` table in Supabase with the read-only anon key in `js/config.js`. The database rule (see `supabase/migrations/`) only lets visitors see deals that are published, not expired, and checked within the last 7 days. `js/live-deals.js` turns each row into the same shape as `items.json`, so the rules in `js/affiliate.js` (tracked links, Amazon cards, used-versus-new totals) apply unchanged. If Supabase cannot be reached, the home page and deal pages use `assets/shortlist/items.json`, with the same 7-day rule.

- **Who it's for:** a deal can carry `gender` (`men`, `women`, `boys`, `girls`, `baby`, `unisex`, or the legacy value `kids`; blank = not set, shown under All only). Unisex shows under both Men and Women; `kids` shows under both Boys and Girls. Shop for chips (`?for=women`) are always shown in Clothing & Shoes, Sports & Fitness, Beauty & Hair, and Jewellery & Watches. Elsewhere they appear only when deals in that view have the field. Set the field only when it is obvious from the product. Needs `supabase/migrations/20261206114000_deal_audience_ages.sql` on the live project before boys, girls or baby are written.
- **Price filter:** Under £10, £20, £30, £40 and £50 (`?under=20`) use the total you pay (price + postage + any eBay Buyer Protection fee, `totalToPay()` in `js/affiliate.js`). Amazon cards have no price and are never matched. Older `?price=` links for £100, £250 or £500 fall back to All.
- **Search suggestions** (`js/suggest.js`) come from the deals loaded in the browser: retailers, brands, the nine categories and deal titles. No external service.
- **Share** (`js/share.js`) shares the MintFind deal page, never a retailer or affiliate link. Deal pages update their link-preview tags in the browser; apps that read only the raw HTML show the general MintFind card.
- **Amazon deals:** the card shows the product name, a short line taken from that name, the category, and a “See today's price on Amazon” button. No price, percentage or product image is shown. The public `items.json` row has no Amazon prices. Checked prices and Camel notes are written only to the private `deal_evidence` table when you run `scripts/seed-supabase.mjs` with the Deal Scout file available. Tracking (`?tag=mintfind-21`) is added at display time. Deals sitting exactly on the 15% line are held back.
- Copy `items.json` into Supabase: `node scripts/seed-supabase.mjs` prints SQL to paste into the Supabase SQL editor.
- Scheduled checks: `.github/workflows/deal-checks.yml` runs `scripts/deals-health.mjs` every 6 hours once it is switched on. It does nothing until the repository variable `MINTFIND_CHECKS_ENABLED` is `true`.
- What to renew and what to do when an alert arrives: `docs/MAINTENANCE.md`.

## Discount codes

`/codes/` lists shop discount codes of at least 30% off. The page reads the public `discount_codes` table in Supabase with the same read-only anon key. Visitors only see rows that are active, not expired, at least 30% off, and checked within the last 7 days. If the table cannot be reached, the page falls back to `assets/codes/codes.json`, which is kept empty until real codes exist. Nothing is invented to fill the page.

The database migration `supabase/migrations/20261206133000_discount_codes.sql` was applied to production on 6 Dec 2026 (the table starts empty).

A tap on a code copies it and opens the shop in a new tab through our tracked link. The share button shares the MintFind codes page, never the shop link.

## Deals email

The home page (just after the shortlist, beside the Top deals panel), a dismissible in-feed card after the sixth deal in lists and category pages, and the footer include a sign-up box for a deals email, sent on Mondays and Thursdays. The consent box is never pre-ticked. You can optionally tick one or more of the nine deal categories; if you leave them unticked, we send all deals. A successful sign-up stores the email address, the exact consent wording, the time, which form was used (`home`, `footer` or `infeed`), and any categories ticked, as a `pending` row in `public.subscribers`. A confirmation email is sent from GitHub Actions (never from the browser). The `/confirm/?t=` page calls a public RPC with the token only, then sends the visitor to `/subscribed/` or `/confirm-failed/`. Only confirmed rows are later copied to Brevo list 3 (still named "Weekly deals" in Brevo; the list id stays 3).

- The migrations `supabase/migrations/20261206120000_subscribers.sql` and `supabase/migrations/20261206134500_subscriber_confirm.sql` were applied to the live database on 6 December 2026 (as `subscribers`, then `subscriber_confirm`). Two further migrations, `20261206164000_subscriber_consent_twice_a_week.sql` then `20261206164100_subscriber_categories.sql`, update the allowed consent wording and add an optional `categories` column. Apply those to production on Publish, in that order, before or with the site push — not before. New sign-ups will fail if the site goes live first.
- Row-level security lets the public anon key insert a pending row only. It cannot read, update or delete the list, and it cannot set a row to confirmed. Tokens are created in the database, not in the browser. Confirm and unsubscribe go through `confirm_subscription` and `unsubscribe_subscription`.
- A hidden honeypot and a short server-side flood cap (20 new rows in 10 minutes) are there to blunt spam.
- Steven has chosen and set up Brevo (domain authenticated, sender `hello@mintfind.co.uk`, list "Weekly deals" id 3 — the list is not renamed in this change). The Brevo API key must never appear in browser JavaScript or in this repository; it lives only as the GitHub secret `BREVO_API_KEY`. Confirmation emails are drafted in `emails/confirm.html` and sent by `scripts/send-confirm-email.mjs` from `.github/workflows/newsletter-confirm.yml` (on every push to `main`, then every 10 minutes). `scripts/sync-brevo.mjs` (and `.github/workflows/newsletter-sync.yml`) copy confirmed rows to list 3 (`BREVO_LIST_ID` defaults to 3) every 30 minutes, including any category picks on the `CATEGORIES` contact attribute when the array is not empty. The sync script creates that multiple-choice attribute in Brevo if it is missing, and adds any missing slug options if it already exists, so there is no manual step in the dashboard. Workflow schedules are unchanged. Both workflows have sending switched on in the workflow file. We use our own confirm tokens, not a Brevo DOI template. Steps for Steven are in `docs/MAINTENANCE.md`.
- Rebuild the campaign HTML preview with `node scripts/build-weekly-email.mjs` (the filename is kept). It uses only deals in `assets/shortlist/items.json` whose prices were checked within 7 days, groups them by category, adds UTM tags to deal links (`utm_source=newsletter`, `utm_medium=email`, `utm_campaign` as the send date, `utm_content` as the category slug), and never invents a deal or a price. Amazon cards are included without a price or an image. Optional `--category <slug>` limits the shortlist to one category, for a later per-segment send. Output: `emails/weekly.html`, from `emails/weekly.template.html`. Rebuild the confirmation preview with `node scripts/build-confirm-email.mjs` (placeholder links only, nothing sent). Output: `emails/confirm.preview.html`.

### Provider notes

Limits below were checked on 6 December 2026 from the vendors' own help or pricing pages, or (for one paid-tier figure) a recent secondary source. Confirm on the official page if a limit matters. Steven has chosen Brevo and the account is set up; the other rows are kept only as context.

| Provider | Free plan (as checked) | Fits a twice-weekly email? | Notes |
| --- | --- | --- | --- |
| [Brevo](https://help.brevo.com/hc/en-us/articles/208580669-What-are-the-limits-of-the-Free-plans) | 300 emails a day, 100,000 contacts, no time limit. "Sent with Brevo" stays on Free. | Each send reaches at most about 300 people, and confirmation emails count towards the same daily cap. Past about 250 subscribers you will need a paid plan or to split a send. | Official help page, checked 6 Dec 2026. A common first choice. |
| [Buttondown](https://buttondown.com/pricing) | Free for the first 100 subscribers. Assumes at most one email a day to the whole list. | Yes, while the list is under 100. | Official pricing page, checked 6 Dec 2026. Simple, newsletter-only. Past 100 it charges a monthly fee (the page asks for your list size). |
| [Resend](https://resend.com/docs/knowledge-base/account-quotas-and-limits) | Transactional: 100 emails a day and 3,000 a month. Marketing: unlimited emails to up to 1,000 contacts a month. 3 domains. | Yes, as a transactional sender for confirm and unsubscribe mail, or for marketing to up to 1,000 contacts. The 100-a-day cap applies to transactional mail only. | Official docs, checked 6 Dec 2026. Better as the sending API than as a full newsletter tool. |
| [Mailchimp](https://mailchimp.com/help/about-mailchimp-pricing-plans/) | 250 contacts and 500 sends a month, at most 250 a day. 1 audience, 1 user. Branding stays. | Tight for a twice-weekly email: 500 sends a month covers two sends a week to at most about 60 people (eight sends), or fewer if you also send confirmations. | Official help page, checked 6 Dec 2026. Fine for a very small start; the send cap is the constraint. |

Steven has chosen and set up Brevo (see `docs/MAINTENANCE.md`). The privacy page names Brevo. The ICO data protection fee still applies if he is not exempt (tier 1 is £52 a year, or £47 by direct debit, from the [ICO fee guide](https://ico.org.uk/fee-guide), checked 6 Dec 2026).

## Fonts

Cormorant Garamond (wordmark and headings) and Inter (body) are licensed under the SIL Open Font License. See `fonts/OFL-CormorantGaramond.txt` and `fonts/OFL-Inter.txt`.
