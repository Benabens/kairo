"""Garde-fou du quota Supabase (docs/egress.md § Garde-fou) : relevé quotidien, projection, alertes.

    uv run python quota_guard.py            # relevé, alertes, drapeau (fin de `cron.py digest`)
    uv run python quota_guard.py --dry-run  # relevé et décision au journal, rien d'écrit

Le 13/11/2026, le projet a passé son quota d'egress (5,55 Go / 5 Go) : tous les services ont
répondu 402 jusqu'à la fin du cycle, et personne ne l'a vu venir. Ce relevé ESTIME chaque jour
l'egress et l'ingestion de logs de l'organisation, projette la fin du cycle (du 13 au 13) et
prévient Ben à 50 % puis 80 %, estimé OU projeté, une fois par seuil, par mesure et par cycle.
À 80 %, il allume le mode sobre (`kairo_config.sober_mode`, contrat de lecture : `sober.py`),
éteint au premier relevé d'un nouveau cycle sous 80 %.

Source : l'API de gestion publique (v1) n'a aucune route d'usage (OpenAPI relu le 01/12/2026) et
les routes du tableau de bord (`/platform/…/usage`) refusent les jetons personnels (401, essai du
01/12). Le relevé lit donc les journaux du projet par `GET /v1/projects/{ref}/analytics/endpoints/
logs` (SQL, 24 h par requête) : requêtes de la passerelle, octets des réponses quand le journal les
donne, texte brut des journaux ; et en tire une estimation calibrée sur le cycle de novembre
(§ Estimation ci-dessous, docs/egress.md). Un refus (401/403) ou une réponse inattendue fait
échouer le relevé en le disant (sortie 1, l'e-mail d'échec de la passe le porte).

Sans `SUPABASE_ACCESS_TOKEN` : une ligne au journal, sortie 0. Base injoignable (402) : les
alertes se décident sans état (le plus haut seuil franchi, redit chaque jour), le mode sobre ne
s'écrit pas, et tout le cycle est relu dans les journaux (sinon seuls hier et aujourd'hui).
"""

from __future__ import annotations

import argparse
import calendar
import os
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from urllib.parse import urlparse

API = "https://api.supabase.com"
THRESHOLDS = (50, 80)  # sur une estimation, on prévient tôt
SOBER_AT = 80
ANCHOR_DAY = 13  # le cycle du plan gratuit court du 13 au 13 (relevé le 30/11/2026)
RECENT_DAYS = 3  # rythme récent : la moyenne des 3 derniers jours complets
MIN_DAYS_TO_PROJECT = 2  # avant 2 jours de cycle, la projection n'est qu'un bruit : réalisé seul
GB = 1_000_000_000

# --- Estimation (docs/egress.md § Garde-fou › Estimation) -------------------------------------
# Calibrée sur le cycle du 13 au 29/11/2026 : 5,55 Go d'egress et 2,17 Go de logs au tableau de
# bord, pour 1 673 535 requêtes de la passerelle dont 1 586 882 à taille connue (4,8 Mo de corps)
# et 85 203 sans (réponses en morceaux), et 4,72 Go de texte brut de journaux. La sauvegarde de
# nuit (pg_dump par le pooler, absent des journaux) lisait alors ≈ 160 Mo par nuit (RX Railway).
SIZED_RESPONSE_BYTES = 500  # en-têtes d'une réponse dont le journal donne le corps
UNSIZED_RESPONSE_BYTES = 24_000  # (5,55 Go − 0,79 − 0,005 − 17 × 0,16) / 85 203 réponses
# Egress du pooler par jour (invisible dans les journaux), daté : la sauvegarde complète de chaque
# nuit jusqu'au 30/11, puis la légère (+ une complète par mois, PR #215) : ≈ 0,5 Go/mois, estimé.
POOLER_BYTES = ((date.min, 160_000_000), (date(2026, 12, 1), 17_000_000))
LOG_BYTES_PER_RAW_BYTE = 0.46  # 2,17 Go facturés / 4,72 Go de texte brut
RETRIES = 6  # l'API des journaux : 10 requêtes par minute (en-têtes x-ratelimit-*), ~4 s chacune

LOGS_SQL = """
select
  countIf(source = 'edge_logs') as requests,
  countIf(source = 'edge_logs'
          and mapContains(log_attributes, 'response.headers.content_length')) as sized,
  sumIf(toInt64OrZero(log_attributes['response.headers.content_length']),
        source = 'edge_logs') as body,
  countIf(source = 'edge_logs'
          and log_attributes['response.status_code'] = '402') as refused,
  sum(length(event_message) + length(toString(log_attributes))) as raw
from logs
"""


@dataclass(frozen=True, slots=True)
class Metric:
    key: str  # nom de la mesure au tableau de bord (`PricingMetric`)
    label: str
    free: float  # quota du plan gratuit, en Go


METRICS = (
    Metric("EGRESS", "Egress", 5),
    Metric("LOG_INGESTION", "Ingestion de logs", 1),
)
BY_KEY = {m.key: m for m in METRICS}
LIMIT_ENV = {"EGRESS": "KAIRO_QUOTA_EGRESS_GB", "LOG_INGESTION": "KAIRO_QUOTA_LOGS_GB"}


@dataclass(frozen=True, slots=True)
class Reading:
    metric: Metric
    usage: float  # estimé depuis le début du cycle, en Go
    limit: float
    projected: float  # fin de cycle, en Go

    @property
    def ratio(self) -> float:
        return self.usage / self.limit if self.limit else 0.0

    @property
    def projected_ratio(self) -> float:
        return self.projected / self.limit if self.limit else 0.0

    @property
    def level(self) -> float:
        """Ce qui compte pour un seuil : le pire du réalisé et du projeté, en %."""
        return 100 * max(self.ratio, self.projected_ratio)


@dataclass(frozen=True, slots=True)
class DayCounts:
    """Ce que les journaux d'un jour (ou d'un morceau de jour) disent, tous projets confondus."""

    requests: int = 0  # requêtes de la passerelle (edge_logs)
    sized: int = 0  # dont la réponse a un content_length au journal
    body: int = 0  # somme de ces content_length, en octets
    refused: int = 0  # dont la réponse est un 402 (base bloquée : quelques octets)
    raw: int = 0  # texte brut de tous les journaux (message + attributs), en octets
    span: float = 1.0  # part du jour couverte (aujourd'hui : jusqu'à l'heure du relevé)

    def __add__(self, other: DayCounts) -> DayCounts:
        return DayCounts(
            self.requests + other.requests,
            self.sized + other.sized,
            self.body + other.body,
            self.refused + other.refused,
            self.raw + other.raw,
            max(self.span, other.span),
        )

    def encode(self) -> list[int]:
        return [self.requests, self.sized, self.body, self.refused, self.raw]


# --- Estimation, cycle et projection (purs, testés sans réseau) --------------------------------


def pooler_bytes(day: date, env=os.environ) -> float:
    """Egress du pooler un jour donné : `KAIRO_POOLER_EGRESS_MB_DAY` s'il est posé (tous les
    jours), sinon la valeur datée de `POOLER_BYTES`."""
    raw = env.get("KAIRO_POOLER_EGRESS_MB_DAY")
    if raw:
        return float(raw) * 1_000_000
    return [b for since, b in POOLER_BYTES if since <= day][-1]


def egress_bytes(c: DayCounts, pooler: float) -> float:
    unsized = max(0, c.requests - c.sized - c.refused)
    return (
        (c.sized + c.refused) * SIZED_RESPONSE_BYTES
        + c.body
        + unsized * UNSIZED_RESPONSE_BYTES
        + pooler * c.span
    )


def log_bytes(c: DayCounts) -> float:
    return c.raw * LOG_BYTES_PER_RAW_BYTE


def series(days: dict[date, DayCounts], env=os.environ) -> dict[str, dict[date, float]]:
    """Série journalière estimée par mesure, en Go."""
    return {
        "EGRESS": {d: egress_bytes(c, pooler_bytes(d, env)) / GB for d, c in days.items()},
        "LOG_INGESTION": {d: log_bytes(c) / GB for d, c in days.items()},
    }


def cycle_bounds(now: datetime, anchor: int = ANCHOR_DAY) -> tuple[datetime, datetime]:
    """Le cycle qui contient `now` : du jour `anchor` 00:00 UTC au même jour du mois suivant."""

    def at(year: int, month: int) -> datetime:
        day = min(anchor, calendar.monthrange(year, month)[1])
        return datetime(year, month, day, tzinfo=UTC)

    def shift(year: int, month: int, by: int) -> tuple[int, int]:
        n = year * 12 + month - 1 + by
        return n // 12, n % 12 + 1

    here = at(now.year, now.month)
    if now >= here:
        return here, at(*shift(now.year, now.month, 1))
    return at(*shift(now.year, now.month, -1)), here


def projection_factor(
    daily: dict[date, float], start: datetime, end: datetime, now: datetime
) -> float:
    """Total projeté en fin de cycle / réalisé, d'après la série journalière.

    Rythme retenu : le plus fort de la moyenne du cycle et de celle des 3 derniers jours complets
    (une montée en fin de cycle, comme fin novembre, ne se lisse pas dans la moyenne). Sans série
    exploitable : extrapolation linéaire du réalisé. Avant 2 jours de cycle : 1 (réalisé seul)."""
    elapsed = (now - start).total_seconds() / 86_400
    remaining = max(0.0, (end - now).total_seconds() / 86_400)
    if elapsed < MIN_DAYS_TO_PROJECT:
        return 1.0
    days = {d: v for d, v in daily.items() if start.date() <= d <= now.date()}
    realized = sum(days.values())
    if realized <= 0:
        return 1.0 + remaining / elapsed
    full = sorted(d for d in days if d < now.date())[-RECENT_DAYS:]
    recent = sum(days[d] for d in full) / len(full) if full else 0.0
    rate = max(realized / elapsed, recent)
    return (realized + rate * remaining) / realized


def readings(
    daily: dict[str, dict[date, float]],
    limits: dict[str, float],
    start: datetime,
    end: datetime,
    now: datetime,
) -> list[Reading]:
    """Une lecture par mesure : estimé depuis le début du cycle, quota, projection."""
    out = []
    for metric in METRICS:
        per = {d: v for d, v in daily.get(metric.key, {}).items() if start.date() <= d}
        usage = sum(per.values())
        factor = projection_factor(per, start, end, now)
        out.append(Reading(metric, usage, limits[metric.key], usage * factor))
    return out


def quota_limits(plan: str, env=os.environ) -> dict[str, float]:
    """Quotas par mesure, en Go : `KAIRO_QUOTA_*_GB` s'ils sont posés, sinon ceux du plan gratuit.
    Un autre plan sans variables : relevé en échec plutôt qu'un quota deviné."""
    out = {}
    for m in METRICS:
        raw = env.get(LIMIT_ENV[m.key])
        if raw:
            out[m.key] = float(raw)
        elif plan == "free":
            out[m.key] = float(m.free)
        else:
            raise GuardError(
                f"plan « {plan} » : quota de {m.label.lower()} inconnu, poser {LIMIT_ENV[m.key]} "
                "sur kairo-digest (docs/egress.md § Garde-fou)."
            )
    return out


# --- Décision (pure) ----------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class Decision:
    alerts: list[tuple[Reading, int]]  # (mesure, seuil franchi) à annoncer dans CET e-mail
    sober: bool
    state: dict[str, Any]


def crossed(r: Reading) -> list[int]:
    return [t for t in THRESHOLDS if r.level >= t]


def decide(
    rows: list[Reading],
    state: dict[str, Any] | None,
    cycle: str,
    *,
    sober_was: bool = False,
    now: datetime | None = None,
) -> Decision:
    """Seuils à annoncer et mode sobre.

    Avec un état (`kairo_config.quota_guard`) : un seuil s'annonce une fois par mesure et par
    cycle ; le mode sobre, allumé dans un cycle, y reste (pas de clignotement d'un jour à l'autre
    quand la projection oscille) et repart de zéro au cycle suivant. Sans état (base injoignable ou
    migration 232 absente, `state=None`) : chaque jour, le plus haut seuil franchi de chaque
    mesure — mieux vaut le redire tous les matins que de le rater."""
    same = bool(state) and state.get("cycle") == cycle
    alerted: dict[str, list[int]] = (
        {k: list(v) for k, v in state.get("alerted", {}).items()} if same else {}
    )
    alerts = []
    for r in rows:
        for t in crossed(r)[-1:] if state is None else crossed(r):
            if state is not None and t in alerted.get(r.metric.key, []):
                continue
            alerts.append((r, t))
            alerted.setdefault(r.metric.key, []).append(t)
    sober_now = any(r.level >= SOBER_AT for r in rows)
    sober = sober_now or (same and bool(state.get("sober")) and sober_was)
    new_state = {
        "cycle": cycle,
        "alerted": alerted,
        "sober": sober,
        "at": (now or datetime.now(UTC)).isoformat(timespec="seconds"),
        "last": {
            r.metric.key: {"ratio": round(r.ratio, 4), "projected": round(r.projected_ratio, 4)}
            for r in rows
        },
    }
    return Decision(alerts, sober, new_state)


# --- E-mail -------------------------------------------------------------------------------------


def fmt(value: float) -> str:
    return f"{value:.2f}".replace(".", ",") + " Go"


def describe(r: Reading) -> tuple[str, ...]:
    return (
        f"Estimé : {fmt(r.usage)} / {fmt(r.limit)} ({100 * r.ratio:.0f} %)",
        f"Projection fin de cycle : {fmt(r.projected)} ({100 * r.projected_ratio:.0f} %)",
    )


def message(
    decision: Decision, rows: list[Reading], end: datetime, org: str, *, sober_written: bool
):
    from notify.ops import Item, ops_mail

    top = max(t for _, t in decision.alerts)
    names = ", ".join(dict.fromkeys(r.metric.label.lower() for r, _ in decision.alerts))
    last_day = (end - timedelta(days=1)).date()
    if decision.sober and sober_written:
        sober = (
            "Mode sobre ALLUMÉ (kairo_config.sober_mode, jusqu'au prochain cycle). Au 01/12, aucun "
            "service ne le lit encore : les workers ne sondent déjà plus (réveil par la base) ; "
            "pour freiner davantage, suspendre kairo-backup et kairo-season sur Railway."
        )
    elif decision.sober:
        sober = (
            "Mode sobre à allumer, mais la base n'a pas pu l'écrire : poser "
            "KAIRO_SOBER_MODE=1 sur les services Railway et les LaunchAgents du Mac."
        )
    else:
        sober = "Mode sobre éteint (il s'allume à 80 % estimés d'egress ou de logs)."
    return ops_mail(
        f"Quota Supabase (estimé) : {top} % ({names})",
        title=f"Quota Supabase : seuil de {top} % atteint (estimation)",
        why=(
            f"L'estimation du jour (réalisé ou projeté jusqu'au {last_day:%d/%m}) passe {top} % "
            "du plan gratuit. Au-delà de 100 %, tout Kairo répond 402 jusqu'au cycle suivant."
        ),
        items=[Item(r.metric.label, describe(r)) for r in rows],
        paragraphs=[
            "Chiffres ESTIMÉS d'après les journaux du projet (aucune route publique ne donne "
            "l'usage) : à confirmer sur la page Usage de Supabase.",
            sober,
            "Que faire : docs/egress.md (§ Garde-fou, § Si le seuil sonne).",
        ],
        button=("Ouvrir l'usage Supabase", f"https://supabase.com/dashboard/org/{org}/usage"),
        note="Relevé quotidien : étape quota_guard.py du service kairo-digest (08:15 UTC).",
    )


# --- Réseau et base -----------------------------------------------------------------------------


class GuardError(RuntimeError):
    """Relevé impossible : le message dit pourquoi, sans jamais citer le jeton."""


def project_ref(env=os.environ) -> str:
    ref = env.get("SUPABASE_PROJECT_REF")
    if ref:
        return ref
    host = urlparse(env.get("SUPABASE_URL", "")).hostname or ""
    if host.endswith(".supabase.co"):
        return host.split(".")[0]
    raise GuardError("SUPABASE_PROJECT_REF (ou SUPABASE_URL) manquant : projet inconnu.")


def iso(t: datetime) -> str:
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


class Api:
    """Les lectures du relevé (API de gestion v1), avec le jeton d'accès personnel."""

    def __init__(
        self, token: str, http: Any = None, sleep: Callable[[float], None] = time.sleep
    ) -> None:
        import httpx

        self._http = http or httpx.Client(
            base_url=API, timeout=60, headers={"Authorization": f"Bearer {token}"}
        )
        self._sleep = sleep
        self.log_queries = 0

    def get(self, path: str, **params: str) -> Any:
        for _ in range(RETRIES):
            res = self._http.get(path, params=params or None)
            if res.status_code != 429:
                break
            self._sleep(self._reset(res))
        if res.headers.get("x-ratelimit-remaining") == "0":
            self._sleep(self._reset(res))  # fenêtre épuisée : attendre avant la requête suivante
        if res.status_code in (401, 403):
            raise GuardError(
                f"{path} refuse le jeton ({res.status_code}) : SUPABASE_ACCESS_TOKEN expiré ou "
                "révoqué (docs/egress.md § Garde-fou)."
            )
        if res.status_code >= 400:
            raise GuardError(f"{path} : HTTP {res.status_code}")
        return res.json()

    @staticmethod
    def _reset(res: Any) -> float:
        """Secondes avant la fenêtre suivante (en-têtes de l'API), 10 s sans en-tête."""
        for header in ("retry-after", "x-ratelimit-reset"):
            try:
                return min(65.0, float(res.headers[header]) + 1)
            except (KeyError, ValueError):
                continue
        return 10.0

    def org_slug(self, ref: str) -> str:
        slug = os.environ.get("SUPABASE_ORG_SLUG") or self.get(f"/v1/projects/{ref}").get(
            "organization_slug"
        )
        if not slug:
            raise GuardError("organisation du projet introuvable (organization_slug absent).")
        return slug

    def plan(self, slug: str) -> str:
        return str(self.get(f"/v1/organizations/{slug}").get("plan") or "inconnu")

    def project_refs(self, slug: str, ref: str) -> list[str]:
        """Les projets de l'organisation (le quota est le sien) ; au moins celui de Kairo."""
        body = self.get(f"/v1/organizations/{slug}/projects")
        refs = [p["ref"] for p in body.get("projects", []) if p.get("ref")]
        return refs or [ref]

    def counts(self, ref: str, start: datetime, end: datetime) -> DayCounts:
        """Les compteurs des journaux d'un projet entre `start` et `end` (24 h au plus)."""
        self.log_queries += 1
        body = self.get(
            f"/v1/projects/{ref}/analytics/endpoints/logs",
            sql=LOGS_SQL,
            iso_timestamp_start=iso(start),
            iso_timestamp_end=iso(end),
        )
        rows = body.get("result") if isinstance(body, dict) else None
        if not isinstance(rows, list) or len(rows) != 1:
            error = str(body.get("error"))[:200] if isinstance(body, dict) else "forme inconnue"
            raise GuardError(f"journaux de {ref} ({start:%d/%m}) illisibles : {error}")
        try:
            row = rows[0]
            return DayCounts(
                *(int(row[k] or 0) for k in ("requests", "sized", "body", "refused", "raw")),
                span=min(1.0, (end - start).total_seconds() / 86_400),
            )
        except (KeyError, TypeError, ValueError) as exc:
            raise GuardError(f"journaux de {ref} : colonne {exc} absente (forme ?)") from exc


def collect(
    api: Api, refs: list[str], start: datetime, now: datetime, known: dict[date, DayCounts]
) -> dict[date, DayCounts]:
    """Les compteurs de chaque jour du cycle jusqu'à `now` : les jours complets déjà relevés
    (`known`, tirés de l'état) ne sont pas relus ; aujourd'hui, jusqu'à la minute du relevé."""
    out: dict[date, DayCounts] = {}
    day = start
    now = now.replace(second=0, microsecond=0)
    while day < now:
        nxt = min(day + timedelta(days=1), now)
        if nxt - day == timedelta(days=1) and day.date() in known:
            out[day.date()] = known[day.date()]
        else:
            total = DayCounts(span=0.0)
            for ref in refs:
                total = total + api.counts(ref, day, nxt)
            out[day.date()] = total
        day = nxt
    return out


def known_days(state: dict[str, Any] | None, cycle: str) -> dict[date, DayCounts]:
    """Les jours complets déjà relevés dans ce cycle (`state.days`, des nombres seulement)."""
    if not state or state.get("cycle") != cycle:
        return {}
    out = {}
    for key, values in (state.get("days") or {}).items():
        try:
            out[date.fromisoformat(key)] = DayCounts(*(int(v) for v in values))
        except (TypeError, ValueError):
            continue
    return out


def read_state(client: Any) -> tuple[dict[str, Any] | None, bool]:
    """(état, mode sobre en base) ; (None, False) si la base ne répond pas (402…)."""
    try:
        rows = client.table("kairo_config").select("quota_guard,sober_mode").limit(1).execute().data
    except Exception as exc:  # noqa: BLE001
        print(
            f"État illisible ({type(exc).__name__}) : décision sans état "
            "(le plus haut seuil franchi, redit chaque jour), tout le cycle relu."
        )
        return None, False
    row = rows[0] if rows else {}
    return dict(row.get("quota_guard") or {}), bool(row.get("sober_mode"))


def write_state(client: Any, decision: Decision, sober_was: bool, now: datetime) -> bool:
    patch: dict[str, Any] = {"quota_guard": decision.state, "sober_mode": decision.sober}
    if decision.sober != sober_was:
        patch["sober_since"] = now.isoformat() if decision.sober else None
    try:
        client.table("kairo_config").update(patch).eq("id", True).execute()
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"État non écrit ({type(exc).__name__}) : les alertes de demain se décideront sans.")
        return False


# --- Passe ------------------------------------------------------------------------------------


def run(
    api: Api,
    client: Any,
    *,
    notify: Callable[[str, str, str], None],
    now: datetime | None = None,
    dry: bool = False,
) -> int:
    now = now or datetime.now(UTC)
    ref = project_ref()
    slug = api.org_slug(ref)
    limits = quota_limits(api.plan(slug))
    start, end = cycle_bounds(now)
    cycle = start.date().isoformat()
    state, sober_was = read_state(client) if client is not None else (None, False)
    known = known_days(state, cycle)
    days = collect(api, api.project_refs(slug, ref), start, now, known)
    rows = readings(series(days), limits, start, end, now)
    total = sum(days.values(), DayCounts(span=0.0))
    print(
        f"Journaux : {len(days)} jour(s) du cycle, {api.log_queries} requête(s) à l'API "
        f"({len(known)} jour(s) déjà relevé(s)) ; {total.requests} requêtes de la passerelle, "
        f"{max(0, total.requests - total.sized - total.refused)} sans taille, "
        f"{total.refused} refusées (402)."
    )
    for r in rows:
        print(f"{r.metric.label} (estimation) : {' · '.join(describe(r))}")
    decision = decide(rows, state, cycle, sober_was=sober_was, now=now)
    decision.state["days"] = {
        d.isoformat(): c.encode() for d, c in sorted(days.items()) if d < now.date()
    }
    print(
        f"Cycle {start:%d/%m} → {end:%d/%m} · mode sobre : {'oui' if decision.sober else 'non'} · "
        f"à annoncer : {[f'{r.metric.key} {t} %' for r, t in decision.alerts] or 'rien'}"
    )
    if dry:
        return 0
    # L'e-mail d'abord : un seuil n'est noté « prévenu » dans l'état qu'une fois l'e-mail parti
    # (`notify` rend False s'il a échoué), sinon il serait perdu pour tout le cycle.
    if decision.alerts:
        mail = message(decision, rows, end, slug, sober_written=state is not None)
        if notify(mail.subject, mail.text, mail.html) is False:
            print("Alerte de quota non envoyée : état inchangé, elle repartira au prochain relevé.")
            return 1
    if state is not None and not write_state(client, decision, sober_was, now) and decision.sober:
        print("Mode sobre non écrit en base : poser KAIRO_SOBER_MODE=1 (docs/egress.md).")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument(
        "--dry-run", action="store_true", help="relevé et décision au journal seulement"
    )
    args = ap.parse_args(argv)
    token = os.environ.get("SUPABASE_ACCESS_TOKEN")
    if not token:
        print("Pas de SUPABASE_ACCESS_TOKEN : relevé du quota Supabase désactivé (docs/egress.md).")
        return 0
    client = None
    if os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
        from supabase import create_client

        client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])
    from cron import email_owner

    try:
        return run(Api(token), client, notify=email_owner, dry=args.dry_run)
    except GuardError as exc:
        print(f"Relevé du quota impossible : {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
