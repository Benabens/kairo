# Product

## Register

product

## Users

Un seul utilisateur : Benjamin, étudiant en bachelor à l'EPFL (Systèmes de communication, BA3 en escalier, BSc vers 2027-28, master visé vers 2029), en recherche active de stages (été ou semestre dès février 2027) et de programmes d'excellence ; les postes new-grad 2027 et PhD sont hors de portée pour l'instant. Contexte d'usage : sessions quotidiennes courtes et denses (soir, entre deux cours), souvent au clavier, dark room. Il vit dans Linear/Superhuman et attend ce niveau d'outillage.

## Product Purpose

CRM personnel de recherche d'opportunités : un scraper agrège chaque jour jobs, stages, bourses, hackathons et programmes ; chaque opportunité reçoit un score de pertinence 0-100 (règles + LLM) avec justification ; l'utilisateur trie le feed (like → Wishlist / ignorer) puis suit ses candidatures dans un kanban. Succès = zéro opportunité pertinente ratée, zéro relance oubliée, le tout en quelques minutes par jour. Objectif secondaire : pièce de portfolio — le soin UI EST une feature.

## Brand Personality

Précis, calme, rapide. Un instrument de pro, pas un dashboard SaaS : l'outil disparaît derrière la tâche. La sophistication vient de la hiérarchie typographique, de la densité maîtrisée et des micro-interactions (< 150 ms), jamais de la décoration.

## Anti-references

- Le dashboard SaaS générique : gros cards arrondis, gradients criards, glow néon partout, ombres lourdes, hero-metrics.
- Les templates admin (AdminLTE, dashboards Bootstrap) : tout en widgets, zéro hiérarchie.
- Le noir pur AMOLED : la palette est un gris-bleuté profond façon Linear, pas #000.

## Design Principles

1. **Couleur = information.** Une teinte n'apparaît que si elle encode quelque chose : palier de score, statut de candidature, urgence de deadline. Jamais décorative.
2. **Densité maîtrisée.** Beaucoup d'informations par écran, mais une seule hiérarchie de lecture par surface ; l'espacement et la typo font le tri, pas des boîtes.
3. **Keyboard-first.** Chaque action du flux quotidien (naviguer, suivre, ignorer, ouvrir) a un raccourci ; la souris est optionnelle.
4. **Optimistic UI.** Jamais de spinner si l'état peut être appliqué immédiatement ; les transitions confirment (< 150 ms), elles ne font pas patienter.
5. **Le référentiel est Linear.** En cas de doute sur un pattern (drawer, liste, palette de commandes), faire ce que ferait Linear.

## Accessibility & Inclusion

Texte courant ≥ 4.5:1 sur son fond (l'exigence vaut aussi pour le texte "muted"). Focus visible partout, navigation clavier complète, `prefers-reduced-motion` respecté. Le score est toujours donné en chiffres, jamais par la couleur seule.
