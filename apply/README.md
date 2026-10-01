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
- `backups/` — copies locales d'un dossier remplacé, si la colonne `dossier_previous` manque (gitignoré).

Commandes (depuis `scraper/`) :

```bash
uv run python apply_plan.py --opportunity <uuid>          # schéma Greenhouse → dossier (apply_status = drafted / ready)
uv run python apply_plan.py --queued                      # tous les dossiers mis en file depuis l'app
uv run python apply_runner.py                             # dry-run : remplit les dossiers APPROUVÉS, capture, n'envoie pas
uv run python apply_runner.py --send --max 5              # envoi réel (phase ultérieure ; capture + hash vérifiés avant)
uv run python apply_plan.py --refresh --no-llm            # re-prépare les dossiers si profile.yaml a changé
uv run python apply_plan.py --restore <application>       # remet le dossier d'avant la dernière re-préparation
```

**Questions sensibles** (EEO, visa, autorisation de travail, sponsoring) — décision de Ben du
01/10/2026, qui remplace « sensibles jamais en base » :

- question **fermée** (Oui / Non, liste) : Ben y répond dans la fiche, comme aux autres
  champs. La réponse vit dans le dossier de sa candidature (table `application`, RLS
  propriétaire). Priorité à l'envoi : réponse donnée dans l'app > `profile.yaml` (le défaut,
  pré-rempli à la préparation) > vide. Elle n'apparaît dans aucun journal, aucun rapport
  d'essai, aucun autre écran que la fiche ;
- question **ouverte** (texte libre) : jamais en base — lue dans `profile.yaml` à l'envoi ;
- cases d'attestation légale : jamais cochées automatiquement ; Ben les coche dans l'app.

**Re-préparer ne détruit rien** (incident du 01/10) : un dossier reste sur son formulaire, les
réponses de Ben sont gardées (par clé, sinon par libellé de question ; sans question, dans
`dossier.unplaced`), et le dossier d'avant est copié dans `application.dossier_previous`
(migration 027 ; sans la colonne, dans `apply/backups/`, gitignoré).

