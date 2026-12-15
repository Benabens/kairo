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
from scoring import geo
from scoring.geo import EU_EEA, REGIONS

# À incrémenter quand la lecture change : les pages sont alors relues par le modèle.
# 26/10 : négations, atténuations et listes lues par le code (relectures 3 à 5).
# 15/12 : condition `restricted_group` (programme réservé à un public) — toutes les pages se
# relisent une fois.
VERSION = 5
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
_EFTA = frozenset({"CH", "IS", "LI", "NO"})
_EFTA_RE = re.compile(r"(?<![A-Za-z])(?:EFTA|AELE)(?![A-Za-z])|european free trade", re.I)
# Le nom anglais de chaque pays de geo.py (« Finland », « Norway »…) ; pas ses noms locaux : dans
# « für … Studierende an Hochschulen in Deutschland », l'Allemagne est la destination.
_GEO_NAMES: dict[str, tuple[str, ...]] = {
    code: (names[0],) for code, names in geo._COUNTRIES.items() if len(names[0]) > 3
}
# Une énumération de noms propres (« Finland, Sweden, Norway and Denmark », « EU/EFTA ») :
# un seul élément inconnu et la phrase est illisible — jamais un pays perdu en silence.
_LIST_ITEM = r"[A-Z][\w.'+-]*(?:\s+[A-Z][\w.'+-]*){0,2}"
_LIST_SEP = r"\s*(?:,|/|&|\band\b|\bor\b)\s*"
_LIST_RE = re.compile(rf"{_LIST_ITEM}(?:{_LIST_SEP}{_LIST_ITEM})+")
_EU_RE = re.compile(r"(?<![A-Za-z])(?:EU|E\.U\.)(?![A-Za-z])|european union", re.I)
_EEA_RE = re.compile(r"(?<![A-Za-z])EEA(?![A-Za-z])|european economic area", re.I)
_NORTH_AMERICA_RE = re.compile(r"north americ", re.I)
_EUROPE_RE = re.compile(r"\beurope(?:an)?\b", re.I)
# --------------------------------------------------------------------------- #
# Négations : une phrase ne se lit que si CHACUNE de ses négations a une forme connue ; sinon
# elle reste « à vérifier » (troisième relecture, 26/10 : une tournure inconnue inversait le
# sens). Une négation connue compte une fois ; deux s'annulent (« Students from outside the EU
# are not eligible » réserve à l'UE).
# --------------------------------------------------------------------------- #
_NEG_TOKEN_RE = re.compile(
    r"\bnot\b|n't\b|\bno\b|\bnon\b|\bnever\b|\bnor\b|\bneither\b|\bwithout\b|\bunless\b|"
    r"\bcannot\b|\bunable\b|\bineligible\b|\bexclud\w*|\bexcept\b|\boutside\b|\bother\s+than\b|"
    r"\bnicht\b|\bkein\w*|\bausgeschlossen\b|\bne\b|\bn'|\bpas\b|\bsauf\b|\bhors\b",
    re.I,
)
# Les formes qui écartent un public (« are not eligible », « will not be considered », « we do
# not accept », « not intended for »).
_EXCLUDES_RE = re.compile(
    r"\bnot\s+(?:be\s+)?(?:eligible|open|accepted|considered|admitted|allowed|permitted)\b|"
    r"\bineligible\b|\bexcluded\b|\b(?:barred|disqualified|prohibited)\b|"
    r"n't\s+(?:be\s+)?(?:eligible|open|accepted|considered|admitted|allowed|permitted)\b|"
    r"\b(?:cannot|can't|may\s+not|must\s+not|should\s+not)\s+apply\b|"
    r"\b(?:do|does|will|would|can)\s+not\s+(?:accept|consider|admit)\b|"
    r"\b(?:don't|doesn't|won't)\s+(?:accept|consider|admit)\b|"
    r"\bnot\s+(?:intended|designed|meant|available)\s+for\b",
    re.I,
)
# « outside the EU », « non-US », « other than Switzerland », « not EU citizens », « must not be
# US citizens » : la négation porte sur le pays qui la suit (quatre mots au plus).
_OUTSIDE_RE = re.compile(
    r"\b(?:outside(?:\s+of)?|other\s+than|except(?:\s+for)?|excluding|not|non|cannot)\b[- ]?",
    re.I,
)
# « not eligible for the stipend » : seule une aide est fermée, pas le programme — à vérifier.
_AID_ONLY_RE = re.compile(
    r"\b(?:eligible|considered|accepted|qualify|apply)\s+for\s+(?:[\w'-]+\s+){0,3}?"
    r"(?:funding|stipends?|scholarships?|financial|grants?|travel|housing|accommodation|"
    r"allowances?|salary|fellowships?|support|reimbursement)",
    re.I,
)
# Ce qui préfère, conseille, ferme ou excepte au lieu d'imposer (« Preference will be given to »,
# « closed to », « with the exception of », « will need a visa », « apply via the internal
# call », « typically too early ») : la phrase n'impose rien de lisible — à vérifier.
_HEDGE_RE = re.compile(
    r"prefer|priorit|encourag|typically|usually|generally|ideally|\binstead\b|exception|"
    r"\bclosed\b|\black|recommend|suggest|strongly|\binvit|\bvisas?\b|\bpermits?\b|"
    r"separate|internal call|apply\s+(?:via|through)|too\s+(?:early|late)|"
    r"\b(?:will|would|may|might)\s+need\b|depend|welcom|primarily|mainly|mostly|\bmost\b|"
    r"majority|aimed at|\btarget|(?:may|could|might) be considered|apart from|\bevery\b|"
    r"particularly|especially|"
    r"\b(?:everyone|everybody|anyone|all(?:\s+\w+){0,2})\s+but\b",
    re.I,
)
# Ce qui IMPOSE : sans lui, « Non-EU students may apply » ouvre sans rien fermer, et « Most
# participants come from US universities » décrit sans rien réserver.
_ADMITS_RE = re.compile(r"\beligible\b|\baccept|\badmit|\bqualif|available to", re.I)
_IMPOSES_RE = re.compile(
    r"\bonly\b|\bmust\b|limited to|restricted to|reserved for|exclusively|open to|"
    r"designed for|intended for|required|\bshould be\b|\bneed to be\b|\bhave to be\b|"
    r"\bnur\b|ausschließlich|\bfür\b|réservé|uniquement|seulement|\bouvert aux?\b|"
    r"\bdoi(?:t|vent)\b",
    re.I,
)
# Ce qui ouvre au lieu de restreindre, ou rend la phrase conditionnelle : à vérifier.
_WIDENS_RE = re.compile(
    r"\binternational\b|\bforeign\b|\babroad\b|\bworldwide\b|\bregardless\b|\bincluding\b|"
    r"\bany\s+(?:country|countries|nationality|nationalities|university|universities|institution)|"
    r"\ball\s+(?:countries|nationalities)\b|\bboth\b|\binside\b|\balso\b|\btoo\b|"
    r"\bas\s+well\b|\bwelcome\b|\bunless\b|\bif\b",
    re.I,
)
# Ce qui suit le mot d'exclusion, jusqu'à la ponctuation (« U.S. » n'en est pas une) : ses
# premiers mots doivent nommer le pays.
_SPAN_END_RE = re.compile(r"[,;()\n]|(?<![A-Z])\.(?=\s|$)")
_SPAN_WORDS = 6


def _covered(pos: int, spans: list[tuple[int, int]]) -> bool:
    return any(a <= pos < b for a, b in spans)


def negations_known(text: str, forms: list[tuple[int, int]]) -> bool:
    """Chaque négation de la phrase tombe-t-elle dans une forme connue ?"""
    return all(_covered(t.start(), forms) for t in _NEG_TOKEN_RE.finditer(text))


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
    if _EFTA_RE.search(quote):
        found |= _EFTA
    geo_text = folded.replace("new mexico", " ")  # un État des États-Unis, pas le Mexique
    for code, names in _GEO_NAMES.items():
        if any(_words_in(geo_text, _fold(n)) for n in names):
            found.add(code)
    # « a European university » : l'Europe (UE, EEE, Royaume-Uni, Suisse). Une nationalité
    # « européenne » ne dit pas laquelle : elle reste illisible.
    if kind == "enrolled_country" and _EUROPE_RE.search(quote) and not _EU_RE.search(quote):
        found |= _EUROPE
    return tuple(sorted(found)) or None


def unknown_in_list(text: str, kind: str, groups: dict[str, list[str]]) -> bool:
    """Une énumération où un nom propre n'est pas un pays connu, à côté d'un qui l'est."""
    for m in _LIST_RE.finditer(text):
        items = [i for i in re.split(_LIST_SEP, m.group(0)) if i]
        known = [countries_in(i, kind, groups) is not None for i in items]
        if any(known) and not all(known):
            return True
    return False


def country_sense(said: str, kind: str, groups: dict[str, list[str]]) -> tuple[bool, bool]:
    """(pays exclus, lisible). Chaque négation doit être une forme connue : une exclusion du
    public (« are not eligible ») ou une négation suivie du pays (« outside the EU », « not EU
    citizens ») ; leur nombre dit le sens (impair : exclus). Illisible : une négation inconnue,
    un mot qui ouvre (« international », « both inside and outside »), ou un pays nommé aussi
    hors de l'exclusion (« must be EU citizens; applicants from outside the EU need a permit »)."""
    text = said.replace("’", "'")
    if (
        _WIDENS_RE.search(text)
        or _AID_ONLY_RE.search(text)
        or _HEDGE_RE.search(text)
        or re.search(r"\bbut\b", text, re.I)
        or unknown_in_list(text, kind, groups)
    ):
        return False, False
    forms = [m.span() for m in _EXCLUDES_RE.finditer(text)]
    count = len(forms)
    excludes = count
    spans: list[str] = []
    for token in _NEG_TOKEN_RE.finditer(text):
        if _covered(token.start(), forms):
            continue
        m = _OUTSIDE_RE.match(text, token.start())
        if m is None:
            return False, False
        tail = text[m.end() :]
        stop = _SPAN_END_RE.search(tail)
        span = " ".join((tail[: stop.start()] if stop else tail).split()[:_SPAN_WORDS])
        if countries_in(" ".join(span.split()[:4]), kind, groups) is None:
            return False, False
        forms.append((token.start(), m.end()))
        count += 1
        spans.append(span)
    if spans:
        rest = text
        for span in spans:
            rest = rest.replace(span, " ", 1)
        if countries_in(_OUTSIDE_RE.sub(" ", rest), kind, groups) is not None:
            return False, False
        # « Non-EU students may apply » : la négation seule, sans rien qui impose.
        if not excludes and not _IMPOSES_RE.search(text):
            return False, False
    if count == 0 and not (_IMPOSES_RE.search(text) or _ADMITS_RE.search(text)):
        return False, False
    return count % 2 == 1, True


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
_COMPLETED_CLASS_RE = re.compile(
    r"complet(?:ed|ing|ion of)\s+(?:the\s+|their\s+|your\s+)?"
    r"(freshman|sophomore|junior|senior)\s+year",
    re.I,
)
# Une année dite au futur : on y sera à la rentrée qui suit le programme.
# Le futur ne vaut que s'il porte sur la classe ou l'année elle-même (« will be juniors »,
# « entering their junior year », « rising ») ; « will be enrolled in fall 2027 » ou « current
# sophomores … returning in the fall » parlent de l'année en cours.
_CLASS_OR_YEAR = (
    r"(?:freshm|sophom|junior|senior|first|second|third|fourth|fifth|\d(?:st|nd|rd|th))"
)
_FUTURE_YEAR_RE = re.compile(
    rf"\brising\b|\bwill\s+be\s+(?:in\s+)?(?:a\s+|an\s+|their\s+|the\s+)?{_CLASS_OR_YEAR}|"
    rf"\bentering\s+(?:their\s+|the\s+|your\s+)?{_CLASS_OR_YEAR}",
    re.I,
)
_COMPLETED_RE = re.compile(
    r"complet(?:ed|ing|ion of)\s+(?:the\s+|their\s+|your\s+)?"
    rf"(?:at\s+least\s+|a\s+minimum\s+of\s+)?{_NUM}"
    r"(?:st|nd|rd|th)?\s+(?:full[- ]time\s+|academic\s+|full\s+)?(?:years?|semesters?)",
    re.I,
)
# « 2nd year or above », « at least » : l'année donnée est un plancher, pas une fourchette.
_OPEN_ENDED_RE = re.compile(
    r"or (?:above|higher|later|more|beyond)|and (?:above|higher|beyond|up)\b|at least|minimum|"
    r"\bonwards?\b|\bupwards?\b",
    re.I,
)
_BY_START_RE = re.compile(
    r"\bby\s+(?:the\s+)?(?:start|beginning|time|summer|june|july|august)|before\s+the\s+"
    r"(?:start|beginning)",
    re.I,
)
_FIRST_YEARS_OUT_RE = re.compile(
    r"first[- ]year\s+(?:students?|undergraduates?)?\s*(?:are|is)\s+not\s+eligible", re.I
)
# « 2nd or 3rd year », « third-year and fourth-year » : l'énumération entière.
_YEAR_UNIT = rf"{_NUM}(?:st|nd|rd|th)?"
_YEAR_RE = re.compile(
    rf"(?<![\w])(?:{_YEAR_UNIT}(?:[- ]?years?)?\s*(?:or|and|,|-|to)\s*)*{_YEAR_UNIT}[- ]?"
    r"\s*-?\s*years?\b",
    re.I,
)
# Ce qui suit un « N years » et n'est pas une année d'études : un âge (« 18 years old »), la
# durée d'un cursus (« a four-year bachelor degree »).
_AGE_RE = re.compile(r"\s*(?:old\b|of age\b)", re.I)
# « N years of X » : seulement des années d'études (« of study », « of a 4-year degree »).
_YEARS_OF_RE = re.compile(r"\s+of\s+(\w+)", re.I)
_STUDY_OF = {
    "study",
    "studies",
    "university",
    "undergraduate",
    "college",
    "bachelor",
    "bachelors",
    "the",
    "your",
    "their",
    "his",
    "her",
    "a",
    "an",
    "full",
    "full-time",
    "academic",
    "higher",
    "degree",
    "coursework",
    "school",
}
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


# Une rentrée nommée juste après la classe ou l'année (« juniors or seniors in Fall 2027 », « in
# the 2027-2028 academic year ») : postérieure au jour de lecture, elle vaut « rising ».
_DATED_RE = re.compile(
    r"\s*(?:[\w-]+\s+){0,3}?(?:in|during|for)\s+(?:the\s+)?"
    r"(?:(?:fall|autumn)\s+(?:semester\s+)?(?:of\s+)?(20\d\d)|"
    r"(20\d\d)\s*[-/–]\s*(?:20)?\d\d\b|academic\s+year\s+(20\d\d))",
    re.I,
)


# Toute rentrée ou année universitaire nommée (« as of Fall 2027 », « by fall 2027 », « 2027 fall
# semester », « 2026-27 ») : si `_DATED_RE` ne la situe pas juste après la classe, l'année est à
# vérifier (huitième relecture).
_TERM_RE = re.compile(
    r"\b(?:fall|autumn)\b[^.;]{0,25}?\b20\d\d\b|\b20\d\d\b[^.;]{0,15}?\b(?:fall|autumn)\b|"
    r"academic\s+year|\b20\d\d\s*[-/–]\s*(?:20)?\d\d\b",
    re.I,
)


def _dated_later(quote: str, end: int, today: date | None) -> bool:
    m = _DATED_RE.match(quote, end)
    if m is None or today is None:
        return False
    year = int(next(g for g in m.groups() if g))
    return date(year, 9, 1) > today


def years_of(
    quote: str, today: date | None = None
) -> tuple[int | None, int | None, int | None] | None:
    """(année min, année min sûre, année max) d'études EN COURS au moment de candidater, lues
    dans la phrase ; None si elle ne se lit pas (« final year » dépend de la longueur du cursus).

    « completed two years by the start » : on peut être en 2e année. Sans « by the start »,
    on ne sait pas si l'on compte à la candidature (3e année) ou au début du programme (2e) :
    min 2, sûr à partir de 3. Une négation autre que « first-year students are not eligible »
    rend la phrase illisible (« Graduating seniors are not eligible »)."""
    text = quote.replace("’", "'")
    # « (not PhD) » parle du niveau, pas de l'année : connue aussi.
    known = [m.span() for rx in (_FIRST_YEARS_OUT_RE, _NOT_LEVEL_RE) for m in rx.finditer(text)]
    if (
        not negations_known(text, known)
        or _AID_ONLY_RE.search(text)
        or _HEDGE_RE.search(text)
        or _WIDENS_RE.search(text)
    ):
        return None
    # « one year of study remaining », « 3rd year of a Bachelor's or 1st year of a Master's » :
    # l'année se compte autrement, à vérifier.
    counted_in = {
        level
        for word in re.findall(
            r"years?\s+of\s+(?:a|an|the|their|your|his|her)?\s*([\w']+)", text, re.I
        )
        for level in _named_levels(word)
    }
    if re.search(r"remaining|\bleft\b", text, re.I) or len(counted_in) > 1:
        return None
    m = _COMPLETED_CLASS_RE.search(quote)
    if m:
        n = _CLASSES[m.group(1).lower()]
        return (n, None, None) if _BY_START_RE.search(quote) else (n, n + 1, None)
    m = _COMPLETED_RE.search(quote)
    if m:
        n = _n(m.group(1))
        if "semester" in m.group(0).lower():
            n = (n + 1) // 2
        return (n, None, None) if _BY_START_RE.search(quote) else (n, n + 1, None)
    if _FIRST_YEARS_OUT_RE.search(quote):
        return 2, None, None
    # « rising juniors and seniors », « who will be juniors or seniors in fall 2027 » : le futur
    # vaut pour toute l'énumération — on y est l'année d'avant.
    last_class = max((m.end() for m in _CLASS_RE.finditer(quote)), default=None)
    last_year = max((m.end() for m in _YEAR_RE.finditer(quote)), default=None)
    situated = [e for e in (last_class, last_year) if e is not None and _DATED_RE.match(quote, e)]
    if (
        _TERM_RE.search(quote)
        and not situated
        and not re.search(r"\bcurrent", quote, re.I)
        and not _FUTURE_YEAR_RE.search(quote)
    ):
        return None
    dated = any(_dated_later(quote, end, today) for end in situated)
    rising = bool(_FUTURE_YEAR_RE.search(quote) or dated) and not re.search(
        r"\bcurrent", quote, re.I
    )
    classes = [
        _CLASSES[c.lower().rstrip("s") if not c.lower().startswith("fresh") else "freshman"]
        - (1 if rising else 0)
        for _, c in _CLASS_RE.findall(quote)
    ]
    # « who have completed their sophomore or junior year » : on est dans l'année d'après, ou
    # encore dans celle-là à la candidature — la fourchette s'élargit d'un an vers le haut.
    done = (
        1
        if re.search(
            r"complet\w*\s+(?:\w+\s+){0,3}?(?:freshm|sophom|junior|senior|\d|first|second|third|fourth)",
            quote,
            re.I,
        )
        else 0
    )
    if classes:
        return min(classes), None, max(classes) + done
    if re.search(r"\b(final|last)\b[^.]{0,20}\byears?\b", quote, re.I):
        return None
    for m in _YEAR_RE.finditer(quote):
        if _AGE_RE.match(quote, m.end()):
            continue
        after = _YEARS_OF_RE.match(quote, m.end())
        if after and after.group(1).lower() not in _STUDY_OF:
            return None  # « 2 years of research experience » : pas une année d'études
        if not _ORDINAL_RE.search(m.group(0)) and _DEGREE_LENGTH_RE.match(quote, m.end()):
            continue
        years = [
            max(1, _n(w) - (1 if rising else 0))
            for w in re.findall(rf"(?<![\w]){_NUM}", m.group(0), re.I)
        ]
        return min(years), None, None if _OPEN_ENDED_RE.search(quote) else max(years) + done
    return None


_LEVEL_WORDS = (
    ("bsc", re.compile(r"undergrad|bachelor|\bb\.?sc\b|\bb\.?s\.?\b", re.I)),
    ("msc", re.compile(r"master|\bm\.?sc\b|(?<!under)graduate student|graduate-level", re.I)),
    ("phd", re.compile(r"ph\.?d|doctoral|(?<!under)graduate student", re.I)),
)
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
    r"\bgraduates\b(?!\s+students?)|\bgraduat(?:ed|ing)\b",
    re.I,
)


def _named_levels(text: str) -> set[str]:
    return {level for level, rx in _LEVEL_WORDS if rx.search(text)}


def levels_of(quote: str) -> tuple[tuple[str, ...], bool] | None:
    """(niveaux admis, phrase d'exclusion seulement) ; None si la phrase n'en nomme aucun.

    Chaque proposition se lit à part : « Open to undergraduates; PhD students are not eligible »
    admet le bachelor ; « PhD students are not eligible » seule exclut le doctorat (le reste est
    admis, et la phrase est une exclusion) ; « (not a PhD) » exclut ce qui suit « not ». Une
    négation d'une autre forme (« must not yet be enrolled in a PhD ») : illisible."""
    text = quote.replace("’", "'")
    if (
        _HOLDS_RE.search(text)
        or _AID_ONLY_RE.search(text)
        or _HEDGE_RE.search(text)
        or _WIDENS_RE.search(text)
    ):
        return None
    admitted: set[str] = set()
    excluded: set[str] = set()
    for clause in re.split(r"[;.]|\bbut\b|\bwhile\b", text):
        forms = [m.span() for rx in (_NOT_LEVEL_RE, _EXCLUDES_RE) for m in rx.finditer(clause)]
        if not negations_known(clause, forms):
            return None
        for m in _NOT_LEVEL_RE.finditer(clause):
            excluded |= _named_levels(m.group(1))
        rest = _NOT_LEVEL_RE.sub(" ", clause)
        named = _named_levels(rest)
        if not named:
            continue
        if _EXCLUDES_RE.search(rest):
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
# Une date limite est la date qui suit un mot de clôture (« close », « deadline », « due ») —
# ou « by / until / before » dans une proposition qui parle de candidature —, ou la fin d'un
# intervalle de candidature (« apply between D and D », « D – D »). Jamais une date qu'un autre
# événement précède (« notified by », « runs until », « letters are due », « extended »).
_STRONG_CLOSE_RE = re.compile(
    r"clos(?:e|es|ed|ing)\b|deadline|\bdue\b|no later than|date limite|clôture|au plus tard|"
    r"bewerbungsschluss|bewerbungsfrist|einsendeschluss|\bfrist\b|spätestens",
    re.I,
)
_WEAK_CLOSE_RE = re.compile(r"\bby\b|\buntil\b|\bbefore\b|\bavant\b|\bjusqu|\bbis\b", re.I)
_APP_RE = re.compile(
    r"appl(?:y|ies|ied|ication|icant)|submi|deadline|regist|nominat|candida|portal|postul|"
    r"inscri|dossier|bewerb|date limite",
    re.I,
)
# Le mot de candidature qui gouverne « by / until / before » (« Applications must be submitted
# by », « Apply by ») ; « applicants » n'en est pas un (« we will get back to all applicants by »).
_APP_VERB_RE = re.compile(
    r"\bappl(?:y|ications?)\b|\bsubmi\w*|\bregist\w*|\bnominat\w*|\bcandidatures?\b|"
    r"\bpostul\w*|\bbewerb\w*|\binscri\w*",
    re.I,
)
_PRIORITY_RE = re.compile(
    r"priority|\bearly\b|preferred|first[- ]round|considered first|"
    r"(?:first|full|best|guaranteed) consideration",
    re.I,
)
_OTHER_EVENT_RE = re.compile(
    r"notif|announc|result|décision|decision|interview|entretien|\bstart|\bbegin|\bruns?\b|\bheld\b|"
    r"takes? place|arriv|letter|reference|recommend|referee|transcript|extend|\boffers?\b|"
    r"respon[sd]|\brepl(?:y|ies)\b|\binform|contact|housing|accommodation|\bvisa|travel|"
    r"insurance",
    re.I,
)
_JOIN_RE = re.compile(r"\s*(?:,\s*)?(?:to|until|till|through|[–—-]|and|au|bis)\s*", re.I)
# Une citation qui n'est QUE la date (« October 15, 2026, 23:59 (JST UTC+9) », « 1st November –
# 16 December 2026 at 13:00 (Central European Time) ») : le modèle l'a donnée pour la date
# limite, et rien d'autre n'y est écrit qu'un mois, un jour de la semaine, une heure, un fuseau.
_BARE_WORDS = frozenset(
    {m.lower().rstrip(".") for m in _MONTHS}
    | {"monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"}
    | {"mon", "tue", "wed", "thu", "fri", "sat", "sun", "st", "nd", "rd", "th", "er"}
    | {"at", "on", "am", "pm", "midnight", "noon", "h", "hrs", "uhr", "à", "le", "du", "au"}
    | {"cet", "cest", "utc", "gmt", "jst", "est", "edt", "pst", "pdt", "cst", "cdt", "bst", "aoe"}
    | {"central", "european", "eastern", "pacific", "standard", "daylight", "time", "local"}
)
_DATE_CLAUSE_RE = re.compile(r";|\n|(?<![A-Z])\.(?=\s+[A-Z]|\s*$)")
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


def _joined(clause: str, since: int, first: tuple[int, int, date], second: tuple) -> bool:
    """Deux dates qui forment un intervalle : « D – D », « D to D », « between D and D »."""
    between = clause[first[1] : second[0]]
    if _JOIN_RE.fullmatch(between) is None:
        return False
    if between.strip().lower().startswith("and"):
        return re.search(r"\bbetween\s*$", clause[since : first[0]], re.I) is not None
    return True


def deadline_of(quote: str) -> date | None:
    """La date limite d'une phrase, proposition par proposition (voir `_STRONG_CLOSE_RE`) ;
    la première qui en est une. Une date d'ouverture, un autre événement, plusieurs dates sans
    indice : aucune."""
    text = quote.replace("’", "'")
    priority = False  # une date prioritaire ou anticipée n'est jamais LA date limite
    for clause in _DATE_CLAUSE_RE.split(text):
        found = _spans(clause)
        since, i = 0, 0
        while i < len(found):
            start, end, day = found[i]
            context = clause[since:start]
            if i + 1 < len(found) and _joined(clause, since, found[i], found[i + 1]):
                _, end2, day2 = found[i + 1]
                if day <= day2 and _APP_RE.search(context) and not _OTHER_EVENT_RE.search(context):
                    if not _PRIORITY_RE.search(clause):
                        return day2
                    priority = True
                since, i = end2, i + 2
                continue
            closing = bool(_STRONG_CLOSE_RE.search(context)) or any(
                _APP_VERB_RE.search(" ".join(context[: w.start()].split()[-6:]))
                for w in _WEAK_CLOSE_RE.finditer(context)
            )
            if closing and not _OTHER_EVENT_RE.search(context):
                if not _PRIORITY_RE.search(clause):
                    return day
                priority = True
            since, i = end, i + 1
    found = _spans(text)
    if (
        not priority
        and 1 <= len(found) <= 2
        and len(_DATE_CLAUSE_RE.split(text.strip().rstrip("."))) == 1
    ):
        rest = text
        for start, end, _ in reversed(found):
            rest = rest[:start] + " " + rest[end:]
        if all(w.lower() in _BARE_WORDS for w in re.findall(r"[^\W\d_]+", rest)):
            return max(day for _, _, day in found)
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
# Une proposition qui nie l'argent : la négation porte sur un mot d'argent qui la suit de près
# (« will not be paid », « do not receive a salary », « no financial compensation »). Toute
# autre négation dans une proposition qui parle d'argent : à vérifier. Une négation sans mot
# d'argent (« travel is not covered ») ne dit rien du financement.
_MONEY_WORD = (
    r"(?:paid|pay|payment|remunerat\w*|compensat\w*|funded|funding|financial|stipends?|"
    r"salary|salaries|wages?|allowance|scholarship|grant|bursary)"
)
_UNPAID_RE = re.compile(
    rf"\bunpaid\b|volunteer|self[- ]funded|non[- ]rémunéré|"
    rf"\b{_MONEY_WORD}\s*:\s*none\b|"
    rf"\bnon[- ]?(?:paid|salaried|remunerated|funded)\b|"
    rf"\bwithout\s+(?:any\s+|a\s+)?{_MONEY_WORD}\b|"
    rf"\bno\s+(?:\w+\s+)?{_MONEY_WORD}\b|"
    rf"(?:\bnot\b|n't\b|\bnever\b)\s+(?:be\s+|being\s+)?"
    rf"(?:paid|remunerated|compensated|funded|salaried)\b|"
    rf"(?:\bnot\b|n't\b|\bnever\b|\bunable\s+to\b|\bcannot\b)\s+(?:\w+\s+)?"
    rf"(?:receive|get|offer|provide|pay|include|give|earn|award|grant)\s+"
    rf"(?:a\s+|an\s+|any\s+)?(?:\w+\s+)?{_MONEY_WORD}\b",
    re.I,
)
_FUNDING_NEG_RE = re.compile(
    r"\bnot\b|n't\b|\bno\b|\bnon\b|\bnever\b|\bwithout\b|\bnor\b|\bunpaid\b|volunteer|"
    r"\bunable\b|\bcannot\b|\bnone\b|self[- ]funded|non[- ]rémunéré",
    re.I,
)
# Une négation qui porte sur le versement, un public ou un supplément (« not paid until the
# end », « not paid to international students », « not paid overtime ») ne dit pas qu'il n'y a
# pas d'aide : à vérifier.
_NOT_ABOUT_EXISTENCE_RE = re.compile(
    r"\buntil\b|\bunless\b|\bexcept\b|\bif\b|\bonly\b|\bbefore\b|\bafter\b|\bdelay|"
    r"\bto\s+(?:\w+\s+)?(?:students|applicants|participants|interns|fellows)\b|international|"
    r"overtime|\bextra\b|additional|bonus|travel|housing|accommodation|insurance",
    re.I,
)
_MONEY_RE = re.compile(rf"\b{_MONEY_WORD}\b", re.I)
# Un frais à payer n'est pas un financement.
_FEE_RE = re.compile(r"\bfees?\b|tuition|\bcharged?\b", re.I)
# « find their own funding », « funded by their home university », « apply for external
# scholarships », « Erasmus+ » : une aide d'ailleurs, à vérifier.
_ELSEWHERE_RE = re.compile(
    r"\bown\s+(?:funding|stipend|scholarship|grant|financ)|find\s+(?:their|your)\s+own|"
    r"\bexternal\s+(?:funding|scholarships?|grants?|support)|home\s+(?:university|institution)|"
    r"erasmus|apply\s+for\s+(?:an?\s+)?(?:external\s+|own\s+)?(?:funding|scholarships?|grants?)|"
    r"(?:expected|required)\s+to\s+(?:be\s+funded|secure|obtain|find)|funded\s+by\s+(?:their|your)",
    re.I,
)
_CLAUSE_RE = re.compile(
    r";|\.(?=\s|$)|[()]|\bbut\b|\bhowever\b|\bwhereas\b|\balthough\b|\bthough\b|"
    r"\bwhile\b|,\s*(?:and|but)\b",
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


def funding_value(value: str, quote: str) -> str | None:
    """Le financement que la PHRASE dit — le code tranche, la lecture du modèle ne fait que
    départager une somme seule : « unpaid » si elle dit qu'on ne l'est pas ; « paid » pour un
    salaire ; « stipend » pour une allocation ou une bourse ; None si elle ne dit rien de tel."""
    if _ELSEWHERE_RE.search(quote) or _HEDGE_RE.search(quote):
        return None
    unpaid = salary = stipend = amount = False
    for clause in _CLAUSE_RE.split(quote.replace("’", "'")):
        if _FEE_RE.search(clause):
            continue
        money = bool(
            _MONEY_RE.search(clause) or _AMOUNT_RE.search(clause) or _UNPAID_RE.search(clause)
        )
        if _FUNDING_NEG_RE.search(clause):
            if not money:
                continue
            forms = [m.span() for m in _UNPAID_RE.finditer(clause)]
            if not all(_covered(t.start(), forms) for t in _FUNDING_NEG_RE.finditer(clause)):
                return None
            if _NOT_ABOUT_EXISTENCE_RE.search(clause):
                return None
            unpaid = True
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
    if salary and stipend:
        return value if value in ("paid", "stipend") else None
    # Une somme seule (« Living costs are about CHF 2,000 ») ne dit pas qu'on la reçoit.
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
    today: date | None = None,
) -> el.Condition:
    kind = raw["kind"]
    # Les valeurs se lisent dans la phrase privée du nom du programme ; la citation gardée
    # reste la phrase entière.
    said = without_name(quote, programme) if programme else quote
    if kind in ("home_institution", "excluded_institution"):
        cited = [" ".join(str(n).split()) for n in raw.get("names") or [] if str(n).strip()]
        # « réservé à » sans négation, « exclu » avec ; sinon le modèle a pu se tromper de genre.
        text = said.replace("’", "'")
        forms = [m.span() for m in _EXCLUDES_RE.finditer(text)]
        negations = len(forms) + sum(
            1 for t in _NEG_TOKEN_RE.finditer(text) if not _covered(t.start(), forms)
        )
        if (
            negations != (1 if kind == "excluded_institution" else 0)
            or _WIDENS_RE.search(text)
            or _HEDGE_RE.search(text)
            or _AID_ONLY_RE.search(text)
        ):
            return el.Condition(kind, quote, names=tuple(cited), readable=False)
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
        negated, readable = country_sense(said, kind, groups)
        residents = (
            kind == "citizenship" and not negated and bool(re.search(r"resident", quote, re.I))
        )
        return el.Condition(
            kind,
            quote,
            countries=countries or (),
            residents=residents,
            readable=countries is not None and readable,
            negated=negated,
        )
    if kind == "study_year":
        years = years_of(quote, today)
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
    if kind == "restricted_group":
        return el.Condition(kind, quote)
    return el.Condition("open", quote)


# --------------------------------------------------------------------------- #
# Filet : un public réservé que le modèle a oublié (`restricted_group`)
# --------------------------------------------------------------------------- #
# Un programme réservé à un public (genre, minorité, première génération) n'est jamais « éligible »
# sur la seule foi du modèle : si la page a une phrase qui réserve le programme et que le modèle n'a
# rendu aucune `restricted_group` (oubli, ou citation jetée), le code cite lui-même la phrase.
# Une phrase qui encourage ou accueille tout le monde n'est PAS une restriction. Un faux positif ne
# coûte qu'un « à vérifier » avec sa phrase ; un oubli ferait voir « éligible » à qui ne l'est pas.
_GROUP = (
    r"(?:female|women|woman|underrepresented|under-represented|first[- ]generation|first[- ]gen)"
)
_RESERVES_RE = re.compile(
    rf"""
    \b(?:female|women|woman|male|men)\b[\s-]+only\b
  | \bonly\s+(?:for\s+|to\s+)?(?:\S+\s+){{0,2}}?\b(?:female|women|woman|male|men)\b
  | \b(?:open|limited|restricted|reserved|available|designed|dedicated|intended|aimed|addressed)
      \s+(?:only\s+)?(?:to|for)\s+(?:\S+\s+){{0,6}}?{_GROUP}\b
  | \bfemale\s+(?:\S+\s+){{0,2}}?(?:students?|applicants?|candidates?|undergraduates?|researchers?
      |scientists?|engineers?)\b
  | \b(?:must|should)\s+(?:be|identify)\s+(?:as\s+)?(?:\S+\s+){{0,6}}?{_GROUP}\b
  | \b[ée]tudiantes\b
  | \br[ée]serv[ée]e?s?\s+(?:aux?|à)\s+(?:\S+\s+){{0,3}}?
      (?:femmes?|[ée]tudiantes|filles|minorit[ée]s|premi[èe]re\s+g[ée]n[ée]ration)\b
  | \b(?:uniquement|exclusivement|seulement)\s+(?:aux?\s+|pour\s+les\s+)?(?:\S+\s+){{0,2}}?
      (?:femmes?|[ée]tudiantes|filles)\b
  | \bfemmes?\s+(?:uniquement|exclusivement|seulement)\b
    """,
    re.I | re.X,
)
_INCLUSIVE_RE = re.compile(
    r"""
    encourag | welcom | regardless | irrespective | all\s+genders | any\s+gender | gender[- ]neutral
  | invit\w*\s+(?:\S+\s+){0,3}to\s+apply
  | \b(?:women|men|female|male)\s*(?:,|and|or|&)\s*(?:men|women|male|female|non-?binary)\b
  | \b(?:men|male)\s+and\s+(?:women|female)\b
  | [ée]tudiants?\s+(?:et|ou)\s+[ée]tudiantes | [ée]tudiant[·.(]e | femmes?\s+et\s+hommes
  | [ée]tudiantes\s+(?:et|ou)\s+(?:les\s+|des\s+|aux\s+)?[ée]tudiants
  | chercheuses\s+(?:et|ou)\s+(?:les\s+|des\s+)?chercheurs
  | hommes?\s+et\s+femmes | bienvenu
    """,
    re.I | re.X,
)
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-ZÀ-ÝÉ])")
_CLAUSE_SPLIT_RE = re.compile(r"\s*[;:,]\s+")


def reserved_to_group(page: str) -> str | None:
    """La première phrase de la page (ou, si elle dépasse `QUOTE_MAX`, sa proposition) qui réserve
    le programme à un public ; None s'il n'y en a aucune. Texte recopié tel quel de la page."""
    for line in (page or "").splitlines():
        for sentence in _SENTENCE_SPLIT_RE.split(line):
            sentence = " ".join(sentence.split())
            if not _RESERVES_RE.search(sentence) or _INCLUSIVE_RE.search(sentence):
                continue
            if len(sentence) <= QUOTE_MAX:
                return sentence
            for clause in _CLAUSE_SPLIT_RE.split(sentence):
                if _RESERVES_RE.search(clause) and not _INCLUSIVE_RE.search(clause):
                    return clause if len(clause) <= QUOTE_MAX else None
    return None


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
        out.conditions.append(_condition(item, quote, institutions, groups, programme, today))

    if not any(c.kind == "restricted_group" for c in out.conditions):
        said = reserved_to_group(page)
        if said:
            quote = _quote_of(said, folded, "condition restricted_group (filet)", out.dropped)
            if quote is not None:
                out.conditions.append(el.Condition("restricted_group", quote))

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
