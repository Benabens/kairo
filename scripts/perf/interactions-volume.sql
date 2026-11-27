-- Banc « interactions » (27/11/2026) : un GROS compte sur la base LOCALE kairo_rest (jamais la prod), pour mesurer ce
-- que coûte chaque geste quand les listes sont pleines. À jouer après scripts/opening/seed.sql et fluidite-seed.sql
-- (scripts/perf/fluidite-bench.sh le fait quand KAIRO_BENCH_VOLUME=1).
-- Volumes choisis au-dessus d'un compte actif, sans lecture de la prod : 2 400 offres notées (l'Inbox affiche ses
-- fenêtres de 120 lignes, INBOX_PAGE), 160 candidatures réparties sur toutes les étapes, 400 contacts, 240 échéances.
\set owner '18142fb3-2c50-439b-b672-07f75ea2f332'

-- Déjà semé (un second `up` sur la même base) : rien à refaire, et pas d'erreur sur dedupe_hash.
select exists (select 1 from public.opportunity where dedupe_hash = 'vol-1') as already \gset
\if :already
  \quit
\endif

insert into public.opportunity (space, kind, title, company, location, url, description, source, posted_at, dedupe_hash)
select 'internship', 'internship',
       (array['Machine Learning Intern', 'Software Engineer Intern', 'Quant Researcher Intern', 'Trading Intern',
              'Data Engineer Intern', 'Research Intern, Systems', 'Backend Intern (C++)', 'Quant Developer Intern'])[1 + g % 8] || ' ' || g,
       (array['Jane Street', 'Optiver', 'IMC', 'HRT', 'Citadel', 'Mistral AI', 'DeepL', 'Datadog', 'Google', 'Two Sigma',
              'Jump Trading', 'Flow Traders', 'Hugging Face', 'Criteo', 'Qonto', 'G-Research'])[1 + g % 16],
       (array['Zurich', 'Londres', 'Amsterdam', 'Paris', 'Lausanne', 'New York'])[1 + g % 6],
       'https://boards.example.com/vol/' || g,
       'Stage de 3 à 6 mois. ' || repeat('C++, Python, statistiques, systèmes distribués. ', 6),
       'ats:greenhouse', now() - (g || ' minutes')::interval, 'vol-' || g
  from generate_series(1, 2400) g;

insert into public.opportunity_user (user_id, opportunity_id, score, score_reason, score_version, rule_action)
select :'owner', id, 35 + (abs(hashtext(dedupe_hash)) % 63), 'Banc : alignement avec le profil quant', 'sim', 'keep'
  from public.opportunity where dedupe_hash like 'vol-%';

-- Candidatures sur toutes les étapes (sauf « ignored ») : le Pipeline et les Entreprises pleins.
insert into public.application (user_id, opportunity_id, status, notes, next_action)
select :'owner', id,
       (array['saved', 'applied', 'followed_up', 'replied', 'interview', 'offer', 'rejected', 'ghosted'])[1 + n % 8],
       'Banc : notes de candidature', null
  from (select id, row_number() over (order by dedupe_hash) n from public.opportunity where dedupe_hash like 'vol-%') o
 where n <= 160;

insert into reseau.person (owner_id, slug, first_name, last_name, title, summary, tags, met_context)
select :'owner', 'vol-' || g,
       (array['Marie', 'Lucas', 'Sarah', 'Noah', 'Léa', 'Adam', 'Chloé', 'Yanis', 'Inès', 'Tom'])[1 + g % 10],
       (array['Martin', 'Bernard', 'Cohen', 'Levy', 'Durand', 'Meyer', 'Keller', 'Rossi'])[1 + g % 8] || ' ' || g,
       (array['Trader', 'Quant Researcher', 'SWE', 'Recruteuse', 'PhD', 'Alumni EPFL'])[1 + g % 6],
       'Rencontré au forum EPFL, parle de son équipe et du processus.',
       array[(array['quant', 'ml', 'epfl', 'recrutement'])[1 + g % 4]],
       'Forum EPFL'
  from generate_series(1, 400) g;

insert into public.echeance (user_id, kind, title, company, precision, due_day, source)
select :'owner', (array['interview', 'test', 'candidature', 'relance', 'autre'])[1 + g % 5],
       'Échéance du banc ' || g, (array['Jane Street', 'Optiver', 'IMC', 'HRT'])[1 + g % 4], 'day',
       current_date + (g - 160), 'manual'
  from generate_series(1, 240) g;
