# Où mènent les 200 offres LinkedIn/Indeed les mieux notées (07/10/2026)
Contexte : `docs/COPILOT-SPEC.md` § 8.4. But : fixer l'ordre des adaptateurs S3-S4.

## Requête SQL (lecture seule, `ealoldcwufvzytyhonpi`, 07/10/2026)
`execute_sql` = rôle `postgres` (bypass RLS) : `my_opportunity` ne rend aucune note sous ce
rôle. Repli : `opportunity` joint à `opportunity_user` filtré sur `kairo_owner_id()`. Vérifié :
pour linkedin/indeed, `opportunity_user.score` == l'ancien `opportunity.score` sur 100 % des
17 756 lignes — migration cohérente.

```sql
select o.id, o.source, o.company, o.title, o.url, ou.score
from public.opportunity o join public.opportunity_user ou
  on ou.opportunity_id = o.id and ou.user_id = public.kairo_owner_id()
where o.added_by is null and o.source in ('linkedin','indeed') and ou.score is not null
order by ou.score desc, o.scraped_at desc limit 200;
```
Brut : `top200_linkedin_indeed.csv` (scratchpad). **Résultat : 200/200 ≥ 88 (≥75 trivial) :
137 LinkedIn, 63 Indeed.**

## Indeed — re-scrape JobSpy (budget tenu : 40 appels, pause ≥3,5 s, `results_wanted`≤30)
63 lignes → 60 couples (entreprise, intitulé) uniques ; 39 des 40 mieux notés relancés (titre
exact + lieu dérivé du sous-domaine Indeed d'origine). Appariement par `jk=` exact, sinon
(entreprise, intitulé) normalisés.
- Appariés par `jk` exact : **19/39** (0 par repli). Non appariés : **20/39** (1 sans aucun
  résultat JobSpy, 19 avec résultats mais annonce absente du top 30 — classement changé ou
  annonce retombée).
- **Taux d'appariement 48,7 %** des tentatives · **19/200 (9,5 %)** du top-200 global ·
  21/60 couples jamais tentés (budget).

### Domaines mesurés (19 offres, redirections `recruitics.com` déballées)
autre/site maison **13** · Workday **3** · reste sur Indeed **1** · Taleo/Oracle (Oracle
Cloud HCM, pas Taleo classique — Goldman Sachs) **1** · Lever **1** · Greenhouse/Ashby/
SmartRecruiters/iCIMS/SuccessFactors/Workable/Teamtailor/Personio/BambooHR/Jobvite/Recruitee
**0 chacun**. « Autre » (9 hôtes) : `amazon.jobs`(4), `jobs.apple.com`(2), `job.incruit.com`,
`metacareers.com`, `glencore.com`, `careers.google.com`, `3ds.com`, `jobs.baesystems.com`,
`careers.societegenerale.com`. Détail : `indeed_domaines_mesures.csv` (scratchpad).

## Non mesuré, et pourquoi
- **LinkedIn (137/137)** : interdit (Q3, CGU LinkedIn 03/11/2025). Outil de mesure manuelle
  livré ci-dessous, pas encore rempli par Ben.
- **44/63 Indeed** : 21 couples jamais tentés + budget de 40 appels épuisé (respecté sans
  dépassement).

## Mesuré vs supposé
**Mesuré** : Amazon/Apple/Google/Meta/BAE/Société Générale/Dassault/Glencore utilisent très
majoritairement leur propre portail (13/19) — confirme l'adaptateur générique (position 4,
§ 8.4). Workday 3/19 (TD, NVIDIA×2) **confirme par la mesure** (pas seulement par hypothèse)
qu'il est bien « derrière ces liens ». 1 Oracle Cloud HCM (moderne, pas Taleo classique), 1
Lever. **Supposé, non tranché** : ordre iCIMS/SuccessFactors/Taleo classique/Workable
(position 6) — échantillon de 19 trop petit et biaisé FAANG/finance ; 0 occurrence ne vaut
pas preuve d'absence. La mesure LinkedIn de Ben (137 offres) tranchera mieux que ce relevé.

## Outil LinkedIn — mode d'emploi
1. Ouvrir `docs/copilot-s1/mesure-linkedin.html` dans Chrome (fichier local).
2. Par ligne : « ouvrir → », cliquer soi-même « Postuler » sur LinkedIn, coller l'adresse
   d'arrivée dans le champ.
3. Le domaine se classe seul (`localStorage`) ; « Exporter (CSV) » quand voulu.
