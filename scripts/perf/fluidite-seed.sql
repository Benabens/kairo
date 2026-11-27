-- Banc « fluidité » (24/11/2026) : la banque d'Entraînement du compte de test, sur la base LOCALE kairo_rest
-- (jamais la prod). Quatre entretiens, 60 questions réparties entre les compétences que Ben cite (C++, Calcul
-- mental, Estimation, Finance et marchés…) et les trois espaces, pour mesurer les changements de catégorie.
\set owner '18142fb3-2c50-439b-b672-07f75ea2f332'

insert into public.interview (user_id, company, role, kind, held_on, outcome, notes)
values (:'owner', 'Jane Street', 'Trading Intern', 'technical', current_date - 20, 'passed', 'banc fluidité'),
       (:'owner', 'Optiver', 'Quant Trader Intern', 'online_test', current_date - 14, 'pending', 'banc fluidité'),
       (:'owner', 'IMC', 'Software Engineer Intern', 'technical', current_date - 9, 'pending', 'banc fluidité'),
       (:'owner', 'HRT', 'Algo Developer Intern', 'behavioral', current_date - 3, 'pending', 'banc fluidité');

with iv as (
  select id, company, kind, row_number() over (order by held_on) - 1 as n
    from public.interview where user_id = :'owner' and notes = 'banc fluidité'
), topic(t, label, title) as (
  values ('c++', 'C++', 'Implémente un ring buffer sans verrou en C++'),
         ('mental-math', 'Calcul mental', 'Calcule 37 × 43 de tête'),
         ('estimation', 'Estimation', 'Combien de pianos à Zurich ?'),
         ('finance', 'Finance et marchés', 'Explique le delta d''une option d''achat'),
         ('probability', 'Probabilités', 'Espérance du nombre de lancers pour deux six'),
         ('algorithms', 'Algorithmes', 'Trouve la médiane d''un flux'),
         ('python', 'Python', 'Écris un décorateur de mise en cache'),
         ('behavioral', 'Fit', 'Raconte une fois où tu as échoué')
), ex as (
  insert into public.interview_exercise (user_id, interview_id, position, title, summary, statement, format)
  select :'owner', iv.id, g, topic.title || ' (' || iv.company || ' #' || g || ')',
         'Question du banc fluidité, compétence ' || topic.label || '.',
         'Énoncé de test pour la compétence ' || topic.label || '. ' || repeat('Détail de l''énoncé. ', 12),
         case when topic.t in ('c++', 'python', 'algorithms') and iv.kind = 'online_test' then 'code' else 'oral' end
    from iv
    cross join generate_series(0, 14) g
    join topic on topic.t = (array['c++', 'mental-math', 'estimation', 'finance', 'probability', 'algorithms', 'python', 'behavioral'])[1 + (g + iv.n) % 8]
  returning id, title
)
insert into public.interview_tag (user_id, exercise_id, tag, mode)
select :'owner', ex.id, topic.t, 'added'
  from ex join topic on ex.title like topic.title || ' (%';
