"""Client Supabase (service_role) + écritures idempotentes (Étape 3).

Le scraper écrit avec la clé service_role (bypass RLS) ; l'app lit via la clé
anon. Toutes les écritures d'opportunités passent par un upsert sur
`dedupe_hash` : relancer l'ingestion ne duplique jamais rien, et ne met à jour
une ligne que si un champ a réellement changé (score, raison, kind…).
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from supabase import Client, create_client

from dedupe import fuzzy_key, variant_note

ROOT = Path(__file__).resolve().parent

# Colonnes pilotées par l'ingestion. `deadline` et `scraped_at` n'en font PAS
# partie : absentes du CSV, elles gardent leur valeur en base (scraped_at est
# posé par le default now() à l'insertion).
OPPORTUNITY_COLUMNS = [
    "dedupe_hash",
    "space",
    "kind",
    "title",
    "company",
    "location",
    "remote",
    "url",
    "description",
    "salary_min",
    "salary_max",
    "currency",
    "source",
    "posted_at",
    "deadline",
    "starts_at",
    "ends_at",
    "score",
    "score_reason",
    "score_version",
    "rule_action",
    "rule_flags",
]

_SELECT_CHUNK = 80  # hashes par requête GET (longueur d'URL bornée)
_WRITE_CHUNK = 200  # lignes par POST

# Champs de contenu nullables : une re-scrape qui ne les fournit plus (date ou
# salaire disparus du listing) ne doit pas écraser une valeur connue par NULL.
_PRESERVE_IF_NONE = [
    "description", "salary_min", "salary_max", "currency", "posted_at", "deadline",
    "starts_at", "ends_at",
]


def get_client() -> Client:
    """Client service_role — lit SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (scraper/.env)."""
    load_dotenv(ROOT / ".env")
    url = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise SystemExit("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY manquants (scraper/.env).")
    return create_client(url, key)


@dataclass
class UpsertReport:
    inserted: int = 0
    updated: int = 0
    unchanged: int = 0
    errors: list[str] = field(default_factory=list)


def _chunks(items: list, size: int) -> list[list]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def _fetch_by(client: Client, column: str, values: list[str]) -> dict[str, dict]:
    """Lignes existantes indexées par `column` (colonnes comparées uniquement)."""
    out: dict[str, dict] = {}
    cols = ",".join(OPPORTUNITY_COLUMNS)
    for chunk in _chunks(values, _SELECT_CHUNK):
        res = client.table("opportunity").select(cols).in_(column, chunk).execute()
        for row in res.data:
            out[row[column]] = row
    return out


def _fetch_score_rows(client: Client, column: str, values: list[str]) -> list[dict]:
    """Charge uniquement les champs nécessaires pour réutiliser un scoring.

    Cette requête est volontairement séparée de ``_fetch_by`` : le scoring lit
    la base avant l'ingestion et n'a pas besoin de télécharger les descriptions
    (souvent volumineuses) de toutes les offres déjà connues.
    """
    out: list[dict] = []
    unique_values = list(dict.fromkeys(v for v in values if v))
    cols = "dedupe_hash,url,score,score_reason,score_version,kind,rule_action"
    for chunk in _chunks(unique_values, _SELECT_CHUNK):
        res = client.table("opportunity").select(cols).in_(column, chunk).execute()
        out.extend(res.data or [])
    return out


def _has_reusable_score(row: dict, accepted_versions: set[str]) -> bool:
    """Un 0 produit par les règles n'est pas un vrai scoring LLM réutilisable."""
    reason = str(row.get("score_reason") or "")
    return (
        row.get("score") is not None
        and row.get("score_version") in accepted_versions
        and not reason.startswith("[écarté par règles]")
    )


def fetch_scored_opportunities(
    client: Client,
    identities: list[tuple[str, str | None]],
    accepted_versions: set[str],
) -> tuple[dict[str, dict], dict[str, dict]]:
    """Retrouve les scores existants par hash puis, en secours, par URL.

    Le hash couvre le cas normal. L'URL rattrape une annonce dont le titre ou
    le lieu a légèrement changé depuis le run précédent. Les URL ne sont
    interrogées que pour les hashes inconnus afin de limiter les appels réseau.
    """
    hashes = [dedupe_hash for dedupe_hash, _ in identities]
    hash_rows = _fetch_score_rows(client, "dedupe_hash", hashes)
    known_hashes = {row["dedupe_hash"] for row in hash_rows}
    unmatched_urls = [
        url for dedupe_hash, url in identities if dedupe_hash not in known_hashes and url
    ]
    url_rows = _fetch_score_rows(client, "url", unmatched_urls)

    by_hash = {
        row["dedupe_hash"]: row
        for row in hash_rows
        if row.get("dedupe_hash") and _has_reusable_score(row, accepted_versions)
    }
    by_url = {
        row["url"]: row
        for row in url_rows
        if row.get("url") and _has_reusable_score(row, accepted_versions)
    }
    return by_hash, by_url


def _changed(prev: dict, new: dict) -> bool:
    return any(prev.get(c) != new.get(c) for c in OPPORTUNITY_COLUMNS)


def _merge(prev: dict, new: dict) -> dict:
    """Nouvelle version de la ligne, sans perdre les champs connus devenus None."""
    merged = dict(new)
    for c in _PRESERVE_IF_NONE:
        if merged.get(c) is None:
            merged[c] = prev.get(c)
    # Ne jamais dégrader un scoring LLM existant :
    # - run sans LLM (score vide) → score, raison, kind corrigé et espace
    #   restent ceux déjà en base ;
    # - offre re-DROPpée par les règles (score 0) alors qu'elle avait un vrai
    #   score LLM → on garde le scoring, seuls rule_action/rule_flags tracent le
    #   nouveau verdict des règles. Un score de REPLI (« [heuristique] », LLM
    #   indisponible) n'est pas une vraie note : il ne survit pas au verdict
    #   des règles (sinon une « Senior… » écartée reste affichée « provisoire »
    #   au milieu des pertinentes — les 6 lignes remises à 0 le 17/09).
    prev_reason = str(prev.get("score_reason") or "")
    real_score = prev.get("score") not in (None, 0) and not prev_reason.startswith("[heuristique]")
    redropped = new.get("rule_action") == "drop" and real_score
    if new.get("score") is None or redropped:
        for c in ("score", "score_reason", "score_version", "kind", "space"):
            if prev.get(c) is not None:
                merged[c] = prev[c]
    return merged


def _write(
    client: Client, rows: list[dict], report: UpsertReport, bucket: str, on_conflict: str
) -> None:
    """Upsert par lots ; en cas d'échec d'un lot, retombe ligne à ligne pour isoler."""
    for chunk in _chunks(rows, _WRITE_CHUNK):
        try:
            client.table("opportunity").upsert(chunk, on_conflict=on_conflict).execute()
        except Exception:
            for row in chunk:
                try:
                    client.table("opportunity").upsert(row, on_conflict=on_conflict).execute()
                except Exception as exc:  # noqa: BLE001 — on journalise, le run continue
                    # Cas rare : l'url de la ligne appartient déjà à une AUTRE
                    # ligne (contrainte unique). On réécrit sans toucher l'url.
                    if "opportunity_url_key" in str(exc) and "url" in row:
                        try:
                            retry = {k: v for k, v in row.items() if k != "url"}
                            client.table("opportunity").upsert(
                                retry, on_conflict=on_conflict
                            ).execute()
                            continue
                        except Exception as exc2:  # noqa: BLE001
                            exc = exc2
                    setattr(report, bucket, getattr(report, bucket) - 1)
                    report.errors.append(f"{row.get('title', '?')[:60]} — {exc}")


def upsert_opportunities(client: Client, rows: list[dict]) -> UpsertReport:
    """Upsert idempotent sur dedupe_hash. Ne réécrit que les lignes qui changent.

    Une même annonce peut revenir avec un titre ou un lieu reformulés (donc un
    hash différent) mais la même URL : ces lignes sont rapprochées par URL et
    mises à jour via un upsert sur `url` — sans ça, l'insert violerait la
    contrainte unique sur url à chaque run.
    """
    report = UpsertReport()
    existing = _fetch_by(client, "dedupe_hash", [r["dedupe_hash"] for r in rows])
    unmatched_urls = [
        r["url"] for r in rows if r["dedupe_hash"] not in existing and r.get("url")
    ]
    by_url = _fetch_by(client, "url", unmatched_urls) if unmatched_urls else {}

    new_rows: list[dict] = []
    changed_rows: list[dict] = []
    url_rows: list[dict] = []
    for row in rows:
        prev = existing.get(row["dedupe_hash"])
        if prev is None and row.get("url") in by_url:
            prev_url = by_url[row["url"]]
            merged = _merge(prev_url, row)
            if _changed(prev_url, merged):
                url_rows.append(merged)
            else:
                report.unchanged += 1
            continue
        if prev is None:
            new_rows.append(row)
        else:
            merged = _merge(prev, row)
            if _changed(prev, merged):
                changed_rows.append(merged)
            else:
                report.unchanged += 1

    report.inserted = len(new_rows)
    report.updated = len(changed_rows) + len(url_rows)
    _write(client, new_rows, report, "inserted", on_conflict="dedupe_hash")
    _write(client, changed_rows, report, "updated", on_conflict="dedupe_hash")
    _write(client, url_rows, report, "updated", on_conflict="url")
    return report


def merge_profile_from_db(client: Client, profile: dict) -> dict:
    """Réglages édités dans l'app (table profile) par-dessus profile.yaml.

    Seuls les champs couverts par la table (headline, keywords, exclusions,
    localisations, seuil) sont remplacés ; seniority_terms / exclude_locations
    restent pilotés par le YAML.
    """
    rows = (
        client.table("profile")
        .select("headline,keywords,exclude_keywords,locations,alert_threshold")
        .limit(1)
        .execute()
        .data
    )
    if not rows:
        return profile
    merged = dict(profile)
    for key, value in rows[0].items():
        if value not in (None, "", []):
            merged[key] = value
    return merged


def upsert_profile(client: Client, profile: dict) -> str:
    """Seed de la ligne unique `profile` depuis profile.yaml — insertion UNIQUEMENT
    si la ligne est absente. Une fois en base, l'app (réglages) fait foi : un run
    d'ingestion ne doit jamais écraser des réglages modifiés dans l'UI.
    """
    res = client.table("profile").select("id").limit(1).execute()
    if res.data:
        return "déjà en base — conservé (les réglages de l'app font foi)"
    client.table("profile").insert({
        "headline": str(profile.get("headline", "")).strip(),
        "keywords": list(profile.get("keywords", [])),
        "exclude_keywords": list(profile.get("exclude_keywords", [])),
        "locations": list(profile.get("locations", [])),
        "alert_threshold": int(profile.get("alert_threshold", 75)),
    }).execute()
    return "créé depuis profile.yaml"


def insert_scrape_run(client: Client, run: dict[str, Any]) -> str:
    """Journalise le run dans `scrape_run`, retourne son id."""
    res = client.table("scrape_run").insert(run).execute()
    return res.data[0]["id"]


# --------------------------------------------------------------------------- #
# Événements passés (hackathons / conférences) — purge sur ends_at, pas deadline
# --------------------------------------------------------------------------- #
EVENT_KINDS: tuple[str, ...] = ("hackathon", "conference")


def event_end_date(row: dict) -> str | None:
    """Fin effective d'un événement : `ends_at`, sinon `starts_at`. Jamais
    `deadline` (date limite de candidature — sémantique différente, et NULL pour
    la quasi-totalité des événements : l'ancien nettoyage `deadline < now` ne
    matchait donc jamais et les événements expirés s'accumulaient sans fin)."""
    return row.get("ends_at") or row.get("starts_at")


def fetch_expired_events(client: Client, cutoff_iso: str) -> list[dict]:
    """Événements terminés avant `cutoff_iso` (fin connue, sinon début) et NON
    suivis au kanban — candidats à la purge. Un événement sans aucune date
    n'expire jamais : rien n'est inventé."""
    tracked = {
        r["opportunity_id"]
        for r in client.table("application").select("opportunity_id").execute().data
    }
    rows = (
        client.table("opportunity")
        .select("id,kind,title,source,starts_at,ends_at")
        .in_("kind", list(EVENT_KINDS))
        .or_(f"ends_at.lt.{cutoff_iso},and(ends_at.is.null,starts_at.lt.{cutoff_iso})")
        .execute()
        .data
    )
    return [r for r in rows if r["id"] not in tracked]


def delete_opportunities(client: Client, ids: list[str]) -> int:
    """Supprime par lots de 100 ; retourne le nombre supprimé."""
    for i in range(0, len(ids), 100):
        client.table("opportunity").delete().in_("id", ids[i : i + 100]).execute()
    return len(ids)


# --------------------------------------------------------------------------- #
# Dédoublonnage flou (quasi-doublons : même titre + société + ville, URLs ≠)
# --------------------------------------------------------------------------- #
@dataclass
class DedupeReport:
    groups: int = 0          # groupes contenant des quasi-doublons
    merged: int = 0          # lignes supprimées (variantes fusionnées)
    kept_tracked: int = 0    # variantes conservées car suivies au kanban
    examples: list[str] = field(default_factory=list)


def _rank(row: dict, tracked: set[str]) -> tuple:
    """Meilleure occurrence : suivie d'abord, puis meilleur score, description la
    plus complète, présence d'une deadline réelle (départage stable par id)."""
    return (
        row["id"] in tracked,
        row["score"] if row["score"] is not None else -1,
        len(row.get("description") or ""),
        row.get("deadline") is not None,
        row["id"],
    )


def collapse_fuzzy_duplicates(client: Client, dry_run: bool = False) -> DedupeReport:
    """Fusionne les quasi-doublons en base par (titre + société + VILLE normalisés).

    Garde la meilleure occurrence, y appose une trace des libellés de lieu
    fusionnés, et supprime les autres — SAUF celles suivies au kanban (une
    `application` entraînerait la carte en cascade), jamais supprimées.

    `dry_run=True` (défaut de l'ingestion) : rien n'est écrit ni supprimé, le
    rapport dit ce qui fusionnerait. La suppression n'a lieu que sur demande
    explicite (`dedupe_cleanup.py --apply`).
    """
    cols = "id,title,company,location,description,score,deadline"
    rows: list[dict] = []
    page = 0
    while True:
        batch = (
            client.table("opportunity")
            .select(cols)
            .order("id")
            .range(page * 1000, page * 1000 + 999)
            .execute()
            .data
        )
        rows.extend(batch)
        if len(batch) < 1000:
            break
        page += 1

    tracked = {
        r["opportunity_id"]
        for r in client.table("application").select("opportunity_id").execute().data
    }

    groups: dict[tuple[str, str], list[dict]] = {}
    for r in rows:
        groups.setdefault(fuzzy_key(r["title"], r["company"], r.get("location")), []).append(r)

    report = DedupeReport()
    for members in groups.values():
        if len(members) < 2:
            continue
        winner = max(members, key=lambda r: _rank(r, tracked))
        losers = [m for m in members if m["id"] != winner["id"]]
        deletable = [m for m in losers if m["id"] not in tracked]
        report.kept_tracked += len(losers) - len(deletable)
        if not deletable:
            continue  # tous les autres sont suivis → on n'y touche pas

        report.groups += 1
        report.merged += len(deletable)
        if len(report.examples) < 12:
            report.examples.append(
                f"[{len(members)}] {winner['title'][:44]} @ {winner['company'][:22]} "
                f"— fusionne {[m['location'][:16] for m in deletable]}"
            )

        # Trace : lieux distincts des variantes fusionnées, apposés au gagnant.
        variant_locs = sorted(
            {m["location"].strip() for m in deletable if m.get("location")}
            - {(winner.get("location") or "").strip()}
        )
        if not dry_run:
            if variant_locs:
                new_desc = variant_note(winner.get("description"), variant_locs)
                client.table("opportunity").update({"description": new_desc}).eq(
                    "id", winner["id"]
                ).execute()
            ids = [m["id"] for m in deletable]
            for i in range(0, len(ids), 100):
                client.table("opportunity").delete().in_("id", ids[i : i + 100]).execute()

    return report
