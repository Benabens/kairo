"""Faisabilité d'une offre pour UN compte — déterministe, sans LLM.

La note d'intérêt (celle de l'IA : le rôle plaît-il à ce profil ?) ne dit pas si le compte
peut réellement y aller. `rerank` la corrige avec ce que l'annonce dit d'elle-même
(`scoring/signals.py`) et ce que le compte déclare (`profile`) :

- lieu      pays où il travaille sans visa (`work_countries`) : rien ; pays où il partirait
            avec un visa (`visa_countries`) : forte pénalité ; ailleurs : quasi-exclusion.
            Une annonce qui dit sponsoriser lève l'essentiel de la pénalité ; une annonce qui
            dit ne pas sponsoriser ferme la porte ; lieu illisible : signalé, presque sans effet ;
- niveau    niveau demandé au-dessus de celui du compte : pénalité selon l'écart ;
            formulation ambiguë (« Student Researcher ») : signalée, presque sans effet ;
- langue    annonce écrite dans une langue que le compte ne déclare pas parler ; langue
            seulement suggérée par le titre : signalée, presque sans effet.

Un champ non déclaré éteint SA règle : profil vide = note inchangée. Les pénalités se
multiplient, et la raison les nomme avant celle de l'IA. Rien ici ne lit un texte libre du
compte et rien ne part dans un prompt.

`version` change quand le barème ou ces champs du profil changent : `rerank.py` sait alors
quelles lectures recalculer, sans jamais refaire une note d'IA.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass

from .geo import EU_EEA

# À incrémenter quand le barème ci-dessous change.
RANK_VERSION = "rank-v1"

LEVELS = {"highschool": 0, "bsc": 1, "bsc_final": 2, "msc": 3, "phd": 4}

# Lieu : (sans mot de l'annonce sur le visa, sponsoring proposé, sponsoring refusé).
_VISA_FACTORS = {None: 0.55, "offered": 0.85, "refused": 0.2}
_OUT_FACTORS = {None: 0.2, "offered": 0.55, "refused": 0.1}
_PLACE_UNKNOWN_FACTOR = 0.9
# Niveau demandé au-dessus de celui du compte, par nombre de crans d'écart.
_LEVEL_GAP_FACTORS = {1: 0.7, 2: 0.4, 3: 0.2}
_LEVEL_UNSURE_FACTOR = 0.85
_FOREIGN_LANGUAGE_FACTOR = 0.3
_LANGUAGE_UNSURE_FACTOR = 0.85

# Groupes acceptés dans `work_countries` / `visa_countries`.
_GROUPS: dict[str, frozenset[str]] = {"EU": EU_EEA, "UE": EU_EEA, "EEA": EU_EEA, "EEE": EU_EEA}

_COUNTRY_LABEL = {
    "AE": "Émirats arabes unis",
    "AT": "Autriche",
    "AU": "Australie",
    "BE": "Belgique",
    "BR": "Brésil",
    "CA": "Canada",
    "CH": "Suisse",
    "CN": "Chine",
    "CZ": "Tchéquie",
    "DE": "Allemagne",
    "DK": "Danemark",
    "ES": "Espagne",
    "FI": "Finlande",
    "FR": "France",
    "GB": "Royaume-Uni",
    "HK": "Hong Kong",
    "IE": "Irlande",
    "IL": "Israël",
    "IN": "Inde",
    "IT": "Italie",
    "JP": "Japon",
    "KR": "Corée du Sud",
    "LU": "Luxembourg",
    "NL": "Pays-Bas",
    "NO": "Norvège",
    "PL": "Pologne",
    "PT": "Portugal",
    "QA": "Qatar",
    "RO": "Roumanie",
    "RS": "Serbie",
    "SE": "Suède",
    "SG": "Singapour",
    "TW": "Taïwan",
    "US": "États-Unis",
}
_LANGUAGE_LABEL = {
    "ar": "arabe",
    "de": "allemand",
    "el": "grec",
    "en": "anglais",
    "es": "espagnol",
    "fr": "français",
    "he": "hébreu",
    "hi": "hindi",
    "it": "italien",
    "ja": "japonais",
    "ko": "coréen",
    "nl": "néerlandais",
    "pl": "polonais",
    "pt": "portugais",
    "ru": "russe",
    "sv": "suédois",
    "th": "thaï",
    "uk": "ukrainien",
    "zh": "chinois",
}
_LEVEL_LABEL = {"bsc_final": "dernière année de bachelor", "msc": "master", "phd": "doctorat"}
_QUOTE_IN_REASON = 48
# Marqueur technique en tête d'une raison (« [heuristique] », lu par l'app et par l'Inbox).
_TAG_RE = re.compile(r"^(\[[^\]]+\])\s*")


def _codes(values: object, *, upper: bool) -> frozenset[str]:
    out = set()
    for value in values if isinstance(values, (list, tuple, set, frozenset)) else ():
        code = str(value or "").strip()
        if code:
            out.add(code.upper() if upper else code.lower())
    return frozenset(out)


def _countries(values: object) -> frozenset[str]:
    out: set[str] = set()
    for code in _codes(values, upper=True):
        out |= _GROUPS.get(code, frozenset({code}))
    return frozenset(out)


@dataclass(frozen=True, slots=True)
class Seeker:
    """Ce qu'un compte déclare et que les règles lisent. Vide = aucune règle."""

    work: frozenset[str] = frozenset()
    visa: frozenset[str] = frozenset()
    languages: frozenset[str] = frozenset()
    level: str | None = None

    @classmethod
    def from_profile(cls, row: dict | None) -> Seeker:
        """Ligne `profile` d'un compte (colonnes de la migration 090 + `study_level`)."""
        row = row or {}
        level = row.get("study_level")
        return cls(
            work=_countries(row.get("work_countries")),
            visa=_countries(row.get("visa_countries")),
            languages=_codes(row.get("languages"), upper=False),
            level=level if level in LEVELS else None,
        )


def version(seeker: Seeker) -> str:
    """Empreinte du barème et des champs du profil lus par les règles."""
    payload = {
        "rank": RANK_VERSION,
        "work": sorted(seeker.work),
        "visa": sorted(seeker.visa),
        "languages": sorted(seeker.languages),
        "level": seeker.level,
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return f"{RANK_VERSION}-{hashlib.sha256(raw.encode('utf-8')).hexdigest()[:12]}"


@dataclass(frozen=True, slots=True)
class Reading:
    """La lecture d'une offre par un compte : note, raison lisible, drapeaux."""

    score: int
    reason: str
    flags: tuple[str, ...] = ()


def _place(signals: dict, seeker: Seeker) -> tuple[float, str | None, list[str]]:
    """(facteur, phrase, drapeaux) du lieu : le meilleur des pays de l'annonce."""
    countries = [c for c in signals.get("countries") or [] if isinstance(c, str)]
    if not seeker.work:
        return 1.0, None, []
    if not countries:
        # « In-Office », « Hybrid », « Remote » : on ne sait pas où. Signalé, presque sans effet.
        return _PLACE_UNKNOWN_FACTOR, "lieu non précisé", ["geo:inconnu"]
    allowed = next((c for c in countries if c in seeker.work), None)
    if allowed:
        return 1.0, f"{_COUNTRY_LABEL.get(allowed, allowed)} : sans visa", []
    sponsor = signals.get("sponsor") if signals.get("sponsor") in ("offered", "refused") else None
    with_visa = next((c for c in countries if c in seeker.visa), None)
    country = with_visa or countries[0]
    label = _COUNTRY_LABEL.get(country, country)
    factor = (_VISA_FACTORS if with_visa else _OUT_FACTORS)[sponsor]
    flags = ["geo:visa" if with_visa else "geo:hors-zone"]
    note = f"{label} : visa à obtenir" if with_visa else f"{label} : hors de tes pays"
    if sponsor == "offered":
        note += ", sponsorisé par l'employeur"
        flags.append("visa:sponsorisé")
    elif sponsor == "refused":
        note += ", que l'annonce dit ne pas sponsoriser"
        flags.append("visa:refusé")
    return factor, note, flags


def _level(signals: dict, seeker: Seeker) -> tuple[float, str | None, list[str]]:
    asked = signals.get("level")
    if seeker.level is None or asked not in _LEVEL_LABEL:
        return 1.0, None, []
    gap = LEVELS[asked] - LEVELS[seeker.level]
    if gap <= 0:
        return 1.0, None, []
    quote = " ".join(str(signals.get("level_quote") or "").split())
    cited = f" (« {quote} »)" if quote and len(quote) <= _QUOTE_IN_REASON else ""
    if signals.get("level_sure") is False:
        note = f"niveau à vérifier : {_LEVEL_LABEL[asked]} ?{cited}"
        return _LEVEL_UNSURE_FACTOR, note, ["niveau:à-vérifier"]
    note = f"niveau {_LEVEL_LABEL[asked]} demandé{cited}"
    return _LEVEL_GAP_FACTORS[min(gap, 3)], note, ["niveau:trop-haut"]


def _language(signals: dict, seeker: Seeker) -> tuple[float, str | None, list[str]]:
    lang = signals.get("lang")
    if not seeker.languages or not isinstance(lang, str) or lang in seeker.languages:
        return 1.0, None, []
    label = _LANGUAGE_LABEL.get(lang, lang)
    if signals.get("lang_sure") is False:
        # Quelques mots du titre seulement (« (m/w/d) », « Stage ») : signalé, presque sans effet.
        return _LANGUAGE_UNSURE_FACTOR, f"langue à vérifier : {label} ?", ["langue:à-vérifier"]
    return _FOREIGN_LANGUAGE_FACTOR, f"annonce en {label}", ["langue:non-parlée"]


def _assess(signals: dict | None, seeker: Seeker) -> tuple[float, list[str], list[str]]:
    """(facteur, phrases, drapeaux) : les trois règles, dans l'ordre lieu, niveau, langue."""
    factor = 1.0
    notes: list[str] = []
    flags: list[str] = []
    for rule in (_place, _level, _language):
        rule_factor, note, rule_flags = rule(signals or {}, seeker)
        factor *= rule_factor
        if note:
            notes.append(note)
        flags += rule_flags
    return factor, notes, flags


def factor(signals: dict | None, seeker: Seeker) -> float:
    """Ce qui resterait d'une note d'intérêt : 1 = rien ne s'oppose, 0,06 = Séoul en coréen.
    Sert à choisir quelles offres l'IA lit, avant toute note (`scoring/account.py`)."""
    return _assess(signals, seeker)[0]


def rerank(
    base_score: int, base_reason: str | None, signals: dict | None, seeker: Seeker
) -> Reading:
    """Note d'intérêt + faits de l'annonce + profil → la lecture du compte.

    Une note à 0 (offre écartée par les règles) reste telle quelle ; une offre notée ne tombe
    jamais à 0, palier réservé aux offres écartées."""
    base_reason = base_reason or ""
    if base_score <= 0:
        return Reading(base_score, base_reason)
    weight, notes, flags = _assess(signals, seeker)
    score = max(1, min(100, int(base_score * weight + 0.5)))
    if score != base_score:
        notes.append(f"intérêt {base_score}")
    tag = _TAG_RE.match(base_reason)
    body = base_reason[tag.end() :] if tag else base_reason
    reason = " — ".join(part for part in (" · ".join(notes), body) if part)
    return Reading(score, f"{tag.group(1)} {reason}" if tag else reason, tuple(flags))
