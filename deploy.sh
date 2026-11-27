#!/usr/bin/env bash
# Déploiement KAIRO sur Vercel — environnement PRODUCTION.
#
#   1. pousse une LISTE BLANCHE de variables lues dans app/.env.local vers l'env
#      production du projet Vercel lié (app/.vercel/project.json) ;
#   2. retire de production les variables interdites si elles y traînent ;
#   3. `vercel deploy --prod`, puis vérifie sur l'ADRESSE PRINCIPALE
#      (PROD_SITE_URL ci-dessous) que tout est refusé sans session (redirection
#      vers /login), que /login répond 200, que les anciennes adresses répondent
#      (ou redirigent vers la principale) et que les fonctions tournent dans la
#      région de la base.
#
# POURQUOI UNE LISTE BLANCHE (et plus « tout .env.local ») : le fichier local
# porte des variables DEV-ONLY — DEV_SKIP_AUTH (contournement de l'auth),
# VERCEL_OIDC_TOKEN (jeton posé par `vercel env pull`), la clé service-role
# (bypass RLS, consommée uniquement par le bypass dev). Le code neutralise le
# bypass sous NODE_ENV=production, mais un flag de contournement et une clé
# maîtresse n'ont rien à faire dans la config d'un hôte tiers. Ce qui n'est pas
# listé dans REQUIRED_VARS / OPTIONAL_VARS ne part JAMAIS en production.
#
# Prérequis : `vercel login` (le script s'arrête sans session Vercel).
# Options :   --dry-run   aucun appel Vercel — affiche ce qui serait poussé/retiré
#             --skip-env  ne touche pas aux variables, déploie seulement
# Doc :       DEPLOY.md à la racine du dépôt.
set -euo pipefail

DRY_RUN=0
SKIP_ENV=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --skip-env) SKIP_ENV=1 ;;
    -h|--help) sed -n '2,21p' "$0"; exit 0 ;;
    *) echo "✗ Option inconnue : $arg (voir --help)" >&2; exit 2 ;;
  esac
done

cd "$(dirname "$0")/app"
ENV_FILE=".env.local"
TARGET="production"

# Adresse principale de production : l'APP vit sur app.kairocareer.app (décision de
# Ben du 08/10/2026). kairocareer.app tout court est la LANDING, sur un autre projet
# Vercel (kairo-stage) : ce script ne la touche pas et ne la redirige jamais.
# Versionnée ici : NEXT_PUBLIC_SITE_URL part en production avec cette valeur
# même si app/.env.local ne la porte pas (une valeur locale non vide l'emporte).
PROD_SITE_URL="https://app.kairocareer.app"
# Anciennes adresses, toujours portées par le même déploiement (liens et favoris).
LEGACY_SITE_URLS=("https://kairo-career.vercel.app" "https://app-liart-one-13.vercel.app")
# Hôtes qui REDIRIGENT (308) vers l'adresse principale au lieu de servir une copie
# (src/lib/canonical-host.ts) : les deux adresses vercel.app, et rien d'autre.
LEGACY_REDIRECT_HOSTS="kairo-career.vercel.app,app-liart-one-13.vercel.app"
# Région des fonctions (app/vercel.json) : celle de Supabase (eu-west-1, Irlande).
FUNCTION_REGION="dub1"

# ---------------------------------------------------------------------------
# LISTE BLANCHE — chaque nom correspond à un usage réel dans app/src (DEPLOY.md).
# ---------------------------------------------------------------------------
# Obligatoires : le script refuse de déployer si l'une manque dans .env.local.
REQUIRED_VARS=(
  NEXT_PUBLIC_SUPABASE_URL      # client Supabase (anon + cookies de session, RLS `authenticated`)
  NEXT_PUBLIC_SUPABASE_ANON_KEY # clé publique : ne lit RIEN sans session magic link
  ALLOWED_EMAIL                 # adresse du propriétaire : seule à entrer tant que les inscriptions sont fermées (login, middleware, callbacks)
)
# Optionnelles : poussées seulement si renseignées localement (une valeur déjà
# posée sur Vercel et absente d'ici est laissée telle quelle).
OPTIONAL_VARS=(
  KAIRO_SIGNUP_OPEN             # 1 = l'app propose l'inscription à tous (docs/TENANCY.md § 7) — absent ou 0 = fermé ; la base a son propre verrou (kairo_config.signup_open), à ouvrir d'abord
  KAIRO_PAYWALL                 # 1 = paywall côté app : sans abonnement, renvoi vers /abonnement (src/lib/paywall.ts) — le vrai verrou est kairo_config.paywall (migration 140), docs/BILLING.md § Paywall
  GITHUB_TOKEN                  # bouton « Scanner maintenant » (dispatch du workflow) — serveur seul
  GITHUB_REPO                   # dépôt visé par le dispatch (défaut dans le code : Benabens/kairo)
  NEXT_PUBLIC_SITE_URL          # adresse principale : base des URLs OG et du lien magique (src/lib/site-url.ts) — défaut PROD_SITE_URL
  STRIPE_SECRET_KEY             # paiement (src/lib/billing-server.ts) — Ben la colle ; en LIVE elle vient de scripts/setup-stripe-live.sh (voir STRIPE_VARS)
  STRIPE_WEBHOOK_SECRET         # signature du webhook /api/billing/webhook — idem
  BILLING_RPC_SECRET            # jeton interne webhook → RPC billing_apply (table billing_secret) — pas une clé Stripe
  KAIRO_APPLY_PROFILE_KEY       # chiffre les réponses sensibles du profil candidat (docs/APPLY-CLOUD.md) — même valeur que sur Railway
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY # clé publiable Stripe, publique par nature (aucun usage dans src aujourd'hui : Checkout hébergé)
  RESEND_API_KEY                # e-mail de confirmation de commande (src/lib/billing-mail.ts) — Ben la colle
  KAIRO_MAIL_FROM               # expéditeur de cet e-mail, sur le domaine vérifié chez Resend (ex. Kairo <bonjour@kairocareer.app>)
  ANTHROPIC_API_KEY             # worker sdk (utilisateurs externes seulement, docs/LLM-ROUTING.md) — Ben la colle, jamais pour lui
  LLM_BASE_URL                  # Capture du Réseau : endpoint compatible OpenAI (Gemini) — EXCEPTION documentée (docs/LLM-ROUTING.md)
  LLM_MODEL                     # Capture du Réseau : modèle (ex. gemini-flash-latest)
  LLM_MODEL_FALLBACK            # Capture du Réseau : modèle de repli si surcharge (défaut gemini-flash-lite-latest)
  LLM_MODEL_STABLE              # Capture du Réseau : modèles stables essayés ensuite, séparés par des virgules (défaut dans lib/reseau/llm.ts)
  LLM_API_KEY                   # Capture du Réseau : clé Gemini — serveur seul, jamais committée
  SENTRY_DSN                    # suivi des erreurs côté serveur (src/lib/error-tracking.ts, docs/OBSERVABILITY.md) — inerte si absente
  KAIRO_LEGACY_HOSTS            # anciennes adresses à rediriger vers la principale — défaut LEGACY_REDIRECT_HOSTS
  NEXT_PUBLIC_KAIRO_EXTENSION_ID  # copilote : identifiant de l'extension publiée au Chrome Web Store (plusieurs : virgules) — sans elle, l'app ne parle qu'à la version chargée à la main (extension/store/PUBLIER.md)
  NEXT_PUBLIC_KAIRO_EXTENSION_URL # copilote : fiche du Chrome Web Store, pour le lien « Installer l'extension » — absente : le lien mène au guide /aide/extension
  NEXT_PUBLIC_KAIRO_EXTENSION_ZIP # copilote : adresse https (ou /downloads/….zip) du paquet « unpacked » à installer à la main — absente : le guide n'a pas de lien de téléchargement
  TURNSTILE_SITE_KEY            # CAPTCHA de /login (clé de SITE Cloudflare Turnstile, publique par nature) — sans elle, pas de CAPTCHA ; va de pair avec le réglage Supabase (docs/ABUSE-LIMITS.md)
  KAIRO_MAIL_FORWARD            # 1 = adresse de suivi ouverte (docs/MAILSYNC.md § 4) — absente : webhook /api/mail/inbound en 503, rubrique fermée
  NEXT_PUBLIC_KAIRO_MAIL_FORWARD # miroir public de KAIRO_MAIL_FORWARD : le lien « Courrier » de la sidebar pour tous les comptes
  KAIRO_MAIL_FORWARD_DOMAIN     # sous-domaine de réception Resend des adresses de suivi (ex. suivi.kairocareer.app)
  RESEND_INBOUND_WEBHOOK_SECRET # signature Svix du webhook de réception Resend (whsec_…)
  MAIL_INBOUND_RPC_SECRET       # jeton interne webhook → RPC mail_inbound_accept (table mail_inbound_secret) — pas une clé Resend
)
# « Connecter Gmail » (177) : GOOGLE_MAIL_CLIENT_ID, GOOGLE_MAIL_CLIENT_SECRET, KAIRO_MAIL_TOKEN_KEY et
# NEXT_PUBLIC_KAIRO_MAIL_GMAIL sont posés par scripts/setup-mail-oauth.sh (Vercel, Railway, Mac,
# même clé partout) et ne sont VOLONTAIREMENT pas listés ici : une valeur de .env.local ne doit
# jamais remplacer la clé de prod (aucun jeton ne se lirait plus). Un déploiement les laisse en place.
# Même règle pour KAIRO_UNSUB_SECRET (lien « Ne plus recevoir » du résumé du jour, docs/EMAIL.md) :
# la même valeur sur Vercel et sur Railway (kairo-digest), posée à la main depuis Bitwarden.
# Stockées « sensibles » côté Vercel : illisibles après dépôt (dashboard, CLI).
SENSITIVE_VARS=(GITHUB_TOKEN STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET BILLING_RPC_SECRET ANTHROPIC_API_KEY LLM_API_KEY KAIRO_APPLY_PROFILE_KEY RESEND_API_KEY RESEND_INBOUND_WEBHOOK_SECRET MAIL_INBOUND_RPC_SECRET)
# Stripe LIVE : les clés live sont posées dans Vercel par scripts/setup-stripe-live.sh,
# qui y laisse le marqueur KAIRO_STRIPE_LIVE. Dès qu'il existe, un déploiement ne
# remplace plus ces variables par les clés de TEST de .env.local (il les pousse
# seulement si .env.local porte lui-même une clé live). Sans marqueur : comme avant.
STRIPE_VARS=(STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)
STRIPE_LIVE_MARKER="KAIRO_STRIPE_LIVE"

# ---------------------------------------------------------------------------
# EXCLUSIONS EXPLICITES — jamais poussées, retirées de production si présentes.
# ---------------------------------------------------------------------------
# DEV_SKIP_AUTH              bypass d'auth dev (src/lib/dev-auth.ts). Inerte sous
#                            NODE_ENV=production, mais un contournement d'auth n'a
#                            rien à faire dans la config d'un hôte de production.
# VERCEL_OIDC_TOKEN          jeton local écrit par `vercel env pull` — pas une config.
# SUPABASE_SERVICE_ROLE_KEY  bypass RLS. Seul consommateur côté front :
#                            src/lib/supabase-dev.ts, qui renvoie null en prod.
#                            Inutile sur Vercel → n'y dort pas. Sa place : secrets
#                            GitHub Actions (scraper) et .env.local (scripts locaux).
FORBIDDEN_VARS=(DEV_SKIP_AUTH VERCEL_OIDC_TOKEN SUPABASE_SERVICE_ROLE_KEY)

# ---------------------------------------------------------------------------
is_in() { local needle="$1" x; shift; for x in "$@"; do [[ "$x" == "$needle" ]] && return 0; done; return 1; }

# Valeur de KEY dans .env.local (première occurrence) : sans retour chariot ni
# guillemets englobants. Vide si absente.
env_value() {
  local line
  line=$(grep -E "^${1}=" "$ENV_FILE" | head -n 1 || true)
  [[ -n "$line" ]] || return 0
  line="${line#*=}"
  line="${line%$'\r'}"
  if [[ "$line" =~ ^\"(.*)\"$ ]] || [[ "$line" =~ ^\'(.*)\'$ ]]; then line="${BASH_REMATCH[1]}"; fi
  printf '%s' "$line"
}

# Auto-contrôle : une variable ne peut pas être à la fois autorisée et interdite.
for key in "${REQUIRED_VARS[@]}" "${OPTIONAL_VARS[@]}"; do
  if is_in "$key" "${FORBIDDEN_VARS[@]}"; then
    echo "✗ Incohérence dans deploy.sh : $key est en liste blanche ET interdite." >&2; exit 1
  fi
done

# --- Pré-vol ------------------------------------------------------------------
[[ -f "$ENV_FILE" ]] || { echo "✗ $ENV_FILE introuvable (copier .env.example)." >&2; exit 1; }
for key in "${REQUIRED_VARS[@]}"; do
  [[ -n "$(env_value "$key")" ]] || { echo "✗ $key manquante dans $ENV_FILE — déploiement refusé." >&2; exit 1; }
done

# L'adresse principale doit exister dans le DNS AVANT de déployer : le déploiement fait
# rediriger les anciennes adresses vers elle. Sans cela, on enverrait tout le monde
# (Ben compris) vers un nom qui ne répond pas. Résolveur public : le cache local peut mentir.
SITE_HOST=$(env_value NEXT_PUBLIC_SITE_URL); SITE_HOST="${SITE_HOST:-$PROD_SITE_URL}"
SITE_HOST="${SITE_HOST#https://}"; SITE_HOST="${SITE_HOST%%/*}"
if [[ -z "$(dig +short @1.1.1.1 "$SITE_HOST" 2>/dev/null)" ]]; then
  echo "✗ $SITE_HOST ne répond pas dans le DNS — déploiement refusé (docs/DOMAIN.md, scripts/domain/check.sh)." >&2
  (( DRY_RUN )) || exit 1
  echo "  [dry-run] un vrai déploiement s'arrêterait ici."
fi

if (( DRY_RUN )); then
  echo "▶ Mode --dry-run : aucun appel Vercel."
else
  # `vercel whoami` sans identifiants lance un flux de login interactif : on
  # vérifie d'abord la présence d'un token pour donner une consigne nette.
  AUTH_FILE="${XDG_DATA_HOME:-$HOME/Library/Application Support}/com.vercel.cli/auth.json"
  if [[ ! -s "$AUTH_FILE" ]] || ! grep -q '"token"' "$AUTH_FILE" \
     || ! WHO=$(vercel whoami 2>/dev/null </dev/null); then
    echo "✗ Non connecté à Vercel. Lance :  vercel login   puis relance ./deploy.sh" >&2; exit 1
  fi
  echo "▶ Connecté à Vercel : $WHO"
  if [[ ! -f .vercel/project.json ]]; then
    echo "▶ Projet non lié — vercel link…"; vercel link --yes
  fi
fi

# --- Variables d'environnement -------------------------------------------------
FAILED=0
push_var() {  # $1 = nom, $2 = valeur (lue sur stdin par la CLI : jamais dans argv)
  local -a flags=("$1" "$TARGET" --force)
  local tag=""
  if is_in "$1" "${SENSITIVE_VARS[@]}"; then flags+=(--sensitive); tag=" (sensible)"; fi
  if (( DRY_RUN )); then echo "   [dry-run] pousserait $1$tag"; return 0; fi
  if printf '%s' "$2" | vercel env add "${flags[@]}" >/dev/null 2>&1; then
    echo "   ✓ $1$tag"
  else
    echo "   ✗ $1 (échec)"; FAILED=1
  fi
}

if (( SKIP_ENV )); then
  echo "▶ --skip-env : variables laissées telles quelles."
else
  echo "▶ Variables d'environnement → $TARGET (liste blanche)…"
  # Prod en Stripe live (marqueur posé dans Vercel, ou simulé en dry-run par KAIRO_STRIPE_LIVE=1) ?
  STRIPE_PROD_LIVE=0
  if (( DRY_RUN )); then [[ "${KAIRO_STRIPE_LIVE:-}" == 1 ]] && STRIPE_PROD_LIVE=1
  else
    # Liste illisible = on ne sait pas si la prod est en live : refuser plutôt que d'écraser des clés live.
    ENV_NAMES=$(vercel env ls "$TARGET" 2>/dev/null) || { echo "✗ Variables Vercel illisibles (vercel env ls) — déploiement annulé." >&2; exit 1; }
    if printf '%s\n' "$ENV_NAMES" | grep -E "^ *${STRIPE_LIVE_MARKER} " >/dev/null; then STRIPE_PROD_LIVE=1; fi
  fi
  LOCAL_STRIPE_LIVE=0
  [[ "$(env_value STRIPE_SECRET_KEY)" =~ ^(sk|rk)_live_ ]] && LOCAL_STRIPE_LIVE=1
  if (( STRIPE_PROD_LIVE )); then echo "   · Stripe : production en LIVE (${STRIPE_LIVE_MARKER})"; fi
  for key in "${REQUIRED_VARS[@]}"; do push_var "$key" "$(env_value "$key")"; done
  for key in "${OPTIONAL_VARS[@]}"; do
    val=$(env_value "$key")
    [[ "$key" == NEXT_PUBLIC_SITE_URL && -z "$val" ]] && val="$PROD_SITE_URL"
    [[ "$key" == KAIRO_LEGACY_HOSTS && -z "$val" ]] && val="$LEGACY_REDIRECT_HOSTS"
    if (( STRIPE_PROD_LIVE && ! LOCAL_STRIPE_LIVE )) && is_in "$key" "${STRIPE_VARS[@]}"; then
      echo "   · $key : clé live gardée dans Vercel — valeur locale de test non poussée"
    elif [[ -n "$val" ]]; then push_var "$key" "$val"; else echo "   · $key absente de $ENV_FILE — ignorée"; fi
  done

  echo "▶ Variables interdites en ${TARGET}…"
  if (( DRY_RUN )); then
    for key in "${FORBIDDEN_VARS[@]}"; do echo "   [dry-run] retirerait $key si présente"; done
  else
    LISTED=$(vercel env ls "$TARGET" 2>/dev/null || true)
    for key in "${FORBIDDEN_VARS[@]}"; do
      if printf '%s\n' "$LISTED" | grep -qE "^ *${key} "; then
        if vercel env rm "$key" "$TARGET" --yes >/dev/null 2>&1; then
          echo "   – $key retirée"
        else
          echo "   ✗ $key : retrait impossible"; FAILED=1
        fi
      else
        echo "   ✓ $key absente"
      fi
    done
  fi
  (( FAILED == 0 )) || { echo "✗ Des variables n'ont pas pu être posées/retirées — déploiement annulé." >&2; exit 1; }
fi

# --- Déploiement ----------------------------------------------------------------
if (( DRY_RUN )); then
  echo "▶ [dry-run] vercel deploy --prod --yes"
  echo "✅ Dry-run terminé — rien n'a été envoyé."
  exit 0
fi

echo "▶ Déploiement en production…"
# stdout = résultat, progression sur stderr. En terminal la CLI écrit l'URL nue ;
# hors TTY (script, agent) elle écrit un objet JSON — on gère les deux.
RAW=$(vercel deploy --prod --yes)
if [[ "$RAW" == \{* ]]; then
  DEPLOY_URL=$(printf '%s\n' "$RAW" | sed -nE 's/^ *"url": *"([^"]+)".*/\1/p' | head -n 1)
else
  DEPLOY_URL=$(printf '%s\n' "$RAW" | tail -n 1)
fi
[[ "$DEPLOY_URL" == https://* ]] || { echo "✗ Déploiement échoué (aucune URL renvoyée) : $RAW" >&2; exit 1; }

# Adresse vérifiée = l'adresse principale (celle de NEXT_PUBLIC_SITE_URL). L'URL
# unique (app-xxxx-….vercel.app) peut être derrière le SSO Vercel (Deployment
# Protection) ; l'adresse principale, elle, est publique. Garde-fou : le
# déploiement doit bien la porter parmi ses alias.
PROD_URL=$(env_value NEXT_PUBLIC_SITE_URL)
PROD_URL="${PROD_URL:-$PROD_SITE_URL}"
PROD_URL="${PROD_URL%/}"
ALIASES=$(vercel inspect "$DEPLOY_URL" 2>&1 || true)
echo "✅ Déployé : $DEPLOY_URL"
echo "   Prod    : $PROD_URL"
if ! printf '%s\n' "$ALIASES" | grep -qF "$PROD_URL"; then
  echo "   ✗ $PROD_URL n'est pas un alias de ce déploiement (Vercel → Project → Domains)" >&2; exit 1
fi
printf '%s\n' "$PROD_URL" > ../.vercel-url.txt

# --- Vérification : rien d'accessible sans session -----------------------------
echo "▶ Vérification de ${PROD_URL}…"
probe() { curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X "$1" "$PROD_URL$2"; }
VERIFY_OK=1
code=""; loc=""
for path in / /inbox /pipeline /reglages /api/scan; do
  method=GET; [[ "$path" == /api/* ]] && method=POST
  read -r code loc <<<"$(probe "$method" "$path")"
  if [[ "$code" =~ ^30[1278]$ && "$loc" == */login* ]]; then
    echo "   ✓ $method $path → $code /login"
  elif [[ "$loc" == *vercel.com/sso-api* ]]; then
    echo "   ~ $method $path → SSO Vercel (Deployment Protection active sur ce domaine)"
  else
    echo "   ✗ $method $path → $code ${loc:-—}"; VERIFY_OK=0
  fi
done
read -r code loc <<<"$(probe GET /login)"
if [[ "$code" == 200 ]]; then echo "   ✓ GET /login → 200"
elif [[ "$loc" == *vercel.com/sso-api* ]]; then echo "   ~ GET /login → SSO Vercel"
else echo "   ✗ GET /login → $code ${loc:-—}"; VERIFY_OK=0; fi

# Pages légales : publiques (liées depuis le paiement Stripe et le portail client).
for path in /legal/mentions /legal/cgv /legal/cgu /legal/confidentialite /legal/cookies; do
  read -r code loc <<<"$(probe GET "$path")"
  if [[ "$code" == 200 ]]; then echo "   ✓ GET $path → 200"
  elif [[ "$loc" == *vercel.com/sso-api* ]]; then echo "   ~ GET $path → SSO Vercel"
  else echo "   ✗ GET $path → $code ${loc:-—}"; VERIFY_OK=0; fi
done
# Webhook Stripe : sans signature, 400 = secret en place ; 503 = paiement non branché (signalé, pas bloquant).
read -r code loc <<<"$(probe POST /api/billing/webhook)"
case "$code" in
  400) echo "   ✓ POST /api/billing/webhook sans signature → 400 (secret en place)" ;;
  503) echo "   ~ POST /api/billing/webhook → 503 (Stripe non branché : STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET / BILLING_RPC_SECRET)" ;;
  *) echo "   ✗ POST /api/billing/webhook → $code"; VERIFY_OK=0 ;;
esac

# Anciennes adresses : même déploiement. Elles servent encore le site (200) ou, si
# elles sont listées dans KAIRO_LEGACY_HOSTS, redirigent vers l'adresse principale.
REDIRECTED=$(env_value KAIRO_LEGACY_HOSTS); REDIRECTED="${REDIRECTED:-$LEGACY_REDIRECT_HOSTS}"
for legacy in "${LEGACY_SITE_URLS[@]}"; do
  [[ "$PROD_URL" == "$legacy" ]] && continue
  read -r code loc <<<"$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "$legacy/login")"
  if [[ ",$REDIRECTED," == *",${legacy#https://},"* ]]; then
    if [[ "$code" == 308 && "$loc" == "$PROD_URL/login" ]]; then echo "   ✓ ancienne adresse $legacy → 308 $PROD_URL"
    else echo "   ✗ ancienne adresse $legacy/login → $code ${loc:-—} (attendu : 308 $PROD_URL/login)"; VERIFY_OK=0; fi
  elif [[ "$code" == 200 ]]; then echo "   ✓ ancienne adresse $legacy/login → 200"
  else echo "   ✗ ancienne adresse $legacy/login → $code"; VERIFY_OK=0; fi
done
# Région des fonctions : x-vercel-id = « <edge>::<fonction>::<id> » sur une route
# dynamique. Hors de la région de la base, chaque requête Supabase traverse
# l'Atlantique (mesuré le 01/10 : iad1). Signalé, jamais bloquant.
region=$(curl -sI "$PROD_URL/login" | tr -d '\r' | awk -F': ' 'tolower($1)=="x-vercel-id"{print $2}' | awk -F'::' '{print $2}')
if [[ "$region" == "$FUNCTION_REGION" ]]; then echo "   ✓ fonctions en $region (région de Supabase)"
else echo "   ~ fonctions en ${region:-inconnue}, attendu $FUNCTION_REGION (app/vercel.json « regions »)"; fi

(( VERIFY_OK )) || { echo "✗ Vérification post-déploiement en échec — à examiner avant d'utiliser la prod." >&2; exit 1; }
echo "✅ Production vérifiée : $PROD_URL"
