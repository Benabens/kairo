"""Extraction de la date limite de CANDIDATURE depuis le texte d'une annonce.

Les ATS et les programmes l'écrivent souvent en clair (« Application deadline:
September 30, 2026 », « Closing date: 25th September 2026 », « Date limite de
candidature : 6 octobre 2026 »). Ce module la retrouve par motifs explicites,
jamais par déduction :

- il faut une FORMULE de clôture (deadline, closing date, apply by, date
  limite…) suivie de près, dans la même phrase, par une date ;
- la date doit porter son ANNÉE en clair — « 15 novembre » sans année n'est
  pas retenu plutôt que deviné ;
- « 8/12/2026 » est ambigu (8 décembre ou 12 août ?) : retenu seulement si une
  seule lecture est compatible avec la date de publication ;
- une date incohérente (nettement avant la publication, ou à plus de deux ans)
  est ignorée ; « meet tight deadlines » ou « no application deadline » ne
  produisent rien.

Une date trouvée est une deadline de candidature au sens de l'app (colonne
`deadline`), jamais une date d'événement : les hackathons et conférences
(`db.EVENT_KINDS`) sont exclus — leurs dates vivent dans starts_at/ends_at et
leur éventuelle deadline (CFP) vient de la source.
"""

from __future__ import annotations

import contextlib
import re
from datetime import date, timedelta

from db import DEADLINE_SKIP_KINDS
from sources.base import RawOpportunity

# Fenêtre de plausibilité autour de la date de référence (publication, sinon
# premier passage du scraper, sinon aujourd'hui). Une deadline antérieure de
# plus de deux semaines à la publication est une erreur de lecture, pas un fait.
MAX_PAST_DAYS = 14
MAX_FUTURE_DAYS = 730

_MONTHS: dict[str, int] = {
    # anglais
    "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3, "april": 4,
    "apr": 4, "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7, "august": 8, "aug": 8,
    "september": 9, "sep": 9, "sept": 9, "october": 10, "oct": 10, "november": 11,
    "nov": 11, "december": 12, "dec": 12,
    # français
    "janvier": 1, "janv": 1, "février": 2, "fevrier": 2, "févr": 2, "fev": 2, "mars": 3,
    "avril": 4, "avr": 4, "mai": 5, "juin": 6, "juillet": 7, "juil": 7, "août": 8,
    "aout": 8, "septembre": 9, "octobre": 10, "novembre": 11, "décembre": 12,
    "decembre": 12, "déc": 12,
    # néerlandais / allemand / espagnol (annonces Indeed BE, NL, DE, ES)
    "januari": 1, "februari": 2, "maart": 3, "mei": 5, "juni": 6, "juli": 7, "augustus": 8,
    "oktober": 10, "januar": 1, "februar": 2, "märz": 3, "dezember": 12,
    "enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6, "julio": 7,
    "agosto": 8, "septiembre": 9, "octubre": 10, "noviembre": 11, "diciembre": 12,
}

# Formules de clôture. Chaque alternative doit être suivie d'une date dans la
# même phrase (cf. _window). « deadline » seul ne suffit pas : trop de « meet
# tight deadlines » dans les descriptions de poste.
_PHRASES = [
    # anglais
    r"applications?\s+deadline",
    r"deadline\s+(?:to\s+apply|for\s+(?:applications?|applying))",
    r"deadline\s*[:\-–—]",
    r"closing\s+date",
    r"apply\s+(?:by|before|no\s+later\s+than|until|prior\s+to)",
    r"applications?\s+(?:will\s+)?(?:close|closes|closing)(?:\s+on)?",
    r"applications?\s+(?:must|should)\s+be\s+(?:submitted|received)"
    r"(?:\s+(?:no\s+later\s+than|by|before))?",
    r"open\s+until",
    r"accepting\s+applications\s+(?:until|through)",
    r"last\s+(?:day|date)\s+to\s+apply",
    # français
    r"date\s+limite(?:\s+de\s+(?:candidature|dépôt|réception)"
    r"(?:\s+des\s+(?:candidatures|dossiers))?)?",
    r"cl[oô]ture\s+des\s+candidatures",
    r"candidatures?\s+(?:ouvertes?\s+)?(?:jusqu['’]au|avant\s+le)",
    r"postuler\s+(?:avant\s+le|jusqu['’]au)",
    r"dernier\s+délai",
    # néerlandais / allemand / espagnol
    r"sluitingsdatum",
    r"solliciteren\s+(?:kan\s+)?(?:tot|voor|vóór)",
    r"bewerbungsfrist",
    r"bewerbungsschluss",
    r"fecha\s+l[ií]mite",
    r"plazo\s+de\s+(?:solicitud|inscripci[oó]n)",
]
_PHRASE_RE = re.compile(r"(?<![^\W\d_])(?:" + "|".join(_PHRASES) + r")", re.I)

# Négation juste avant la formule, sur la même ligne : « there is no
# application deadline », « without a fixed closing date », « pas de date
# limite ». Un « DBS check: No » en fin de ligne précédente n'en est pas une.
_NEGATED_RE = re.compile(
    r"\b(?:no|not|without|pas[ \t]+de|aucune?|sans)[ \t]+(?:\w+[ \t]+){0,2}$", re.I
)
# Formule suivie d'une non-date : « open until filled », « closing date: rolling »,
# « deadline: TBC » — ce qui suit n'est pas une clôture, on n'y lit rien.
_NO_DATE_RE = re.compile(
    r"^[\s:\-–—]*(?:(?:(?:the|this)[ \t]+)?(?:position|vacancy|role|post)[ \t]+is[ \t]+)?filled\b"
    r"|^[\s:\-–—]*(?:rolling|ongoing|continuous|tbc|tbd|n/?a\b|none\b)",
    re.I,
)

# Fin de phrase : la date doit suivre la formule SANS changer de phrase, sinon
# « application deadline. Start date: 5 January 2027 » prendrait le début de
# contrat pour une clôture. Un point suivi d'un chiffre (« Sept. 15 ») n'en
# est pas une.
_SENTENCE_END_RE = re.compile(r"\n|;|[.!?]\s+(?=[^\d\s])")
_WINDOW = 80

# Markdown de JobSpy : « 2026\-09\-30 », « **Deadline** », listes « * ».
_MD_ESCAPE_RE = re.compile(r"\\([-.*_()#+!\[\]])")
_MD_EMPHASIS_RE = re.compile(r"\*+")
_WS_RE = re.compile(r"[ \t\u00a0]+")

_L = r"[^\W\d_]"  # une lettre (Unicode), pour les noms de mois
_DATE_RE = re.compile(
    rf"""(?<![\d/.:-])(?:
      (?P<iso>(?P<iy>\d{{4}})-(?P<im>\d{{2}})-(?P<id>\d{{2}}))
    | (?P<ymd>(?P<yy>\d{{4}})[/.](?P<ym>\d{{1,2}})[/.](?P<yd>\d{{1,2}}))
    | (?P<num>(?P<na>\d{{1,2}})(?P<sep>[/.])(?P<nb>\d{{1,2}})(?P=sep)(?P<ny>\d{{4}}|\d{{2}}))
    | (?P<dmy>(?P<dd>\d{{1,2}})(?:st|nd|rd|th|er|e)?\s+(?:of\s+)?
             (?P<dm>{_L}+)\.?,?\s+(?P<dy>\d{{4}}))
    | (?P<mdy>(?P<mm>{_L}+)\.?\s+(?P<md>\d{{1,2}})(?:st|nd|rd|th)?,?\s+(?P<my>\d{{4}}))
    )(?![\d/])""",
    re.I | re.X,
)


def _clean(text: str) -> str:
    text = _MD_ESCAPE_RE.sub(r"\1", text)
    text = _MD_EMPHASIS_RE.sub(" ", text)
    return _WS_RE.sub(" ", text)


def _month(name: str) -> int | None:
    return _MONTHS.get(name.lower().rstrip("."))


def _candidates(m: re.Match[str]) -> list[date]:
    """Lectures possibles d'une date écrite ; deux pour « 8/12/2026 »."""
    g = m.groupdict()
    out: list[date] = []

    def add(y: int, mo: int, d: int) -> None:
        with contextlib.suppress(ValueError):  # 30 février : pas une date
            out.append(date(y, mo, d))

    if g["iso"]:
        add(int(g["iy"]), int(g["im"]), int(g["id"]))
    elif g["ymd"]:
        add(int(g["yy"]), int(g["ym"]), int(g["yd"]))
    elif g["num"]:
        a, b, y = int(g["na"]), int(g["nb"]), int(g["ny"])
        if y < 100:
            y += 2000
        add(y, b, a)  # jj/mm/aaaa (Europe) — seule lecture pour « 31.08.2026 »
        if g["sep"] == "/" and a != b:
            add(y, a, b)  # mm/jj/aaaa (États-Unis)
    elif g["dmy"]:
        mo = _month(g["dm"])
        if mo:
            add(int(g["dy"]), mo, int(g["dd"]))
    elif g["mdy"]:
        mo = _month(g["mm"])
        if mo:
            add(int(g["my"]), mo, int(g["md"]))
    return out


def _plausible(d: date, reference: date) -> bool:
    return (
        reference - timedelta(days=MAX_PAST_DAYS)
        <= d
        <= reference + timedelta(days=MAX_FUTURE_DAYS)
    )


def _window(text: str, start: int) -> str:
    """Suite de la phrase après la formule, bornée à _WINDOW caractères."""
    tail = text[start : start + _WINDOW]
    cut = _SENTENCE_END_RE.search(tail)
    return tail[: cut.start()] if cut else tail


def _first_date(window: str, reference: date) -> tuple[str, date | None]:
    """(« found », date) pour la première date écrite du segment si elle est
    plausible et sans ambiguïté ; (« rejected », None) si elle est ambiguë ou
    incohérente — le texte ment ou on le lit mal, on ne cherche pas plus loin ;
    (« none », None) si le segment ne porte aucune date."""
    if _NO_DATE_RE.search(window):
        return "rejected", None
    for m in _DATE_RE.finditer(window):
        written = _candidates(m)
        if not written:
            continue  # « 30 février » : pas une date
        readings = {d for d in written if _plausible(d, reference)}
        if len(readings) != 1:
            return "rejected", None  # ambigu (« 8/12/2026 ») ou incohérent
        return "found", readings.pop()
    return "none", None


def _reference(posted_at: str | None, today: date | None) -> date:
    if posted_at:
        try:
            return date.fromisoformat(posted_at[:10])
        except ValueError:
            pass
    return today or date.today()


def extract_deadline(
    text: str | None,
    *,
    posted_at: str | None = None,
    today: date | None = None,
) -> str | None:
    """Date limite de candidature (ISO) lue dans `text`, ou None.

    `posted_at` (ISO) sert de référence de plausibilité — sinon `today`.
    Rien n'est jamais déduit : pas de formule explicite, pas d'année, ou une
    écriture ambiguë → None.
    """
    if not text:
        return None
    cleaned = _clean(text)
    reference = _reference(posted_at, today)
    for m in _PHRASE_RE.finditer(cleaned):
        if _NEGATED_RE.search(cleaned[max(0, m.start() - 32) : m.start()]):
            continue
        status, found = _first_date(_window(cleaned, m.end()), reference)
        if status == "found" and found:
            return found.isoformat()
        if status == "rejected":
            return None
    return None


def fill_missing_deadlines(items: list[RawOpportunity], today: date | None = None) -> int:
    """Renseigne `deadline` sur les offres qui n'en ont pas, depuis leur
    description. Ne remplace jamais une valeur posée par la source ; ignore les
    événements. Retourne le nombre d'offres complétées."""
    filled = 0
    for o in items:
        if o.deadline or o.kind in DEADLINE_SKIP_KINDS or not o.description:
            continue
        found = extract_deadline(o.description, posted_at=o.posted_at, today=today)
        if found:
            o.deadline = found
            filled += 1
    return filled
