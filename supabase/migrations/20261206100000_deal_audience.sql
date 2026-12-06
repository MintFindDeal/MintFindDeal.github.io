-- MintFind: "who it's for" on deals (men, women, kids, unisex).
--
-- public.deals already has a free-text `gender` column (the app's Gender filter uses
-- women, men and unisex). This keeps that column, adds `kids`, and makes sure only those
-- four values can be stored from now on. A blank (null) value is allowed and means
-- "not set": the deal then shows under All only.
--
-- Safe to run once on the live project, after 20261205233000_live_deals.sql (or before it:
-- it does not depend on it). It adds no rows. The only existing rows it touches are ones
-- whose gender is not one of the four values (for example "Women" with a capital, or an
-- unknown word): capitals and spaces are tidied, anything else is set to null (not set).
-- Unisex deals appear under both Men and Women on the website.

begin;

alter table public.deals
  add column if not exists gender text;

comment on column public.deals.gender is 'Who it is for: men, women, kids or unisex. Null = not set (shown under All only). Unisex shows under both Men and Women on the site.';

update public.deals set gender = lower(btrim(gender))
  where gender is not null and gender <> lower(btrim(gender));
update public.deals set gender = null
  where gender is not null and gender not in ('men', 'women', 'kids', 'unisex');

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.deals'::regclass and conname = 'deals_gender_known'
  ) then
    alter table public.deals
      add constraint deals_gender_known
      check (gender is null or gender in ('men', 'women', 'kids', 'unisex'));
  end if;
end;
$$;

commit;
