"""Éligibilité d'un programme de recherche pour UN compte — déterministe, sans LLM.

Un programme de recherche (CONTEXT.md) a des **conditions d'éligibilité**, chacune citée mot
pour mot sur sa page officielle et déjà lue par le code (`research_read.py` : pays, années,
niveaux, établissements tirés de la citation). `judge` les confronte à ce que le compte a
déclaré (`profile` : école, pays d'inscription, nationalités, niveau, année d'études) :

- **non éligible** : une condition citée et le profil se contredisent ;
- **à vérifier**   : le profil est muet, l'école n'est pas un établissement reconnu, la
                     condition ne se lit pas, ou la page ne dit pas qui peut postuler ;
- **éligible**     : tout ce que la page exige est rempli, et elle dit que le programme est
                     ouvert à des étudiants comme lui (« open to students from all
                     universities », ou une condition d'établissement / de pays remplie).

Le droit au travail (visa) n'en fait pas partie : il reste à la règle du lieu
(`feasibility._place`). Rien ici ne lit un texte libre du compte au-delà du nom de son école,
comparé par égalité aux noms écrits au registre ; rien ne part dans un prompt ni un journal.

Le verdict s'écrit dans la lecture du compte, sous les colonnes de l'éligibilité des annonces
(`fit_verdict` : `ok` / `a_risque` / `hors_cible`, `fit_gaps` à la forme de `fit.Gap`) : la
fiche les affiche avec leurs citations.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

# Le type d'offre d'un programme de recherche (CONTEXT.md) : la seule écriture du littéral.
RESEARCH_KIND = "research_program"
ELIGIBLE, A_VERIFIER, NON_ELIGIBLE = "eligible", "a_verifier", "non_eligible"
# Le verdict sous les colonnes de l'éligibilité des annonces (fit.py).
FIT_VERDICT = {ELIGIBLE: "ok", A_VERIFIER: "a_risque", NON_ELIGIBLE: "hors_cible"}
_OK, _RISK, _OUT = "ok", "a_risque", "hors_cible"
_STATUS_OF = {_OK: "acquis", _RISK: "partiel", _OUT: "manquant"}

CONDITION_KINDS = (
    "open",  # ouvert aux étudiants d'autres universités / internationaux
    "home_institution",  # réservé aux étudiants d'un établissement
    "excluded_institution",  # fermé aux étudiants d'un établissement
    "enrolled_country",  # réservé aux étudiants inscrits dans un pays
    "citizenship",  # réservé aux citoyens (et résidents permanents) d'un pays
    "study_year",  # année d'études
    "graduation_year",
    "study_level",  # niveau (bachelor, master, doctorat)
    "study_stage",  # ex. dernière année de master
    "available_from",  # début imposé, confronté à la première disponibilité du compte
    "contract_type",  # alternance / contrat de professionnalisation dans l'espace stages
    # Programme réservé à un public que le profil ne dit pas (genre, minorité, première
    # génération…) : cité, jamais jugé — toujours « à vérifier », jamais « éligible » à lui seul.
    "restricted_group",
)


def norm_name(name: str | None) -> str:
    """Un nom d'établissement comparable : sans casse, accents, ponctuation ni espaces en trop."""
    text = unicodedata.normalize("NFKD", str(name or "")).encode("ascii", "ignore").decode()
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text.lower()).split())


@dataclass(frozen=True, slots=True)
class Institution:
    """Un établissement du registre : son identifiant, les noms qui le désignent exactement, son
    pays (ISO-2)."""

    id: str
    names: tuple[str, ...]
    country: str = ""

    @property
    def label(self) -> str:
        return self.names[0] if self.names else self.id


def recognize(school: str | None, institutions: dict[str, Institution]) -> str | None:
    """L'établissement du registre que désigne l'école déclarée, par égalité de nom normalisé ;
    None si aucun — jamais par ressemblance."""
    key = norm_name(school)
    if not key:
        return None
    for inst in institutions.values():
        if any(norm_name(n) == key for n in inst.names):
            return inst.id
    return None


@dataclass(frozen=True, slots=True)
class Condition:
    """Une condition d'éligibilité, citée et lue par le code. `readable` faux : la citation est
    vérifiée mais ses valeurs ne se lisent pas (elle reste « à vérifier », avec sa phrase)."""

    kind: str
    quote: str
    institutions: tuple[str, ...] = ()
    names: tuple[str, ...] = ()  # établissements cités que le registre ne connaît pas
    countries: tuple[str, ...] = ()
    residents: bool = False
    year_min: int | None = None
    year_min_sure: int | None = None  # au-delà de cette année, plus aucun doute
    year_max: int | None = None
    levels: tuple[str, ...] = ()
    readable: bool = True
    # Niveau : la phrase EXCLUT (« PhD students are not eligible ») — `levels` est alors ce qui
    # reste admis. Les phrases qui admettent s'additionnent, celles qui excluent s'imposent.
    negated: bool = False
    start: str = ""
    value: str = ""


def conditions_from(raw: list) -> list[Condition]:
    """Les conditions telles que le catalogue les range (`requirements.research.conditions`,
    `signals.eligibility`) → des `Condition`. Une entrée d'un genre inconnu est ignorée."""
    out: list[Condition] = []
    for item in raw or []:
        if not isinstance(item, dict) or item.get("kind") not in CONDITION_KINDS:
            continue
        out.append(
            Condition(
                kind=item["kind"],
                quote=str(item.get("quote") or ""),
                institutions=tuple(item.get("institutions") or ()),
                names=tuple(item.get("names") or ()),
                countries=tuple(item.get("countries") or ()),
                residents=bool(item.get("residents")),
                year_min=item.get("year_min"),
                year_min_sure=item.get("year_min_sure"),
                year_max=item.get("year_max"),
                levels=tuple(item.get("levels") or ()),
                readable=bool(item.get("readable", True)),
                negated=bool(item.get("negated")),
                start=str(item.get("start") or ""),
                value=str(item.get("value") or ""),
            )
        )
    return out


@dataclass(frozen=True, slots=True)
class Applicant:
    """Ce que le compte a déclaré et que l'éligibilité lit. Vide = inconnu, jamais supposé."""

    school: str = ""
    institution: str | None = None
    school_country: str = ""
    citizenships: frozenset[str] = frozenset()
    work_countries: frozenset[str] = frozenset()
    study_level: str | None = None
    study_year: int | None = None
    graduation_year: int | None = None
    earliest_start: str = ""
    # Le registre, pour nommer les établissements : hors de l'égalité et de l'empreinte.
    institutions: dict[str, Institution] = field(default_factory=dict, compare=False, hash=False)

    @classmethod
    def from_profile(cls, row: dict | None, institutions: dict[str, Institution]) -> Applicant:
        row = row or {}
        school = " ".join(str(row.get("school") or "").split())
        year = row.get("study_year")
        return cls(
            school=school,
            institution=recognize(school, institutions),
            school_country=str(row.get("school_country") or "").strip().upper(),
            citizenships=frozenset(
                str(c).strip().upper() for c in row.get("citizenships") or [] if str(c).strip()
            ),
            work_countries=frozenset(
                str(c).strip().upper() for c in row.get("work_countries") or [] if str(c).strip()
            ),
            study_level=row.get("study_level") or None,
            study_year=int(year) if isinstance(year, int) and year > 0 else None,
            graduation_year=(
                int(row["graduation_year"]) if isinstance(row.get("graduation_year"), int) else None
            ),
            earliest_start=str(row.get("earliest_start") or ""),
            institutions=institutions,
        )

    def institution_label(self, inst_id: str) -> str:
        inst = self.institutions.get(inst_id)
        return inst.label if inst else inst_id


@dataclass(frozen=True, slots=True)
class Verdict:
    status: str
    gaps: list[dict]

    @property
    def fit_verdict(self) -> str:
        return FIT_VERDICT[self.status]


def _gap(categorie: str, exigence: str, level: str, quote: str, note: str) -> dict:
    """Un écart à la forme de `fit.Gap.to_dict()` : la fiche les lit tous de la même façon."""
    return {
        "categorie": categorie,
        "exigence": exigence,
        "statut": _STATUS_OF[level],
        "citation": quote,
        "dur": True,
        "bloquant": level == _OUT,
        "note": note,
        "preavis": level == _RISK,
        "niveau": level,
    }


def country_name(code: str) -> str:
    """« Suisse » ; à défaut, le code."""
    from .feasibility import country_label  # import tardif : feasibility importe ce module

    return country_label(code)


# « en Suisse », « aux États-Unis », « au Canada » : le pays tel qu'on le dit dans une phrase.
_PLURAL = {"US", "NL", "AE"}
_MASCULINE = {"CA", "JP", "LU", "PT", "QA", "GB", "DK", "BR"}
_NO_ARTICLE = {"SG", "HK", "IL", "TW"}


def country_in(code: str) -> str:
    name = country_name(code)
    if code in _PLURAL:
        return f"aux {name}"
    if code in _MASCULINE:
        return f"au {name}"
    if code in _NO_ARTICLE:
        return f"à {name}"
    return f"en {name}"


def _countries_label(codes: tuple[str, ...]) -> str:
    names = [country_name(c) for c in codes]
    if len(names) > 4:
        return f"{', '.join(names[:3])} et {len(names) - 3} autres pays"
    return ", ".join(names[:-1]) + (" ou " if len(names) > 1 else "") + names[-1] if names else "?"


def _ordinal(year: int) -> str:
    return "1re année" if year == 1 else f"{year}e année"


def _names(cond: Condition, who: Applicant) -> str:
    labels = [who.institution_label(i) for i in cond.institutions] + list(cond.names)
    return ", ".join(labels) or "un établissement précis"


def _school(who: Applicant) -> tuple[str, str] | None:
    """(niveau, note) quand l'école ne se compare pas : absente, ou non reconnue."""
    if not who.school:
        return _RISK, "ton école n'est pas renseignée (Réglages › Études)"
    if who.institution is None:
        return (
            _RISK,
            f"ton école (« {who.school} ») n'est pas un établissement reconnu : à vérifier",
        )
    return None


def _home(cond: Condition, who: Applicant) -> tuple[str, str]:
    unknown = _school(who)
    if unknown:
        return unknown
    mine = f"toi : {who.institution_label(who.institution or '')}"
    if who.institution in cond.institutions:
        return _OK, mine
    if not cond.institutions:
        return _RISK, "établissement cité non reconnu : à vérifier"
    return _OUT, mine


def _excluded(cond: Condition, who: Applicant) -> tuple[str, str]:
    unknown = _school(who)
    if unknown:
        return unknown
    mine = f"toi : {who.institution_label(who.institution or '')}"
    if who.institution in cond.institutions:
        return _OUT, mine
    # Établissements cités que le registre ne connaît pas : comparés aux noms exacts de l'école
    # reconnue du compte — aucun égal, elle n'est pas exclue.
    own = who.institutions.get(who.institution or "")
    own_names = {norm_name(n) for n in (own.names if own else ())}
    if any(norm_name(n) in own_names for n in cond.names):
        return _OUT, mine
    return _OK, mine


def _citizenship(cond: Condition, who: Applicant) -> tuple[str, str]:
    wanted = set(cond.countries)
    if not who.citizenships:
        return _RISK, "ta nationalité n'est pas renseignée (Réglages › Études)"
    # La note dit si la nationalité de la personne figure, jamais laquelle : `fit_gaps` est rendu
    # au modèle d'un client par le MCP, et une nationalité ne va jamais dans un prompt (192).
    if cond.negated:
        # Fermé aux ressortissants de ces pays : une autre nationalité suffit.
        if who.citizenships - wanted:
            return _OK, "toi : une de tes nationalités n'est pas exclue"
        return _OUT, "toi : ta nationalité est exclue"
    if who.citizenships & wanted:
        return _OK, "toi : ta nationalité y figure"
    mine = "ta nationalité n'y figure pas"
    if cond.residents:
        # Un résident permanent travaille sans visa là où il réside : des pays sans visa
        # déclarés qui n'en contiennent aucun disent qu'il n'y réside pas.
        work = set(who.work_countries)
        if "EU" in work:
            from .geo import EU_EEA

            work |= EU_EEA
        if not who.work_countries or work & wanted:
            return _RISK, f"toi : {mine} — résident permanent ? à vérifier"
        return _OUT, f"toi : {mine}, sans droit d'y travailler sans visa"
    return _OUT, f"toi : {mine}"


def _enrolled(cond: Condition, who: Applicant) -> tuple[str, str]:
    if not who.school_country:
        return _RISK, "ton pays d'inscription n'est pas renseigné (Réglages › Études)"
    note = f"toi : inscrit {country_in(who.school_country)}"
    inside = who.school_country in cond.countries
    if cond.negated:  # « outside Japan » : inscrit ailleurs
        return (_OUT if inside else _OK), note
    return (_OK if inside else _OUT), note


def _years(cond: Condition, who: Applicant) -> tuple[str, str]:
    if who.study_year is None:
        return _RISK, "ton année d'études n'est pas renseignée (Réglages › Études)"
    year = who.study_year
    note = f"toi : {_ordinal(year)}"
    if _LEVEL_OF.get(who.study_level or "") in ("msc", "phd"):
        # Son année est celle de son master ou de son doctorat : ses années de bachelor sont
        # faites. Un plancher est rempli ; un plafond (« 2e ou 3e année ») reste à vérifier.
        label = f"toi : {_LEVEL_LABEL[_LEVEL_OF[who.study_level or '']]}, {_ordinal(year)}"
        return (_RISK, f"{label} — à vérifier") if cond.year_max is not None else (_OK, label)
    if (cond.year_min is not None and year < cond.year_min) or (
        cond.year_max is not None and year > cond.year_max
    ):
        return _OUT, note
    if cond.year_min_sure is not None and year < cond.year_min_sure:
        return _RISK, f"{note} — selon la date où l'on compte les années : à vérifier"
    return _OK, note


def _graduation(cond: Condition, who: Applicant) -> tuple[str, str]:
    if who.graduation_year is None:
        return _RISK, "ton année de diplôme n'est pas renseignée (Réglages › Études)"
    year = who.graduation_year
    ok = (cond.year_min is None or year >= cond.year_min) and (
        cond.year_max is None or year <= cond.year_max
    )
    return (_OK if ok else _OUT), f"toi : diplôme prévu en {year}"


def _available_from(cond: Condition, who: Applicant) -> tuple[str, str]:
    if not who.earliest_start:
        return _RISK, "ta première disponibilité n'est pas renseignée (Réglages)"
    return (
        (_OK, f"toi : disponible dès {who.earliest_start}")
        if who.earliest_start <= cond.start
        else (_OUT, f"toi : disponible dès {who.earliest_start}")
    )


def _contract_type(cond: Condition, who: Applicant) -> tuple[str, str]:
    if cond.value == "work_study":
        return _OUT, "alternance incompatible avec une recherche de stage"
    return _RISK, "type de contrat à vérifier"


def _study_stage(cond: Condition, who: Applicant) -> tuple[str, str]:
    if cond.value != "final_master":
        return _RISK, "étape du cursus à vérifier"
    level = _LEVEL_OF.get(who.study_level or "")
    if level is None or who.study_year is None:
        return _RISK, "ton niveau ou ton année d'études n'est pas renseigné (Réglages › Études)"
    note = f"toi : {_LEVEL_LABEL[level]}, {_ordinal(who.study_year)}"
    return ((_OK if level == "msc" and who.study_year >= 2 else _OUT), note)


def _restricted_group(cond: Condition, who: Applicant) -> tuple[str, str]:
    """Kairo ne connaît pas (et ne demande pas) le genre, l'origine ni le parcours d'un compte :
    la phrase est montrée, la personne tranche. Aucune valeur du profil n'entre ici."""
    return _RISK, "réservé à un public que Kairo ne connaît pas : à vérifier sur la page"


_LEVEL_LABEL = {"bsc": "bachelor", "msc": "master", "phd": "doctorat"}
# `bsc_final` (dernière année de bachelor) est un bachelor.
_LEVEL_OF = {"bsc": "bsc", "bsc_final": "bsc", "msc": "msc", "phd": "phd"}


def admitted_levels(conditions: list[Condition]) -> set[str] | None:
    """Les niveaux que les phrases de niveau lisibles admettent ensemble : l'union de celles qui
    admettent, privée de ce que les autres excluent ; None s'il n'y en a aucune."""
    readable = [c for c in conditions if c.kind == "study_level" and c.readable and c.levels]
    if not readable:
        return None
    admits = [set(c.levels) for c in readable if not c.negated]
    allowed = set().union(*admits) if admits else set(_LEVEL_LABEL)
    for c in readable:
        if c.negated:
            allowed &= set(c.levels)
    return allowed


def _level(cond: Condition, who: Applicant, allowed: set[str] | None = None) -> tuple[str, str]:
    level = _LEVEL_OF.get(who.study_level or "")
    if level is None:
        return _RISK, "ton niveau d'études n'est pas renseigné (Réglages)"
    note = f"toi : {_LEVEL_LABEL[level]}"
    if allowed is not None and level in allowed and level not in cond.levels:
        return _OK, f"{note} (admis par une autre phrase de la page)"
    ok = level in (allowed if allowed is not None else set(cond.levels))
    return (_OK if ok else _OUT), note


def _years_label(cond: Condition) -> str:
    lo, hi = cond.year_min, cond.year_max
    if lo is not None and hi is not None:
        return _ordinal(lo) if lo == hi else f"de la {_ordinal(lo)} à la {_ordinal(hi)}"
    if lo is not None:
        return f"{_ordinal(lo)} au moins"
    if hi is not None:
        return f"{_ordinal(hi)} au plus"
    return "?"


def _requirement(cond: Condition, who: Applicant) -> tuple[str, str]:
    """(catégorie, exigence) d'une condition, dite à la personne."""
    if cond.kind == "home_institution":
        return "etablissement", f"Réservé aux étudiants de {_names(cond, who)}"
    if cond.kind == "excluded_institution":
        return "etablissement", f"Fermé aux étudiants de {_names(cond, who)}"
    if cond.kind == "citizenship":
        who_ = "citoyens ou résidents permanents" if cond.residents else "ressortissants"
        where = _countries_label(cond.countries) if cond.countries else "certains pays"
        if cond.negated:
            return "nationalite", f"Fermé aux ressortissants : {where}"
        return "nationalite", f"Réservé aux {who_} : {where}"
    if cond.kind == "enrolled_country":
        where = _countries_label(cond.countries) if cond.countries else "certains pays"
        if cond.negated:
            return "inscription", f"Réservé aux étudiants inscrits hors : {where}"
        return "inscription", f"Réservé aux étudiants inscrits : {where}"
    if cond.kind == "study_year":
        return "annee", f"Année d'études : {_years_label(cond)}"
    if cond.kind == "graduation_year":
        return "annee_diplome", f"Année de diplôme : {_years_label(cond)}"
    if cond.kind == "study_level":
        levels = " ou ".join(_LEVEL_LABEL.get(lv, lv) for lv in cond.levels) or "?"
        if cond.negated:
            shut = [lbl for lv, lbl in _LEVEL_LABEL.items() if lv not in cond.levels]
            return "niveau", f"Niveau d'études : pas de {' ni de '.join(shut) or '?'}"
        return "niveau", f"Niveau d'études : {levels}"
    if cond.kind == "study_stage":
        return "niveau", "Dernière année de master"
    if cond.kind == "available_from":
        return "disponibilite", f"Disponible au début imposé : {cond.start}"
    if cond.kind == "contract_type":
        return "contrat", "Contrat en alternance / professionnalisation"
    if cond.kind == "restricted_group":
        return "public", "Réservé à un public précis (voir la phrase de la page)"
    return "ouverture", "Ouvert aux étudiants d'autres universités"


_RULES = {
    "home_institution": _home,
    "excluded_institution": _excluded,
    "citizenship": _citizenship,
    "enrolled_country": _enrolled,
    "study_year": _years,
    "graduation_year": _graduation,
    "study_level": _level,
    "study_stage": _study_stage,
    "available_from": _available_from,
    "contract_type": _contract_type,
    "restricted_group": _restricted_group,
}
_RANK = {_OUT: 0, _RISK: 1, _OK: 2}
_UNREADABLE = "Kairo ne sait pas lire cette condition : à vérifier sur la page"
# Une condition remplie qui dit aussi à qui le programme est ouvert.
_OPENS = {"open", "home_institution", "enrolled_country", "study_stage", "available_from"}


def judge(conditions: list[Condition], who: Applicant) -> Verdict:
    """Les conditions d'un programme, confrontées au profil du compte : le verdict, et les
    écarts du plus bloquant au rempli (ordre de la page à égalité)."""
    gaps: list[dict] = []
    opened = False
    allowed = admitted_levels(conditions)
    for cond in conditions:
        categorie, exigence = _requirement(cond, who)
        if cond.kind == "open":
            level, note = _OK, ""
        elif not cond.readable or cond.kind not in _RULES:
            level, note = _RISK, _UNREADABLE
        elif cond.kind == "study_level":
            level, note = _level(cond, who, allowed)
        else:
            level, note = _RULES[cond.kind](cond, who)
        opened = opened or (level == _OK and cond.kind in _OPENS)
        gaps.append(_gap(categorie, exigence, level, cond.quote, note))
    if not opened:
        gaps.append(
            _gap(
                "ouverture",
                "Ouvert aux étudiants d'autres universités ?",
                _RISK,
                "",
                "la page ne le dit pas : à vérifier",
            )
        )
    gaps.sort(key=lambda g: _RANK[g["niveau"]])
    levels = {g["niveau"] for g in gaps}
    if _OUT in levels:
        status = NON_ELIGIBLE
    elif _RISK in levels:
        status = A_VERIFIER
    else:
        status = ELIGIBLE
    return Verdict(status, gaps)
