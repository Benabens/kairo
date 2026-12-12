# Admin v2 : derniers détails (12/12/2026)

Les points « Vu, laissé » de `docs/plans/admin-lot-5.md`. Aucune migration, aucune fonction de base, accès inchangé.

1. `1-accord.png` : l'état vient avant le travail (« Bloqué : notation des offres »), `jobTrouble` dans `admin-core.ts`,
   lu par Ce matin et la chronologie d'une fiche. Même défaut d'accord corrigé dans la phrase de Santé (« Résumé du
   matin sans passage relevé », avant « jamais vue »).
2. `2-filets.png` : un seul filet sous un titre de section suivi d'une liste.
3. `3-separateur.png` : qui a demandé la suppression passe sous l'adresse, sans « · ».
4. `4-palette.png` : ligne choisie en `--accent-soft` + filet `--accent-line` ; même marque au clavier et à la souris.
   Seulement la palette de /admin : celle de l'app garde `.cmdk-item`.
5. `5-travaux-390.png` : Santé au téléphone montre trois travaux, puis un pli natif qui compte le reste (`foldJobs`).

Mesures (base locale, Playwright sans fenêtre) : banc du lot 5, 80/80 ; `five_points.py`, 22/22.

    KAIRO_BENCH_OUT=/tmp/admin-final KAIRO_BENCH_EXTRA=$PWD/docs/plans/admin-final/five_points.py \
      docs/plans/admin-lot-5/bench/run.sh

Connu, laissé : `admin_jobs_health` rend 200 travaux au plus (241), le pli ne compte que ceux-là (les totaux sont plus
haut dans la page) ; les travaux de l'onglet IA ne sont pas repliés à 390 ; tourner le téléphone au-delà de 640 px
change de table et efface un « Remis en file » affiché.
