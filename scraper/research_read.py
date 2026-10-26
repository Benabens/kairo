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
# Une citation est une phrase, pas un paragraphe : le catalogue est lu par tous les comptes, la
# plupart des sites interdisent d'en republier le contenu (docs/recherche/CONDITIONS.md).
QUOTE_MAX = 320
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
# « outside Japan », « non-US universities », « other than Switzerland » : le pays nommé est
# EXCLU — s'il suit le mot (« excluding overseas campuses » n'exclut aucun pays). « non-EU
# students are also welcome », « both inside and outside the EU » ouvrent au lieu d'exclure :
# illisible, à vérifier.
_OUTSIDE_RE = re.compile(
    r"\boutside\b|\bother than\b|\bexcept\b|\bexcluding\b|"
    r"\bnot (?:enrolled|based|studying|located) (?:in|at)\b|\b(?:non|Non|NON)[- ](?=[A-Z])",
    re.I,
)
_ALSO_RE = re.compile(
    r"\balso\b|\btoo\b|\bas well\b|\bwelcome\b|\bboth\b|\binside\b|\bwithin\b", re.I
)
# Ce qui suit le mot d'exclusion, jusqu'à la ponctuation : ses premiers mots doivent nommer le pays.
_SPAN_END_RE = re.compile(r"[,;.()\n]")
_SPAN_WORDS = 6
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


def country_sense(said: str, kind: str, groups: dict[str, list[str]]) -> tuple[bool, bool]:
    """(pays exclus, phrase mêlée). Les pays sont exclus quand ils suivent un mot d'exclusion
    (« outside the EU ») OU que la phrase les écarte (« US citizens are not eligible ») — les
    deux à la fois s'annulent : « Students from outside the EU are not eligible » réserve à l'UE.
    Mêlée : un pays nommé aussi hors de l'exclusion (« (non-US) studying at a US institution »,
    « must be EU citizens; applicants from outside the EU need a permit ») — illisible."""
    outside = False
    rest = said
    for m in _OUTSIDE_RE.finditer(said):
        tail = said[m.end() :]
        stop = _SPAN_END_RE.search(tail)
        span = " ".join((tail[: stop.start()] if stop else tail).split()[:_SPAN_WORDS])
        if countries_in(" ".join(span.split()[:4]), kind, groups) is None:
            continue
        outside = True
        rest = rest.replace(span, " ", 1)
    excluded = bool(_EXCLUDES_RE.search(said))
    mixed = outside and countries_in(_OUTSIDE_RE.sub(" ", rest), kind, groups) is not None
    return outside != excluded, mixed or (outside and bool(_ALSO_RE.search(said)))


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
_YEAR_RE = re.compile(
    rf"(?<![\w]){_NUM}(?:st|nd|rd|th)?[- ]?(?:\s*(?:or|and|,|-|to)\s*{_NUM}(?:st|nd|rd|th)?[- ]?)*"
    r"\s*-?\s*years?\b",
    re.I,
)
# Ce qui suit un « N years » et n'est pas une année d'études : un âge (« 18 years old »), la
# durée d'un cursus (« a four-year bachelor degree »).
_AGE_RE = re.compile(r"\s*(?:old\b|of age\b)", re.I)
# Un CARDINAL suivi d'un cursus (« four-year bachelor ») ; un ordinal reste une année (« 2nd
# year Bachelor »).
_DEGREE_LENGTH_RE = re.compile(
    r"\s*-?\s*(?:long\s+)?(?:bachelor|degree|programme|program|course|curriculum|"
    r"undergraduate|integrated)",
    re.I,
)
_ORDINAL_RE = re.compile(r"\d(?:st|nd|rd|th)\b|first|second|third|fourth|fifth", re.I)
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
    for m in _YEAR_RE.finditer(quote):
        if _AGE_RE.match(quote, m.end()):
            continue
        if not _ORDINAL_RE.search(m.group(0)) and _DEGREE_LENGTH_RE.match(quote, m.end()):
            continue
        years = [_n(w) for w in re.findall(rf"(?<![\w]){_NUM}", m.group(0), re.I)]
        return min(years), None, None if _OPEN_ENDED_RE.search(quote) else max(years)
    return None


_LEVEL_WORDS = (
    ("bsc", re.compile(r"undergrad|bachelor|\bb\.?sc\b|\bb\.?s\.?\b", re.I)),
    ("msc", re.compile(r"master|\bm\.?sc\b|(?<!under)graduate student|graduate-level", re.I)),
    ("phd", re.compile(r"ph\.?d|doctoral|(?<!under)graduate student", re.I)),
)
_NEGATED_RE = re.compile(
    r"\bnot\s+(?:eligible|open|accepted)|\bineligible\b|\b(?:cannot|may not) apply", re.I
)
_EXCLUDES_RE = re.compile(rf"{_NEGATED_RE.pattern}|\bexcluded\b", re.I)
_ALL_LEVELS = ("bsc", "msc", "phd")


# « (not a PhD) », « must not be enrolled in a PhD », « No PhD students », « excluding PhD
# students » : le niveau qui suit la négation est exclu, le reste de la phrase dit ceux qui
# sont admis.
_NOT_LEVEL_RE = re.compile(
    r"\b(?:not|no|cannot|excluding|except(?:\s+for)?)\s+"
    r"(?:(?:be|currently|yet|enrolled|registered|pursuing|in|an?|the|for)\s+){0,4}"
    r"(ph\.?d|doctoral|master'?s?|bachelor'?s?|undergrad\w*)",
    re.I,
)
# Un diplôme OBTENU (« must not already hold a PhD », « have completed a bachelor's ») ne dit
# pas le niveau d'études en cours : la phrase reste à vérifier.
_HOLDS_RE = re.compile(
    r"\b(?:hold|holds|holding|obtained|earned|completed|graduated)\b[^.;]{0,40}?"
    r"\b(?:degree|ph\.?d|doctora|master|bachelor)|\bdegree holders?\b|"
    r"\bgraduates\b(?!\s+students?)",
    re.I,
)


def _named_levels(text: str) -> set[str]:
    return {level for level, rx in _LEVEL_WORDS if rx.search(text)}


def levels_of(quote: str) -> tuple[tuple[str, ...], bool] | None:
    """(niveaux admis, phrase d'exclusion seulement) ; None si la phrase n'en nomme aucun.

    Chaque proposition se lit à part : « Open to undergraduates; PhD students are not eligible »
    admet le bachelor ; « PhD students are not eligible » seule exclut le doctorat (le reste est
    admis, et la phrase est une exclusion) ; « (not a PhD) » exclut ce qui suit « not »."""
    text = quote.replace("’", "'")
    if _HOLDS_RE.search(text):
        return None
    admitted: set[str] = set()
    excluded: set[str] = set()
    for clause in re.split(r"[;.]|\bbut\b|\bwhile\b", text):
        for m in _NOT_LEVEL_RE.finditer(clause):
            excluded |= _named_levels(m.group(1))
        rest = _NOT_LEVEL_RE.sub(" ", clause)
        named = _named_levels(rest)
        if not named:
            continue
        if _NEGATED_RE.search(rest):
            excluded |= named
        else:
            admitted |= named
    if not admitted and not excluded:
        return None
    if admitted:
        kept = tuple(lv for lv in _ALL_LEVELS if lv in admitted and lv not in excluded)
        return (kept, False) if kept else None
    rest_levels = tuple(lv for lv in _ALL_LEVELS if lv not in excluded)
    return (rest_levels, True) if rest_levels else None


# --------------------------------------------------------------------------- #
# Dates
# --------------------------------------------------------------------------- #
# Un mot qui annonce la clôture ; « submit » n'en est pas un (« submitted between … and … »).
_CLOSING_RE = re.compile(
    r"clos(?:e|es|ed|ing)|deadline|\bdue\b|\bby\b|until|no later than|before", re.I
)
# Un intervalle de candidature (« between D and D », « from D to D », « D – D ») se ferme à sa
# fin — s'il suit un mot de candidature ; une date d'ouverture seule n'est pas une date limite.
_JOIN_RE = re.compile(r"\s*(?:,\s*)?(?:to|until|till|through|[–—-]|and)\s*", re.I)
_WINDOW_RE = re.compile(r"appl(?:y|ication)|submi|regist|nominat|candida|\bopen", re.I)
_OPENS_ONLY_RE = re.compile(r"\bopen(?:s|ing|ed)?\b|\bbegin|\bstart|\blaunch", re.I)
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


def _spans(quote: str) -> list[tuple[int, int, date]]:
    """Les dates écrites en entier (année comprise) et sans ambiguïté, avec leur place."""
    out: list[tuple[int, int, date]] = []
    for m in _DATE_RE.finditer(quote):
        readings = set(_candidates(m))
        if len(readings) == 1:
            out.append((m.start(), m.end(), readings.pop()))
    return out


def _dates(quote: str) -> list[tuple[int, date]]:
    return [(start, d) for start, _, d in _spans(quote)]


def deadline_of(quote: str) -> date | None:
    """La date limite d'une phrase : la première date après un mot de clôture (« close »,
    « deadline », « by »…) ; sinon la seule date écrite, si rien ne dit qu'elle ouvre ; sinon la
    fin d'un intervalle de candidature (« apply between 1 November and 16 December »). Plusieurs
    dates sans indice, une ouverture seule : aucune."""
    found = _spans(quote)
    for cue in _CLOSING_RE.finditer(quote):
        after = [d for start, _, d in found if start >= cue.end()]
        if after:
            return after[0]
    if len(found) == 1:
        start, _, d = found[0]
        return None if _OPENS_ONLY_RE.search(quote[:start]) else d
    since = 0
    for (s1, e1, d1), (s2, e2, d2) in zip(found, found[1:], strict=False):
        between = quote[e1:s2]
        joined = _JOIN_RE.fullmatch(between) is not None and (
            not between.strip().lower().startswith("and")
            or re.search(r"\bbetween\s*$", quote[since:s1], re.I) is not None
        )
        if joined and _WINDOW_RE.search(quote[since:s1]) and d1 <= d2:
            return d2
        since = e1 if not joined else e2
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
        m2 = m2 or m1  # « July 6-24, 2027 » : un seul mois pour les deux jours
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
# Un salaire (« paid ») ou une allocation (« stipend ») : les mots qui le disent. Un logement ou
# un voyage pris en charge n'en est pas un.
_SALARY_RE = re.compile(r"salary|salaries|\bwages?\b|remunerat|compensat|\bpaid\b", re.I)
_STIPEND_RE = re.compile(
    r"stipend|allowance|scholarship|\bgrant\b|\baward\b|subsistence|bursar|fellowship pays", re.I
)
_AMOUNT_RE = re.compile(
    r"(?:chf|eur|usd|gbp|€|\$|£)\s?\d|\d[\d,.'’]*\s?(?:chf|eur|euros?|usd|gbp|€|\$|£)", re.I
)
# Ce qui dit à lui seul qu'on n'est pas payé…
_UNPAID_RE = re.compile(
    r"unpaid|not paid|volunteer|self[- ]funded|non[- ]rémunéré|"
    r"\b(?:does|do|will|would|can) not (?:pay|fund)|"
    r"\b(?:doesn't|don't|won't|cannot|can't) (?:pay|fund)|\bnot (?:funded|remunerated)|"
    r"\bno (?:stipend|salary|funding|financial support|remuneration|payment|compensation)|"
    r"without (?:pay|remuneration|a stipend|funding)",
    re.I,
)
# … et ce qui ne le dit que si la même proposition parle d'argent (« does not provide a
# stipend » ; « travel is not covered » ne dit rien du salaire).
_NOT_GIVEN_RE = re.compile(
    r"\b(?:does|do|will|would|can) not (?:provide|offer|cover|include)|"
    r"\b(?:doesn't|don't|won't|cannot|can't) (?:provide|offer|cover|include)|"
    r"\bnot (?:provided|covered|offered|included)|"
    r"at (?:their|your) own (?:cost|expense)|cover (?:their|your) own|"
    r"own (?:travel|living) (?:costs|expenses)",
    re.I,
)
_MONEY_RE = re.compile(r"\bfunding\b|financial|\bpay(?:ment)?\b", re.I)
_CLAUSE_RE = re.compile(r";|\.(?=\s|$)|\bbut\b|\bhowever\b|\bwhereas\b", re.I)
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


def funding_value(value: str, quote: str) -> str | None:
    """Le financement que la PHRASE dit — le code tranche, la lecture du modèle ne fait que
    départager une somme seule : « unpaid » si elle dit qu'on ne l'est pas ; « paid » pour un
    salaire ; « stipend » pour une allocation ou une bourse ; None si elle ne dit rien de tel."""
    unpaid = salary = stipend = amount = False
    for clause in _CLAUSE_RE.split(quote):
        money = bool(
            _SALARY_RE.search(clause) or _STIPEND_RE.search(clause) or _MONEY_RE.search(clause)
        )
        if _UNPAID_RE.search(clause) or (money and _NOT_GIVEN_RE.search(clause)):
            unpaid = True
            continue
        if _NOT_GIVEN_RE.search(clause):
            continue
        salary |= bool(_SALARY_RE.search(clause))
        stipend |= bool(_STIPEND_RE.search(clause))
        amount |= bool(_AMOUNT_RE.search(clause))
    if unpaid:
        # « Unpaid, but a housing stipend is provided » : les deux à la fois, à vérifier.
        return None if salary or stipend or amount else "unpaid"
    if salary and not stipend:
        return "paid"
    if stipend and not salary:
        return "stipend"
    if salary or amount:
        return value if value in ("paid", "stipend") else None
    return None


def funding_reads(value: str, quote: str) -> bool:
    """La lecture du modèle est-elle celle de la phrase ?"""
    return funding_value(value, quote) == value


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


class TooLong(ValueError):
    """Une citation retrouvée mais trop longue pour en être une (`QUOTE_MAX`)."""


def _cited(quote: object, folded_page: str) -> str | None:
    """La citation nettoyée, retrouvée mot pour mot (forme repliée) ; None sinon. Trop longue :
    `TooLong` — un paragraphe n'est pas une citation."""
    q = " ".join(str(quote or "").split())
    fq = _fold(q)
    if len(fq) < _MIN_QUOTE or fq not in folded_page:
        return None
    if len(q) > QUOTE_MAX:
        raise TooLong(q[:40])
    return q


def _quote_of(raw: object, folded: str, label: str, dropped: list[str]) -> str | None:
    try:
        quote = _cited(raw, folded)
    except TooLong:
        dropped.append(f"{label} : citation trop longue")
        return None
    if quote is None:
        dropped.append(f"{label} : citation introuvable dans la page")
    return quote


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
        negated, mixed = country_sense(said, kind, groups)
        residents = (
            kind == "citizenship" and not negated and bool(re.search(r"resident", quote, re.I))
        )
        return el.Condition(
            kind,
            quote,
            countries=countries or (),
            residents=residents,
            readable=countries is not None and not mixed,
            negated=negated,
        )
    if kind == "study_year":
        years = years_of(quote)
        if years is None:
            return el.Condition(kind, quote, readable=False)
        lo, sure, hi = years
        return el.Condition(kind, quote, year_min=lo, year_min_sure=sure, year_max=hi)
    if kind == "study_level":
        read_levels = levels_of(quote)
        if read_levels is None:
            return el.Condition(kind, quote, readable=False)
        levels, negated = read_levels
        return el.Condition(kind, quote, levels=levels, negated=negated)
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
        quote = _quote_of(raw["quote"], folded, "deadline", out.dropped)
        if quote is not None:
            found = deadline_of(quote)
            fact: dict = {"date": None, "quote": quote}
            if found and found >= today:
                fact["date"] = out.deadline = found.isoformat()
            elif found:
                fact["past"] = found.isoformat()  # édition passée : la prochaine reste à lire
            out.facts["deadline"] = fact

    raw = obj.get("period") if isinstance(obj.get("period"), dict) else {}
    if raw.get("quote"):
        quote = _quote_of(raw["quote"], folded, "period", out.dropped)
        if quote is not None:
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
        quote = _quote_of(raw["quote"], folded, "funding", out.dropped)
        if quote is None:
            pass
        elif (value := funding_value(raw["value"], quote)) is None:
            out.dropped.append(f"funding : « {raw['value']} » ne se lit pas dans la citation")
        else:
            out.facts["funding"] = {"value": value, "quote": quote}

    for item in obj.get("conditions") or []:
        if not isinstance(item, dict):
            continue
        kind = item.get("kind")
        if kind not in CONDITION_KINDS:
            out.dropped.append(f"condition : genre inconnu ({str(kind)[:30]})")
            continue
        quote = _quote_of(item.get("quote"), folded, f"condition {kind}", out.dropped)
        if quote is None:
            continue
        why = screened(kind, quote)
        if why:
            out.dropped.append(f"condition {kind} : {why}")
            continue
        out.conditions.append(_condition(item, quote, institutions, groups, programme))

    for item in obj.get("academic") or []:
        if not isinstance(item, dict) or item.get("kind") not in ACADEMIC_KINDS:
            continue
        try:
            quote = _cited(item.get("quote"), folded)
        except TooLong:
            quote = None
        if quote is None or not _ACADEMIC_RE[item["kind"]].search(quote):
            out.dropped.append(f"academic {item['kind']} : citation introuvable ou hors sujet")
            continue
        out.facts["academic"].append({"kind": item["kind"], "quote": quote})
    return out
