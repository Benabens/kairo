-- Année de diplôme déclarée par le compte, pour confronter les exigences dures citées.
alter table public.profile
  add column if not exists graduation_year smallint;

alter table public.profile
  drop constraint if exists profile_graduation_year_check;
alter table public.profile
  add constraint profile_graduation_year_check
  check (graduation_year is null or graduation_year between 2020 and 2100);

comment on column public.profile.graduation_year is
  'Année de diplôme prévue, déclarée par le compte ; jamais déduite.';
