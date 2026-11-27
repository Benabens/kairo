"""La phrase lisible d'une offre dans le résumé du jour, tirée des FAITS — jamais la raison brute,
jamais d'IA : le type (`kind`), la période (titre), la ville (lieu), le visa (drapeaux du
classement `rank_flags` et préfixe de lieu écrit par `scoring.feasibility._place`, gabarit fixe),
l'entreprise cible (drapeau `entreprise:rêve|cible`), l'éligibilité à vérifier.

    « Stage d'été 2027, sans visa, dans tes entreprises cibles. »

La ville n'y est pas : la ligne du lieu (`place_of`) la dit juste au-dessus.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import date

from scoring.feasibility import (
    _COUNTRY_LABEL as COUNTRY_LABEL,  # noqa: PLC2701 — libellés du classement
)

KINDS = {"internship": "Stage", "job": "Poste", "program": "Programme"}

# Premier élément d'un lieu qui est un pays : la ville est le dernier (« Switzerland, Zurich »).
_COUNTRIES = {
    "switzerland",
    "suisse",
    "schweiz",
    "germany",
    "deutschland",
    "france",
    "united states",
    "united states of america",
    "usa",
    "us",
    "united kingdom",
    "uk",
    "netherlands",
    "ireland",
    "israel",
    "singapore",
    "canada",
    "australia",
    "spain",
    "italy",
    "austria",
    "belgium",
    "sweden",
    "denmark",
    "norway",
    "finland",
    "poland",
    "portugal",
    "japan",
    "india",
    "china",
    "hong kong",
    "luxembourg",
    "czech republic",
    "czechia",
    "remote",
}
_LE = {"Brésil", "Canada", "Danemark", "Royaume-Uni", "Japon", "Luxembourg", "Portugal", "Qatar"}
_LES = {"Émirats arabes unis", "États-Unis", "Pays-Bas"}
_BARE = {"Israël", "Singapour", "Hong Kong", "Taïwan"}
# « Suisse : sans visa », « Royaume-Uni : visa à obtenir[, sponsorisé par l'employeur] » (_place).
_PLACE = re.compile(r"(?:^|[·—;]\s*)([^:·—;]+?) : (sans visa|visa à obtenir)")
_TARGET_FLAGS = {"entreprise:rêve", "entreprise:cible"}

DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
MONTHS = [
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
]


def clean_title(title: str) -> str:
    """Espaces des parenthèses et doubles, capitales criées (« INTERN » → « Intern »), ponctuation
    pendante en fin de titre."""
    t = re.sub(r"\(\s+", "(", title or "")
    t = re.sub(r"\s+\)", ")", t)
    t = re.sub(r"\s{2,}", " ", t)
    t = re.sub(r"\b([A-Z]{4,})\b", lambda m: m.group(1)[0] + m.group(1)[1:].lower(), t)
    return t.strip().rstrip(",;:-–— ").strip()  # « …for University Students, » coupé par la source


def _latin(word: str) -> bool:
    return all(
        not ch.isalpha() or unicodedata.name(ch, "").startswith("LATIN") for ch in word
    ) and not any(ch.isdigit() for ch in word)


def city_of(location: str | None) -> str | None:
    """« Switzerland, Zurich » → Zurich ; « Cambridge, ENG, GB » → Cambridge ; écriture non
    latine, code postal, lieu vide → None (on n'écrit jamais une ville douteuse)."""
    parts = [p.strip() for p in (location or "").split(",") if p.strip()]
    if not parts:
        return None
    pick = parts[-1] if parts[0].lower() in _COUNTRIES else parts[0]
    if pick.lower() in _COUNTRIES or len(pick) < 2 or not _latin(pick):
        return None
    return pick


def with_article(country: str) -> str | None:
    """« pour » + pays : « la Suisse », « l'Allemagne », « le Royaume-Uni », « les États-Unis »,
    « Israël ». Un libellé que le classement n'écrit pas → None (pas de pays inventé)."""
    if country not in COUNTRY_LABEL.values():
        return None
    if country in _BARE:
        return country
    if country in _LES:
        return f"les {country}"
    if country in _LE:
        return f"le {country}"
    return f"l'{country}" if country[0] in "AEIOUÉÈÊÂ" else f"la {country}"


def visa_of(reason: str | None, flags: list[str] | tuple[str, ...]) -> tuple[str, str] | None:
    """(pays, besoin) : besoin ∈ « sans », « à obtenir », « sponsorisé ». None sans fait sûr."""
    m = _PLACE.search(reason or "")
    if not m:
        return None
    country = m.group(1).strip()
    if m.group(2) == "sans visa":
        return country, "sans"
    if "geo:visa" not in flags:
        return None
    return country, "sponsorisé" if "visa:sponsorisé" in flags else "à obtenir"


def period_of(title: str | None) -> str | None:
    t = title or ""
    summer = re.search(r"summer\s*(20\d\d)|(20\d\d)\s*summer|été\s*(20\d\d)", t, re.I)
    if summer:
        return f"d'été {next(g for g in summer.groups() if g)}"
    if re.search(r"off-?cycle", t, re.I):
        return "hors été"
    return None


def sentence_of(offer: dict) -> str:
    flags = list(offer.get("rank_flags") or [])
    s = KINDS.get(str(offer.get("kind") or ""), "Offre")
    period = period_of(offer.get("title"))
    if period and s != "Offre":
        s += f" {period}"
    visa = visa_of(offer.get("score_reason"), flags)
    if visa and visa[1] == "sans":
        s += ", sans visa"
    elif visa and visa[1] == "sponsorisé":
        s += ", visa pris en charge par l'employeur"
    elif visa:
        where = with_article(visa[0])
        s += f", visa à obtenir pour {where}" if where else ", visa à obtenir"
    if _TARGET_FLAGS & set(flags):
        s += ", dans tes entreprises cibles"
    if "eligibilite:à-vérifier" in flags:
        s += " ; vérifie que l'annonce t'est ouverte"
    return f"{s}."


def place_of(offer: dict) -> str:
    """Le lieu de la ligne : la ville, sinon le pays du classement, sinon rien."""
    city = city_of(offer.get("location"))
    if city:
        return city
    visa = visa_of(offer.get("score_reason"), list(offer.get("rank_flags") or []))
    return visa[0] if visa else ""


def day_label(d: date) -> str:
    return f"{DAYS[d.weekday()]} {d.day} {MONTHS[d.month - 1]}"


def deadline_of(offer: dict) -> date | None:
    raw = str(offer.get("deadline") or "")[:10]
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


def closing_label(deadline: date | None, today: date) -> str | None:
    """« Clôture aujourd'hui / demain / jeudi 26 novembre » ; None au-delà de 7 jours ou passée."""
    if deadline is None:
        return None
    days = (deadline - today).days
    if days < 0 or days > 7:
        return None
    if days == 0:
        return "Clôture aujourd'hui"
    if days == 1:
        return "Clôture demain"
    return f"Clôture {day_label(deadline)}"


def tier_of(score: int) -> str:
    """Mêmes paliers que l'app (`scoreColorVar`)."""
    return "hi" if score >= 90 else "mid" if score >= 75 else "low" if score >= 55 else "min"
