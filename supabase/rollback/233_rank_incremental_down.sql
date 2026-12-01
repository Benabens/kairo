-- Retour arrière de 233 : rerank.py refait ses passes complètes (passe 3 de chaque compte,
-- élection des doublons) et db.py retélécharge le texte des annonces pour le comparer — comme
-- avant, sans rien perdre : les empreintes ne portent aucune donnée.
drop function if exists public.description_md5(public.opportunity);
drop function if exists public.kairo_cluster_digest(text);
drop table if exists public.rank_state;
drop function if exists public.kairo_rank_seal(jsonb);
drop function if exists public.kairo_rank_dirty(text);
alter table public.opportunity_user drop column if exists rank_input;
