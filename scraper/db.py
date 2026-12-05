"""Client Supabase (service_role) + écritures idempotentes (Étape 3).

Le scraper écrit avec la clé service_role (bypass RLS) ; l'app lit via la clé
anon. Toutes les écritures d'opportunités passent par un upsert sur
`dedupe_hash` : relancer l'ingestion ne duplique jamais rien, et ne met à jour
une ligne que si un champ a réellement changé (score, raison, kind…).

Plusieurs comptes (docs/TENANCY.md) : `opportunity` est le CATALOGUE partagé —
les faits de l'annonce. La note, sa raison et le verdict des règles dépendent du
profil du lecteur : ils vont dans `opportunity_user` (module `personal`), pour le
compte au nom duquel le client agit. Les offres ajoutées à la main par un compte
(`added_by`) ne sont jamais touchées par l'ingestion.
"""

from __future__ import annotations

import functools
import hashlib
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from postgrest import ReturnMethod
from supabase import Client, ClientOptions, create_client

import local_secrets
import personal
import scan_memory
from dedupe import direct_posting, fuzzy_key, variant_note
from scoring import ranking
from scoring.eligibility import RESEARCH_KIND
from scoring.ranking import RANK_COLUMNS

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
    "base_score",
    "base_reason",
    "rank_version",
    "rank_flags",
]

# Les mêmes, par destination : faits de l'annonce (catalogue) / lecture du compte.
CATALOGUE_COLUMNS = [c for c in OPPORTUNITY_COLUMNS if c not in personal.PERSONAL_COLUMNS]
READING_COLUMNS = [c for c in OPPORTUNITY_COLUMNS if c in personal.PERSONAL_COLUMNS]

_SELECT_CHUNK = 80  # hashes par requête GET (longueur d'URL bornée)
_WRITE_CHUNK = 200  # lignes par POST

# Champs de contenu nullables : une re-scrape qui ne les fournit plus (date ou
# salaire disparus du listing) ne doit pas écraser une valeur connue par NULL.
_PRESERVE_IF_NONE = [
    "description",
    "salary_min",
    "salary_max",
    "currency",
    "posted_at",
    "deadline",
    "starts_at",
    "ends_at",
]


def get_client(acting_for: str | None = None) -> Client:
    """Client service_role — lit SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (scraper/.env).

    Il agit POUR UN COMPTE : `acting_for` (identifiant), sinon celui de `KAIRO_USER_EMAIL`,
    sinon le propriétaire (les scripts lancés sur le Mac de Ben et le scan quotidien sont
    les siens). Son identifiant part dans l'en-tête `x-kairo-user` : la vue `my_opportunity`
    rend alors SA lecture des offres, et `personal.write` écrit pour lui. Compte inconnu
    (`KAIRO_USER_EMAIL` sans compte Kairo) → le client marche pour le catalogue, et toute
    écriture personnelle échoue — jamais « à personne », jamais au propriétaire par défaut.

    Le propriétaire est celui que dit LA BASE (`kairo_owner_id()`, migration 030) : aucune
    variable d'environnement n'est requise pour le reconnaître (la CI n'a pas ALLOWED_EMAIL).
    """
    load_dotenv(ROOT / ".env")
    if not (os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY")):
        local_secrets.load()  # LaunchAgent du Mac : Bitwarden, dans le processus
    url = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise SystemExit("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY manquants (scraper/.env).")
    from scoring import routing  # import tardif : routing importe db

    origin = {"X-Client-Info": client_label()}
    client = create_client(url, key, options=ClientOptions(headers=origin))
    # Base coupée au démarrage (402, réseau) : le client reste créé — les workers continus ont
    # leur propre sommeil — et la raison voyage avec lui jusqu'au message de `personal.user_of`.
    down: str | None = None
    try:
        owner = owner_id(client)
    except DatabaseUnavailable as exc:
        owner, down = None, str(exc)
    named = (os.environ.get("KAIRO_USER_EMAIL") or "").strip().lower()
    user_id = acting_for or (routing.user_id_for(client, named) if named else owner)
    if user_id:
        client = create_client(
            url, key, options=ClientOptions(headers={**origin, "x-kairo-user": user_id})
        )
    client.kairo_user_id = user_id
    client.kairo_db_down = None if user_id else down
    # Seules les passes du propriétaire corrigent un fait du catalogue (kind, espace)
    # d'après un LLM : la notation d'un autre compte n'écrit que SA lecture.
    client.kairo_is_owner = bool(user_id) and user_id == owner
    return client


def client_label(env=os.environ) -> str:
    """Qui appelle, pour les journaux de la passerelle (`x-client-info`, regroupé par le
    garde-fou : `quota_guard.py --report`) : le service Railway (`kairo-scan`…), sinon le Mac."""
    name = env.get("RAILWAY_SERVICE_NAME") or "mac"
    return name if name.startswith("kairo-") else f"kairo-{name}"


class DatabaseUnavailable(RuntimeError):
    """La base ne répond pas (coupée pour quota — 402 —, réseau) : pas un compte inconnu."""


# Fonction absente (migration 030 non appliquée) : PostgREST PGRST202, Postgres 42883.
_MISSING_FUNCTION = {"PGRST202", "42883"}


def owner_id(client: Client) -> str | None:
    """Identifiant du compte du propriétaire, demandé à la base ; avant la migration 030
    (fonction absente), celui de l'adresse ALLOWED_EMAIL. None si aucun des deux.

    Une base qui refuse de répondre lève `DatabaseUnavailable` : avant le 05/12 l'erreur était
    avalée et un Supabase coupé (402) devenait « compte inconnu » dans l'e-mail d'échec."""
    from postgrest.exceptions import APIError

    from scoring import routing  # import tardif : routing importe db

    try:
        found = client.rpc("kairo_owner_id").execute().data
        if isinstance(found, str) and found:
            return found
    except APIError as exc:
        if exc.code not in _MISSING_FUNCTION:
            raise DatabaseUnavailable(f"base indisponible : {exc.message}") from exc
    except Exception as exc:  # noqa: BLE001 — réseau, DNS, délai : la base n'a pas répondu
        raise DatabaseUnavailable(f"base indisponible : {type(exc).__name__}") from exc
    email = routing.owner_email()
    return routing.user_id_for(client, email) if email else None


def update_offer(
    client: Client, opportunity_id: str, payload: dict, *, shared_fact: bool = False
) -> None:
    """Écrit le résultat d'une passe sur UNE offre : les faits de l'annonce au catalogue,
    le reste (note, éligibilité…) à la lecture du compte du client.

    Par défaut, les faits ne sont écrits que si le client agit pour le propriétaire : un
    kind ou un espace « corrigé » par la notation d'un autre compte ne modifie jamais le
    catalogue partagé (docs/TENANCY.md § 4). `shared_fact=True` : ce qui est LU dans
    l'annonce sans le profil (exigences citées mot pour mot) vaut pour tous les comptes.
    """
    facts, reading = personal.split(payload)
    if facts and (shared_fact or getattr(client, "kairo_is_owner", False)):
        client.table("opportunity").update(facts, returning=ReturnMethod.minimal).eq(
            "id", opportunity_id
        ).execute()
    if reading:
        personal.write(client, [{"opportunity_id": opportunity_id, **reading}])


@dataclass
class UpsertReport:
    inserted: int = 0
    updated: int = 0
    unchanged: int = 0
    # Dont, sans relecture : la mémoire du scan (scan_memory.py, migration 235).
    remembered: int = 0
    errors: list[str] = field(default_factory=list)


def _chunks(items: list, size: int) -> list[list]:
    return [items[i : i + size] for i in range(0, len(items), size)]


class StoredText:
    """Le texte d'une annonce tel qu'il est en base, connu par son empreinte seulement
    (`description_md5`, migration 233) : égal à un texte de même md5. Une ligne qui le garde
    (la source n'a pas redonné de texte) est écrite SANS sa colonne : la base garde ce texte,
    qui n'a jamais quitté la base. Un texte redonné identique, lui, repart tel quel avec
    l'écriture (envoyer ne coûte pas d'egress) : une ligne supprimée entre-temps et recréée
    par l'upsert le retrouve."""

    __slots__ = ("md5",)

    def __init__(self, md5: str) -> None:
        self.md5 = md5

    def __eq__(self, other: object) -> bool:
        if isinstance(other, StoredText):
            return self.md5 == other.md5
        if isinstance(other, str):
            return hashlib.md5(other.encode("utf-8", "surrogatepass")).hexdigest() == self.md5
        return NotImplemented

    def __hash__(self) -> int:
        return hash(self.md5)

    def __repr__(self) -> str:
        return f"StoredText({self.md5[:8]}…)"


def _texts(client: Client, ids: list[str]) -> dict[str, str | StoredText | None]:
    """Le texte de ces offres du catalogue — par son empreinte quand la base la donne
    (migration 233 absente : le texte lui-même, comme avant)."""
    out: dict[str, str | StoredText | None] = {}
    for chunk in _chunks(ids, _SELECT_CHUNK):
        if not getattr(client, "kairo_md5_missing", False):
            try:
                rows = (
                    (client.table("opportunity").select("id,description_md5").in_("id", chunk))
                    .execute()
                    .data
                )
            except Exception as exc:  # noqa: BLE001 — APIError de postgrest, ou erreur du pilote
                # Migration absente : le texte, désormais. Autre panne : le texte, cette fois.
                if ranking.column_missing(exc):
                    client.kairo_md5_missing = True  # type: ignore[attr-defined]
            else:
                for r in rows or []:
                    md5 = r["description_md5"]
                    out[r["id"]] = StoredText(md5) if md5 else None
                continue
        rows = client.table("opportunity").select("id,description").in_("id", chunk).execute().data
        out.update({r["id"]: r["description"] for r in rows or []})
    return out


def _fetch_by(client: Client, column: str, values: list[str]) -> dict[str, dict]:
    """Offres du CATALOGUE indexées par `column`, avec la lecture du compte du client
    (colonnes comparées + `id`). Les offres privées d'un compte ne se rapprochent jamais.

    Le texte de l'annonce n'est pas téléchargé : son empreinte suffit à dire s'il a changé
    (`StoredText`) — avant, chaque annonce revue par le scan ramenait son texte entier."""
    out: dict[str, dict] = {}
    cols = ",".join(["id", *(c for c in OPPORTUNITY_COLUMNS if c != "description")])
    for chunk in _chunks(values, _SELECT_CHUNK):
        res = (
            client.table(personal.VIEW)
            .select(cols)
            .in_(column, chunk)
            .is_("added_by", "null")
            .execute()
        )
        for row in res.data:
            out[row[column]] = row
    texts = _texts(client, [row["id"] for row in out.values()]) if out else {}
    for row in out.values():
        row["description"] = texts.get(row["id"])
    return out


def _function_missing(exc: Exception) -> bool:
    """PostgREST ne connaît pas la fonction appelée (PGRST202) : sa migration n'est pas là."""
    text = f"{getattr(exc, 'code', '')} {exc}"
    return "PGRST202" in text or "Could not find the function" in text


def _fetch_by_posting(client: Client, urls: list[str]) -> dict[str, dict]:
    """Offres du catalogue de même CLÉ D'ANNONCE que ces adresses, indexées par l'adresse
    donnée (`kairo_catalogue_by_url`, migration 105 : la règle de clé n'est écrite qu'en SQL).

    Dernier recours du rapprochement, après l'empreinte et l'adresse exacte : la même annonce
    sous une autre forme d'adresse (board Greenhouse → site de l'entreprise) ou dont
    l'empreinte a changé. Sans la migration (fonction absente) : rien, comme avant. Toute
    autre panne remonte : la taire ferait passer pour nouvelles des offres déjà au catalogue."""
    matches: list[dict] = []
    try:
        for chunk in _chunks(list(dict.fromkeys(urls)), _WRITE_CHUNK):
            found = client.rpc("kairo_catalogue_by_url", {"p_urls": chunk}).execute().data
            matches.extend(found or [])
    except Exception as exc:  # noqa: BLE001 — seule l'absence de la fonction est tolérée
        if not _function_missing(exc):
            raise
        return {}
    by_id = _fetch_by(client, "id", [m["id"] for m in matches]) if matches else {}
    return {m["url"]: by_id[m["id"]] for m in matches if m["id"] in by_id}


def _fetch_score_rows(client: Client, column: str, values: list[str]) -> list[dict]:
    """Charge uniquement les champs nécessaires pour réutiliser un scoring.

    Cette requête est volontairement séparée de ``_fetch_by`` : le scoring lit
    la base avant l'ingestion et n'a pas besoin de télécharger les descriptions
    (souvent volumineuses) de toutes les offres déjà connues.
    """
    out: list[dict] = []
    unique_values = list(dict.fromkeys(v for v in values if v))
    cols = (
        "dedupe_hash,url,score,score_reason,base_score,base_reason,rank_version,score_version,"
        "kind,rule_action"
    )
    for chunk in _chunks(unique_values, _SELECT_CHUNK):
        res = (
            client.table(personal.VIEW)
            .select(cols)
            .in_(column, chunk)
            .is_("added_by", "null")
            .execute()
        )
        out.extend(res.data or [])
    return out


def _has_reusable_score(row: dict, accepted_versions: set[str]) -> bool:
    """Vrai si la lecture porte une note d'INTÉRÊT de l'IA encore valable. Un 0 produit par
    les règles n'en est pas une, le 0 d'une copie cachée jamais notée non plus."""
    note, reason = ranking.interest(row)
    return (
        note is not None
        and row.get("score_version") in accepted_versions
        and not str(reason or "").startswith("[écarté par règles]")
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


def _changed(prev: dict, new: dict, columns: list[str] = OPPORTUNITY_COLUMNS) -> bool:
    """Vrai si une colonne FOURNIE diffère de la base : une colonne absente de la nouvelle
    ligne n'est pas écrite, donc pas comparée (une ligne sans classement ne « change » pas
    la note d'intérêt gardée en base)."""
    return any(prev.get(c) != new[c] for c in columns if c in new)


def _reading(row: dict) -> dict:
    """La lecture personnelle portée par une ligne mixte (colonnes fournies seulement)."""
    return {c: row[c] for c in READING_COLUMNS if c in row}


def _has_reading(row: dict) -> bool:
    """Vrai si la ligne porte une lecture personnelle (note, raison, verdict des règles)."""
    return any(row.get(c) not in (None, "", []) for c in READING_COLUMNS)


def _reading_kept(row: dict) -> bool:
    """Vrai si la lecture du compte porte une valeur que la vue ne rendrait pas sans elle :
    sa disparition changerait la décision (`""` compris ; des drapeaux vides valent l'absence,
    la vue rend `{}`). Mémoire du scan : une telle lecture effacée fait relire l'offre."""
    return any(row.get(c) not in (None, []) for c in READING_COLUMNS)


@functools.cache
def _decision_print() -> str:
    """Empreinte du code qui décide si une offre revue a changé (ce module, personal.py, les
    colonnes du classement) : la mémoire du scan n'est valable que pour lui et repart de zéro
    quand il change (une passe relit tout, une fois)."""
    text = Path(__file__).read_text() + Path(personal.__file__).read_text() + repr(RANK_COLUMNS)
    return hashlib.md5(text.encode()).hexdigest()


def source_is_public(source: str | None) -> bool:
    """Miroir de la liste blanche de `public.kairo_source_is_public` (migration 070) : pages
    carrières et sources maison seulement. Tout le reste est réservé au propriétaire.

    Miroir du PRÉFIXE seulement : une page carrière que le registre réserve au propriétaire
    (106) est fermée par la base, pas ici. Sans conséquence pour `_merge`, qui ne s'en sert
    que pour garder la version directe d'une offre : la visibilité se décide en base."""
    return (source or "").startswith(("ats:", "custom:"))


def _merge(prev: dict, new: dict) -> dict:
    """Nouvelle version de la ligne, sans perdre les champs connus devenus None."""
    merged = dict(new)
    # Une offre qui passe d'une source fermée (LinkedIn, Indeed) à une source ouverte
    # devient visible des autres comptes : le texte repris de la source fermée ne la suit
    # pas. Sans description dans la nouvelle version, elle reste vide jusqu'au prochain scan.
    opening = source_is_public(new.get("source")) and not source_is_public(prev.get("source"))
    for c in _PRESERVE_IF_NONE:
        if merged.get(c) is None and not (opening and c == "description"):
            merged[c] = prev.get(c)
    # L'inverse : une offre tenue d'une page carrière, revue par une REPRISE (LinkedIn,
    # Indeed) de la même annonce. La version directe reste la référence — sa source, son
    # adresse de candidature, son texte, ses dates. Seule la lecture du compte suit le scan.
    if source_is_public(prev.get("source")) and not source_is_public(new.get("source")):
        for c in CATALOGUE_COLUMNS:
            if c in prev:
                merged[c] = prev[c]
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
        # La note gardée reste entière : sa note d'intérêt et son classement la suivent
        # (sans eux, `personal.write` la prendrait pour une note brute à recalculer).
        for c in RANK_COLUMNS:
            if c in prev:
                merged[c] = prev[c]
    elif prev.get("base_score") is not None and (
        merged.get("base_score"),
        merged.get("base_reason"),
    ) == (prev["base_score"], prev.get("base_reason")):
        # Le scan rapporte la MÊME note d'intérêt (mémoire de scoring) : le classement en
        # base reste. Il a été calculé par `rerank.py` avec ce que le scan ne sait pas — les
        # doublons, les exigences lues depuis — et une copie cachée doit le rester.
        for c in ("score", "score_reason", "rank_version", "rank_flags"):
            if c in prev:
                merged[c] = prev[c]
    return merged


_URL_CONSTRAINTS = ("opportunity_url_key", "opportunity_catalog_url_key")


def _upsert(client: Client, rows: list[dict] | dict, key: str) -> list[dict]:
    """Upsert au catalogue qui ne relit que ce dont `_save_catalogue` a besoin (avant : chaque
    ligne écrite revenait en entier, texte de l'annonce compris)."""
    query = client.table("opportunity").upsert(rows, on_conflict=key)
    return query.select("id,dedupe_hash").execute().data


def _save_catalogue(
    client: Client, rows: list[dict], report: UpsertReport, bucket: str, key: str
) -> dict[str, str]:
    """Upsert des faits de l'annonce sur `key`, par lots ; en cas d'échec d'un lot, retombe
    ligne à ligne pour isoler. Retourne {dedupe_hash: id} des lignes réellement écrites."""
    columns = [*(["id"] if key == "id" else []), *CATALOGUE_COLUMNS]
    saved: dict[str, str] = {}

    def keep(data: list[dict] | None) -> None:
        for r in data or []:
            saved[r["dedupe_hash"]] = r["id"]

    # Un texte gardé tel qu'en base (`StoredText`) ne part pas : la base le garde. Ces lignes
    # vont dans des lots à part — dans un lot, une colonne absente d'une ligne y serait NULL.
    kept = [row for row in rows if isinstance(row.get("description"), StoredText)]
    sent = [row for row in rows if not isinstance(row.get("description"), StoredText)]
    for chunk in [*_chunks(sent, _WRITE_CHUNK), *_chunks(kept, _WRITE_CHUNK)]:
        # Seules les colonnes FOURNIES partent : une colonne absente garde sa valeur en base.
        payloads = [
            {c: row[c] for c in columns if c in row and not isinstance(row[c], StoredText)}
            for row in chunk
        ]
        try:
            keep(_upsert(client, payloads, key))
        except Exception:
            for row in payloads:
                try:
                    keep(_upsert(client, row, key))
                except Exception as exc:  # noqa: BLE001 — on journalise, le run continue
                    # Cas rare : l'url de la ligne appartient déjà à une AUTRE
                    # ligne (contrainte unique). On réécrit sans toucher l'url.
                    if any(name in str(exc) for name in _URL_CONSTRAINTS) and "url" in row:
                        try:
                            retry = {k: v for k, v in row.items() if k != "url"}
                            keep(_upsert(client, retry, key))
                            continue
                        except Exception as exc2:  # noqa: BLE001
                            exc = exc2
                    setattr(report, bucket, getattr(report, bucket) - 1)
                    report.errors.append(f"{row.get('title', '?')[:60]} — {exc}")
    return saved


def _save(
    client: Client,
    rows: list[dict],
    report: UpsertReport,
    bucket: str,
    key: str,
    *,
    readings: list[dict] | None = None,
) -> None:
    """Écrit des lignes mixtes : les faits de l'annonce dans le catalogue (upsert sur `key`),
    puis la lecture personnelle des lignes de `readings` (défaut : toutes) pour le compte
    du client. Une offre dont le catalogue n'a pas pu s'écrire ne reçoit pas de lecture."""
    saved = _save_catalogue(client, rows, report, bucket, key)
    notes = [
        {"opportunity_id": saved[row["dedupe_hash"]], **_reading(row)}
        for row in (rows if readings is None else readings)
        if row["dedupe_hash"] in saved
    ]
    personal.write(client, notes)


def _unconfirmed_reserved(client: Client, sources: set[str]) -> set[str]:
    """Parmi ces sources réservées au propriétaire, celles que la BASE ne tient pas pour
    fermées : migration 106 absente, registre pas encore synchronisé, base muette. Dans le
    doute la source est rendue — aucune de ses offres n'est écrite."""
    doubtful: set[str] = set()
    for source in sorted(sources):
        try:
            public = client.rpc("kairo_source_is_public", {"p_source": source}).execute().data
        except Exception:  # noqa: BLE001 — pas de réponse : pas de confirmation
            public = None
        if public is not False:
            doubtful.add(source)
    return doubtful


def upsert_opportunities(
    client: Client, rows: list[dict], *, reserved: set[str] | None = None
) -> UpsertReport:
    """Upsert idempotent sur dedupe_hash. Ne réécrit que les lignes qui changent.

    Une même annonce peut revenir avec un titre ou un lieu reformulés (donc un
    hash différent) mais la même URL : ces lignes sont rapprochées par URL et
    mises à jour par leur `id` — sans ça, l'insert violerait l'unicité de l'url
    dans le catalogue à chaque run. En dernier recours, par leur clé d'annonce
    (`_fetch_by_posting`) : la même annonce sous une autre forme d'adresse.

    Les offres d'une source réservée au propriétaire que la base ne confirme pas fermée ne
    sont pas écrites (`reserved` : ces sources, par défaut celles du fichier du registre).

    Les faits de l'annonce vont au catalogue ; la note, sa raison et le verdict
    des règles vont à la lecture du compte du client (`personal`). Chaque moitié
    n'est écrite que si ELLE a changé.
    """
    report = UpsertReport()
    # Sources que le fichier du registre réserve au propriétaire (106) : écrites seulement
    # si la base les tient pour fermées — sinon leurs offres entreraient OUVERTES. Retenues,
    # elles reviennent au scan suivant.
    if reserved is None:
        from sources.registry import reserved_sources  # import tardif : sources lit dedupe

        reserved = reserved_sources()
    doubtful = _unconfirmed_reserved(client, reserved & {str(r.get("source")) for r in rows})
    for source in sorted(doubtful):
        count = sum(1 for r in rows if r.get("source") == source)
        report.errors.append(
            f"{source} — {count} offre(s) retenue(s) : source réservée au propriétaire que la "
            "base ne tient pas pour fermée (migration 106, `registry_jobs.py sync`)"
        )
    rows = [r for r in rows if r.get("source") not in doubtful]
    if any(_has_reading(r) for r in rows):
        personal.user_of(client)  # compte inconnu : on refuse AVANT d'écrire quoi que ce soit
    # Offres que le scan rapporte comme à une passe où elles étaient inchangées, et que la base
    # dit intactes depuis : même décision (inchangée) sans les relire (scan_memory.py).
    memory = scan_memory.Memory.open(client, _decision_print())
    # Une empreinte rendue deux fois par ce lot avec deux contenus : ni sautée ni retenue.
    prints: dict[str, str | None] = {}
    for r in rows:
        fp = scan_memory.fingerprint(r, OPPORTUNITY_COLUMNS)
        prints[r["dedupe_hash"]] = fp if prints.get(r["dedupe_hash"], fp) == fp else None
    sure = {h: fp for h, fp in prints.items() if fp}
    hits = memory.unchanged(client, sure) if memory else {}
    existing = _fetch_by(client, "dedupe_hash", [h for h in prints if h not in hits])
    unmatched_urls = [
        r["url"]
        for r in rows
        if r["dedupe_hash"] not in existing and r["dedupe_hash"] not in hits and r.get("url")
    ]
    by_url = _fetch_by(client, "url", unmatched_urls) if unmatched_urls else {}
    still_unmatched = [url for url in unmatched_urls if url not in by_url]
    by_posting = _fetch_by_posting(client, still_unmatched) if still_unmatched else {}

    new_rows: list[dict] = []
    changed_rows: list[dict] = []
    url_rows: list[dict] = []
    # Lectures à écrire sans toucher au catalogue (seule la note a changé).
    reading_only: list[dict] = []
    # Offres du catalogue déjà reprises par une ligne de CE lot.
    claimed: set[str] = set()
    for row in rows:
        if row["dedupe_hash"] in hits:
            # Comme une ligne relue et trouvée inchangée (ou déjà reprise par ce lot).
            claimed.add(hits[row["dedupe_hash"]])
            report.unchanged += 1
            report.remembered += 1
            continue
        prev = existing.get(row["dedupe_hash"])
        by_hash = prev is not None
        if prev is None:
            prev = by_url.get(row.get("url")) or by_posting.get(row.get("url"))
        if prev is None:
            new_rows.append(row)
            continue
        if prev["id"] in claimed:
            # La même annonce rendue deux fois par ce scan (deux formes d'adresse, deux
            # empreintes) : la première fait foi. Les écrire toutes deux ferait basculer
            # la source, l'adresse et l'empreinte de l'offre à chaque passage.
            report.unchanged += 1
            continue
        claimed.add(prev["id"])
        merged = {**_merge(prev, row), "id": prev["id"]}
        facts = _changed(prev, merged, CATALOGUE_COLUMNS)
        reading = _changed(prev, merged, READING_COLUMNS)
        if not facts and not reading:
            report.unchanged += 1
            if memory and by_hash and (fp := prints[row["dedupe_hash"]]):
                memory.remember(row["dedupe_hash"], prev["id"], fp, _reading_kept(prev))
        elif not facts:
            reading_only.append(merged)
        else:
            merged["_reading_changed"] = reading
            (changed_rows if by_hash else url_rows).append(merged)

    report.inserted = len(new_rows)
    report.updated = len(changed_rows) + len(url_rows) + len(reading_only)
    _save(
        client,
        new_rows,
        report,
        "inserted",
        "dedupe_hash",
        readings=[r for r in new_rows if _has_reading(r)],
    )
    for bucket_rows, key in ((changed_rows, "dedupe_hash"), (url_rows, "id")):
        _save(
            client,
            bucket_rows,
            report,
            "updated",
            key,
            readings=[r for r in bucket_rows if r["_reading_changed"]],
        )
    personal.write(client, [{"opportunity_id": r["id"], **_reading(r)} for r in reading_only])
    if memory:
        memory.save()
        if memory.horizon is not None:
            print(
                f"   mémoire du scan : {report.remembered} offre(s) inchangée(s) sans relecture, "
                f"{len(memory.entries)} en mémoire"
            )
    return report


# Ce qui, dans scraper/profile.yaml, décrit BEN (sa recherche, ses entreprises, ses lieux) —
# le reste du fichier est du vocabulaire de règles, valable pour tout le monde.
_OWNER_PROFILE_KEYS = (
    "headline",
    "global_context",
    "domains",
    "priority_companies",
    "core_keywords",
    "keywords",
    "exclude_keywords",
    "locations",
    "exclude_locations",
)


def merge_profile_from_db(client: Client, profile: dict) -> dict:
    """Réglages édités dans l'app (table profile) par-dessus profile.yaml.

    Pour le propriétaire : seuls les champs couverts par la table (headline, keywords,
    exclusions, localisations, seuil) sont remplacés ; le reste vient de son YAML.

    Pour un AUTRE compte : profile.yaml est le profil de Ben. Rien de ce qui le décrit ne
    sert de base — ni ses mots-clés, ni ses entreprises prioritaires, ni son contexte : ils
    fausseraient la note de ce compte et finiraient dans ses prompts. Ce compte part d'un
    profil vide, rempli par SA ligne `profile` ; seul le vocabulaire des règles est gardé.
    """
    user_id = getattr(client, "kairo_user_id", None)
    if not getattr(client, "kairo_is_owner", False):
        profile = {
            k: ("" if isinstance(v, str) else type(v)()) if k in _OWNER_PROFILE_KEYS else v
            for k, v in profile.items()
        }
    if not user_id:
        return profile  # compte inconnu : aucun réglage à lire
    rows = (
        client.table("profile")
        .select("headline,keywords,exclude_keywords,locations,alert_threshold")
        .eq("user_id", user_id)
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
    """Seed du profil du compte du client depuis profile.yaml — insertion UNIQUEMENT
    si sa ligne est absente. Une fois en base, l'app (réglages) fait foi : un run
    d'ingestion ne doit jamais écraser des réglages modifiés dans l'UI.
    """
    user_id = personal.user_of(client)
    res = client.table("profile").select("id").eq("user_id", user_id).limit(1).execute()
    if res.data:
        return "déjà en base — conservé (les réglages de l'app font foi)"
    client.table("profile").insert(
        {
            "user_id": user_id,
            "headline": str(profile.get("headline", "")).strip(),
            "keywords": list(profile.get("keywords", [])),
            "exclude_keywords": list(profile.get("exclude_keywords", [])),
            "locations": list(profile.get("locations", [])),
            "alert_threshold": int(profile.get("alert_threshold", 75)),
        }
    ).execute()
    return "créé depuis profile.yaml"


def insert_scrape_run(client: Client, run: dict[str, Any]) -> str:
    """Journalise le run dans `scrape_run`, retourne son id."""
    res = client.table("scrape_run").insert(run).execute()
    return res.data[0]["id"]


# --------------------------------------------------------------------------- #
# Événements passés (hackathons / conférences) — purge sur ends_at, pas deadline
# --------------------------------------------------------------------------- #
EVENT_KINDS: tuple[str, ...] = ("hackathon", "conference")
# Programmes de recherche : leurs dates sont lues sur la page officielle par
# `research_programs.py read` (citation vérifiée, édition passée effacée) — ni les règles de
# `deadlines.py` ni `deadlines_llm.py` ne les écrivent à sa place.
SELF_DATED_KINDS: tuple[str, ...] = (RESEARCH_KIND,)
DEADLINE_SKIP_KINDS: tuple[str, ...] = EVENT_KINDS + SELF_DATED_KINDS


def event_end_date(row: dict) -> str | None:
    """Fin effective d'un événement : `ends_at`, sinon `starts_at`. Jamais
    `deadline` (date limite de candidature — sémantique différente, et NULL pour
    la quasi-totalité des événements : l'ancien nettoyage `deadline < now` ne
    matchait donc jamais et les événements expirés s'accumulaient sans fin)."""
    return row.get("ends_at") or row.get("starts_at")


def tracked_opportunity_ids(client: Client) -> set[str]:
    """Offres suivies au kanban par AU MOINS un compte (service_role : tous les comptes).
    Paginé : PostgREST plafonne une réponse à 1 000 lignes."""
    tracked: set[str] = set()
    page = 0
    while True:
        batch = (
            client.table("application")
            .select("opportunity_id")
            .order("id")
            .range(page * 1000, page * 1000 + 999)
            .execute()
            .data
        )
        tracked.update(r["opportunity_id"] for r in batch)
        if len(batch) < 1000:
            return tracked
        page += 1


def fetch_expired_events(client: Client, cutoff_iso: str) -> list[dict]:
    """Événements du catalogue terminés avant `cutoff_iso` (fin connue, sinon début) et
    suivis au kanban par AUCUN compte — candidats à la purge. Un événement sans aucune
    date n'expire jamais : rien n'est inventé. Une offre privée ne se purge jamais."""
    tracked = tracked_opportunity_ids(client)
    rows = (
        client.table("opportunity")
        .select("id,kind,title,source,starts_at,ends_at")
        .is_("added_by", "null")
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
    groups: int = 0  # groupes contenant des quasi-doublons
    merged: int = 0  # lignes supprimées (variantes fusionnées)
    kept_tracked: int = 0  # variantes conservées car suivies au kanban
    examples: list[str] = field(default_factory=list)


def _is_posting(row: dict) -> bool:
    """Annonce d'une page carrière identifiée par son numéro : un ATS liste chaque poste une
    fois, deux identifiants sont deux postes — elle n'est jamais fusionnée dans une autre."""
    return direct_posting(row.get("source"), row.get("url")) is not None


def _rank(row: dict, tracked: set[str]) -> tuple:
    """Meilleure occurrence : suivie d'abord, puis l'annonce d'une page carrière (la version
    directe est la référence), puis meilleur score, description la plus complète, présence
    d'une deadline réelle (départage stable par id)."""
    return (
        row["id"] in tracked,
        _is_posting(row),
        row["score"] if row["score"] is not None else -1,
        row.get("description_len", len(row.get("description") or "")),
        row.get("deadline") is not None,
        row["id"],
    )


def _fuzzy_candidates(client: Client) -> list[dict]:
    """Offres du catalogue qui PEUVENT appartenir à un groupe de quasi-doublons, sans leur texte.

    La base fait le premier tri (RPC `catalogue_fuzzy_candidates`, migration 231 : titre et
    société réduits à leurs lettres et chiffres, clé plus grossière que `fuzzy_key`) et ne
    renvoie que les offres concernées, avec la longueur de leur description. Avant : tout le
    catalogue, description comprise, à chaque ingestion (~70 Mo d'egress par appel).
    Migration absente : tout le catalogue, mais sans description, puis les descriptions des
    seules offres groupées."""
    try:
        return client.rpc("catalogue_fuzzy_candidates", {}).execute().data or []
    except Exception as exc:  # noqa: BLE001 — migration 231 pas encore appliquée
        if not _function_missing(exc):  # droits refusés, base en panne… : remonte
            raise
    rows: list[dict] = []
    page = 0
    while True:
        batch = (
            client.table(personal.VIEW)
            .select("id,title,company,location,score,deadline,source,url")
            .is_("added_by", "null")
            .order("id")
            .range(page * 1000, page * 1000 + 999)
            .execute()
            .data
        )
        rows.extend(batch)
        if len(batch) < 1000:
            break
        page += 1
    sizes: dict[tuple[str, str, str], int] = {}
    for r in rows:
        key = fuzzy_key(r["title"], r["company"], r.get("location"))
        sizes[key] = sizes.get(key, 0) + 1
    grouped = [r for r in rows if sizes[fuzzy_key(r["title"], r["company"], r.get("location"))] > 1]
    lengths: dict[str, int] = {}
    ids = [r["id"] for r in grouped]
    for i in range(0, len(ids), 100):
        for d in (
            client.table("opportunity")
            .select("id,description")
            .in_("id", ids[i : i + 100])
            .execute()
            .data
        ):
            lengths[d["id"]] = len(d.get("description") or "")
    return [{**r, "description_len": lengths.get(r["id"], 0)} for r in grouped]


def collapse_fuzzy_duplicates(client: Client, dry_run: bool = False) -> DedupeReport:
    """Fusionne les quasi-doublons du CATALOGUE par (titre + société + VILLE normalisés).

    Garde la meilleure occurrence, y appose une trace des libellés de lieu
    fusionnés, et supprime les autres — SAUF celles suivies au kanban par un
    compte, quel qu'il soit (une `application` entraînerait la carte en cascade),
    et SAUF les annonces d'une page carrière identifiées par leur numéro (deux
    numéros = deux postes). Les offres privées d'un compte ne sont jamais concernées.

    `dry_run=True` (défaut de l'ingestion) : rien n'est écrit ni supprimé, le
    rapport dit ce qui fusionnerait. La suppression n'a lieu que sur demande
    explicite (`dedupe_cleanup.py --apply`).
    """
    rows = _fuzzy_candidates(client)
    tracked = tracked_opportunity_ids(client)

    groups: dict[tuple[str, str], list[dict]] = {}
    for r in rows:
        groups.setdefault(fuzzy_key(r["title"], r["company"], r.get("location")), []).append(r)

    report = DedupeReport()
    for members in groups.values():
        if len(members) < 2:
            continue
        winner = max(members, key=lambda r: _rank(r, tracked))
        losers = [m for m in members if m["id"] != winner["id"]]
        # Jamais supprimées : une offre suivie au kanban, et une AUTRE annonce d'une page
        # carrière (même titre, même ville, autre numéro : c'est un autre poste).
        deletable = [m for m in losers if m["id"] not in tracked and not _is_posting(m)]
        report.kept_tracked += sum(m["id"] in tracked for m in losers)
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
                # Le texte du gagnant seulement, lu au moment d'y apposer la trace.
                desc = (
                    client.table("opportunity")
                    .select("description")
                    .eq("id", winner["id"])
                    .execute()
                    .data
                )
                new_desc = variant_note(desc[0]["description"] if desc else None, variant_locs)
                client.table("opportunity").update({"description": new_desc}).eq(
                    "id", winner["id"]
                ).execute()
            ids = [m["id"] for m in deletable]
            for i in range(0, len(ids), 100):
                client.table("opportunity").delete().in_("id", ids[i : i + 100]).execute()

    return report
