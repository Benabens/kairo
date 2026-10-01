# Composant à reprendre dans l'app Kairo : menu « verre dépoli »

Noté le 28/09/2026 à la demande de Ben : « je voudrais intégrer ce design à la vraie app Kairo, ça va top ».
Origine : le petit sélecteur de fond (1 · V1 … 5 · Aube) des maquettes `mockups/objets-v2/*.html`.
Capture de référence : `menu-verre-depoli.png` (même dossier).

## Ce qui le rend bien
- Une pilule sombre posée sur le décor, pas une carte opaque : fond noir à 35 %, flou d'arrière-plan 10 px,
  filet blanc à 10 %, rayon 14 px. Le décor coloré transparaît (ici l'olivier), donc le menu prend la couleur de la page.
- Items en texte seul, numérotés « 1 · Nom » (le chiffre est un raccourci clavier réel), Satoshi 500, 11 px, blanc à 70 %.
- Item actif : même forme en plus petit (rayon 9 px), fond blanc à 14 %, texte blanc plein. Survol : fond blanc à 8 %.
- Vertical et centré sur le bord droit en desktop ; horizontal en bas au centre sur mobile.

## Code de départ (CSS)
```css
.glass-menu{display:flex;flex-direction:column;gap:6px;padding:6px;border-radius:14px;
  background:rgba(0,0,0,.35);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
  border:1px solid rgba(255,255,255,.1)}
.glass-menu a{display:block;padding:7px 10px;border-radius:9px;font:500 11px/1 Satoshi,sans-serif;
  letter-spacing:.02em;color:rgba(255,255,255,.7);text-decoration:none;white-space:nowrap}
.glass-menu a:hover{color:#fff;background:rgba(255,255,255,.08)}
.glass-menu a[aria-current="true"]{background:rgba(255,255,255,.14);color:#fff}
@media (max-width:760px){.glass-menu{flex-direction:row}}
```
```html
<nav class="glass-menu" aria-label="Vue">
  <a href="?v=1" aria-current="true">1 · Toutes</a>
  <a href="?v=2">2 · Retenues</a>
  <a href="?v=3">3 · Candidatées</a>
</nav>
```

## Pistes d'usage dans l'app
Sélecteur de vue (toutes / retenues / candidatées), filtres rapides du tableau, bascule de période du run,
menu d'actions flottant sur une offre. À garder rare : c'est l'élément « précieux » de l'interface.
Accessibilité : vérifier le contraste du texte à 70 % sur les zones claires du fond (passer à 80 % si besoin).
