# Entrée produits tech 2026 — recherche visuelle (volet « produits tech »)

Captures Playwright headless (`chromium.launch({ channel: "chrome" })`, 1440×900, JPEG q70), 3-5 s
d'attente après chargement. Poids = somme des `content-length` des réponses réseau vues par la page
(sous-estime les ressources sans cet en-tête, mais donne l'ordre de grandeur).

## Vercel — login
- URL : `vercel.com/login` · capture : `tech-vercel-login.jpg`
- Structure : carte centrée, fond blanc nu, pas d'image. Logo triangle noir en haut à gauche + « Sign Up »
  à droite (hors-carte, discret).
- Force : la hiérarchie des méthodes de connexion. Email en premier (input + bouton noir plein),
  séparateur, puis 5 boutons outline à icône (Google, GitHub, **ChatGPT** — fournisseur inattendu en 2026,
  signe de l'intégration IA —, SAML SSO, Passkey), et un lien « Show other options » qui masque le reste
  par défaut. Zéro fioriture, juste une liste bien ordonnée, scannable en une seconde.
- Technique : pas de mouvement, pas de shader. Poids mesuré ~265 Ko / 109 requêtes — site statique,
  quasi pas de JS visible au premier rendu.
- Détail qui reste : l'ordre des boutons (email > OAuth > SSO > passkey) et « Show other options » pour
  ne pas noyer un nouvel utilisateur sous 6 choix d'un coup — directement réutilisable pour Kairo (déjà :
  magic link + Google).

## Stripe — dashboard login
- URL : `dashboard.stripe.com/login` · capture : `tech-stripe-dashboard-login.jpg`
- Structure : split asymétrique — carte blanche calée à gauche, un tiers de l'écran à droite occupé par
  un dégradé diagonal (bleu → orange → rose → violet) qui déborde même derrière la carte en haut.
- Force : contraste délibéré entre l'austérité du formulaire (email/mdp/case à cocher/bouton lavande pâle
  désactivé) et l'explosion de couleur en fond — la seule touche de personnalité de toute la page, mais
  elle suffit à rendre Stripe reconnaissable même recadré serré.
- Technique : dégradé probablement une image ou un canvas statique (pas de mouvement perçu en 4 s) ;
  poids élevé mesuré (~16 Mo / 80 requêtes) — gonflé par une bannière cookie tierce et sans doute des
  assets du dégradé en haute résolution, pas représentatif d'un budget JS « login » normal.
- Détail qui reste : le dégradé n'est pas un hero plein écran mais un bloc contenu à droite — la carte
  garde toute l'autorité visuelle.

## Linear — login (banal) + accueil (mémorable)
- Login : `linear.app/login` · capture : `tech-linear-login.jpg` — carte centrée sur gris très clair,
  logo rond rayé, 4 boutons empilés (Google / email / SAML SSO / passkey). **Écarté comme force** : c'est
  l'archétype du formulaire neutre, aucun fond, aucune texture — exactement le gabarit que Linear veut
  qu'on oublie pour aller vite.
- Accueil : `linear.app` · capture : `tech-linear-home.jpg` — fond noir, titre géant « The product
  development system for teams and agents », et surtout **le vrai produit juste en dessous** : une
  fenêtre app authentique (sidebar, ticket ouvert, activité, propriétés) qui occupe toute la largeur,
  pas une illustration. Poids accueil ~724 Ko / 408 requêtes (lourd en nombre de requêtes, léger en
  octets mesurés).
- Détail qui reste : zéro écran de démo flouté ou recadré au hasard — le capture d'écran produit est
  net, lisible, avec de vraies données de sprint. Cohérent avec la règle de Ben « jamais de capture,
  toujours le vrai code de l'app » pour Kairo.

## Raycast — accueil (pas de login web classique)
- URL : `raycast.com` · capture : `tech-raycast-home.jpg` (route `/sign-in` testée en apparté : 404,
  Raycast n'a pas de passerelle web — l'app native gère le compte).
- Structure : plein écran noir, titre énorme centré « Your shortcut to everything. », un seul CTA
  « Download for Mac ».
- Force : le fond — larges hachures diagonales rouges, bords rongés par du grain/bruit (texture façon
  encre séchée, pas un dégradé propre), qui donnent une matérialité presque imprimée à un produit 100 %
  logiciel. Poids ~2,5 Mo / 167 requêtes, cohérent avec une texture bitmap assez lourde.
- Détail qui reste : le bruit/grain sur les formes géométriques — rend le noir profond moins plat qu'un
  simple aplat CSS.

## Rauno Freiberg — rauno.me (portfolio, pas un produit SaaS mais référence design citée par Ben)
- URL : `rauno.me` · capture : `tech-rauno-home.jpg`
- Structure : pas de carte, pas de hero classique — un canevas en défilement horizontal de « cartes »
  texte/image, fond gris clair.
- Force : un gros cercle jaune vif suit le curseur en overlay (mix-blend probable) par-dessus le texte
  de présentation, et le curseur système est remplacé par un petit « + » — sensation d'un objet physique
  qu'on déplace à la souris plutôt que d'une page qu'on lit.
- Technique : très léger (~51 Ko / 33 requêtes mesurés) — l'effet tient à très peu de code (suivi de
  curseur + CSS), pas à une bibliothèque lourde. Reproductible sans budget JS.
- Détail qui reste : le contraste entre un layout très sobre (Helvetica-like, gris/blanc/noir) et un seul
  accent chromatique animé — la retenue ailleurs rend ce seul geste mémorable.

## Dia (The Browser Company) — accueil (remplace Arc, en fin de vie)
- URL : `diabrowser.com` · capture : `tech-dia-home.jpg`
- Structure : plein écran, fond texturé or/ambre façon papier froissé en gros plan, wordmark serif
  italique géant « DIA » qui saigne derrière une fenêtre de navigateur flottante (vraie UI : onglets
  épinglés Gmail/Calendar/Slack, une card de contenu « The Tuesday Brief » avec libellés de date/heure
  tournés à 90° sur les bords).
- Force : encore une fois le produit réel est le hero — pas une illustration abstraite du navigateur,
  une vraie fenêtre avec de vrais onglets et un vrai contenu généré, posée en avant-plan comme un objet
  physique sur la texture.
- Technique : poids ~345-4660 Ko selon la page (download vs accueil), peu de mouvement perçu en 4 s
  (la fenêtre semble statique au chargement, l'texture de fond pourrait être animée en boucle lente).
- Détail qui reste : les étiquettes de date « SEP 2026 » / « 08:45 AM » pivotées à la verticale sur les
  bords de la card — un détail d'app réel (agenda/brief) utilisé comme signature graphique.

## Family (family.co) — accueil (produit « le plus soigné » cité par Ben)
- URL : `family.co` · capture : `tech-family-home.jpg`
- Structure : fond blanc nu, titre centré « Your favorite crypto wallet. », mascotte-blobs illustrés en
  symétrie de part et d'autre (nuage bleu à visage, nuages orange/vert, pièces, cœur, loupe) — aucune
  photo, aucun shader, juste de l'illustration vectorielle animée en apparence figée au chargement.
- Force : la personnalité par l'illustration plutôt que par l'effet technique — un style doodle rond,
  pastel, cohérent du logo jusqu'aux captures d'app plus bas (bulles « Send », badges « Submitted »).
  Rien à voir avec un gradient-mesh générique.
- Technique : poids élevé mesuré (~12,4-12,8 Mo / 125-126 requêtes) — probablement les SVG/Lottie des
  mascottes et des captures d'app en haute résolution.
- Détail qui reste : les mascottes ont des jambes et des mini-expressions (yeux, sourire) — le produit
  « sérieux » (wallet crypto) se permet un ton enfantin assumé, sans perdre en crédibilité visuelle.

---

## Écartés

- **Cursor** (`cursor.com/login` → `authenticator.cursor.sh`) : bloqué par un challenge Cloudflare
  (« Vérification de sécurité en cours », case à cocher) — impossible à capturer sans la résoudre (interdit
  par la consigne). Page d'accueil `cursor.com` de secours : au 08/12/2026 elle affiche en fait une
  annonce de rebranding (« Cursor s'appelle maintenant Grok Build ») et non le site produit habituel —
  pas une référence stable, écarté.
- **Arc / The Browser Company** (`arc.net`) : l'accueil actuel est une page d'annonce de fermeture
  (« A farewell to Arc », arrêt le 22/12/2026, mur de signatures) — plus représentative du produit
  « soigné » recherché. Remplacée par **Dia**, leur navigateur actuel, qui a un vrai hero produit.
- **Framer** (`framer.com/login`) : carte centrée minimaliste (logo + « Welcome to Framer / The web
  design agent » + bouton Google + email) — propre mais redondant avec le login Linear déjà retenu comme
  exemple de carte neutre ; aucun détail supplémentaire qui justifie une deuxième capture du même gabarit.
- **Perplexity** (`perplexity.ai`) : pas de véritable page de connexion dédiée — en visiteur anonyme on
  atterrit directement dans l'interface de chat complète, avec un simple lien « Se connecter » en bas à
  gauche. Intéressant comme choix produit (accès sans compte) mais hors sujet pour une refonte de
  `/login`.
- **Raycast `/sign-in`** : route inexistante (404) — pas de passerelle web de connexion, uniquement
  l'app native macOS/Windows gère le compte.
