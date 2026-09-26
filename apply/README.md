# Candidater — phase 1 (Greenhouse, dry-run)

Kairo prépare une candidature Greenhouse jusqu'au bouton *Submit* ; Ben relit et valide
dans l'app ; un exécuteur LOCAL remplit le formulaire. **Rien ne part sans validation
explicite de cette candidature, et le mode par défaut n'envoie jamais (`--dry-run`).**

- `profile.yaml` — profil candidat **local, gitignoré** (identité, liens, études,
  documents, droit au travail par pays, disponibilités, EEO). Modèle : `profile.example.yaml`.
  Rien d'inventé : « À REMPLIR » = champ laissé vide et signalé.
- `answers.md` — banque de réponses aux textes libres (brouillons tirés de la fiche CV,
  à valider par Ben). Le LLM local n'adapte qu'à partir de cette banque et cite ses sources.
- `captures/` — captures d'écran des formulaires remplis (gitignoré).

Commandes (depuis `scraper/`) :

```bash
uv run python apply_plan.py --opportunity <uuid>          # schéma Greenhouse → dossier (apply_status = drafted / ready)
uv run python apply_plan.py --queued                      # tous les dossiers mis en file depuis l'app
uv run python apply_runner.py                             # dry-run : remplit les dossiers APPROUVÉS, capture, n'envoie pas
uv run python apply_runner.py --send --max 5              # envoi réel (phase ultérieure ; capture + hash vérifiés avant)
```

Données sensibles (EEO, droit au travail) : jamais en base — injectées à l'envoi depuis
`profile.yaml` ; le dossier en base affiche « rempli depuis le profil local (EEO) ».
Cases d'attestation légale : jamais cochées automatiquement ; Ben les coche dans l'app.
