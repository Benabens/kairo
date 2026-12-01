"""Le classement d'un compte : d'une note d'intérêt à la lecture écrite en base.

Deux notes par lecture (`opportunity_user`, migration 092) :

- `base_score` / `base_reason`   la note d'intérêt, telle que l'IA l'a donnée (ou le 0 des
                                 règles). Jamais corrigée : c'est elle qu'on a payée ;
- `score` / `score_reason`       ce que l'app affiche et trie : la note d'intérêt corrigée
                                 par la faisabilité (`scoring/feasibility.py`).

Tout ce qui écrit une note passe par `Ranker.reading` : les deux notes partent ensemble,
avec `rank_version`. `rerank.py` rejoue ce calcul pour toutes les lectures d'un compte quand
le profil, le barème ou l'annonce a changé — sans jamais rappeler une IA.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, replace

from . import eligibility, feasibility, top_firms
from . import signals as signals_reader

# Colonnes de `profile` lues par le classement (migrations 030 et 090), et celles de
# l'éligibilité des programmes de recherche (192) — sans la migration, les premières seules.
BASE_PROFILE_COLUMNS = "work_countries,visa_countries,languages,study_level"
PROFILE_COLUMNS = (
    f"{BASE_PROFILE_COLUMNS},school,school_country,citizenships,study_year,graduation_year,"
    "earliest_start"
)
# Colonnes d'`opportunity_user` écrites par le classement, en plus de `score` / `score_reason`.
RANK_COLUMNS = ("base_score", "base_reason", "rank_version", "rank_flags")

# Une ligne cachée derrière la même annonce d'une autre source : note 0, comme une offre
# écartée (l'app la range sous « Écartées »), avec cette raison.
DUPLICATE_PREFIX = "[doublon]"
DUPLICATE_FLAG = "doublon"

_SOURCE_LABEL = {"linkedin": "LinkedIn", "indeed": "Indeed", "ats": "page carrières"}


def source_label(source: str | None) -> str:
    """« ats:greenhouse:stripe » → « page carrières » ; « custom:devpost » → « devpost » ;
    « jobspy:linkedin » comme « linkedin » → « LinkedIn »."""
    family, _, rest = str(source or "").partition(":")
    if family == "custom":
        return rest or "source maison"
    if family == "jobspy" and rest:
        family = rest
    return _SOURCE_LABEL.get(family, family or "autre source")


def interest(reading: dict) -> tuple[int | None, str | None]:
    """La note d'intérêt d'une lecture et sa raison — ce qu'il faut reprendre quand on veut
    « la note » d'une offre (mémoire de scoring, recalcul, compte-rendu), jamais `score` qui
    porte en plus la faisabilité.

    Lecture d'avant ce chantier (ni `base_score` ni `rank_version`) : sa note EST la note
    d'intérêt. Copie cachée jamais notée (`rank_version` posé, pas de `base_score`) : son 0
    n'est pas une note."""
    if reading.get("base_score") is not None:
        return reading["base_score"], reading.get("base_reason")
    if reading.get("rank_version") is None and reading.get("score") is not None:
        return reading["score"], reading.get("score_reason")
    return None, None


def stored_facts(offer: dict) -> dict | None:
    """Les faits du catalogue pour cette annonce, s'ils sont à jour (`rerank.py` les tient)."""
    stored = offer.get("signals")
    current = isinstance(stored, dict) and stored.get("v") == signals_reader.VERSION
    return stored if current else None


def facts_of(offer: dict) -> dict:
    """Les faits de l'annonce : ceux du catalogue s'ils sont à jour, sinon lus sur place
    (l'appelant a alors le texte de l'annonce sous la main : notation, ingestion)."""
    return stored_facts(offer) or signals_reader.read(offer)


@dataclass(frozen=True, slots=True)
class Ranker:
    """Le classement d'UN compte : ce que son profil déclare, ses entreprises cibles, et la
    version qui en découle."""

    seeker: feasibility.Seeker
    version: str
    targets: top_firms.AccountTargets | None = None
    # Empreinte des valeurs BRUTES lues (ligne `profile`, entreprises cibles) : `version` hache
    # le profil normalisé, l'éligibilité lit parfois le brut (« EEA » vs « EU », école citée
    # telle qu'écrite). Les empreintes de la passe 3 incrémentale (233) en dépendent.
    inputs: str = ""

    @classmethod
    def from_profile(
        cls,
        row: dict | None,
        targets: top_firms.AccountTargets | None = None,
        institutions: dict | None = None,
    ) -> Ranker:
        seeker = feasibility.Seeker.from_profile(row, institutions)
        return cls(seeker, feasibility.version(seeker, targets.key if targets else ""), targets)

    def target(self, offer: dict) -> top_firms.Target | None:
        """L'entreprise de la liste du compte qui publie cette offre, ou None."""
        return self.targets.target_of(offer.get("company")) if self.targets else None

    def reading(
        self, base_score: int, base_reason: str | None, offer: dict, *, shown: int | None = None
    ) -> dict:
        """Colonnes d'`opportunity_user` pour une note d'intérêt : elle, et sa correction.

        `shown` : la note à corriger quand ce n'est pas celle de la ligne — la médiane des
        lectures de la même annonce (`rerank.plan_readings`). `base_score` reste celle de
        la ligne."""
        interest = base_score if shown is None else shown
        ranked = feasibility.rerank(
            interest, base_reason, facts_of(offer), self.seeker, target=self.target(offer)
        )
        return {
            "base_score": base_score,
            "base_reason": base_reason,
            "score": ranked.score,
            "score_reason": ranked.reason,
            "rank_version": self.version,
            "rank_flags": list(ranked.flags),
        }

    def eligibility(self, offer: dict) -> dict | None:
        """Colonnes d'éligibilité d'un programme de recherche pour ce compte (`fit_verdict`,
        `fit_gaps`), d'après ses conditions lues (faits du catalogue) ; None si l'offre n'en a
        pas (pas un programme, ou page pas encore lue)."""
        facts = stored_facts(offer)
        raw = facts.get("eligibility") if facts else None
        if not isinstance(raw, list) or self.seeker.applicant is None:
            return None
        verdict = eligibility.judge(eligibility.conditions_from(raw), self.seeker.applicant)
        return {"fit_verdict": verdict.fit_verdict, "fit_gaps": verdict.gaps}

    def duplicate(self, kept: dict) -> dict:
        """Colonnes d'une ligne cachée derrière `kept`. Sa note d'intérêt n'est pas touchée."""
        title = " ".join(str(kept.get("title") or "").split())
        return {
            "score": 0,
            "score_reason": (
                f"{DUPLICATE_PREFIX} même annonce que « {title} » "
                f"({source_label(kept.get('source'))})"
            ),
            "rank_version": self.version,
            "rank_flags": [DUPLICATE_FLAG],
        }


# Fonction absente (migration pas encore appliquée) : PostgREST, puis Postgres.
_MISSING_FUNCTION = ("PGRST202", "42883", "Could not find the function")
# Colonne absente : Postgres (42703), puis PostgREST (PGRST204) — jamais une table absente.
_MISSING_COLUMN = ("42703", "PGRST204")


def function_missing(exc: Exception) -> bool:
    """La base ne connaît pas la fonction appelée : sa migration n'est pas là."""
    text = f"{getattr(exc, 'code', '')} {exc}"
    return any(mark in text for mark in _MISSING_FUNCTION)


def column_missing(exc: Exception) -> bool:
    """La base ne connaît pas une colonne demandée : sa migration n'est pas là."""
    text = f"{getattr(exc, 'code', '')} {exc}"
    return any(mark in text for mark in _MISSING_COLUMN) or bool(
        re.search(r"column \S+ does not exist", text)
    )


def institutions() -> dict:
    """Les établissements du registre des programmes de recherche (reconnaître l'école d'un
    compte). Registre illisible : aucun — l'éligibilité dit alors « à vérifier »."""
    from sources.research import RegistryError, load_registry

    try:
        return load_registry().institutions
    except (OSError, RegistryError):
        return {}


def profile_row(client, user_id: str) -> dict | None:
    """La ligne `profile` du compte, colonnes de l'éligibilité comprises quand la base les a."""
    for columns in (PROFILE_COLUMNS, BASE_PROFILE_COLUMNS):
        try:
            rows = (
                client.table("profile")
                .select(columns)
                .eq("user_id", user_id)
                .limit(1)
                .execute()
                .data
            )
        except Exception as exc:  # noqa: BLE001 — APIError de postgrest, ou erreur du pilote
            if columns == PROFILE_COLUMNS and column_missing(exc):
                continue
            raise
        return rows[0] if rows else None
    return None


def target_rows(client, user_id: str) -> list[dict]:
    """La liste d'entreprises cibles du compte (`kairo_company_targets`, migration 175). Sans la
    migration : aucune. Toute autre panne remonte : un classement réécrit sans les cibles du
    compte le ferait reculer en silence jusqu'au recalcul suivant."""
    try:
        return client.rpc("kairo_company_targets", {"p_user": user_id}).execute().data or []
    except Exception as exc:  # noqa: BLE001 — APIError de postgrest, ou erreur du pilote
        if function_missing(exc):
            return []
        raise


def load(client, user_id: str) -> Ranker:
    """Le classement du compte `user_id`, d'après sa ligne `profile` (vide = rien ne bouge) et
    SA liste d'entreprises cibles (vide = aucune : rien n'est posé d'office)."""
    row, rows = profile_row(client, user_id), target_rows(client, user_id)
    targets = top_firms.for_account(top_firms.load(), rows)
    raw = json.dumps([row, rows], sort_keys=True, default=str, ensure_ascii=False)
    inputs = hashlib.sha256(raw.encode()).hexdigest()[:16]
    return replace(Ranker.from_profile(row, targets, institutions()), inputs=inputs)
