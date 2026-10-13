# Suivi des erreurs et journaux

## Choix : Sentry gratuit, côté serveur seulement

| | Observabilité Vercel | Sentry (offre gratuite) |
|---|---|---|
| Conservation | journaux d'exécution effacés au bout d'une heure sur l'offre Hobby | 30 jours |
| Alerte quand ça casse | non | e-mail à la première occurrence |
| Regroupement, pile d'appels | non | oui |
| Volume | — | 5 000 erreurs par mois |

Vercel seul ne permet pas de savoir qu'un inconnu a eu une page d'erreur hier soir. Sentry, région **UE (Francfort)**, est donc retenu, avec trois limites voulues :

- **Le navigateur ne charge pas Sentry.** Aucun script tiers côté visiteur, CSP inchangée, pas de poids en plus (vérifié : aucun fichier client ne contient le SDK). Une erreur d'écran est postée à `/api/client-error`, qui la relaie depuis le serveur.
- **Erreurs seulement** : ni traces de performance, ni rejeu de session.
- **Rien de personnel** (`app/src/lib/error-tracking.ts`, testé) : ni cookies, ni en-têtes, ni corps, ni paramètres d'URL, ni e-mail, ni IP. Un compte n'est qu'un identifiant.

Sentry devient un sous-traitant : à ajouter à la liste de la page Confidentialité (chantier 4).

## Mise en place (Ben)

1. Créer un compte sur sentry.io, **Data Storage Location : European Union**. Projet « kairo », plateforme Next.js (ignorer l'assistant d'installation : le code est déjà là).
2. Copier le DSN dans `app/.env.local` : `SENTRY_DSN=https://…ingest.de.sentry.io/…`. `deploy.sh` le pousse. Sans DSN, tout est inerte.
3. Alerts → règle par défaut « à la première occurrence d'une nouvelle erreur » vers l'e-mail de Ben. Activer *Spike Protection*.
4. Vérifier après déploiement : ouvrir `/auth/confirm` sans paramètre provoque une erreur contrôlée côté serveur ; elle apparaît dans Sentry en moins d'une minute.

## Journaux structurés

`app/src/lib/log.ts` : une ligne JSON par événement (`ts`, `level`, `event`, champs scalaires). Dans Vercel → Logs, filtrer par texte sur le nom de l'événement.

| Événement | Sens |
|---|---|
| `request.error` | erreur non rattrapée d'une page ou d'une route (chemin, route, résumé) |
| `client.error` | erreur d'écran relayée par le navigateur |
| `rate_limit.blocked` | un compte a dépassé un plafond (`scope`) |
| `rate_limit.unavailable` | le compteur n'a pas répondu, la requête est passée |
| `capture.read` | Gemini a lu une note (`model`, `ms`) |
| `capture.gemini.skip` | un modèle de la chaîne n'a pas répondu (`model`, `why` : http / timeout / network / no_json, `status`, `code` du fournisseur) ; `removed: true` = Google refuse ce modèle, son nom est à corriger dans `LLM_MODEL_STABLE` |
| `capture.gemini.key_refused` | clé Gemini refusée (401, 403) |
| `capture.gemini.failed` | toute la chaîne a échoué : la note part en file |
| `capture.queued` · `capture.queue.failed` | note mise en file, ou refusée par la base (cadence, migration 115 absente) |
| `capture.job.unreadable` · `capture.job.not_closed` · `capture.network.unavailable` | lecture ou fermeture d'un job impossible, contacts du compte illisibles |

Règle pour tout nouveau journal : passer par `logEvent`, jamais d'e-mail, jamais de contenu de dossier, de profil ou de note.

## Ce qui n'est pas couvert

- Les workers Python (scraper GitHub Actions, worker `sdk`, Candidater sur Railway) : un run rouge alerte par e-mail GitHub ; Railway a ses propres journaux. À brancher sur Sentry (`sentry-sdk`) quand les chantiers 2 et 3 auront posé leurs services.
- La disponibilité vue de l'extérieur : pas de sonde. Une sonde gratuite (UptimeRobot, 5 min) sur `/login` suffit ; à créer à l'ouverture.
