-- Audit app 15/11 : lecture profonde de l'Inbox et alias explicitement validés.
-- Additif ; ne modifie aucune donnée propre à un compte.

-- `inbox_view` part du catalogue puis cherche la ligne du compte par opportunity_id.
-- Cet ordre complète la PK (user_id, opportunity_id) et évite une lecture heap par offre.
create index if not exists opportunity_user_opportunity_user_cover_idx
  on public.opportunity_user (opportunity_id, user_id)
  include (score, score_reason);

insert into public.company_alias (alias, firm_name, source, match_key, firm_key)
values
  ('Akuna', 'Akuna Capital', 'top_firms', 'akuna', 'akuna capital'),
  ('Amazon.com', 'Amazon', 'top_firms', 'amazon com', 'amazon')
on conflict (match_key) do update
set alias = excluded.alias,
    firm_name = excluded.firm_name,
    source = excluded.source,
    firm_key = excluded.firm_key;
