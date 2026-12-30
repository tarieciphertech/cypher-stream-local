begin;

-- Remove only the exact prototype rows inserted by the old seed migration.
-- Keep any title that has media, seasons, or user activity so real catalogue
-- records and viewing data are never removed by this cleanup.
delete from public.titles t
where t.id in (
  'the-quiet-girl',
  'after-yang',
  'decision-to-leave',
  'severance',
  'past-lives',
  'the-bear',
  'the-worst-person',
  'the-last-of-us',
  'the-lighthouse',
  'moonlight',
  'triangle-of-sadness'
)
and not exists (
  select 1 from public.media_assets ma where ma.title_id = t.id
)
and not exists (
  select 1 from public.seasons s where s.title_id = t.id
)
and not exists (
  select 1 from public.watchlist w where w.title_id = t.id
)
and not exists (
  select 1 from public.watch_history h where h.title_id = t.id
)
and not exists (
  select 1 from public.watch_progress p where p.title_id = t.id
)
and not exists (
  select 1 from public.ratings r where r.title_id = t.id
);

commit;
