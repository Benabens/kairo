drop index if exists public.opportunity_user_opportunity_user_cover_idx;

delete from public.company_alias
where match_key in ('akuna', 'amazon com')
  and source = 'top_firms';
