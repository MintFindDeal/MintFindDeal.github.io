-- MintFind: weekly deals email sign-ups.
--
-- Adds a subscribers table so the website can record a request for the weekly
-- email. Visitors (the anon key) may insert a pending row only. They cannot
-- read, update or delete any row, and they cannot set a row to confirmed.
-- Tokens are created in the database, never by the browser.
--
-- Designed for double opt-in: a later sending step (not wired in this change)
-- will email the confirm_token link, then set status to confirmed. No email
-- is sent by this migration.
--
-- Safe to run once on the live project. It only adds tables, a function, a
-- trigger and policies. It does not change the deals table or any deal rows.
--
-- Until this is run, the sign-up form fails gracefully and asks the visitor
-- to try later or to write to hello@mintfind.co.uk.

begin;

-- 1. Sign-up list -------------------------------------------------------------
create table if not exists public.subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  consent_text text not null,
  consent_at timestamptz not null default now(),
  source text not null,
  status text not null default 'pending',
  confirm_token uuid not null default gen_random_uuid(),
  unsubscribe_token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  brevo_id text,
  brevo_synced_at timestamptz,
  constraint subscribers_email_format check (
    char_length(email) >= 3
    and char_length(email) <= 254
    and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  constraint subscribers_consent_text_known check (
    consent_text = 'Email me the best deals each week. Unsubscribe any time.'
  ),
  constraint subscribers_source_known check (source in ('home', 'footer', 'infeed')),
  constraint subscribers_status_known check (status in ('pending', 'confirmed', 'unsubscribed')),
  constraint subscribers_confirmed_state check (
    (status = 'confirmed' and confirmed_at is not null)
    or (status <> 'confirmed' and confirmed_at is null)
  ),
  constraint subscribers_unsubscribed_state check (
    (status = 'unsubscribed' and unsubscribed_at is not null)
    or (status <> 'unsubscribed' and unsubscribed_at is null)
  )
);

comment on table public.subscribers is 'Weekly deals email list. Anon may insert a pending request only; confirmation and sending happen later.';
comment on column public.subscribers.email is 'Stored in lower case. Unique.';
comment on column public.subscribers.consent_text is 'Exact wording shown next to the unticked checkbox at the time of sign-up.';
comment on column public.subscribers.consent_at is 'When the box was ticked and the form was submitted. Set in the database, not by the browser.';
comment on column public.subscribers.source is 'Which form was used: home (the block after the shortlist) or footer.';
comment on column public.subscribers.status is 'pending until the confirm email is followed; then confirmed or unsubscribed.';
comment on column public.subscribers.confirm_token is 'Secret for the double opt-in link. Never returned to the browser.';
comment on column public.subscribers.unsubscribe_token is 'Secret for the unsubscribe link in each email. Never returned to the browser.';
comment on column public.subscribers.brevo_id is 'Brevo contact id, set by the server-side sync once it is switched on. Never written from the browser.';
comment on column public.subscribers.brevo_synced_at is 'When the confirmed row was last copied to Brevo. Null means not yet synced. The browser cannot set this.';


create unique index if not exists subscribers_email_key
  on public.subscribers (lower(email));

create index if not exists subscribers_status_idx
  on public.subscribers (status);

-- 2. Flood guard (no visitor identity is stored) ------------------------------
-- A global cap on new rows in a short window, so a script cannot fill the
-- table. Individual addresses are already unique. The honeypot is handled
-- in the website form and never reaches this table.
create table if not exists public.subscriber_rate (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now()
);

comment on table public.subscriber_rate is 'Timestamps of recent sign-up attempts, used only to cap floods. No email or IP is stored.';

create index if not exists subscriber_rate_created_at_idx
  on public.subscriber_rate (created_at);

-- 3. Before-insert: force pending, mint tokens, apply the rate cap -----------
create or replace function public.subscribers_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent int;
begin
  new.email := lower(btrim(new.email));
  new.status := 'pending';
  new.confirm_token := gen_random_uuid();
  new.unsubscribe_token := gen_random_uuid();
  new.consent_at := now();
  new.confirmed_at := null;
  new.unsubscribed_at := null;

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

comment on function public.subscribers_before_insert() is 'Forces a pending sign-up, mints tokens, and caps floods. Runs as the table owner so it can write subscriber_rate.';

revoke execute on function public.subscribers_before_insert() from public, anon, authenticated;

drop trigger if exists subscribers_before_insert on public.subscribers;
create trigger subscribers_before_insert
  before insert on public.subscribers
  for each row
  execute function public.subscribers_before_insert();

-- 4. Row-level security -------------------------------------------------------
alter table public.subscribers enable row level security;
alter table public.subscriber_rate enable row level security;

drop policy if exists "Visitors may request a subscription" on public.subscribers;

create policy "Visitors may request a subscription"
  on public.subscribers
  for insert
  to anon
  with check (
    status = 'pending'
    and confirmed_at is null
    and unsubscribed_at is null
    and source in ('home', 'footer', 'infeed')
    and consent_text = 'Email me the best deals each week. Unsubscribe any time.'
  );

-- Anon and signed-in app users: insert the public columns only, never read.
-- Tokens, status transitions and timestamps stay under the service role.
revoke all on public.subscribers from public, anon, authenticated;
revoke all on public.subscriber_rate from public, anon, authenticated;
revoke all on sequence public.subscriber_rate_id_seq from public, anon, authenticated;

grant insert (email, consent_text, source) on public.subscribers to anon;

commit;
