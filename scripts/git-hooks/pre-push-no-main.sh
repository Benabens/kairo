#!/bin/sh
# Garde locale (chantier repo-securite, 11/12/2026) : refuse tout push direct vers
# refs/heads/main sur Benabens/kairo, en complément du ruleset GitHub « Protection
# main » (suppression/force-push interdits, PR obligatoire, bypass admin). Passe
# toujours par une PR.
#
# Installée comme .git/hooks/pre-push.local (scripts/git-hooks/install.sh) : le
# pre-push existant (gabarit ~/Projects/.github-hygiene/template) l'enchaîne déjà
# en dernière étape, lui-même ne touche jamais à ce fichier.
#
# Entrée (stdin, posée par git avant le push) : une ligne par ref poussée —
#   <local ref> <local sha1> <remote ref> <remote sha1>
set -eu

bad=0
while read -r _local_ref _local_sha remote_ref _remote_sha; do
  if [ "$remote_ref" = "refs/heads/main" ]; then
    bad=1
  fi
done

if [ "$bad" -eq 1 ]; then
  printf 'PUSH REFUSÉ — jamais directement sur main : passe par une pull request (gh pr create).\n' >&2
  exit 1
fi
exit 0
