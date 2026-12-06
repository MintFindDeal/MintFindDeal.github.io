-- MintFind: discount codes for the website.
--
-- Draft only. Do not apply this to the live project until Steven says Publish.
-- It creates public.discount_codes and a public read rule: visitors only see
-- rows that are active, not expired, at least 30% off, and checked within the
-- last 7 London calendar days (the same cut-off as deals, deal_fresh_cutoff()).
-- It does not insert any codes. It does not change existing tables.

create table if not exists public.discount_codes (
  id uuid primary key default gen_random_uuid(),
  shop text not null,
  shop_slug text not null,
  code text not null,
  description text not null,
  percent_off numeric(5, 2) not null,
  min_spend numeric(10, 2),
  conditions text,
  url text not null,
  expires_at timestamptz,
  checked_at timestamptz not null default now(),
  source text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint discount_codes_shop_not_blank check (char_length(trim(shop)) > 0),
  constraint discount_codes_code_not_blank check (char_length(trim(code)) > 0),
  constraint discount_codes_description_not_blank check (char_length(trim(description)) > 0),
  constraint discount_codes_shop_slug_format check (shop_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint discount_codes_percent_floor check (percent_off >= 30),
  constraint discount_codes_percent_max check (percent_off <= 100),
  constraint discount_codes_min_spend_check check (min_spend is null or min_spend >= 0),
  constraint discount_codes_url_https check (url ~* '^https://'),
  constraint discount_codes_shop_code_key unique (shop_slug, code)
);

comment on table public.discount_codes is 'Shop discount codes listed on the website when they give at least 30% off.';
comment on column public.discount_codes.shop is 'Retailer or brand name shown on the card.';
comment on column public.discount_codes.shop_slug is 'Stable short name used in /codes/?shop= links.';
comment on column public.discount_codes.code is 'The code the shopper copies. Never invented.';
comment on column public.discount_codes.description is 'What the code gives, for example 30% off full-price lines.';
comment on column public.discount_codes.percent_off is 'Discount the code gives, as a percentage. Must be at least 30.';
comment on column public.discount_codes.min_spend is 'Minimum spend in GBP, if the shop sets one.';
comment on column public.discount_codes.conditions is 'Extra terms shown on the card, if any.';
comment on column public.discount_codes.url is 'Our tracked link to the shop. Always https.';
comment on column public.discount_codes.expires_at is 'Hidden from this time. Null means no stated expiry; the 7-day check still applies.';
comment on column public.discount_codes.checked_at is 'When we last confirmed the code still works. Rows older than 7 days are hidden.';
comment on column public.discount_codes.source is 'Where the code came from (for example the brand, or an affiliate partner). Not shown on the site.';
comment on column public.discount_codes.active is 'False hides the row even if it is still in date.';

create index if not exists discount_codes_public_idx
  on public.discount_codes (shop, checked_at desc)
  where active;

alter table public.discount_codes enable row level security;

create policy "Live discount codes are publicly readable"
  on public.discount_codes
  for select
  to anon, authenticated
  using (
    active
    and percent_off >= 30
    and (expires_at is null or expires_at > (select now()))
    and checked_at >= (select public.deal_fresh_cutoff())
  );

revoke insert, update, delete, truncate, references, trigger on public.discount_codes from anon, authenticated;
grant select on public.discount_codes to anon, authenticated;

create or replace function public.discount_codes_touch_updated_at()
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

revoke execute on function public.discount_codes_touch_updated_at() from public, anon, authenticated;

drop trigger if exists discount_codes_touch_updated_at on public.discount_codes;
create trigger discount_codes_touch_updated_at
  before update on public.discount_codes
  for each row
  execute function public.discount_codes_touch_updated_at();
