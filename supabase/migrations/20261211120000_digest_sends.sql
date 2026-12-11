-- MintFind: record of each deals email sent, so nobody gets two on one day.
--
-- The deals email (scripts/send-deals-email.mjs, run twice a week by GitHub
-- Actions) claims one row here, keyed by subscriber and London day, BEFORE it
-- sends. A re-run, a second runner or a retry hits the primary key and skips
-- that person. The same table lets the sender count how many emails have gone
-- out in the last 24 hours, to stay under Brevo's free-plan limit of 300 a day.
--
-- Safe to run once, any time before the first real send. It only adds a table.
-- No row in subscribers or deals changes, nothing is sent, and the browser
-- (anon and signed-in users) has no access at all: only the server-side
-- secret key used by GitHub Actions can read or write it.

begin;

create table if not exists public.digest_sends (
  subscriber_id uuid not null references public.subscribers (id) on delete cascade,
  send_date date not null,
  claimed_at timestamptz not null default now(),
  sent_at timestamptz,
  deal_count integer,
  primary key (subscriber_id, send_date)
);

comment on table public.digest_sends is 'One row per subscriber per London day for the deals email. Claimed before sending; sent_at is set once Brevo accepts it. Server-side only.';
comment on column public.digest_sends.send_date is 'The London calendar day of the email (YYYY-MM-DD).';
comment on column public.digest_sends.claimed_at is 'When a run claimed this send. A claim without sent_at means a run stopped part-way; that person is not emailed again that day.';

create index if not exists digest_sends_claimed_at_idx
  on public.digest_sends (claimed_at);

alter table public.digest_sends enable row level security;
revoke all on public.digest_sends from public, anon, authenticated;

commit;
