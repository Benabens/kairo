-- 088 — Copilote : onzième type de case, l'ACCUSÉ DE LECTURE (décision de Ben du 09/10).
--
-- Constat du banc des 30 formulaires (docs/COPILOT-BENCH.md) : 19 formulaires sur 30 posent au
-- moins un accusé de lecture, presque toujours sous la forme d'une liste à UNE option
-- (« Acknowledge », « I am aware that I can only apply to one role… »). Aucun des dix types de
-- la 083 ne les couvre : ils restaient à la personne, et aucun formulaire n'était « prêt ».
--
-- Le onzième type suit la même règle que les dix autres : une case n'est cochée que si le
-- choix ENREGISTRÉ de la personne pour son type est « cocher » ; pas de ligne vaut « demander ».
-- Une clause étrangère (arbitrage, renonciation…) ou un sens incertain la laissent posée, quel
-- que soit le choix (code : scraper/apply/attestation.py).
--
-- Propriétaire (« coche tout seul ») : `attestation_owner_defaults()` pose maintenant les ONZE
-- types à la première ouverture — et, pour un propriétaire qui a déjà ses règles, pose UNE fois
-- la ligne du onzième type, seulement si elle n'existe pas. Elle rend vrai dans les deux cas :
-- l'app le lui dit (un réglage qu'on n'a pas vu n'est pas un choix). Ses autres lignes ne sont
-- jamais touchées ; « me demander » s'écrit (083), donc une ligne existante est respectée.
--
-- Suppose : 083. Additive (deux contraintes élargies, une fonction remplacée). Retour arrière :
-- supprimer les lignes de type 'acknowledgment', puis rejouer les contraintes et la fonction
-- de la 083.

alter table public.attestation_choice drop constraint if exists attestation_choice_type_check;
alter table public.attestation_choice add constraint attestation_choice_type_check check (type in (
  'truthfulness', 'privacy_notice', 'data_processing', 'data_retention', 'talent_pool', 'marketing',
  'background_check', 'criminal_record', 'sanctions', 'non_compete',
  'acknowledgment'));  -- « j'ai bien noté que… » : accusé de lecture, sans autre engagement

alter table public.attestation_wording drop constraint if exists attestation_wording_type_check;
alter table public.attestation_wording add constraint attestation_wording_type_check check (type in (
  'truthfulness', 'privacy_notice', 'data_processing', 'data_retention', 'talent_pool', 'marketing',
  'background_check', 'criminal_record', 'sanctions', 'non_compete', 'acknowledgment', 'other'));

create or replace function public.attestation_owner_defaults()
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_written int;
begin
  if auth.uid() is null or not public.kairo_is_owner() then
    return false;
  end if;
  if not exists (select 1 from public.attestation_choice c where c.user_id = auth.uid()) then
    -- Première ouverture : les onze types.
    insert into public.attestation_choice (user_id, type, choice)
    select auth.uid(), t, 'check'
      from unnest(array['truthfulness','privacy_notice','data_processing','data_retention','talent_pool',
                        'marketing','background_check','criminal_record','sanctions','non_compete',
                        'acknowledgment']) as t;
    return true;
  end if;
  -- Règles déjà posées (les dix de la 083) : seul le onzième type, s'il n'a pas encore de ligne.
  insert into public.attestation_choice (user_id, type, choice)
  values (auth.uid(), 'acknowledgment', 'check')
  on conflict (user_id, type) do nothing;
  get diagnostics v_written = row_count;
  return v_written > 0;
end;
$$;

revoke all on function public.attestation_owner_defaults() from public, anon, service_role;
grant execute on function public.attestation_owner_defaults() to authenticated;
