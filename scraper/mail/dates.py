"""La date (et l'heure) écrite dans les mots qu'un message cite — un calcul, jamais un pari.

Le modèle recopie les mots (« by October 25 at 11:59 PM EST ») ; ce module les lit. Rien n'est
complété au hasard :
- sans année, la date est la prochaine occurrence à partir du jour de réception (une date
  passée de moins d'un mois reste dans l'année : « ton entretien du 18 octobre ») ;
- un jour de semaine seul est le prochain après la réception ; le même jour de semaine que la
  réception est ambigu (aujourd'hui ? dans une semaine ?) : rien ;
- un délai (« within 7 days », « you have one week », « tu as une semaine », « valid for 72
  hours ») se compte à partir de la réception ;
- jour et mois numériques qui peuvent s'échanger (03/04) : rien ; jour de semaine qui contredit
  la date : rien ;
- l'heure est lue dans le fuseau écrit (EST, CET, GMT…), sinon dans celui du compte.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from mail.text import fold, squash

ACCOUNT_TZ = ZoneInfo("Europe/Zurich")


@dataclass(frozen=True, slots=True)
class When:
    day: date  # le jour écrit (dans le fuseau écrit, sinon celui du compte)
    at: datetime | None = None  # l'instant, quand l'heure est dite (UTC)


_MONTHS = {
    **{m: i + 1 for i, m in enumerate((
        "january", "february", "march", "april", "may", "june", "july", "august", "september",
        "october", "november", "december"))},
    **{m: i + 1 for i, m in enumerate((
        "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"))},
    "sept": 9,
    **{m: i + 1 for i, m in enumerate((
        "janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre",
        "octobre", "novembre", "decembre"))},
    "janv": 1, "fevr": 2, "fev": 2, "avr": 4, "juil": 7, "dec": 12,
}  # fmt: skip
_MONTH = "|".join(sorted(_MONTHS, key=len, reverse=True))
_WEEKDAYS = {
    **{d: i for i, d in enumerate(("monday", "tuesday", "wednesday", "thursday", "friday",
                                   "saturday", "sunday"))},
    **{d: i for i, d in enumerate(("mon", "tue", "wed", "thu", "fri", "sat", "sun"))},
    "tues": 1, "thur": 3, "thurs": 3,
    **{d: i for i, d in enumerate(("lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi",
                                   "dimanche"))},
}  # fmt: skip
_WEEKDAY = "|".join(sorted(_WEEKDAYS, key=len, reverse=True))
_NUMBERS = {
    "one": 1, "a": 1, "an": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
    "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "fourteen": 14, "twenty": 20,
    "thirty": 30, "un": 1, "une": 1, "deux": 2, "trois": 3, "quatre": 4, "cinq": 5, "sept": 7,
    "huit": 8, "neuf": 9, "dix": 10, "douze": 12, "quinze": 15, "vingt": 20, "trente": 30,
}  # fmt: skip
_COUNT = r"(\d{1,3}|" + "|".join(sorted(_NUMBERS, key=len, reverse=True)) + r")"

_ZONES = {
    "utc": "UTC", "gmt": "UTC", "z": "UTC", "bst": "Europe/London", "uk time": "Europe/London",
    "cet": "Europe/Paris", "cest": "Europe/Paris", "mez": "Europe/Paris",
    "est": "America/New_York", "edt": "America/New_York", "et": "America/New_York",
    "cst": "America/Chicago", "cdt": "America/Chicago", "ct": "America/Chicago",
    "pst": "America/Los_Angeles", "pdt": "America/Los_Angeles", "pt": "America/Los_Angeles",
    "sgt": "Asia/Singapore", "hkt": "Asia/Hong_Kong", "jst": "Asia/Tokyo",
    "aest": "Australia/Sydney", "aedt": "Australia/Sydney",
}  # fmt: skip
_ZONE_AFTER = re.compile(
    r"\s*\(?("
    + "|".join(sorted((re.escape(z) for z in _ZONES), key=len, reverse=True))
    + r")(?![a-z])"
)

_ISO = re.compile(r"(?<!\d)(20\d\d)-(\d{1,2})-(\d{1,2})(?!\d)")
_NUMERIC = re.compile(r"(?<![\d/.])(\d{1,2})[/.](\d{1,2})[/.](20\d\d)(?![\d/.])")
_MONTH_FIRST = re.compile(
    rf"(?<![a-z])({_MONTH})\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?(?:,?\s+(20\d\d))?(?![\d:])"
)
_DAY_FIRST = re.compile(
    rf"(?<![\d:])(\d{{1,2}})(?:st|nd|rd|th|er)?\s+(?:of\s+)?({_MONTH})\.?(?![a-z])(?:,?\s+(20\d\d))?"
)
_WEEKDAY_RE = re.compile(rf"(?<![a-z])({_WEEKDAY})\.?(?![a-z])")
# Le délai, compté depuis la réception : « within 7 days », « valid for 72 hours », « dans un
# délai de 5 jours ouvrés » ; « you have one week to complete », « tu as une semaine » — en jours
# ou en semaines seulement (« you have 2 hours to complete » est la durée de l'épreuve).
_RELATIVE = re.compile(
    rf"(?:within|in the next|in|over the next|dans les|sous|d'ici|en|valid for|valable|"
    rf"expires? after|dans un delai de)\s+{_COUNT}\s+"
    r"(business days?|working days?|jours? ouvres?|hours?|hrs?|heures?|days?|jours?|weeks?|"
    r"semaines?)(?![a-z])"
)
_HAVE = re.compile(
    rf"(?:you(?:'ll| will)? have|you have got|tu as|tu auras|vous avez|vous aurez)\s+{_COUNT}\s+"
    r"(business days?|working days?|jours? ouvres?|days?|jours?|weeks?|semaines?)(?![a-z])"
)
# « within 48h », « sous 72h » : des heures — jamais « d'ici 18h » ni « en 2h » (une heure du
# jour, une durée).
_RELATIVE_H = re.compile(
    r"(?:within|in the next|over the next|valid for|sous|dans les)\s+(\d{1,3})\s?h(?![a-z0-9:])"
)
_TODAY = re.compile(r"(?<![a-z])(today|tonight|aujourd'hui|ce soir|end of (the )?day)(?![a-z])")
_TOMORROW = re.compile(r"(?<![a-z])(tomorrow|demain)(?![a-z])")
_TIME_12 = re.compile(r"(?<![\d:])(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\.?(?![a-z])")
_TIME_24 = re.compile(
    r"(?<![\d:])([01]?\d|2[0-3])(?::|h)([0-5]\d)?(?![\d])(?!\s*(?:min|minutes|hours?|heures?)\b)"
)
_NOON = re.compile(r"(?<![a-z])(noon|midday|midi)(?![a-z])")
_MIDNIGHT = re.compile(r"(?<![a-z])(midnight|minuit)(?![a-z])")


def _number(raw: str) -> int | None:
    return int(raw) if raw.isdigit() else _NUMBERS.get(raw)


def _valid(y: int, m: int, d: int) -> date | None:
    try:
        return date(y, m, d)
    except ValueError:
        return None


def _with_year(m: int, d: int, year: int | None, received: date) -> date | None:
    if year is not None:
        return _valid(year, m, d)
    this = _valid(received.year, m, d)
    if this is None:
        return None
    # Une date passée de plus d'un mois est celle de l'an prochain (« by January 5 » en octobre).
    return this if this >= received - timedelta(days=31) else _valid(received.year + 1, m, d)


def _absolute(text: str, received: date) -> date | None:
    """La date écrite en toutes lettres ou en chiffres ; None si absente ou ambiguë."""
    found: list[date] = []
    for m in _ISO.finditer(text):
        if d := _valid(int(m[1]), int(m[2]), int(m[3])):
            found.append(d)
    for m in _NUMERIC.finditer(text):
        a, b, y = int(m[1]), int(m[2]), int(m[3])
        if a > 12 >= b:
            d = _valid(y, b, a)
        elif b > 12 >= a:
            d = _valid(y, a, b)
        else:
            d = _valid(y, a, b) if a == b else None  # 03/04 : jour et mois s'échangent
        if d is None:
            return None
        found.append(d)
    for m in _MONTH_FIRST.finditer(text):
        d = _with_year(_MONTHS[m[1]], int(m[2]), int(m[3]) if m[3] else None, received)
        if d is None:
            return None
        found.append(d)
    for m in _DAY_FIRST.finditer(text):
        d = _with_year(_MONTHS[m[2]], int(m[1]), int(m[3]) if m[3] else None, received)
        if d is None:
            return None
        found.append(d)
    if not found or len(set(found)) > 1:
        return None
    return found[0]


def _weekday_after(text: str, received: date) -> date | None:
    days = {_WEEKDAYS[m[1]] for m in _WEEKDAY_RE.finditer(text)}
    if len(days) != 1:
        return None
    (wd,) = days
    ahead = (wd - received.weekday()) % 7
    return None if ahead == 0 else received + timedelta(days=ahead)


def _add_business_days(start: date, n: int) -> date:
    d = start
    while n > 0:
        d += timedelta(days=1)
        if d.weekday() < 5:
            n -= 1
    return d


def _clock(text: str) -> tuple[int, int, int] | None:
    """(heure, minute, fin de l'expression) de l'heure écrite, ou None."""
    if m := _NOON.search(text):
        return 12, 0, m.end()
    if m := _MIDNIGHT.search(text):
        return 23, 59, m.end()
    if m := _TIME_12.search(text):
        h, mi = int(m[1]), int(m[2] or 0)
        if not 1 <= h <= 12 or mi > 59:
            return None
        return (h % 12) + (12 if m[3] == "p" else 0), mi, m.end()
    if m := _TIME_24.search(text):
        if m[2] is None and ":" not in m[0] and "h" not in m[0]:
            return None
        return int(m[1]), int(m[2] or 0), m.end()
    return None


def _zone_after(text: str, end: int) -> ZoneInfo | None:
    """Le fuseau écrit JUSTE après l'heure (« 11:59 PM EST », « 9am (GMT) ») — ailleurs, « est »
    et « et » sont des mots français, pas l'heure de New York."""
    m = _ZONE_AFTER.match(text, end)
    return ZoneInfo(_ZONES[m[1]]) if m else None


def when_of(text: str, received_at: datetime, tz: ZoneInfo = ACCOUNT_TZ) -> When | None:
    """La date (et l'heure) écrite dans `text`, lue par rapport au jour de réception."""
    t = fold(squash(text))
    if not t:
        return None
    clock = _clock(t)
    zone = (_zone_after(t, clock[2]) if clock else None) or tz
    today = received_at.astimezone(zone).date()

    if rel_h := _RELATIVE_H.search(t):
        n = int(rel_h[1])
        if n <= 0:
            return None
        at = (received_at + timedelta(hours=n)).astimezone(UTC)
        return When(day=at.astimezone(zone).date(), at=at)
    if rel := _RELATIVE.search(t) or _HAVE.search(t):
        n = _number(rel[1])
        unit = rel[2]
        if n is None or n <= 0:
            return None
        if unit.startswith(("hour", "hr", "heure")):
            at = (received_at + timedelta(hours=n)).astimezone(UTC)
            return When(day=at.astimezone(zone).date(), at=at)
        if unit.startswith(("business", "working", "jours ouvr", "jour ouvr")):
            return When(day=_add_business_days(today, n))
        days = n * 7 if unit.startswith(("week", "semaine")) else n
        return When(day=today + timedelta(days=days))

    day = _absolute(t, today)
    if (
        day is None
        and _ISO.search(t) is None
        and (_NUMERIC.search(t) or _MONTH_FIRST.search(t) or _DAY_FIRST.search(t))
    ):
        return None  # une date écrite mais ambiguë ou impossible : rien
    if day is not None:
        weekdays = {_WEEKDAYS[m[1]] for m in _WEEKDAY_RE.finditer(t)}
        if weekdays and weekdays != {day.weekday()}:
            return None  # « jeudi 23 octobre » alors que le 23 est un vendredi : rien
    elif _TOMORROW.search(t):
        day = today + timedelta(days=1)
    elif (now := _TODAY.search(t)) and not (
        now[1].startswith("end of") and _weekday_after(t, today)
    ):
        day = today  # « by end of day Friday » est vendredi, pas le jour de réception
    else:
        day = _weekday_after(t, today)
    if day is None:
        return None

    if clock is None:
        return When(day=day)
    local = datetime.combine(day, time(clock[0], clock[1]), tzinfo=zone)
    return When(day=day, at=local.astimezone(UTC))


_DURATION = re.compile(
    r"(?<![\d.])(\d{1,3}(?:[.,]\d)?|an|one|a|une|un)\s*-?\s*"
    r"(minutes?|mins?|hours?|hrs?|heures?|h(?=\d{2}\b)|h\b)(\d{2})?(?![a-z])"
)


def duration_of(text: str) -> int | None:
    """La durée écrite (« 70 minutes », « 1h30 », « about an hour ») en minutes, ou None."""
    t = fold(squash(text))
    m = _DURATION.search(t)
    if not m:
        return None
    raw, unit, extra = m[1], m[2], m[3]
    amount = 1.0 if raw in ("an", "one", "a", "une", "un") else float(raw.replace(",", "."))
    minutes = amount if unit.startswith("min") else amount * 60
    if extra:
        minutes += int(extra)
    total = round(minutes)
    return total if 1 <= total <= 1440 else None
