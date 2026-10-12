"""Les passes du registre des sources (docs/SOURCES.md) — tout ce qui écrit dans les tables
de la migration 095, et ce qui relie les offres ajoutées à la main (096, 097).

    uv run python registry_jobs.py sync          # registry.yaml -> table source_registry
    uv run python registry_jobs.py requests      # demandes « suivre une entreprise »
    uv run python registry_jobs.py enrich        # description des offres ajoutées à la main
    uv run python registry_jobs.py reconcile     # essai à blanc ; --apply pour relier
    uv run python registry_jobs.py before-scan   # sync + requests + enrich (workflow du scan)

- **sync** : les boards audités du fichier entrent dans la table (le fichier fait foi) ; les
  sources demandées par les comptes ne sont jamais touchées.
- **requests** : pour chaque adresse de page carrière déposée par un compte — détecter la
  plateforme, VALIDER (la source répond et rend des offres), l'ajouter au registre pour tout
  le monde, et l'inscrire aux entreprises suivies du compte. Sinon dire pourquoi, en clair.
  L'adresse vient d'un compte : https public seulement, jamais un hôte interne, robots.txt
  respecté, aucun défi anti-robot contourné.
- **enrich** : une offre ajoutée à la main sans description, dont l'adresse est celle d'un
  site du registre, reçoit le texte de l'annonce. Ce que le compte a saisi n'est jamais écrasé.
- **reconcile** : `kairo_reconcile_private_offers` (097).

Après chaque scan, `ingest.py` appelle `after_scan` : santé des boards, et réconciliation
à blanc (elle ne relie pour de bon qu'avec `KAIRO_RECONCILE_APPLY=1`).
Une table absente (migration pas encore appliquée) n'arrête rien : la passe est sautée.
"""

from __future__ import annotations

import argparse
import ipaddress
import os
import re
import socket
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlsplit

from sources import registry
from sources.boards import CONNECTORS
from sources.boards.core import BoardTarget, Stub
from sources.boards.http import Blocked, PoliteHttp

REQUESTS_PER_PASS = 5
ENRICH_PER_PASS = 30
PRIVATE_DESCRIPTION_MAX = 20000  # borne des offres privées (migration 072)
BROKEN_AFTER = 5  # échecs d'affilée avant d'écarter une source demandée par un compte

NOT_PUBLIC = "Adresse refusée : Kairo ne lit que des pages publiques en https."
UNKNOWN = (
    "Plateforme non reconnue. Kairo sait lire Eightfold, Workday, Oracle Recruiting, "
    "Greenhouse, Lever, Ashby et SmartRecruiters."
)
ROBOTS = "Ce site demande aux robots de ne pas le lire (robots.txt) : Kairo ne le collecte pas."
CHALLENGE = "Ce site est protégé contre les robots : Kairo ne le collecte pas."
UNREACHABLE = "Page injoignable pour l'instant. Réessaie plus tard."

_LEGACY_URLS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("greenhouse", re.compile(
        r"(?:job-)?boards(?:\.eu)?\.greenhouse\.io/(?:embed/job_board(?:/js)?\?for=)?([\w-]+)",
        re.I,
    )),
    ("lever", re.compile(r"jobs\.(?:eu\.)?lever\.co/([\w-]+)", re.I)),
    ("ashby", re.compile(r"jobs\.ashbyhq\.com/([\w.-]+)", re.I)),
    ("smartrecruiters", re.compile(r"(?:careers|jobs)\.smartrecruiters\.com/([\w-]+)", re.I)),
)
_SITE_NAME_RE = re.compile(
    r"""<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{1,120})["']""", re.I
)
_NAME_NOISE_RE = re.compile(r"(?i)\b(?:careers?|jobs?|carri[èe]res?|emplois?|recrutement)\b")


class NotPublic(Blocked):
    """L'adresse donnée par un compte n'est pas une page publique en https."""


def now_iso() -> str:
    return datetime.now(UTC).isoformat()


# --------------------------------------------------------------------------- #
# Adresse donnée par un compte : https public, jamais un hôte interne
# --------------------------------------------------------------------------- #
def public_address(url: str, *, resolve: Callable[..., list] = socket.getaddrinfo) -> None:
    """Lève `NotPublic` si l'adresse n'est pas une page publique en https : schéma, port,
    identifiants, adresse IP en clair, ou nom qui résout vers un réseau interne."""
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or not host or parts.username or parts.password:
        raise NotPublic(f"adresse non publique : {url[:80]}")
    try:
        if parts.port not in (None, 443):
            raise NotPublic(f"port refusé : {host}")
    except ValueError as exc:
        raise NotPublic(f"port illisible : {host}") from exc
    if host == "localhost" or "." not in host:
        raise NotPublic(f"hôte local : {host}")
    try:
        ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        pass
    else:
        raise NotPublic(f"adresse IP en clair : {host}")
    try:
        answers = resolve(host, 443, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise NotPublic(f"hôte introuvable : {host}") from exc
    addresses = {answer[4][0] for answer in answers}
    if not addresses or not all(ipaddress.ip_address(a).is_global for a in addresses):
        raise NotPublic(f"hôte interne : {host}")


# --------------------------------------------------------------------------- #
# Reconnaître la plateforme d'une page carrière
# --------------------------------------------------------------------------- #
def company_name(host: str, html: str, given: str | None) -> str:
    """Le nom de l'entreprise : celui du site, sinon celui saisi, sinon tiré de l'hôte."""
    match = _SITE_NAME_RE.search(html or "")
    if match:
        cleaned = re.sub(r"\s+", " ", _NAME_NOISE_RE.sub("", match.group(1))).strip(" -|·:")
        if cleaned:
            return cleaned
    if given and given.strip():
        return given.strip()[:120]
    labels = host.lower().split(".")
    if host.endswith((".myworkdayjobs.com", ".eightfold.ai", ".oraclecloud.com")):
        return labels[0].capitalize()
    return (labels[-2] if len(labels) >= 2 else labels[0]).capitalize()


def _legacy(text: str) -> tuple[str, str] | None:
    for provider, pattern in _LEGACY_URLS:
        match = pattern.search(text)
        if match and match.group(1).lower() not in ("embed", "v1"):
            return provider, match.group(1)
    return None


def _legacy_count(http: PoliteHttp, provider: str, slug: str, region: str) -> int:
    """Nombre d'annonces d'un board historique, par son API publique."""
    if provider == "greenhouse":
        return len(http.json(f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs")["jobs"])
    if provider == "lever":
        api = "api.eu.lever.co" if region == "eu" else "api.lever.co"
        return len(http.json(f"https://{api}/v0/postings/{slug}", params={"mode": "json"}))
    if provider == "ashby":
        return len(http.json(f"https://api.ashbyhq.com/posting-api/job-board/{slug}")["jobs"])
    data = http.json(
        f"https://api.smartrecruiters.com/v1/companies/{slug}/postings", params={"limit": 1}
    )
    return int(data.get("totalFound") or 0)


def detect_board(http: PoliteHttp, url: str) -> tuple[dict[str, Any], str] | None:
    """La plateforme d'une adresse : `({provider, slug, params}, html de la page)`.

    L'adresse suffit souvent (Greenhouse, Workday, Oracle…) ; sinon la page est lue une
    fois et l'empreinte y est cherchée (Eightfold sur un domaine maison, board embarqué)."""
    def from_text(text: str, page_url: str, html: str) -> dict[str, Any] | None:
        legacy = _legacy(text)
        if legacy:
            region = "eu" if ".eu." in text.split(legacy[1])[0][-40:] else "global"
            params = {"region": region} if region == "eu" else {}
            return {"provider": legacy[0], "slug": legacy[1], "params": params}
        for provider, connector in CONNECTORS.items():
            found = connector.detect(page_url, html)
            if found:
                return {"provider": provider, **found}
        return None

    found = from_text(url, url, "")
    if found:
        return found, ""
    response = http.get(url)
    if response.status_code != 200:
        raise RuntimeError(f"HTTP {response.status_code}")
    html = response.text
    found = from_text(html, str(response.url), html)
    return (found, html) if found else None


# --------------------------------------------------------------------------- #
# Demandes « suivre une entreprise »
# --------------------------------------------------------------------------- #
def _existing_board(client: Any, provider: str, slug: str) -> dict | None:
    rows = (
        client.table(registry.TABLE)
        .select("id,provider,slug,company,status")
        .eq("provider", provider)
        .eq("slug", slug)
        .execute()
        .data
    )
    return rows[0] if rows else None


def _follow(client: Any, user_id: str, registry_id: str) -> None:
    already = (
        client.table("company_follow")
        .select("registry_id")
        .eq("user_id", user_id)
        .eq("registry_id", registry_id)
        .execute()
        .data
    )
    if not already:
        client.table("company_follow").insert(
            {"user_id": user_id, "registry_id": registry_id}
        ).execute()


def _decide(client: Any, http: PoliteHttp, request: dict, resolve: Callable[..., list]) -> dict:
    """Le verdict d'une demande : `{status, reason, registry_id}`. N'écrit que si elle passe."""
    url = str(request["url"])
    public_address(url, resolve=resolve)
    detected = detect_board(http, url)
    if detected is None:
        return {"status": "rejected", "reason": UNKNOWN, "registry_id": None}
    found, html = detected
    provider, slug, params = found["provider"], found["slug"], dict(found.get("params") or {})

    known = _existing_board(client, provider, slug)
    if known:
        _follow(client, request["user_id"], known["id"])
        return {"status": "accepted", "reason": None, "registry_id": known["id"]}

    # Validation : la source répond et rend des offres.
    name = None
    if provider in registry.LEGACY_PROVIDERS:
        count = _legacy_count(http, provider, slug, str(params.get("region") or "global"))
        if provider == "greenhouse":
            board_info = http.json(f"https://boards-api.greenhouse.io/v1/boards/{slug}")
            name = str(board_info.get("name") or "")
    else:
        target = BoardTarget(provider=provider, name="", slug=slug, params=params)
        count = len(CONNECTORS[provider].listing(http, target))
    if count < 1:
        return {
            "status": "rejected",
            "reason": (
                f"La page est reconnue ({provider}) mais ne liste aucune offre pour l'instant."
            ),
            "registry_id": None,
        }
    host = str(params.get("host") or urlsplit(url).hostname or "")
    board = {
        "id": str(uuid.uuid4()),
        "provider": provider,
        "slug": slug,
        "company": name or company_name(host, html, request.get("company")),
        "params": params,
        "all_titles": False,
        "careers_url": url,
        "status": "active",
        "origin": "user",
        "validated_at": now_iso(),
        "last_count": count,
    }
    client.table(registry.TABLE).insert(board).execute()
    _follow(client, request["user_id"], board["id"])
    return {"status": "accepted", "reason": None, "registry_id": board["id"]}


def process_requests(
    client: Any,
    http: PoliteHttp,
    *,
    resolve: Callable[..., list] = socket.getaddrinfo,
    limit: int = REQUESTS_PER_PASS,
) -> list[dict]:
    """Traite les demandes en attente (les plus anciennes d'abord), `limit` par passe."""
    pending = (
        client.table("source_request")
        .select("id,user_id,url,company,status")
        .eq("status", "pending")
        .order("created_at")
        .limit(limit)
        .execute()
        .data
    )[:limit]
    verdicts: list[dict] = []
    for request in pending:
        try:
            verdict = _decide(client, http, request, resolve)
        except NotPublic:
            verdict = {"status": "rejected", "reason": NOT_PUBLIC, "registry_id": None}
        except Blocked as exc:
            reason = ROBOTS if "robots" in str(exc) else CHALLENGE
            verdict = {"status": "rejected", "reason": reason, "registry_id": None}
        except Exception:  # noqa: BLE001 — panne du site : la demande est close, le compte peut la refaire
            verdict = {"status": "rejected", "reason": UNREACHABLE, "registry_id": None}
        client.table("source_request").update({**verdict, "processed_at": now_iso()}).eq(
            "id", request["id"]
        ).execute()
        verdicts.append({"id": request["id"], **verdict})
    return verdicts


# --------------------------------------------------------------------------- #
# Le fichier du registre -> la table ; la santé des boards
# --------------------------------------------------------------------------- #
def sync_registry(client: Any, *, rows: list[dict] | None = None) -> dict[str, int]:
    """Inscrit les boards du fichier dans la table (le fichier fait foi sur ses lignes)."""
    existing = {
        (row["provider"], row["slug"]): row
        for row in client.table(registry.TABLE)
        .select("id,provider,slug,company,params,all_titles,careers_url,origin,status")
        .execute()
        .data
    }
    report = {"inserted": 0, "updated": 0, "unchanged": 0}
    for row in registry.rows() if rows is None else rows:
        target = registry.target_of(row)
        if target is None or not row.get("enabled", True):
            continue
        params = dict(target.params)
        if target.region != "global":
            params["region"] = target.region
        wanted = {
            "company": target.name,
            "params": params,
            "all_titles": target.all_titles,
            "careers_url": row.get("careers_url"),
            "origin": "audit",
        }
        known = existing.get((target.provider, target.slug))
        if known is None:
            client.table(registry.TABLE).insert({
                "id": str(uuid.uuid4()), "provider": target.provider, "slug": target.slug,
                "status": "active", "validated_at": now_iso(), **wanted,
            }).execute()
            report["inserted"] += 1
            continue
        if known.get("origin") != "audit":
            wanted["status"] = "active"  # reprise par l'audit : elle repart
        if all(known.get(column) == value for column, value in wanted.items()):
            report["unchanged"] += 1
            continue
        client.table(registry.TABLE).update(wanted).eq("id", known["id"]).execute()
        report["updated"] += 1
    return report


def record_health(client: Any, boards: dict[str, dict], *, now: str | None = None) -> int:
    """Reporte sur chaque board ce que le scan en a vu (`source_metrics.boards`)."""
    stamp = now or now_iso()
    rows = (
        client.table(registry.TABLE)
        .select("id,provider,slug,origin,status,fail_count")
        .execute()
        .data
    )
    touched = 0
    for row in rows:
        seen = boards.get(f"ats:{row['provider']}:{row['slug']}")
        if seen is None:
            continue
        if seen.get("error"):
            fails = int(row.get("fail_count") or 0) + 1
            fields = {
                "last_run_at": stamp,
                "last_error": str(seen["error"])[:300],
                "fail_count": fails,
            }
            if row.get("origin") == "user" and fails >= BROKEN_AFTER:
                fields["status"] = "broken"
        else:
            fields = {
                "last_run_at": stamp,
                "last_ok_at": stamp,
                "last_count": int(seen.get("listed", seen.get("kept", 0)) or 0),
                "last_error": None,
                "fail_count": 0,
            }
        client.table(registry.TABLE).update(fields).eq("id", row["id"]).execute()
        touched += 1
    return touched


# --------------------------------------------------------------------------- #
# Description des offres ajoutées à la main
# --------------------------------------------------------------------------- #
def _board_for(url: str, targets: list[BoardTarget]) -> BoardTarget | None:
    """Le board du registre dont cette adresse est une annonce (même site), ou None."""
    host = (urlsplit(url).hostname or "").lower()
    for target in targets:
        connector = CONNECTORS.get(target.provider)
        if connector is None or not connector.posting_id(url):
            continue
        board_host = str(target.params.get("host") or "").lower()
        if board_host == host or (not board_host and connector.detect(url, "")):
            return target
    return None


def enrich_private_offers(
    client: Any, http: PoliteHttp, targets: list[BoardTarget], *, limit: int = ENRICH_PER_PASS
) -> int:
    """Donne leur description aux offres ajoutées à la main qui n'en ont pas, quand leur
    adresse est celle d'un site du registre. Titre, société et lieu saisis restent ceux du
    compte ; rien n'est lu hors des sites du registre."""
    rows = (
        client.table("opportunity")
        .select("id,url,description,posted_at,deadline,added_by,source")
        .eq("source", "custom:manual")
        .execute()
        .data
    )
    done = 0
    for row in rows:
        if done >= limit:
            break
        if not row.get("added_by") or row.get("description") or not row.get("url"):
            continue
        target = _board_for(str(row["url"]), targets)
        if target is None:
            continue
        connector = CONNECTORS[target.provider]
        stub = Stub(id=str(connector.posting_id(row["url"])), title="", location="", url=row["url"])
        try:
            offer = connector.detail(http, target, stub)
        except Exception:  # noqa: BLE001 — annonce retirée, site muet : on repassera
            continue
        if not offer.description:
            continue
        fields: dict[str, Any] = {"description": offer.description[:PRIVATE_DESCRIPTION_MAX]}
        for column in ("posted_at", "deadline"):
            if not row.get(column) and getattr(offer, column):
                fields[column] = getattr(offer, column)
        client.table("opportunity").update(fields).eq("id", row["id"]).execute()
        done += 1
    return done


# --------------------------------------------------------------------------- #
# Réconciliation, et l'enchaînement autour d'un scan
# --------------------------------------------------------------------------- #
def reconcile(client: Any, *, apply: bool) -> list[dict]:
    return (
        client.rpc("kairo_reconcile_private_offers", {"p_user": None, "p_apply": apply})
        .execute()
        .data
        or []
    )


def _guarded(label: str, step: Callable[[], Any]) -> Any:
    """Une passe ne fait jamais échouer le scan : table absente, base muette = passe sautée."""
    try:
        result = step()
    except Exception as exc:  # noqa: BLE001
        print(f"▸ registre · {label} : sauté ({type(exc).__name__}: {str(exc)[:120]})")
        return None
    print(f"▸ registre · {label} : {result}")
    return result


def guarded_http() -> PoliteHttp:
    """Client poli dont CHAQUE requête (redirections comprises) vise une adresse publique."""
    return PoliteHttp(guard=public_address)


def before_scan(client: Any) -> None:
    _guarded("fichier → table", lambda: sync_registry(client))
    with guarded_http() as http:
        _guarded(
            "demandes de suivi",
            lambda: [f"{v['status']}" for v in process_requests(client, http)],
        )
    with PoliteHttp() as http:
        _guarded(
            "descriptions des ajouts à la main",
            lambda: enrich_private_offers(client, http, registry.targets(client)),
        )


def after_scan(
    client: Any, boards: dict[str, dict], *, apply_reconcile: bool | None = None
) -> None:
    """Santé des boards, puis les offres ajoutées à la main que le catalogue a rejointes.

    La réconciliation n'est qu'un ESSAI À BLANC par défaut — comme la fusion des doublons,
    relier est un acte explicite : `registry_jobs.py reconcile --apply`, ou la variable
    `KAIRO_RECONCILE_APPLY=1` quand on veut que chaque scan le fasse."""
    if apply_reconcile is None:
        apply_reconcile = os.environ.get("KAIRO_RECONCILE_APPLY") == "1"
    _guarded("santé des boards", lambda: record_health(client, boards))
    if apply_reconcile:
        _guarded(
            "ajouts à la main reliés au catalogue",
            lambda: sum(row.get("action") == "reliée" for row in reconcile(client, apply=True)),
        )
    else:
        _guarded(
            "ajouts à la main à relier (registry_jobs.py reconcile --apply)",
            lambda: sum(row.get("action") == "à relier" for row in reconcile(client, apply=False)),
        )


def main() -> None:
    ap = argparse.ArgumentParser(description="Passes du registre des sources.")
    ap.add_argument("job", choices=["sync", "requests", "enrich", "reconcile", "before-scan"])
    ap.add_argument("--apply", action="store_true", help="reconcile : relier pour de bon")
    args = ap.parse_args()

    import db  # import tardif : les tests n'ont pas besoin de la base

    client = db.get_client()
    if args.job == "sync":
        print(sync_registry(client))
    elif args.job == "requests":
        with guarded_http() as http:
            for verdict in process_requests(client, http):
                print(f"  · {verdict['id']} : {verdict['status']} {verdict['reason'] or ''}")
    elif args.job == "enrich":
        with PoliteHttp() as http:
            done = enrich_private_offers(client, http, registry.targets(client))
            print(f"{done} offre(s) enrichie(s)")
    elif args.job == "reconcile":
        rows = reconcile(client, apply=args.apply)
        for row in rows:
            print(f"  · {row['action']} : {row['private_id']} → {row['catalogue_id']}")
        hint = "" if args.apply else " — essai à blanc (--apply pour relier)"
        print(f"{len(rows)} offre(s){hint}")
    else:
        before_scan(client)


if __name__ == "__main__":
    main()
