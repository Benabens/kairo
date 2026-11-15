"""Faits lus dans une annonce SANS le profil — déterministe, sans LLM, sans réseau.

`read(offer)` rend ce que l'annonce dit d'elle-même et qui décide de sa faisabilité :

- `countries`     pays du poste (ISO-2), lus dans le libellé de lieu (`scoring/geo.py`) ;
- `region`        à défaut de pays, la région que le libellé de lieu donne seule (« Europe »,
                  « Asia ») — jamais traduite en un pays ;
- `lang`          langue dans laquelle l'annonce est écrite (ISO 639-1), avec `lang_sure` :
                  vrai quand l'écriture ou le texte le montrent, faux quand seuls quelques
                  mots du titre le suggèrent (« (m/w/d) », « Stage ») ;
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

import fit

from .eligibility import RESEARCH_KIND
from .geo import countries_of, region_of

# À incrémenter quand la lecture change : les annonces sont alors relues (rerank.py).
# 2 (13/10/2026) : tournures françaises du niveau, stage de six mois en France, type de
# contrat d'une annonce rangée en stage (`role`). 4 (21/10) : une région à la place d'un lieu.
# 6 (15/11) : une exigence historique ne vaut refus de sponsoring qu'avec une citation explicite.
VERSION = 6

_TEXT_EXPECTED = frozenset({"internship", "job"})  # espaces où une annonce a un texte
_LEVEL_RANK = {"bsc": 1, "bsc_final": 2, "msc": 3, "phd": 4}
_QUOTE_MAX = 160
# Au-delà, ce n'est plus une phrase mais un bloc : deux mots éloignés n'y disent rien ensemble.
_SENTENCE_MAX = 400
_TAG_RE = re.compile(r"<[^>]+>")
# Balises EN LIGNE : elles mettent un mot en valeur au milieu d'une phrase (« will
# <strong>not</strong> sponsor »), elles ne la terminent pas.
_INLINE_TAG_RE = re.compile(
    r"</?(?:strong|b|em|i|u|span|a|font|mark|small|sup|sub|code)\b[^>]*>", re.IGNORECASE
)
_ESCAPED_RE = re.compile(r"\\([^\w\s])")
# Markdown des agrégateurs : une puce « * » au milieu d'une ligne ouvre une nouvelle phrase
# (Indeed rend les listes sur une seule ligne) ; les astérisques de mise en valeur
# (« niveau **BAC+5** ») ne sont rien.
_BULLET_RE = re.compile(r"(?:^|(?<=\s))\*\s+")
_EMPHASIS_RE = re.compile(r"\*+|(?<![\w_])__(?=\S)|(?<=\S)__(?![\w_])")
_SENTENCE_RE = re.compile(r"(?<=[.!?])\s+|[\n\r•;]+")


def _clip(text: str) -> str:
    flat = " ".join(text.split())
    return flat if len(flat) <= _QUOTE_MAX else flat[: _QUOTE_MAX - 1] + "…"


def _plain(description: str) -> str:
    """Texte d'une description : une balise de bloc ou une puce = une fin de phrase, une
    balise en ligne ou une mise en valeur = rien, entités et échappements Markdown
    (« Bac\\+5 ») défaits."""
    text = _TAG_RE.sub("\n", _INLINE_TAG_RE.sub("", html.unescape(description)))
    text = _ESCAPED_RE.sub(r"\1", text)
    return _EMPHASIS_RE.sub("", _BULLET_RE.sub("\n", text))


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
    _MSC_TITLE + r"|(?:\b(?:en|un|une|de|niveau|ou|or|a|an)\s+|/\s*)master\b(?!\s+data)|"
    r"\bmaster\s*(?:/|program|programme|recherche|ou\b|or\b|in\b|en\b|of\b)|"
    r"\b(?:an?|or|pursuing)\s+ms\b|\bms\s+in\b|(?<!under)graduate (?:degree|program|school)|"
    r"derni[èe]re ann[ée]e d['’ ]\s?[ée]cole|"
    r"(?:3e|3[èe]me|troisi[èe]me) ann[ée]e d['’ ]\s?[ée]cole|"
    r"derni[èe]re ann[ée]e de (?:cycle|formation) d['’ ]\s?ing[ée]nieur"
)
_PHD = r"\bph\.?\s?d\b(?![- ]level)|(?<!post)doctora(?:l|te|nt)|\bcifre\b|\bth[èe]se\b"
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
# (« Students in their final year… »). « Our lab hosts PhD students » ne demande rien, « You
# must be comfortable with PhD-level scientists » non plus : le niveau doit suivre de près
# le mot qui parle du candidat (`_CUE_WINDOW`).
_CUE_RE = re.compile(
    r"pursuing|enrolled|enrolment|enrollment|\bstudying\b|currently (?:in|completing)\b|"
    r"must be\s+(?:an?\s+)?(?:[\w-]+\s+){0,3}(?:students?|enrolled|pursuing)|"
    r"working towards|pr[ée]parez|pr[ée]parant|de formation|"
    r"\bniveau\s+(?:d['’ ]\s?[ée]tudes\W+)?(?:bac|master|m[12]\b|licence|doctorat)|"
    r"[ée]tudiant\S{0,6}\s+(?:en|de|à)\b|eingeschrieben|immatrikuliert|"
    r"looking for\W+(?:[\w'’-]+\W+){0,4}(?:students?|candidates?)|"
    r"recherchons\W+(?:[\w'’-]+\W+){0,4}(?:[ée]tudiant|candidat)|"
    # Tournures des annonces françaises (13/10) : « Actuellement en Bac+5 », « Vous êtes
    # étudiant.e BAC+5 », « Vous suivez un cursus de niveau… », « Profil : M1 ou M2 ».
    # « en » doit ouvrir sur des études (« en Bac+5 », « en dernière année »), pas sur « en
    # charge de », « en forte croissance ».
    r"\b(?:vous\s+[êe]tes\s+(?:actuellement\s+)?|actuellement\s+)"
    r"(?:en\s+(?:derni[èe]re|\d|bac\b|master\s+[12]|m[12]\b|licence|[ée]cole|formation|cycle|"
    r"fin\s+d|cours\s+d|ann[ée]e)|[ée]tudiant|inscrit|[ée]l[èe]ve)|"
    r"\bvous\s+suivez\b|\bcursus\s+(?:de\s+)?niveau\b|\bprofil\s*(?:recherch[ée]+\s*)?:|"
    # « in the last year, we grew » parle de l'entreprise : il faut « year of ».
    r"\bin\s+(?:the|your|their)\s+(?:final|last)\s+year\s+of\b",
    re.IGNORECASE,
)
_CUE_WINDOW = 110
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
# Un souhait n'est pas une exigence : le niveau est alors signalé, pas tranché. Une
# EXPÉRIENCE équivalente assouplit ; un diplôme équivalent (« Bac+5 ou équivalent », « cycle
# d'ingénieur ou équivalent ») reste le même niveau.
_SOFT_RE = re.compile(
    r"nice to have|preferred|preferably|ideally|a plus\b|bonus|souhait|de pr[ée]f[ée]rence|"
    r"id[ée]alement|equivalent(?:\s+\w+){0,2}\s+experience|"
    r"exp[ée]rience(?:\s+\w+){0,2}\s+[ée]quivalente",
    re.IGNORECASE,
)
# « In the final year of a degree » : dernière année, sans dire de quel diplôme. Signalé.
_FINAL_YEAR_RE = re.compile(r"\bfinal[- ]year\b|\blast[- ]year\s+of\b", re.IGNORECASE)
# Stage de six mois : la durée seule, jamais une fourchette (« 4 à 6 mois », « entre 4 et
# 6 mois ») ni une expérience demandée (« 6 mois d'expérience », « expérience de 6 mois »).
_SIX_MONTHS_RE = re.compile(
    r"(?P<range>\d\s*(?:à|a|-|–|/|ou|or|to|et|and)\s*)?\b(?:6|six)[ -]?(?:mois|months?)\b"
    r"(?P<experience>\s+(?:d['’]\s?exp[ée]rience|of\s+(?:\w+\s+)?experience))?",
    re.IGNORECASE,
)
_EXPERIENCE_BEFORE_RE = re.compile(r"exp[ée]rience\W+(?:\w+\W+){0,3}$", re.IGNORECASE)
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


def _about_the_candidate(sentence: str) -> list[str]:
    """Les morceaux d'une phrase qui parlent du candidat : du mot qui le désigne jusqu'à
    `_CUE_WINDOW` caractères après ; le début de la phrase quand elle s'ouvre sur lui."""
    opener = _OPENER_RE.search(sentence)
    near = [sentence[: opener.end() + _CUE_WINDOW]] if opener else []
    near += [sentence[m.start() : m.end() + _CUE_WINDOW] for m in _CUE_RE.finditer(sentence)]
    return near


def _level_from_description(description: str) -> tuple[bool, dict]:
    """(le texte se prononce, faits). Un texte qui nomme le bachelor se prononce : ouvert."""
    text = description
    for rx, plain in _ABBREVIATIONS:
        text = rx.sub(plain, text)
    found: dict[str, str] = {}
    soft: set[str] = set()
    final_year: str | None = None
    for sentence in _sentences(text):
        if _ASPIRATION_RE.search(sentence):
            continue
        levels: dict[str, str] = {}
        about = _about_the_candidate(sentence)
        for near in about:
            levels = _levels_in(near, _MSC_TEXT_RE, _BSC_TEXT_RE) | levels
        for level in levels:
            if level not in found:
                found[level] = _clip(sentence)
                if _SOFT_RE.search(sentence):
                    soft.add(level)
        if final_year is None and any(_FINAL_YEAR_RE.search(near) for near in about):
            final_year = _clip(sentence)
    if found:
        low = _lowest(found)
        if low is None:
            return True, {}
        return True, {"level": low[0], "level_sure": low[0] not in soft, "level_quote": low[1]}
    if final_year:
        return True, {"level": "bsc_final", "level_sure": False, "level_quote": final_year}
    return False, {}


def _six_months(title: str, description: str) -> str | None:
    """Les mots de l'annonce qui disent « six mois », hors fourchette et hors expérience."""
    for text in (title, description):
        for m in _SIX_MONTHS_RE.finditer(text):
            if m.group("range") or m.group("experience"):
                continue
            if _EXPERIENCE_BEFORE_RE.search(text[max(0, m.start() - 40) : m.start()]):
                continue
            return m.group(0)
    return None


def _level(
    title: str, description: str, requirements: dict, space: str, countries: tuple[str, ...]
) -> dict:
    extracted = requirements.get("study_level") or {}
    minimum = extracted.get("min")
    if minimum in ("highschool", "bsc"):
        return {}
    if minimum in _LEVEL_RANK:
        quote = _clip(str(extracted.get("quote") or ""))
        return {"level": minimum, "level_sure": True, "level_quote": quote}
    decided, facts = _level_from_title(title)
    if not decided:
        decided, facts = _level_from_description(description)
    if decided:
        return facts
    # En France, un stage de six mois est le plus souvent le stage de fin d'études (Bac+5) ;
    # ailleurs la même durée est un placement de licence. Un indice : signalé, pas tranché.
    if space == "internship" and countries == ("FR",):
        duration = _six_months(title, description)
        if duration:
            return {"level": "msc", "level_sure": False, "level_quote": _clip(duration)}
    return {}


# --------------------------------------------------------------------------- #
# Type de contrat
# --------------------------------------------------------------------------- #
# Un mot qui dit qu'on s'adresse à un étudiant ou à un stagiaire, dans les langues du
# catalogue. « Graduate » n'en est pas un : un « graduate program » est un premier emploi.
_CJK_INTERN = r"实习|實習|インターン|인턴"
# Stagiaire, dans les langues où le mot se compose ou se décline (« Pflichtpraktikum »,
# « stażysta », « harjoittelijana ») : le radical suffit, sans limite de mot. Un vrai stage
# pris pour un poste salarié perdrait la moitié de sa note — on préfère en laisser passer.
_INTERN_STEMS = (
    r"praktik|praktyk|werkstudent|praxissemester|masterand|bachelorand|doktorand|"
    r"(?:master|bachelor|abschluss|diplom)arbeit|sta[żz]yst|\bsta[żz]\b|st[áa]ž|stagiu|"
    r"meewerkstage|onderzoeksstage|afstudeer|stageplaats|stagevergoeding|stagiair|"
    r"harjoittel|kesäty|gyakornok|stajyer|\bstaj\b|estagi[áa]ri|tirocin|pasant[íi]a|"
    r"\bpasante\b|studentermedhj|studiejob|exjobb|examensarbete|sommarjobb|sommerjobb?|"
    r"стаж[её]р|стажировк|πρακτικ"
)
# Ce qui, dans un TEXTE, dit sans double sens que le poste est un stage : une offre d'emploi
# parle aussi de « stage » (étape), de « students » (ses clients), de « PhD » (souhaité).
_INTERN_PLAIN = (
    r"\b(?:internships?|stagiaires?|traineeship|co\s?-\s?op|apprenti(?:e|s|es)?|"
    r"apprentice(?:ship)?|alternance|working student|convention de stage|"
    r"stage (?:de\b|conventionn|d['’])|(?:ce|le|du|un|notre|votre) stage)\b|"
    + _INTERN_STEMS
    + "|"
    + _CJK_INTERN
)
# Dans un TITRE, plus large : le mot composé qui finit par « stage » (« Meewerkstage »),
# l'étudiant, l'été, l'assistant de recherche ou d'enseignement, la bourse.
_INTERN_TITLE_RE = re.compile(
    r"\b(?:interns?|\w*stages?|trainees?|placement|apprentissage|alternant(?:e)?|thesis|"
    r"th[èe]se|students?|studentische|[ée]tudiant\w*|undergraduate|"
    r"(?:research|teaching)\s+assistant|summer|pfe|tfe|hiwi|stagista|becas?|becari[oa]|"
    r"pr[áa]cticas|est[áa]gio|fellowship|residency|doctorant\w*|ph\.?\s?d|off[- ]cycle|"
    r"c[ée]sure|spring week|vacation scheme|year in industry)\b|" + _INTERN_PLAIN,
    re.IGNORECASE,
)
_INTERN_TEXT_RE = re.compile(r"\binterns?\b|" + _INTERN_PLAIN, re.IGNORECASE)
# « Mentor our interns » ne fait pas un stage : pour lever un titre de poste confirmé, le
# texte doit dire que LE POSTE est un stage.
_THIS_IS_AN_INTERNSHIP_RE = re.compile(_INTERN_PLAIN, re.IGNORECASE)
_SENIOR_RE = re.compile(
    r"\b(?:senior|sr|staff|principal|lead|head\s+of|director|directeur|directrice|vp|chief|"
    r"experienced|confirm[ée]e?|exp[ée]riment[ée]e?)\b",
    re.IGNORECASE,
)
_ASSISTANT_RE = re.compile(r"\bassistant(?:e|\(e\))?\b|\badjoint(?:e|\(e\))?\b", re.IGNORECASE)


def _role(space: str, title: str, description: str) -> str | None:
    """Une annonce RANGÉE en stage en est-elle un ? Le rangement vient de la recherche qui
    l'a trouvée (« internship » sur LinkedIn rend aussi des postes salariés), pas de
    l'annonce. `senior` : le titre nomme un poste confirmé ; `unmarked` : ni le titre ni le
    texte ne parlent de stage ; None : rien à signaler (ou autre espace)."""
    if space != "internship" or _INTERN_TITLE_RE.search(title):
        return None
    # « Assistant to the Head of Sales », « Assistant(e) Directeur » : le mot de séniorité
    # désigne quelqu'un d'autre. Et un texte qui dit « this is an internship » l'emporte sur
    # le titre — pas un texte où un senior « mentors our interns ».
    senior = _SENIOR_RE.search(title) and not _ASSISTANT_RE.search(title)
    if senior:
        return None if _THIS_IS_AN_INTERNSHIP_RE.search(description) else "senior"
    return None if _INTERN_TEXT_RE.search(description) else "unmarked"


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


def _language(title: str, description: str, countries: tuple[str, ...]) -> tuple[str, bool] | None:
    """(langue, sûre ?). Sûre : l'écriture ou le texte de l'annonce la montrent. Pas sûre :
    seuls des mots du titre la suggèrent — une annonce « (m/w/d) » est souvent en anglais."""
    by_script = _script_language(title, countries) or _script_language(
        description[:_TEXT_WINDOW], countries
    )
    if by_script:
        return by_script, True
    if len(description) >= 200:
        by_text = _leader(_word_scores(description[:_TEXT_WINDOW]), _TEXT_MIN, _TEXT_LEAD)
        if by_text:
            return by_text, True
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
    return ranked[0][0], False


# --------------------------------------------------------------------------- #
# Sponsoring de visa
# --------------------------------------------------------------------------- #
# Une phrase parle de visa quand elle dit « sponsorship », ou « sponsor » avec un mot
# d'immigration, ou le droit de travailler, ou un visa de travail. « Employer-sponsored
# healthcare », « sponsored by partners », « company-sponsored benefits » : autre sujet,
# comme le « sponsoring » d'une licence d'exportation.
_IMMIGRATION = (
    r"\bvisas?\b|immigration|work authori[sz]ation|employment authori[sz]ation|work permit|"
    r"\bh-?1b\b|green card"
)
_WORK_RIGHT = r"authori[sz]ed to work|right to work|authori[sz]ation to work"
_VISA_TOPIC_RES = (
    re.compile(r"\bsponsorship\b", re.IGNORECASE),
    re.compile(rf"(?=.*sponsor)(?=.*(?:{_IMMIGRATION}))", re.IGNORECASE),
    re.compile(_WORK_RIGHT, re.IGNORECASE),
    re.compile(r"\b(?:work|skilled worker)\s+visa\b", re.IGNORECASE),
)
_OFF_TOPIC_RE = re.compile(r"\bexport\b", re.IGNORECASE)
# Un refus : une négation AVANT le sponsoring, dans la même proposition — ni deux-points ni
# point-virgule entre les deux, ni nouveau sujet (« No problem if you need a visa: we
# sponsor », « If you do not have a permit yet, we will sponsor »). Ou le sponsoring dit
# explicitement indisponible. « Sponsorship for candidates who are not EU citizens » et
# « sponsorship is not guaranteed » n'en sont pas.
_NEGATION = r"(?:\bnot\b|\bno\b|\bunable\b|\bcannot\b|\bnever\b|\bwithout\b|n['’]t\b)"
_SAME_CLAUSE = r"(?:(?!\bwe\b|\bbut\b)[^.:;!?]){0,90}"
_UNAVAILABLE = r"(?:available|offered|provided|possible|supported|considered)"
# « We aren't able to sponsor visas for every role » : pas toujours, donc pas un refus.
_NOT_ALWAYS_RE = re.compile(r"sponsor\w*[^.:;!?]{0,60}\b(?:every|all|always)\b", re.IGNORECASE)
_REFUSED_RES = tuple(
    re.compile(p, re.IGNORECASE)
    for p in (
        rf"{_NEGATION}{_SAME_CLAUSE}\bsponsor",
        rf"\bsponsorship\b[^.:;!?]{{0,80}}(?:\bnot|n['’]t|\bun)\s*(?:be\s+)?{_UNAVAILABLE}",
        rf"\bsponsorship\W{{0,8}}not\s+{_UNAVAILABLE}",
        rf"must (?:already )?(?:be|have)[^.]{{0,40}}(?:{_WORK_RIGHT}|work authori[sz]ation)",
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
    quote = str(extracted.get("quote") or "")
    # Les exigences historiques n'ont pas toutes repassé la validation actuelle : un droit au
    # travail à obtenir avant l'embauche ne prouve pas que l'employeur refuse de sponsoriser.
    if value == "refused" and not fit.no_sponsorship_cited(quote):
        value = None
    # Une extraction qui dit « proposé » en citant un refus ne fait pas foi : le texte tranche.
    contradicted = value == "offered" and any(rx.search(quote) for rx in _REFUSED_RES)
    if value and not contradicted:
        return {"sponsor": value, "sponsor_quote": _clip(quote)}
    offered: str | None = None
    for sentence in _sentences(description):
        if _OFF_TOPIC_RE.search(sentence) or not any(rx.search(sentence) for rx in _VISA_TOPIC_RES):
            continue
        if sentence.rstrip().endswith("?"):
            continue  # une question du formulaire, pas une phrase de l'employeur
        if _NOT_ALWAYS_RE.search(sentence):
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
# Une exigence, pas une mention : « You do not need to be a US citizen » ne dit pas où.
_US_ONLY_RE = re.compile(
    r"\bITAR\b|(?<!not )(?:must|required to) be (?:an? )?U\.?S\.? (?:citizen|person)|"
    r"U\.?S\.? citizenship (?:is )?required"
)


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
    """Faits de faisabilité d'une annonce (`title`, `description`, `location`, `requirements`,
    et `space` : sans lui, ni la durée du stage ni le type de contrat ne sont lus)."""
    title = str(offer.get("title") or "")
    description = _plain(str(offer.get("description") or ""))
    requirements = offer.get("requirements") if isinstance(offer.get("requirements"), dict) else {}
    # Une offre ajoutée à la main (`added_by`) : c'est le compte qui l'a rangée, pas une
    # recherche. Ni la durée du stage ni le type de contrat n'y sont lus.
    space = "" if offer.get("added_by") else str(offer.get("space") or "")
    countries = _countries(str(offer.get("location") or ""), title, description)
    facts: dict = {"v": VERSION}
    if countries:
        facts["countries"] = list(countries)
    elif region_of(offer.get("location")):
        facts["region"] = region_of(offer.get("location"))
    # Un programme de recherche n'a au catalogue que le résumé écrit par Kairo, en français : il
    # ne dit rien de la langue du programme (relecture du 26/10 : tout programme lisait « annonce
    # en français »).
    language = (
        None if offer.get("kind") == RESEARCH_KIND else _language(title, description, countries)
    )
    if language:
        facts["lang"], facts["lang_sure"] = language
    if offer.get("kind") == RESEARCH_KIND:
        # Programme de recherche : qui peut postuler se lit dans SES conditions citées
        # (`research_programs.py read`), pas dans le texte de sa page — « our PhD students
        # mentor fellows » n'y est pas une exigence de niveau. Page pas encore lue : rien.
        research = requirements.get("research")
        if isinstance(research, dict) and isinstance(research.get("conditions"), list):
            facts["eligibility"] = research["conditions"]
    else:
        conditions: list[dict] = []
        degree_country = requirements.get("degree_country") or {}
        if degree_country.get("value") and degree_country.get("quote"):
            conditions.append({
                "kind": "enrolled_country",
                "quote": degree_country["quote"],
                "countries": [degree_country["value"]],
            })
        citizenship = requirements.get("citizenship_countries") or {}
        if citizenship.get("value") and citizenship.get("quote"):
            conditions.append({
                "kind": "citizenship",
                "quote": citizenship["quote"],
                "countries": citizenship["value"],
            })
        graduation = requirements.get("graduation_year") or {}
        if graduation.get("value") and graduation.get("quote"):
            conditions.append({
                "kind": "graduation_year",
                "quote": graduation["quote"],
                "year_min": graduation["value"],
                "year_max": graduation["value"],
            })
        stage = requirements.get("study_stage") or {}
        if stage.get("value") == "final_master" and stage.get("quote"):
            conditions.append({
                "kind": "study_stage", "quote": stage["quote"], "value": "final_master"
            })
        start = requirements.get("start_window") or {}
        parsed_start = fit.parse_window(start.get("value"))
        if parsed_start and start.get("quote"):
            conditions.append({
                "kind": "available_from", "quote": start["quote"],
                "start": f"{parsed_start[0][0]:04d}-{parsed_start[0][1]:02d}",
            })
        contract = requirements.get("contract_type") or {}
        if (
            space == "internship"
            and contract.get("value") == "work_study"
            and contract.get("quote")
        ):
            conditions.append({
                "kind": "contract_type", "quote": contract["quote"], "value": "work_study"
            })
        if conditions:
            facts["eligibility"] = conditions
        facts.update(_level(title, description, requirements, space, countries))
    # « Bachelor Thesis », « Bac+3 » : le titre dit que le bachelor suffit. Rien à retenir
    # comme exigence, mais le niveau n'est pas inconnu pour autant.
    if "level" not in facts and _level_from_title(title) == (True, {}):
        facts["level_open"] = True
    facts.update(_sponsorship(description, requirements))
    role = _role(space, title, description)
    if role:
        facts["role"] = role
    # Une offre d'emploi ou de stage sans texte (reprise d'un agrégateur) : rien n'a pu être
    # lu au-delà du titre. Un programme ou un événement n'a pas d'annonce à lire.
    if space in _TEXT_EXPECTED and not description.strip():
        facts["no_text"] = True
    return facts
