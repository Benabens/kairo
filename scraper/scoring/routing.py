"""Routage LLM par utilisateur — décision de Ben (26/09/2026).

Règle unique, `backend_for(user_email)` :
- le PROPRIÉTAIRE (ALLOWED_EMAIL / OWNER_EMAIL) passe TOUJOURS par son abonnement
  Claude Code (`claude-cli`, non facturé). Jamais de bascule silencieuse vers l'API
  payante : si la CLI est indisponible (Mac éteint, limite d'usage), le job ATTEND
  (`BackendUnavailable`) et sera repris plus tard — zéro euro dépensé pour Ben ;
- tout AUTRE utilisateur passe par les crédits API (`sdk`, ANTHROPIC_API_KEY) —
  jamais par la CLI : l'abonnement est personnel, il ne sert pas des tiers.

Tous les scripts (score, rescore, deadlines_llm, requirements, apply_plan…) obtiennent
leur client par `resolve_for_user()` : plus aucun choix de backend en dur. `--backend
mock` reste possible pour les tests (aucun appel).

Comptage d'usage (`llm_usage`), plafond global (`KAIRO_SPEND_CAP_USD`), plafond mensuel
et quotas du plan de l'utilisateur : vérifiés AVANT tout appel `sdk` (`check_quota`).
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

import ops_sentry
from scoring import llm, plans

CLI, SDK = "claude-cli", "sdk"
BACKENDS = (CLI, SDK)


class RoutingError(RuntimeError):
    """Violation d'une règle de routage (ne doit jamais arriver en prod)."""


class BackendUnavailable(RuntimeError):
    """Le backend imposé à cet utilisateur ne répond pas : le job doit ATTENDRE."""


NO_SUBSCRIPTION = "abonnement Kairo requis : l'IA est réservée aux abonnés"

# Un abonnement EN COURS — même règle que la base (`kairo_subscribed`, migration 140) et que
# l'app (lib/paywall.ts) : plan Pro, statut actif / en essai / en relance de paiement, période
# finie depuis moins de trois jours (un webhook de renouvellement en retard ne coupe rien, une
# résiliation perdue n'ouvre pas l'accès indéfiniment).
ACTIVE_STATUSES = ("active", "trialing", "past_due")
PERIOD_GRACE = timedelta(days=3)


class QuotaExceeded(RuntimeError):
    """Plafond ou quota de l'utilisateur atteint : aucun appel payant. `retry_at` = début
    de la période suivante (demain pour un quota du jour, le 1er pour un quota du mois)."""

    def __init__(self, message: str, retry_at: datetime | None = None) -> None:
        super().__init__(message)
        self.retry_at = retry_at


class NoSubscription(QuotaExceeded):
    """Compte sans abonnement en cours (paywall du 19/10/2026, plus de plan gratuit) : aucun
    appel payant, et rien à attendre — le job s'arrête, il ne reprend pas tout seul."""

    def __init__(self, message: str = NO_SUBSCRIPTION) -> None:
        super().__init__(message, None)


class GlobalCapReached(QuotaExceeded):
    """Plafond GLOBAL (`KAIRO_SPEND_CAP_USD`) atteint : plus aucun appel payant, pour
    personne, jusqu'au mois suivant ou jusqu'à ce que Ben relève le plafond."""


_APP_ENV = Path(__file__).resolve().parents[2] / "app" / ".env.local"


def owner_email() -> str:
    """Adresse du propriétaire : ALLOWED_EMAIL (comme l'app ; OWNER_EMAIL / KAIRO_OWNER_EMAIL
    acceptés), sinon la valeur ALLOWED_EMAIL de app/.env.local (même machine, même repo).
    Vide = propriétaire inconnu → tout script LLM refuse de tourner (fail closed)."""
    for key in ("ALLOWED_EMAIL", "OWNER_EMAIL", "KAIRO_OWNER_EMAIL"):
        v = (os.environ.get(key) or "").strip().lower()
        if v:
            return v
    try:
        for line in _APP_ENV.read_text(encoding="utf-8").splitlines():
            if line.startswith("ALLOWED_EMAIL="):
                return line.split("=", 1)[1].strip().strip("\"'").lower()
    except OSError:
        pass
    return _learned[0] if _learned else ""


# Le propriétaire appris de la BASE par le worker (Railway n'a pas ALLOWED_EMAIL) : (adresse,
# instant de la lecture). Les variables d'environnement restent prioritaires.
_learned: tuple[str, float] | None = None
LEARN_TTL_S = 600.0


def learn_owner(client, *, now: float | None = None, ttl: float = LEARN_TTL_S) -> str:
    """Adresse du propriétaire telle que la dit la base (`kairo_owner_id()`, migration 030), mise
    en mémoire `ttl` secondes : après cet appel `owner_email` / `is_owner` / `backend_for` le
    reconnaissent sans ALLOWED_EMAIL, donc tout job du propriétaire reste sur `claude-cli`.
    Base coupée : on garde la dernière adresse connue (ou "" au démarrage), sans exception."""
    global _learned
    import time

    import db  # import tardif : db importe routing

    at = time.monotonic() if now is None else now
    if _learned and at - _learned[1] < ttl:
        return _learned[0]
    try:
        owner = db.owner_id(client)
        rows = (
            client.table("kairo_users").select("email").eq("id", owner).execute().data
            if owner
            else []
        )
    except Exception:  # noqa: BLE001 — base coupée (402, réseau) : on garde ce qu'on savait
        return _learned[0] if _learned else ""
    email = ((rows[0].get("email") if rows else "") or "").strip().lower()
    if email:
        _learned = (email, at)
    return email or (_learned[0] if _learned else "")


def current_user_email() -> str:
    """Utilisateur au nom duquel tourne le script : `KAIRO_USER_EMAIL`, sinon le propriétaire
    (les scripts lancés sur le Mac de Ben sont les siens)."""
    return (os.environ.get("KAIRO_USER_EMAIL") or owner_email()).strip().lower()


def is_owner(user_email: str | None) -> bool:
    owner = owner_email()
    return bool(owner) and (user_email or "").strip().lower() == owner


def backend_for(user_email: str | None) -> str:
    """`claude-cli` pour le propriétaire, `sdk` pour tout le monde d'autre."""
    return CLI if is_owner(user_email) else SDK


def owner_for_enqueue(client) -> tuple[str | None, str]:
    """(identifiant du propriétaire, message si on ne peut pas enfiler) pour un job du scan.

    Le propriétaire est celui que dit LA BASE (`db.owner_id`, migration 030) : le scan quotidien
    tourne sur Railway, qui n'a pas ALLOWED_EMAIL (repli seulement si la base ne le sait pas).
    Son job va sur son abonnement (`claude-cli`), voir `backend_for`. Base coupée : (None, raison),
    jamais une exception — l'enfilement est sauté, pas un scan rouge."""
    import db  # import tardif : db importe routing

    try:
        owner = db.owner_id(client)
    except db.DatabaseUnavailable as exc:
        return None, f"{exc} — enfilement sauté."
    if not owner:
        return None, "propriétaire inconnu (ni kairo_owner_id ni ALLOWED_EMAIL) — enfilement sauté."
    return owner, ""


@dataclass(slots=True)
class Route:
    user_email: str
    backend: str
    client: llm.LLMClient
    notes: list[str]


def resolve_for_user(
    user_email: str | None = None,
    model: str | None = None,
    failure_mode: str = "none",
    *,
    override: str | None = None,
) -> Route:
    """Client LLM de CET utilisateur, avec les garde-fous durs.

    `override="mock"` : tests uniquement (aucun appel). Tout autre override est refusé :
    la règle ne se contourne pas par un flag.
    """
    email = (user_email or current_user_email()).strip().lower()
    model = model or llm.default_model()
    if override == "mock":
        client, notes = llm.resolve_client("mock", model, failure_mode)
        return Route(email, "mock", client, notes)
    if override not in (None, "", "auto"):
        raise RoutingError(
            f"backend {override!r} imposé : interdit — le backend découle de l'utilisateur "
            f"({backend_for(email)} pour {email or '(inconnu)'})"
        )
    if not email:
        raise RoutingError("utilisateur inconnu : ALLOWED_EMAIL / KAIRO_USER_EMAIL manquant")
    backend = backend_for(email)
    client, notes = llm.resolve_client(backend, model, failure_mode)
    if backend == CLI:
        if client.billed:
            raise RoutingError("le propriétaire ne passe jamais par un backend facturé")
        if isinstance(client, llm.MockClient):
            raise BackendUnavailable(
                "Claude Code CLI indisponible (Mac éteint, limite d'usage ?) — le job attend, "
                "aucune bascule vers l'API payante"
            )
    else:
        if isinstance(client, llm.ClaudeCLIClient):
            raise RoutingError("un utilisateur externe ne passe jamais par l'abonnement (CLI)")
        if isinstance(client, llm.MockClient):
            why = " ".join(notes) or "ANTHROPIC_API_KEY absente ?"
            raise BackendUnavailable(f"API Anthropic indisponible ({why}) — le job attend")
    return Route(email, backend, client, notes)


# --------------------------------------------------------------------------- #
# Usage et plafonds (jobs `sdk` seulement : la CLI n'est pas facturée)
# --------------------------------------------------------------------------- #
def month_start(now: datetime | None = None) -> str:
    now = now or datetime.now(UTC)
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()


def user_id_for(client, user_email: str) -> str | None:
    """auth.users.id de cet email (service role), None si inconnu."""
    try:
        rows = (
            client.table("kairo_users").select("id").eq("email", user_email.lower()).execute().data
        )
    except Exception:  # noqa: BLE001 — vue absente (migration 016 non appliquée)
        return None
    return rows[0]["id"] if rows else None


_PAGE = 1000


def spend_usd(client, since: str, user_id: str | None = None) -> float:
    """Dépense facturée depuis `since` — d'un compte, ou de TOUS (`user_id=None`). Somme
    faite en base (RPC `llm_spend_usd`, migration 040) ; sans la 040, repli paginé (PostgREST
    ne rend jamais plus de 1 000 lignes : une somme sur une seule page serait fausse)."""
    try:
        data = client.rpc("llm_spend_usd", {"p_since": since, "p_user": user_id}).execute().data
        return float(data or 0)
    except Exception:  # noqa: BLE001 — RPC absente (040 non appliquée) : repli ci-dessous
        pass
    total, start = 0.0, 0
    while True:
        q = client.table("llm_usage").select("cost_usd").gte("created_at", since)
        if user_id is not None:
            q = q.eq("user_id", user_id)
        rows = q.order("created_at").range(start, start + _PAGE - 1).execute().data
        total += sum(float(r.get("cost_usd") or 0) for r in rows)
        if len(rows) < _PAGE:
            return total
        start += _PAGE


def monthly_spend_usd(client, user_id: str, now: datetime | None = None) -> float:
    return spend_usd(client, month_start(now), user_id)


def global_monthly_spend_usd(client, now: datetime | None = None) -> float:
    return spend_usd(client, month_start(now), None)


def running(row: dict, now: datetime | None = None) -> bool:
    """Cette ligne `subscription` est-elle un abonnement en cours ?"""
    if row.get("plan") != plans.PRO or (row.get("status") or "") not in ACTIVE_STATUSES:
        return False
    end = row.get("current_period_end")
    if not end:
        return True
    try:
        ends = datetime.fromisoformat(str(end).replace("Z", "+00:00"))
    except ValueError:
        return True
    return ends > (now or datetime.now(UTC)) - PERIOD_GRACE


# Comptes suspendus (241) relus au plus toutes les 30 s par client : `subscription_for` passe
# avant chaque appel payant, la liste (presque toujours vide) n'a pas à suivre à la seconde.
BLOCKED_TTL = timedelta(seconds=30)
_blocked_cache: dict = {"client": None, "at": None, "ids": frozenset()}


def blocked_users(client, now: datetime | None = None) -> frozenset[str]:
    """Les comptes dont le propriétaire a suspendu l'accès (migration 241, page /admin) : ni IA,
    ni notation du jour, ni e-mail du jour, quel que soit leur abonnement. Avant la 241 (fonction
    absente) : aucun."""
    now = now or datetime.now(UTC)
    cached = _blocked_cache
    if cached["client"] is client and cached["at"] and now - cached["at"] < BLOCKED_TTL:
        return cached["ids"]
    try:
        rows = client.rpc("kairo_blocked_accounts").execute().data or []
    except Exception as exc:  # noqa: BLE001
        missing = getattr(exc, "code", None) in ("PGRST202", "42883") or any(
            hint in str(exc) for hint in ("PGRST202", "42883", "Could not find the function")
        )
        if not missing:
            raise
        rows = []
    ids = frozenset(
        str(r.get("kairo_blocked_accounts") if isinstance(r, dict) else r) for r in rows if r
    )
    _blocked_cache.update(client=client, at=now, ids=ids)
    return ids


def subscription_for(client, user_id: str, now: datetime | None = None) -> dict:
    """Abonnement du compte : `plan` = PRO s'il est en cours, sinon None (aucun quota). Un
    compte suspendu (241) n'a aucun plan, abonné ou non."""
    if str(user_id) in blocked_users(client):
        return {"plan": None, "status": "blocked", "limits": None}
    try:
        rows = (
            client.table("subscription")
            .select("plan,status,limits,current_period_end")
            .eq("user_id", user_id)
            .execute()
            .data
        )
    except Exception:  # noqa: BLE001 — migration 017 absente : aucun abonnement
        rows = []
    if not rows:
        return {"plan": None, "status": "none", "limits": None}
    row = rows[0]
    active = running(row, now)
    return {
        "plan": plans.PRO if active else None,
        "status": row.get("status") or "none",
        # Les limites Stripe sont celles de l'abonnement EN COURS : résilié, le compte n'en a
        # plus aucune, pas ses anciens quotas Pro.
        "limits": (row.get("limits") or None) if active else None,
    }


def paying_subscription(client, user_id: str, now: datetime | None = None) -> dict:
    """L'abonnement en cours du compte (plan, limites) ; sans abonnement → NoSubscription."""
    sub = subscription_for(client, user_id, now)
    if sub["plan"] is None:
        raise NoSubscription()
    return sub


def internal_users(client) -> set[str]:
    """Les comptes internes de Kairo (la sentinelle, migration 210, docs/SENTINELLE.md) : ni
    notation du jour par l'IA, ni e-mail du jour, quel que soit leur abonnement. Désignés par
    leur identifiant (jamais une adresse). Avant la 210 (table absente) : aucun."""
    try:
        rows = client.table("kairo_internal_account").select("user_id").execute().data or []
    except Exception as exc:  # noqa: BLE001
        missing = getattr(exc, "code", None) in ("PGRST205", "42P01") or any(
            hint in str(exc) for hint in ("PGRST205", "42P01", "schema cache", "does not exist")
        )
        if missing:
            return set()
        raise
    return {str(r["user_id"]) for r in rows if r.get("user_id")}


def subscribed_users(
    client, user_ids: set[str] | None = None, now: datetime | None = None
) -> set[str]:
    """Parmi ces comptes (tous si None), ceux qui ont un abonnement en cours — jamais un compte
    suspendu (241)."""
    if user_ids is not None and not user_ids:
        return set()
    blocked = blocked_users(client)
    out: set[str] = set()
    offset = 0
    while True:
        query = client.table("subscription").select("user_id,plan,status,current_period_end")
        if user_ids is not None:
            query = query.in_("user_id", sorted(user_ids))
        page = query.order("user_id").range(offset, offset + 999).execute().data
        out |= {r["user_id"] for r in page if running(r, now) and str(r["user_id"]) not in blocked}
        if len(page) < 1000:
            return out
        offset += 1000


def period_start(period: str, now: datetime | None = None) -> str:
    now = now or datetime.now(UTC)
    if period == "day":
        return now.replace(hour=0, minute=0, second=0, microsecond=0).isoformat()
    return month_start(now)


def next_period_start(period: str, now: datetime | None = None) -> datetime:
    now = now or datetime.now(UTC)
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    if period == "day":
        return midnight + timedelta(days=1)
    return (midnight.replace(day=1) + timedelta(days=32)).replace(day=1)


def items_used(client, user_id: str, kinds: tuple[str, ...], period: str, now=None) -> int:
    rows = (
        client.table("llm_usage")
        .select("items,kind")
        .eq("user_id", user_id)
        .gte("created_at", period_start(period, now))
        .execute()
        .data
    )
    return int(sum(int(r.get("items") or 0) for r in rows if r.get("kind") in kinds))


@dataclass(slots=True)
class ScoreBudget:
    """Ce qu'un compte peut faire noter MAINTENANT : `usage_kind` = `onboarding` (première
    notation, une fois, appels directs) ou `score` (quota du jour, en lots)."""

    plan: str
    usage_kind: str
    limit: int

    @property
    def onboarding(self) -> bool:
        return self.usage_kind == plans.ONBOARDING_KIND


def score_budget(client, user_id: str, now: datetime | None = None) -> ScoreBudget:
    """Budget de notation du compte, décidé ICI (jamais par le payload du job, que le compte
    écrit lui-même). Sans abonnement → NoSubscription. Quota du jour épuisé → QuotaExceeded,
    reprise demain."""
    sub = paying_subscription(client, user_id, now)
    plan = sub["plan"]
    first = (
        client.table("llm_usage")
        .select("id")
        .eq("user_id", user_id)
        .in_("kind", [plans.ONBOARDING_KIND, "score", "rescore"])
        .limit(1)
        .execute()
        .data
    )
    if not first:
        return ScoreBudget(
            plan,
            plans.ONBOARDING_KIND,
            plans.ONBOARDING_SCORES[plan],
        )
    limit = plans.limits_for(plan, sub["limits"])["llm_scores_per_day"]
    used = items_used(client, user_id, ("score", "rescore"), "day", now)
    if used >= limit:
        raise QuotaExceeded(
            f"quota {plan} atteint : {used} offre(s) notée(s) aujourd'hui sur {limit}",
            next_period_start("day", now),
        )
    return ScoreBudget(plan, "score", limit - used)


def extraction_budget(client, user_id: str, now: datetime | None = None) -> int:
    """Annonces dont les exigences peuvent être lues MAINTENANT pour ce compte : le reste de
    son quota du jour d'extractions (50), au plus la tête de son classement
    (`plans.eligibility_top`). Décidé ICI, jamais par le payload du job. Sans abonnement →
    NoSubscription. Quota épuisé, ou chaîne coupée par le réglage → QuotaExceeded, reprise
    demain."""
    top = plans.eligibility_top()
    if top <= 0:
        raise QuotaExceeded(
            f"éligibilité des comptes publics coupée ({plans.ELIGIBILITY_TOP_ENV}=0)",
            next_period_start("day", now),
        )
    sub = paying_subscription(client, user_id, now)
    plan = sub["plan"]
    quota_key, period = plans.QUOTA_BY_KIND["requirements"]
    limit = plans.limits_for(plan, sub["limits"])[quota_key]
    siblings = tuple(k for k, (q, _) in plans.QUOTA_BY_KIND.items() if q == quota_key)
    used = items_used(client, user_id, siblings, period, now)
    if used >= limit:
        raise QuotaExceeded(
            f"quota {plan} atteint : {used} annonce(s) analysée(s) aujourd'hui sur {limit}",
            next_period_start(period, now),
        )
    return min(limit - used, top)


def engaged_usd(client, exclude_job_id: str | None = None) -> float:
    """Coût estimé des lots Message Batches DÉJÀ soumis et pas encore comptés : leur usage
    n'entre dans `llm_usage` qu'à leur fin. Sans cela, N comptes soumettraient chacun un lot
    contre le même total et dépasseraient ensemble le plafond global."""
    rows = (
        client.table("llm_job")
        .select("id,batch")
        .eq("backend", SDK)
        .in_("status", ["waiting", "running"])
        .execute()
        .data
    )
    offers = sum(
        len((r.get("batch") or {}).get("selection") or [])
        for r in rows
        if r.get("id") != exclude_job_id and (r.get("batch") or {}).get("batch_id")
    )
    return plans.estimate_usd("score", offers, batch=True) if offers else 0.0


# Paliers d'alerte du plafond global (docs/OBSERVABILITY.md § Dépense IA) : un e-mail par palier
# et par mois — l'empreinte Sentry porte le mois, la règle d'alerte n'écrit qu'à la 1re fois.
SPEND_ALERT_STEPS: tuple[tuple[int, str], ...] = ((100, "error"), (80, "warning"))


def warn_spend(
    spent: float, cap: float, now: datetime | None = None, *, reached: bool = False
) -> int | None:
    """Prévient Ben quand la dépense du mois franchit 80 % puis 100 % de `KAIRO_SPEND_CAP_USD`
    (ou qu'un job attend parce que le plafond est atteint). Rend le palier signalé, ou None.
    Plafond à 0 = IA coupée exprès : rien à signaler."""
    if cap <= 0:
        return None
    pct = 100.0 * spent / cap
    month = f"{(now or datetime.now(UTC)):%Y-%m}"
    for step, level in SPEND_ALERT_STEPS:
        if pct >= step or (reached and step == 100):
            ops_sentry.alert(
                f"Dépense IA à {pct:.0f} % du plafond : {spent:.2f} $ sur {cap:.2f} $ ce mois-ci"
                + (" — les jobs payants attendent" if step == 100 else ""),
                fingerprint=["ia-spend", month, str(step)],
                level=level,
                tags={"palier": str(step)},
            )
            return step
    return None


def check_global_cap(
    client, estimated_usd: float = 0.0, now: datetime | None = None, engaged: float = 0.0
) -> None:
    """Avant TOUT appel `sdk` : dépense du mois de tous les comptes + lots en cours
    (`engaged`) + estimation du job contre `KAIRO_SPEND_CAP_USD`. Dépassé →
    GlobalCapReached, le job attend."""
    cap = plans.global_spend_cap_usd()
    spent = global_monthly_spend_usd(client, now) + max(0.0, engaged)
    warn_spend(spent, cap, now, reached=spent + max(0.0, estimated_usd) > cap)
    if spent + max(0.0, estimated_usd) > cap:
        raise GlobalCapReached(
            f"plafond global atteint : {spent:.2f} $ dépensés ou engagés ce mois-ci + "
            f"{estimated_usd:.2f} $ estimés > {cap:.2f} $ ({plans.GLOBAL_SPEND_CAP_ENV})",
            next_period_start("month", now),
        )


def check_quota(
    client,
    user_id: str,
    estimated_usd: float,
    now: datetime | None = None,
    *,
    kind: str | None = None,
    items: int = 0,
    engaged: float = 0.0,
) -> None:
    """Avant un appel `sdk` : (0) un abonnement en cours, sinon NoSubscription ; (1) plafond
    GLOBAL (`KAIRO_SPEND_CAP_USD`) ; (2) plafond de dépense du mois de CE compte (4 $) ;
    (3) quota du plan pour ce `kind` (offres / jour, dossiers / mois…). Sinon QuotaExceeded.
    Le propriétaire n'arrive jamais ici (backend claude-cli)."""
    sub = paying_subscription(client, user_id, now)
    check_global_cap(client, estimated_usd, now, engaged)
    cap = plans.spend_cap_usd(sub["plan"], sub["limits"])
    # llm_quota (plafond explicite par utilisateur) prime s'il existe.
    rows = client.table("llm_quota").select("monthly_usd").eq("user_id", user_id).execute().data
    if rows and rows[0].get("monthly_usd") is not None:
        cap = float(rows[0]["monthly_usd"])
    spent = monthly_spend_usd(client, user_id, now)
    if spent + max(0.0, estimated_usd) > cap:
        raise QuotaExceeded(
            f"plafond mensuel atteint : {spent:.2f} $ dépensés + {estimated_usd:.2f} $ estimés "
            f"> {cap:.2f} $ — règles seules jusqu'au mois prochain",
            next_period_start("month", now),
        )
    if kind and kind in plans.QUOTA_BY_KIND:
        quota_key, period = plans.QUOTA_BY_KIND[kind]
        limit = plans.limits_for(sub["plan"], sub["limits"])[quota_key]
        siblings = tuple(k for k, (q, _) in plans.QUOTA_BY_KIND.items() if q == quota_key)
        used = items_used(client, user_id, siblings, period, now)
        if used + max(0, items) > limit:
            raise QuotaExceeded(
                f"quota {sub['plan']} atteint : {quota_key} {used}+{items} > {limit} "
                f"({'aujourd’hui' if period == 'day' else 'ce mois-ci'})",
                next_period_start(period, now),
            )


def quota_left(client, user_id: str, kind: str, now: datetime | None = None) -> int:
    """Ce qui reste du quota du plan pour ce `kind` (et ceux qui le partagent) ; 0 sans
    abonnement. Sert à borner un job AVANT l'appel (une boîte Gmail : au plus ce reste)."""
    if kind not in plans.QUOTA_BY_KIND:
        return 0
    try:
        sub = paying_subscription(client, user_id, now)
    except QuotaExceeded:
        return 0
    quota_key, period = plans.QUOTA_BY_KIND[kind]
    limit = plans.limits_for(sub["plan"], sub["limits"])[quota_key]
    siblings = tuple(k for k, (q, _) in plans.QUOTA_BY_KIND.items() if q == quota_key)
    return max(0, limit - items_used(client, user_id, siblings, period, now))


def record_usage(
    client,
    route: Route,
    *,
    user_id: str | None,
    job_id: str | None = None,
    kind: str = "",
    items: int = 0,
) -> None:
    """Écrit une ligne `llm_usage` pour un job facturé (sdk). La CLI n'écrit rien (0 $)."""
    st = route.client.stats
    if route.backend != SDK or not user_id or st.calls == 0:
        return
    client.table("llm_usage").insert(
        {
            "user_id": user_id,
            "job_id": job_id,
            "kind": kind,
            "backend": route.backend,
            "model": route.client.model,
            "input_tokens": st.input_tokens,
            "output_tokens": st.output_tokens,
            "cost_usd": round(st.cost_usd, 6),
            "items": max(0, int(items)),
            # Colonnes de la 018 : appels et tokens de cache (lecture 10 %, écriture 125 %).
            "calls": st.calls,
            "cache_read_tokens": st.cache_read_tokens,
            "cache_write_tokens": st.cache_write_tokens,
        }
    ).execute()


def record_usage_env(route: Route, kind: str | None = None, items: int = 0) -> None:
    """Fin de script : enregistre l'usage d'un job FACTURÉ (sdk). Sans effet pour la CLI.
    `KAIRO_LLM_JOB_ID` / `KAIRO_LLM_KIND` sont posés par llm_worker.py."""
    if route.backend != SDK:
        return
    try:
        import db  # import tardif : les tests n'ont pas de base

        client = db.get_client()
        user_id = user_id_for(client, route.user_email)
        record_usage(
            client,
            route,
            user_id=user_id,
            job_id=os.environ.get("KAIRO_LLM_JOB_ID") or None,
            kind=kind or os.environ.get("KAIRO_LLM_KIND") or "",
            items=items,
        )
    except Exception as exc:  # noqa: BLE001 — le comptage ne doit jamais faire échouer un run
        print(f"  ⚠ usage LLM non enregistré : {exc}")
