# Kairo — Hero V1 (validé le 27/09/2026)

Point de départ figé de la landing. Ne pas modifier : les évolutions se font dans une copie.

- Fond : shader « soie » animé (halo haut-droite, rayon, pli sombre), grain, vignette.
- Objet : anneau three.js (tore chrome noir, env map softbox, brume, DOF Bokeh, bloom), précession lente + inertie souris.
- Typo : **Satoshi** (Fontshare, licence ITF FFL, usage commercial gratuit), titre 500 en capitales, tracking -0.045em ; texte 400.
- Titre : « 9 124 STAGES. / 62 POUR TOI. » (ligne 1 grisée, ligne 2 blanche, dégradé).
- Sous-titre : « Kairo cherche, trie et postule à ta place. / Toi, tu prépares les entretiens. »
- CTA : « REJOINDRE LA WAITLIST » dans le cadre à deux équerres (se referme au survol).

Build : `node build.mjs` avec SRC=src/page.html (three + esbuild, polices inlinées).
Prochaine étape : sphère sable en orbite sur l'anneau, puis particules (offres filtrées).
