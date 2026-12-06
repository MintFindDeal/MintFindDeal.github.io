-- MintFind: widen "who it's for" to men, women, boys, girls, baby, kids and unisex.
--
-- Production currently has a check constraint deals_gender_known that only allows
-- men, women and unisex (or men, women, kids and unisex, if 20261206100000_deal_audience.sql
-- has already been applied). This drops and recreates that constraint so boys, girls
-- and baby can be stored too. The legacy value kids is kept: on the site it appears
-- under both Boys and Girls. Unisex still appears under both Men and Women.
-- A blank (null) value means "not set": the deal then shows under All only.
--
-- Safe to run once on the live project, after Publish. It does not delete any rows.
-- The only existing rows it touches are ones whose gender is not one of the seven
-- values (for example "Women" with a capital, or an unknown word): capitals and
-- spaces are tidied, anything else is set to null (not set).

begin;

alter table public.deals
  add column if not exists gender text;

update public.deals set gender = lower(btrim(gender))
  where gender is not null and gender <> lower(btrim(gender));
update public.deals set gender = null
  where gender is not null
    and gender not in ('men', 'women', 'boys', 'girls', 'baby', 'kids', 'unisex');

alter table public.deals drop constraint if exists deals_gender_known;

alter table public.deals
  add constraint deals_gender_known
  check (gender is null or gender in ('men', 'women', 'boys', 'girls', 'baby', 'kids', 'unisex'));

comment on column public.deals.gender is 'Who it is for: men, women, boys, girls, baby, kids (legacy, shown under Boys and Girls) or unisex. Null = not set (shown under All only). Unisex shows under both Men and Women on the site.';

commit;
