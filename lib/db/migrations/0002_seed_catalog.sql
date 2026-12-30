insert into public.genres (slug, name) values
  ('drama', 'Drama'),
  ('sci-fi', 'Sci-Fi'),
  ('thriller', 'Thriller'),
  ('romance', 'Romance'),
  ('mystery', 'Mystery'),
  ('comedy', 'Comedy'),
  ('survival', 'Survival'),
  ('horror', 'Horror'),
  ('coming-of-age', 'Coming of age'),
  ('satire', 'Satire'),
  ('world-cinema', 'World cinema')
on conflict (slug) do nothing;
