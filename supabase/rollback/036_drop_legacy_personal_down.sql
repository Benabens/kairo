-- Retour arrière de la 036 : recrée les colonnes personnelles d'`opportunity` et y recopie
-- les lectures de Ben depuis `opportunity_user` (la source de vérité, non touchée).
-- Les lectures des AUTRES comptes n'ont jamais vécu dans ces colonnes : rien à y remettre.
-- Les colonnes recréées restent illisibles pour un compte (droits colonne par colonne de la
-- 035) : les notes de Ben n'y sont pas exposées. Ne PAS rendre un droit de lecture entier sur
-- `opportunity` tant qu'un autre compte existe.
alter table public.opportunity
  add column if not exists score int check (score between 0 and 100),
  add column if not exists score_reason text,
  add column if not exists score_version text,
  add column if not exists rule_action text,
  add column if not exists rule_flags text[] not null default '{}',
  add column if not exists fit_verdict text,
  add column if not exists fit_gaps jsonb,
  add column if not exists skill_gaps jsonb,
  add column if not exists alerted_at timestamptz;

update public.opportunity o set
  score = ou.score, score_reason = ou.score_reason, score_version = ou.score_version,
  rule_action = ou.rule_action, rule_flags = ou.rule_flags,
  fit_verdict = ou.fit_verdict, fit_gaps = ou.fit_gaps, skill_gaps = ou.skill_gaps,
  alerted_at = ou.alerted_at
from public.opportunity_user ou
where ou.opportunity_id = o.id and ou.user_id = public.kairo_owner_id();

create index if not exists opportunity_score_idx on public.opportunity (score desc nulls last);
create index if not exists opportunity_unalerted_idx on public.opportunity (score desc) where alerted_at is null;
create index if not exists opportunity_score_version_idx on public.opportunity (score_version);
notify pgrst, 'reload schema';
