"""Droit au travail et sponsoring PAR PAYS, d'après ce que le compte a déclaré.

Dans Réglages, chaque compte dit une fois les pays où il travaille sans visa et ceux où il lui
en faut un (`profile.work_countries` / `visa_countries`, migration 090 — les mêmes listes que
le classement). Pour une question de droit au travail ou de sponsoring :

- son profil candidat ne dit rien de ce pays → ces listes répondent (un citoyen français qui a
  déclaré le Royaume-Uni « avec visa » a besoin d'un sponsoring à Londres) ;
- son profil candidat dit le CONTRAIRE de ces listes → aucune des deux réponses n'est écrite :
  la question lui revient, avec la raison ;
- le pays n'est déclaré nulle part → rien ne change.

Module pur : des codes de pays, deux réponses. Jamais un modèle, jamais une nationalité
supposée, et rien ici ne va dans un prompt ni dans un journal.
"""

from __future__ import annotations

from dataclasses import dataclass

from apply import profile as prof
from scoring import feasibility

AUTHORIZED, SPONSORSHIP = "authorized", "sponsorship_required"
_WITHOUT_VISA = {AUTHORIZED: "yes", SPONSORSHIP: "no"}
_WITH_VISA = {AUTHORIZED: "no", SPONSORSHIP: "yes"}
_UNION = "EU"


def country_label(code: str) -> str:
    """Le pays tel qu'on le dit à la personne (« Royaume-Uni ») ; à défaut, son code."""
    return "l'Union européenne" if code == _UNION else feasibility.country_label(code)


@dataclass(frozen=True, slots=True)
class Settled:
    """La réponse retenue pour une question, et ce qu'il faut en dire à la personne."""

    answer: str | None
    why: str | None = None
    derived: bool = False
    """Tirée des pays déclarés, pas de sa réponse à cette question : « à vérifier »."""


@dataclass(frozen=True, slots=True)
class Rights:
    """Les pays déclarés par le compte, groupes développés (« EU » = ses États membres)."""

    work: frozenset[str] = frozenset()
    visa: frozenset[str] = frozenset()

    @classmethod
    def declared(cls, work: object, visa: object) -> Rights:
        """Depuis les deux colonnes de `profile` : mêmes codes, mêmes groupes que le classement."""
        seeker = feasibility.Seeker.from_profile({"work_countries": work, "visa_countries": visa})
        return cls(seeker.work, seeker.visa)

    def _side(self, countries: frozenset[str], country: str) -> bool:
        # « L'Union » n'est déclarée que si tous ses États membres le sont.
        return countries >= prof.EU_MEMBERS if country == _UNION else country in countries

    def of(self, country: str) -> dict[str, str] | None:
        """Ce que le compte a déclaré pour ce pays (ISO-2, ou « EU ») : les deux réponses, en
        « yes » / « no ». None : pas déclaré — ou déclaré des deux côtés, donc rien."""
        works, visa = self._side(self.work, country), self._side(self.visa, country)
        if works == visa:
            return None
        return dict(_WITHOUT_VISA if works else _WITH_VISA)

    def settle(self, key: str | None, country: str | None, answer: str | None) -> Settled:
        """Ce que vaut la réponse d'une question FERMÉE de droit au travail ou de sponsoring.

        `key` : le chemin du profil que vise la question (`work_authorization.<pays>.<quoi>`) ;
        `country` : le pays qu'elle vise vraiment ; `answer` : « Yes » / « No » du profil
        candidat, ou None. Toute autre question sensible ressort telle quelle."""
        what = (key or "").rsplit(".", 1)[-1]
        if not country or what not in (AUTHORIZED, SPONSORSHIP):
            return Settled(answer)
        mine = self.of(country)
        if mine is None:
            return Settled(answer)
        declared = "Yes" if mine[what] == "yes" else "No"
        where = country_label(country)
        if answer is None:
            visa = "avec visa" if mine[SPONSORSHIP] == "yes" else "sans visa"
            why = (
                f"Ton profil candidat ne dit rien pour ce pays : réponse tirée des pays que tu "
                f"as déclarés dans Réglages ({where} : {visa}). Vérifie-la."
            )
            return Settled(declared, why, derived=True)
        if answer == declared:
            return Settled(answer)
        return Settled(
            None,
            f"Ton profil se contredit pour ce pays ({where}) : la réponse de ton profil candidat "
            "ne s'accorde pas avec les pays que tu as déclarés dans Réglages (avec ou sans "
            "visa). Réponds ici, puis corrige l'un des deux.",
        )
