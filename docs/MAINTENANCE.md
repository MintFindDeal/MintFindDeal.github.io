# MintFind maintenance checklist

This is the list of things that keep MintFind running once it is set up, and what to do when something goes wrong. It is written so that nobody has to change the website or the app day to day.

Never paste a password, key or token into this file, an email, a chat or a screenshot. Keys live only in the places named below (GitHub secrets, Supabase, Expo, the eBay and Awin dashboards). If one is ever shown by mistake, make a new one and delete the old one.

Note: this repository is public and is also the website, so this file can be read at mintfind.co.uk/docs/MAINTENANCE.md. Keep it free of anything private.

## How it works, in one minute

- **The website** is plain files on GitHub Pages (repository `MintFindDeal/MintFindDeal.github.io`, domain `mintfind.co.uk`).
- **The deals** live in one Supabase table (`deals`, project `lgnfmrfynbicpwgypmfm`). The website and the app both read it.
- **The database decides what visitors see.** A deal is only shown when it is published, has not expired, and its price was checked in the last 7 days. A used deal also needs its new-price comparison checked in the last 7 days. Anything older disappears by itself, even if every scheduled job stops.
- **If Supabase cannot be reached**, the home page and deal pages fall back to `assets/shortlist/items.json`, with the same 7-day rule. If nothing passes, the page says new deals are on their way. It never shows made-up deals.
- **Discount codes** (table created by `supabase/migrations/20261206133000_discount_codes.sql`, applied to production on 6 Dec 2026) live in the `discount_codes` table. The `/codes/` page only shows a code that is active, at least 15% off (codes share the same 15% floor as deals), not expired, and checked in the last 7 days. If the table cannot be reached, it falls back to `assets/codes/codes.json`, which is empty until real codes exist. It never shows made-up codes.
- **Scheduled checks** run on GitHub's computers every 6 hours (`.github/workflows/deal-checks.yml`). They expire stale deals, unpublish deals whose shop page has gone (404 or 410), and raise an alert when something is wrong.
- **Alerts** are GitHub's own failure emails. No other email service is used.

## Every week (5 minutes)

- [ ] Open the home page on your phone. Check there are deals and the "Prices checked" date is within the last week.
- [ ] Open GitHub > the repository > **Actions** > **Deal checks**. The latest runs should have green ticks.

## Every month

- [ ] Look at the Supabase dashboard for the project: no warnings about the free plan, storage or the project being paused.
- [ ] In GitHub, check that **Deal checks** is not marked "disabled". GitHub turns off scheduled jobs in a public repository after 60 days with no commits. It emails a warning first. If it happens, open the workflow and press **Enable workflow**.
- [ ] Check the Amazon Associates, eBay Partner Network and Awin dashboards for messages or policy notices.

## Every year

| When | What | What to do |
| --- | --- | --- |
| Before the domain's renewal date | `mintfind.co.uk` domain | Log in at the company the domain was bought from. Turn on auto-renew and check the card on file. Write the renewal date here: ____ |
| Each year, by 31 August | **Google Play target API** | Google requires every new app and update to target a recent Android version. From 31 August 2026 that is Android 16 (API level 36); it moves up each year. Rebuild the app with the latest Expo SDK, check the target in the build, upload the new AAB to a closed test, then release. An app that is not updated slowly stops showing to new users on newer phones. Google sometimes offers an extension in Play Console (Policy status page). |
| Renewal date of the Apple Developer Program | Apple account | The yearly fee must be paid or the iOS app is removed from the App Store. Write the date here: ____ |
| Once a year | Google Play account | Sign in to Play Console so the account stays active, and answer any identity or contact checks. |
| Once a year | GitHub account | Check the email address and two-factor sign-in still work. |

## Keys and tokens

Where each key is kept, and when it needs attention. Values are never written here.

| Key | Where it is stored | Expires? | What to do |
| --- | --- | --- | --- |
| Supabase anon (public) key | `js/config.js` and the app | The current key runs to November 2036 | Nothing for now. It can only read live deals. If Supabase retires legacy keys, switch both the site and the app to the new publishable key. |
| Supabase secret key (or service_role key) | GitHub > Settings > Secrets and variables > Actions > `SUPABASE_SECRET_KEY` | No fixed expiry | Never put it in the website, the app or any file. If it may have leaked, make a new one in Supabase > Project Settings > API Keys, update the GitHub secret, then delete the old one. |
| eBay developer keys (client ID and secret) | GitHub secrets `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | The keys do not expire. The short-lived access token is fetched fresh on each run. | eBay can switch keys off if the account-deletion notification setting is not kept up in the eBay developer portal (Alerts and notifications). Check there if eBay imports start failing. |
| Awin API token and publisher ID | GitHub secrets `AWIN_API_TOKEN`, `AWIN_PUBLISHER_ID` | Valid until you make a new one | If you make a new token in Awin, update the GitHub secret the same day. |
| Brevo API key | GitHub > Settings > Secrets and variables > Actions > `BREVO_API_KEY` only. | Until you delete it in Brevo | Never put it in the website, the app, a file or a chat. Confirmation emails and the list sync run in GitHub Actions and read this secret there. The key needs Contacts, Email campaigns, and Transactional emails. If it may have leaked, make a new one in Brevo, update the GitHub secret, then delete the old key in Brevo. |
| `EXPO_TOKEN` | Expo account and wherever app builds run | Depends on how it was made; Expo tokens can be set with no expiry | If builds fail with an authentication error, make a new robot token in Expo and replace the old one. |
| GitHub access used by build helpers | GitHub > Settings > Developer settings | Fine-grained tokens have an end date | Note the end date here: ____. Make a new one a week before. |

## Amazon Associates: 3 sales in 180 days

Amazon closes a new Associates account unless it makes **3 qualifying sales within 180 days** of approval. Write the approval date here: ____. The deadline is 180 days later: ____.

- If the deadline is close and there are fewer than 3 sales, the account will be closed. You can apply again later.
- Until then, Amazon deals on MintFind show no price and no image, only "See today's price on Amazon" with the `mintfind-21` tag. That is on purpose: Amazon only allows prices from its own data feeds.

## Turning on the scheduled checks (one time)

In the GitHub repository, **Settings > Secrets and variables > Actions**:

1. **Secrets**: add `SUPABASE_URL` (`https://lgnfmrfynbicpwgypmfm.supabase.co`) and `SUPABASE_SECRET_KEY`.
2. **Variables**: add `MINTFIND_CHECKS_ENABLED` = `true`.
3. Open **Actions > Deal checks > Run workflow** once, with "Report only" ticked, and check it goes green.
4. **Settings > Notifications** (your own GitHub settings, not the repository's): under **Actions**, tick **Email** and **Only notify for failed workflows**. Make sure the GitHub account's notification email is `mintfinddeals@gmail.com`.

GitHub sends scheduled-run emails to the account that last changed the schedule line in the workflow file (or last re-enabled it). If that was a helper account, press **Disable workflow** then **Enable workflow** while signed in as MintFindDeal, so the emails come to you.

When the eBay and Awin importer is added (`scripts/import-deals.mjs`), also add the eBay and Awin secrets, then set `MINTFIND_IMPORT_ENABLED` = `true` and `EXPECT_DAILY_DEALS` = `true`.

Leave `MINTFIND_IMPORT_ENABLED` unset (or `false`) for now: eBay has its own workflow (next section), and the combined eBay and Awin importer file does not exist yet.

## eBay UK importer (every 6 hours)

**Actions > Import eBay deals** reads new, fixed-price eBay UK listings that eBay itself shows with a "Was" price, keeps those at least 15% off, and saves them to the live deals table with a private evidence row. Each run updates `checked_at` on every deal it sees again, and hides eBay deals not seen for 7 days. Used items are not imported: they need a verified new-price comparison at a UK shop, and there is no automated lookup for that yet.

One time, once eBay approves the developer account: in **Settings > Secrets and variables > Actions** add `EBAY_CLIENT_ID` (the Production **App ID**) and `EBAY_CLIENT_SECRET` (the Production **Cert ID**). `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `EBAY_CAMPAIGN_ID` are already used by this workflow. Until the two eBay keys exist, every run ends green with a one-line notice and does nothing.

First real run: **Actions > Import eBay deals > Run workflow** with "Report only" ticked, read the summary (listings read, deals that passed, why others were skipped), then run it again with the tick removed. To pause it, add the variable `MINTFIND_EBAY_IMPORT_PAUSED` = `true`.

## When an alert arrives

The email comes from GitHub and says **"Run failed: Deal checks"**. Open it, then open the failed run. The summary at the top lists the problem in plain words.

| The run says | What it means | What to do |
| --- | --- | --- |
| "No deals were added or re-checked in the last 24 hours" | The importer ran but found nothing, or did not run | Open the **Import deals** job. If it says 401 or 403, an eBay or Awin key has stopped working: check the dashboard, then update the GitHub secret. If it found no deals that pass the 15% rule, nothing needs fixing; it will pick up again. |
| "The site has no deals to show" | Every deal is older than 7 days or expired | Same as above. The site is showing an honest "new deals are on their way" message meanwhile. |
| "The import job failed" | The importer crashed | Open the **Import deals** job and read the last red lines. Most often a key has expired or eBay or Awin had an outage. Run it again from the Actions tab once fixed. |
| "Step ... failed: ... answered 401" | The Supabase secret key is wrong or was replaced | Make a new secret key in Supabase and update `SUPABASE_SECRET_KEY`. |
| "Step ... failed: ... fetch failed" or "answered 5xx" | Supabase was down or paused | Open the Supabase dashboard. If the project is paused, press **Restore**. Otherwise wait an hour; the next run will tell you if it has cleared. |
| "MINTFIND_IMPORT_ENABLED is true but scripts/import-deals.mjs is missing" | The importer switch was turned on early | Set `MINTFIND_IMPORT_ENABLED` back to `false` until the importer is added. |

To stop all scheduled checks at once, set `MINTFIND_CHECKS_ENABLED` to `false`. Visitors are still protected: the database hides stale deals by itself.


## Travel deals (15% below the 30-day usual price)

Hotel, flight and holiday deals use a different floor from product deals.

- **Floor:** at least 15% below the usual price, the same floor as every other deal. Luggage and holiday clothing in Travel & Holiday use the standard reference-price rule.
- **Usual price:** the same seller's average price for those same dates, taken from the prices recorded for that seller, hotel or route, and dates, over the last 30 days. Never a list price, an RRP, or a "from" price we cannot show.
- **History required:** do not list a travel deal until there are at least 30 days of recorded price checks for that seller, hotel or route, and dates. The earliest check is stored as `usual_history_from`. The checks themselves live in the private `travel_price_checks` table (and may also be noted in `deal_evidence`). Visitors never see those tables.
- **Working out the average:** `public.travel_usual_price(seller, travel_key, stay_from, stay_to, as_of)` averages checks from the last 30 days and returns `history_ok` only when the recorded history spans at least 30 days. The importer should call this (or the same rule in `js/travel.js`) before publishing.
- **On the card:** badge `−X%`, gold line “Save X% vs usual price”, and “Usual: £X at [Seller], 30-day average for these dates, checked …”, with the seller linked.
- **Freshness:** `usual_checked_at` and the deal's own `checked_at` must be within 7 days, like every other deal. The scheduled check unpublishes a travel deal that is no longer 15% below its usual price.
- **Migration:** `supabase/migrations/20261206121000_travel_deals.sql`. Applied to production on 6 Dec 2026 after Publish.

## Adding or fixing a deal by hand

- Small fixes (for example a wrong title): edit the row in Supabase > Table Editor > `deals`. The site shows the change straight away.
- To hide a deal: set `published` to `false`.
- To copy the hand-kept list in `items.json` into Supabase: run `node scripts/seed-supabase.mjs` and paste the SQL it prints into the Supabase SQL editor. It only uses prices already in `items.json`.
- Never type an RRP or a "was" price that the shop did not actually charge recently. Used deals must compare with the same model sold new today at a UK shop we can link to (never Amazon or eBay), and be at least 15% cheaper including postage and any eBay Buyer Protection fee.

## Deals email

The website can record a request for the deals email, sent on Mondays and Thursdays (home page, footer, and an in-feed card in deal lists). Those requests are stored in the Supabase `subscribers` table as `pending`. Sign-up can include optional category picks; an empty list means all deals. We send our own confirmation email (double opt-in), within seconds of sign-up, from a Supabase Edge Function (GitHub Actions is the backup), and only then copy the person to Brevo's "Weekly deals" list (id 3). Do not rename or recreate that list in this change; you can rename "Weekly deals" in the Brevo dashboard later if you like, as long as the id stays 3. The campaign itself is still sent by hand in Brevo from `emails/weekly.html` (filename kept). Workflow schedules are unchanged.

Steven has chosen **Brevo** as the sending service. The account, domain, sender and list are in place: `mintfind.co.uk` is authenticated (DKIM `brevo1` / `brevo2`, DMARC `p=none`, branded links `em.mintfind.co.uk`), the sender is `hello@mintfind.co.uk` ("MintFind"), and the contact list "Weekly deals" has id 3. The script defaults `BREVO_LIST_ID` to 3; you can also set that as a GitHub Actions variable, but it is not a secret.

The first two migrations were applied to the live database on 6 December 2026: `subscribers` then `subscriber_confirm`. Two further migrations are in this branch and must be applied on Publish, in this order, before or with the site push (not before, and not after the site is live on its own):

1. `supabase/migrations/20261206164000_subscriber_consent_twice_a_week.sql` — allows the new consent wording ("Email me the best deals twice a week, on Mondays and Thursdays. Unsubscribe any time.") as well as the older weekly wording already stored for existing subscribers.
2. `supabase/migrations/20261206164100_subscriber_categories.sql` — adds `categories text[]` (default `{}`), checks values against the nine slugs, and grants anon insert on that column only.

New sign-ups will fail if the site goes live before those migrations. Do not apply them until Publish.

Brevo's Free plan allows 300 emails a day (checked 6 December 2026). Each campaign send therefore reaches at most about 300 people, and confirmation emails count towards the same cap. Past about 250 subscribers you will need a paid plan or to split a send.

The Brevo API key must never be put in the website, in this file, in a chat or in a screenshot. It lives only as the GitHub Actions secret `BREVO_API_KEY`. Confirmation emails are sent within seconds by the Supabase Edge Function `send-confirm-email`, started by a database trigger (`subscribers_notify_confirm`, through pg_net) when a sign-up is stored. For that, a second Brevo API key (name it "Supabase instant confirm" in Brevo; a GitHub secret cannot be read back, so it is a separate key) is stored as a **Supabase** function secret named `BREVO_API_KEY` (Supabase dashboard > Edge Functions > Secrets), because the function cannot read GitHub secrets. If either key leaks, delete just that key in Brevo and make a new one. `.github/workflows/newsletter-confirm.yml` (every 10 minutes when GitHub runs it, and after a push to `main`) is the backup: it only emails rows at least 2 minutes old that have not been sent, so nobody gets two. `.github/workflows/newsletter-sync.yml` then copies only confirmed subscribers to list 3 (every 30 minutes). Both senders stop at 150 confirmation emails in 24 hours so confirmations cannot use up Brevo's 300 a day. To switch the instant sender off, run `drop trigger if exists subscribers_notify_confirm on public.subscribers;` in the Supabase SQL editor; the backup carries on alone. Tests: `deno test --allow-read --allow-env supabase/functions/send-confirm-email/` and `node scripts/tests/test-send-confirm-email.mjs`.

We use MintFind's own confirm-token links (`/confirm/?t=…`), not Brevo's double opt-in (DOI) templates. You do **not** need to create a DOI template in Brevo. The postal address for the legal email footer should stay in your Brevo profile only. Do not put it on the website or in this repository.

The Edge Function in `supabase/functions/send-confirm-email` is deployed with "Verify JWT" off (via `.github/workflows/deploy-functions.yml`, which uses the official Supabase CLI and Docker so `confirm.html` is bundled) and checks the row id and confirm token against the database itself. The workflow needs the GitHub secret `SUPABASE_ACCESS_TOKEN` (made at https://supabase.com/dashboard/account/tokens, with Edge Functions write permission). After that secret is set, run **Actions > Deploy Edge Functions > Run workflow** once, or it will run itself when function files are pushed to `main`. Its email template is a copy of `emails/confirm.html`; if you edit one, edit the other (they must stay identical).

### Automated deals email (Mondays and Thursdays)

`.github/workflows/newsletter-digest.yml` runs `scripts/send-deals-email.mjs` at 08:00 UTC on Mondays and Thursdays and sends the deals email through Brevo's transactional API, one email per person. It uses the same three secrets as the confirm and sync workflows (`BREVO_API_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`) and optionally `EBAY_CAMPAIGN_ID` (otherwise the site's own campaign ID from `js/affiliate.js`).

- **Which deals:** the site's own rules, by loading `js/affiliate.js`, `js/travel.js` and `js/live-deals.js`: published, not seed, not expired, checked in the last 7 days, used deals that still beat new by 15%. Hotel and flight packages are left out. If nothing passes, nothing is sent. Amazon deals show no price, no % off and no picture, with a gold "See today's price on Amazon" button labelled Ad (tag `mintfind-21`). Other deals show the stored price, the honest earlier-price label (Was, RRP or Previously) and the saving. eBay links carry campaign `5339274263`.
- **Who:** confirmed and not unsubscribed in Supabase (the site's unsubscribe link writes there), **and** on Brevo list 3 with no Brevo block or list unsubscribe. If Brevo cannot be read, nothing is sent. Each person's own `/unsubscribe/?t=` link is in the email, with a `List-Unsubscribe` header.
- **Categories:** no categories ticked means every deal; ticked categories mean only those, and nobody is emailed if none match.
- **No double sends and the 300 a day:** each send is claimed in `digest_sends` (one row per person per London day) before it goes. A run sends at most 200, and never more than 300 minus 10 spare minus every confirmation and digest email in the last 24 hours. If more people are waiting, run the workflow again later the same day; it carries on without repeats.
- **Needs the migration** `supabase/migrations/20261211120000_digest_sends.sql` applied once before the first real send. A real send stops before sending anything without it; a dry run says so.
- **Preview safely:** Actions > Newsletter deals email > Run workflow with *dry_run* left on. It lists how many people would get which categories, sends nothing, records nothing, and attaches the email as `deals-email-preview`. Switch *dry_run* off and give *test_email* to send one test email to that address only.
- **Pause:** set the repository variable `DIGEST_PAUSED` to `true` to skip the scheduled sends without a code change.
- **Before each send day:** Deal Scout's deals must have been checked in the last 7 days, or they drop out of the email. Tests: `node scripts/tests/test-send-deals-email.mjs` (and `node scripts/tests/test-newsletter-repeat.mjs` if playwright-core and Chrome are installed).
- **eBay Partner Network** requires written approval before eBay links are promoted by email. Confirm that with EPN before any eBay deal goes in the email.

A second sign-up with an address already on the list (HTTP 409) now shows "You're already signed up." with the next steps, instead of the thank-you text.

### What Steven still needs to do

The new API key (Contacts, Email campaigns, and Transactional emails) is already in the GitHub secret, and the old key has been deleted.

1. In your Brevo profile or company settings, keep your own postal address for the legal footer of emails you send through Brevo. We will not put an address in the website or in our templates.
2. **Add Brevo to the existing SPF record.** `mintfind.co.uk` already has a single SPF TXT (`v=spf1 include:_spf.mx.cloudflare.net ~all`). Do not add a second SPF record. Edit that one record to:

   `v=spf1 include:_spf.mx.cloudflare.net include:spf.brevo.com ~all`

   DKIM and DMARC (`p=none`) are already in place, so mail can still authenticate on DKIM until SPF is updated, but including Brevo in the one SPF record is the right setup.
3. After this branch is pushed to `main`, do the post-push test in the release notes: a test sign-up with mintfinddeals@gmail.com, then clean it up. Apply the two new migrations first (or in the same Publish step, migrations before the site).

You do not need to create a double opt-in template, a confirmation landing page, a new list, a contact attribute in the Brevo dashboard, or any GitHub variable to turn sending on. The sync script creates the `CATEGORIES` multiple-choice attribute (with the nine slugs) if it is missing, and adds any missing slug options if it already exists. You can rename the existing "Weekly deals" list in Brevo if you like; keep list id 3.

### How sending works, once `main` has this branch

- A sign-up is stored as `pending`. The browser never sees the Brevo key or the tokens.
- **Instant confirm email**: the database trigger calls the Edge Function as soon as the sign-up is stored. If that fails for any reason, the backup below sends it a few minutes later.
- **Newsletter confirm emails (backup)** runs after a push to `main`, then every 10 minutes, and can be started by hand (Actions > Newsletter confirm emails > Run workflow). Leave "Report only, send nothing" **unchecked** when you want a real send. Needed secrets: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `BREVO_API_KEY`.
- The person taps the link on `/confirm/?t=…` and is sent to `/subscribed/` or `/confirm-failed/`.
- **Newsletter sync** then copies only `confirmed` rows to list 3, every 30 minutes, or by hand (Actions > Newsletter sync > Run workflow, again uncheck "Report only" for a real copy). Before it copies anyone, it checks GET `/v3/contacts/attributes` and creates `CATEGORIES` as a normal multiple-choice attribute with the nine slugs if it is missing. If the attribute is already there but some slugs are missing, it adds them. A dry run only reports what it would create.

### Checklist

- [x] Brevo account created (Free plan is enough to start).
- [x] `mintfind.co.uk` authenticated in Brevo (DKIM `brevo1` / `brevo2`, DMARC `p=none`, branded links `em.mintfind.co.uk`).
- [x] Sender `hello@mintfind.co.uk` ("MintFind") is ready.
- [x] Contact list "Weekly deals" created (id 3). The sync script defaults to 3. The list is not renamed in this change.
- [x] `BREVO_API_KEY` stored as a GitHub secret, with Contacts, Email campaigns and Transactional emails. The old key has been deleted.
- [x] Subscriber migrations applied to the live database on 6 December 2026 (`subscribers`, then `subscriber_confirm`).
- [x] Confirmation sending and confirmed-only list sync switched on in the GitHub workflow files (they start after the push to `main`). Schedules are unchanged.
- [ ] On Publish, apply `20261206164000_subscriber_consent_twice_a_week.sql` then `20261206164100_subscriber_categories.sql` to production, before or with the site push.
- [ ] Your postal address is in your Brevo profile for the legal footer, not on the site.
- [ ] Add `include:spf.brevo.com` to the existing single SPF TXT (do not create a second SPF record).
- [ ] Privacy page already names Brevo and the category picks. Re-check it before the first Monday or Thursday campaign goes out.
- [ ] Keep the ICO data protection fee up to date if it applies (tier 1 is £52 a year, or £47 by direct debit — see the [ICO fee guide](https://ico.org.uk/fee-guide)). Write the renewal date here: ____
