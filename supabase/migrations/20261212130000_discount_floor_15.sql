-- MintFind: one 15% discount floor in all nine categories (12 Dec 2026).
-- Hotel, flight and holiday bookings drop from a 20% to a 15% floor, measured
-- against the same seller's 30-day usual price, exactly as before. Every other
-- evidence rule (30 days of history, fresh checks, seller and source URL) is
-- unchanged. Product deals never had a percentage floor in the database; the
-- 15% floor for them is applied by the importer, the site and the health check.
-- Discount codes drop from a 30% to the same 15% floor (table constraint, public
-- read rule and column comments); every other code rule is unchanged.
-- Approved by Steven on 12 Dec 2026 ("Yes everything and publish").

alter table public.deals drop constraint if exists deals_travel_published_ready;
alter table public.deals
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
        and discount_percent >= 15
        and stay_from is not null
        and stay_to is not null
      )
    );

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
        and discount_percent >= 15
      )
    )
  );

-- Discount codes: 15% floor, same as deals.
alter table public.discount_codes drop constraint if exists discount_codes_percent_floor;
alter table public.discount_codes
  add constraint discount_codes_percent_floor check (percent_off >= 15);

drop policy if exists "Live discount codes are publicly readable" on public.discount_codes;

create policy "Live discount codes are publicly readable"
  on public.discount_codes
  for select
  to anon, authenticated
  using (
    active
    and percent_off >= 15
    and (expires_at is null or expires_at > (select now()))
    and checked_at >= (select public.deal_fresh_cutoff())
  );

comment on table public.discount_codes is 'Shop discount codes listed on the website when they give at least 15% off.';
comment on column public.discount_codes.percent_off is 'Discount the code gives, as a percentage. Must be at least 15.';
