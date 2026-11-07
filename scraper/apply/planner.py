"""Planificateur : schéma Greenhouse + profil local + banque de réponses → DOSSIER.

Pour chaque question : champ connu (profil, avec sa source), choix mappé sur une
option, texte libre (banque de réponses, adaptée par claude-cli si disponible —
sources obligatoires), SENSIBLE (EEO, démographique, droit au travail / visa),
ATTESTATION (jamais cochée automatiquement) ou INCONNU (vide + signalé « À REMPLIR
par Ben »).

Questions sensibles (décision de Ben, 01/10/2026 — remplace « sensibles jamais en
base ») : une question FERMÉE (Oui / Non, liste) porte sa réponse dans le dossier, pour
que Ben la lise et la corrige dans la fiche comme les autres champs. Priorité : réponse
donnée dans l'app > apply/profile.yaml (défaut pré-rempli ici) > vide. Une question
OUVERTE (texte libre) reste hors de la base : seule la présence d'une réponse est
notée, la valeur est lue dans le profil local à l'envoi. Aucune réponse sensible ne
va dans un journal ni dans un rapport d'essai.

`dossier_hash` couvre les valeurs remplies (hors sensibles) : l'exécuteur refuse
d'envoyer si ce qu'il a saisi ne correspond pas à ce que Ben a validé.
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import UTC, datetime
from pathlib import Path

from apply import dates, expects, figures, languages, research, roles, work_rights
from apply import profile as prof
from apply.greenhouse import Question, apply_urls, job_summary, questions
from scoring import geo

DOSSIER_VERSION = 1
# Options d'une liste gardées dans le dossier : assez pour que Ben choisisse dans l'app
# (« How did you hear about us? » en a plus de 100), borné pour le jsonb.
MAX_OPTIONS = 400
RESERVED_NOTICE = "offre réservée master / doctorat"
SENSITIVE_NOTE = "rempli depuis le profil local (EEO)"
SENSITIVE_WORK_NOTE = "rempli depuis le profil local (droit au travail)"

_RX = {
    "first_name": re.compile(r"^(first|given)\s*name|prénom", re.I),
    "last_name": re.compile(r"^(last|family|sur)\s*name|nom de famille", re.I),
    "preferred_name": re.compile(r"preferred (first )?name", re.I),
    # Un seul champ pour le nom entier (Lever et la plupart des formulaires hors Greenhouse) :
    # le libellé EST ce nom — pas « Company name », « Name of your school », « Preferred name ».
    "full_name": re.compile(
        r"^((your|my) )?((full|legal|complete) )?name$|^nom( complet| et pr[ée]nom)?$|"
        r"^pr[ée]nom et nom$",
        re.I,
    ),
    "email": re.compile(r"^e-?mail( address)?$", re.I),
    "university_email": re.compile(
        r"(university|school|academic|\.edu).*e-?mail|e-?mail.*(university|school)", re.I
    ),
    "phone": re.compile(r"^phone|téléphone|mobile", re.I),
    "resume": re.compile(r"resume|résumé|\bcv\b|curriculum", re.I),
    "cover_letter": re.compile(r"cover letter|lettre de motivation", re.I),
    "linkedin": re.compile(r"linkedin", re.I),
    "github": re.compile(r"github", re.I),
    "website": re.compile(r"website|portfolio|personal site", re.I),
    "student": re.compile(r"currently (a )?student|are you a student|enrolled", re.I),
    "school": re.compile(r"college|university|school|institution", re.I),
    "major": re.compile(r"major|field of study|area of study|degree subject|discipline", re.I),
    "education_level": re.compile(
        r"education level|highest (level of )?education|degree level", re.I
    ),
    "grad_year": re.compile(
        r"graduat(e|ion) (year|date)|(year|date) of (your )?graduation|expected graduation|"
        r"year (you )?graduate|"
        r"complete your (education|degree|studies)|degree end date|end date of (your )?degree",
        re.I,
    ),
    "degree_start": re.compile(
        r"degree start (date|month)|start (date|month) of (your )?(degree|studies)|"
        r"begin your undergraduate|start(ed)? your (undergraduate|bachelor|degree|studies)|"
        r"(date|mois) de début de (tes|vos) études",
        re.I,
    ),
    "full_time_year": re.compile(
        r"begin full[- ]?time|start(ing)? full[- ]?time|available (for )?full[- ]?time", re.I
    ),
    "employer": re.compile(
        r"current (employer|company)|^(company|employer)$|current position|employer/position|"
        r"(current|present) or (most recent|last|latest) employer|most recent employer",
        re.I,
    ),
    "gpa": re.compile(
        r"\bgpa\b|grade point average|grading (system|scale)|\bmoyenne (générale|pondérée)|"
        r"\bta moyenne\b|\bvotre moyenne\b|notendurchschnitt",
        re.I,
    ),
    "languages": re.compile(
        r"languages? spoken|spoken languages?|languages? (you|do you) speak|speak fluently|"
        r"langues? parlées",
        re.I,
    ),
    "city": re.compile(r"^(city|location|current location)$", re.I),
    "country": re.compile(r"^country", re.I),
    "start_date": re.compile(
        r"(earliest|available) start|start date|when (can|could) you start", re.I
    ),
    "relocation": re.compile(r"reloc", re.I),
    "gender_pronouns": re.compile(r"pronoun", re.I),
}
_RX["onsite"] = re.compile(
    r"commute|in-office|in office|on-?site attendance|hybrid role|in-person work", re.I
)
_RX["us_state"] = re.compile(
    r"\bU\.?S\.? state\b|which state do you (currently )?(live|reside)", re.I
)
_RX["residence"] = re.compile(
    r"country of residence|country (do|where) you (currently )?(live|reside)|"
    r"country .{0,25}resid|resid\w* .{0,25}country",
    re.I,
)
# « Are you currently located in the European Union / the US / London? » — la question
# entière, rien d'autre (« …or willing to relocate / able to commute » est une autre question).
_RX["located"] = re.compile(
    r"^\s*are you (?:currently )?(?:located|based|living|residing|situated) "
    r"in (?:the )?(?P<place>[^?.,()]{2,40})\??\s*$",
    re.I,
)
_RX["degree_pursued"] = re.compile(
    r"degree (are you|you are) (currently )?(pursuing|studying)|pursuing .{0,20}degree|"
    r"degree .{0,30}(currently )?(enrolled|pursuing)|"
    # Le libellé n'est que le diplôme : « Current Academic Degree », « Degree type » (point 33
    # du test réel, 17/10). Pas « highest » ni « obtained » : ce serait un diplôme DÉJÀ obtenu.
    r"^\s*(your |current |academic |current academic )*degree( type)?\s*[?*:]?\s*$|"
    r"^\s*type of degree\s*[?*:]?\s*$",
    re.I,
)
_RX["graduation"] = re.compile(
    r"graduat|course finish|complete your (program|studies|degree|education)|"
    r"fin de (tes|vos) études|diplôm",
    re.I,
)
# Comment elle a connu l'offre ou l'entreprise — pas QUAND (« When did you first hear… »), qui
# est une autre question, sans fait du profil pour y répondre. Étroit exprès : « Where did you
# learn to code? » ou « How did you find the interview process? » ne demandent pas une provenance
# (relecture du 13/10 : ils la recevaient).
_HEARD_OF = (
    r"(this|the|our|that) "
    r"(job|role|position|opportunity|posting|opening|vacancy|internship|offer)"
)
_RX["heard"] = re.compile(
    r"how (did|have) you (first )?(hear|heard|find out|learn|come across)\b.{0,12}\b(about|of)\b|"
    rf"how did you (first )?(find|discover|come across) {_HEARD_OF}|"
    r"where did you (first )?(hear|learn|find out|see)\b.{0,12}\b(about|of)\b|"
    rf"where did you (first )?(see|find|discover) {_HEARD_OF}|"
    r"how you (heard|found out) about|"
    r"comment (as-tu|avez-vous) (connu|entendu parler)",
    re.I,
)
# Un proche QUI TRAVAILLE chez l'employeur (« relatives employed by… », « related to a current
# employee ») — pas un proche tout court, ni un proche ailleurs (administration, client,
# concurrent) : ce sont d'autres questions, sans fait du profil pour y répondre.
_RX["relative"] = re.compile(
    r"\b(relatives?|family members?|members? of your family|related to)\b.{0,80}"
    r"\b(works?|working|employ\w*)\b|"
    r"\bun (proche|membre de (ta|votre) famille)\b.{0,60}(travaille|employ)",
    re.I,
)
_RX_RELATIVE_ELSEWHERE = re.compile(
    r"government|official|regulat|agenc|politic|public (office|sector)|client|customer|"
    r"competitor|vendor|supplier",
    re.I,
)


def asks_relative_at_employer(label: str) -> bool:
    """« Un de tes proches travaille-t-il chez NOUS ? » — et rien de voisin."""
    return bool(_RX["relative"].search(label)) and not _RX_RELATIVE_ELSEWHERE.search(label)


# Questions de stage d'été : la fin du semestre en cours, la reprise des cours.
_RX["semester_end"] = re.compile(
    r"(semester|term|school year|academic year|classes|exams?|finals?) (ends?|finish\w*)|"
    r"when (do|does|will) (your )?(current )?(classes|semester|term|school|exams?|finals?)"
    r"( year)? (end|finish)|last day of (your )?(class|classes|school|exams?|finals?|the "
    r"semester|term)|end (date )?of (your |the )?(current )?(semester|term|academic year|"
    r"school year)|fin (du|de ton|de votre) semestre",
    re.I,
)
_RX["semester_back"] = re.compile(
    r"(return|go back|be back|back) (to|at|on) (school|university|campus|college|class|classes)|"
    r"(classes|school|semester|term) (resumes?|restarts?|starts? again)|"
    r"start (date )?of (your |the )?next (semester|term|academic year|school year)|"
    r"reprise des cours|date de (ta|votre) rentrée",
    re.I,
)
# Une question qui ne demande que l'ANNÉE d'un diplôme (pas sa date).
_RX_YEAR_ONLY = re.compile(r"\byear\b|\bannée\b", re.I)
_RX_MONTH_TOO = re.compile(r"\bmonth\b|\bdate\b|\bmois\b", re.I)
# Une liste de MOIS : le début ou la fin de quoi ? Des études (jamais « underGRADUATe », jamais
# « the Graduate Scheme ») — pas d'un poste, d'un stage ou d'une disponibilité.
_RX_STUDY_START = re.compile(
    r"\b(start(ed|ing|s)?|beg[ai]n(ning|s)?|enrol\w*|début\w*|commenc\w*|entrée)\b", re.I
)
_RX_STUDY_END = re.compile(
    r"\bgraduat(ion|ing|e[ds]?)\b|\bfinish\w*|\bcomplet\w*|\bend(s|ing)?\b|\bfin\b|"
    r"obtention|\bobt[ai][ie]n\w*|\bconferr\w*|\bdiplômée?\b",
    re.I,
)
_RX_STUDIES = re.compile(
    r"degree|stud(y|ies)|undergraduate|bachelor|master|universit|college|school|education|"
    r"\bcourse|études|diplôme|cursus|formation",
    re.I,
)
_RX_NOT_STUDIES = re.compile(
    r"\bscheme\b|internship|\brole\b|\bposition\b|\bjob\b|employ|\bwork|\bstage\b|\bposte\b|"
    r"availab|disponib|\bjoin\b",
    re.I,
)
# Le mois que nomme « by June 2028 » (`_RX_BY_DATE` n'en garde que l'année).
_RX_BY_MONTH = re.compile(r"\bby ([a-zéû]+)\.? 20\d\d\b", re.I)
_RX_HIGH_SCHOOL = re.compile(r"high school|lycée|secondary school", re.I)
_RX_SEASON_OPTION = re.compile(r"spring|summer|fall|autumn|winter|printemps|automne|hiver", re.I)
_RX_NOT_RESIDENT = re.compile(
    r"\bn/?a\b|do not reside|don.?t reside|outside (of )?the (u\.?s|united)", re.I
)
_RX_PURSUING = re.compile(r"currently pursuing|are you pursuing", re.I)
# Une précision que seule la réponse d'avant appelle (« If not listed, please specify ») :
# jamais remplie d'office.
_RX_FOLLOWUP = re.compile(
    r"\bif\b[^.?!]{0,90}\b(not listed|(do not|don.?t|cannot|can.?t) (see|find)|"
    r"(selected|chose|answered) (other|yes|no))\b|"
    r"\bif (other|yes|no|so|applicable)\b|\bsi (autre|oui|non)\b",
    re.I,
)
_RX_POSTGRADUATE = re.compile(r"post-?graduate|graduate (degree|school|program|studies)", re.I)
_RX_TRANSCRIPT = re.compile(
    r"transcript|academic record|relevé de notes|marksheet|statement of marks|grade report", re.I
)
_RX_BY_DATE = re.compile(
    r"\bby (?:(?:january|february|march|april|may|june|july|august|"
    r"september|october|november|december) )?(20\d\d)\b",
    re.I,
)
# Une question de langues PARLÉES (jamais de langages de programmation) : le libellé ne suffit
# pas, la liste doit être une liste de langues (`languages.is_language_list`).
_RX_LANGUAGES_ASKED = re.compile(
    r"\blanguages?\b|\blangues?\b|sprach(en|kenntnisse)|\bidiomas?\b", re.I
)
_RX_LANGUAGE_LEVEL = re.compile(
    r"fluen|proficien|\bnative|bilingu|professional|business level|working (level|knowledge)|"
    r"advanced|courant|couramment|maternelle|\bniveau",
    re.I,
)
_RX_CODING = re.compile(r"programm|coding|computer|software|langages?\b", re.I)
# Une liste de programmes, d'équipes ou de postes entre lesquels CHOISIR (préférence de rôle) : le
# libellé nomme ce qu'on choisit ET dit qu'on le choisit (intérêt, préférence, candidature). Une
# question de fait — son poste actuel, ses études, le programme où elle est inscrite — n'en est
# pas une : une préférence n'y répond jamais.
_ROLE_NOUN = (
    r"(program(me)?|internship|role|position|team|track|desk|division|department|stream|"
    r"pathway|function|business area|poste|équipe|filière)s?"
)
_ROLE_WISH = (
    r"(interest|prefer|appl(y|ying|ied)\b|would you like|like to (join|work|be considered)|"
    r"want to (join|work)|be considered|intéress|souhait|postul)"
)
_RX_ROLE_ASKED = re.compile(
    rf"\b{_ROLE_NOUN}\b.*{_ROLE_WISH}|{_ROLE_WISH}.*\b{_ROLE_NOUN}\b|"
    r"\barea\(?s?\)? of interest\b|\bmost interested in\b",
    re.I,
)
_ROLE_PAST = r"(current|previous|most recent|last|former|actuel(le)?|précédent(e)?)"
_RX_ROLE_FACT = re.compile(
    rf"\b{_ROLE_PAST} (\w+ )?{_ROLE_NOUN}\b|"
    r"\b(currently|enrolled|stud(y|ies|ying)|inscrit(e)?)\b",
    re.I,
)
# « Only apply to one », « select one » — jamais « one or more », « one or several ».
_RX_ONLY_ONE = re.compile(
    r"\bonly (apply (to|for) |select |choose |pick )?one\b(?! or\b)|"
    r"\b(select|choose|pick) (only )?one\b(?! or\b)|"
    r"\bone (program(me)?|role|position|option|internship) only\b|\bune? seule?\b",
    re.I,
)
# Un document absent du profil : où le déposer une fois pour toutes (série du 13/10, point 16).
_NO_DOCUMENT = {
    "documents.cv_general": (
        "Pas de CV dans ton profil : dépose-le dans Kairo › Réglages, ou joins-le dans la page."
    ),
    "documents.transcript": (
        "Pas de relevé de notes dans ton profil : dépose-le dans Kairo › Réglages, "
        "ou joins-le dans la page."
    ),
}
# Niveaux de diplôme, du plus bas au plus haut, et comment un formulaire les écrit.
_LEVEL_ORDER = ["bachelor", "master", "phd"]
_LEVEL_RX = {
    "bachelor": re.compile(r"bachelor|\bb\.?sc?\b|\bb\.?a\b|undergraduate", re.I),
    "master": re.compile(r"master|\bm\.?sc?\b|\bms\b", re.I),
    "phd": re.compile(r"ph\.?\s?d|doctora", re.I),
}


def _degree_levels(text: str) -> set[str]:
    return {level for level, rx in _LEVEL_RX.items() if rx.search(text or "")}


_COUNTRY_TAIL = re.compile(r"[,\s]+")


_US_STATES = frozenset(
    {
        "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA", "HI", "ID", "IL", "IN", "IA",
        "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
        "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT",
        "VA", "WA", "WV", "WI", "WY", "DC",
    }
)  # fmt: skip
_PLACES = re.compile(r"\s*[;•|]\s*")


def _place_country(place: str, states: bool = False) -> str | None:
    """Le pays d'UN lieu d'annonce. « City, XX » : un État américain si XX n'est que cela
    (« New York, NY ») ; un pays si XX n'est que cela (« Zurich, CH ») ; les deux à la fois
    (« San Francisco, CA », « Berlin, DE ») : on ne sait pas — sauf si l'annonce écrit ses
    autres lieux « Ville, État » (`states`) : c'est alors sa façon de faire. Jamais deviné."""
    parts = [x.strip() for x in place.split(",") if x.strip()]
    if not parts:
        return None
    last = parts[-1]
    if len(parts) == 2 and last in _US_STATES:
        return "US" if states or not prof.country_code(last) else None
    return prof.country_code(last)


def job_country(job: dict) -> str | None:
    """Pays du poste (ISO-2) d'après le lieu de l'annonce : « Zurich, CH », « Toronto, ON,
    CA », « London, England, United Kingdom », « San Francisco, CA, US; Remote, US ».
    Plusieurs lieux : seulement s'ils sont tous dans le même pays. Jamais deviné."""
    found = job_countries(job)
    return found[0] if len(found) == 1 else None


def job_countries(job: dict) -> list[str]:
    """Tous les pays du poste (ISO-2, sans doublon, dans l'ordre de l'annonce). Vide dès qu'un
    lieu ne dit pas son pays : jamais deviné."""
    places = [x for x in _PLACES.split(str(job.get("location") or "")) if x.strip()]
    # Un lieu « Ville, État » sans équivoque dit comment l'annonce écrit les autres.
    states = any(
        len(parts := [x.strip() for x in place.split(",") if x.strip()]) == 2
        and parts[-1] in _US_STATES
        and not prof.country_code(parts[-1])
        for place in places
    )
    found: list[str] = []
    for place in places:
        code = _place_country(place, states)
        if code is None:
            return []
        if code not in found:
            found.append(code)
    return found


def degree_option(options: list[str], mine: str) -> str | None:
    """L'option d'une liste de diplômes pour le diplôme du profil : le sien mot pour mot ;
    sinon l'option de SON niveau — la seule, ou son nom générique (« Bachelors », « Bachelor's
    Degree » : deux façons de dire la même chose). Jamais un niveau au-dessus, jamais un
    diplôme précis qui n'est pas le sien, jamais un diplôme que le code ne sait pas situer."""
    exact = prof.best_option(options, [mine]) if mine else None
    if exact:
        return exact
    levels = _degree_levels(mine)
    if not levels:
        return None
    level = max(levels, key=_LEVEL_ORDER.index)
    same = [o for o in options if _degree_levels(o) == {level}]
    generic = [o for o in same if _GENERIC_DEGREE.fullmatch(o.strip())]
    usual = next((o for o in generic if o.strip() == DEGREE_NAMES[level]), None)
    return same[0] if len(same) == 1 else (usual or (generic[0] if generic else None))


# Le nom que Greenhouse donne à chaque niveau, et les façons génériques de le dire.
DEGREE_NAMES = {
    "bachelor": "Bachelor's Degree",
    "master": "Master's Degree",
    "phd": "Doctor of Philosophy (Ph.D.)",
}
_GENERIC_DEGREE = re.compile(
    r"(bachelor|master|doctor)(['’]?s)?( degree)?|undergraduate( degree)?|"
    r"ph\.?\s?d\.?|doctorate|doctor of philosophy( \(ph\.?d\.?\))?",
    re.I,
)


_RX_SENSITIVE = re.compile(
    r"authori[sz]ed to work|work authori|sponsor|visa|work permit|legally (able|eligible|entitled)|"
    r"eligib\w* to work|permission to work|right to work|citizen|immigration|eeo|ethnic|race|"
    r"gender|veteran|disabilit|hispanic|latino|"
    r"sexual orientation|religion|date of birth|birth date|national id|social security|passport",
    re.I,
)
_RX_ATTESTATION = re.compile(
    r"certify|acknowledge|consent|agree|privacy|policy|terms|criminal|convict|sanction|"
    r"background check|"
    r"i confirm|declare|truthful|accurate and complete",
    re.I,
)
_RX_FREE_TEXT = re.compile(
    r"why (do you want|are you interested|us|this)|tell us|describe|cover letter|anything else|"
    r"additional information|motivation|what interests you|project",
    re.I,
)
# Une réponse de la banque ne sert qu'à la question qui demande LA MÊME CHOSE (test réel du
# 17/10, point 35 : « Which quantitative techniques… are you most interested in applying… »
# recevait « why_company », car « interested in » suffisait). `{E}` : l'employeur — ses mots
# (« us », « the firm »…), son nom, son sigle ; `{R}` : le poste.
_EMPLOYER_WORDS = (
    r"us|here|our (company|firm|team|organi[sz]ation)|the (company|firm|organi[sz]ation)|"
    r"this (company|firm|organi[sz]ation)"
)
_ROLE_WORDS = r"(this|the|our) (role|position|internship|job|opening|program(me)?)"
_ASK_WHY = r"(makes|attracts|draws|excites|interests|appeals to)"
# `{E}` : l'employeur, `{R}` : le poste, `{W}` : ce qui demande « qu'est-ce qui t'attire ».
_BANK_SENSE = (
    ("degree_program", (r"describe your (ms|m\.s\.|masters?|ph\.?d)\b.*program",)),
    (
        "why_company",
        (
            r"^\W*why\s+{E}\W*$",
            r"\bwhat\s+{W}\s+(you\s+(to|about|in)\s+)?{E}\b",
            r"\bwhy\b[^.?!]{0,40}\b(join(ing)?|work(ing)?\s+(at|for|with)|appl(y|ying)\s+to|"
            r"interested\s+in|choose|chose|choosing)\s+{E}\b",
            r"\binterested\s+in\s+(joining|working\s+(at|for|with))\s+{E}\b",
            # « Why do you want to join Point72? » quand l'annonce dit « Point72 Asset Management ».
            r"\bwhy\b[^.?!]{0,40}\b(join|work\s+(at|for|with))\s+(?-i:[A-Z][\w&.'-]*)",
            r"\battract(s|ed)?\s+you\s+to\s+{E}\b",
        ),
    ),
    (
        "why_role",
        (
            r"\bwhy\b[^.?!]{0,40}\b{R}\b",
            r"\bwhat\s+{W}\s+you\s+(to|about|in)\s+{R}\b",
            r"\binterested\s+in\s+{R}\b",
        ),
    ),
    (
        "project",
        (
            r"\b(describe|tell (us|me)|walk (us|me) through|talk about|share)\b"
            r".{0,40}\bprojects?\b",
            r"\bprojects?\b.{0,60}\b(proud|built|worked on|led|favou?rite)\b",
            r"\bproud\b",
            r"\bsomething (that )?you (have )?(built|made|created)\b",
            r"\b(biggest|greatest|most significant) (accomplishment|achievement)s?\b",
        ),
    ),
    (
        "anything_else",
        (
            r"\banything else\b",
            r"\badditional (information|comments?)\b",
            r"\bis there anything\b",
            # Le libellé n'est que la case (« Extra », Jane Street) : ce qu'elle veut ajouter.
            r"^\W*(extra|additional|other|comments?)\W*$",
        ),
    ),
    (
        "availability",
        (
            r"\b(when|what date) (can|could|would) you (start|begin)\b",
            r"\b(earliest |preferred |possible )?start date\b",
            r"\bavailab(le|ility)\b",
        ),
    ),
)
# Ce qu'on retire du nom d'un employeur pour le nom court qu'un formulaire emploie.
_CORPORATE = re.compile(
    r"^the\b|\b(capital|group|inc|llc|ltd|limited|plc|ag|sa|gmbh|holdings?|partners|securities|"
    r"technologies|trading|financial|management|investments?|assets?|llp|lp|co)\b\.?",
    re.I,
)
_SELECT_TYPES = ("multi_value_single_select", "multi_value_multi_select")


def _f(
    key: str,
    q: Question,
    kind: str,
    value,
    source: str,
    confidence: str,
    flag: str | None,
    **extra,
) -> dict:
    out = {
        "key": key,
        "label": q.label,
        "field_name": q.name,
        "type": q.type,
        "required": q.required,
        "kind": kind,
        "value": value,
        "source": source,
        "confidence": confidence,
        "flag": flag,
    }
    if q.options:
        out["options"] = q.options[:MAX_OPTIONS]
    out.update(extra)
    out.setdefault("role", role_of(q, source, kind))
    return out


_ROLE_BY_SOURCE = {
    "profile:identity.first_name": "first_name",
    "profile:identity.last_name": "last_name",
    "profile:identity.email": "email",
    "profile:identity.university_email": "university_email",
    "profile:identity.phone": "phone",
    "profile:identity.city": "city",
    "profile:identity.country": "country",
    "profile:links.linkedin": "linkedin",
    "profile:links.github": "github",
    "profile:links.website": "website",
    "profile:documents.cv_general": "resume",
    "profile:documents.cover_letter": "cover_letter",
    "profile:education.school": "school",
    "profile:education.field": "major",
    "profile:education.degree": "education_level",
    "profile:education.graduation_year": "grad_year",
    "profile:education.start_year": "degree_start",
    "profile:education.high_school_year": "high_school_year",
    "profile:education.high_school": "high_school",
    "profile:education.high_school_country": "high_school_country",
    "profile:education.gpa": "gpa",
    "profile:employment.current": "employer",
    "profile:spoken_languages": "languages",
    "profile:availability.earliest_start": "start_date",
    "profile:availability.relocation": "relocation",
    "profile:application.heard_from": "hear_about",
}


def role_of(q: Question, source: str, kind: str) -> str:
    """Rôle sémantique du champ (stable d'un formulaire à l'autre) — clé de l'exécuteur."""
    label = q.label.lower()
    if source in _ROLE_BY_SOURCE:
        role = _ROLE_BY_SOURCE[source]
        if role == "school" and q.type in _SELECT_TYPES and _RX["student"].search(q.label):
            return "student"
        if role == "major" and re.search(r"secondary|minor", label):
            return "secondary_major"
        return role
    if kind == "free_text":
        return "comments"
    if "interview" in label:
        return "interviewed"
    if "hear about" in label or "how did you" in label:
        return "hear_about"
    if "pronoun" in label:
        return "pronouns"
    if "visa" in label:
        return "visitor_visa"
    if "timeline" in label:
        return "recruiting_timelines_details" if "detail" in label else "recruiting_timelines"
    if "preferred" in label and "name" in label:
        return "preferred_name"
    return q.name


# Point 34 du test réel (17/10) : un événement, un référent, une recommandation — ce que le
# profil ne sait pas. « Which QRT campus event did you attend? Please specify which university… »
# recevait l'école. Sans fait du profil (une réponse retenue passe après, et l'emporte), à elle.
_RX_EVENT = re.compile(
    r"\b(events?|(career|job|recruiting|networking) fairs?|info(rmation)? sessions?|webinars?|"
    r"workshops?|hackathons?|open days?|coffee chats?)\b",
    re.I,
)
_RX_EVENT_ASKED = re.compile(
    r"\b(attend\w*|participat\w*|which|did you|have you|name of|meet|met)\b", re.I
)
_RX_IN_THE_EVENT = re.compile(r"\bin the event (of|that)\b", re.I)
# Un article de workshop est un de ses travaux, pas un événement de l'employeur.
_RX_WORKSHOP_PAPER = re.compile(r"\bworkshop (papers?|articles?|publications?)\b", re.I)
_RX_REFERRAL = re.compile(
    r"\breferr(ed|al|er|ing)\b|\brecommend(ed|ation|er)\b|"
    r"\bwho (told|sent|introduced) you\b",
    re.I,
)
WHY_EVENT = (
    "Ton profil ne dit rien des événements de l'employeur auxquels tu as participé : réponds ici."
)
WHY_REFERRAL = (
    "Ton profil ne nomme aucune recommandation ni aucun contact chez l'employeur : réponds ici."
)
_RX_SAY_NA = re.compile(r"\bN/?A\b|not applicable", re.I)


def event_or_referral(label: str) -> str | None:
    """La raison de laisser à la personne une question sur un événement de l'employeur, un
    référent ou une recommandation ; None pour toute autre question."""
    text = _RX_IN_THE_EVENT.sub(" ", label)
    if _RX["heard"].search(text) or asks_relative_at_employer(text):
        return None  # leurs règles, avec leurs faits (provenance, proche chez l'employeur)
    if _RX_EVENT.search(text) and _RX_EVENT_ASKED.search(text):
        why = WHY_EVENT
    elif _RX_REFERRAL.search(text):
        why = WHY_REFERRAL
    else:
        return None
    if _RX_SAY_NA.search(text):
        why += " Sinon, écris « N/A », comme le demande la question."
    return why


def _to_her(key: str, q: Question, why: str | None, source: str = "(aucune source)") -> dict:
    """Une question laissée à la personne : rien n'est écrit, et elle lit pourquoi (`why` ; sans
    lui, `fill.explain_gaps` dit quel fait manque au profil, d'après `source`)."""
    flag = "a_remplir" if q.required else "optionnel"
    empty = [] if q.type == "multi_value_multi_select" else ""
    advice = {"advice": {"why": why}} if why else {}
    return _f(key, q, "unknown", empty, source, "low", flag, **advice)


def field_role(f: dict) -> str:
    """Rôle d'un champ DÉJÀ dans un dossier, recalculé avec les règles du jour (un dossier
    préparé avant une correction de `role_of` garde l'ancien rôle en base)."""
    if f.get("source") == "page":
        return f.get("role") or f.get("field_name") or ""
    q = Question(
        label=f.get("label") or "",
        name=f.get("field_name") or "",
        type=f.get("type") or "input_text",
        required=bool(f.get("required")),
        options=list(f.get("options") or []),
    )
    return role_of(q, f.get("source") or "", f.get("kind") or "")


# Les faits dont une option qui les CONTIENT n'est pas eux : « Electrical Engineering and
# Communication Systems » est une autre discipline que « Communication Systems » (point 25).
_EXACT_ROLES = frozenset({"major", "school"})


def _match_option(
    options: list[str],
    wanted: str | None,
    aliases: list[str] | tuple[str, ...] = (),
    *,
    exact: bool = False,
) -> str | None:
    """Option correspondant à la valeur du profil : égalité normalisée (accents, casse,
    ponctuation) ou mêmes mots, alias compris ; à défaut — sauf `exact` — une option qui
    CONTIENT la valeur (« French » → « French (native) ») seulement si elle est unique. Jamais
    deviné."""
    if not wanted:
        return None
    hit = prof.best_option(options, prof.variants(wanted, aliases))
    if hit is not None or exact:
        return hit
    w = prof.normalize(wanted)
    if len(w) < 2:
        return None
    contains = [o for o in options if re.search(rf"\b{re.escape(w)}\b", prof.normalize(o))]
    return contains[0] if len(contains) == 1 else None


def _without_employer(label: str, job: dict) -> str:
    """Le libellé sans le nom de l'employeur : un pays lu dans ce nom (« Swiss Re », « Bank of
    America ») n'est pas celui de la question."""
    company = str(job.get("company") or "").strip()
    return re.sub(re.escape(company), " ", label, flags=re.I) if len(company) >= 3 else label


def _yes_no(options: list[str], yes: bool) -> str | None:
    return _match_option(options, "Yes" if yes else "No")


WHY_NO_BLOCK = "Aucune réponse de ta banque ne traite cette question : écris-la ici."
# Textes écrits pour la question, au plus, par formulaire relevé (une tâche) : le coût d'un
# dossier reste borné, quel que soit le nombre de zones de texte (audit du 17/10).
MAX_COMPOSED = 4
WHY_COMPOSED = (
    "Rédigé pour cette question à partir de ta banque de réponses et de ton profil : relis-le."
)
# Les faits du profil qu'un texte rédigé peut reprendre : son parcours, jamais une réponse
# sensible, une note ni un moyen de la joindre.
_MATERIAL_FACTS = (
    "education.school",
    "education.degree",
    "education.field",
    "education.current_year",
    "education.start_year",
    "education.graduation_year",
    "education.coursework",
    "employment.current",
)
# Une note dans un texte : « (5.5/6) », « : 5.25 », « 4.61 / 6 ».
_RX_GRADE = re.compile(
    r"\s*\(\s*\d+(?:[.,]\d+)?(?:\s*/\s*\d+(?:[.,]\d+)?)?\s*\)"
    r"|\s*:\s*\d+(?:[.,]\d+)?(?:\s*/\s*\d+(?:[.,]\d+)?)?\b"
    r"|\b\d+(?:[.,]\d+)?\s*/\s*\d+(?:[.,]\d+)?\b"
)
# Une question qui appelle un TEXTE (une motivation, une approche, une expérience) — pas un fait
# sur elle qu'un modèle supposerait (« Have you applied before? », préavis, conflit d'intérêts).
_RX_ESSAY = re.compile(
    r"^\W*(please\s+)?(why|what|which|how|describe|tell|explain|share|walk|discuss|outline|"
    r"give (us )?an example)\b",
    re.I,
)
_RX_FACT_TOPIC = re.compile(
    r"conflicts? of interest|\brelatives?\b|\bfamily\b|\bprevious(ly)?\b|\bbefore\b|salary|"
    r"compensation|notice period|criminal|convict|disab|\bvisa\b|sponsor|citizen|non-?compete|"
    r"\brefer|\brecommend|\bevents?\b|\baddress\b|\bphone\b|e-?mail|\bdates?\b|\bwhen\b|"
    r"how (many|much|long|old)|\bavailab|\bprefer\w*|\boffices?\b|\blocations?\b|relocat",
    re.I,
)


def _company(text: str, job: dict) -> str:
    return text.replace("{{company}}", str(job.get("company") or "the company"))


def _plain(value: object) -> str:
    """Un fait du profil en texte : une liste jointe, ses notes retirées."""
    items = value if isinstance(value, list | tuple) else [value]
    return ", ".join(_RX_GRADE.sub("", str(v)).strip() for v in items if str(v).strip())


def _facts(profile: dict) -> str:
    """Les faits de son parcours qu'un texte rédigé peut reprendre (`_MATERIAL_FACTS`)."""
    lines = []
    for dotted in _MATERIAL_FACTS:
        value, _ = prof.get(profile, dotted)
        if value is not None and _plain(value):
            lines.append(f"{dotted.split('.')[-1]} : {_plain(value)}")
    langs = [str(x) for x in (profile.get("skills") or {}).get("programming_languages") or []]
    if langs:
        lines.append("programming languages : " + ", ".join(langs))
    return "\n".join(lines)


def _material(bank: dict, profile: dict, job: dict) -> str:
    """Ce qu'un texte rédigé a le droit de dire : les blocs de sa banque (ses mots) et les faits
    de son parcours — sans aucune note (`fill.judged` : hors de portée d'un modèle), sans rien
    de sensible ni de quoi la joindre."""
    blocks = [
        f"[{ident}] {_RX_GRADE.sub('', _company(str(entry.get('text') or ''), job)).strip()}"
        for ident, entry in (bank or {}).items()
        if ident != "degree_program" and str(entry.get("text") or "").strip()
    ]
    return "\n".join(x for x in [*blocks, _facts(profile)] if x)


_RX_WORK_RIGHT = re.compile(r"authori|sponsor|visa|permit|right to work|citizen|immigration", re.I)
# Une question qui demande OÙ elle veut travailler (« What is your preferred work location? »,
# « First Preferred Location », « Location preferences »), pas où elle vit (« Location (City) »,
# « Which city do you currently live in? ») ni bureau / télétravail.
_RX_PLACE_ASKED = re.compile(
    r"\b(preferred|preferences?|prefer)\b[^?]{0,40}\b(location|office|city|site)s?\b|"
    r"\b(location|office|site)s?\s+preferences?\b|\bwhich (office|location|city)\b",
    re.I,
)
_RX_NOT_WORKPLACE = re.compile(
    r"\b(live|living|reside|resident|based|home|current(ly)?|remote(ly)?|hybrid|on-?site)\b", re.I
)


def place_question(f: dict) -> bool:
    """Une question qui demande où elle veut travailler, en liste de LIEUX (deux options au
    moins dont le pays se lit) — jamais où elle vit, jamais bureau / télétravail."""
    label = str(f.get("label") or "")
    if not _RX_PLACE_ASKED.search(label) or _RX_NOT_WORKPLACE.search(label):
        return False
    return sum(len(geo.countries_of(str(o))) == 1 for o in f.get("options") or []) >= 2


def chosen_places(fields: list[dict]) -> tuple[list[str], list[str]] | None:
    """Les lieux qu'elle a choisis elle-même dans le formulaire, et leurs pays (ISO-2, dans
    l'ordre, sans doublon). None : aucun, ou un lieu dont le pays ne se lit pas."""
    places: list[str] = []
    countries: list[str] = []
    for f in fields:
        hers = f.get("edited") or str(f.get("source") or "").startswith("retained")
        if not hers or not place_question(f):
            continue
        value = f.get("value")
        for place in [v for v in (value if isinstance(value, list) else [value]) if v]:
            found = geo.countries_of(str(place))
            if len(found) != 1:
                return None
            places.append(str(place))
            if found[0] not in countries:
                countries.append(found[0])
    return (places, countries) if places else None


def employer_names(company: object) -> list[str]:
    """Les noms qu'un formulaire donne à l'employeur : le sien, sans sa forme sociale
    (« Squarepoint Capital » → « Squarepoint »), et son sigle (« Qube Research & Technologies »
    → « QRT »). Lus dans le nom, jamais écrits pour un employeur."""
    name = re.sub(r"\s+", " ", str(company or "")).strip()
    if len(name) < 2:
        return []
    short = re.sub(r"\s+", " ", _CORPORATE.sub(" ", name)).strip(" ,.&-")
    words = [
        w for w in re.split(r"[\s&,.\-]+", name) if w and w.lower() not in ("and", "of", "the")
    ]
    # Un sigle court se confond avec un mot (« IT », « CO ») : trois lettres au moins.
    initials = "".join(w[0] for w in words).upper() if len(words) >= 3 else ""
    return list(dict.fromkeys(n for n in (name, short if len(short) >= 4 else "", initials) if n))


def _bank_for(label: str, company: object = None) -> str | None:
    """Le bloc de la banque qui répond à CETTE question — None si aucun ne demande la même chose."""
    # Un sigle se lit avec sa casse (« QRT », jamais « qrt » au milieu d'une phrase).
    names = "|".join(
        f"(?-i:{re.escape(n)})" if n.isupper() else re.escape(n) for n in employer_names(company)
    )
    employer = f"({_EMPLOYER_WORDS}{'|' + names if names else ''})"
    for ident, patterns in _BANK_SENSE:
        for pattern in patterns:
            rx = pattern.replace("{E}", employer).replace("{R}", _ROLE_WORDS)
            if re.search(rx.replace("{W}", _ASK_WHY), label, re.I):
                return ident
    return None


class Planner:
    def __init__(
        self,
        profile: dict,
        bank: dict[str, dict],
        *,
        llm=None,
        today=None,
        documents: dict[str, str] | None = None,
        rights: work_rights.Rights | None = None,
    ) -> None:
        self.profile = profile
        # Les pays où le compte dit travailler sans visa / avec visa (Réglages, migration 090) :
        # ils répondent au droit au travail là où le profil candidat est muet, et retiennent
        # une réponse qui les contredit. None : seul le profil candidat répond.
        self.rights = rights
        # Documents du profil quand ils ne sont pas des fichiers de cette machine (cloud) :
        # chemin du profil → nom du fichier déposé. None : chemins locaux (profil de Ben).
        self.documents = documents
        self.bank = bank
        self.llm = llm  # client avec .complete(system, user) ou None
        self.today = today or datetime.now(UTC).date()
        self._composed = 0  # textes écrits pour la question par ce planificateur (`_compose`)

    def _country_for(self, label: str, job: dict, closed: bool = False) -> tuple[str | None, bool]:
        """Le pays qui vaut pour une question de droit au travail : celui du poste. Un poste
        dans PLUSIEURS pays (« London, United Kingdom; New York, NY, United States ») : l'un
        d'eux seulement si le profil donne la même réponse pour tous — sinon aucun, et le
        second terme dit que c'est ce désaccord qui laisse la question à la personne. Jamais
        un pays supposé, jamais un modèle."""
        country = job_country(job)
        places = job_countries(job)
        if country is not None or len(places) < 2:
            return country, False
        answers = {self._sensitive_answer(label, c, closed).answer for c in places}
        if len(answers) == 1 and None not in answers:
            return places[0], False
        return None, None not in answers

    def _sensitive_answer(
        self, label: str, country: str | None, closed: bool
    ) -> work_rights.Settled:
        """La réponse à une question sensible : celle du profil candidat — et, pour une
        question FERMÉE de droit au travail, tenue par les pays que le compte a déclarés
        (`work_rights.Rights.settle`). Une question ouverte ne reçoit rien de plus : sa réponse
        ne vit pas en base, donc ni une réponse tirée de ces pays ni une raison qui la dirait."""
        answer = prof.sensitive_answer(label, self.profile, country)
        if self.rights is None or not closed:
            return work_rights.Settled(answer)
        key = prof.sensitive_key(label, self.profile, country)
        return self.rights.settle(key, prof.asked_country(label, country), answer)

    def rights_from_chosen_place(self, fields: list[dict], job: dict) -> None:
        """Test réel du 17/10 (point 37) : sur une offre à plusieurs pays, une question de droit
        au travail qui ne nomme pas son pays reste à la personne — jusqu'à ce qu'elle choisisse,
        dans CE formulaire, le lieu où elle veut travailler. Le pays de ce lieu répond alors
        (sa table, ses pays déclarés), « à vérifier » avec sa raison. Plusieurs lieux choisis
        qui ne donnent pas la même réponse : à elle, et elle lit pourquoi. Le lieu n'est jamais
        choisi ici (un fait sur elle) ; sa réponse à la question n'est jamais remplacée."""
        asking = next((f for f in fields if place_question(f)), None)
        if asking is None or job_country(job) is not None:
            return  # pas de lieu à choisir, ou un seul pays : la question a déjà sa réponse
        chosen = chosen_places(fields)
        for f in fields:
            label = str(f.get("label") or "")
            if f.get("kind") != "sensitive" or not _RX_WORK_RIGHT.search(label):
                continue
            asked = _without_employer(label, job)
            if prof.asked_country(asked) is not None:
                continue  # « …in the United States? » : son pays est dans la question
            # Sa réponse au lieu en décide une autre : l'extension relit le formulaire quand
            # elle la change (`decides`, extension/src/page/agent.ts).
            asking["decides"] = True
            if f.get("edited") or f.get("value") not in ("", None, []) or not f.get("options"):
                continue
            if not chosen:
                f.update(
                    withdrawn=True,
                    advice={
                        "why": "La réponse dépend du lieu que tu choisis dans ce formulaire "
                        f"(« {asking.get('label')} ») : choisis-le d'abord."
                    },
                )
                continue
            places, countries = chosen
            answers = {self._sensitive_answer(asked, c, True).answer for c in countries}
            named = ", ".join(places)
            if len(answers) > 1:
                # Une réponse tirée d'un choix d'avant ne tient plus : la page doit la perdre aussi.
                f.update(
                    withdrawn=True,
                    advice={
                        "why": f"Les lieux que tu as choisis ({named}) n'appellent pas la même "
                        "réponse : réponds pour celui que tu vises."
                    },
                )
                continue
            if None in answers:
                continue  # son profil ne répond pas pour ce pays : `explain_gaps` le dira
            key = prof.sensitive_key(asked, self.profile, countries[0])
            option = prof.sensitive_option(
                f["options"], answers.pop(), key=key, profile=self.profile
            )
            if option is None:
                continue
            word = "les lieux que tu as choisis" if len(places) > 1 else "le lieu que tu as choisi"
            f.update(
                value=option,
                answered=True,
                confidence="medium",
                profile_key=key,
                advice={"why": f"D'après {word} dans ce formulaire ({named}) : vérifie."},
            )

    def _beyond_my_degree(self, label: str) -> str | None:
        """La question porte-t-elle sur un diplôme AU-DESSUS de celui que prépare le profil
        (« postgraduate discipline », « Master's thesis topic ») ? Rend ce niveau, en clair.
        Jamais pour « prépares-tu / auras-tu… ? » : cette question-là a sa réponse (`_degree`)."""
        if _RX_PURSUING.search(label) or _RX_BY_DATE.search(label):
            return None
        mine = _degree_levels(str(prof.get(self.profile, "education.degree")[0] or ""))
        if not mine:
            return None
        asked = _degree_levels(label) | ({"master"} if _RX_POSTGRADUATE.search(label) else set())
        top = max(mine, key=_LEVEL_ORDER.index)
        if asked and all(_LEVEL_ORDER.index(a) > _LEVEL_ORDER.index(top) for a in asked):
            return "postgraduate" if _RX_POSTGRADUATE.search(label) else " / ".join(sorted(asked))
        return None

    # -- champs connus ------------------------------------------------------
    def _known(
        self, key: str, q: Question, dotted: str, confidence: str = "high", kind: str = "known"
    ) -> dict:
        value, source = prof.get(self.profile, dotted)
        flag = "a_remplir" if q.required else "optionnel"
        if value is None:
            return _f(key, q, "unknown", "", source, "low", flag)
        if q.type in _SELECT_TYPES:
            role = _ROLE_BY_SOURCE.get(f"profile:{dotted}", "")
            aliases = prof.aliases_for(role, self.profile)
            chosen = _match_option(q.options, str(value), aliases, exact=role in _EXACT_ROLES)
            if chosen is None:
                return _f(key, q, "unknown", "", source, "low", flag, wanted=str(value))
            return _f(key, q, "choice", chosen, source, confidence, None)
        return _f(key, q, kind, str(value), source, confidence, None)

    def _full_name(self, key: str, q: Question) -> dict:
        """Le nom entier dans UN champ : prénom puis nom, tels que le profil les donne. Une
        partie manque : rien n'est écrit à moitié."""
        first, source = prof.get(self.profile, "identity.first_name")
        last, _ = prof.get(self.profile, "identity.last_name")
        if first is None or last is None:
            flag = "a_remplir" if q.required else "optionnel"
            return _f(key, q, "unknown", "", source, "low", flag)
        return _f(key, q, "known", f"{first} {last}", source, "high", None)

    def _choice(self, key: str, q: Question, chosen: str | None, source: str) -> dict:
        """Question à liste dont la réponse se DÉDUIT du profil : l'option, ou vide à remplir."""
        if chosen is None:
            return _f(
                key, q, "unknown", "", source, "low", "a_remplir" if q.required else "optionnel"
            )
        return _f(key, q, "choice", chosen, source, "high", None)

    def _picked(self, key: str, q: Question, option: str, source: str, **more) -> dict:
        """Une option d'une liste, dans la forme de la question (un choix multiple : une liste)."""
        value = [option] if q.type == "multi_value_multi_select" else option
        sure = "advice" not in more
        flag = None if sure else "a_valider"
        return _f(key, q, "choice", value, source, "high" if sure else "medium", flag, **more)

    def _degree_pursued(self, key: str, q: Question) -> dict:
        """« What degree are you currently pursuing? » : le niveau du diplôme du profil, dans
        les mots de la liste (`degree_option`). Illisible : à la personne."""
        source = "profile:education.degree"
        mine = str(prof.get(self.profile, "education.degree")[0] or "")
        option = degree_option(q.options, mine) if mine else None
        if option is None:
            flag = "a_remplir" if q.required else "optionnel"
            empty = [] if q.type == "multi_value_multi_select" else ""
            return _f(key, q, "unknown", empty, source, "low", flag)
        return self._picked(key, q, option, source)

    def _study_month(self, key: str, q: Question) -> dict | None:
        """Une liste de MOIS qui demande celui de la fin — ou du début — des études : le mois du
        profil, tel quel. Sans lui la question est à la personne : un mois n'est jamais supposé,
        ni lu dans l'année par un modèle (test réel du 13/10, point 27). Le mois où elle peut
        COMMENCER à plein temps n'est pas un fait de son profil : à elle. None : pas une liste
        de mois, ou elle demande autre chose."""
        months = dates.month_options(q.options)
        if months is None:
            return None
        if _RX["full_time_year"].search(q.label):
            return _to_her(
                key,
                q,
                "Le mois où tu peux commencer à plein temps n'est pas dans ton profil : "
                "choisis-le ici.",
            )
        # Le début OU la fin de ses ÉTUDES, sans équivoque — « Undergraduate start month » n'est
        # pas un mois de diplôme, « start month for the Graduate Scheme » n'est pas un mois
        # d'études (relecture du 13/10 : « graduat » se lisait dans les deux). Dans le doute :
        # pas de réponse d'ici.
        starts, ends = _RX_STUDY_START.search(q.label), _RX_STUDY_END.search(q.label)
        if _RX_NOT_STUDIES.search(q.label) or bool(starts) == bool(ends):
            return None
        if starts and not _RX_STUDIES.search(q.label):
            return None
        dotted = "education.start_month" if starts else "education.graduation_month"
        month = dates.month_number(prof.get(self.profile, dotted)[0])
        if month is None:
            # (`fill.explain_gaps` dit pourquoi : le mois manque au profil.)
            return _to_her(key, q, None, f"profile:{dotted}")
        return self._picked(key, q, months[month], f"profile:{dotted}")

    def _study_date(self, key: str, q: Question, which: str) -> dict:
        """La date de fin (`graduation`) ou de début (`start`) des études dans un champ : l'année
        du profil, avec son mois quand il le dit et que la question demande une DATE — dans la
        forme que le libellé écrit (« MM/YYYY », « YYYY-MM »), sinon « January 2028 ». Une date
        au jour près, ou une forme qui exige un mois que le profil ne dit pas : à la personne."""
        dated = self._known(key, q, f"education.{which}_year", confidence="medium")
        if dated["kind"] != "known" or not str(dated["value"]).isdigit():
            return dated
        # (« Graduation Date (Month, Year) » demande les deux ; « Graduation year », l'année.)
        only_year = _RX_YEAR_ONLY.search(q.label) and not _RX_MONTH_TOO.search(q.label)
        if only_year or (which == "graduation" and not _RX["grad_year"].search(q.label)):
            return dated
        year, source = int(dated["value"]), f"profile:education.{which}_month"
        month = dates.month_number(prof.get(self.profile, f"education.{which}_month")[0])
        shape = dates.asked_format(q.label)
        if shape and shape[0] == "day":
            why = (
                "Ce champ demande une date au jour près : ton profil dit le mois et l'année, "
                "pas le jour — écris-la ici."
            )
            return _to_her(key, q, why, source)
        if month is None:
            # Une forme avec le mois ne s'écrit pas sans lui (`fill.explain_gaps` le dit).
            return _to_her(key, q, None, source) if shape else dated
        dated["value"] = (
            dates.written(year, month, *shape)
            if shape
            else f"{dates.MONTH_NAMES_EN[month - 1]} {year}"
        )
        return dated

    def _graduation(self, key: str, q: Question) -> dict | None:
        """La fin d'études du profil dans une liste MAISON de dates (années, mois, saisons,
        périodes). L'année seule suffit quand une option la contient en entier : un fait. Avec
        des mois ou des saisons, il faut le mois du profil — sans lui la question est à la
        personne : un mois n'est jamais supposé (constat du 13/10 : « August 2028 », en
        supposant juin). « Le plus tôt où tu peux commencer à plein temps » : la première
        option après la fin d'études. Une liste de dates qui n'a pas la sienne : la question
        est à elle (jamais lue par un modèle avec l'année seule). None : pas une liste de dates,
        ou une question sur le DÉBUT de ses études (« begin your undergraduate degree »)."""
        if len(dates.periods(q.options)) < 2:
            return None
        full_time = _RX["full_time_year"].search(q.label)
        if not full_time and _RX_STUDY_START.search(q.label) and not _RX_STUDY_END.search(q.label):
            return None
        year, _ = prof.get(self.profile, "education.graduation_year")
        if year is None or not str(year).isdigit():
            return None
        year, source = int(year), "profile:education.graduation_year"
        month = dates.month_number(prof.get(self.profile, "education.graduation_month")[0])

        def choices(found: list) -> list[dict]:
            return [{"label": p.option, "value": p.option} for p in found[:2]]

        def ask(why: str, asked: str) -> dict:
            return _to_her(key, q, why, asked)

        def none_holds(when: str) -> str:
            return (
                f"La fin de tes études ({when}) n'est dans aucune option de cette liste : "
                "choisis ici."
            )

        if _RX["full_time_year"].search(q.label) or re.search(
            r"full[- ]?time.{0,60}(earliest|begin|start)|"
            r"(earliest|begin|start).{0,60}full[- ]?time",
            q.label,
            re.I,
        ):
            if month is None:
                # Le mois ne change rien quand, quel qu'il soit, la même date vient après.
                firsts = {
                    (found[0].option if (found := dates.from_(q.options, year, m)) else None)
                    for m in range(1, 13)
                }
                if len(firsts) != 1:
                    # (Pas la source « mois du diplôme » : sa réponse ici est une AUTRE date.)
                    return ask(
                        "Cette date dépend du mois de fin de tes études, que ton profil ne dit "
                        "pas : choisis-la ici.",
                        "(aucune source)",
                    )
            after = dates.from_(q.options, year, month or 1)
            if not after:
                return ask(
                    f"Aucune date de cette liste ne vient après la fin de tes études ({year}) : "
                    "choisis ici.",
                    "(aucune source)",
                )
            when = f"{dates.MONTH_NAMES_FR[month - 1]} {year}" if month else str(year)
            why = f"La première date après la fin de tes études ({when})."
            advice = {"why": why, "choices": choices(after[1:])}
            return self._picked(key, q, after[0].option, source, advice=advice)
        whole = dates.holding(q.options, year, None)
        if whole and month is None:
            return self._picked(key, q, whole[0].option, source)
        if month is None:
            if not dates.within(q.options, year):
                return ask(none_holds(str(year)), "(aucune source)")
            return ask(
                "Ton profil ne dit pas le mois de fin de tes études : choisis ici.",
                "profile:education.graduation_month",
            )
        found = dates.holding(q.options, year, month)
        if not found:
            # Relecture du 13/10 : sans option pour son mois, la question partait au modèle avec
            # l'année seule, qui rendait « June 2028 » pour un diplôme en janvier.
            return ask(none_holds(f"{dates.MONTH_NAMES_FR[month - 1]} {year}"), "(aucune source)")
        option = found[0].option
        if not _RX_SEASON_OPTION.search(option):
            return self._picked(key, q, option, source)
        others = [p for p in dates.within(q.options, year) if p.option != option]
        when = f"{dates.MONTH_NAMES_FR[month - 1]} {year}"
        why = f"La fin de tes études ({when}) tombe dans « {option} »."
        return self._picked(key, q, option, source, advice={"why": why, "choices": choices(others)})

    def _located(self, key: str, q: Question, job: dict) -> dict | None:
        """« Are you currently located in the European Union / the US / London? » (Oui / Non) :
        le pays et la ville du profil. Un pays ou l'UE : toujours ; une ville : « oui » si c'est
        la sienne, « non » si c'est celle du poste et que le poste est dans un autre pays que le
        sien. Tout autre lieu (« the Bay Area ») : None, jamais deviné."""
        m = _RX["located"].search(q.label)
        if m is None or _yes_no(q.options, True) is None or _RX_SENSITIVE.search(q.label):
            return None
        place = m.group("place").strip()
        country, _ = prof.get(self.profile, "identity.country")
        mine = prof.country_code(str(country)) if country is not None else None
        named = next((c for c, rx in prof._COUNTRY_RX if rx.search(place)), None)
        named = named or prof.named_country(place) or prof.country_code(place)
        if named and mine:
            here = mine in prof.EU_MEMBERS if named == "EU" else mine == named
            return self._picked(key, q, _yes_no(q.options, here), "profile:identity.country")
        city, _ = prof.get(self.profile, "identity.city")
        if city is None or named:
            return None
        if prof.normalize(place) == prof.normalize(str(city)):
            return self._picked(key, q, _yes_no(q.options, True), "profile:identity.city")
        theirs = job_country(job)
        in_posting = re.search(rf"\b{re.escape(place)}\b", str(job.get("location") or ""), re.I)
        if in_posting and mine and theirs and mine != theirs:
            return self._picked(key, q, _yes_no(q.options, False), "profile:identity.city")
        return None

    def _degree(self, key: str, q: Question) -> dict:
        """« Are you currently pursuing… ? », « By June 2029, will you have… ? » : déduit du
        diplôme préparé et de son année de fin. Un diplôme AU-DESSUS de celui du profil n'est
        jamais supposé : « No » quand il est impossible à cette date (master moins d'un an
        après le bachelor, doctorat moins de trois), sinon la question reste à Ben."""
        source = "profile:education.degree_timeline"
        mine = _degree_levels(str(prof.get(self.profile, "education.degree")[0] or ""))
        mine = max(mine, key=_LEVEL_ORDER.index) if mine else None
        end, _ = prof.get(self.profile, "education.graduation_year")
        asked = _degree_levels(q.label)
        by = _RX_BY_DATE.search(q.label)
        answer: bool | None = None
        if mine is None:
            answer = None
        elif by is None:  # diplôme en cours
            named = [o for o in q.options if _degree_levels(o) == {mine}]
            if len(named) == 1 and all(_degree_levels(o) for o in q.options):
                return self._choice(key, q, named[0], source)  # « Bachelor's » / « Master's »
            answer = mine in asked
        elif end is not None and str(end).isdigit():
            year, end = int(by.group(1)), int(end)
            # La même année : c'est le mois qui tranche, quand la question en nomme un ET que
            # le profil dit le sien (« by June 2028 », diplôme en janvier 2028 : oui). Jamais
            # un mois supposé, d'un côté ni de l'autre.
            named = _RX_BY_MONTH.search(q.label)
            by_month = dates.month_number(named.group(1)) if named else None
            my_month = dates.month_number(prof.get(self.profile, "education.graduation_month")[0])
            same_year = my_month <= by_month if by_month and my_month else None
            verdicts = []
            for level in asked:
                gap = _LEVEL_ORDER.index(level) - _LEVEL_ORDER.index(mine)
                if gap == 0:
                    verdicts.append(True if end < year else (False if end > year else same_year))
                elif gap < 0:
                    verdicts.append(True)  # déjà acquis pour préparer le diplôme actuel
                else:
                    earliest = end + (1 if gap == 1 else 3)
                    verdicts.append(False if year <= earliest else None)
            if any(v is True for v in verdicts):
                answer = True
            elif verdicts and all(v is False for v in verdicts):
                answer = False
        chosen = _yes_no(q.options, answer) if answer is not None else None
        extra = (
            {"degree_gate": True}
            if asked
            and mine
            and all(_LEVEL_ORDER.index(level) > _LEVEL_ORDER.index(mine) for level in asked)
            else {}
        )
        field = self._choice(key, q, chosen, source)
        return {**field, **extra, "confidence": "medium" if chosen else field["confidence"]}

    def _day(self, key: str, q: Question, dotted: str) -> dict:
        """Une date du profil (AAAA-MM-JJ : fin du semestre, reprise des cours). Dans un champ
        libre : telle quelle, toujours « à vérifier » (une date s'écrit de dix façons). Dans une
        liste de dates : l'option qui la contient, sa valeur brute à côté. Absente du profil :
        à la personne."""
        value, source = prof.get(self.profile, dotted)
        flag = "a_remplir" if q.required else "optionnel"
        if value is None:
            return _f(key, q, "unknown", "", source, "low", flag)
        day = str(value).strip()
        if q.type not in _SELECT_TYPES:
            return _f(key, q, "known", day, source, "medium", None)
        at = re.fullmatch(r"(20\d\d)-(\d\d)(?:-\d\d)?", day)
        found = dates.holding(q.options, int(at[1]), int(at[2])) if at else []
        if not found:
            return _f(key, q, "unknown", "", source, "low", flag, wanted=day)
        option = found[0].option
        why = f"Ton profil dit {day} : dans cette liste, « {option} »."
        return self._picked(key, q, option, source, advice={"why": why})

    def _file(self, key: str, q: Question, dotted: str) -> dict:
        value, source = prof.get(self.profile, dotted)
        if self.documents is not None:
            # Le dossier ne porte que le nom du fichier : l'exécuteur va chercher le document
            # dans le compartiment de l'utilisateur, jamais à un chemin lu dans le dossier.
            name = self.documents.get(dotted)
            if not name:
                return self._no_file(key, q, dotted)
            return _f(key, q, "file", name, f"profile:{dotted}", "high", None, filename=name)
        if value is None or not Path(str(value)).exists():
            return self._no_file(key, q, dotted)
        return _f(key, q, "file", str(value), source, "high", None, filename=Path(str(value)).name)

    def _languages(self, key: str, q: Question) -> dict:
        """Des cases de langues : celles du profil, quand une option les dit sans équivoque.
        Aucune langue n'est supposée, aucune n'est rangée sous « Other »."""
        source = "profile:spoken_languages"
        flag = "a_remplir" if q.required else "optionnel"
        spoken = [str(s) for s in (self.profile.get("spoken_languages") or []) if prof.known(s)]
        if not spoken:
            why = "Tes langues ne sont pas dans ton profil : coche-les ici."
            return _f(key, q, "unknown", [], source, "low", flag, advice={"why": why})
        chosen, left = languages.match(spoken, q.options)
        if not chosen:
            why = (
                f"Aucune des langues de ton profil ({', '.join(spoken)}) n'est dans cette "
                "liste telle quelle : coche ici."
            )
            return _f(key, q, "unknown", [], source, "low", flag, advice={"why": why})
        doubts = []
        if _RX_LANGUAGE_LEVEL.search(q.label):
            # Le profil dit ses langues, pas son niveau dans chacune.
            doubts.append(
                "Cette question demande un niveau, que ton profil ne dit pas pour chaque langue : "
                "décoche celles que tu ne parles pas à ce niveau."
            )
        if left:
            doubts.append(
                f"Pas cochée : {', '.join(left)} — aucune option de cette liste, ou plusieurs, "
                "ne la dit."
            )
        if doubts:
            advice = {"why": " ".join(doubts)}
            return _f(key, q, "choice", chosen, source, "medium", "a_valider", advice=advice)
        return _f(key, q, "choice", chosen, source, "high", None)

    def _role(self, key: str, q: Question) -> dict | None:
        """Une liste de programmes, d'équipes ou de postes : la préférence de rôle du profil
        (`role_preference`). Toujours « à vérifier » — rapprocher un mot d'une option est une
        lecture. None : pas de préférence, ou aucune ne dit rien de cette liste."""
        prefs = roles.preferences(self.profile.get("role_preference"))
        source = "profile:role_preference"
        said = ", ".join(prefs)
        many = q.type == "multi_value_multi_select"
        if many and not _RX_ONLY_ONE.search(q.label):
            chosen = roles.pick_all(q.options, prefs)
            if not chosen:
                return None
            why = f"Tout ce qui correspond à ta préférence de rôle ({said}) dans cette liste."
            return _f(key, q, "choice", chosen, source, "medium", "a_valider", advice={"why": why})
        option, tied = roles.pick_one(q.options, prefs)
        if option is not None:
            why = (
                f"La première option qui correspond à ta préférence de rôle ({said}) : une "
                "seule réponse est attendue ici."
            )
            return self._picked(key, q, option, source, advice={"why": why})
        if not tied:
            return None
        why = (
            f"Ta préférence de rôle ({said}) désigne plusieurs options, et une seule réponse "
            "est attendue : choisis."
        )
        advice = {"why": why, "choices": [{"label": o, "value": o} for o in tied]}
        flag = "a_remplir" if q.required else "optionnel"
        return _f(key, q, "unknown", [] if many else "", source, "low", flag, advice=advice)

    def _research(self, key: str, q: Question, topic: str, *, wants_link: bool) -> dict:
        """Une question sur ses travaux de recherche : sa liste `research` répond (`research`)."""
        listed = q.type in _SELECT_TYPES and bool(q.options)
        field = research.Field(
            q.label,
            help_text=q.description,
            required=q.required,
            listed=listed,
            many=q.type == "multi_value_multi_select",
            multiline=q.type == "textarea",
            yes=_yes_no(q.options, True) if listed else None,
            wants_link=wants_link,
        )
        out = research.answer(topic, self.profile, field)
        advice = {"advice": out["advice"]} if out.get("advice") else {}
        return _f(
            key,
            q,
            out["kind"],
            out["value"],
            research.SOURCE,
            out["confidence"],
            out["flag"],
            **advice,
        )

    def _no_file(self, key: str, q: Question, dotted: str) -> dict:
        """Le document manque : le champ reste à la personne, avec où le déposer une fois pour
        toutes. Jamais un autre document à sa place."""
        flag = "a_remplir" if q.required else "optionnel"
        why = _NO_DOCUMENT.get(dotted)
        advice = {"advice": {"why": why}} if why else {}
        return _f(key, q, "unknown", "", f"profile:{dotted}", "low", flag, **advice)

    def _free_text(self, key: str, q: Question, job: dict) -> dict:
        asked = expects.wanted(q.label, q.description, q.section)
        if asked:
            # Un texte rédigé ne part jamais là où quoi que ce soit dit qu'on attend un lien ou
            # une vidéo — même l'aide ou l'explication de la section (apply/expects.py).
            field = _to_her(key, q, expects.why(asked))
            return {**field, **({"expects": expects.VIDEO} if asked.kind == expects.VIDEO else {})}
        ident = _bank_for(q.label, job.get("company"))
        entry = self.bank.get(ident or "")
        gate = {"degree_gate": True} if ident == "degree_program" and q.required else {}
        if not entry:
            # Aucun bloc ne traite cette question : un texte écrit POUR elle (modèle présent),
            # sinon elle est à la personne — jamais le bloc d'une autre question.
            written = self._compose(q, job) if self.llm is not None and not gate else None
            if written:
                return _f(
                    key,
                    q,
                    "free_text",
                    written,
                    "answers:(rédigé)",
                    "medium",
                    "a_valider",
                    sources=["answers:*", "profile"],
                    advice={"why": WHY_COMPOSED},
                )
            return _f(
                key,
                q,
                "free_text",
                "",
                "answers:(aucun bloc)",
                "low",
                "a_remplir" if q.required else "optionnel",
                advice={"why": WHY_NO_BLOCK},
                **gate,
            )
        text, sources = entry["text"], [f"answers:{ident}", *entry["sources"]]
        text = _company(text, job)
        confidence = "medium"
        if self.llm is not None and ident != "degree_program":
            # (La description du cursus est un fait : jamais reformulée par le modèle.)
            adapted = self._adapt(q, text, job)
            if adapted:
                text, confidence = adapted, "medium"
        # « À vérifier » dit QUOI vérifier : les chiffres que le texte cite (apply/figures.py).
        cites = figures.why_draft(text, self.profile)
        return _f(
            key,
            q,
            "free_text",
            text,
            "answers:" + (ident or ""),
            confidence,
            "a_valider",
            sources=sources,
            **({"advice": {"why": cites}} if cites else {}),
            **gate,
        )

    def _compose(self, q: Question, job: dict) -> str | None:
        """Un texte écrit pour la question posée, à partir de la banque et des faits du profil
        SEULEMENT, et seulement pour une question qui appelle un texte (jamais un fait sur
        elle). Jeté s'il cite un nombre que ni les faits de son parcours, ni la question, ni
        l'offre ne portent (un chiffre de la banque peut dater : point 35 du test réel)."""
        if not _RX_ESSAY.search(q.label) or _RX_FACT_TOPIC.search(q.label):
            return None  # une question de fait n'est jamais écrite par un modèle
        if self._composed >= MAX_COMPOSED:
            return None
        self._composed += 1
        material = _material(self.bank, self.profile, job)
        if not material:
            return None
        system = (
            "Tu rédiges la réponse d'une personne à UNE question d'un formulaire de candidature, "
            "à partir de SON matériau seulement (ses réponses déjà écrites, les faits de son "
            "profil). Règle absolue : aucun fait, projet, compétence, expérience ni chiffre qui "
            "ne soit pas dans le matériau ; n'écris aucun nombre. Réponds à la question posée, "
            "pas à une autre. Si le matériau ne permet pas d'y répondre honnêtement, réponds "
            "exactement NONE. Au plus 900 caractères, en anglais, à la première personne. "
            "Réponds UNIQUEMENT par le texte, sans guillemets ni commentaire."
        )
        user = (
            f"Entreprise : {job.get('company')}\n"
            f"Poste : {job.get('title')} ({job.get('location')})\n"
            f"Question : {q.label}\n{q.description}\n\nMATÉRIAU\n{material}"
        )
        try:
            out = self.llm.complete(system, user, 1200).strip()
        except Exception:  # noqa: BLE001 — pas de texte : la question reste à la personne
            return None
        # Un nombre — une année, une note comprise — qui n'est ni dans la question, ni dans
        # l'offre, ni dans les faits de son parcours : le texte est jeté.
        offer = f"{job.get('company')} {job.get('title')} {job.get('location')} {q.label}"
        if out.upper() == "NONE" or figures.added(out, offer, q.description, _facts(self.profile)):
            return None
        return out if 40 <= len(out) <= 1500 else None

    def _adapt(self, q: Question, draft: str, job: dict) -> str | None:
        """Adaptation par claude-cli à partir de la banque SEULEMENT (aucun fait nouveau)."""
        system = (
            "Tu adaptes un brouillon de réponse à une question d'un formulaire de candidature. "
            "Règle absolue : n'ajoute AUCUN fait, chiffre, projet ou compétence qui ne soit pas "
            "déjà dans le brouillon. Tu peux réordonner, couper, adapter au nom de l'entreprise et "
            "au poste. Longueur : au plus 900 caractères. Réponds UNIQUEMENT par le texte adapté, "
            "en anglais, sans guillemets ni commentaire."
        )
        user = (
            f"Entreprise : {job.get('company')}\n"
            f"Poste : {job.get('title')} ({job.get('location')})\n"
            f"Question : {q.label}\n{q.description}\n\nBrouillon :\n{draft}"
        )
        try:
            out = self.llm.complete(system, user, 1200).strip()
        except Exception:  # noqa: BLE001 — repli : brouillon brut
            return None
        # La consigne interdit tout chiffre nouveau ; ici c'est vérifié : un nombre qui n'est ni
        # dans le brouillon ni dans l'offre jette l'adaptation (test réel du 13/10, point 23).
        offer = f"{job.get('company')} {job.get('title')} {job.get('location')} {q.label}"
        if figures.added(out, draft, offer, q.description):
            return None
        return out if 40 <= len(out) <= 1500 else None

    # -- une question → un champ -------------------------------------------
    def field_for(self, q: Question, job: dict) -> dict:
        key, label, name = q.name, q.label, q.name.lower()
        if q.block in ("compliance", "demographic") or _RX_SENSITIVE.search(label):
            # Droit au travail / sponsoring : le pays que nomme la question, sinon celui du
            # poste (« in the country in which you are applying »).
            # Le nom de l'employeur n'est pas un pays (« Swiss Re » à Londres).
            asked = _without_employer(label, job)
            closed = q.type in _SELECT_TYPES and bool(q.options)
            country, split = self._country_for(asked, job, closed)
            settled = self._sensitive_answer(asked, country, closed)
            answer = settled.answer
            common = {"profile_key": prof.sensitive_key(asked, self.profile, country)}
            if settled.why:
                # Tirée des pays déclarés, ou retenue parce qu'elle les contredit : dit.
                common["advice"] = {"why": settled.why}
            if split:
                # Plusieurs pays, pas la même réponse pour tous : dit, sans la réponse.
                common["advice"] = {
                    "why": "Ce poste est dans plusieurs pays et ton profil ne donne pas la même "
                    "réponse pour tous : réponds pour celui que tu vises."
                }
            if q.type in _SELECT_TYPES and q.options:
                # FERMÉE : le défaut du profil local, s'il est une option du formulaire
                # (jamais forcé, jamais deviné) ; Ben le lit et le corrige dans la fiche.
                chosen = prof.sensitive_option(
                    q.options, answer, key=common["profile_key"], profile=self.profile
                )
                return _f(
                    key,
                    q,
                    "sensitive",
                    chosen or "",
                    "profile:(local)",
                    # Tirée des pays déclarés : une lecture, « à vérifier » dans le panneau.
                    "medium" if settled.derived and chosen is not None else "high",
                    "sensitive",
                    answered=chosen is not None,
                    **common,
                )
            note = SENSITIVE_WORK_NOTE if _RX_WORK_RIGHT.search(label) else SENSITIVE_NOTE
            # OUVERTE : seulement SI une réponse existe dans le profil local, jamais laquelle.
            # « Sans objet » (type de soutien quand le profil dit qu'aucun sponsoring n'est
            # requis dans ce pays) : drapeau optionnel — rien à régler, rien ne sera saisi.
            moot = answer is None and prof.sensitive_moot(asked, self.profile, country)
            return _f(
                key,
                q,
                "sensitive",
                note,
                "profile:(local)",
                "high",
                "optionnel" if moot and not q.required else "sensitive",
                answered=answer is not None,
                **common,
            )
        if q.type == "input_hidden":
            return _f(key, q, "hidden", "", "greenhouse", "high", None)
        if _RX_ATTESTATION.search(label) and q.type in _SELECT_TYPES:
            return _f(key, q, "attestation", "", "ben", "high", "attestation")
        flag = "a_remplir" if q.required else "optionnel"
        dossier = expects.wanted(label, q.description, q.section)
        if (
            dossier is not None
            and dossier.kind == expects.ACADEMIC
            and dossier.strong
            and q.type in ("input_text", "textarea", "input_file")
        ):
            # Programmes de recherche (26/10) : une lettre de recommandation, un statement of
            # purpose — une tâche de la personne, jamais rédigée ni remplie à sa place.
            return {**_to_her(key, q, expects.why(dossier)), "task": {"minutes": None}}
        drill = expects.exercise(label, q.description, q.section)
        if drill is not None and q.type in ("input_text", "textarea", "input_file"):
            # Test réel du 17/10 (point 40) : un exercice à FAIRE (« create a thread… paste the
            # shared URL ») est une tâche, avec la durée que la page annonce — jamais rempli.
            task = {"task": {"minutes": drill.minutes}, "employer_bound": True}
            return {**_to_her(key, q, expects.why_exercise(drill)), **task}
        if q.type == "input_file" and name not in ("resume", "cover_letter"):
            # Un champ de FICHIER ne reçoit jamais un texte du profil (constat du banc : le nom
            # de l'école écrit dans « upload your academic record… University Transcript »).
            if _RX["resume"].search(label):
                return self._file(key, q, "documents.cv_general")
            if _RX_TRANSCRIPT.search(label):
                # Série du 13/10, point 16 : le relevé se dépose comme le CV, s'il est au profil.
                return self._file(key, q, "documents.transcript")
            what = "ta lettre de motivation" if _RX["cover_letter"].search(label) else "ce document"
            why = f"Un document à joindre dans la page : {what}."
            return _f(key, q, "unknown", "", "(aucune source)", "low", flag, advice={"why": why})
        topic = research.asked(label)
        if topic is not None and (
            _RX["heard"].search(label)
            or (q.type in ("input_text", "textarea") and _RX_FOLLOWUP.search(label))
            or event_or_referral(_RX_WORKSHOP_PAPER.sub(" ", label))
        ):
            # Leurs règles d'abord : la provenance (« poster, career fair… » en exemples), la
            # précision d'une question d'avant, un événement de l'employeur (jamais supposé).
            topic = None
        shown = expects.wanted(label, q.description, q.section)
        if topic is not None and shown is not None and shown.strong and shown.kind == expects.VIDEO:
            topic = None  # une vidéo ne s'écrit pas : la règle des vidéos, plus bas, la lui laisse
        if topic is not None and not (
            topic == research.RESEARCH and self.bank.get(_bank_for(label, job.get("company")) or "")
        ):
            # Brief du 26/10 : publications, arXiv, recherche — sa liste `research`, sans modèle,
            # avant la banque et le rédacteur (un travail « en cours » ne s'invente pas). Un
            # projet que SA banque raconte (un bloc existe) garde ses mots à elle.
            return self._research(key, q, topic, wants_link=shown is not None and shown.strong)
        if (
            q.type == "multi_value_multi_select"
            and _RX_LANGUAGES_ASKED.search(label)
            and not _RX_CODING.search(label)
            and languages.is_language_list(q.options)
        ):
            # Série du 13/10, point 19 : « Language Skill(s) (Check all that apply) » — des
            # cases dont les options SONT des langues. C'est la liste qui le dit, pas le libellé.
            return self._languages(key, q)
        if (
            q.type in _SELECT_TYPES
            and _RX_ROLE_ASKED.search(label)
            and not _RX_ROLE_FACT.search(label)
        ):
            # Série du 13/10, point 22 : « only apply to one internship » — sa préférence de
            # rôle, si la liste sait la dire ; sinon la question suit son chemin habituel.
            preferred = self._role(key, q)
            if preferred is not None:
                return preferred
        asked = expects.wanted(label, q.description, q.section)
        video = asked is not None and asked.strong and asked.kind == expects.VIDEO
        if video and q.type in ("input_text", "textarea"):
            # Test réel du 13/10 (point 23) : les « Prompts » d'une carte « VIDEO PROMPTS… URL »
            # recevaient un texte rédigé. Une vidéo ne s'écrit pas : ni brouillon, ni fait du
            # profil, ni modèle — la question est à la personne.
            return {**_to_her(key, q, expects.why(asked)), "expects": expects.VIDEO}
        if q.type in ("input_text", "textarea") and _RX_FOLLOWUP.search(label):
            # Constat du banc : « If latest field of study is not listed, please specify »
            # recevait la discipline alors qu'elle venait d'être choisie dans la liste.
            why = "Une précision à donner seulement si la question d'avant l'appelle."
            return _f(key, q, "unknown", "", "(aucune source)", "low", flag, advice={"why": why})
        unknown = event_or_referral(label)
        if unknown:
            # Propre à CET employeur : ni la mémoire du compte, ni un modèle (`fill.judged`).
            return {**_to_her(key, q, unknown), "employer_bound": True}
        if q.type == "textarea" and _bank_for(label, job.get("company")):
            # Un texte libre qui a son bloc de réponse passe AVANT les faits courts du profil
            # (« describe your PhD program… area of study » n'est pas la majeure).
            return self._free_text(key, q, job)
        beyond = self._beyond_my_degree(label)
        if beyond:
            # Constat du banc : « postgraduate discipline(s) » recevait la discipline du bachelor.
            why = f"D'après ton profil, tu ne prépares pas ce diplôme ({beyond}) : à laisser vide."
            empty = [] if q.type == "multi_value_multi_select" else ""
            return _f(key, q, "unknown", empty, "(aucune source)", "low", flag, advice={"why": why})
        if _RX["full_name"].search(label) and q.type == "input_text":
            return self._full_name(key, q)
        if name in ("first_name",) or _RX["first_name"].search(label):
            return self._known(key, q, "identity.first_name")
        if name in ("last_name",) or _RX["last_name"].search(label):
            return self._known(key, q, "identity.last_name")
        if name == "preferred_name" or _RX["preferred_name"].search(label):
            first, source = prof.get(self.profile, "identity.first_name")
            if q.required and first is not None:
                # Le formulaire l'exige (constat du banc, 6 champs) : son prénom, dit comme tel.
                why = "Ton prénom, faute d'un prénom d'usage dans ton profil."
                return _f(
                    key, q, "known", str(first), source, "medium", "a_valider", advice={"why": why}
                )
            return _f(key, q, "known", "", "profile:identity.first_name", "high", None)
        if _RX["university_email"].search(label):
            return self._known(key, q, "identity.university_email")
        if name == "email" or _RX["email"].search(label):
            return self._known(key, q, "identity.email")
        if name == "phone" or _RX["phone"].search(label):
            return self._known(key, q, "identity.phone")
        if name == "resume" or (q.type == "input_file" and _RX["resume"].search(label)):
            return self._file(key, q, "documents.cv_general")
        if name == "cover_letter" or (q.type == "input_file" and _RX["cover_letter"].search(label)):
            return _f(
                key,
                q,
                "unknown",
                "",
                "profile:documents.cover_letter",
                "low",
                "a_remplir" if q.required else "optionnel",
            )
        if _RX["heard"].search(label):
            # Sa source habituelle, telle qu'elle l'a écrite — avant « LinkedIn », qu'un libellé
            # de provenance cite en exemple (son adresse LinkedIn n'est pas une provenance).
            return self._known(key, q, "application.heard_from")
        if (
            asks_relative_at_employer(label)
            and q.type in _SELECT_TYPES
            and _yes_no(q.options, True) is not None
        ):
            # Un proche chez l'employeur : sa réponse (oui / non), jamais un « non » par défaut.
            near, source = prof.get(self.profile, "application.relative_at_employer")
            chosen = _yes_no(q.options, prof.yes(near)) if near is not None else None
            return self._choice(key, q, chosen, source)
        if _RX["semester_end"].search(label):
            return self._day(key, q, "availability.semester_end")
        if _RX["semester_back"].search(label):
            return self._day(key, q, "availability.next_semester_start")
        if _RX["linkedin"].search(label):
            return self._known(key, q, "links.linkedin")
        if _RX["github"].search(label):
            return self._known(key, q, "links.github")
        if _RX["website"].search(label):
            return self._known(key, q, "links.website")
        if _RX["gpa"].search(label):
            # La moyenne, telle que le profil la donne, dans un champ libre. Une tranche ou
            # une échelle à choisir se décide avec l'autre question (apply/fill.py) : ici,
            # elle reste à remplir. Avant « college / university », qui y lirait l'école.
            if q.type in _SELECT_TYPES:
                flag = "a_remplir" if q.required else "optionnel"
                return _f(key, q, "unknown", "", "profile:education.gpa", "low", flag)
            return self._known(key, q, "education.gpa", confidence="medium")
        if q.type in _SELECT_TYPES and not _RX_HIGH_SCHOOL.search(label):
            # (« Are you currently pursuing a Masters Degree? » nomme un niveau : c'est une
            # question Oui / Non, elle a sa règle — `_degree`.)
            if _RX["degree_pursued"].search(label) and not _degree_levels(label):
                return self._degree_pursued(key, q)
            month = self._study_month(key, q)
            if month is not None:
                return month
            if _RX["graduation"].search(label) or _RX["full_time_year"].search(label):
                dated = self._graduation(key, q)
                if dated is not None:
                    return dated
            located = self._located(key, q, job)
            if located is not None:
                return located
        if (
            _RX["student"].search(label)
            and q.type in _SELECT_TYPES
            and _yes_no(q.options, True) is not None
        ):
            # (Une vraie question Oui / Non. Constat du banc : « If you are currently enrolled…,
            # what is your expected graduation date? » était prise pour elle.)
            # Une école dans le profil : elle y étudie. PAS d'école dans le profil ne dit pas
            # « non » (relecture du 13/10) : la question lui est posée.
            enrolled = prof.get(self.profile, "education.school")[0] is not None
            chosen = _yes_no(q.options, True) if enrolled else None
            if chosen is None:
                flag = "a_remplir" if q.required else "optionnel"
                return _f(key, q, "unknown", "", "profile:education.school", "low", flag)
            return _f(key, q, "choice", chosen, "profile:education.school", "high", None)
        if (
            q.type in _SELECT_TYPES
            and _degree_levels(label)
            and (_RX_PURSUING.search(label) or _RX_BY_DATE.search(label))
        ):
            return self._degree(key, q)
        if _RX["education_level"].search(label) and q.type in _SELECT_TYPES:
            degree = str(prof.get(self.profile, "education.degree")[0] or "")
            wanted = (
                "Undergraduate"
                if "bachelor" in degree.lower()
                else ("Master's" if "master" in degree.lower() else None)
            )
            chosen = _match_option(q.options, wanted)
            return _f(
                key,
                q,
                "choice",
                chosen or "",
                "profile:education.degree",
                "high" if chosen else "low",
                None if chosen else "a_remplir",
            )
        if re.search(r"high school|lycée|secondary school", label, re.I):
            # Ce que la question demande du lycée : l'année, le lieu, ou — à défaut — son nom.
            # (Constaté le 09/10 : l'année écrite, « sûre », là où le formulaire demande le nom.)
            if re.search(r"\byear\b|\bwhen\b|graduat|\bdate\b|année|quand", label, re.I):
                return self._known(key, q, "education.high_school_year")
            if re.search(r"\bwhere\b|\bcountry\b|located|\boù\b|\bpays\b", label, re.I):
                return self._known(key, q, "education.high_school_country")
            return self._known(key, q, "education.high_school")
        if re.search(r"secondary|minor", label, re.I) and _RX["major"].search(label):
            return _f(
                key,
                q,
                "unknown",
                "",
                "profile:education.field",
                "low",
                "a_remplir" if q.required else "optionnel",
            )
        if _RX["major"].search(label):
            return self._known(key, q, "education.field")
        if _RX["school"].search(label) and (
            q.type not in _SELECT_TYPES or _yes_no(q.options, True) is None
        ):
            # Une liste d'écoles de l'employeur (« Current School Name ») : son école par un
            # de ses noms déclarés, sinon à elle (point 33 du test réel, 17/10).
            return self._known(key, q, "education.school")
        if _RX["degree_start"].search(label):
            return self._study_date(key, q, "start")
        if _RX["full_time_year"].search(label) or _RX["grad_year"].search(label):
            # La question demande une DATE : le mois avec l'année, quand le profil le dit.
            return self._study_date(key, q, "graduation")
        if _RX["employer"].search(label):
            return self._known(key, q, "employment.current", confidence="medium")
        if _RX["languages"].search(label) and q.type in _SELECT_TYPES:
            spoken = [s for s in (self.profile.get("spoken_languages") or []) if prof.known(s)]
            chosen = [o for o in (_match_option(q.options, s) for s in spoken) if o]
            return _f(
                key,
                q,
                "choice",
                chosen,
                "profile:spoken_languages",
                "high" if chosen else "low",
                None if chosen else ("a_remplir" if q.required else "optionnel"),
            )
        if _RX["onsite"].search(label) and q.type in _SELECT_TYPES:
            onsite, source = prof.get(self.profile, "availability.onsite")
            chosen = _yes_no(q.options, prof.yes(onsite)) if onsite is not None else None
            return self._choice(key, q, chosen, source)
        if _RX["us_state"].search(label) and q.type in _SELECT_TYPES:
            # Qui n'habite pas aux États-Unis choisit l'option prévue pour ça, si elle est unique.
            country, source = prof.get(self.profile, "identity.country")
            away = [o for o in q.options if _RX_NOT_RESIDENT.search(o)]
            abroad = country is not None and prof.country_code(str(country)) not in (None, "US")
            return self._choice(key, q, away[0] if abroad and len(away) == 1 else None, source)
        if _RX["residence"].search(label) and q.type in _SELECT_TYPES:
            country, source = prof.get(self.profile, "identity.country")
            code = prof.country_code(str(country)) if country is not None else None
            names = prof.COUNTRY_NAMES.get(code or "", ())
            return self._choice(key, q, prof.best_option(q.options, list(names)), source)
        if _RX["start_date"].search(label):
            return self._known(key, q, "availability.earliest_start", confidence="medium")
        if _RX["relocation"].search(label):
            return self._known(key, q, "availability.relocation")
        if _RX["city"].search(label):
            return self._known(key, q, "identity.city")
        if _RX["country"].search(label):
            return self._known(key, q, "identity.country")
        if q.type == "textarea":
            return self._free_text(key, q, job)
        if _RX_FREE_TEXT.search(label) and q.type == "input_text":
            # Complément court (« Additional information (for source) ») : pas un texte libre.
            return _f(
                key,
                q,
                "unknown",
                "",
                "(aucune source)",
                "low",
                "a_remplir" if q.required else "optionnel",
            )
        return _f(
            key,
            q,
            "unknown",
            "",
            "(aucune source)",
            "low",
            "a_remplir" if q.required else "optionnel",
        )

    # -- dossier complet ----------------------------------------------------
    def build(
        self,
        schema: dict,
        *,
        token: str,
        job_id: str,
        eligibility: dict | None = None,
        previous: dict | None = None,
    ) -> dict:
        job = job_summary(schema) | {
            "provider": "greenhouse",
            "board": token,
            "gh_id": str(job_id),
            "apply_urls": apply_urls(token, str(job_id)),
        }
        return self.build_from(job, questions(schema), eligibility=eligibility, previous=previous)

    def build_from(
        self,
        job: dict,
        qs: list[Question],
        *,
        eligibility: dict | None = None,
        previous: dict | None = None,
    ) -> dict:
        """Dossier à partir de questions, d'où qu'elles viennent (API d'un ATS, relevé d'une
        page par le copilote). Un brouillon de texte libre déjà dans le dossier précédent
        est repris tel quel (`_carry`) : le modèle n'est pas rappelé pour cette question."""
        drafted = {
            str(o.get("key"))
            for o in (previous or {}).get("fields") or []
            if o.get("kind") == "free_text" and o.get("value")
        }
        llm, fields = self.llm, []
        try:
            for q in qs:
                self.llm = None if q.name in drafted else llm
                fields.append(self.field_for(q, job))
        finally:
            self.llm = llm
        unplaced: list[dict] = []
        same_form = previous and (previous.get("job") or {}).get("gh_id") == job["gh_id"]
        # Le dernier relevé de LA page de ce formulaire (requis, types, questions réels)
        # vaut mieux que l'API : rejoué avant de reporter les réponses de Ben.
        page = (previous or {}).get("page") if same_form else None
        if page:
            fields, _ = apply_survey(fields, page, self.profile)
        if previous:
            fields, unplaced = keep_ben_values(fields, previous)
        empty = [
            f["key"]
            for f in fields
            if f["kind"] == "unknown" or (f["kind"] == "free_text" and not f["value"])
        ]
        eligibility = dict(eligibility or {"verdict": None, "reasons": [], "forced": False})
        gates = [f["label"] for f in fields if f.get("degree_gate")]
        if gates:
            # Dit par le FORMULAIRE lui-même, sans modèle : il exige un diplôme au-dessus de
            # celui que prépare le profil. Le dossier reste à valider par Ben, averti.
            short = gates[0] if len(gates[0]) <= 110 else gates[0][:107].rstrip() + "…"
            notice = f"{RESERVED_NOTICE} — le formulaire demande : « {short} »"
            eligibility["reasons"] = [notice, *(eligibility.get("reasons") or [])]
        dossier = {
            "version": DOSSIER_VERSION,
            "job": job,
            "eligibility": eligibility,
            "fields": fields,
            "empty": empty,
            "profile_missing": [
                p for p in prof.missing_fields(self.profile) if not p.startswith("eeo")
            ],
            "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
            "profile_fingerprint": prof.fingerprint(self.profile),
        }
        if unplaced:
            dossier["unplaced"] = unplaced
        if page:
            dossier["page"] = page
        runner = (previous or {}).get("runner")
        if runner and same_form and set(runner.get("fields") or {}) <= {f["key"] for f in fields}:
            # Le dernier essai à blanc reste lisible (options relevées sur la page) : l'app
            # n'en tient compte que tant que la valeur essayée n'a pas changé. Un essai fait
            # sur un AUTRE formulaire (autre annonce, questions inconnues ici) ne dit rien
            # de celui-ci : il reste dans la copie du dossier d'avant, pas dans ce dossier.
            dossier["runner"] = runner
        dossier["hash"] = dossier_hash(dossier)
        return dossier


def is_closed_sensitive(f: dict) -> bool:
    """Question sensible FERMÉE (Oui / Non, liste) : sa réponse vit dans le dossier et Ben
    la corrige dans la fiche. Ouverte (texte libre) : jamais en base."""
    return (
        f.get("kind") == "sensitive" and f.get("type") in _SELECT_TYPES and bool(f.get("options"))
    )


def hand_written(f: dict) -> bool:
    """Une réponse écrite À LA MAIN sans la marque ``edited`` : le planificateur ne remplit
    jamais un champ qu'il classe « unknown » ; s'il porte une valeur, quelqu'un l'y a mise
    (écriture directe en base, hors de la fiche — vu le 05/10 sur 9 dossiers Pinterest)."""
    return f.get("kind") == "unknown" and f.get("value") not in ("", None, [])


def ben_owned(f: dict) -> bool:
    """Ce champ porte-t-il quelque chose qui vient de Ben : une valeur saisie ou corrigée
    (``edited``, même vidée exprès), une réponse écrite à la main, ou une case d'attestation
    cochée ?"""
    if f.get("kind") == "hidden":
        return False
    return (
        bool(f.get("edited"))
        or hand_written(f)
        or (f.get("kind") == "attestation" and f.get("value") is True)
    )


def _carry(f: dict, old: dict) -> tuple[dict, bool]:
    """Le champ replanifié `f` avec ce que Ben avait mis dans `old` ; (champ, repris ?)."""
    kind = f["kind"]
    if kind in ("hidden", "file"):
        return f, False
    stamp = {"edited_at": old["edited_at"]} if old.get("edited_at") else {}
    if kind == "sensitive":
        # La réponse donnée dans l'app passe avant le profil local (même vidée exprès).
        if is_closed_sensitive(f) and old.get("kind") == "sensitive" and old.get("edited"):
            # Une option — ou, sur une question à choix multiple, la LISTE de ses options
            # (constat du 13/10 : sa liste était effacée, la page gardait la réponse du profil).
            value = old.get("value")
            many = f["type"] == "multi_value_multi_select"
            if many and isinstance(value, list):
                value = [v for v in value if isinstance(v, str)]
            elif not isinstance(value, str):
                value = [] if many else ""
            return {**f, "value": value, "answered": bool(value), "edited": True, **stamp}, True
        return f, False
    if old.get("kind") == "sensitive":
        return f, False
    if kind == "attestation":
        if old.get("kind") == "attestation" and old.get("value") is True:
            return {**f, "value": True, **({"edited": True} if old.get("edited") else {})}, True
        return f, False
    if old.get("kind") == "attestation":
        return f, False
    many = f["type"] == "multi_value_multi_select"
    if (old.get("edited") or hand_written(old)) and isinstance(old.get("value"), list) == many:
        kept = "choice" if f["type"] in _SELECT_TYPES else ("known" if kind == "unknown" else kind)
        mine = {"value": old.get("value"), "kind": kept, "flag": None, "edited": True}
        # Sa réponse, qu'elle a demandé de retenir (copilote) : la marque la suit.
        if old.get("retained_at"):
            mine["retained_at"] = old["retained_at"]
        return {**f, **mine, **stamp}, True
    if kind == "free_text" and old.get("kind") == "free_text" and old.get("value"):
        # Le brouillon déjà relu (adapté ou non) ne dépend pas du profil : on le garde.
        if f.get("value"):
            return {**f, "value": old.get("value")}, False
        # Replanifié vide (passe sans modèle) : le brouillon garde ce qu'il dit de lui — d'où il
        # vient, quoi relire —, jamais « écris-la ici » sur un texte déjà là.
        said = ("source", "sources", "confidence", "flag", "advice")
        carried = {**{k: v for k, v in f.items() if k not in said}, "value": old.get("value")}
        return {**carried, **{k: old[k] for k in said if k in old}}, False
    return f, False


def keep_ben_values(fields: list[dict], previous: dict) -> tuple[list[dict], list[dict]]:
    """Replanification SANS PERTE : (champs, réponses de Ben sans question).

    Une valeur saisie ou corrigée par Ben (``edited``) et ses cases d'attestation ne sont
    JAMAIS écrasées par le profil, la banque de réponses ou du vide. Chaque réponse retrouve
    sa question par sa clé ; si le formulaire a changé (questions recréées, autre annonce),
    par son libellé — seulement s'il désigne une seule question de part et d'autre, jamais
    deviné. Une réponse dont la question n'existe plus reste dans le dossier (``unplaced``)
    et reprend sa place si la question revient."""
    pool = [*(previous.get("fields") or []), *(previous.get("unplaced") or [])]
    by_key: dict[str, dict] = {}
    by_label: dict[str, list[dict]] = {}
    for old in pool:
        by_key.setdefault(str(old.get("key")), old)
        by_label.setdefault(prof.normalize(old.get("label") or ""), []).append(old)
    new_keys = {f["key"] for f in fields}
    labels = [prof.normalize(f["label"]) for f in fields]
    claimed: set[int] = set()
    out: list[dict] = []
    for f, label in zip(fields, labels, strict=True):
        old = by_key.get(f["key"])
        if old is None and label and labels.count(label) == 1:
            same = [o for o in by_label.get(label, []) if str(o.get("key")) not in new_keys]
            old = same[0] if len(same) == 1 else None
        if old is not None:
            f, taken = _carry(f, old)
            if taken:
                claimed.add(id(old))
        out.append(f)
    unplaced = [
        {k: v for k, v in old.items() if k != "options"}
        for old in pool
        if ben_owned(old) and id(old) not in claimed
    ]
    return out, unplaced


# --------------------------------------------------------------------------- #
# Relevé de la page (essai à blanc) → dossier
# --------------------------------------------------------------------------- #
# Type de question du dossier pour chaque nature de champ relevée sur la page.
PAGE_TYPES = {
    "list": "multi_value_single_select",
    "multi": "multi_value_multi_select",
    "textarea": "textarea",
    "text": "input_text",
}


def page_survey(survey: dict, *, gh_id: str, url: str | None) -> dict:
    """Ce que l'on GARDE du relevé de la page dans le dossier (`dossier.page`) : la
    structure de chaque champ (requis réel, nature, options, libellé), jamais les valeurs
    relevées — une réponse sensible n'y laisse aucune trace. Une liste plus longue que
    MAX_OPTIONS (les 2 961 écoles de Jane Street) est marquée tronquée."""

    def shape(d: dict) -> dict:
        out = {k: d.get(k) for k in ("name", "kind", "required", "visible", "label")}
        out["options"] = list(d.get("options") or [])[:MAX_OPTIONS]
        if len(d.get("options") or []) > MAX_OPTIONS:
            out["truncated"] = True
        return out

    return {
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
        "gh_id": str(gh_id),
        "url": url,
        "fields": {k: (shape(d) if d else None) for k, d in (survey.get("fields") or {}).items()},
        "extra": [{**shape(c), "key": c["key"]} for c in survey.get("extra") or []],
    }


def merge_surveys(old: dict | None, new: dict) -> dict:
    """Le nouveau relevé, sans oublier ce que le précédent avait constaté ABSENT de la page.

    Un essai relève les champs du dossier tel qu'il est : une fois une question retirée
    (absente de la page), le relevé suivant ne la voit plus du tout. Or la re-préparation
    repart de l'API, qui la propose toujours : sans cette mémoire elle reviendrait dans le
    dossier. Même formulaire seulement ; une question redevenue visible l'emporte."""
    if not old or old.get("gh_id") != new.get("gh_id"):
        return new
    seen = new.get("fields") or {}
    gone = {k: None for k, v in (old.get("fields") or {}).items() if v is None and k not in seen}
    return {**new, "fields": {**gone, **seen}} if gone else new


def _page_field(key: str, d: dict) -> dict:
    """Question que seule la page pose (« Month » de Jane Street) : à remplir par Ben."""
    if d.get("kind") == "checkbox":
        # Case requise de la page (consentement) : une attestation, jamais cochée pour Ben.
        return {
            "key": key,
            "label": d.get("label") or d.get("name") or key,
            "field_name": d.get("name") or "",
            "type": "checkbox",
            "required": True,
            "kind": "attestation",
            "value": "",
            "source": "page",
            "confidence": "high",
            "flag": "attestation",
            "role": d.get("name") or "",
        }
    ptype = PAGE_TYPES.get(d.get("kind") or "", "input_text")
    out = {
        "key": key,
        "label": d.get("label") or d.get("name") or key,
        "field_name": d.get("name") or "",
        "type": ptype,
        "required": True,
        "kind": "unknown",
        "value": [] if ptype == "multi_value_multi_select" else "",
        "source": "page",
        "confidence": "low",
        "flag": "a_remplir",
        "role": d.get("name") or "",
    }
    if d.get("options"):
        out["options"] = list(d["options"])
    return out


def _corrected(f: dict, d: dict, profile: dict) -> dict:
    """Le champ `f` aligné sur la page : requis (jamais rétrogradé : la page peut cacher
    une question conditionnelle), type et options réels. La valeur de BEN (``edited``)
    n'est jamais touchée, même si ce n'est pas une option (l'essai le signale) ; une valeur
    du profil qui n'est pas une option est retirée (``wanted``) et le champ passe à remplir."""
    f = dict(f)
    if d.get("required") and d.get("visible"):
        f["required"] = True
    ptype = PAGE_TYPES.get(d.get("kind") or "")
    fixed = f.get("kind") in ("attestation", "file", "hidden") or f.get("type") == "input_file"
    if ptype and not fixed and not d.get("truncated"):
        f["type"] = ptype
        if d.get("options"):
            f["options"] = list(d["options"])
        elif ptype not in _SELECT_TYPES:
            f.pop(
                "options", None
            )  # une liste dont la page ne montre pas les options garde les siennes
        value = f.get("value")
        many = ptype == "multi_value_multi_select"
        if (
            ptype in _SELECT_TYPES
            and d.get("options")
            and f.get("kind") not in ("sensitive", "free_text")
            and not f.get("edited")
            and not hand_written(f)
            and value not in ("", None, [])
        ):
            wanted = value if isinstance(value, list) else [value]
            role = f.get("role") or ""
            aliases = prof.aliases_for(role, profile)
            exact = role in _EXACT_ROLES
            hits = [_match_option(d["options"], str(v), aliases, exact=exact) for v in wanted]
            if all(hits) and (many or len(hits) == 1):
                f.update(value=hits if many else hits[0], kind="choice")
            else:
                f.update(value=[] if many else "", kind="unknown", wanted=value)
    if f.get("kind") in ("unknown", "known", "choice", "free_text"):
        if f.get("value") in ("", None, []):
            f["flag"] = "a_remplir" if f.get("required") else "optionnel"
        elif f.get("flag") in ("a_remplir", "optionnel"):
            f["flag"] = None
    f["role"] = field_role(f)
    return f


def apply_survey(fields: list[dict], page: dict | None, profile: dict) -> tuple[list, list]:
    """Corrige les champs d'un dossier avec le relevé de SA page : (champs, réponses de Ben
    sans question).

    Le planificateur part des métadonnées de l'API Greenhouse ; un formulaire personnalisé
    (Jane Street) n'en suit pas toujours les requis, les types ni les questions. Chaque
    champ trouvé sur la page prend son requis, son type et ses options réels ; un champ
    facultatif ABSENT de la page quitte le dossier (une réponse de Ben y reste, dans
    ``unplaced``) ; un requis de la page qu'aucune question ne vise est ajouté (clé
    ``page:<nom>``). Rejoué à chaque re-préparation, avant le report des réponses de Ben."""
    if not page:
        return fields, []
    seen = page.get("fields") or {}
    out: list[dict] = []
    removed: list[dict] = []
    for f in fields:
        if f["key"] not in seen or f.get("kind") == "hidden":
            out.append(f)
        elif seen[f["key"]] is None:
            (out if f.get("required") else removed).append(f)
        else:
            out.append(_corrected(f, seen[f["key"]], profile))
    keys = {f["key"] for f in out}
    added = [(c["key"], c) for c in page.get("extra") or []]
    added += [(k, d) for k, d in seen.items() if k.startswith("page:") and d]
    for key, d in added:
        if key in keys:
            continue
        keys.add(key)
        new = _page_field(key, d)
        # À côté de sa question sœur (« … — Month » avant « … — Year »), sinon à la fin.
        group = new["label"].split(" — ")[0]
        sister = next(
            (
                i
                for i, f in enumerate(out)
                if (seen.get(f["key"]) or {}).get("label", "").split(" — ")[0] == group
                and " — " in new["label"]
            ),
            len(out),
        )
        out.insert(sister, new)
    unplaced = [{k: v for k, v in f.items() if k != "options"} for f in removed if ben_owned(f)]
    return out, unplaced


def dossier_hash(dossier: dict) -> str:
    """Empreinte des valeurs validées, HORS sensibles (elle finit dans les journaux) :
    l'exécuteur la revérifie avant d'envoyer. Une réponse sensible qui change renvoie le
    dossier à la validation par un autre chemin (apply_plan.replan_payload, l'app)."""
    payload = sorted(
        (f["key"], f["value"] if not isinstance(f["value"], list) else list(f["value"]))
        for f in dossier.get("fields", [])
        if f.get("kind") not in ("sensitive", "hidden")
    )
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def status_for(dossier: dict) -> str:
    """drafted = il manque un champ REQUIS ; ready = tout le requis est rempli (validation
    de Ben à venir)."""
    for f in dossier.get("fields", []):
        fillable = f.get("kind") in ("unknown", "free_text", "known", "choice") or (
            is_closed_sensitive(f)
        )
        if f.get("required") and fillable and f.get("value") in ("", None, []):
            return "drafted"
    return "ready"
