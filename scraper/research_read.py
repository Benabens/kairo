"""Lecture d'une page de programme de recherche — le modèle CITE, le code lit.

Le modèle (`research_programs.py read`, job `research_read`) ne rend que des CITATIONS rangées
par rubrique : la phrase de la date limite, celle des dates du programme, celle du financement
(avec ce qu'il y lit : payé, allocation, non payé), chaque condition d'éligibilité avec son
genre, chaque pièce du dossier académique. Tout le reste se fait ici, sans modèle :

- une citation doit se retrouver MOT POUR MOT dans la page (forme repliée, `deadlines_llm`),
  sinon elle est jetée et la raison notée ;
- la date limite, les dates et la durée du programme sont lues dans leur citation par les
  motifs de `deadlines.py` — année écrite en clair, sinon pas de date ; une date limite déjà
  passée est celle d'une édition passée, jamais une date limite à venir ;
- un financement se lit dans sa citation (une somme, « stipend », « unpaid »…), sinon jeté ;
- une condition d'éligibilité est lue dans sa citation : pays (noms, adjectifs, UE, groupes que
  le registre écrit pour CE programme), années d'études, niveaux, établissements (noms écrits
  au registre, par égalité). Ce qui ne se lit pas reste « à vérifier » avec sa phrase.

Rien n'est déduit hors de la citation ; rien de ce qui est lu ne touche une note d'IA.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from datetime import date

from deadlines import _DATE_RE, _MONTHS, _candidates
from deadlines_llm import _fold
from scoring import eligibility as el
from scoring.geo import EU_EEA, REGIONS

# À incrémenter quand la lecture change : les pages sont alors relues par le modèle.
VERSION = 1
_MIN_QUOTE = 6
CONDITION_KINDS = el.CONDITION_KINDS
FUNDING_VALUES = ("paid", "stipend", "unpaid")
ACADEMIC_KINDS = ("recommendation_letters", "statement", "transcript", "supervisor", "cv")
_EU = frozenset(EU_EEA - {"IS", "LI", "NO"})
_EUROPE = REGIONS["europe"][1]

# --------------------------------------------------------------------------- #
# Pays dans une phrase
# --------------------------------------------------------------------------- #
# Abréviations : sensibles à la casse (« US » n'est pas « us »).
_COUNTRY_CODES_RE: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"(?<![A-Za-z])(?:U\.S\.A?\.?|USA|US)(?![A-Za-z])"), "US"),
    (re.compile(r"(?<![A-Za-z])(?:U\.K\.|UK)(?![A-Za-z])"), "GB"),
]
_COUNTRY_WORDS: dict[str, tuple[str, ...]] = {
    "US": ("united states", "american"),
    "GB": ("united kingdom", "great britain", "british"),
    "CH": ("switzerland", "swiss", "suisse"),
    "FR": ("france", "french"),
    "DE": ("germany", "german"),
    "IT": ("italy", "italian"),
    "ES": ("spain", "spanish"),
    "NL": ("netherlands", "dutch"),
    "BE": ("belgium", "belgian"),
    "AT": ("austria", "austrian"),
    "SE": ("sweden", "swedish"),
    "DK": ("denmark", "danish"),
    "IE": ("ireland", "irish"),
    "PT": ("portugal", "portuguese"),
    "CA": ("canada", "canadian"),
    "JP": ("japan", "japanese"),
    "IL": ("israel", "israeli"),
    "SG": ("singapore", "singaporean"),
    "AU": ("australia", "australian"),
    "IN": ("india", "indian"),
    "CN": ("china", "chinese"),
    "KR": ("korea", "korean"),
    "SA": ("saudi arabia", "saudi"),
}
# Adjectifs déclinés (allemand, français) : un radical suffit (« nordamerikanische »).
_COUNTRY_STEMS: dict[str, tuple[str, ...]] = {
    "US": ("amerikanisch", "américain", "americain", "us-amerikanisch"),
    "CA": ("kanadisch", "canadien"),
    "GB": ("britisch", "britannique"),
    "IE": ("irisch", "irlandais"),
    "DE": ("deutsch", "allemand"),
    "FR": ("französisch", "franzosisch"),
    "CH": ("schweizer",),
}
_EU_RE = re.compile(r"(?<![A-Za-z])(?:EU|E\.U\.)(?![A-Za-z])|european union", re.I)
_EEA_RE = re.compile(r"(?<![A-Za-z])EEA(?![A-Za-z])|european economic area", re.I)
_NORTH_AMERICA_RE = re.compile(r"north americ", re.I)
_EUROPE_RE = re.compile(r"\beurope(?:an)?\b", re.I)
# Une catégorie de pays que seule une liste écrite ailleurs définit.
_GROUP_HINT_RE = re.compile(
    r"member states?|partner (?:countries|institutions|universities)|eligible countries|"
    r"listed countries|following countries",
    re.I,
)


def _words_in(folded: str, word: str) -> bool:
    return re.search(rf"(?<![a-z]){re.escape(word)}(?![a-z])", folded) is not None


def countries_in(quote: str, kind: str, groups: dict[str, list[str]]) -> tuple[str, ...] | None:
    """Les pays (ISO-2) qu'une condition nomme ; None quand elle renvoie à une liste que ni la
    phrase ni le registre ne donnent (« Member States »), ou qu'elle n'en nomme aucun."""
    found: set[str] = set()
    folded = _fold(quote)
    matched_group = False
    for name, codes in groups.items():
        if _fold(name) and _fold(name) in folded:
            found |= {str(c).upper() for c in codes}
            matched_group = True
    if _GROUP_HINT_RE.search(quote) and not matched_group:
        return None
    for rx, code in _COUNTRY_CODES_RE:
        if rx.search(quote):
            found.add(code)
    for code, words in _COUNTRY_WORDS.items():
        if any(_words_in(folded, w) for w in words):
            found.add(code)
    for code, stems in _COUNTRY_STEMS.items():
        # Le radical et ses terminaisons seulement : « deutsche », jamais « Deutschland ».
        if any(
            re.search(rf"(?<![a-zà-ÿ]){re.escape(st)}(?:e|en|er|es|s|ne|nes)?(?![a-zà-ÿ])", folded)
            for st in stems
        ):
            found.add(code)
    if re.search(r"nordamerikan|nord-americain|nord-américain", folded):
        found |= {"US", "CA"}
    if _EEA_RE.search(quote):
        found |= EU_EEA
    elif _EU_RE.search(quote):
        found |= _EU
    if _NORTH_AMERICA_RE.search(quote):
        found |= {"US", "CA"}
    # « a European university » : l'Europe (UE, EEE, Royaume-Uni, Suisse). Une nationalité
    # « européenne » ne dit pas laquelle : elle reste illisible.
    if kind == "enrolled_country" and _EUROPE_RE.search(quote) and not _EU_RE.search(quote):
        found |= _EUROPE
    return tuple(sorted(found)) or None


# --------------------------------------------------------------------------- #
# Années et niveaux d'études
# --------------------------------------------------------------------------- #
_ORDINALS = {
    "first": 1,
    "1st": 1,
    "one": 1,
    "second": 2,
    "2nd": 2,
    "two": 2,
    "third": 3,
    "3rd": 3,
    "three": 3,
    "fourth": 4,
    "4th": 4,
    "four": 4,
    "fifth": 5,
    "5th": 5,
    "five": 5,
}
_CLASSES = {"freshman": 1, "freshmen": 1, "sophomore": 2, "junior": 3, "senior": 4}
_NUM = r"(first|1st|one|second|2nd|two|third|3rd|three|fourth|4th|four|fifth|5th|five|\d)"
_COMPLETED_RE = re.compile(
    rf"complet(?:ed|ing|ion of)\s+(?:the\s+)?(?:at\s+least\s+|a\s+minimum\s+of\s+)?{_NUM}"
    r"(?:st|nd|rd|th)?\s+(?:full[- ]time\s+|academic\s+|full\s+)?(?:years?|semesters?)",
    re.I,
)
# « 2nd year or above », « at least » : l'année donnée est un plancher, pas une fourchette.
_OPEN_ENDED_RE = re.compile(
    r"or (?:above|higher|later|more|beyond)|and (?:above|higher|beyond)|at least|minimum", re.I
)
_BY_START_RE = re.compile(
    r"\bby\s+(?:the\s+)?(?:start|beginning|time|summer|june|july|august)|before\s+the\s+"
    r"(?:start|beginning)",
    re.I,
)
_FIRST_YEARS_OUT_RE = re.compile(
    r"first[- ]year\s+(?:students?|undergraduates?)?\s*(?:are|is)\s+not\s+eligible", re.I
)
_YEAR_RE = re.compile(rf"{_NUM}[- ]?(?:\s*(?:or|and|,|-|to)\s*{_NUM}[- ]?)*\s*-?\s*years?\b", re.I)
_CLASS_RE = re.compile(r"(rising\s+)?(freshm[ae]n|sophomores?|juniors?|seniors?)\b", re.I)


def _n(word: str) -> int:
    return int(word) if word.isdigit() else _ORDINALS[word.lower()]


def years_of(quote: str) -> tuple[int | None, int | None, int | None] | None:
    """(année min, année min sûre, année max) d'études EN COURS au moment de candidater, lues
    dans la phrase ; None si elle ne se lit pas (« final year » dépend de la longueur du cursus).

    « completed two years by the start » : on peut être en 2e année. Sans « by the start »,
    on ne sait pas si l'on compte à la candidature (3e année) ou au début du programme (2e) :
    min 2, sûr à partir de 3."""
    m = _COMPLETED_RE.search(quote)
    if m:
        n = _n(m.group(1))
        if "semester" in m.group(0).lower():
            n = (n + 1) // 2
        return (n, None, None) if _BY_START_RE.search(quote) else (n, n + 1, None)
    if _FIRST_YEARS_OUT_RE.search(quote):
        return 2, None, None
    # « rising juniors and seniors » : « rising » vaut pour toute l'énumération.
    rising = bool(re.search(r"\brising\b", quote, re.I))
    classes = [
        _CLASSES[c.lower().rstrip("s") if not c.lower().startswith("fresh") else "freshman"]
        - (1 if rising else 0)
        for _, c in _CLASS_RE.findall(quote)
    ]
    if classes:
        return min(classes), None, max(classes)
    if re.search(r"\b(final|last)\b[^.]{0,20}\byears?\b", quote, re.I):
        return None
    m = _YEAR_RE.search(quote)
    if m:
        years = [_n(w) for w in re.findall(_NUM, m.group(0), re.I)]
        return min(years), None, None if _OPEN_ENDED_RE.search(quote) else max(years)
    return None


_LEVEL_WORDS = (
    ("bsc", re.compile(r"undergrad|bachelor|\bb\.?sc\b|\bb\.?s\.?\b", re.I)),
    ("msc", re.compile(r"master|\bm\.?sc\b|(?<!under)graduate student|graduate-level", re.I)),
    ("phd", re.compile(r"ph\.?d|doctoral|(?<!under)graduate student", re.I)),
)
_NEGATED_RE = re.compile(r"\bnot\s+(?:eligible|open|accepted)|\bnot\s+be\b|\bineligible\b", re.I)
_ALL_LEVELS = ("bsc", "msc", "phd")


# « (not a PhD) », « not PhD » : le niveau qui suit « not » est exclu, le reste de la phrase dit
# ceux qui sont admis.
_NOT_LEVEL_RE = re.compile(
    r"\bnot\s+(?:an?\s+)?(ph\.?d|doctoral|master'?s?|bachelor'?s?|undergrad\w*)", re.I
)


def levels_of(quote: str) -> tuple[str, ...] | None:
    excluded = {
        level
        for m in _NOT_LEVEL_RE.finditer(quote.replace("’", "'"))
        for level, rx in _LEVEL_WORDS
        if rx.search(m.group(1))
    }
    if excluded:
        quote = _NOT_LEVEL_RE.sub(" ", quote.replace("’", "'"))
    named = tuple(level for level, rx in _LEVEL_WORDS if rx.search(quote) and level not in excluded)
    if not named:
        return None
    if _NEGATED_RE.search(quote):
        rest = tuple(level for level in _ALL_LEVELS if level not in named)
        return rest or None
    return named


# --------------------------------------------------------------------------- #
# Dates
# --------------------------------------------------------------------------- #
_CLOSING_RE = re.compile(
    r"clos(?:e|es|ed|ing)|deadline|\bdue\b|\bby\b|until|no later than|before|submit", re.I
)
_MONTH_ALT = "|".join(sorted(_MONTHS, key=len, reverse=True))
_MDY_RANGE_RE = re.compile(
    rf"(?P<m1>{_MONTH_ALT})\.?\s+(?P<d1>\d{{1,2}})(?:st|nd|rd|th)?\s*(?:-|–|—|to|through|until)\s*"
    rf"(?:(?P<m2>{_MONTH_ALT})\.?\s+)?(?P<d2>\d{{1,2}})(?:st|nd|rd|th)?,?\s+(?P<y>20\d\d)",
    re.I,
)
_DMY_RANGE_RE = re.compile(
    rf"(?P<d1>\d{{1,2}})(?:st|nd|rd|th)?\s*(?:(?P<m1>{_MONTH_ALT})\.?\s*)?(?:-|–|—|to|until)\s*"
    rf"(?P<d2>\d{{1,2}})(?:st|nd|rd|th)?\s+(?P<m2>{_MONTH_ALT})\.?,?\s+(?P<y>20\d\d)",
    re.I,
)
_WEEKS_RE = re.compile(r"(\d{1,2})(?:\s*(?:-|–|to)\s*(\d{1,2}))?[- ]weeks?\b", re.I)


def _dates(quote: str) -> list[tuple[int, date]]:
    """Les dates écrites en entier (année comprise) et sans ambiguïté, avec leur position."""
    out: list[tuple[int, date]] = []
    for m in _DATE_RE.finditer(quote):
        readings = set(_candidates(m))
        if len(readings) == 1:
            out.append((m.start(), readings.pop()))
    return out


def deadline_of(quote: str) -> date | None:
    """La date limite d'une phrase : la seule date écrite, ou la première après un mot de
    clôture (« close », « deadline », « by »…) ; plusieurs sans indice : aucune."""
    found = _dates(quote)
    if len(found) == 1:
        return found[0][1]
    for cue in _CLOSING_RE.finditer(quote):
        after = [d for pos, d in found if pos >= cue.end()]
        if after:
            return after[0]
    return None


def _month(name: str | None) -> int | None:
    return _MONTHS.get((name or "").lower().rstrip(".")) if name else None


def period_of(quote: str) -> tuple[date | None, date | None]:
    """Début et fin du programme : deux dates entières, ou un intervalle qui partage son année
    (« June 15 to August 21, 2027 », « 15 June – 21 August 2027 »)."""
    found = [d for _, d in _dates(quote)]
    if len(found) >= 2 and found[0] <= found[-1]:
        return found[0], found[-1]
    for rx in (_MDY_RANGE_RE, _DMY_RANGE_RE):
        m = rx.search(quote)
        if not m:
            continue
        m2 = _month(m.group("m2"))
        m1 = _month(m.group("m1")) or m2
        if m1 is None or m2 is None:
            continue
        year = int(m.group("y"))
        try:
            start, end = date(year, m1, int(m.group("d1"))), date(year, m2, int(m.group("d2")))
        except ValueError:
            continue
        if start <= end:
            return start, end
    return None, None


def weeks_of(quote: str) -> int | None:
    m = _WEEKS_RE.search(quote)
    return int(m.group(1)) if m else None


# --------------------------------------------------------------------------- #
# Financement, dossier académique
# --------------------------------------------------------------------------- #
_MONEY_RE = re.compile(
    r"stipend|allowance|salary|salaries|\bpaid\b|wage|remunerat|compensat|scholarship|"
    r"\bgrant|living (?:costs|expenses)|per month|monthly|per week|weekly|travel costs|"
    r"accommodation|housing|\bchf\b|\beur\b|\busd\b|\bgbp\b|[€$£]|funded|funding",
    re.I,
)
_UNPAID_RE = re.compile(
    r"unpaid|not paid|no (?:stipend|salary|funding|financial support|remuneration|payment)|"
    r"without (?:pay|remuneration|a stipend|funding)|not (?:remunerated|funded)|self[- ]funded|"
    r"non[- ]rémunéré|volunteer",
    re.I,
)
_ACADEMIC_RE = {
    "recommendation_letters": re.compile(r"recommend|reference|referee", re.I),
    "statement": re.compile(
        r"statement|motivation|essay|cover letter|research (?:proposal|interest)", re.I
    ),
    "transcript": re.compile(r"transcript|grades|academic record", re.I),
    "supervisor": re.compile(
        r"supervisor|mentor|\bhost\b|professor|faculty|\bPI\b|advisor|group leader", re.I
    ),
    "cv": re.compile(r"\bcv\b|curriculum|resume|résumé", re.I),
}


def funding_reads(value: str, quote: str) -> bool:
    if value == "unpaid":
        return bool(_UNPAID_RE.search(quote))
    return bool(_MONEY_RE.search(quote)) and not _UNPAID_RE.search(quote)


# --------------------------------------------------------------------------- #
# Validation
# --------------------------------------------------------------------------- #
@dataclass
class Reading:
    """Ce que le code tire d'une lecture : les faits gardés, et ce qui a été jeté."""

    facts: dict = field(default_factory=dict)
    conditions: list[el.Condition] = field(default_factory=list)
    deadline: str | None = None
    starts_at: str | None = None
    ends_at: str | None = None
    dropped: list[str] = field(default_factory=list)

    def requirements(self, *, text_hash: str, read_at: str) -> dict:
        """La colonne `opportunity.requirements` d'un programme de recherche."""
        return {
            "research": {
                "v": VERSION,
                "text_hash": text_hash,
                "read_at": read_at,
                **self.facts,
                "conditions": [asdict(c) for c in self.conditions],
                "dropped": list(self.dropped),
            }
        }


def conditions_of(requirements: dict | None) -> list[el.Condition]:
    """Les conditions rangées dans `opportunity.requirements` (lecture du catalogue)."""
    research = (requirements or {}).get("research") if isinstance(requirements, dict) else None
    return el.conditions_from((research or {}).get("conditions") or [])


def _cited(quote: object, folded_page: str) -> str | None:
    q = " ".join(str(quote or "").split())
    fq = _fold(q)
    if len(fq) < _MIN_QUOTE or fq not in folded_page:
        return None
    return q


_ACRONYM_RE = re.compile(r"^[A-Z][A-Z0-9*&-]{1,7}$")


def name_in(name: str, quote: str) -> bool:
    """Le nom d'un établissement écrit dans la phrase : un sigle en capitales, tel quel (« mit »
    est un mot allemand, « MIT » un établissement) ; un nom, sans casse ni accents."""
    if _ACRONYM_RE.match(name):
        return re.search(rf"(?<![A-Za-z0-9]){re.escape(name)}(?![A-Za-z0-9])", quote) is not None
    key = el.norm_name(name)
    return bool(key) and f" {key} " in f" {el.norm_name(quote)} "


def _institutions_in(quote: str, institutions: dict[str, el.Institution]) -> tuple[str, ...]:
    """Les établissements du registre dont un nom exact est écrit dans la phrase."""
    return tuple(
        inst.id for inst in institutions.values() if any(name_in(n, quote) for n in inst.names)
    )


# Garde-fous sur ce que le modèle range (lecture réelle du 26/10, Caltech et MIT) :
# - une condition est une PHRASE : un titre de section (« Eligibility Requirements for Caltech
#   Students ») n'en est pas une ;
# - « ouvert » dit qu'on peut postuler, sans rien restreindre (« only available to … » n'est
#   jamais « ouvert ») ;
# - une restriction qui ne vaut que pour une partie du programme (« placements at JPL »,
#   « NSF-funded positions ») reste « à vérifier » : jamais « non éligible » sur elle.
_SENTENCE_RE = re.compile(
    r"\b(is|are|be|must|may|can|will|should|only|open|need|needs|have|has|remain|welcome|"
    r"invite[sd]?|accept\w*|apply|eligible|limited|restricted|reserved)\b",
    re.I,
)
_OPENS_RE = re.compile(
    r"open to|welcome|\beligible\b|invite|all (universities|institutions|nationalities|students)|"
    r"international|worldwide|any (university|institution|country|nationality)|around the world|"
    r"other (institutions|universities)|regardless|from (all|any)",
    re.I,
)
_RESTRICTS_RE = re.compile(
    r"\bonly\b|limited to|restricted to|reserved for|exclusively|not eligible|ineligible|"
    r"\bno\b,|\bnot open",
    re.I,
)
_PART_RE = re.compile(
    r"placements? at|positions? at|\btrack\b|\bstream\b|funded (positions|students|by)|"
    r"\bnsf\b|\breu\b site",
    re.I,
)


def is_heading(quote: str) -> bool:
    """Un titre de section : court, sans ponctuation finale, en majuscules initiales, sans verbe
    (« Eligibility Requirements for Caltech Students »)."""
    text = quote.strip()
    words = [w for w in re.findall(r"[^\W\d_]+", text) if len(w) > 3]
    if not words or text.endswith((".", "!", "?", ":", ";")) or len(text.split()) > 10:
        return False
    capitals = sum(1 for w in words if w[0].isupper())
    return capitals >= 0.6 * len(words) and not _SENTENCE_RE.search(text)


def screened(kind: str, quote: str) -> str | None:
    """Pourquoi la phrase n'est pas une condition de ce genre — None : elle peut l'être."""
    # Un niveau ou une année se disent souvent en fragment (« Bachelor's or Master's degree
    # (not a PhD) ») : seule une restriction ou une ouverture doit être une phrase.
    if kind not in ("study_level", "study_year") and is_heading(quote):
        return "un titre, pas une phrase"
    if kind == "open" and (not _OPENS_RE.search(quote) or _RESTRICTS_RE.search(quote)):
        return "la phrase n'ouvre pas le programme"
    return None


def without_name(quote: str, programme: str) -> str:
    """La phrase sans le nom du programme (« RISE Germany », « MIT Summer Research Program ») :
    un nom propre n'est ni un pays ni un établissement exigé. Avec ou sans sa parenthèse."""
    for name in {programme, re.sub(r"\s*\([^)]*\)\s*$", "", programme)}:
        name = " ".join(name.split())
        if len(name) >= 4:
            pattern = r"\s+".join(re.escape(w) for w in name.split())
            quote = re.sub(pattern, " ", quote, flags=re.I)
    return quote


def _condition(
    raw: dict,
    quote: str,
    institutions: dict[str, el.Institution],
    groups: dict[str, list[str]],
    programme: str = "",
) -> el.Condition:
    kind = raw["kind"]
    # Les valeurs se lisent dans la phrase privée du nom du programme ; la citation gardée
    # reste la phrase entière.
    said = without_name(quote, programme) if programme else quote
    if kind in ("home_institution", "excluded_institution"):
        cited = [" ".join(str(n).split()) for n in raw.get("names") or [] if str(n).strip()]
        # Un nom donné par le modèle doit être écrit dans la phrase (sans casse : il ne fait que
        # nommer un établissement que le registre ne connaît peut-être pas).
        padded = f" {el.norm_name(quote)} "
        if any(f" {el.norm_name(n)} " not in padded for n in cited):
            return el.Condition(kind, quote, names=tuple(cited), readable=False)
        known = _institutions_in(said, institutions)
        cited = [n for n in cited if f" {el.norm_name(n)} " in f" {el.norm_name(said)} "]
        unknown = tuple(n for n in cited if el.recognize(n, institutions) is None)
        readable = bool(known or unknown) and not _PART_RE.search(quote)
        return el.Condition(kind, quote, institutions=known, names=unknown, readable=readable)
    if kind in ("citizenship", "enrolled_country"):
        countries = None if _PART_RE.search(quote) else countries_in(said, kind, groups)
        residents = kind == "citizenship" and bool(re.search(r"resident", quote, re.I))
        return el.Condition(
            kind,
            quote,
            countries=countries or (),
            residents=residents,
            readable=countries is not None,
        )
    if kind == "study_year":
        years = years_of(quote)
        if years is None:
            return el.Condition(kind, quote, readable=False)
        lo, sure, hi = years
        return el.Condition(kind, quote, year_min=lo, year_min_sure=sure, year_max=hi)
    if kind == "study_level":
        levels = levels_of(quote)
        negated = bool(_NEGATED_RE.search(quote) or _NOT_LEVEL_RE.search(quote.replace("’", "'")))
        return el.Condition(
            kind, quote, levels=levels or (), readable=levels is not None, negated=negated
        )
    return el.Condition("open", quote)


def validate(
    obj: dict,
    page: str,
    *,
    today: date,
    institutions: dict[str, el.Institution],
    groups: dict[str, list[str]],
    programme: str = "",
) -> Reading:
    """La réponse du modèle (citations rangées) → la lecture gardée. `groups` : les groupes de
    pays que le registre écrit pour CE programme (« CERN Member States »)."""
    obj = obj if isinstance(obj, dict) else {}
    folded = _fold(page or "")
    out = Reading(facts={"deadline": None, "period": None, "funding": None, "academic": []})

    raw = obj.get("deadline") if isinstance(obj.get("deadline"), dict) else {}
    if raw.get("quote"):
        quote = _cited(raw["quote"], folded)
        if quote is None:
            out.dropped.append("deadline : citation introuvable dans la page")
        else:
            found = deadline_of(quote)
            fact: dict = {"date": None, "quote": quote}
            if found and found >= today:
                fact["date"] = out.deadline = found.isoformat()
            elif found:
                fact["past"] = found.isoformat()  # édition passée : la prochaine reste à lire
            out.facts["deadline"] = fact

    raw = obj.get("period") if isinstance(obj.get("period"), dict) else {}
    if raw.get("quote"):
        quote = _cited(raw["quote"], folded)
        if quote is None:
            out.dropped.append("period : citation introuvable dans la page")
        else:
            start, end = period_of(quote)
            out.starts_at = start.isoformat() if start else None
            out.ends_at = end.isoformat() if end else None
            out.facts["period"] = {
                "starts": out.starts_at,
                "ends": out.ends_at,
                "weeks": weeks_of(quote),
                "quote": quote,
            }

    raw = obj.get("funding") if isinstance(obj.get("funding"), dict) else {}
    if raw.get("quote") and raw.get("value") in FUNDING_VALUES:
        quote = _cited(raw["quote"], folded)
        if quote is None:
            out.dropped.append("funding : citation introuvable dans la page")
        elif not funding_reads(raw["value"], quote):
            out.dropped.append(f"funding : « {raw['value']} » ne se lit pas dans la citation")
        else:
            out.facts["funding"] = {"value": raw["value"], "quote": quote}

    for item in obj.get("conditions") or []:
        if not isinstance(item, dict):
            continue
        kind = item.get("kind")
        if kind not in CONDITION_KINDS:
            out.dropped.append(f"condition : genre inconnu ({str(kind)[:30]})")
            continue
        quote = _cited(item.get("quote"), folded)
        if quote is None:
            out.dropped.append(f"condition {kind} : citation introuvable dans la page")
            continue
        why = screened(kind, quote)
        if why:
            out.dropped.append(f"condition {kind} : {why}")
            continue
        out.conditions.append(_condition(item, quote, institutions, groups, programme))

    for item in obj.get("academic") or []:
        if not isinstance(item, dict) or item.get("kind") not in ACADEMIC_KINDS:
            continue
        quote = _cited(item.get("quote"), folded)
        if quote is None or not _ACADEMIC_RE[item["kind"]].search(quote):
            out.dropped.append(f"academic {item['kind']} : citation introuvable ou hors sujet")
            continue
        out.facts["academic"].append({"kind": item["kind"], "quote": quote})
    return out
