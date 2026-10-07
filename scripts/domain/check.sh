#!/usr/bin/env bash
# État du branchement de kairocareer.app — lecture seule (dig + curl), à relancer
# autant qu'on veut. Dit, ligne par ligne, ce qui répond déjà et ce qui manque.
#
#   scripts/domain/check.sh                # DNS, TLS, redirections, e-mail
#   DOMAIN=autre.app scripts/domain/check.sh
#
# Détail des enregistrements attendus : docs/DOMAIN.md.
set -uo pipefail

DOMAIN=${DOMAIN:-kairocareer.app}
LEGACY=(kairo-career.vercel.app app-liart-one-13.vercel.app)
RESOLVER=${RESOLVER:-1.1.1.1}
FAIL=0
ok()   { echo "   ✓ $1"; }
ko()   { echo "   ✗ $1"; FAIL=1; }
note() { echo "   · $1"; }
q()    { dig +short "@$RESOLVER" "$1" "$2" 2>/dev/null | tr -d '"' | tr '\n' ' ' | sed 's/ *$//'; }

echo "▶ DNS du site"
a=$(q "$DOMAIN" A)
[[ -n "$a" ]] && ok "$DOMAIN A → $a" || ko "$DOMAIN : aucun enregistrement A"
www=$(q "www.$DOMAIN" CNAME)
[[ "$www" == *vercel-dns* ]] && ok "www.$DOMAIN CNAME → $www" || ko "www.$DOMAIN : CNAME vers Vercel absent (${www:-rien})"

echo "▶ Site"
# Le résolveur du système peut garder en cache une ancienne réponse (« domaine inconnu »)
# bien après la création des enregistrements : curl est épinglé sur ce que répond $RESOLVER.
PIN=()
ip=${a%% *}
if [[ -n "$ip" ]]; then
  PIN+=(--resolve "$DOMAIN:443:$ip")
  wip=$(dig +short "@$RESOLVER" "www.$DOMAIN" A 2>/dev/null | grep -E '^[0-9.]+$' | head -n 1)
  [[ -n "$wip" ]] && PIN+=(--resolve "www.$DOMAIN:443:$wip")
fi
read -r code loc <<<"$(curl -s -m 15 ${PIN[@]+"${PIN[@]}"} -o /dev/null -w '%{http_code} %{redirect_url}' "https://$DOMAIN/login" 2>/dev/null)"
[[ "$code" == 200 ]] && ok "https://$DOMAIN/login → 200 (certificat valide)" || ko "https://$DOMAIN/login → ${code:-pas de réponse} ${loc:-}"
read -r code loc <<<"$(curl -s -m 15 ${PIN[@]+"${PIN[@]}"} -o /dev/null -w '%{http_code} %{redirect_url}' "https://$DOMAIN/inbox" 2>/dev/null)"
[[ "$code" =~ ^30[78]$ && "$loc" == "https://$DOMAIN/login"* ]] && ok "page protégée sans session → /login du même domaine" || ko "https://$DOMAIN/inbox → ${code:-—} ${loc:-—}"
read -r code loc <<<"$(curl -s -m 15 ${PIN[@]+"${PIN[@]}"} -o /dev/null -w '%{http_code} %{redirect_url}' "https://www.$DOMAIN/login" 2>/dev/null)"
[[ "$code" =~ ^30[178]$ && "$loc" == "https://$DOMAIN/"* ]] && ok "www → $DOMAIN ($code)" || ko "https://www.$DOMAIN/login → ${code:-pas de réponse} ${loc:-} (attendu : redirection vers $DOMAIN)"
for old in "${LEGACY[@]}"; do
  read -r code loc <<<"$(curl -s -m 15 -o /dev/null -w '%{http_code} %{redirect_url}' "https://$old/login" 2>/dev/null)"
  if [[ "$code" == 308 && "$loc" == "https://$DOMAIN/login" ]]; then ok "ancienne adresse $old → 308 $DOMAIN"
  elif [[ "$code" == 200 ]]; then note "ancienne adresse $old sert encore le site (bascule de deploy.sh pas faite)"
  else ko "ancienne adresse $old/login → ${code:-—} ${loc:-—}"; fi
done
read -r code _ <<<"$(curl -s -m 15 ${PIN[@]+"${PIN[@]}"} -o /dev/null -w '%{http_code} x' -X POST "https://$DOMAIN/api/billing/webhook" 2>/dev/null)"
[[ "$code" == 400 || "$code" == 503 ]] && ok "webhook Stripe joignable sans session ($code sans signature)" || ko "POST /api/billing/webhook → ${code:-—} (attendu 400 ou 503)"

echo "▶ E-mail (Resend)"
spf=$(q "send.$DOMAIN" TXT)
[[ "$spf" == *"include:amazonses.com"* ]] && ok "SPF send.$DOMAIN" || ko "SPF send.$DOMAIN absent (${spf:-rien})"
mx=$(q "send.$DOMAIN" MX)
[[ "$mx" == *amazonses.com* ]] && ok "MX de retour send.$DOMAIN → $mx" || ko "MX send.$DOMAIN absent (${mx:-rien})"
dkim=$(q "resend._domainkey.$DOMAIN" TXT)
[[ "$dkim" == *"p="* ]] && ok "DKIM resend._domainkey.$DOMAIN" || ko "DKIM resend._domainkey.$DOMAIN absent"
dmarc=$(q "_dmarc.$DOMAIN" TXT)
[[ "$dmarc" == v=DMARC1* ]] && ok "DMARC : $dmarc" || ko "DMARC _dmarc.$DOMAIN absent"

echo
(( FAIL == 0 )) && echo "✅ $DOMAIN : tout répond." || echo "✗ $DOMAIN : des points manquent (docs/DOMAIN.md)."
exit "$FAIL"
