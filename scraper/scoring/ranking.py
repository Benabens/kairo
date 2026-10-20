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


# Seul un stage profite d'une firme de tête : un poste salarié n'est pas ce qu'on cherche ici.
_TOP_FIRM_SPACES = frozenset({"internship"})


@dataclass(frozen=True, slots=True)
class Ranker:
    """Le classement d'UN compte : ce que son profil déclare, ses firmes de tête, et la
    version qui en découle."""

    seeker: feasibility.Seeker
    version: str
    firms: top_firms.AccountFirms | None = None

    @classmethod
    def from_profile(
        cls, row: dict | None, firms: top_firms.AccountFirms | None = None
    ) -> Ranker:
        seeker = feasibility.Seeker.from_profile(row)
        return cls(seeker, feasibility.version(seeker, firms.key if firms else ""), firms)

    def top_firm(self, offer: dict) -> str | None:
        """La firme de tête du compte qui publie ce stage, ou None."""
        if self.firms is None or str(offer.get("space") or "") not in _TOP_FIRM_SPACES:
            return None
        firm = self.firms.firm_of(offer.get("company"))
        return firm.name if firm else None

    def reading(
        self, base_score: int, base_reason: str | None, offer: dict, *, shown: int | None = None
    ) -> dict:
        """Colonnes d'`opportunity_user` pour une note d'intérêt : elle, et sa correction.

        `shown` : la note à corriger quand ce n'est pas celle de la ligne — la médiane des
        lectures de la même annonce (`rerank.plan_readings`). `base_score` reste celle de
        la ligne."""
        interest = base_score if shown is None else shown
        ranked = feasibility.rerank(
            interest, base_reason, facts_of(offer), self.seeker, top_firm=self.top_firm(offer)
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


def load(client, user_id: str) -> Ranker:
    """Le classement du compte `user_id`, d'après sa ligne `profile` (vide = rien ne bouge) et
    ses firmes de tête : la liste du propriétaire (son `profile.yaml`) quand le client agit
    pour lui, sinon le catalogue commun (`top_firms.yaml`)."""
    owner = bool(getattr(client, "kairo_is_owner", False)) and (
        getattr(client, "kairo_user_id", None) == user_id
    )
    firms = top_firms.for_account(top_firms.load(), top_firms.owner_list() if owner else [])
    rows = (
        client.table("profile")
        .select(PROFILE_COLUMNS)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
        .data
    )
    return Ranker.from_profile(rows[0] if rows else None, firms)
