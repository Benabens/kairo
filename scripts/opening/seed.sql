-- Données de départ de la SIMULATION D'OUVERTURE (base locale kairo_rest, jamais la prod).
-- Le compte de Ben tel qu'il existe : profil, notes, candidatures, journal, réseau, usage IA —
-- puis un catalogue où se mêlent sources ouvertes à tous, sources réservées à Ben et un ajout
-- manuel de Ben. Chaque ligne de Ben porte un MARQUEUR (« BEN-PRIVE ») : la simulation le
-- cherche ensuite partout où un autre compte peut lire.
\set owner '18142fb3-2c50-439b-b672-07f75ea2f332'

insert into public.profile (user_id, headline, keywords, locations, study_level, onboarded_at)
values (:'owner', 'BEN-PRIVE quant / ML, bachelor EPFL', array['quant', 'c++', 'BEN-PRIVE'], array['Zurich', 'Londres'], 'bsc', now())
on conflict (user_id) do update set headline = excluded.headline, keywords = excluded.keywords,
  locations = excluded.locations, study_level = excluded.study_level, onboarded_at = excluded.onboarded_at;

-- Catalogue : 70 offres d'une source OUVERTE (ats:*), 12 d'une source réservée à Ben
-- (agrégateur : owner_only posé par le trigger de la 070), 1 ajout manuel de Ben.
insert into public.opportunity (space, kind, title, company, location, url, description, source, posted_at, dedupe_hash)
select 'internship', 'internship',
       (array['Machine Learning Intern', 'Software Engineer Intern', 'Data Science Intern', 'Python Backend Intern',
              'Research Intern, Deep Learning', 'Quantitative Research Intern', 'Data Engineer Intern'])[1 + g % 7] || ' ' || g,
       (array['Datadog', 'Mistral AI', 'Criteo', 'Doctolib', 'Alan', 'Qonto', 'Hugging Face'])[1 + g % 7],
       (array['Paris', 'Zurich', 'Londres', 'Paris', 'Lausanne'])[1 + g % 5],
       'https://boards.example.com/jobs/' || g,
       'Stage de 6 mois. Python, machine learning, PyTorch. Équipe produit. Début février 2027.',
       'ats:greenhouse', now() - (g || ' hours')::interval, 'sim-open-' || g
  from generate_series(1, 70) g;

insert into public.opportunity (space, kind, title, company, location, url, description, source, posted_at, dedupe_hash)
select 'internship', 'internship', 'BEN-PRIVE agrégateur — ML Intern ' || g, 'Agrégateur ' || g, 'Paris',
       'https://aggregator.example.com/' || g, 'Python, machine learning. Source réservée au propriétaire.',
       'jobspy:linkedin', now(), 'sim-closed-' || g
  from generate_series(1, 12) g;

-- Une offre fermée dont Ben a fait lire les exigences : la citation vient de l'annonce fermée.
update public.opportunity
   set requirements = '{"must": [{"label": "Python", "quote": "BEN-PRIVE phrase recopiée de l''annonce fermée"}]}',
       requirements_checked_at = now()
 where dedupe_hash = 'sim-closed-12';

insert into public.opportunity (space, kind, title, company, location, description, source, added_by, dedupe_hash)
values ('internship', 'internship', 'BEN-PRIVE ajout manuel — Trading Intern', 'Maison de Ben', 'Zurich',
        'Python, machine learning. Ajouté à la main par Ben.', 'custom:manual', :'owner', 'manual:' || :'owner' || ':sim-1');

-- La lecture de Ben : ses notes sur des offres OUVERTES (elles ne doivent jamais apparaître ailleurs).
insert into public.opportunity_user (user_id, opportunity_id, score, score_reason, score_version, rule_action)
select :'owner', id, 91, 'BEN-PRIVE Bon alignement avec ton profil quant', 'sim', 'keep'
  from public.opportunity where source = 'ats:greenhouse' order by posted_at desc limit 25;
insert into public.opportunity_user (user_id, opportunity_id, score, score_reason, score_version, rule_action)
select :'owner', id, 77, 'BEN-PRIVE note sur une source réservée', 'sim', 'keep'
  from public.opportunity where source <> 'ats:greenhouse';

-- Ses candidatures (dont une sur une offre ouverte) et son journal.
insert into public.application (user_id, opportunity_id, status, notes, next_action)
select :'owner', id, 'applied', 'BEN-PRIVE notes de candidature', 'BEN-PRIVE relancer le recruteur'
  from public.opportunity where dedupe_hash in ('sim-open-1', 'sim-open-2', 'sim-closed-1');
insert into public.activity (user_id, application_id, type, content)
select :'owner', id, 'note', 'BEN-PRIVE journal' from public.application where user_id = :'owner';

-- Son réseau, son profil de candidature, son usage IA, son abonnement.
insert into reseau.organization (owner_id, name) values (:'owner', 'BEN-PRIVE Jane Street');
insert into reseau.person (owner_id, slug, first_name, last_name, email, summary)
values (:'owner', 'ben-prive-contact', 'BEN-PRIVE', 'Contact', 'ben-prive@example.com', 'BEN-PRIVE rencontré au forum EPFL');
insert into public.apply_profile (user_id, data, answers)
values (:'owner', '{"sim": "BEN-PRIVE profil de candidature"}', '[]')
on conflict (user_id) do update set data = excluded.data;
insert into public.apply_profile_secret (user_id, sealed) values (:'owner', 'v1.QkVOLVBSSVZF.QkVOLVBSSVZF')
on conflict (user_id) do update set sealed = excluded.sealed;
insert into public.llm_usage (user_id, kind, backend, model, input_tokens, output_tokens, cost_usd, items, calls)
values (:'owner', 'score', 'claude-cli', 'claude-haiku-5-5', 1000, 500, 0, 25, 3);
insert into public.subscription (user_id, plan, status, stripe_customer_id)
values (:'owner', 'pro', 'active', 'cus_BENPRIVE')
on conflict (user_id) do update set plan = excluded.plan, status = excluded.status, stripe_customer_id = excluded.stripe_customer_id;
