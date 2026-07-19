-- Career CRM — schéma initial (SPEC.md §4)
-- Projet Supabase : ealoldcwufvzytyhonpi (West EU)

create extension if not exists "pgcrypto";

-- Profil de scoring (une seule ligne : celle de Ben)
create table if not exists profile (
  id                uuid primary key default gen_random_uuid(),
  headline          text not null default '',
  keywords          text[] not null default '{}',
  exclude_keywords  text[] not null default '{}',
  locations         text[] not null default '{}',
  alert_threshold   int  not null default 75,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Toute opportunité scrapée
create table if not exists opportunity (
  id            uuid primary key default gen_random_uuid(),
  space         text not null default 'internship'
                check (space in ('internship','job','program')),
  kind          text not null default 'internship',
  title         text not null,
  company       text not null default '',
  location      text not null default '',
  remote        boolean not null default false,
  url           text unique,
  description   text,
  salary_min    int,
  salary_max    int,
  currency      text,
  source        text not null default '',
  posted_at     date,
  deadline      date,
  score         int check (score between 0 and 100),
  score_reason  text,
  rule_action   text,
  rule_flags    text[] not null default '{}',
  scraped_at    timestamptz not null default now(),
  dedupe_hash   text unique not null
);

-- Suivi de candidature (créé quand une opportunité est "likée" → Wishlist)
create table if not exists application (
  id               uuid primary key default gen_random_uuid(),
  opportunity_id   uuid not null references opportunity(id) on delete cascade,
  status           text not null default 'saved'
                   check (status in ('saved','applied','followed_up','replied',
                                     'interview','offer','rejected','ghosted','ignored')),
  applied_at       date,
  last_contact_at  date,
  next_action      text,
  next_action_date date,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (opportunity_id)
);

-- Timeline d'activité (vue détail)
create table if not exists activity (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references application(id) on delete cascade,
  type            text not null default 'note'
                  check (type in ('email_sent','reply','status_change','note')),
  content         text not null default '',
  created_at      timestamptz not null default now()
);

-- Journal des runs du scraper
create table if not exists scrape_run (
  id            uuid primary key default gen_random_uuid(),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  trigger       text not null default 'cron' check (trigger in ('cron','manual')),
  new_count     int not null default 0,
  scored_count  int not null default 0,
  alerts_sent   int not null default 0,
  cost_usd      numeric(10,4) not null default 0,
  errors        jsonb not null default '[]'::jsonb
);

-- Index utiles aux écrans (Aujourd'hui, Inbox, Pipeline)
create index if not exists opportunity_score_idx     on opportunity (score desc nulls last);
create index if not exists opportunity_space_idx     on opportunity (space);
create index if not exists opportunity_deadline_idx  on opportunity (deadline) where deadline is not null;
create index if not exists opportunity_scraped_idx   on opportunity (scraped_at desc);
create index if not exists application_status_idx    on application (status);
create index if not exists application_nextact_idx   on application (next_action_date) where next_action_date is not null;
create index if not exists activity_app_idx          on activity (application_id, created_at desc);

-- updated_at automatique
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists profile_touch on profile;
create trigger profile_touch before update on profile
  for each row execute function touch_updated_at();

drop trigger if exists application_touch on application;
create trigger application_touch before update on application
  for each row execute function touch_updated_at();

-- RLS : usage mono-utilisateur. Le scraper écrit via service_role (bypass RLS),
-- l'app lit via un utilisateur authentifié.
alter table profile     enable row level security;
alter table opportunity enable row level security;
alter table application enable row level security;
alter table activity    enable row level security;
alter table scrape_run  enable row level security;

do $$
declare t text;
begin
  foreach t in array array['profile','opportunity','application','activity','scrape_run'] loop
    execute format('drop policy if exists %I on %I', t || '_authenticated_all', t);
    execute format(
      'create policy %I on %I for all to authenticated using (true) with check (true)',
      t || '_authenticated_all', t);
  end loop;
end $$;
