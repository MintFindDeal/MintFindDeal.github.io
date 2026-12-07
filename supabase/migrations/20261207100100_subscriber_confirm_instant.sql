-- MintFind: send the confirmation email within seconds of sign-up.
--
-- After a new row is inserted into public.subscribers, ask the Edge Function
-- send-confirm-email to email the confirmation link. The request goes out
-- through pg_net after the sign-up has committed, so it never slows or fails
-- the sign-up: if anything here goes wrong the sign-up still succeeds and the
-- GitHub Actions backup sends the email a few minutes later.
--
-- Run this LAST, after (1) 20261207100000_subscriber_confirm_claim.sql,
-- (2) the BREVO_API_KEY secret is set on the Supabase project and (3) the
-- Edge Function send-confirm-email is deployed with "Verify JWT" off.
-- The request carries only the row id and its confirm_token; the function
-- checks both against the database before sending, so no shared secret is
-- stored in this file or in the trigger.
--
-- To switch the instant sender off again:
--   drop trigger if exists subscribers_notify_confirm on public.subscribers;

begin;

create extension if not exists pg_net with schema extensions;

create or replace function public.subscribers_notify_confirm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform net.http_post(
      url := 'https://lgnfmrfynbicpwgypmfm.supabase.co/functions/v1/send-confirm-email',
      body := jsonb_build_object('id', new.id, 'confirm_token', new.confirm_token),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 5000
    );
  exception when others then
    -- Never block a sign-up. The backup sender will pick this row up.
    raise warning 'subscribers_notify_confirm: could not queue the request (SQLSTATE %)', sqlstate;
  end;
  return null;
end;
$$;

comment on function public.subscribers_notify_confirm() is 'After a sign-up is stored, asks the send-confirm-email Edge Function (via pg_net) to send the confirmation email. Failures only raise a warning.';

revoke execute on function public.subscribers_notify_confirm() from public, anon, authenticated;

drop trigger if exists subscribers_notify_confirm on public.subscribers;
create trigger subscribers_notify_confirm
  after insert on public.subscribers
  for each row
  execute function public.subscribers_notify_confirm();

commit;
