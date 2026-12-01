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
import os
import re
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlsplit

from postgrest import ReturnMethod

from sources import registry
from sources.boards import CONNECTORS
from sources.boards.core import BoardTarget, Stub, iso_date, plain_text
from sources.boards.http import Blocked, PoliteHttp, public_client, public_url

REQUESTS_PER_PASS = 20
REVIEWS_PER_PASS = 10  # demandes en vérification manuelle revues à chaque passe
ENRICH_PER_PASS = 30
PRIVATE_DESCRIPTION_MAX = 20000  # borne des offres privées (migration 072)
BROKEN_AFTER = 5  # échecs d'affilée avant d'écarter une source demandée par un compte

NOT_PUBLIC = "Adresse refusée : Kairo ne lit que des pages publiques en https."
UNKNOWN = (
    "Plateforme non reconnue. Kairo sait lire Eightfold, Workday, Oracle Recruiting, "
    "Greenhouse, Lever et Ashby."
)
REVIEW = (
    "Ce site utilise sa plateforme de recrutement sur son propre domaine : Kairo le vérifie "
    "à la main avant de le collecter pour tout le monde. Ta demande est notée."
)
ROBOTS = "Ce site demande aux robots de ne pas le lire (robots.txt) : Kairo ne le collecte pas."
CHALLENGE = "Ce site est protégé contre les robots : Kairo ne le collecte pas."
UNREACHABLE = "Page injoignable pour l'instant. Réessaie plus tard."
RESERVED = "Cette page carrière n'est pas ouverte au suivi pour l'instant."

# Adresses des plateformes lues par `sources/ats.py`. Groupe 1 : `eu.` si le board est
# hébergé en Europe (Lever), groupe 2 : la clé du board.
_LEGACY_URLS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("greenhouse", re.compile(
        r"(?:job-)?boards\.()(?:eu\.)?greenhouse\.io/(?:embed/job_board(?:/js)?\?for=)?([\w-]+)",
        re.I,
    )),
    ("lever", re.compile(r"jobs\.(eu\.)?lever\.co/([\w-]+)", re.I)),
    ("ashby", re.compile(r"jobs\.()ashbyhq\.com/([\w.-]+)", re.I)),
    ("smartrecruiters", re.compile(r"(?:careers|jobs)\.()smartrecruiters\.com/([\w-]+)", re.I)),
)


def now_iso() -> str:
    return datetime.now(UTC).isoformat()


def verdict(status: str, reason: str | None = None, registry_id: str | None = None) -> dict:
    """Ce qu'une demande devient : `accepted`, `rejected` ou `review`, et pourquoi."""
    return {"status": status, "reason": reason, "registry_id": registry_id}


# Ce que le compte lit quand sa demande est refusée, selon la nature du refus.
_REFUSALS = {"robots": ROBOTS, "challenge": CHALLENGE, "not_public": NOT_PUBLIC}


# --------------------------------------------------------------------------- #
# Reconnaître la plateforme d'une page carrière
# --------------------------------------------------------------------------- #
def derived_company(provider: str, slug: str) -> str:
    """Le nom d'une source ajoutée par un compte, tiré de ce que tient le FOURNISSEUR (son
    locataire, son board). Jamais du nom saisi par le compte ni du contenu d'une page : ce
    nom s'affiche à tous les comptes. À corriger à la main, ou reprendre la ligne dans
    `registry.yaml`."""
    tenant = slug.split("/", 1)[0]
    if provider == "eightfold":
        tenant = tenant.split(".", 1)[0]
    return tenant.capitalize()


# Domaines des fournisseurs : une source n'y est que si le fournisseur l'héberge.
_VENDOR_DOMAINS = {
    "workday": ".myworkdayjobs.com",
    "oracle": ".oraclecloud.com",
    "eightfold": ".eightfold.ai",
}


def vendor_hosted(provider: str, params: dict[str, Any]) -> bool:
    """Vrai si les annonces sont servies par le fournisseur lui-même (son domaine, son API).

    Sur un domaine maison, rien ne prouve que le site est bien celui de l'entreprise qu'il
    dit être : n'importe qui peut monter un serveur qui imite l'API d'une plateforme. Une
    telle source n'entre jamais seule dans le catalogue de tous les comptes. Liste blanche :
    une plateforme absente d'ici (Jibe, toujours sur un domaine maison) attend une relecture."""
    if provider in registry.LEGACY_PROVIDERS:
        return True  # lue par l'API du fournisseur, d'après la seule clé du board
    domain = _VENDOR_DOMAINS.get(provider)
    return bool(domain) and str(params.get("host") or "").lower().endswith(domain)


def _legacy(text: str) -> dict[str, Any] | None:
    """Le board d'une plateforme historique nommé dans un texte (adresse ou page)."""
    for provider, pattern in _LEGACY_URLS:
        match = pattern.search(text)
        if match and match.group(2).lower() not in ("embed", "v1"):
            params = {"region": "eu"} if match.group(1) else {}
            return {"provider": provider, "slug": match.group(2), "params": params}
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
            return legacy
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
        .select("*")  # `owner_only` n'existe qu'après la migration 106
        .eq("provider", provider)
        .eq("slug", slug)
        .execute()
        .data
    )
    return rows[0] if rows else None


def _reserved_neighbour(client: Any, provider: str, slug: str, params: dict) -> bool:
    """Ce board touche-t-il une source réservée au propriétaire, dans la table ou dans le
    fichier ? La réserve porte sur une clé exacte (`ats:<fournisseur>:<board>`) : la même clé
    sous une autre casse, ou un autre site du même hôte chez le même fournisseur, ne doit pas
    servir à la contourner."""
    host = str(params.get("host") or "").lower()
    in_table = client.table(registry.TABLE).select("*").eq("provider", provider).execute().data
    in_file = [row for row in registry.rows() if str(row.get("provider") or "") == provider]
    for row in [*(in_table or []), *in_file]:
        if not row.get("owner_only"):
            continue
        same_key = str(row.get("slug") or "").lower() == slug.lower()
        row_host = str((row.get("params") or {}).get("host") or "").lower()
        if same_key or (host and row_host == host):
            return True
    return False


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


def _decide(
    client: Any, http: PoliteHttp, request: dict, resolve: Callable[[str], list[str]] | None
) -> dict:
    """Le verdict d'une demande. N'écrit au registre que si elle passe."""
    url = str(request["url"])
    public_url(url, resolve=resolve)
    detected = detect_board(http, url)
    if detected is None:
        return verdict("rejected", UNKNOWN)
    found, _html = detected
    provider, slug, params = found["provider"], found["slug"], dict(found.get("params") or {})

    known = _existing_board(client, provider, slug)
    # Source réservée au propriétaire (106) : un autre compte ne verrait aucune de ses
    # offres, il ne la suit pas — et ne la fait pas entrer sous une clé voisine.
    if (known and known.get("owner_only")) or _reserved_neighbour(client, provider, slug, params):
        return verdict("rejected", RESERVED)
    if known:
        _follow(client, request["user_id"], known["id"])
        return verdict("accepted", registry_id=known["id"])
    if not vendor_hosted(provider, params):
        return verdict("review", REVIEW)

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
        return verdict(
            "rejected",
            f"La page est reconnue ({provider}) mais ne liste aucune offre pour l'instant.",
        )
    board = {
        "id": str(uuid.uuid4()),
        "provider": provider,
        "slug": slug,
        "company": name or derived_company(provider, slug),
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
    return verdict("accepted", registry_id=board["id"])


def process_requests(
    client: Any,
    http: PoliteHttp,
    *,
    resolve: Callable[[str], list[str]] | None = None,
    limit: int = REQUESTS_PER_PASS,
) -> list[dict]:
    """Traite les demandes en attente (les plus anciennes d'abord), `limit` par passe, puis
    revoit celles qui attendent une vérification à la main : dès que leur board est entré
    au registre (ligne ajoutée au fichier), elles aboutissent."""

    def waiting(status: str, count: int) -> list[dict]:
        return (
            client.table("source_request")
            .select("id,user_id,url,company,status")
            .eq("status", status)
            .order("created_at")
            .limit(count)
            .execute()
            .data
        )[:count]

    verdicts: list[dict] = []
    for request in [*waiting("pending", limit), *waiting("review", REVIEWS_PER_PASS)]:
        try:
            decided = _decide(client, http, request, resolve)
        except Blocked as exc:
            decided = verdict("rejected", _REFUSALS.get(exc.kind, UNREACHABLE))
        except Exception:  # noqa: BLE001 — panne du site : la demande est close, à refaire
            decided = verdict("rejected", UNREACHABLE)
        settled = decided["status"] == "accepted" or decided.get("reason") == RESERVED
        if request["status"] == "review" and not settled:
            continue  # toujours en vérification (ou site muet ce jour-là) : rien à réécrire
        client.table("source_request").update({**decided, "processed_at": now_iso()}).eq(
            "id", request["id"]
        ).execute()
        verdicts.append({"id": request["id"], **decided})
    return verdicts


# --------------------------------------------------------------------------- #
# Le fichier du registre -> la table ; la santé des boards
# --------------------------------------------------------------------------- #
def sync_registry(client: Any, *, rows: list[dict] | None = None) -> dict[str, int]:
    """Inscrit les boards du fichier dans la table. Le fichier fait foi sur les boards
    audités : une ligne qui en sort (ou passe à `enabled: false`) est mise en pause. Les
    sources demandées par les comptes (`origin = 'user'`) ne sont jamais touchées.

    Source réservée au propriétaire (`owner_only: true`, migration 106) : le drapeau est
    porté pour TOUTE ligne du fichier, activée ou non — une source éteinte et réservée est
    inscrite en pause, la base la connaît déjà comme réservée. Il ne fait que monter :
    rouvrir une source expose ses offres, c'est un acte explicite en base, jamais l'effet
    d'une ligne retouchée (`reserved_in_base_only` compte ces écarts). Table sans la
    colonne (106 absente) : rien n'en est écrit, `reserved_not_synced` le dit."""
    existing = {
        (row["provider"], row["slug"]): row
        for row in client.table(registry.TABLE)
        .select("*")  # `owner_only` n'existe qu'après la migration 106 : on lit ce qu'il y a
        .execute()
        .data
    }
    has_flag = not existing or any("owner_only" in row for row in existing.values())
    report = {"inserted": 0, "updated": 0, "unchanged": 0, "paused": 0}
    # Lignes du fichier écrites par la boucle (activées, ou éteintes mais réservées).
    listed: set[tuple[str, str]] = set()
    for row in registry.rows() if rows is None else rows:
        target = registry.target_of(row)
        if target is None:
            continue
        enabled = bool(row.get("enabled", True))
        known = existing.get((target.provider, target.slug))
        if target.owner_only and not has_flag:
            report["reserved_not_synced"] = report.get("reserved_not_synced", 0) + 1
            continue  # ni inscrite ni réveillée : sans le drapeau elle entrerait ouverte
        if not enabled and not target.owner_only:
            continue  # éteinte et ouverte : rien à porter, la boucle de fin la met en pause
        listed.add((target.provider, target.slug))
        params = dict(target.params)
        if target.region != "global":
            params["region"] = target.region
        wanted = {
            "company": target.name,
            "params": params,
            "all_titles": target.all_titles,
            "careers_url": row.get("careers_url"),
            "origin": "audit",
            "status": "active" if enabled else "paused",
        }
        if target.owner_only:
            wanted["owner_only"] = True
        elif known and known.get("owner_only"):
            report["reserved_in_base_only"] = report.get("reserved_in_base_only", 0) + 1
        if known is None:
            client.table(registry.TABLE).insert({
                "id": str(uuid.uuid4()), "provider": target.provider, "slug": target.slug,
                "validated_at": now_iso(), **wanted,
            }).execute()
            report["inserted"] += 1
        elif all(known.get(column) == value for column, value in wanted.items()):
            report["unchanged"] += 1
        else:
            client.table(registry.TABLE).update(wanted).eq("id", known["id"]).execute()
            report["paused" if not enabled and known.get("status") != "paused" else "updated"] += 1
    # Ce que le fichier ne porte plus (ou porte éteint, sans réserve) sort de la collecte. Le
    # drapeau d'une ligne réservée n'est pas touché : il reste en base.
    for key, known in existing.items():
        gone = (
            known.get("origin") == "audit"
            and key not in listed
            and known.get("status") != "paused"
        )
        if gone:
            client.table(registry.TABLE).update({"status": "paused"}).eq(
                "id", known["id"]
            ).execute()
            report["paused"] += 1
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


_GREENHOUSE_POSTING_RE = re.compile(
    r"^(?:job-)?boards\.(?:eu\.)?greenhouse\.io/([\w-]+)/jobs/(\d+)", re.I
)
_LEVER_POSTING_RE = re.compile(r"^jobs\.(eu\.)?lever\.co/([\w-]+)/([\w-]+)", re.I)


def _vendor_posting(http: PoliteHttp, url: str) -> dict[str, Any] | None:
    """Texte et dates d'une annonce Greenhouse ou Lever, lus par l'API publique du
    fournisseur (hôte fixe : l'adresse du compte n'est jamais lue elle-même)."""
    location = url.split("://", 1)[-1]
    match = _GREENHOUSE_POSTING_RE.match(location)
    if match:
        job = http.json(
            f"https://boards-api.greenhouse.io/v1/boards/{match.group(1)}/jobs/{match.group(2)}"
        )
        return {
            "description": plain_text(job.get("content")),
            "posted_at": iso_date(job.get("first_published")),
            "deadline": iso_date(job.get("application_deadline")),
        }
    match = _LEVER_POSTING_RE.match(location)
    if match:
        api = "api.eu.lever.co" if match.group(1) else "api.lever.co"
        job = http.json(f"https://{api}/v0/postings/{match.group(2)}/{match.group(3)}")
        return {
            "description": plain_text(job.get("descriptionPlain") or job.get("description")),
            "posted_at": iso_date(job.get("createdAt")),
            "deadline": None,
        }
    return None


def _is_owner_row(client: Any, row: dict) -> bool:
    """L'offre privée est-elle celle du propriétaire, pour qui ce client agit ?"""
    return bool(getattr(client, "kairo_is_owner", False)) and row.get("added_by") == getattr(
        client, "kairo_user_id", None
    )


def enrich_private_offers(
    client: Any, http: PoliteHttp, targets: list[BoardTarget], *, limit: int = ENRICH_PER_PASS
) -> int:
    """Donne leur description aux offres ajoutées à la main qui n'en ont pas, quand leur
    adresse est celle d'un site du registre, ou une annonce Greenhouse / Lever (lue par l'API
    du fournisseur). Titre, société et lieu saisis restent ceux du compte ; aucune autre
    adresse n'est lue."""
    # Seules celles qui attendent un texte, et sans le texte des autres (egress, docs/egress.md).
    rows = (
        client.table("opportunity")
        .select("id,url,posted_at,deadline,added_by,source")
        .eq("source", "custom:manual")
        .not_.is_("added_by", "null")
        .or_("description.is.null,description.eq.")
        .execute()
        .data
    )
    done = 0
    reserved = registry.reserved_sources() | {t.source for t in targets if t.owner_only}
    # Annonces listées d'un board, par identifiant : lues une fois par passe, au besoin.
    listed: dict[str, dict[str, Stub]] = {}
    for row in rows:
        if done >= limit:
            break
        if not row.get("added_by") or row.get("description") or not row.get("url"):
            continue
        url = str(row["url"])
        target = _board_for(url, targets)
        # Source réservée au propriétaire (106) : son texte ne va que dans SES offres. Une
        # offre privée a un auteur, le drapeau de la base ne la couvre pas. Vaut pour un
        # board lu par son connecteur comme pour un board lu par l'API du fournisseur.
        legacy = _legacy(url) if target is None else None
        source = target.source if target else (
            f"ats:{legacy['provider']}:{legacy['slug']}" if legacy else None
        )
        if source in reserved and not _is_owner_row(client, row):
            continue
        try:
            if target is not None:
                connector = CONNECTORS[target.provider]
                if not getattr(connector, "READS_POSTINGS", True):
                    continue  # aucun texte à portée (Citadel : défi) — jamais une relecture
                stub = Stub(id=str(connector.posting_id(url)), title="", location="", url=url)
                offer = connector.detail(http, target, stub)
                if not offer.description:
                    # Site dont le texte vient de la LISTE (D. E. Shaw, Amazon, Google, Jibe,
                    # Jane Street) : l'annonce y est retrouvée par son identifiant.
                    if target.source not in listed:
                        stubs = connector.listing(http, target)
                        listed[target.source] = {known.id: known for known in stubs}
                    match = listed[target.source].get(stub.id)
                    if match is not None:
                        offer = connector.detail(http, target, match)
                found = {
                    "description": offer.description,
                    "posted_at": offer.posted_at,
                    "deadline": offer.deadline,
                }
            else:
                found = _vendor_posting(http, url)
        except Exception:  # noqa: BLE001 — annonce retirée, site muet : on repassera
            continue
        if not found or not found.get("description"):
            continue
        fields: dict[str, Any] = {"description": found["description"][:PRIVATE_DESCRIPTION_MAX]}
        for column in ("posted_at", "deadline"):
            if not row.get(column) and found.get(column):
                fields[column] = found[column]
        client.table("opportunity").update(fields, returning=ReturnMethod.minimal).eq(
            "id", row["id"]
        ).execute()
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


def before_scan(client: Any) -> None:
    _guarded("fichier → table", lambda: sync_registry(client))
    # Adresses et boards venus des comptes : tout sort par le relais (HTTPS, hôtes publics).
    with public_client() as http:
        _guarded(
            "demandes de suivi",
            lambda: [f"{v['status']}" for v in process_requests(client, http)],
        )
        _guarded(
            "descriptions des ajouts à la main",
            lambda: enrich_private_offers(client, http, registry.targets(client)),
        )


def remember(client: Any, dropped: dict[str, list[str]]) -> int:
    """Retient les annonces que le scan a lues puis écartées (`source_seen`, migration 171) :
    le collecteur ne les redemandera plus. Table absente : rien n'est retenu, le run continue
    (les boards qui exigent la mémoire ne sont alors pas lus)."""
    rows = list(
        {
            (source, url): {"source": source, "url": url, "seen_at": now_iso()}
            for source, urls in dropped.items()
            for url in urls
            if url
        }.values()
    )
    if not rows:
        return 0
    try:
        for start in range(0, len(rows), 500):
            client.table(registry.SEEN_TABLE).upsert(
                rows[start : start + 500], on_conflict="source,url"
            ).execute()
    except Exception as exc:  # noqa: BLE001 — la mémoire ne fait jamais échouer un run
        print(f"▸ annonces écartées : non retenues ({type(exc).__name__}: {exc})")
        return 0
    return len(rows)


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
        with public_client() as http:
            for verdict in process_requests(client, http):
                print(f"  · {verdict['id']} : {verdict['status']} {verdict['reason'] or ''}")
    elif args.job == "enrich":
        with public_client() as http:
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
