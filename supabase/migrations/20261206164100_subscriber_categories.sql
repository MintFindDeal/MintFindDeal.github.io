-- MintFind: optional category picks on the deals-email sign-up.
--
-- Adds a categories text[] column. An empty array means all nine categories.
-- Anon may insert this column only, with the locked category slugs. Apply
-- after 20261206164000_subscriber_consent_twice_a_week.sql, and only on
-- Publish. Does not send email and does not change deal rows.

alter table public.subscribers
  add column if not exists categories text[] not null default '{}';

comment on column public.subscribers.categories is 'Optional category slugs the subscriber asked for. An empty array means all deals. Set only on insert; the browser cannot change it later.';

alter table public.subscribers
  drop constraint if exists subscribers_categories_known;

alter table public.subscribers
  add constraint subscribers_categories_known check (
    categories <@ array[
      'clothing',
      'home',
      'electricals',
      'jewellery',
      'outdoor',
      'travel',
      'sports',
      'beauty',
      'office'
    ]::text[]
  );

-- Keep the existing before-insert behaviour, and also tidy the category list
-- so only known slugs are stored, in the site's usual order, with no duplicates.
create or replace function public.subscribers_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent int;
  allowed text[] := array[
    'clothing',
    'home',
    'electricals',
    'jewellery',
    'outdoor',
    'travel',
    'sports',
    'beauty',
    'office'
  ];
begin
  new.email := lower(btrim(new.email));
  new.status := 'pending';
  new.confirm_token := gen_random_uuid();
  new.unsubscribe_token := gen_random_uuid();
  new.consent_at := now();
  new.confirmed_at := null;
  new.unsubscribed_at := null;

  if new.categories is null then
    new.categories := '{}';
  else
    select coalesce(array_agg(s.slug order by s.ord), '{}')
      into new.categories
      from unnest(allowed) with ordinality as s(slug, ord)
     where s.slug = any(new.categories);
  end if;

  select count(*) into recent
    from public.subscriber_rate
   where created_at > now() - interval '10 minutes';

  if recent >= 20 then
    raise exception 'Too many sign-up attempts. Please try again later.'
      using errcode = 'P0001';
  end if;

  insert into public.subscriber_rate default values;
  delete from public.subscriber_rate where created_at < now() - interval '1 day';

  return new;
end;
$$;

comment on function public.subscribers_before_insert() is 'Forces a pending sign-up, mints tokens, tidies category picks, and caps floods. Runs as the table owner so it can write subscriber_rate.';

revoke execute on function public.subscribers_before_insert() from public, anon, authenticated;

grant insert (categories) on public.subscribers to anon;
