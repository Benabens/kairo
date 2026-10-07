# Évaluation de `claude-haiku-5-5` contre `claude-haiku-4-5` (08/10/2026)

**Verdict : accord insuffisant au sens du seuil (62 % de même palier) — mais les écarts lus un par un
vont dans le sens du barème. Décision de Ben (08/10) : bascule pour les NOUVELLES notes seulement, les
notes existantes ne sont pas refaites.**

Évaluation faite à la main le 08/10, avant que la veille automatique existe : même échantillon figé
(50 annonces publiques, `scraper/eval/model_sample.json`), même prompt, les deux modèles appelés le même
jour **par la CLI de l'abonnement de Ben** (0 $), pas par l'API. Conséquences : aucun coût réel mesuré,
et Haiku 5.5 y réfléchit (la CLI ne permet pas de couper la réflexion), alors que le worker API la coupe.
La première évaluation par l'API viendra de la veille (`docs/MODELS.md`).

## Prompt des comptes publics (profil fictif : stage d'été 2027, logiciel / data / ML, master)
- Annonces notées : 50 / 50 des deux côtés, aucune erreur.
- Écart moyen de note : 15,9 points sur 100.
- Notes à 10 points près : 24 / 50.
- Même palier (≥ 70, 40-69, < 40) : 31 / 50 (62 %).

| Annonce | Haiku 4.5 | Haiku 5.5 | Écart |
|---|---|---|---|
| Staff Software Engineer, Model Serving — Databricks | 70 | 10 | 60 |
| Machine Learning Engineer, Platform — Scale AI | 87 | 40 | 47 |
| Software Engineer, Stripe Data Pipeline — Stripe | 50 | 15 | 35 |
| Campus Quantitative Researcher (Full-Time) — Jump Trading | 72 | 38 | 34 |
| Software Engineer, AI Infrastructure (Starshield) — SpaceX | 48 | 15 | 33 |
| C++ Software Engineer — IMC Trading | 58 | 25 | 33 |
| Staff Software Engineer, Backend (Trust and Safety) — Affirm | 42 | 10 | 32 |
| STEM Fellow - Human Frontier Collective — Scale AI | 60 | 30 | 30 |

## Prompt et barème du propriétaire (`profile.yaml`)
- Annonces comparées : 50 / 50. Écart moyen : 16,5 points. À 10 points près : 21 / 50. Même palier : 28 / 50 (56 %).

| Annonce | Haiku 4.5 | Haiku 5.5 | Écart |
|---|---|---|---|
| Campus Quantitative Researcher (Full-Time) | 92 | 40 | 52 |
| STEM Fellow - Human Frontier Collective | 76 | 35 | 41 |
| Staff Software Engineer, Model Serving | 42 | 5 | 37 |
| Staff Software Engineer, Backend (Trust and Safety) | 40 | 5 | 35 |
| Research Engineer, Visual Knowledge Work | 48 | 15 | 33 |
| Senior Backend Software Engineer - Infrastructure | 35 | 5 | 30 |
| Machine Learning Research Engineer | 43 | 15 | 28 |
| Software Engineer, Fraud & Identity | 48 | 20 | 28 |

## Lecture
- Les seize plus grands écarts vont tous dans le même sens : Haiku 5.5 note **plus bas** des postes
  salariés ou seniors (« Staff », « Senior », « Full-Time ») pour un profil qui cherche un stage. C'est
  ce que demandent les deux barèmes ; Haiku 4.5 se laissait séduire par la firme ou le domaine
  (« Campus Quantitative Researcher (Full-Time) » à 92 avec le barème de Ben, qui plafonne un poste
  salarié à 49).
- Ce n'est pas une preuve de justesse : aucune note de référence humaine, 50 annonces, deux profils.
- Conséquence pratique de la décision : anciennes notes (Haiku 4.5) et nouvelles (Haiku 5.5) cohabitent.
  À profil égal, Haiku 5.5 aurait changé le palier de quatre annonces sur dix : une offre notée avant
  le 08/10 peut donc être classée plus haut qu'une offre équivalente notée après.
