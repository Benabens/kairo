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

from dataclasses import dataclass

from . import feasibility, top_firms
from . import signals as signals_reader

# Colonnes de `profile` lues par le classement (migrations 030 et 090).
PROFILE_COLUMNS = "work_countries,visa_countries,languages,study_level"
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

    @classmethod
    def from_profile(
        cls, row: dict | None, targets: top_firms.AccountTargets | None = None
    ) -> Ranker:
        seeker = feasibility.Seeker.from_profile(row)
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
        target = self.target(offer)
        ranked = feasibility.rerank(
            interest,
            base_reason,
            facts_of(offer),
            self.seeker,
            target=(target.name, target.tier) if target else None,
            space=str(offer.get("space") or "") or None,
        )
        return {
            "base_score": base_score,
            "base_reason": base_reason,
            "score": ranked.score,
            "score_reason": ranked.reason,
            "rank_version": self.version,
            "rank_flags": list(ranked.flags),
        }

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


# Fonction absente (migration 175 pas encore appliquée) : PostgREST, puis Postgres (même
# lecture que `db._function_missing`).
_MISSING_FUNCTION = ("PGRST202", "42883", "Could not find the function")


def target_rows(client, user_id: str) -> list[dict]:
    """La liste d'entreprises cibles du compte (`kairo_company_targets`, migration 175). Sans la
    migration : aucune. Toute autre panne remonte : un classement réécrit sans les cibles du
    compte le ferait reculer en silence jusqu'au recalcul suivant."""
    try:
        return client.rpc("kairo_company_targets", {"p_user": user_id}).execute().data or []
    except Exception as exc:  # noqa: BLE001 — APIError de postgrest, ou erreur du pilote
        text = f"{getattr(exc, 'code', '')} {exc}"
        if any(mark in text for mark in _MISSING_FUNCTION):
            return []
        raise


def load(client, user_id: str) -> Ranker:
    """Le classement du compte `user_id`, d'après sa ligne `profile` (vide = rien ne bouge) et
    SA liste d'entreprises cibles (vide = aucune : rien n'est posé d'office)."""
    targets = top_firms.for_account(top_firms.load(), target_rows(client, user_id))
    rows = (
        client.table("profile")
        .select(PROFILE_COLUMNS)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
        .data
    )
    return Ranker.from_profile(rows[0] if rows else None, targets)
