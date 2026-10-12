"""Faits lus dans une annonce SANS le profil — déterministe, sans LLM, sans réseau.

`read(offer)` rend ce que l'annonce dit d'elle-même et qui décide de sa faisabilité :

- `countries`     pays du poste (ISO-2), lus dans le libellé de lieu (`scoring/geo.py`) ;
- `lang`          langue dans laquelle l'annonce est écrite (ISO 639-1) ;
- `level`         niveau d'études minimal demandé (`msc`, `phd`, `bsc_final`), avec
                  `level_sure` (faux = formulation ambiguë) et `level_quote` (les mots lus) ;
- `sponsor`       `offered` / `refused` quand l'annonce parle de visa, avec `sponsor_quote`.

Une clé absente = l'annonce n'en dit rien : rien n'est déduit. Ce sont des faits de
l'annonce, valables pour tous les comptes (colonne `opportunity.signals`) ; la confrontation
au profil d'un compte est dans `scoring/feasibility.py`.

Les exigences extraites par le LLM avec citation vérifiée (`opportunity.requirements`,
`requirements.py`) priment quand elles existent. Sans description (LinkedIn), le titre seul
est lu.
"""

from __future__ import annotations

import html
import re
import unicodedata
from collections import Counter

from .geo import countries_of

# À incrémenter quand la lecture change : les annonces sont alors relues (rerank.py).
VERSION = 1

_LEVEL_RANK = {"bsc": 1, "bsc_final": 2, "msc": 3, "phd": 4}
_QUOTE_MAX = 160
# Au-delà, ce n'est plus une phrase mais un bloc : deux mots éloignés n'y disent rien ensemble.
_SENTENCE_MAX = 400
_TAG_RE = re.compile(r"<[^>]+>")
_ESCAPED_RE = re.compile(r"\\([^\w\s])")
_SENTENCE_RE = re.compile(r"(?<=[.!?])\s+|[\n\r•;]+")


def _clip(text: str) -> str:
    flat = " ".join(text.split())
    return flat if len(flat) <= _QUOTE_MAX else flat[: _QUOTE_MAX - 1] + "…"


def _plain(description: str) -> str:
    """Texte d'une description : une balise HTML = une fin de phrase, entités et
    échappements Markdown (« Bac\\+5 ») défaits."""
    text = _TAG_RE.sub("\n", html.unescape(description))
    return _ESCAPED_RE.sub(r"\1", text)


def _sentences(text: str) -> list[str]:
    return [s for s in _SENTENCE_RE.split(text) if s.strip() and len(s) <= _SENTENCE_MAX]


# --------------------------------------------------------------------------- #
# Niveau d'études demandé
# --------------------------------------------------------------------------- #
_BSC = (
    r"bachelor|undergrad|\bb\.?sc\b|\bbs\b|\bba\b|\bb\.?\s?tech\b|\bbca\b|"
    r"\bbac\s?\+\s?[23]\b|\blicence\b|\bl3\b|\ball (?:degree )?levels\b|\btous niveaux\b"
)
_MSC_TITLE = (
    r"fin d['’ ]\s?[ée]tudes|\bpfe\b|end[- ]of[- ]stud(?:y|ies)|\bm[12]\b|\bmaster['’]s\b|"
    r"\bmasters\b|\bmaster\s+(?:thesis|student|degree|level|[12])\b|\(master\)|\bm\.?sc\b|"
    r"\bbac\s?\+\s?[45]\b|masterarbeit|masterstudent|(?<!under)graduate student|"
    r"\bms\s*,?\s*(?:/|or|and|&)\s*ph\.?\s?d\b|\bms\s+(?:student|degree|candidate|intern)s?\b"
)
# Dans une phrase : « master » comme diplôme (« un master », « master en »), jamais comme
# verbe (« you master Excel ») ; « MS » comme diplôme, jamais « MS Office ».
_MSC_TEXT = (
    _MSC_TITLE + r"|(?:\b(?:en|un|une|de|niveau|ou|or|a|an)\s+|/\s*)master\b|"
    r"\bmaster\s*(?:/|program|programme|recherche|ou\b|or\b|in\b|en\b|of\b)|"
    r"\b(?:an?|or|pursuing)\s+ms\b|\bms\s+in\b|(?<!under)graduate (?:degree|program|school)|"
    r"derni[èe]re ann[ée]e d['’ ]\s?[ée]cole|(?:3e|3[èe]me|troisi[èe]me) ann[ée]e d['’ ]\s?[ée]cole"
)
_PHD = r"\bph\.?\s?d\b|(?<!post)doctora(?:l|te|nt)|\bcifre\b|\bth[èe]se\b"
_BSC_RE = re.compile(_BSC, re.IGNORECASE)
_BSC_TEXT_RE = re.compile(_BSC + r"|\bcollege\b", re.IGNORECASE)
_MSC_TITLE_RE = re.compile(_MSC_TITLE, re.IGNORECASE)
_MSC_TEXT_RE = re.compile(_MSC_TEXT, re.IGNORECASE)
_PHD_RE = re.compile(_PHD, re.IGNORECASE)
# Titres ambigus : signalés, jamais tranchés.
_AMBIGUOUS_TITLE: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"student researcher", re.IGNORECASE), "msc"),
    (
        re.compile(r"final[- ]year|last[- ]year|penultimate|derni[èe]re ann[ée]e", re.IGNORECASE),
        "bsc_final",
    ),
)
# Une phrase de la description ne dit le niveau que si elle décrit le CANDIDAT : son
# inscription (« currently pursuing », « vous préparez »), ou une phrase qui commence par lui
# (« Students in their final year… »). « Our lab hosts PhD students » ne demande rien.
_CUE_RE = re.compile(
    r"pursuing|enrolled|enrolment|enrollment|\bstudying\b|currently (?:in|completing)\b|must be|"
    r"working towards|pr[ée]parez|pr[ée]parant|de formation|\bniveau\b|"
    r"[ée]tudiant\S{0,6}\s+(?:en|de|à)\b|eingeschrieben|immatrikuliert|"
    r"looking for\W+(?:[\w'’-]+\W+){0,4}(?:students?|candidates?)|"
    r"recherchons\W+(?:[\w'’-]+\W+){0,4}[ée]tudiant",
    re.IGNORECASE,
)
_OPENER_RE = re.compile(
    r"^\W*(?:(?:current|currently|final|last|penultimate|year|master['’]?s?|msc|ms|phd|doctoral|"
    r"graduate|undergraduate|bachelor['’]?s?|engineering|university|full|time|enrolled|a|an|the)"
    r"\W+){0,4}(?:students?|[ée]tudiant\S*)\b",
    re.IGNORECASE,
)
# Un projet d'études (« a keen interest in pursuing a PhD ») n'est pas une inscription.
_ASPIRATION_RE = re.compile(
    r"(?:interest(?:ed)? in|plan(?:s|ning)? to|intend(?:s|ing)? to|considering|aspir\w+ to|"
    r"prepar\w+ for|go on to)\s+(?:\w+\s+){0,2}(?:pursu|ph\.?\s?d|doctora|master|graduate)",
    re.IGNORECASE,
)
# Un souhait n'est pas une exigence : le niveau est alors signalé, pas tranché.
_SOFT_RE = re.compile(
    r"nice to have|preferred|preferably|ideally|a plus\b|bonus|souhait|de pr[ée]f[ée]rence|"
    r"id[ée]alement|or equivalent|ou [ée]quivalent",
    re.IGNORECASE,
)
_ABBREVIATIONS = (
    (re.compile(r"\bph\.\s?d\.?", re.IGNORECASE), "PhD"),
    (re.compile(r"\bm\.\s?sc\.?", re.IGNORECASE), "MSc"),
    (re.compile(r"\bb\.\s?sc\.?", re.IGNORECASE), "BSc"),
    (re.compile(r"\bm\.s\.", re.IGNORECASE), "MS"),
    (re.compile(r"\bb\.s\.", re.IGNORECASE), "BS"),
)


def _levels_in(
    text: str, msc_re: re.Pattern[str], bsc_re: re.Pattern[str] = _BSC_RE
) -> dict[str, str]:
    """Niveaux nommés dans un texte → les mots lus (`bsc` = ouvert au bachelor)."""
    found: dict[str, str] = {}
    for level, rx in (("bsc", bsc_re), ("msc", msc_re), ("phd", _PHD_RE)):
        m = rx.search(text)
        if m:
            found[level] = m.group(0)
    return found


def _lowest(found: dict[str, str]) -> tuple[str, str] | None:
    """Le niveau minimal d'une liste (« MS or PhD » = master) ; None si le bachelor y est."""
    if not found or "bsc" in found:
        return None
    level = min(found, key=_LEVEL_RANK.__getitem__)
    return level, found[level]


def _level_from_title(title: str) -> tuple[bool, dict]:
    """(le titre se prononce, faits). Un titre qui nomme le bachelor se prononce : ouvert."""
    found = _levels_in(title, _MSC_TITLE_RE)
    if found:
        low = _lowest(found)
        if low is None:
            return True, {}
        return True, {"level": low[0], "level_sure": True, "level_quote": _clip(low[1])}
    for rx, level in _AMBIGUOUS_TITLE:
        m = rx.search(title)
        if m:
            return True, {"level": level, "level_sure": False, "level_quote": _clip(m.group(0))}
    return False, {}


def _level_from_description(description: str) -> dict:
    text = description
    for rx, plain in _ABBREVIATIONS:
        text = rx.sub(plain, text)
    found: dict[str, str] = {}
    soft: set[str] = set()
    for sentence in _sentences(text):
        if not (_CUE_RE.search(sentence) or _OPENER_RE.search(sentence)):
            continue
        if _ASPIRATION_RE.search(sentence):
            continue
        levels = _levels_in(sentence, _MSC_TEXT_RE, _BSC_TEXT_RE)
        for level in levels:
            if level not in found:
                found[level] = _clip(sentence)
                if _SOFT_RE.search(sentence):
                    soft.add(level)
    low = _lowest(found)
    if low is None:
        return {}
    return {"level": low[0], "level_sure": low[0] not in soft, "level_quote": low[1]}


def _level(title: str, description: str, requirements: dict) -> dict:
    extracted = requirements.get("study_level") or {}
    minimum = extracted.get("min")
    if minimum in ("highschool", "bsc"):
        return {}
    if minimum in _LEVEL_RANK:
        quote = _clip(str(extracted.get("quote") or ""))
        return {"level": minimum, "level_sure": True, "level_quote": quote}
    decided, facts = _level_from_title(title)
    return facts if decided else _level_from_description(description)


# --------------------------------------------------------------------------- #
# Langue de l'annonce
# --------------------------------------------------------------------------- #
_SCRIPT_LANG = {
    "HANGUL": "ko",
    "HIRAGANA": "ja",
    "KATAKANA": "ja",
    "CJK": "zh",
    "HEBREW": "he",
    "ARABIC": "ar",
    "CYRILLIC": "ru",
    "GREEK": "el",
    "THAI": "th",
    "DEVANAGARI": "hi",
}
_NON_LATIN_SHARE = 0.2

# Mots propres à une langue dans un titre d'annonce (poids 6 : ils priment sur le
# vocabulaire technique anglais, employé dans toutes les langues), puis mots du métier
# (poids 3) et mots-outils (poids 1).
_MARKERS: dict[str, dict[int, tuple[str, ...]]] = {
    "en": {
        3: (
            "intern",
            "internship",
            "interns",
            "internships",
            "summer",
            "co-op",
            "apprentice",
            "apprenticeship",
            "placement",
            "trainee",
            "graduate",
            "thesis",
        ),
        1: (
            "the",
            "and",
            "of",
            "for",
            "with",
            "our",
            "you",
            "your",
            "we",
            "are",
            "is",
            "will",
            "to",
            "engineer",
            "developer",
            "researcher",
            "scientist",
            "analyst",
            "research",
        ),
    },
    "fr": {
        6: (
            "stagiaire",
            "alternance",
            "alternant",
            "alternante",
            "apprenti",
            "apprentie",
            "h/f",
            "f/h",
            "h/f/x",
            "f/h/x",
        ),
        3: (
            "stage",
            "ingénieur",
            "ingenieur",
            "ingénieure",
            "développeur",
            "developpeur",
            "développeuse",
            "développement",
            "chargé",
            "chargée",
            "études",
            "informatique",
            "logiciel",
            "données",
            "recherche",
            "chercheur",
            "apprentissage",
        ),
        1: (
            "le",
            "la",
            "les",
            "des",
            "du",
            "de",
            "et",
            "pour",
            "un",
            "une",
            "au",
            "aux",
            "dans",
            "sur",
            "vous",
            "nous",
            "notre",
            "votre",
            "est",
            "avec",
            "en",
            "chez",
            "vos",
            "nos",
        ),
    },
    "de": {
        6: (
            "praktikum",
            "praktikant",
            "praktikantin",
            "werkstudent",
            "werkstudentin",
            "werkstudenten",
            "abschlussarbeit",
            "masterarbeit",
            "bachelorarbeit",
            "pflichtpraktikum",
            "m/w/d",
            "w/m/d",
            "m/w/x",
            "w/m/x",
        ),
        3: (
            "bereich",
            "entwickler",
            "entwicklerin",
            "entwicklung",
            "softwareentwicklung",
            "softwareentwickler",
            "ingenieur",
            "informatik",
            "studentische",
            "aushilfe",
        ),
        1: (
            "und",
            "für",
            "der",
            "die",
            "das",
            "im",
            "mit",
            "von",
            "wir",
            "du",
            "dich",
            "dein",
            "deine",
            "ein",
            "eine",
            "einen",
            "bei",
            "zum",
            "zur",
            "ist",
            "sind",
            "oder",
            "auf",
            "unser",
            "sich",
            "bist",
            "den",
            "dem",
        ),
    },
    "es": {
        6: ("prácticas", "practicas", "becario", "becaria", "pasantía", "pasante"),
        3: ("ingeniería", "ingenieria", "ingeniero", "desarrollador", "desarrollo", "beca"),
        1: ("y", "para", "el", "los", "las", "del", "con", "una", "de", "en", "que", "por"),
    },
    "it": {
        6: ("tirocinio", "stagista", "tirocinante"),
        3: ("stage", "sviluppatore", "ingegnere", "ingegneria", "sviluppo"),
        1: ("e", "per", "il", "di", "del", "della", "con", "che", "nel", "gli"),
    },
    "nl": {
        6: ("stagiair", "afstudeerstage", "afstudeerder", "meewerkstage", "afstudeeropdracht"),
        3: ("stage", "ontwikkelaar", "afstuderen", "afstudeer", "bijbaan"),
        1: (
            "het",
            "een",
            "van",
            "voor",
            "bij",
            "met",
            "naar",
            "ons",
            "onze",
            "jij",
            "je",
            "en",
            "wij",
            "zijn",
            "ben",
        ),
    },
    "pt": {
        6: ("estágio", "estagio", "estagiário", "estagiario", "estagiária"),
        3: ("desenvolvedor", "engenharia", "engenheiro", "desenvolvimento"),
        1: ("e", "para", "de", "com", "uma", "os", "das", "dos", "que", "em"),
    },
    "pl": {
        6: ("praktyki", "praktykant", "staż", "stażysta", "stażystka"),
        3: ("programista", "inżynier", "młodszy"),
        1: ("i", "dla", "w", "na", "do", "się", "oraz", "jest"),
    },
    "sv": {
        6: ("praktik", "exjobb", "examensarbete", "sommarjobb", "praktikant"),
        3: ("utvecklare", "ingenjör"),
        1: ("och", "för", "med", "att", "som", "är", "vi", "du", "på", "av"),
    },
}
_WORD_WEIGHT: dict[str, dict[str, int]] = {
    lang: {word: weight for weight, words in groups.items() for word in words}
    for lang, groups in _MARKERS.items()
}
_ACCENTS = {
    "fr": "éèêëàâçùûôœ",
    "de": "äöüß",
    "es": "ñáíóú¿¡",
    "pt": "ãõ",
    "pl": "łżśćęąń",
    "sv": "å",
}
_TOKEN_RE = re.compile(r"[^\W\d_]+(?:[-/][^\W\d_]+)*")
# Langues du pays : départagent un mot commun à deux langues (« Stage » : fr, nl, it).
_LOCAL_LANGS: dict[str, tuple[str, ...]] = {
    "FR": ("fr",),
    "NL": ("nl",),
    "BE": ("nl", "fr"),
    "CH": ("de", "fr", "it"),
    "DE": ("de",),
    "AT": ("de",),
    "IT": ("it",),
    "ES": ("es",),
    "PT": ("pt",),
    "BR": ("pt",),
    "PL": ("pl",),
    "SE": ("sv",),
    "LU": ("fr", "de"),
    "CA": ("en", "fr"),
    "MX": ("es",),
    "AR": ("es",),
    "CO": ("es",),
    "CL": ("es",),
    "US": ("en",),
    "GB": ("en",),
    "IE": ("en",),
    "AU": ("en",),
}
_LOCAL_BONUS = 2
# Seuils : un titre doit porter au moins un mot propre à la langue ; une description doit
# aligner assez de mots-outils, nettement devant la deuxième langue.
_TITLE_MIN, _TEXT_MIN, _TEXT_LEAD = 3, 8, 1.3
_TEXT_WINDOW = 1500


def _script_language(text: str, countries: tuple[str, ...]) -> str | None:
    scripts: Counter[str] = Counter()
    for ch in text:
        if ch.isalpha():
            scripts[unicodedata.name(ch, "?").split(" ")[0]] += 1
    total = sum(scripts.values())
    foreign = total - scripts.get("LATIN", 0)
    if not total or foreign / total < _NON_LATIN_SHARE:
        return None
    if scripts.get("HANGUL"):
        return "ko"
    if scripts.get("HIRAGANA") or scripts.get("KATAKANA"):
        return "ja"
    script = max((s for s in scripts if s != "LATIN"), key=scripts.__getitem__)
    lang = _SCRIPT_LANG.get(script)
    if lang == "zh" and "JP" in countries:
        return "ja"
    if lang == "ru" and "UA" in countries:
        return "uk"
    return lang


def _word_scores(text: str) -> Counter[str]:
    lowered = text.lower()
    scores: Counter[str] = Counter()
    for token in _TOKEN_RE.findall(lowered):
        for lang, weights in _WORD_WEIGHT.items():
            if token in weights:
                scores[lang] += weights[token]
    for lang, letters in _ACCENTS.items():
        scores[lang] += min(4, 2 * sum(1 for ch in lowered if ch in letters))
    return scores


def _leader(scores: Counter[str], minimum: float, lead: float) -> str | None:
    ranked = scores.most_common(2)
    if not ranked or ranked[0][1] < minimum:
        return None
    if len(ranked) > 1 and ranked[0][1] < lead * ranked[1][1]:
        return None
    return ranked[0][0]


def _language(title: str, description: str, countries: tuple[str, ...]) -> str | None:
    by_script = _script_language(title, countries) or _script_language(
        description[:_TEXT_WINDOW], countries
    )
    if by_script:
        return by_script
    if len(description) >= 200:
        by_text = _leader(_word_scores(description[:_TEXT_WINDOW]), _TEXT_MIN, _TEXT_LEAD)
        if by_text:
            return by_text
    scores = _word_scores(title)
    tokens = _TOKEN_RE.findall(title.lower())
    if not any(_WORD_WEIGHT[lang].get(t, 0) >= 3 for lang in scores for t in tokens):
        return None  # ni mot du métier ni mot propre à une langue : un nom, pas une phrase
    local = {lang for country in countries for lang in _LOCAL_LANGS.get(country, ())}
    for lang in local:
        if scores.get(lang, 0) >= _TITLE_MIN:
            scores[lang] += _LOCAL_BONUS
    ranked = scores.most_common(2)
    if ranked[0][1] < _TITLE_MIN or (len(ranked) > 1 and ranked[0][1] == ranked[1][1]):
        return None
    return ranked[0][0]


# --------------------------------------------------------------------------- #
# Sponsoring de visa
# --------------------------------------------------------------------------- #
_VISA_TOPIC_RE = re.compile(
    r"sponsor|\bvisas?\b|authori[sz]ed to work|right to work|work permit|work authori[sz]ation",
    re.IGNORECASE,
)
# « Sponsoring » d'une licence d'exportation, d'un événement, d'une mutuelle : autre sujet.
_OFF_TOPIC_RE = re.compile(r"\bexport\b|sponsored (?:by|healthcare|events?)", re.IGNORECASE)
_REFUSED_RES = tuple(
    re.compile(p, re.IGNORECASE)
    for p in (
        r"\b(?:not|unable|cannot|can['’]?t|won['’]?t|no|never|without|doesn['’]?t|don['’]?t)\b"
        r"[^.]{0,60}\bsponsor",
        r"sponsor\w*[^.]{0,40}\b(?:not|isn['’]?t|unavailable|no longer)\b",
        r"must (?:already )?(?:be|have)[^.]{0,40}"
        r"(?:authori[sz]ed to work|right to work|work authori[sz]ation)",
        r"sponsor\w*[^.]{0,30}:\W*no\b",
    )
)
_OFFERED_RES = tuple(
    re.compile(p, re.IGNORECASE)
    for p in (
        r"\bsponsor\w*\s+(?:\w+\s+){0,3}(?:visas?|work permits?|work authori[sz]ation)\b",
        r"\bvisa\s+sponsorship\b[^.]{0,60}\b(?:available|provided|offered|possible|supported)\b",
        r"\bsponsorship\b[^.]{0,30}\b(?:is|are|will be)\s+"
        r"(?:available|provided|offered|possible)\b",
        r"\b(?:provide|offer|support|assist)\w*\b[^.]{0,40}"
        r"\b(?:work\s+visa|skilled worker visa|visa (?:sponsorship|procurement|application))\b",
    )
)


def _sponsorship(description: str, requirements: dict) -> dict:
    extracted = requirements.get("work_authorization") or {}
    value = {"sponsorship_available": "offered", "required_no_sponsorship": "refused"}.get(
        extracted.get("value")
    )
    if value:
        return {"sponsor": value, "sponsor_quote": _clip(str(extracted.get("quote") or ""))}
    offered: str | None = None
    for sentence in _sentences(description):
        if not _VISA_TOPIC_RE.search(sentence) or _OFF_TOPIC_RE.search(sentence):
            continue
        if any(rx.search(sentence) for rx in _REFUSED_RES):
            return {"sponsor": "refused", "sponsor_quote": _clip(sentence)}  # un refus prime
        if offered is None and any(rx.search(sentence) for rx in _OFFERED_RES):
            offered = sentence
    return {"sponsor": "offered", "sponsor_quote": _clip(offered)} if offered else {}


# --------------------------------------------------------------------------- #
# Pays, quand le libellé de lieu ne le dit pas (« In-Office », « Hybrid »)
# --------------------------------------------------------------------------- #
_TITLE_PLACE_RE = re.compile(r"\(([^)]*)\)|\s[-–—]\s+([^-–—()]+)$")
_WORK_IN_RE = re.compile(
    r"(?:authori[sz]ed|eligible|right|permitted|permission) to work in (?:the )?"
    r"([A-Z][\w.]*(?: [A-Z][\w.]*){0,3})"
)
_US_ONLY_RE = re.compile(r"\bITAR\b|U\.?S\.? (?:citizen|person)|lawful permanent resident")


def _countries(location: str, title: str, description: str) -> tuple[str, ...]:
    """Pays du poste : le libellé de lieu ; sinon un lieu nommé en fin de titre ou entre
    parenthèses ; sinon le pays où l'annonce exige le droit de travailler."""
    found = countries_of(location)
    if found:
        return found
    for match in _TITLE_PLACE_RE.finditer(title):
        chunk = (match.group(1) or match.group(2) or "").strip()
        if len(chunk) > 3:  # « IT », « SE » : un sigle, pas un pays
            found = countries_of(chunk)
            if found:
                return found
    for match in _WORK_IN_RE.finditer(description):
        found = countries_of(match.group(1))
        if found:
            return found
    return ("US",) if _US_ONLY_RE.search(description) else ()


# --------------------------------------------------------------------------- #
# Lecture
# --------------------------------------------------------------------------- #
def read(offer: dict) -> dict:
    """Faits de faisabilité d'une annonce (`title`, `description`, `location`, `requirements`)."""
    title = str(offer.get("title") or "")
    description = _plain(str(offer.get("description") or ""))
    requirements = offer.get("requirements") if isinstance(offer.get("requirements"), dict) else {}
    countries = _countries(str(offer.get("location") or ""), title, description)
    facts: dict = {"v": VERSION}
    if countries:
        facts["countries"] = list(countries)
    lang = _language(title, description, countries)
    if lang:
        facts["lang"] = lang
    facts.update(_level(title, description, requirements))
    facts.update(_sponsorship(description, requirements))
    return facts
