# Inventaire UI de Kairo — 16/12/2026

**129 écrans** : **5 Horrible** · **25 À reprendre** · **99 OK** (5 non capturés, décrits depuis le code). Galerie : [`index.html`](index.html) (captures dans `caps/`).

Étalon : les pages d'entrée `/login` et `/abonnement` (Handhold sombre + panneau Aujourd'hui, PR #236). **OK** = au niveau de l'étalon · **À reprendre** = le fond est bon, la finition non · **Horrible** = à refaire. Effort : **S** < ½ jour · **M** ½ à 2 jours · **L** au-delà. Rien n'a été corrigé.

## Top 5 des pires

1. **Consentement OAuth (connecté)** (`/oauth/consent`) — Une carte étroite flotte seule sur fond noir, sans rien de la mise en page de l'entrée.
2. **Consentement sans abonnement** (`/oauth/consent?etat=sans-abonnement`) — Même mur de texte que le consentement.
3. **Consentement : réponse au clic** (`/oauth/consent`) — Le résultat du clic s'affiche en petite ligne grise sous les boutons, au fond de la carte : en démo, « Mode démonstration : aucune autorisation n'est envoyée.
4. **ChatGPT : consentement** (`chatgpt.com (mode développeur) → /oauth/consent`) — Non capturé : aucun compte ChatGPT de test.
5. **Accueil de mcp.kairocareer.app** (`https://mcp.kairocareer.app/`) — C'est ce que voit quiconque ouvre l'adresse du serveur : une ligne de HTML brut en police système (pas Outfit), le seul glyphe du logo, aucun titre et aucune marge.

## Tableau (trié par gravité)

| # | Écran | Zone | Chemin | Verdict | Pourquoi | Effort |
|---|---|---|---|---|---|---|
| 1 | Consentement OAuth (connecté) | Connecteur MCP | `/oauth/consent` | Horrible | Une carte étroite flotte seule sur fond noir, sans rien de la mise en page de l'entrée. Le titre est à peine plus gros que le corps. C'est un mur de texte : la puce « écritures » fait dix lignes. Le jargon est partout : « serveur MCP », « Site déclaré », « Retour vers localhost », et l'adresse de rappel brute « http://localhost:53682/callback » s'affiche en clair. Le badge « Application non vérifiée » inquiète. En 390, « Autoriser l'accès » est sous la ligne de flottaison : il n'apparaît qu'après avoir fait défiler toute la liste (vers 1 170 px sur un écran de 844). | L |
| 2 | Consentement sans abonnement | Connecteur MCP | `/oauth/consent?etat=sans-abonnement` | Horrible | Même mur de texte que le consentement. L'information qui bloque (« L'accès d'une application à Kairo est réservé aux abonnés ») n'arrive qu'en bas, après toute la liste de ce que l'application pourrait faire. « Voir l'abonnement » n'est qu'un simple lien, sans bouton principal. | M |
| 3 | Consentement : réponse au clic | Connecteur MCP | `/oauth/consent` | Horrible | Le résultat du clic s'affiche en petite ligne grise sous les boutons, au fond de la carte : en démo, « Mode démonstration : aucune autorisation n'est envoyée. ». Les vraies erreurs (« Ta session a expiré… », « Kairo ne peut pas enregistrer ta réponse… ») tombent au même endroit, hors de vue en 390. Après un accord ou un refus réussi, on repart tout de suite vers l'assistant, sans écran « C'est fait » côté Kairo. | S |
| 4 | ChatGPT : consentement *(non capturé)* | Connecteur MCP | `chatgpt.com (mode développeur) → /oauth/consent` | Horrible | Non capturé : aucun compte ChatGPT de test. D'après lib/oauth-consent.ts, RECOGNIZED_REDIRECTS ne reconnaît que les adresses de retour de Claude. ChatGPT tombe donc toujours sur le même écran, avec « Application non vérifiée », « Site déclaré » et son adresse chatgpt.com/connector/oauth/… en clair. Pour la personne, c'est pire que pour Claude. | S |
| 5 | Accueil de mcp.kairocareer.app *(prod)* | Connecteur MCP | `https://mcp.kairocareer.app/` | Horrible | C'est ce que voit quiconque ouvre l'adresse du serveur : une ligne de HTML brut en police système (pas Outfit), le seul glyphe du logo, aucun titre et aucune marge. En 390, le texte touche le bord gauche. | S |
| 6 | Claude › ajouter le connecteur *(non capturé)* | Connecteur MCP | `claude.ai › Réglages › Connecteurs › Ajouter un connecteur personnalisé` | À reprendre | Non capturé : c'est un écran de Claude, et le compte de Ben n'a pas été touché. D'après le code, le nom affiché est celui que la personne tape, et rien n'impose « Kairo ». Tant que Kairo n'est pas dans l'annuaire, Claude ajoute son avertissement pour les connecteurs personnalisés qu'Anthropic n'a pas relus. Le titre « Kairo », les icônes PNG/SVG et la description « Ta recherche de stage ou d'emploi dans Kairo : … » viennent de serverInfo. | M |
| 7 | Connexion depuis Claude (sans session) *(prod)* | Connecteur MCP | `https://app.kairocareer.app/oauth/consent?authorization_id=3f6c1e2a-9b7d-4c1e-8a2f-5d4b3c2a1f00` | À reprendre | C'est l'écran étalon, mais il ne dit pas un mot de Claude : « Entrer dans Kairo », « Étape 1 sur 4 · Connexion », hero « Le bon stage, au bon moment ». Une personne venue brancher un connecteur croit qu'on l'envoie s'inscrire. | S |
| 8 | Demande d'accès incomplète | Connecteur MCP | `/oauth/consent` | À reprendre | Le message est clair et sans jargon. Mais c'est une petite carte perdue au milieu du noir, avec le pied légal tassé à l'intérieur, et une seule sortie (« Retour à Kairo ») qui ne ramène pas vers l'assistant. | S |
| 9 | Demande introuvable · abonnement requis *(non capturé)* | Connecteur MCP | `/oauth/consent (demande expirée, ou accès déjà donné sans abonnement)` | À reprendre | Non capturé : il faut une vraie demande Supabase. Ces deux cas utilisent le même composant Problem que « incomplète » : titre « Demande d'accès introuvable » ou « Abonnement requis », un message et un lien. Ils ont donc les mêmes défauts de mise en page. | S |
| 10 | Fiche du serveur (server-card, PRM) *(non capturé)* *(prod)* | Connecteur MCP | `/.well-known/mcp/server-card.json · /.well-known/oauth-protected-resource/mcp` | À reprendre | Ce JSON n'est pas un écran, mais c'est le texte que lisent les annuaires et les clients. La description finit par « OAuth 2.1, abonnement Kairo requis. », du jargon. resource_documentation pointe vers app.kairocareer.app/mcp, qui redirige en 308, au lieu de kairocareer.app/mcp. Un GET sur /mcp répond 405, sans page. | S |
| 11 | Réglages › Applications connectées | Connecteur MCP | `/reglages#applications` | À reprendre | La section est propre et cohérente avec Réglages. Deux défauts : la description dit « par le serveur MCP de Kairo », et l'application autorisée porte un « C » dans une pastille grise au lieu du logo de Claude. | S |
| 12 | Confirmer la connexion (lien e-mail) | Entrée | `/auth/confirm?token_hash=a1b2c3d4e5f6a7b8c9d0e1f2&type=email` | À reprendre | C'est la dernière étape de la connexion par lien, mais dans l'ancienne grammaire : une petite carte centrée sur fond noir, un texte gris de 12 px, et rien du panneau de l'entrée qu'on vient de quitter. | S |
| 13 | Bienvenue 1/7 : ton CV | Entrée | `/bienvenue?step=cv` | À reprendre | Bon écran en soi, mais le compteur repart à « Étape 1 sur 7 » alors que /login et /abonnement disaient « Étape 1 sur 4 » puis « Étape 2 sur 4 ». Le panneau « Ton profil » n'a que des tirets, et à 1440 la moitié basse est vide. | S |
| 14 | Bienvenue 5/7 : où | Entrée | `/bienvenue?step=ou` | À reprendre | Deux <select> natifs « Choisir un pays… », chacun à côté d'un bouton « Ajouter » grisé. C'est le seul écran de l'accueil qui montre les contrôles par défaut du navigateur. | S |
| 15 | Bienvenue : fin (profil incomplet) | Entrée | `/bienvenue?step=fin` | À reprendre | Une phrase et un bouton fantôme, et les trois quarts de l'écran restent vides. Le bouton principal « Ouvrir Kairo » est seul tout en bas, loin du texte. | S |
| 16 | Désinscription du résumé du jour | Entrée | `/desinscription?t=exemple` | À reprendre | Clair et sûr : il faut cliquer, rien ne se passe sur un simple GET. Mais c'est une petite carte isolée en texte de 12 px, pas au niveau de l'entrée. | S |
| 17 | Désinscription : c'est fait | Entrée | `/desinscription?etat=fait` | À reprendre | Même carte isolée. Pas de bouton principal, seulement un lien gris souligné « Ouvrir Réglages ». | S |
| 18 | Désinscription : lien expiré | Entrée | `/desinscription?etat=expire` | À reprendre | Même carte isolée ; on ne propose que « Ouvrir Réglages ». | S |
| 19 | Désinscription : lien invalide | Entrée | `/desinscription?etat=invalide` | À reprendre | Même carte isolée ; « Ce lien ne marche pas » sans autre issue que Réglages. | S |
| 20 | Page introuvable (app) | Entrée | `/nimporte-quoi` | À reprendre | Un bloc minuscule au milieu d'un écran vide, avec « 404 » en 11 px gris. Il propose « Ouvrir l'Inbox » même à un visiteur déconnecté. La 404 de la landing est bien plus soignée. | S |
| 21 | Conditions générales de vente | Entrée | `/fr/legal/cgv` | À reprendre | La mise en page est bonne, mais la page dit « SIRET en cours d'attribution » alors que les factures portent déjà le SIRET 130 707 144 00015 (immatriculation du 02/12). | S |
| 22 | Mentions légales | Entrée | `/fr/legal/mentions` | À reprendre | « SIRET : en cours d'attribution » est périmé (voir les factures). En démo, l'adresse du site s'affiche « http://localhost:3000 » ; en prod c'est bien app.kairocareer.app (vérifié). | S |
| 23 | Support (FR) | Entrée | `/fr/legal/support` | À reprendre | La page française est en anglais (« Kairo is a career CRM… », « Connect. Add the Kairo app… »), avec un seul paragraphe « En français » en bas. C'est aussi le cas en prod (vérifié). | S |
| 24 | Entreprises | App | `/entreprises` | À reprendre | À 1440 le tableau tient, mais chaque cellule entreprise répète les alias (« Amazon · Amazon Web Services (AWS) · AWS »). En 390, le tableau est coupé à droite : le poste est tronqué et les colonnes Envoyée, Étape et Issue sont hors champ. | M |
| 25 | Menu du compte | App | `/` | À reprendre | Le rôle interne « OWNER » s'affiche en capitales sous l'adresse. En démo, le nom affiché est l'intitulé de recherche (« M2 Computer Science ») et non un nom de personne. | S |
| 26 | Courrier | App | `/courrier` | À reprendre | Le bloc « Adresse de suivi » montre 32 caractères hexadécimaux en mono, puis un « Code de confirmation Gmail », puis trois paragraphes gris de 11 px sous la colonne de droite. L'information est la bonne, mais servie brute. | S |
| 27 | Courrier : échec de connexion Gmail | App | `/courrier?gmail=error` | À reprendre | « La connexion a échoué : réessaie. Rien n'a été gardé. » s'affiche dans un encadré gris neutre, sans la teinte d'erreur, alors que le succès, lui, est en vert. | S |
| 28 | Toutes les questions : aucun résultat | App | `/entrainement/questions?q=zzzzqq` | À reprendre | « Aucune question ne correspond à ces filtres. », sans bouton pour les effacer, alors qu'Entreprises propose « Effacer le filtre ». | S |
| 29 | Réseau › Chemins | App | `/reseau/chemins?entreprise=Mistral&offre=op-001` | À reprendre | Dans l'état vide, un <select> natif « Choisir une organisation… » et un bouton « Lier « Mistral » » grisé, presque illisible. | S |
| 30 | Erreur d'une page | App | `/zz-inventaire/erreur` | À reprendre | Texte périmé : « relance un scan depuis la barre du haut », alors qu'il n'y a plus de barre du haut depuis la sidebar. Le reste du bloc est correct. | S |
| 31 | Retour dans Claude *(non capturé)* | Connecteur MCP | `→ claude.ai/api/mcp/auth_callback` | OK | Non capturé : il aurait fallu autoriser un nouvel accès au compte de Ben. Kairo renvoie tout de suite vers Claude (location.assign), et Claude affiche le connecteur comme connecté. Il n'y a rien à juger côté Kairo. | — |
| 32 | Page publique /fr/mcp *(prod)* | Connecteur MCP | `https://kairocareer.app/fr/mcp` | OK | Au niveau de la landing : même DA vert + Overused, et l'adresse du serveur avec un bouton « Copier » en tête. La partie technique (OAuth, /.well-known…) est tout en bas, pour qui configure à la main, et c'est sa place. La capture est statique : les animations au défilement ne se jouent pas, d'où les grands aplats vides. | — |
| 33 | Page publique /mcp (EN) *(prod)* | Connecteur MCP | `https://kairocareer.app/mcp` | OK | Version anglaise de la précédente, mêmes remarques. | — |
| 34 | Connexion (étalon) | Entrée | `/login` | OK | L'étalon : hero sombre, panneau Aujourd'hui, Outfit, accent pervenche. En démo, la ligne « La connexion avec Google n'est pas disponible pour l'instant » vient de l'environnement (pas de Google en local). | — |
| 35 | Connexion : saisie du code | Entrée | `/login?error=used` | OK | Code à 6 chiffres sous l'adresse ; l'erreur rouge dit pourquoi le lien a sauté (l'antivirus de la messagerie). | — |
| 36 | Connexion : service indisponible | Entrée | `/login?error=network` | OK | Erreur dans le ton de l'app : « Ta session est conservée ». | — |
| 37 | Connexion : compte supprimé | Entrée | `/login?compte=supprime` | OK | Confirmation en vert, sans jargon. | — |
| 38 | Connexion de relecture | Entrée | `/login/relecture` | OK | Mot de passe réservé aux comptes de démonstration remis aux relecteurs d'annuaire. Même mise en page que l'étalon. | — |
| 39 | Abonnement (étalon) | Entrée | `/abonnement` | OK | Étalon : choix mensuel ou annuel, prix toutes taxes, liens légaux, compte affiché. | — |
| 40 | Abonnement : « Passe à Kairo Pro » | Entrée | `/abonnement?etat=ouvert` | OK | Même mise en page, avec « Retour à Kairo ». | — |
| 41 | Abonnement : paiement refusé | Entrée | `/abonnement?etat=impaye` | OK | Une action, et la promesse que les données sont conservées. | — |
| 42 | Abonnement : terminé | Entrée | `/abonnement?etat=fini` | OK | « Ton abonnement a pris fin », réabonnement direct. | — |
| 43 | Abonnement : paiement annulé | Entrée | `/abonnement?etat=annule` | OK | Bandeau vert « Paiement annulé : rien n'a été prélevé ». | — |
| 44 | Abonnement : paiement fermé | Entrée | `/abonnement?etat=ferme` | OK | Bandeau rouge et bouton grisé, sans ambiguïté. | — |
| 45 | Abonnement : accès suspendu | Entrée | `/abonnement?etat=suspendu` | OK | Contact et export proposés, rien d'autre. | — |
| 46 | Abonnement : Kairo Pro actif | Entrée | `/abonnement?etat=paye` | OK | Prochain prélèvement et reçu envoyé, bouton « Ouvrir Kairo ». | — |
| 47 | Bienvenue 2/7 : parcours | Entrée | `/bienvenue?step=parcours` | OK | Puces de choix nettes. Un détail : « Une autre langue » est un lien nu, sans allure de bouton. | — |
| 48 | Bienvenue 3/7 : ce que tu cherches | Entrée | `/bienvenue?step=cherche` | OK | Choix multiples clairs, exemple de phrase en placeholder. | — |
| 49 | Bienvenue 4/7 : quand | Entrée | `/bienvenue?step=quand` | OK | Mois et durées en puces, choix par défaut cochés. | — |
| 50 | Bienvenue 6/7 : entreprises | Entrée | `/bienvenue?step=entreprises` | OK | Catégories en onglets, entreprises en grille avec initiales. | — |
| 51 | Bienvenue 7/7 : connexions | Entrée | `/bienvenue?step=connecter` | OK | Gmail et Claude expliqués en une ligne chacun, état « Connecté » en vert. | — |
| 52 | Bienvenue : retour de paiement | Entrée | `/bienvenue?step=cv&abonnement=actif` | OK | « Ton abonnement Kairo Pro est actif » en vert au-dessus de l'étape 1. | — |
| 53 | Capture rapide (partage) | Entrée | `/capture/rapide` | OK | Barre minimale, champ actif dès l'arrivée, aide en une ligne. | — |
| 54 | Conditions d'utilisation | Entrée | `/fr/legal/cgu` | OK | Texte long lisible dans un panneau sombre, lien vers la version anglaise. | — |
| 55 | Confidentialité | Entrée | `/fr/legal/confidentialite` | OK | Les noms des prestataires (Vercel, Supabase, Railway) sont attendus dans une politique de confidentialité. | — |
| 56 | Cookies | Entrée | `/fr/legal/cookies` | OK | Les noms de cookies (sb-…-auth-token) sont obligatoires ici. | — |
| 57 | Terms of use (EN) | Entrée | `/legal/cgu` | OK | Version anglaise propre. | — |
| 58 | Support (EN) | Entrée | `/legal/support` | OK | L'adresse du serveur MCP s'affiche en clair, ce qui est normal pour un guide d'installation. | — |
| 59 | Aujourd'hui | App | `/` | OK | Dense et lisible : notes en pastilles, échéances datées, trois blocs clairs. | — |
| 60 | Palette ⌘K | App | `/` | OK | Fond assombri, actions formulées en verbes. | — |
| 61 | Modale « Un souci, une idée ? » | App | `/` | OK | Sobre, et elle dit ce qui est joint (page, compte, navigateur). | — |
| 62 | Inbox | App | `/inbox` | OK | Bonne densité. Un détail : les étiquettes en capitales (« ATTENDRE JUSQU'AU 12/12 », « COMPTE REQUIS (WORKDAY) ») détonnent dans une interface qui écrit en casse normale. | — |
| 63 | Inbox › fiche d'une offre | App | `/inbox` | OK | Panneau clair, colonne « Pourquoi ce score » à part. | — |
| 64 | Fiche d'une offre | App | `/offres/op-001` | OK | Hiérarchie nette, exigences sourcées. | — |
| 65 | Offre introuvable | App | `/offres/op-999` | OK | Message clair, deux sorties. | — |
| 66 | Pipeline | App | `/pipeline` | OK | Entonnoir lisible. En 390, le sélecteur Stages/Jobs/Programmes flotte au-dessus de la dernière ligne. | — |
| 67 | Entreprises filtrées sur une firme | App | `/entreprises?entreprise=Mistral` | OK | État vide expliqué, lien pour tout revoir. | — |
| 68 | Entreprises : aucun résultat | App | `/entreprises?q=zzzzqq` | OK | État vide expliqué, avec « Effacer le filtre ». | — |
| 69 | Labos | App | `/labos` | OK | Programmes d'été lisibles, éligibilité sourcée. | — |
| 70 | Courrier : Gmail connecté | App | `/courrier?gmail=connected` | OK | Confirmation verte, explicite. | — |
| 71 | Échéances | App | `/echeances` | OK | Liste datée, types distingués, actions en haut. | — |
| 72 | Mes compétences | App | `/competences` | OK | Propre. React signale un écart d'hydratation dans la console en dev : invisible pour la personne, mais à regarder. | — |
| 73 | Mes compétences › une compétence | App | `/competences/python` | OK | Fiche claire, sections repliables. | — |
| 74 | Mon CV | App | `/cv` | OK | « Démonstration : un CV fictif, rien n'est enregistré. » : c'est le mode démo, pas un bug. | — |
| 75 | Mon CV › version imprimable | App | `/cv/imprimer` | OK | Document lisible ; « carnet-sim.dev » est une donnée de démo. | — |
| 76 | Mon CV › le jury | App | `/cv/jury` | OK | La feuille blanche est voulue : c'est l'aperçu du PDF. | — |
| 77 | Mon CV adapté à une offre | App | `/cv/offre/op-001` | OK | Même grammaire que le jury. | — |
| 78 | Mon CV › préparer l'entretien | App | `/cv/entretien/app-op-001` | OK | Deux colonnes claires. | — |
| 79 | Entraînement › Où j'en suis | App | `/entrainement` | OK | Tableaux sobres, mode d'emploi en tête. | — |
| 80 | Entraînement › Entretien technique | App | `/entrainement/technique` | OK | Filtres à gauche, questions groupées par compétence. | — |
| 81 | Préparation | App | `/entrainement/preparation` | OK | Liste des firmes par catégorie, sources comptées. | — |
| 82 | Préparation › une firme | App | `/entrainement/preparation/jane-street` | OK | Processus tour par tour, « Vérifié · source officielle ». | — |
| 83 | Préparation › une catégorie | App | `/entrainement/preparation/categorie/market-makers` | OK | Synthèse commune puis firme par firme. | — |
| 84 | Préparation › exercice | App | `/entrainement/preparation/exercices/rolling-vwap` | OK | Éditeur et consigne côte à côte, attente de Python annoncée. | — |
| 85 | Préparation › variante | App | `/entrainement/preparation/variantes/7d1f2a10-0000-4000-8000-0000000000f1` | OK | Même grammaire que l'exercice. | — |
| 86 | Toutes les questions | App | `/entrainement/questions` | OK | Liste dense, filtres à gauche. | — |
| 87 | Une question | App | `/entrainement/questions/7d1f2a10-0000-4000-8000-0000000000f1` | OK | Réponse, points à retravailler et suivi bien séparés. | — |
| 88 | Séance | App | `/entrainement/serie` | OK | Une question à la fois, raccourcis visibles. | — |
| 89 | Entretiens | App | `/entretiens` | OK | Liste datée, filtres en onglets. | — |
| 90 | Un entretien | App | `/entretiens/7d1f2a10-0000-4000-8000-000000000001` | OK | Exercices et métadonnées bien répartis. | — |
| 91 | Entretien avec transcription | App | `/entretiens/7d1f2a10-0000-4000-8000-000000000004` | OK | Questions extraites, compte rendu à droite. | — |
| 92 | Entretien › exercice | App | `/entretiens/7d1f2a10-0000-4000-8000-000000000001/entrainement/7d1f2a10-0000-4000-8000-0000000000e1` | OK | Même grammaire que la Préparation. | — |
| 93 | Leviers | App | `/leviers` | OK | Groupes « En cours / Pas commencés », échéances colorées. | — |
| 94 | Leviers › Veille compétences | App | `/leviers/veille` | OK | Barres sobres, fiche cible claire. | — |
| 95 | Leviers › Vues en vrai | App | `/leviers/vues-en-vrai` | OK | Questions sourcées, liens vers la source. | — |
| 96 | Réglages | App | `/reglages` | OK | Formulaires propres, enregistrement automatique annoncé. | — |
| 97 | Réseau | App | `/reseau` | OK | Liste dense, filtres en puces, rappels visibles. | — |
| 98 | Capture | App | `/capture` | OK | Champ au focus, dernières captures à droite. | — |
| 99 | Chargement | App | `/zz-inventaire/chargement` | OK | Squelette discret aux bonnes proportions. | — |
| 100 | Admin › Vue d'ensemble *(banc admin 15/12)* | App | `/admin` | OK | Capture du banc admin du 15/12 (en démo, l'admin répond 404). Dense, ton clair, priorités en tête. | — |
| 101 | Admin › Comptes *(banc admin 15/12)* | App | `/admin/comptes` | OK | Tableau lisible, signaux en couleur. | — |
| 102 | Admin › Fiche d'un compte *(banc admin 15/12)* | App | `/admin/comptes/<id>` | OK | Chiffres puis chronologie, actions groupées. | — |
| 103 | Admin › Argent *(banc admin 15/12)* | App | `/admin/argent` | OK | Chiffres et graphe sobres. | — |
| 104 | Admin › IA *(banc admin 15/12)* | App | `/admin/ia` | OK | Coûts par usage et par compte, plafonds visibles. | — |
| 105 | Admin › Journal *(banc admin 15/12)* | App | `/admin/journal` | OK | État vide expliqué. | — |
| 106 | Admin › Santé *(banc admin 15/12)* | App | `/admin/sante` | OK | Tâches, interrupteurs et travaux en un écran. | — |
| 107 | Admin › Support *(banc admin 15/12)* | App | `/admin/support` | OK | Messages, recherche, suppressions et suspensions. | — |
| 108 | Admin › palette d'actions *(banc admin 15/12)* | App | `/admin (⌘K)` | OK | Même palette que l'app. | — |
| 109 | Admin › menu du compte *(banc admin 15/12)* | App | `/admin (pastille)` | OK | Cohérent avec l'app. | — |
| 110 | Admin › erreur de lecture *(banc admin 14-15/12)* | App | `/admin/journal (erreur)` | OK | Capture prise avant la sidebar : la mise en page a changé depuis, mais le message reste. Il est clair et rassure. | — |
| 111 | Admin › chargement *(banc admin 14-15/12)* | App | `/admin/journal (chargement)` | OK | Capture prise avant la sidebar ; le squelette est discret. | — |
| 112 | Code de connexion | E-mails | `Supabase › magic link` | OK | Code en gros, bouton, durée de validité, « Tu n'as rien demandé ? ». | — |
| 113 | Code de création de compte | E-mails | `Supabase › confirmation` | OK | Même gabarit que la connexion. | — |
| 114 | Invitation | E-mails | `Supabase › invite` | OK | Court, une action. | — |
| 115 | Reçu Kairo Pro | E-mails | `Stripe › première souscription` | OK | Reçu complet : formule, prix, conditions, rétractation. | — |
| 116 | Bienvenue dans Kairo | E-mails | `après paiement` | OK | Dit quoi faire ensuite. | — |
| 117 | Paiement reçu (facture) | E-mails | `Stripe › renouvellement` | OK | Tableau propre, mention TVA, SIRET réel. | — |
| 118 | Paiement refusé | E-mails | `Stripe › échec` | OK | Rassurant, une action. | — |
| 119 | Résiliation programmée | E-mails | `Stripe › annulation` | OK | Date, ce qui est gardé, reprise en un clic. | — |
| 120 | Abonnement terminé | E-mails | `Stripe › fin` | OK | Ce qui reste, comment revenir. | — |
| 121 | Compte supprimé | E-mails | `suppression du compte` | OK | Le contenu est clair. Il signe avec support@kairocareer.app, alors que les pages légales et l'abonnement donnent ben@kairocareer.app (voir les incohérences). | — |
| 122 | Résumé du jour | E-mails | `cron kairo-digest` | OK | Notes en pastilles, échéances en ambre, un bouton. | — |
| 123 | Gmail n'est plus connecté | E-mails | `Courrier › jeton expiré` | OK | Cause, conséquence, action. | — |
| 124 | Ops : passe du matin échouée | E-mails | `propriétaire seul` | OK | Réservé au propriétaire : « notation (llm_job) » et « 429 Too Many Requests » y sont assumés. | — |
| 125 | Ops : sentinelle en panne | E-mails | `propriétaire seul` | OK | Réservé au propriétaire ; étape et délai explicites. | — |
| 126 | Ops : sauvegarde échouée | E-mails | `propriétaire seul` | OK | Réservé au propriétaire ; il cite docs/BACKUP.md, et c'est voulu. | — |
| 127 | Landing FR *(prod)* | Landing | `https://kairocareer.app/fr` | OK | Revue rapide : soignée, avec une DA propre à la landing (vert + Overused). Voir l'incohérence avec l'app. | — |
| 128 | Landing EN *(prod)* | Landing | `https://kairocareer.app/` | OK | Version anglaise, mêmes remarques. | — |
| 129 | Landing 404 *(prod)* | Landing | `https://kairocareer.app/nimporte-quoi` | OK | Soignée : la bille, le titre et le retour. Elle est même au-dessus de la 404 de l'app. | — |

## Le parcours du connecteur MCP, de bout en bout

1. **kairocareer.app/mcp** (OK). La page est au niveau de la landing, avec l'adresse `https://mcp.kairocareer.app/mcp` et un bouton « Copier » dès l'arrivée.
2. **Claude › Ajouter un connecteur personnalisé** (non capturé, À reprendre). La personne tape un nom libre et colle l'adresse, puis Claude affiche son avertissement des connecteurs qu'il n'a pas relus. Seule l'inscription à l'annuaire de Claude le fera disparaître. Le titre « Kairo », les icônes et la description viennent de `serverInfo` (`mcp/src/bootstrap.ts`). Leur texte est propre.
3. **Claude ouvre `https://mcp.kairocareer.app/mcp`**, reçoit un 401, puis lit `/.well-known/oauth-protected-resource/mcp`. On y trouve `resource_name` « Kairo », Supabase comme serveur d'autorisation et un lien de doc qui passe par une redirection 308 (À reprendre).
4. **L'autorisation Supabase renvoie vers `app.kairocareer.app/oauth/consent?authorization_id=…`**.
   - **Sans session** : le middleware redirige vers `/login` et pose le cookie `kairo_oauth_return`. L'écran étalon s'affiche, mais il ne dit pas un mot de Claude : « Entrer dans Kairo », « Étape 1 sur 4 » (À reprendre).
   - **Avec session et abonnement** : l'écran de consentement s'affiche (**Horrible**). Le détail est dans le tableau ci-dessus.
   - **Avec session, sans abonnement** : même écran, et le blocage n'est annoncé qu'en bas (**Horrible**).
   - **Erreurs** : « Demande d'accès incomplète » (capturé), « introuvable » et « Abonnement requis » (même composant, non capturés). Ce sont des cartes isolées (À reprendre).
5. **Clic sur « Autoriser » ou « Refuser »**. `location.assign` renvoie vers `https://claude.ai/api/mcp/auth_callback`, et Kairo n'affiche aucune confirmation. Une erreur s'affiche en petite ligne grise sous les boutons (**Horrible**).
6. **Retour dans Claude** (non capturé). Le connecteur apparaît comme connecté, et il est gérable ensuite dans **Réglages › Connexions › Applications connectées** (À reprendre : « serveur MCP », pastille « C »).
7. **ChatGPT** (non capturé). Le parcours est le même, mais son adresse de retour n'est pas dans `RECOGNIZED_REDIRECTS`. Il est donc toujours affiché « Application non vérifiée » avec son adresse brute (**Horrible**).
8. **Qui ouvre `https://mcp.kairocareer.app/`** tombe sur une ligne de HTML brut en police système (**Horrible**).

Ce que Ben a vu comme « horrible », c'est l'étape 4, puis l'étape 5. Le fond est juste : la liste de ce que l'assistant peut ou ne peut pas faire, et l'adresse de retour affichée par sécurité. La forme ne l'est pas : une carte étroite, un mur de texte, du jargon technique et aucune parenté avec l'entrée.

## Incohérences de style et de contenu (transverses)

- **Deux identités.** La landing et la page /mcp sont en vert avec la police Overused. L'app et l'entrée sont en noir bleuté, avec Outfit et l'accent pervenche. Le clic « Créer mon compte » change donc toute l'identité. L'accueil de `mcp.kairocareer.app` ne suit ni l'une ni l'autre (police système).
- **Trois grammaires d'entrée.** Il y a le hero de l'étalon (`/login`, `/abonnement`), le plein écran sans panneau (`/bienvenue`) et la petite carte isolée (consentement, `/auth/confirm`, `/desinscription`, problèmes OAuth). Cette dernière grammaire est celle qui fait « ancien ».
- **Compteur d'étapes.** On voit « Étape 1 sur 4 » (connexion), puis « Étape 2 sur 4 » (abonnement), puis « Étape 1 sur 7 » (bienvenue). Il n'y a jamais d'étape 3 ni d'étape 4 sur 4.
- **Adresse de contact.** Les pages légales et l'abonnement suspendu donnent `ben@kairocareer.app`, les e-mails donnent `support@kairocareer.app`.
- **SIRET.** Les CGV et les mentions disent « en cours d'attribution », alors que la facture porte `130 707 144 00015`.
- **Langue.** Le corps de `/fr/legal/support` est en anglais, ce qui est vérifié aussi en prod.
- **Logo des e-mails.** Le wordmark est en pervenche, alors qu'il est blanc partout ailleurs. C'est voulu ou non, à trancher.
- **Capitales.** Quelques étiquettes en capitales (« ATTENDRE JUSQU'AU 12/12 », « COMPTE REQUIS (WORKDAY) », « EXCLUT DES OFFRES », « OWNER ») dans une interface qui écrit en casse normale.
- **Contrôles natifs.** Des `<select>` natifs sur `/bienvenue?step=ou` et `/reseau/chemins` (état vide) : partout ailleurs, les contrôles sont dessinés.
- **Couleur des retours.** Dans Courrier, l'erreur de connexion Gmail est dans un encadré gris neutre, alors que le succès est en vert.

## Jargon, identifiants et infos de debug visibles

Un relevé automatique a parcouru le texte visible de chaque capture (`innerText`). Il cherchait des uuid, des ids de démo `op-NNN`, `undefined`, `NaN`, `null`, des termes techniques, MCP, OAuth et les URL. Aucun uuid, aucun id `op-…` ni aucun `undefined` n'est visible sur un écran de l'app ; la seule chaîne technique brute est l'adresse de suivi de Courrier (ci-dessous). Le seul « NaN » vient du contenu d'un exercice (« Une table vide rend NaN »).

| Où | Quoi | Gravité |
|---|---|---|
| `/oauth/consent` | « serveur MCP », « Site déclaré », « Retour vers localhost », adresse de rappel `http://localhost:53682/callback` en clair | à corriger (vu par chaque personne qui branche Claude) |
| ChatGPT → `/oauth/consent` | adresse `chatgpt.com/connector/oauth/…` en clair, « non vérifiée » | à corriger |
| Réglages › Applications connectées | « par le serveur MCP de Kairo » | léger |
| Courrier › Adresse de suivi | 32 caractères hexadécimaux en mono, « Code de confirmation Gmail » | à reprendre |
| Menu du compte | rôle « OWNER » | léger (propriétaire seul) |
| server-card.json | « OAuth 2.1 » dans la description | léger (lu par les annuaires) |
| `/fr/legal/support`, `/legal/support` | adresse `https://mcp.kairocareer.app/mcp` | normal (guide d'installation) |
| Pages légales | Vercel, Supabase, Railway, noms de cookies | normal (obligation légale) |
| E-mails ops | `llm_job`, `429 Too Many Requests`, `docs/BACKUP.md` | normal (propriétaire seul) |

**Artefacts du mode démo, à ne pas corriger :**
- `http://localhost:3000` dans les mentions (en prod, `https://app.kairocareer.app`, vérifié) ;
- « La connexion avec Google n'est pas disponible pour l'instant » ;
- `demo@kairo.local` ;
- `carnet-sim.dev` ;
- « Démonstration : un CV fictif » ;
- « Mode démonstration : aucune autorisation n'est envoyée ».

## Accessibilité (revue rapide, à l'œil et au DOM)

- **Consentement.** En 390, les boutons d'action sont sous la ligne de flottaison (vers 1 170 px sur 844), après toute la liste. Le corps est petit et gris, et le badge « non vérifiée » ne repose que sur la couleur et un mot.
- **Cartes isolées** (désinscription, `/auth/confirm`, problèmes OAuth). Le texte d'aide est petit et gris, et les liens du pied légal sont des cibles tactiles bien plus basses que les 44 px recommandés (estimé sur capture).
- **Entreprises en 390.** Le tableau déborde dans son conteneur : la page ne défile pas en horizontal, mais les colonnes sont hors champ.
- **Ce qui va bien.** Aucun débordement horizontal de page sur les écrans capturés (mesuré : `scrollWidth` = largeur de la fenêtre). Le fond est sombre partout : aucun fond blanc par défaut, à part la feuille du CV, voulue. Outfit est chargée sur tous les écrans de l'app et de l'entrée (mesuré via la `font-family` calculée). Les retours d'erreur sont rédigés (ce qui s'est passé et quoi faire), presque partout.
- **Non mesuré.** Les contrastes exacts au pixel, l'ordre de tabulation et le lecteur d'écran, faute de temps dans ce passage : à faire au moment de la refonte du consentement.

## Non capturé (et pourquoi)

| Écran | Pourquoi | Décrit d'après |
|---|---|---|
| Ajout du connecteur dans Claude | C'est un écran de Claude. Sans autorisation de Ben, il était exclu de piloter son navigateur (règle « ne jamais déranger Ben ») | `mcp/src/bootstrap.ts`, `mcp/docs/clients.md` |
| Retour dans Claude après « Autoriser » | Ce serait autoriser un nouvel accès au compte de Ben | `app/src/app/oauth/consent/actions.ts`, `consent-actions.tsx` |
| ChatGPT (mode développeur) | Pas de compte de test, et une inscription DCR en prod serait une écriture en prod | `lib/oauth-consent.ts` (`RECOGNIZED_REDIRECTS`) |
| « Demande introuvable », « Abonnement requis » | Il faut une vraie demande Supabase | `app/src/app/oauth/consent/page.tsx` (`Problem`) |
| server-card, PRM | Ce sont des fichiers JSON, pas des écrans | lus en prod (`curl`, lecture seule) |
| Admin (12 écrans) | L'admin répond 404 en démo : ce sont les captures du banc admin du 15/12 (`docs/plans/admin-v3-*`) | — |
| `admin/error.tsx`, `abonnement/carte`, `lecture/[nom]`, `auth/verify`, `auth/callback` | Il s'agit de redirections ou de JSON, sans écran propre | code |

## Méthode

- **Mode démo local.** `DEV_SKIP_AUTH=true` sans `NEXT_PUBLIC_SUPABASE_URL`, `next dev` sur le port 3041, données de `lib/mock-data.ts`.
- **Navigateur.** Chromium en headless (Playwright 1.65), aux formats 1440×900 et 390×844 (iPhone, tactile), en thème sombre et en `fr-FR`. La page est capturée sur toute sa hauteur de défilement, plafonnée à 3 200 ou 3 600 px.
- **États.** Les états propres à la démo passent par les paramètres déjà prévus par le code (`?etat=`, `?error=`, `?gmail=`). Deux pages temporaires ont servi à figer l'erreur et le chargement ; elles ont été supprimées ensuite, et le dépôt est propre.
- **Prod, en lecture seule.** La landing, `/mcp`, l'accueil du serveur MCP, la redirection OAuth sans session et les fichiers `.well-known` ont été lus en prod, sans aucune autorisation donnée et sans inscription DCR.
- **E-mails.** Les 15 gabarits d'`emails/` ont été remplis de valeurs d'exemple, puis capturés à 680 et à 390 px de large.
- **Relecture.** Chaque écran a été revu en planche-contact, puis en détail pour les cas douteux. Le texte visible a été passé au relevé automatique décrit plus haut. Skills : design-critique, accessibility-review, ux-copy, impeccable.
