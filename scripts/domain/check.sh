#!/usr/bin/env bash
# État du branchement des adresses de Kairo — lecture seule (dig + curl), à relancer
# autant qu'on veut. Dit, ligne par ligne, ce qui répond déjà et ce qui manque.
#
#   scripts/domain/check.sh
#
#   APP     app.kairocareer.app   l'application (projet Vercel `app`)
#   LANDING kairocareer.app       la landing (projet Vercel `kairo-stage`) — jamais redirigée par l'app
#   E-mail  kairocareer.app       domaine d'envoi Resend (enregistrements sur le domaine racine)
#
# Détail des enregistrements attendus : docs/DOMAIN.md.
set -uo pipefail

LANDING=${LANDING:-kairocareer.app}
APP=${APP:-app.$LANDING}
LEGACY=(kairo-career.vercel.app app-liart-one-13.vercel.app)
RESOLVER=${RESOLVER:-1.1.1.1}
FAIL=0
ok()   { echo "   ✓ $1"; }
ko()   { echo "   ✗ $1"; FAIL=1; }
note() { echo "   · $1"; }
q()    { dig +short "@$RESOLVER" "$1" "$2" 2>/dev/null | tr -d '"' | tr '\n' ' ' | sed 's/ *$//'; }
# Le résolveur du système peut garder en cache une ancienne réponse (« domaine inconnu »)
# bien après la création des enregistrements : curl est épinglé sur ce que répond $RESOLVER.
pin()  { local ip; ip=$(dig +short "@$RESOLVER" "$1" A 2>/dev/null | grep -E '^[0-9.]+$' | head -n 1); [[ -n "$ip" ]] && printf -- '--resolve %s:443:%s' "$1" "$ip"; }
probe() { # $1 = hôte, $2 = chemin, $3 = méthode (GET par défaut) → « code redirection »
  # shellcheck disable=SC2046
  curl -s -m 15 $(pin "$1") -o /dev/null -w '%{http_code} %{redirect_url}' -X "${3:-GET}" "https://$1$2" 2>/dev/null
}

echo "▶ DNS"
cname=$(q "$APP" CNAME)
[[ "$cname" == *vercel-dns* ]] && ok "$APP CNAME → $cname" || ko "$APP : CNAME vers Vercel absent (${cname:-rien})"
a=$(q "$LANDING" A)
[[ -n "$a" ]] && ok "$LANDING A → $a" || ko "$LANDING : aucun enregistrement A"

echo "▶ App ($APP)"
read -r code loc <<<"$(probe "$APP" /login)"
[[ "$code" == 200 ]] && ok "https://$APP/login → 200 (certificat valide)" || ko "https://$APP/login → ${code:-pas de réponse} ${loc:-}"
read -r code loc <<<"$(probe "$APP" /inbox)"
[[ "$code" =~ ^30[78]$ && "$loc" == "https://$APP/login"* ]] && ok "page protégée sans session → /login du même domaine" || ko "https://$APP/inbox → ${code:-—} ${loc:-—}"
read -r code _ <<<"$(probe "$APP" /api/billing/webhook POST)"
[[ "$code" == 400 || "$code" == 503 ]] && ok "webhook Stripe joignable sans session ($code sans signature)" || ko "POST /api/billing/webhook → ${code:-—} (attendu 400 ou 503)"
for old in "${LEGACY[@]}"; do
  read -r code loc <<<"$(probe "$old" /login)"
  if [[ "$code" == 308 && "$loc" == "https://$APP/login" ]]; then ok "ancienne adresse $old → 308 $APP"
  elif [[ "$code" == 200 ]]; then note "ancienne adresse $old sert encore l'app (bascule pas encore déployée)"
  else ko "ancienne adresse $old/login → ${code:-—} ${loc:-—}"; fi
done

echo "▶ Landing ($LANDING)"
read -r code loc <<<"$(probe "$LANDING" /)"
if [[ "$code" == 200 ]]; then ok "https://$LANDING/ → 200"
elif [[ "$loc" == *"$APP"* || "$loc" == */login* ]]; then ko "https://$LANDING/ renvoie vers l'app ($code ${loc}) : la landing ne doit pas être redirigée"
else ko "https://$LANDING/ → ${code:-pas de réponse} ${loc:-}"; fi

echo "▶ E-mail (Resend, domaine $LANDING)"
spf=$(q "send.$LANDING" TXT)
[[ "$spf" == *"include:amazonses.com"* ]] && ok "SPF send.$LANDING" || ko "SPF send.$LANDING absent (${spf:-rien})"
mx=$(q "send.$LANDING" MX)
[[ "$mx" == *amazonses.com* ]] && ok "MX de retour send.$LANDING → $mx" || ko "MX send.$LANDING absent (${mx:-rien})"
dkim=$(q "resend._domainkey.$LANDING" TXT)
[[ "$dkim" == *"p="* ]] && ok "DKIM resend._domainkey.$LANDING" || ko "DKIM resend._domainkey.$LANDING absent"
dmarc=$(q "_dmarc.$LANDING" TXT)
[[ "$dmarc" == v=DMARC1* ]] && ok "DMARC : $dmarc" || ko "DMARC _dmarc.$LANDING absent"

echo
(( FAIL == 0 )) && echo "✅ tout répond." || echo "✗ des points manquent (docs/DOMAIN.md)."
exit "$FAIL"
