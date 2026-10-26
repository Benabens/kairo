# Réponses de Gmail enregistrées (débit, bug du 22/10/2026)

Rejouées par `tests/test_mail_gmail_quota.py` (httpx.MockTransport) ; aucun test ne touche le
réseau. Une réponse = `status`, `headers`, `body`, comme Google les renvoie.

- `quota-403-units-per-minute.json` : le refus du job `mail_gmail` de Ben le 22/10
  (`GET /gmail/v1/users/me/messages/<id>?format=full`). Le message est celui de la trace de prod,
  mot pour mot ; le worker ne journalise que le type de l'erreur, donc le reste du corps est
  reconstitué sur le format d'erreur documenté par Google (raison `rateLimitExceeded` du domaine
  `usageLimits`, plus l'`ErrorInfo` `RATE_LIMIT_EXCEEDED` des API Google). Numéro de projet
  remplacé par des zéros.
- `rate-403-user.json`, `daily-403.json` : les exemples de la page « Resolve errors » de Google
  (developers.google.com/workspace/gmail/api/guides/handle-errors), recopiés tels quels.
- `rate-429-retry-after.json` : un 429 `rateLimitExceeded` avec `Retry-After: 7`.
- `permissions-403.json` : un 403 `insufficientPermissions` (portée du jeton insuffisante) — un
  403 qui n'est PAS un débit et garde son sens.

Coûts et limites appliqués (page « Usage limits » de Google, mise à jour le 16/10/2026) :
6 000 unités par minute, par compte et par projet ; `messages.list` 5 ; `messages.get` 20 en
`metadata`, 60 en `full`.
