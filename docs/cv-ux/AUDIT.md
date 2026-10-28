# Mon CV : audit des concurrents et principes (28/10/2026, chantier cv-ux)

Retour de Ben sur `/cv` en prod (28/10) : « la page Mon CV est terrifiante ; fais un audit des concurrents sur leur UX de la page CV et on s'aligne là-dessus ».

**Méthode.** 17 produits, sources publiques seulement : pages produit, centres d'aide, vidéos officielles, quelques revues indépendantes. Aucun compte créé, aucun contournement (Teal répond 403 aux robots : lu par le cache de l'index Exa). Les captures des concurrents sont sous droits réservés, on donne donc des liens. Exception : celles de Reactive Resume sont sous licence MIT, mais elles montrent la photo d'une personne d'origine inconnue, donc lien aussi. Pour l'adaptation à une offre, voir aussi `docs/cv-jury/AUDIT-CONCURRENTS.md` (26/10), qui n'est pas répété ici.

## Ce qui ne va pas aujourd'hui

![/cv aujourd'hui, 1440 px](avant-1440.png)

Ces captures viennent de la copie de démonstration, avec un CV fictif de 21 lignes. Les mêmes défauts se voient sur la capture de Ben :

- **Ton CV n'apparaît nulle part.** À gauche, ses lignes sont réécrites en liste ; à droite, un formulaire.
- **« Rien encore » revient 18 fois** sur 21 lignes. Les rubriques sont en CAPITALES, comme dans le PDF.
- **Cinq boutons au même poids** : Coller le texte, Lire un PDF, Proposer les fiches, Copier pour un agent IA, Imprimer. Rien ne dit lequel compte. Au téléphone, ce sont cinq rangées de boutons avant la première ligne ([390 px](avant-390.png)).
- **La fiche d'une ligne non préparée est un mur de cases vides** :
  - trois lignes d'avertissement sur l'IA à côté du bouton ;
  - « Ce que tu sais » ;
  - quatre cases d'histoire vides ;
  - six rubriques vides (Chiffres, Liens, Diagramme, Questions, Pièges, À ne pas affirmer), chacune avec sa phrase.

## Ce que font les concurrents

| Produit | La page | Édition | L'IA | Premier passage | À reprendre / à éviter |
|---|---|---|---|---|---|
| **Teal** | Données à gauche, aperçu à droite, modes en onglets en haut | Formulaire par puce ; au survol : IA, éditer, dupliquer, supprimer ; case « sur ce CV » | « Improve with AI » puis accepter ou Regenerate ; score ; Job Matcher | Import PDF / LinkedIn / vide | ✅ CV maître + puces cochées par version · ❌ « chiffres fictifs » assumés |
| **Rezi** | Rail, onglets de sections en CAPITALES ; **aperçu seulement à la fin** | Formulaire guidé, puces dans une seule zone de texte | Réécriture en 3 options ; mot-clé manquant → « est-ce vrai pour toi ? » Oui / Non | Fenêtre « Create a resume » | ✅ la question avant d'écrire · ❌ capitales partout ; la démo invente « $3M+ » et « 22 % » |
| **Kickresume** | 3 colonnes : navigation, formulaire, page à droite | Formulaire par section | « AI Writer » réécrit toute la section, sans comparaison | Carte « New / with AI / LinkedIn / Example » | ✅ analyse attachée à la section · ❌ téléchargement caché dans un sous-onglet |
| **Enhancv** | **La page seule, éditée sur place** ; outils en barre | Directement sur la page (WYSIWYG) | Changements surlignés, acceptés un par un | « Already have a resume? Start there » | ✅ écrire sur la page · ❌ deux pages se contredisent sur l'invention de chiffres |
| **Reactive Resume** (MIT) | Barre Write · Design · Check · Share ; panneau à gauche, page A4 à droite | **Clic sur la page → l'entrée s'ouvre** ; Échap désélectionne | Proposition barrée / surlignée sur la page et dans le panneau, « nothing changes until you accept » ; **une question au lieu d'inventer** | « Let's start with what you have » : zone de dépôt, « Try a sample » | ✅ **la référence** : une seule action principale (Download PDF), problèmes épinglés à leur ligne · ❌ IA par clé personnelle |
| **FlowCV** | Formulaire à gauche, aperçu en direct à droite | Formulaire par entrée | Réservée au Pro (non vue) | Galerie de modèles, puis import ou vide | ✅ sobre · ❌ IA plaquée |
| **Huntr** | Onglets Editor / Layout / Templates / Score ; formulaire et page | Au survol d'une puce : crayon, régénérer, poubelle | Cartes de suggestion expliquées + Accept ; diff sur la page ; chiffres laissés vides à remplir | Formulaire de création | ✅ diff + raison, chiffres laissés vides · ❌ 7 portes d'entrée IA, boutons sociaux |
| **Simplify** | Éditeur + aperçu, panneaux Target Job / Score / Layout | Masquer une puce par version | « Highlighted changes » puis Apply Changes | Profil / import / CV existant | ✅ garde-fous écrits les plus nets · ❌ Autopilot envoie sans relecture |
| **AIApply** | Formulaire à gauche, page à droite, chat flottant | Formulaire | Le chat applique directement, sans diff | Import ou titre + 3 compétences | ❌ l'adaptation n'est visible qu'après l'envoi : contre-modèle |
| **Jobscan** | Rapport ; Optimize en 2 panneaux ; builder guidé | Revue (accepter / refuser) puis Edit Mode | Suggestions dans le texte, Compare avant / après | Import / LinkedIn / vide | ✅ Compare · ❌ culte du Match Rate (75 %), réécrit les intitulés |
| **Careerflow** | Sections à gauche, onglets Design / AI / Skill Match | Formulaire par section | Chat + « show changes », Undo, historique | 4 départs, puis revue guidée de l'import | ✅ revue guidée de l'import · ❌ 3 scores, réécrit l'intitulé réel |
| **LinkedIn** | Resume Builder **supprimé le 12/06/2024** ; reste une pop-up « Resume tips » sous une offre | Dans la conversation | « may contain inaccuracies » ; la préparation d'entretien n'utilise que le prénom | Upload ou profil | ❌ entraînement qui ignore le CV |
| **Final Round AI** | Un « Goal » par poste : Overview / Prep / Sessions, **un seul bouton coloré** | Le CV n'est **jamais remontré** (« no screen prints your parsed resume ») | Mémoire étiquetée par origine, oubliée ligne par ligne | États vides exemplaires (« Still gathering. ») | ✅ « un statut n'apparaît que si quelque chose cloche » · ❌ CV en boîte noire, souffleur caché en entretien |
| **Big Interview** | Assistant STAR, un écran par étape | Écrit entièrement par la personne | Aucune pour l'histoire | Bloc « Build Answer » | ✅ histoire nommée + compétences · ❌ coupée du CV, tunnel lent à rééditer |

Écartés faute de matière : Google Interview Warmup (l'outil n'est plus en ligne), Yoodli (n'utilise pas le CV), Resume Worded (non consulté).

## Constantes

1. **On voit la page du CV.** Tous les éditeurs la montrent en A4 ou Letter, à droite ou au centre (Enhancv : la page seule). Seuls Rezi (aperçu en fin de parcours) et Final Round (CV jamais montré) font autrement, et c'est ce qu'on leur reproche.
2. **On agit sur la ligne.** Une action au survol d'une puce (Teal, Huntr), un clic sur la page qui ouvre l'entrée (Reactive Resume), une édition sur place (Enhancv).
3. **Une seule action principale** en haut à droite (Download PDF, Export, Go Live) ; le reste est rangé dans des onglets ou des menus.
4. **Une suggestion de l'IA s'accepte ou se refuse une par une.** Les meilleurs (Reactive Resume, Huntr) la montrent en comparaison sur la page.
5. **Le premier passage n'a qu'une porte** : déposer son CV, plus un exemple ou un départ à zéro.
6. **Défauts communs** : un score sur 100 et des mots-clés partout ; des chiffres inventés par l'IA (Rezi le montre sur sa propre démo, Teal l'avoue) ; des garde-fous réduits à des avertissements.
7. **Ce qu'aucun ne fait** : préparer chaque ligne du CV pour la raconter en entretien, avec une fiche par ligne (l'unité est toujours l'offre) ; rattacher une phrase proposée à sa source. C'est la place de Kairo : il faut le garder et le rendre lisible, pas le cacher.

## Principes pour Kairo

Ils sont compatibles avec les règles « Mon CV » et « Mon CV adapté » de `CLAUDE.md` :

- le PDF est lu dans le navigateur ;
- l'en-tête n'est jamais enregistré ;
- chaque proposition cite sa source, ou reste « à confirmer » ;
- ce que la personne a écrit passe devant le modèle.

1. **La page du CV au premier plan.** C'est la page A4 du « CV adapté à une offre » (`components/cv/adapt/paper.tsx`, `.pp-*`) : blanche dans les deux thèmes, en Times, rubriques en capitales comme le PDF. Une seule grammaire visuelle pour `/cv` et `/cv/offre/…`. La liste de lignes disparaît.
2. **On prépare une ligne en cliquant dessus, sur la page.** Clavier : ↑ ↓ pour passer d'une ligne à l'autre, Entrée pour l'ouvrir, comme sur la page du CV adapté. Échap ferme.
3. **La fiche n'apparaît que quand on l'a demandée.** Sans ligne choisie : une phrase et ce qui est à relire, rien d'autre.
4. **Un statut seulement quand il appelle un geste.** Un repère dans la marge pour « à relire » (une proposition de l'IA) et « prête » ; aucune mention « Rien encore ».
5. **Une action principale, le reste dans des menus.** « Proposer les fiches » en bouton principal ; « Exporter ▾ » (PDF, agent IA) et « Remplacer le CV ».
6. **Une fiche courte qui grandit.** Une rubrique vide se réduit à « Ajouter : … », l'histoire vide tient en une phrase et un bouton, l'avertissement sur l'IA tient en une ligne (détail au survol). Le marquage actuel des propositions reste : badge, source citée, « à confirmer », Garder / Modifier / Écarter. C'est ce qu'aucun concurrent ne fait.
7. **Le premier passage n'a qu'une porte.** On dépose le PDF sur la page même (lu dans le navigateur, comme aujourd'hui), avec « ou colle son texte ». Une phrase seulement.

**On ne reprend pas** :

- un score ou une jauge (le jury donne déjà un verdict sans score) ;
- un chat qui applique d'abord et propose d'annuler ensuite ;
- des capitales dans l'interface (seule la page reproduit celles du PDF) ;
- plusieurs portes d'entrée vers l'IA.

## Labo

`~/Projects/_labo/kairo-cv/lab/cv.html`, servi sur `http://127.0.0.1:8812/lab/cv.html` (`cd ~/Projects/_labo/kairo-cv && python3 -m http.server 8812 --bind 127.0.0.1`).

Il s'applique sur une copie figée de la vraie page, prise par `snap.mjs` sur le `next dev` du worktree, en mode démonstration. Le CV fictif a été allongé pour la capture ; ce changement n'a pas été commité. Le labo propose quatre décisions, à 1440 et 390 px, dans les deux thèmes :

1. **La page** : A, le CV au centre et la fiche à côté (recommandé) · B, le CV s'ouvre en place · C, une ligne à la fois.
2. **Les actions en haut** : A, un bouton et deux menus (recommandé) · B, les actions sur le document.
3. **La fiche** : A, seulement ce qui est rempli (recommandé) · B, en trois onglets.
4. **Premier passage** : A, dépose ton CV ici (recommandé) · B, l'exemple d'abord.

Rien n'est implémenté dans l'app avant le choix de Ben.

## Sources

**Éditeurs de CV**

- Teal : https://help.tealhq.com/en/articles/14435954-how-to-edit-resume-bullets-in-teal · https://help.tealhq.com/en/articles/14435724-how-to-build-your-resume-in-teal · https://help.tealhq.com/en/articles/9519206-using-ai-bullets · https://help.tealhq.com/en/articles/12060992-using-the-job-matcher · vidéo https://www.youtube.com/watch?v=SvjP8kXWuyY
- Rezi : https://www.rezi.ai/posts/how-to-use-the-rezi-resume-builder · https://www.rezi.ai/rezi-docs/ai-bullet-points · https://www.rezi.ai/rezi-docs/the-finish-up-tab · https://www.rezi.ai/rezi-docs/ai-keyword-targeting-explained
- Kickresume : https://www.kickresume.com/en/help-center/resume/ · https://www.kickresume.com/en/ai-resume-writer/ · https://geekflare.com/reviews/kickresume-review/
- Enhancv : https://enhancv.com/resume-builder/ · https://help.enhancv.com/en/articles/14432262-how-to-add-a-new-section-to-your-resume-in-the-new-editor-toolbox-on-top · https://help.enhancv.com/en/articles/2812225-how-to-identify-and-fix-mistakes-on-your-resume
- Reactive Resume (MIT) : https://github.com/reactive-resume/reactive-resume/blob/main/docs/guides/editor-overview.mdx · https://github.com/reactive-resume/reactive-resume/blob/main/docs/guides/using-the-assistant.mdx · https://github.com/reactive-resume/reactive-resume/blob/main/docs/guides/checking-your-resume.mdx · https://github.com/reactive-resume/reactive-resume/blob/main/docs/getting-started/quickstart.mdx
- FlowCV : https://flowcv.com/ · https://resufit.com/blog/flowcv-review-free-resume-builder-worth-trying/

**Suites de recherche d'emploi**

- Huntr : https://help.huntr.co/en/articles/12824077-understanding-huntr-s-resume-builder · https://help.huntr.co/en/articles/11535512-ai-review-ai-tailor-walkthrough · https://help.huntr.co/en/articles/10697703-ai-interview-questions · https://huntr.co/product/resume-tailor · vidéo https://www.youtube.com/watch?v=4XJyruSxuks
- Simplify : https://help.simplify.jobs/articles/8040103-build-and-tailor-your-resume-on-simplify · https://help.simplify.jobs/articles/0515607-tailor-your-resume-with-copilot
- AIApply : https://aiapply.co/resume-builder · https://support.aiapply.co/en/articles/15127127-resume-builder-editing-exporting · https://support.aiapply.co/en/articles/15113681-reviewing-your-tailored-documents
- Jobscan : https://www.jobscan.co/jobscan-tutorial · https://www.jobscan.co/ai-optimize · https://www.jobscan.co/resume-builder
- Careerflow : https://www.careerflow.ai/resume-builder · https://help.careerflow.ai/en/articles/11649077-how-to-import-an-existing-resume-to-the-ai-resume-builder · https://help.careerflow.ai/en/articles/12634186-using-the-resume-builder-ai-assistant

**Préparation d'entretien**

- LinkedIn : https://www.linkedin.com/help/linkedin/answer/a551182/linkedin-resume-builder (404 en direct le 28/10, lu par le cache de l'index Exa) · https://www.linkedin.com/products/linkedin-interview-prep-ai/
- Final Round AI : https://docs.finalroundai.com/docs/goals/goal-workspace · https://docs.finalroundai.com/docs/core-concepts/resume-materials-profile · https://docs.finalroundai.com/docs/privacy-and-memory/what-the-ai-remembers
- Big Interview : https://support.biginterview.com/en/article/the-answer-builder-17twbwl/
