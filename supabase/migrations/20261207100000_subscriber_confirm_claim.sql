-- MintFind: let two senders share the confirmation emails safely.
--
-- Adds confirm_claim_at. A sender (the Edge Function send-confirm-email, or
-- the GitHub Actions backup) sets it just before sending, so the other one
-- skips that person. confirm_sent_at is still the record that the email went.
--
-- Safe to run once, any time. It only adds a nullable column; nothing is sent,
-- no rows change and no policy changes. The browser cannot read or write it
-- (anon has no column grants beyond email, consent_text, source, categories).

begin;

alter table public.subscribers
  add column if not exists confirm_claim_at timestamptz;

comment on column public.subscribers.confirm_claim_at is 'When a sender last claimed this row to send the confirmation email. A claim older than 5 minutes is treated as abandoned. Set only server-side.';

commit;
