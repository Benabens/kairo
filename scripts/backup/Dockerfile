# Sauvegarde de la nuit (nightly.sh, docs/BACKUP.md) — service cron Railway « kairo-backup » :
# répertoire racine `scripts/backup`, Dockerfile par défaut, cron « 40 2 * * * ».
# Image officielle : pg_dump / pg_restore 17 (la version majeure du serveur Supabase) et le
# serveur 17 lui-même pour la restauration d'essai, lancée dans le conteneur.
FROM postgres:17

RUN apt-get update -qq \
 && apt-get install -y -qq --no-install-recommends age rclone curl ca-certificates >/dev/null \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /backup
COPY dump.sh incr.sh verify.sh restore.sh prelude.sql scope.sql plan.sql nightly.sh alert.json ./

# initdb refuse root : tout tourne sous l'utilisateur `postgres` de l'image.
USER postgres
# Reconstruit le 08/11/2026 : snapshot Railway de 02ee84c illisible (build sans journal), builder DOCKERFILE explicite.
# Pas le docker-entrypoint.sh de l'image (il démarrerait un serveur) : la passe, puis la sortie.
ENTRYPOINT ["/backup/nightly.sh"]
