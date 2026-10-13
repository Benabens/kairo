"""Une date d'études dans les options d'une liste maison : « 2028 », « June 2028 », « Spring
2028 », « January 2028 - July 2028 », « Before 2026 », « After 2030 ».

Les formulaires demandent la fin d'études de dix façons ; le profil la connaît (année, mois).
Trouver L'option qui contient cette date est un calcul, pas un jugement : pas de modèle.

Module pur : des libellés d'options, une année, un mois. Les saisons suivent le calendrier
universitaire : sans « Winter » dans la liste, Spring = janvier-juin, Summer = juillet-août,
Fall = septembre-décembre ; avec, Winter = janvier-février et Spring commence en mars.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_MONTHS = {
    name: i + 1
    for names in (
        ("january", "february", "march", "april", "may", "june", "july", "august", "september",
         "october", "november", "december"),
        ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"),
        ("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre",
         "octobre", "novembre", "décembre"),
    )
    for i, name in enumerate(names)
}  # fmt: skip
_MONTH = "|".join(sorted(_MONTHS, key=len, reverse=True))
_SEASON = r"spring|summer|fall|autumn|winter|printemps|été|automne|hiver"
_YEAR = r"(?<!\d)(20\d\d)(?!\d)"
# Un instant dans une option : « June 2028 », « Spring/Summer 2028 », « 2028 ».
_POINT = re.compile(
    rf"(?:(?P<month>{_MONTH})\.?\s+|(?P<seasons>(?:{_SEASON})(?:\s*/\s*(?:{_SEASON}))*)\s+)?{_YEAR}",
    re.I,
)
_BEFORE = re.compile(r"^\s*(before|earlier than|prior to|avant)\b", re.I)
_AFTER = re.compile(r"^\s*(after|later than|après)\b|\b(or later|and later|ou plus tard)\s*$", re.I)
_FAR = 10**6


@dataclass(frozen=True, slots=True)
class Period:
    """Mois couverts par une option (année × 12 + mois − 1), bornes comprises."""

    option: str
    start: int
    end: int

    def holds(self, when: int) -> bool:
        return self.start <= when <= self.end


def _season(name: str, year: int, winter: bool) -> tuple[int, int]:
    name = name.lower()
    if name in ("winter", "hiver"):
        return year * 12, year * 12 + 1
    if name in ("spring", "printemps"):
        return year * 12 + (2 if winter else 0), year * 12 + 5
    if name in ("summer", "été"):
        return year * 12 + 6, year * 12 + 7
    return year * 12 + 8, year * 12 + 11


def _points(text: str, winter: bool) -> list[tuple[int, int]]:
    out = []
    for m in _POINT.finditer(text):
        year = int(m.group(3))
        if m.group("month"):
            month = _MONTHS[m.group("month").lower()]
            out.append((year * 12 + month - 1, year * 12 + month - 1))
        elif m.group("seasons"):
            spans = [_season(s.strip(), year, winter) for s in m.group("seasons").split("/")]
            out.append((min(a for a, _ in spans), max(b for _, b in spans)))
        else:
            out.append((year * 12, year * 12 + 11))
    return out


def periods(options: list[str] | None) -> list[Period]:
    """Les options qui disent une date ou une période. « N/A », « Other », « Graduated » : pas
    une date, laissées de côté."""
    options = [str(o) for o in options or []]
    winter = any(re.search(r"\b(winter|hiver)\b", o, re.I) for o in options)
    out: list[Period] = []
    for option in options:
        points = _points(option, winter)
        if not points:
            continue
        start, end = min(a for a, _ in points), max(b for _, b in points)
        if _BEFORE.search(option):
            out.append(Period(option, -_FAR, start - 1))
        elif _AFTER.search(option):
            out.append(Period(option, end + 1, _FAR))
        else:
            out.append(Period(option, start, end))
    return out


def holding(options: list[str] | None, year: int, month: int | None) -> list[Period]:
    """Les options qui contiennent ce mois — ou, sans mois, l'année ENTIÈRE. La plus étroite
    d'abord. Vide : aucune option ne dit cette date (ou plusieurs s'en partagent l'année)."""
    found = periods(options)
    if month is None:
        return sorted(
            (p for p in found if p.start <= year * 12 and year * 12 + 11 <= p.end),
            key=lambda p: p.end - p.start,
        )
    when = year * 12 + month - 1
    return sorted((p for p in found if p.holds(when)), key=lambda p: p.end - p.start)


def within(options: list[str] | None, year: int) -> list[Period]:
    """Les options qui touchent cette année, dans l'ordre de la liste."""
    return [p for p in periods(options) if p.start <= year * 12 + 11 and year * 12 <= p.end]


def from_(options: list[str] | None, year: int, month: int) -> list[Period]:
    """Les options qui COMMENCENT à ce mois ou après, la plus proche d'abord (« le plus tôt où
    tu peux commencer, une fois diplômée »). Une option qui couvre toute l'année de cette date
    (une liste d'ANNÉES) la contient : c'est elle, quel que soit le mois."""
    when = year * 12 + month - 1
    whole = lambda p: p.start <= year * 12 and year * 12 + 11 <= p.end  # noqa: E731
    return sorted(
        (p for p in periods(options) if p.start >= when or whole(p)), key=lambda p: p.start
    )


def month_number(raw: object) -> int | None:
    """1 à 12 depuis « 9 », 9, « September », « sept. », « septembre »."""
    text = str(raw if raw is not None else "").strip().lower().rstrip(".")
    if text.isdigit():
        return int(text) if 1 <= int(text) <= 12 else None
    if len(text) < 3:
        return None
    hits = {n for name, n in _MONTHS.items() if name.startswith(text) or text.startswith(name)}
    return hits.pop() if len(hits) == 1 else None


def month_options(options: list[str] | None) -> dict[int, str] | None:
    """Une liste de MOIS — « January »… « December », « janvier »…, « 01 »… « 12 » : le mois
    (1 à 12) → son option. None : pas une liste de mois. Les douze y sont, chacun une fois ; au
    plus deux autres options (« Month », « Select… ») : une liste de jours ou d'années n'en est
    pas une."""
    found: dict[int, str] = {}
    others = 0
    for option in (str(o) for o in options or []):
        n = month_number(option)
        if n is None:
            others += 1
        elif n in found:
            return None
        else:
            found[n] = option
    return found if len(found) == 12 and others <= 2 else None


# Le format qu'un libellé demande pour une date : « (MM/YYYY) », « JJ/MM/AAAA », « YYYY-MM ».
_DAY, _MON, _YEAR4, _YEAR2 = r"(?:dd|jj)", r"mm", r"(?:yyyy|aaaa)", r"(?:yy|aa)"
_SEP = r"\s?([/.\-])\s?"
_FORMATS = (
    ("day", re.compile(rf"\b(?:{_DAY}{_SEP}{_MON}|{_MON}{_SEP}{_DAY}){_SEP}{_YEAR4}\b", re.I)),
    ("day", re.compile(rf"\b{_YEAR4}{_SEP}{_MON}{_SEP}{_DAY}\b", re.I)),
    ("month-year", re.compile(rf"\b{_MON}{_SEP}{_YEAR4}\b", re.I)),
    ("year-month", re.compile(rf"\b{_YEAR4}{_SEP}{_MON}\b", re.I)),
    ("month-yy", re.compile(rf"\b{_MON}{_SEP}{_YEAR2}\b", re.I)),
)


def asked_format(label: str) -> tuple[str, str] | None:
    """Le format de date que le libellé écrit en toutes lettres : (sa forme, son séparateur) —
    `day` (au jour près), `month-year`, `year-month`, `month-yy`. None : il n'en écrit aucun."""
    for shape, rx in _FORMATS:
        m = rx.search(label or "")
        if m:
            return shape, next(g for g in m.groups() if g)
    return None


def written(year: int, month: int, shape: str, sep: str) -> str:
    """Un mois et son année dans la forme demandée (`asked_format`)."""
    if shape == "year-month":
        return f"{year}{sep}{month:02d}"
    return f"{month:02d}{sep}{year % 100:02d}" if shape == "month-yy" else f"{month:02d}{sep}{year}"


MONTH_NAMES_FR = (
    "janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre",
    "octobre", "novembre", "décembre",
)  # fmt: skip
MONTH_NAMES_EN = (
    "January", "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December",
)  # fmt: skip
