# Pages légales — points à compléter par Ben

Les marqueurs `[À COMPLÉTER PAR BEN]` sont surlignés en jaune hors production (composant
`components/legal/todo.tsx`) ; en production ils apparaissent en gris italique. Sources :
`app/src/lib/legal.ts` (éditeur, hébergeurs, date) et les trois pages `app/src/app/legal/*`.

| Clé | Où | À fournir |
|---|---|---|
| `status` | /legal/mentions § Éditeur | statut juridique de l'éditeur (particulier, auto-entrepreneur, société…) |
| `address` | /legal/mentions § Éditeur | adresse postale de l'éditeur |
| `siren` | /legal/mentions § Éditeur | numéro d'immatriculation (SIREN / IDE) si applicable — sinon retirer la mention |
| `law` | /legal/cgv § 8 | droit applicable et juridiction : France ou Suisse |
| `vat` | /legal/cgv § 2 | régime de TVA (franchise en base « TVA non applicable, art. 293 B du CGI » ou Stripe Tax) |
| `dpo` | /legal/confidentialite (en-tête) | responsable du traitement : nom / adresse de contact dédiée si différente |

Déjà renseigné (à relire) : éditeur Benjamin Abensur, contact abensur.benjamin@gmail.com, directeur de
publication, hébergeurs Vercel Inc. (Covina, CA) et Supabase Inc. (projet en région AWS eu-west-1,
Irlande), plans et prix (docs/PRICING-DECISIONS.md), essai 7 jours, résiliation via le portail Stripe,
renonciation à la rétractation cochée au Checkout, plafond 4 $, notation IA indicative, sous-traitants
(Supabase, Vercel, Stripe, Anthropic pour Pro), durées de conservation, droits RGPD / nLPD, cookies de
session seulement. Date « Dernière mise à jour » : `LEGAL_UPDATED` dans `app/src/lib/legal.ts`.
