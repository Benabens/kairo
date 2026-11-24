"""E-mails SORTANTS de Kairo écrits par le scraper, sur le gabarit commun « Nuit » (`emails/`).

- `render` : les gabarits générés par `emails/` (`templates/`) et leur remplissage ;
- `facts` : la phrase lisible d'une offre, tirée des faits (jamais la raison brute, jamais d'IA) ;
- `digest` : le résumé du jour (`alerts.py`) ;
- `ops` : les e-mails techniques au propriétaire (échec d'une passe, veille des modèles)
  et « Reconnecte Gmail » ;
- `unsubscribe` : le lien signé « Ne plus recevoir » (vérifié par l'app, `lib/unsubscribe.ts`).

Le courrier ENTRANT (Gmail, adresse de suivi) vit dans `mail/`.
"""
