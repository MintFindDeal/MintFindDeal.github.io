-- MintFind: live deals for the website.
--
-- Adds the fields the site shortlist already uses (from assets/shortlist/items.json)
-- to public.deals, a private evidence table, and a stricter public read rule:
-- visitors (anon and signed-in app users) only see rows that are published,
-- not expired, and checked within the last 7 days (London calendar days).
-- Used rows also need a new-price comparison checked within 7 days.
--
-- Safe to run once on the live project. It only adds columns, constraints,
-- an index, a function, a table and policies. It does not delete any rows.
-- Existing rows get checked_at = updated_at, so rows not checked in the
-- last 7 days (for example the source = 'seed' test rows) stop being public.

begin;

-- 1. New columns -------------------------------------------------------------
alter table public.deals
  add column if not exists slug text,
  add column if not exists published boolean not null default true,
  add column if not exists checked_at timestamptz,
  add column if not exists expires_at timestamptz,
  add column if not exists expired_reason text,
  add column if not exists share_url text,
  add column if not exists asin text,
  add column if not exists hide_price boolean not null default false,
  add column if not exists affiliate boolean,
  add column if not exists rrp boolean not null default false,
  add column if not exists ref_label text,
  add column if not exists ref_caption text,
  add column if not exists condition_label text,
  add column if not exists seller_name text,
  add column if not exists seller_type text,
  add column if not exists postage numeric(10,2),
  add column if not exists new_price_gbp numeric(10,2),
  add column if not exists new_delivery_gbp numeric(10,2),
  add column if not exists new_retailer text,
  add column if not exists new_url text,
  add column if not exists new_checked_at timestamptz;

comment on column public.deals.slug is 'Short name used in /deal/?s=slug links. Unique when set.';
comment on column public.deals.published is 'False hides the row from the site and the app.';
comment on column public.deals.checked_at is 'When the listed price (or, for Amazon, the 30% rule) was last checked. Rows older than 7 days are hidden.';
comment on column public.deals.expires_at is 'Hidden from this time. Set by the scheduled check or the importer.';
comment on column public.deals.share_url is 'Exact eBay share link, used as issued.';
comment on column public.deals.hide_price is 'True for Amazon rows: no price or image is shown.';
comment on column public.deals.affiliate is 'True or false forces the Ad label; null works it out from the retailer.';
comment on column public.deals.seller_type is 'Used eBay rows: private or business. Missing is treated as private (Buyer Protection fee added).';
comment on column public.deals.postage is 'Postage on the used item in GBP. 0 means free. Null means not recorded.';
comment on column public.deals.new_price_gbp is 'Used rows: same model, same specification, new and in stock today at a linkable UK retailer. Never an RRP, Amazon or eBay.';

-- Backfill: existing rows were checked when they were last updated.
update public.deals set checked_at = coalesce(updated_at, created_at, now()) where checked_at is null;

alter table public.deals
  alter column checked_at set default now(),
  alter column checked_at set not null;

-- 2. Constraints -------------------------------------------------------------
alter table public.deals
  add constraint deals_slug_key unique (slug),
  add constraint deals_slug_format check (slug is null or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add constraint deals_seller_type_known check (seller_type is null or seller_type in ('private', 'business')),
  add constraint deals_postage_check check (postage is null or postage >= 0),
  add constraint deals_new_price_check check (new_price_gbp is null or new_price_gbp > 0),
  add constraint deals_new_delivery_check check (new_delivery_gbp is null or new_delivery_gbp >= 0),
  add constraint deals_new_url_https check (new_url is null or new_url ~* '^https://'),
  add constraint deals_share_url_https check (share_url is null or share_url ~* '^https://'),
  add constraint deals_ref_label_known check (ref_label is null or ref_label in ('Was', 'Previously', 'RRP')),
  add constraint deals_new_ref_not_marketplace check (
    new_retailer is null or new_retailer !~* '^(amazon|ebay)'
  );

-- 3. Freshness cut-off --------------------------------------------------------
-- Start of the London calendar day 7 days ago. Matches the 7-day rule in js/affiliate.js
-- (a check dated 5 Dec is shown up to and including 12 Dec).
create or replace function public.deal_fresh_cutoff()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select ((now() at time zone 'Europe/London')::date - 7)::timestamp at time zone 'Europe/London';
$$;

comment on function public.deal_fresh_cutoff() is 'Oldest check time a public deal may have (7 London calendar days).';

-- 4. Index for the public read rule and the scheduled check ------------------
create index if not exists deals_public_idx
  on public.deals (checked_at desc)
  where published;

-- 5. Public read rule ---------------------------------------------------------
drop policy if exists "Deals are publicly readable" on public.deals;

create policy "Live deals are publicly readable"
  on public.deals
  for select
  to anon, authenticated
  using (
    published
    and (expires_at is null or expires_at > (select now()))
    and checked_at >= (select public.deal_fresh_cutoff())
    and (
      condition is distinct from 'used'
      or (
        new_price_gbp is not null
        and new_retailer is not null
        and new_url is not null
        and new_checked_at >= (select public.deal_fresh_cutoff())
      )
    )
  );

-- Visitors only ever read. RLS already blocks writes (there is no write policy),
-- but TRUNCATE is not covered by RLS, so take away every write privilege too.
revoke insert, update, delete, truncate, references, trigger on public.deals from anon, authenticated;
grant select on public.deals to anon, authenticated;

-- 6. Keep updated_at honest, so the 24-hour "nothing new" alert can trust it ---
create or replace function public.deals_touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.deals_touch_updated_at() from public, anon, authenticated;

drop trigger if exists deals_touch_updated_at on public.deals;
create trigger deals_touch_updated_at
  before update on public.deals
  for each row
  execute function public.deals_touch_updated_at();

-- 7. Private evidence (never shown on the site or in the app) -----------------
create table if not exists public.deal_evidence (
  id bigint generated always as identity primary key,
  deal_id uuid not null references public.deals (id) on delete cascade,
  checked_at timestamptz not null default now(),
  used_price_seen numeric(10,2),
  new_price_seen numeric(10,2),
  postage_seen numeric(10,2),
  screenshot text,
  notes text
);

create index if not exists deal_evidence_deal_id_idx on public.deal_evidence (deal_id);

alter table public.deal_evidence enable row level security;
-- No policies: only the service role (scheduled jobs, importer) can read or write it.
revoke all on public.deal_evidence from anon, authenticated;

-- 8. Security advisor fix: pin the search path of the existing size-sorting helper.
do $$
begin
  if to_regprocedure('public.deal_size_sort_key(text)') is not null then
    alter function public.deal_size_sort_key(text) set search_path = '';
  end if;
end;
$$;

commit;
