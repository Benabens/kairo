# Retours de Ben du 02/11 — épurer, corriger, rendre « normal »

Branche `ux-retours-0211`, aucune migration. Captures : `avant/` (prod, session de Ben, 02/11)
et `apres/` (build local en démo, 1440 et 390 px). Audit : `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-11-02-retours.md`.

## Le bug « Test en ligne passé · aujourd'hui »

Ce qui s'est passé : le test CodeSignal de Susquehanna a été passé le **29/10** (entretien de
type test en ligne, `held_on` = 2026-10-29). Le 02/11 à 18:21 (Paris), la règle « test passé »
(`planTestDone`, livrée le jour même avec la phase 7 du MCP) a vu ce test derrière Ben et a écrit
l'étape « Test en ligne passé », datée du 29/10 (`occurred_at` = 2026-10-29 12:00:01 UTC). Mais
« Où j'en suis » datait chaque ligne par la date d'**écriture** de l'étape (`created_at` =
02/11 17:21 UTC), pas par sa date réelle : d'où « aujourd'hui ». Même cause pour les refus
Amazon, Bitpanda, IMC, Dataiku et Pinterest (des 10 au 30/10) retrouvés le 02/11 à 17:41 par le
rejeu du Courrier : tous affichés « aujourd'hui ».

Correctif (cause, pas affichage) : `progressFeed` (`lib/dashboard.ts`) date une étape au plus
tôt de sa date réelle et de sa saisie — la date réelle pour une étape écrite après coup, la
saisie pour une étape prévue dans le futur (un entretien calé). Test de régression avec les
données réelles (`dashboard.test.mts`). Rien à réparer en base : les dates y étaient justes.

## Point par point

1. **Aujourd'hui** — bug corrigé (ci-dessus). Encart Réseau : il nomme jusqu'à trois offres bien
   notées avec « ton contact : X » (intitulé, entreprise, note, ouvre la fiche), puis « N autres
   offres où tu as un contact » ; sans offre ni rappel, il n'est pas affiché.
2. **Inbox** — rien touché.
3. **Pipeline** — retirés : « En process » et son menu (le « 9 »), « N candidatures actives · N
   sans action depuis 7 j+ », les limites d'en-cours (« 9/4 » et leur réglage), les notes sous les
   tuiles (« 19 relances en retard » en rouge), « Relancer le … », « 2 champs à régler »,
   « Valider le dossier », la consigne « Glisse une ligne… », le groupement par entreprise (vue à
   plat seule). Gardés : la pastille, le glisser, [ et ]. Sous la pastille, seulement l'étape fine
   quand elle dit plus (« Test en ligne passé »), en gris. « À envoyer » (le copilote en série)
   n'apparaît plus qu'à l'étape Wishlist. « En process » se règle toujours depuis la fiche d'une
   offre et à l'ajout d'un entretien.
4. **Entreprises** — toujours groupée par entreprise ; plus de Wishlist (elle vit dans le
   Pipeline), plus de « ⌘F / Ctrl+F », plus de « 91 lignes » (le compte n'apparaît que pendant un
   filtre, en candidatures).
5. **Échéances** — la liste seule ; une échéance cochée reste à sa place, barrée et estompée,
   jusqu'à sa date, puis part avec les passées ; « Afficher les faites » (Ben a dit « fêtes ») et
   « Voir les passées » deviennent un seul interrupteur en haut, « Afficher les passées (N) » ; le
   chapeau dit « 8 à venir, dont 1 sans date » (« 8 à venir · 1 sans date » se lisait collé et
   laissait croire à 9).
6. **Entretiens** — rien touché.
7. **Capture** — « Dicter » : la reconnaissance vocale du navigateur (API Web Speech) transcrit
   pendant qu'on parle, le texte s'ajoute à la note, qui part par le chemin habituel. Choix : rien
   n'existait dans le dépôt ; un modèle de transcription côté serveur coûtait, demandait une file
   pour les comptes publics (la file `capture_extract` ne porte que du texte) et une route
   nouvelle. La dictée du navigateur ne coûte rien, vaut pour tous les comptes, ne change ni le
   routage ni les garde-fous. Limite : Firefox ne l'a pas (pas de bouton) ; le son passe par le
   service vocal du navigateur (Google / Apple), dit dans la politique de confidentialité.
8. **Courrier** — « Tout ajouter (27) » devient « Ajouter ces 3 candidatures au Pipeline » ; la
   ligne dit « 35 candidatures trouvées dans tes e-mails, dont 27 pas encore dans ton Pipeline. » ;
   une phrase dit pourquoi les autres demandent un choix (liste « Trouvées »).
9. **Sidebar** — « Candidatures » et « Sources » retirées : c'étaient deux ancres de Réglages
   (la première morte pour les autres comptes). Leur contenu reste dans Réglages.
10. **Réglages** — six onglets : Profil de recherche · Copilote · Connexions · Compte & abonnement
    · Apparence · Avancé. Tous les panneaux restent montés ; chaque ancre connue ouvre son onglet
    et y mène (#copilote, #documents, #ap-title, #recherche, #sub-title, #abonnement, #etudes,
    #sources). L'extension reste dans Copilote (le panneau installé dit « Réglages › Copilote »).
    Retirés : « Localisations exclues : Aucune » (rien à régler), les badges « Note seulement » /
    « Alertes seulement » / « Recherche » répétés sur chaque champ (reste « Exclut des offres »).
    E-mail du jour : sa propre section.

## Ce que Ben doit tester

- Aujourd'hui : Susquehanna dit « il y a 4 j » (29/10), plus « aujourd'hui ».
- Échéances : cocher une échéance à venir — elle reste, barrée.
- Capture sur l'iPhone : « Dicter » (iOS demande le micro la première fois).
