-- MintFind: optional sections inside two of the locked categories.
--
-- Garden & DIY sits inside Home & Furniture (section = 'garden-diy').
-- Gaming sits inside Electricals (section = 'gaming').
-- The nine top-level categories are unchanged. A blank (null) value means
-- the deal is not in a section and shows under All on that category page.
--
-- Safe to run once on the live project, after Publish. It only adds a
-- nullable column and a check constraint. It does not update or delete
-- any rows. Do not apply this until Steven says Publish.
--
-- If this is applied with the Supabase MCP apply_migration tool, drop the
-- begin/commit wrapper first (that tool cannot run a multi-command transaction).

begin;

alter table public.deals
  add column if not exists section text;

comment on column public.deals.section is 'Optional section inside a locked category: garden-diy (Home & Furniture only) or gaming (Electricals only). Null = not in a section (shown under All on that category page).';

alter table public.deals drop constraint if exists deals_section_matches_category;

alter table public.deals
  add constraint deals_section_matches_category
  check (
    section is null
    or (section = 'garden-diy' and category = 'home')
    or (section = 'gaming' and category = 'electricals')
  );

commit;
