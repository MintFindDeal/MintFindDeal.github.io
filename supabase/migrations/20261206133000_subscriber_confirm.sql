-- MintFind: confirm and unsubscribe for the weekly deals email.
--
-- Adds public RPCs so the static confirm and unsubscribe pages can complete
-- double opt-in without reading the subscribers table. The browser only sends
-- the token from the link; it cannot list or change anyone else.
--
-- Safe to run once, after 20261206120000_subscribers.sql. It does not send
-- email and does not change deal rows. No email is sent until the confirm
-- sender is switched on after Steven has approved it.

begin;

create unique index if not exists subscribers_confirm_token_key
  on public.subscribers (confirm_token);

create unique index if not exists subscribers_unsubscribe_token_key
  on public.subscribers (unsubscribe_token);

alter table public.subscribers
  add column if not exists confirm_sent_at timestamptz;

comment on column public.subscribers.confirm_sent_at is 'When the confirmation email was last sent. Set only by the server-side sender, never by the browser.';

-- Returns: confirmed | already | invalid
create or replace function public.confirm_subscription(token uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.subscribers%rowtype;
  updated int;
begin
  if token is null then
    return 'invalid';
  end if;

  select * into rec
    from public.subscribers
   where confirm_token = token;

  if not found then
    return 'invalid';
  end if;

  if rec.status = 'confirmed' then
    return 'already';
  end if;

  if rec.status <> 'pending' then
    return 'invalid';
  end if;

  update public.subscribers
     set status = 'confirmed',
         confirmed_at = now()
   where id = rec.id
     and status = 'pending';

  get diagnostics updated = row_count;
  if updated = 0 then
    return 'invalid';
  end if;

  return 'confirmed';
end;
$$;

comment on function public.confirm_subscription(uuid) is 'Marks a pending sign-up as confirmed when the token from the confirmation email is presented. Returns confirmed, already, or invalid. Does not return the email address.';

-- Returns: unsubscribed | already | invalid
create or replace function public.unsubscribe_subscription(token uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.subscribers%rowtype;
begin
  if token is null then
    return 'invalid';
  end if;

  select * into rec
    from public.subscribers
   where unsubscribe_token = token;

  if not found then
    return 'invalid';
  end if;

  if rec.status = 'unsubscribed' then
    return 'already';
  end if;

  update public.subscribers
     set status = 'unsubscribed',
         unsubscribed_at = now(),
         confirmed_at = null,
         brevo_synced_at = null
   where id = rec.id
     and unsubscribe_token = token
     and status is distinct from 'unsubscribed';

  return 'unsubscribed';
end;
$$;

comment on function public.unsubscribe_subscription(uuid) is 'Honours an unsubscribe link. Returns unsubscribed, already, or invalid. Does not return the email address.';

revoke all on function public.confirm_subscription(uuid) from public, authenticated;
revoke all on function public.unsubscribe_subscription(uuid) from public, authenticated;
grant execute on function public.confirm_subscription(uuid) to anon;
grant execute on function public.unsubscribe_subscription(uuid) to anon;

commit;
