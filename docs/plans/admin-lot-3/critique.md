## Design Critique : /admin/argent et /admin/ia (lot 3)

Captures headless 1440 et 390 (`argent-*.png`, `ia-*.png`, `argent-*-survol.png`, `argent-*-deplie.png`), données semées (`bench/seed-money.sql`). Skill `design-critique`, passe du 11/12/2026.

### Overall Impression
Les deux onglets se lisent de haut en bas comme un relevé : chiffres, courbe, mouvements, ce qu'il faut surveiller. La courbe en escalier montre bien le trou de données. Avant les correctifs, le plus gros manque était le « revenu perdu » donné en pourcentage seul, et la marge « en perte » hors écran à 390.

### Usability
| Finding | Severity | Recommendation | État |
|---|---|---|---|
| « Revenu perdu du mois » en % seul : on ne sait pas combien d'euros | 🟡 | Valeur en €, % et cause (« 2 départs, 1 baisse ») en sous-ligne | fait |
| IA à 390 : la colonne Marge (« en perte ») sortait de l'écran du tableau défilant | 🔴 | Adresse tronquée à 13ch, marges réduites, pastille sous le montant | fait, vérifié au banc |
| Boutons « Voir les comptes » et plis : 32 px de haut au doigt | 🟡 | `min-height: 44px` et `padding-block: 12px` sous `pointer: coarse` | fait |
| Courbe : valeur au survol, au clavier, Échap | — | déjà là | vérifié 1440 et 390 |

### Visual Hierarchy
- **Ce qui attire l'œil en premier** : les cinq chiffres, puis la courbe (seul élément à l'accent). C'est voulu.
- **Ordre de lecture** : chiffres, tendance sur 90 jours, ce qui a changé sur 30 jours, à surveiller, sources, puis le détail Stripe replié.
- **Emphase** : la couleur ne sert qu'à l'état (refusés en rouge, revenu perdu et plafond en orange). Un titre « IA ce mois-ci » apparaissait deux fois (en titre de section et en libellé) : la section s'appelle maintenant « Les chiffres », comme sur Argent.

### Consistency
| Element | Issue | Recommendation | État |
|---|---|---|---|
| « Par appel » | 2 ou 3 décimales selon la ligne : virgules non alignées | Toujours au millième d'euro | fait |
| Têtes de section à 390 | Titre et légende se chevauchaient | `flex-wrap: wrap` | fait |
| Titres de section | Argent et IA ouvrent tous deux sur « Les chiffres » | — | fait |

### Accessibility
- **Contraste** : textes en tokens (`--text`, `--text-muted`), pas de texte à la couleur d'une série.
- **Cibles tactiles** : 44 px sous `pointer: coarse` (correctif ci-dessus).
- **Lisibilité** : chiffres tabulaires alignés à droite. La courbe a un résumé, une zone `aria-live` et le tableau des valeurs dans un pli.

### What Works Well
- La courbe montre le trou de données (jours 40 à 43) sans l'inventer, et sa bulle donne date et montant.
- « Compte supprimé » sans lien plutôt qu'un identifiant : aucun id à l'écran.
- Aucun débordement horizontal à 390 ni à 1440, déplié ou non (banc 30/30).

### Priority Recommendations
1. **Revenu perdu en €** : c'est le chiffre qui pousse à agir. Fait.
2. **« En perte » visible sur mobile** : c'est le seul signal rouge de l'onglet IA. Fait, et vérifié par le banc.
3. **Cibles tactiles et alignement décimal** : finition. Fait.
