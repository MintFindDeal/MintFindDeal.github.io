-- MintFind: travel deal fields, a 20% floor for hotel/flight/holiday bookings,
-- and a private price-history table used to work out the usual price.
--
-- Hotels (including B&Bs listed through a booking site), flights and holidays
-- may be published when they are at least 20% below the usual price. The usual
-- price is the same seller's average price for those same dates, taken from
-- recorded checks over the last 30 days. A travel deal is only listed once we
-- have at least 30 days of those checks for that seller, hotel or route, and
-- dates. Luggage and holiday clothing in the Travel & Holiday category are
-- unchanged: they still have to clear 30%, and they do not use these columns.
--
-- Safe to run once on the live project, after Publish. It only adds columns,
-- constraints, a table, a function and a tighter public read rule. It does
-- not delete any rows. Do not apply this to production until Steven says Publish.

begin;

-- 1. Optional travel columns on public.deals ---------------------------------
alter table public.deals
  add column if not exists travel_type text,
  add column if not exists travel_key text,
  add column if not exists destination text,
  add column if not exists stay_from date,
  add column if not exists stay_to date,
  add column if not exists nights integer,
  add column if not exists price_per_person numeric(10,2),
  add column if not exists travel_total_gbp numeric(10,2),
  add column if not exists party_size integer,
  add column if not exists included text,
  add column if not exists departure_airport text,
  add column if not exists usual_price_gbp numeric(10,2),
  add column if not exists usual_source_name text,
  add column if not exists usual_source_url text,
  add column if not exists usual_checked_at timestamptz,
  add column if not exists usual_history_from timestamptz;

comment on column public.deals.travel_type is 'hotel, flight or holiday for a travel booking. Null for ordinary product deals, including luggage and holiday clothing.';
comment on column public.deals.travel_key is 'Stable key for the hotel or route, used to group price checks.';
comment on column public.deals.destination is 'Place name shown on the travel card, for example Palma, Mallorca.';
comment on column public.deals.stay_from is 'First night or outbound date.';
comment on column public.deals.stay_to is 'Departure date or return date. Must be after stay_from.';
comment on column public.deals.nights is 'Length of stay, when it applies.';
comment on column public.deals.price_per_person is 'Headline price per person in GBP, when the deal is sold that way.';
comment on column public.deals.travel_total_gbp is 'Total price in GBP for the party, when known.';
comment on column public.deals.party_size is 'Number of people the total is for, when known.';
comment on column public.deals.included is 'What is included, for example Flights and hotel, breakfast.';
comment on column public.deals.departure_airport is 'UK departure airport for flights and packages.';
comment on column public.deals.usual_price_gbp is 'The same seller''s 30-day average price for these same dates. Never a list price, RRP or an unsourced from-price.';
comment on column public.deals.usual_source_name is 'The seller the usual price was taken from (the same seller as the deal).';
comment on column public.deals.usual_source_url is 'https link to the seller, used on the usual-price line.';
comment on column public.deals.usual_checked_at is 'When the 30-day average was last worked out. Must be within 7 days for the deal to stay public.';
comment on column public.deals.usual_history_from is 'The earliest recorded price check for this seller, hotel or route, and dates. Must be at least 30 days before usual_checked_at before the deal can be listed.';

alter table public.deals drop constraint if exists deals_travel_type_known;
alter table public.deals drop constraint if exists deals_travel_usual_url_https;
alter table public.deals drop constraint if exists deals_travel_price_pp_check;
alter table public.deals drop constraint if exists deals_travel_total_check;
alter table public.deals drop constraint if exists deals_usual_price_check;
alter table public.deals drop constraint if exists deals_nights_check;
alter table public.deals drop constraint if exists deals_party_size_check;
alter table public.deals drop constraint if exists deals_stay_order;
alter table public.deals drop constraint if exists deals_travel_published_ready;

alter table public.deals
  add constraint deals_travel_type_known
    check (travel_type is null or travel_type in ('hotel', 'flight', 'holiday')),
  add constraint deals_travel_usual_url_https
    check (usual_source_url is null or usual_source_url ~* '^https://'),
  add constraint deals_travel_price_pp_check
    check (price_per_person is null or price_per_person > 0),
  add constraint deals_travel_total_check
    check (travel_total_gbp is null or travel_total_gbp > 0),
  add constraint deals_usual_price_check
    check (usual_price_gbp is null or usual_price_gbp > 0),
  add constraint deals_nights_check
    check (nights is null or nights > 0),
  add constraint deals_party_size_check
    check (party_size is null or party_size > 0),
  add constraint deals_stay_order
    check (stay_from is null or stay_to is null or stay_to > stay_from),
  add constraint deals_travel_published_ready
    check (
      published is not true
      or travel_type is null
      or (
        usual_price_gbp is not null
        and btrim(coalesce(usual_source_name, '')) <> ''
        and usual_source_url is not null
        and usual_checked_at is not null
        and usual_history_from is not null
        and usual_history_from <= usual_checked_at - interval '30 days'
        and discount_percent is not null
        and discount_percent >= 20
        and stay_from is not null
        and stay_to is not null
      )
    );

-- 2. Public read rule: travel bookings also need a fresh, evidenced usual price
drop policy if exists "Live deals are publicly readable" on public.deals;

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
    and (
      travel_type is null
      or (
        usual_price_gbp is not null
        and usual_source_name is not null
        and usual_source_url is not null
        and usual_checked_at >= (select public.deal_fresh_cutoff())
        and usual_history_from is not null
        and usual_history_from <= usual_checked_at - interval '30 days'
        and discount_percent is not null
        and discount_percent >= 20
      )
    )
  );

-- 3. Private 30-day price history (never shown on the site or in the app) -----
create table if not exists public.travel_price_checks (
  id bigint generated always as identity primary key,
  seller text not null,
  travel_key text not null,
  stay_from date not null,
  stay_to date not null,
  price_gbp numeric(10,2) not null,
  price_basis text not null default 'per_person',
  checked_at timestamptz not null default now(),
  source_url text,
  deal_id uuid references public.deals (id) on delete set null,
  notes text,
  constraint travel_price_checks_price_ok check (price_gbp > 0),
  constraint travel_price_checks_basis_known check (price_basis in ('per_person', 'total')),
  constraint travel_price_checks_stay_order check (stay_to > stay_from),
  constraint travel_price_checks_url_https check (source_url is null or source_url ~* '^https://')
);

create index if not exists travel_price_checks_lookup_idx
  on public.travel_price_checks (seller, travel_key, stay_from, stay_to, checked_at);

comment on table public.travel_price_checks is 'Private record of a seller''s price for a hotel or route on given dates. Used to work out the 30-day usual price. Never exposed to visitors.';

alter table public.travel_price_checks enable row level security;
revoke all on public.travel_price_checks from anon, authenticated;

-- Average of checks in the last 30 days, but only once the recorded history
-- for that seller, hotel or route, and dates spans at least 30 days.
create or replace function public.travel_usual_price(
  p_seller text,
  p_travel_key text,
  p_stay_from date,
  p_stay_to date,
  p_as_of timestamptz default now()
)
returns table (
  usual_price_gbp numeric,
  check_count integer,
  history_from timestamptz,
  history_ok boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with checks as (
    select c.price_gbp, c.checked_at
    from public.travel_price_checks as c
    where c.seller = p_seller
      and c.travel_key = p_travel_key
      and c.stay_from = p_stay_from
      and c.stay_to = p_stay_to
      and c.checked_at <= p_as_of
  ),
  windowed as (
    select c.price_gbp
    from checks as c
    where c.checked_at >= p_as_of - interval '30 days'
  ),
  stats as (
    select
      avg(w.price_gbp) as usual_price_gbp,
      count(*)::integer as check_count,
      (select min(c.checked_at) from checks as c) as history_from
    from windowed as w
  )
  select
    round(s.usual_price_gbp, 2) as usual_price_gbp,
    s.check_count,
    s.history_from,
    (s.history_from is not null
      and s.history_from <= p_as_of - interval '30 days'
      and s.check_count > 0) as history_ok
  from stats as s;
$$;

comment on function public.travel_usual_price(text, text, date, date, timestamptz) is 'Same seller''s average price for these dates over the last 30 days. history_ok is true only when recorded checks span at least 30 days. Service role only.';

revoke all on function public.travel_usual_price(text, text, date, date, timestamptz) from public, anon, authenticated;

commit;
