# Correctif Sentinelle du 15/11/2026

## Causes et correctifs

- **Landing** : la landing sert désormais l'anglais par défaut, tandis que l'étape ne cherchait que « Créer mon compte » et « Connexion ». Les sélecteurs acceptent maintenant les libellés FR et EN (`Create an account`, `Get started`, `Log in`) tout en continuant à vérifier la destination `/login`. C'est plus robuste qu'imposer une langue à une landing qui peut choisir sa locale.
- **Checkout** : le motif exigeait la présentation française `79,00 €`, alors que Stripe localise son interface et peut afficher `€79.00`. Le contrôle accepte virgule ou point et symbole avant ou après, mais exige toujours exactement 9 ou 79 euros, une session `cs_live_`, et s'arrête avant toute saisie ou paiement.
- **Wishlist** : ce n'est pas un bug de l'app. L'app appelle `saveApplication` par une Server Action Next.js ; la RPC `application_save` part donc du serveur et n'est pas observable par `page.waitForResponse`. La Sentinelle constate maintenant la création puis la suppression via la Data API, avec le jeton du compte abonné et sa RLS, avant de confirmer le retour exact du bouton.

## Preuves et validation

- Tests ajoutés pour les trois libellés d'inscription, les deux libellés de connexion et les quatre formes de prix Stripe ; `typecheck`, Biome et les 40 tests passent.
- Essai prod local sans secret, `SENTINELLE_DRY=1` sur `landing,google,callback` : les liens anglais ont été trouvés et validés ; le passage a seulement signalé une landing lente (10,3 s, seuil 4 s). Checkout et Wishlist n'ont pas été rejoués localement, faute des sessions dédiées ; aucun secret n'a été cherché ou saisi.
