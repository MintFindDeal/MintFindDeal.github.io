-- MintFind: allow the Monday and Thursday deals-email consent wording.
--
-- Keeps the consent_text column. Existing rows may still hold the older
-- weekly wording; new sign-ups must use the new wording. Apply this
-- before the updated website is published, or new sign-ups will fail.
-- Does not send email and does not change deal rows.

alter table public.subscribers
  drop constraint if exists subscribers_consent_text_known;

alter table public.subscribers
  add constraint subscribers_consent_text_known check (
    consent_text in (
      'Email me the best deals each week. Unsubscribe any time.',
      'Email me the best deals twice a week, on Mondays and Thursdays. Unsubscribe any time.'
    )
  );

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
    and consent_text in (
      'Email me the best deals each week. Unsubscribe any time.',
      'Email me the best deals twice a week, on Mondays and Thursdays. Unsubscribe any time.'
    )
  );
