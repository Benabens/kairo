# emails/ — gabarit commun des e-mails de Kairo (React Email)

Étape 1 (labo) : `src/lab/` rend 3 directions de socle sur l'alerte d'offres et la connexion.

    npm ci
    npm run lab:logos      # PNG du wordmark v9 → mockups/emails/assets/
    npm run lab:build      # → mockups/emails/out/ (+ « Actuel » rendu par scraper/alerts.py)
    cd ../mockups/emails && python3 -m http.server 8907 --bind 127.0.0.1
    # http://127.0.0.1:8907/labo-emails.html
    bwsr kairo -- npx tsx src/lab/send.ts   # les 6 e-mails « [labo] » à KAIRO_ALERT_TO (--dry : sans envoyer)

Étape 2 (application aux 9 e-mails) : `docs/plans/emails-v2.md`.
