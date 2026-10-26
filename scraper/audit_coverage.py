"""Audit de couverture : pour chaque entreprise de référence, sa plateforme de recrutement
réelle, ses offres étudiantes ouvertes À LA SOURCE, et ce que Kairo en a au catalogue.

    # 1. la lecture du catalogue (un SELECT), 2. l'audit
    uv run python audit_coverage.py --print-sql > /tmp/audit.sql
    supabase db query --linked -f /tmp/audit.sql --output-format json > /tmp/audit-db.json
    uv run python audit_coverage.py --db-json /tmp/audit-db.json --label avant

    uv run python audit_coverage.py --db --label apres     # ou : lecture directe (service_role)
    uv run python audit_coverage.py --only Millennium      # une entreprise, sans le catalogue

Ce que fait une passe, pour chaque entreprise de `audit/reference.yaml` :

1. lit sa page carrière officielle et y cherche l'empreinte d'une plateforme (liens
   Greenhouse, Workday, Eightfold, Oracle, iCIMS, Avature, tal.net…) : la plateforme n'est
   jamais supposée ;
2. interroge chacune de ses sources du registre (`registry.yaml`) par l'API de la
   plateforme — la LISTE seulement, pas le détail — et compte les offres étudiantes ;
3. les apparie au catalogue par l'identifiant d'annonce contenu dans l'adresse (les
   reprises LinkedIn / Indeed et les ajouts à la main d'un compte ne comptent pas).

Limite : le dénominateur est ce que LISTE la source par le connecteur. Une annonce que la
liste ne rend pas échappe à l'audit comme à la collecte (d'où le croisement avec le sitemap
chez Eightfold) ; et « étudiante », sans indication de la source, se lit sur le titre.

Lecture seule partout : rien n'est écrit en base, ni chez personne. Débit et robots.txt :
ceux du client poli (`sources/boards/http.py`). Rapport : `docs/audits/coverage-<date>-<label>.md`.
"""

from __future__ import annotations

import argparse
import json
import re
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

import yaml

from sources import registry
from sources.boards import CONNECTORS, posting_id_of
from sources.boards.core import BoardTarget, Stub, classify, is_student
from sources.boards.http import Blocked, PoliteHttp

ROOT = Path(__file__).resolve().parent
REFERENCE_PATH = ROOT / "audit" / "reference.yaml"
REPORT_DIR = ROOT.parent / "docs" / "audits"

# Empreintes de plateformes dans le HTML d'une page carrière. Ordre = priorité d'affichage.
_FINGERPRINTS: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (name, re.compile(pattern, re.IGNORECASE))
    for name, pattern in (
        ("greenhouse", r"greenhouse\.io/(?:embed/job_board(?:/js)?\?for=)?[\w-]+|[?&]gh_jid="),
        ("lever", r"jobs\.(?:eu\.)?lever\.co/[\w-]+"),
        ("ashby", r"jobs\.ashbyhq\.com/[\w.-]+"),
        ("smartrecruiters", r"(?:careers|jobs)\.smartrecruiters\.com/[\w-]+"),
        ("workday", r"[\w-]+\.wd\d+\.myworkdayjobs\.com"),
        ("eightfold", r"eightfold\.ai"),
        ("oracle", r"[\w-]+\.fa\.(?:[\w-]+\.)?oraclecloud\.com"),
        ("icims", r"[\w-]+\.icims\.com|data-jibe-"),
        ("avature", r"avature"),
        ("taleo", r"[\w-]+\.taleo\.net"),
        ("tal.net", r"[\w-]+\.tal\.net"),
        ("successfactors", r"successfactors\.(?:com|eu)|jobs2web"),
        ("brassring", r"brassring\.com"),
        ("phenom", r"phenompeople"),
        ("salesforce", r"my\.site\.com"),
    )
)


@dataclass
class Row:
    """Une ligne du tableau de couverture."""

    name: str
    platform: str = ""
    at_source: int | None = None  # offres étudiantes ouvertes à la source ; None = non mesuré
    direct: int = 0  # offres au catalogue hors LinkedIn / Indeed
    matched: int = 0  # offres étudiantes de la source retrouvées au catalogue
    copies: int = 0  # reprises LinkedIn / Indeed au catalogue
    private: int = 0  # ajouts à la main (offres privées de comptes)
    note: str = ""
    interns_source: int | None = None  # stages ouverts à la source ; None = non mesuré
    interns_open: int = 0  # stages ouverts dans Kairo, toutes sources (ni expirés, ni privés)
    interns_direct: int = 0  # dont venus de la page carrière

    @property
    def percent(self) -> int | None:
        if self.at_source is None:
            return None
        return round(100 * self.matched / self.at_source) if self.at_source else 100


def posting_key(url: str) -> str:
    """L'identifiant d'annonce contenu dans une adresse — la même annonce a plusieurs
    adresses (board Greenhouse, site de l'entreprise, langue, paramètres de suivi). Sans
    identifiant reconnu : l'adresse elle-même."""
    return posting_id_of(url) or url


def _is_direct(row: dict[str, Any]) -> bool:
    return not row.get("private") and str(row.get("source") or "").startswith(("ats:", "custom:"))


def coverage(
    name: str, stubs: list[Stub] | None, catalogue: list[dict[str, Any]], *, campus: bool
) -> Row:
    """Compare les annonces d'une entreprise à la source et au catalogue.

    `campus` : la source est un board réservé aux étudiants (tout y est compté). Sinon,
    seules comptent les annonces que la source ou leur titre rangent chez les étudiants."""
    direct = [row for row in catalogue if _is_direct(row)]
    interns = [row for row in catalogue if _open_internship(row)]
    row = Row(
        name,
        direct=len(direct),
        copies=sum(str(r.get("source")) in ("linkedin", "indeed") for r in catalogue),
        private=sum(bool(r.get("private")) for r in catalogue),
        interns_open=len(interns),
        interns_direct=sum(_is_direct(r) for r in interns),
    )
    if stubs is None:
        return row
    students = [s for s in stubs if campus or s.student or (s.title and is_student(s.title))]
    known = {posting_key(str(r.get("url") or "")) for r in direct}
    row.at_source = len(students)
    row.matched = sum(posting_key(s.url) in known for s in students)
    row.interns_source = sum(classify(s.title) == "internship" for s in students if s.title)
    return row


def _open_internship(row: dict[str, Any]) -> bool:
    """Un stage ouvert du catalogue partagé : ni privé, ni expiré (`expired_at`, 125)."""
    space = row.get("space") or ("internship" if row.get("kind") == "internship" else None)
    return space == "internship" and not row.get("private") and not row.get("expired")


def render(rows: list[Row]) -> str:
    lines = [
        "| Entreprise | Plateforme | Offres étudiantes à la source | En base (hors LinkedIn / "
        "Indeed) | dont étudiantes retrouvées | Couverture | LinkedIn / Indeed | Stages à la "
        "source | Stages ouverts dans Kairo (dont page carrière) | Note |",
        "|---|---|---:|---:|---:|---:|---:|---:|---:|---|",
    ]
    for row in rows:
        percent = "—" if row.percent is None else f"{row.percent} %"
        at_source = "n/d" if row.at_source is None else str(row.at_source)
        note = row.note + (
            f"{' ; ' if row.note else ''}{row.private} ajout(s) à la main" if row.private else ""
        )
        interns = "n/d" if row.interns_source is None else str(row.interns_source)
        lines.append(
            f"| {row.name} | {row.platform} | {at_source} | {row.direct} | {row.matched} | "
            f"{percent} | {row.copies} | {interns} | {row.interns_open} ({row.interns_direct}) | "
            f"{note} |"
        )
    return "\n".join(lines)


# --------------------------------------------------------------------------- #
# Lecture des sites
# --------------------------------------------------------------------------- #
def fingerprints(http: PoliteHttp, url: str) -> tuple[list[str], str]:
    """Plateformes dont la page carrière porte l'empreinte, et ce qu'il s'est passé."""
    try:
        response = http.get(url)
    except Blocked as exc:
        return [], str(exc)
    except Exception as exc:  # noqa: BLE001 — une page injoignable est un résultat d'audit
        return [], f"page injoignable ({type(exc).__name__})"
    if response.status_code != 200:
        return [], f"page carrière : HTTP {response.status_code}"
    html = response.text
    seen = [name for name, pattern in _FINGERPRINTS if pattern.search(html)]
    final_url = str(response.url)
    seen += [p for p, c in CONNECTORS.items() if p not in seen and c.detect(final_url, html)]
    return seen, ""


def platform_label(proven: list[str], seen: list[str], page_note: str) -> str:
    """Ce que l'audit sait de la plateforme : prouvée par son API, vue sur la page, ou
    inconnue. Une page qu'on n'a pas pu lire ne dit rien : la plateforme reste « non établie »."""
    if proven:
        on_page = ", empreinte sur la page" if set(proven) & set(seen) else ""
        return f"{' + '.join(proven)} (API vérifiée{on_page})"
    if seen:
        return f"{' / '.join(seen)} (empreinte sur la page)"
    return "non établie (page non lue)" if page_note else "site maison (aucune empreinte)"


def _greenhouse_listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    data = http.json(f"https://boards-api.greenhouse.io/v1/boards/{target.slug}/jobs")
    return [
        Stub(
            id=str(job.get("id")),
            title=str(job.get("title") or "").strip(),
            location=str((job.get("location") or {}).get("name") or ""),
            url=str(job.get("absolute_url") or ""),
        )
        for job in data.get("jobs") or []
    ]


def _ashby_listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    data = http.json(f"https://api.ashbyhq.com/posting-api/job-board/{target.slug}")
    return [
        Stub(
            id=str(job.get("id")),
            title=str(job.get("title") or "").strip(),
            location=str(job.get("location") or ""),
            url=str(job.get("jobUrl") or ""),
        )
        for job in data.get("jobs") or []
        if job.get("isListed", True)  # comme le collecteur (`ats._fetch_ashby`)
    ]


def _lever_listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    host = "api.eu.lever.co" if target.region == "eu" else "api.lever.co"
    data = http.json(f"https://{host}/v0/postings/{target.slug}", params={"mode": "json"})
    return [
        Stub(
            id=str(job.get("id")),
            title=str(job.get("text") or "").strip(),
            location=str((job.get("categories") or {}).get("location") or ""),
            url=str(job.get("hostedUrl") or ""),
        )
        for job in data or []
    ]


# Les fournisseurs que `sources/ats.py` lit lui-même : leur liste, par la même API.
_VENDOR_LISTINGS = {
    "greenhouse": _greenhouse_listing,
    "ashby": _ashby_listing,
    "lever": _lever_listing,
}


def source_listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    """Les annonces ouvertes d'un board (la liste, sans les détails)."""
    if target.provider in _VENDOR_LISTINGS:
        return _VENDOR_LISTINGS[target.provider](http, target)
    if target.provider not in CONNECTORS:
        raise NotImplementedError(f"l'audit ne sait pas lister un board {target.provider}")
    return CONNECTORS[target.provider].listing(http, target)


# --------------------------------------------------------------------------- #
# Lecture du catalogue (SELECT uniquement)
# --------------------------------------------------------------------------- #
def reference(path: Path = REFERENCE_PATH) -> list[dict[str, Any]]:
    with path.open(encoding="utf-8") as handle:
        return list((yaml.safe_load(handle) or {}).get("companies") or [])


def catalogue_sql(companies: list[dict[str, Any]]) -> str:
    """La requête de lecture du catalogue pour les entreprises de référence. D'une offre
    privée (ajoutée à la main par un compte) rien ne sort — ni compte, ni titre, ni adresse :
    seulement le fait qu'elle existe, pour le compteur du rapport."""
    pairs = sorted(
        {(company["name"], alias.lower()) for company in companies for alias in company["aliases"]}
    )
    values = ",\n  ".join(
        "('{}', '{}')".format(name.replace("'", "''"), alias.replace("'", "''"))
        for name, alias in pairs
    )
    return (
        "-- Audit de couverture : offres du catalogue des entreprises de référence.\n"
        "-- Lecture seule.\n"
        "with ref(name, alias) as (values\n  " + values + "\n)\n"
        "select r.name,\n"
        "       case when o.added_by is null then o.source else 'custom:manual' end as source,\n"
        "       case when o.added_by is null then o.title end as title,\n"
        "       case when o.added_by is null then o.kind end as kind,\n"
        "       case when o.added_by is null then o.space end as space,\n"
        "       (o.expired_at is not null) as expired,\n"
        "       case when o.added_by is null then o.url end as url,\n"
        "       (o.added_by is not null) as private\n"
        "from ref r join public.opportunity o on lower(o.company) = r.alias\n"
        "order by r.name, 2;\n"
    )


def catalogue_from_json(path: Path) -> dict[str, list[dict[str, Any]]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    rows = data.get("rows", data) if isinstance(data, dict) else data
    grouped: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        grouped.setdefault(row["name"], []).append(row)
    return grouped


def catalogue_from_db(companies: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    import db  # import tardif : l'audit d'une seule source n'a pas besoin de la base

    client = db.get_client()
    grouped: dict[str, list[dict[str, Any]]] = {}
    for company in companies:
        wanted = {alias.lower() for alias in company["aliases"]}
        rows: list[dict[str, Any]] = []
        for alias in company["aliases"]:
            page = 0
            while True:
                batch = (
                    client.table("opportunity")
                    .select("company,source,title,kind,space,url,added_by,expired_at")
                    .ilike("company", alias.replace("%", r"\%").replace("_", r"\_"))
                    .order("id")
                    .range(page * 1000, page * 1000 + 999)
                    .execute()
                    .data
                )
                rows.extend(batch)
                if len(batch) < 1000:
                    break
                page += 1
        grouped[company["name"]] = [
            {"source": "custom:manual", "title": None, "kind": None, "url": None, "private": True}
            if row.get("added_by") is not None  # offre privée : seul le fait qu'elle existe
            else {**row, "private": False, "expired": row.get("expired_at") is not None}
            for row in rows
            if str(row.get("company") or "").lower() in wanted
        ]
    return grouped


# --------------------------------------------------------------------------- #
# La passe
# --------------------------------------------------------------------------- #
def audit_company(
    http: PoliteHttp,
    company: dict[str, Any],
    targets: list[BoardTarget],
    catalogue: list[dict[str, Any]],
) -> Row:
    if company.get("probe", True):
        seen, page_note = fingerprints(http, company["careers_url"])
    else:  # site fermé aux robots (conditions d'utilisation, défi, pare-feu) : page non lue
        seen, page_note = [], "page carrière non lue (site fermé aux robots)"
    stubs: list[Stub] | None = None
    notes: list[str] = []
    verified: list[str] = []
    for target in targets:
        try:
            listed = source_listing(http, target)
        except Exception as exc:  # noqa: BLE001 — une source muette est un résultat d'audit
            notes.append(f"{target.source} : {type(exc).__name__}: {str(exc)[:90]}")
            continue
        verified.append(target.provider)
        if target.all_titles:  # board réservé aux étudiants : tout y compte
            for stub in listed:
                stub.student = True
        stubs = (stubs or []) + listed
        reserved = " — réservée au propriétaire" if target.owner_only else ""
        notes.append(f"{target.source} : {len(listed)} annonce(s) listée(s){reserved}")
    if stubs is not None:  # une annonce présente sur deux boards n'est comptée qu'une fois
        unique: dict[str, Stub] = {}
        for stub in stubs:
            unique.setdefault(posting_key(stub.url), stub)
        stubs = list(unique.values())
    row = coverage(company["name"], stubs, catalogue, campus=False)
    proven = list(dict.fromkeys(verified))
    row.platform = platform_label(proven, seen, page_note)
    on_page = [name for name in seen if name not in proven]
    if proven and on_page:
        notes.append(f"aussi vu sur la page : {', '.join(on_page)}")
    if not targets:
        notes.insert(0, f"NON COUVERT — {company.get('uncovered') or 'aucune source au registre'}")
    elif company.get("partial"):
        notes.insert(0, f"COUVERTURE PARTIELLE — {company['partial']}")
    if page_note:
        notes.append(page_note)
    row.note = " ; ".join(notes)
    return row


def main() -> None:
    ap = argparse.ArgumentParser(description="Audit de couverture des sources (lecture seule).")
    ap.add_argument("--print-sql", action="store_true", help="affiche la lecture du catalogue")
    ap.add_argument("--db-json", type=Path, help="résultat JSON de cette lecture")
    ap.add_argument("--db", action="store_true", help="lit le catalogue directement (SELECT)")
    ap.add_argument("--only", action="append", help="une entreprise de référence (répétable)")
    ap.add_argument("--label", default="audit", help="suffixe du rapport (avant, apres…)")
    ap.add_argument("--no-report", action="store_true", help="n'écrit pas le fichier de rapport")
    args = ap.parse_args()

    companies = reference()
    if args.print_sql:
        print(catalogue_sql(companies))
        return
    if args.only:
        wanted = {name.lower() for name in args.only}
        companies = [c for c in companies if c["name"].lower() in wanted]
    if args.db_json:
        catalogue = catalogue_from_json(args.db_json)
    elif args.db:
        catalogue = catalogue_from_db(companies)
    else:
        catalogue = {}
        print("(catalogue non lu : colonnes « en base » à zéro — voir --db-json / --db)")

    by_company: dict[str, list[BoardTarget]] = {}
    for target in registry.load_file():
        by_company.setdefault(target.name.lower(), []).append(target)

    rows: list[Row] = []
    with PoliteHttp() as http:
        for company in companies:
            names = {company["name"].lower(), *(alias.lower() for alias in company["aliases"])}
            targets = [t for name in sorted(names) for t in by_company.get(name, [])]
            row = audit_company(http, company, targets, catalogue.get(company["name"], []))
            rows.append(row)
            print(f"  · {row.name:<22} {row.platform[:38]:<38} source={row.at_source} "
                  f"base={row.direct} appariées={row.matched}")
        requests = sum(http.requests.values())

    table = render(rows)
    measured = [r for r in rows if r.at_source is not None]
    total_source = sum(r.at_source or 0 for r in measured)
    total_matched = sum(r.matched for r in measured)
    summary = (
        f"{len(measured)} entreprise(s) mesurée(s) sur {len(rows)} · "
        f"{total_matched} offre(s) étudiante(s) retrouvée(s) au catalogue sur {total_source} "
        f"à la source · {requests} requête(s) envoyée(s)"
    )
    print("\n" + table + "\n\n" + summary)
    if not args.no_report and not args.only:
        REPORT_DIR.mkdir(parents=True, exist_ok=True)
        out = REPORT_DIR / f"coverage-{date.today().isoformat()}-{args.label}.md"
        out.write_text(
            f"# Audit de couverture des sources — {date.today().isoformat()} ({args.label})\n\n"
            "Produit par `scraper/audit_coverage.py` (lecture seule ; méthode : docs/SOURCES.md).\n"
            "« Offres étudiantes » = stages, alternances, programmes et premiers postes, d'après "
            "la source elle-même quand elle le dit, sinon d'après le titre.\n\n"
            f"{summary}.\n\n{table}\n",
            encoding="utf-8",
        )
        print(f"\nRapport : {out.relative_to(ROOT.parent)}")


if __name__ == "__main__":
    main()
