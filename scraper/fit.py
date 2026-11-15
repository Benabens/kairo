"""Éligibilité et écarts de compétences — déterministe, sans LLM, testé.

Confronte les exigences extraites d'une annonce (`requirements.py`, chaque
exigence dure citée mot pour mot) au profil réel (`me.yaml`). Deux sorties
QUI NE SE MÉLANGENT JAMAIS :

- **Éligibilité** — `fit_verdict` + `fit_gaps` : uniquement l'administratif
  et le calendaire, ce qu'aucun effort d'ici la deadline ne change : niveau
  de diplôme exigé au-dessus du sien, inscription universitaire impossible,
  temps plein pendant un semestre / fenêtre de début hors des étés.
  Verdict `ok`, `a_risque` (négociable, cité) ou `hors_cible` (non négociable).
- **Écarts de compétences** — `skill_gaps` : langages, domaines, outils,
  langues parlées, documents. Purement informatif : statut acquis / partiel /
  manquant avec la citation de l'annonce. Ne déclasse rien, ne masque rien —
  c'est la liste de ce qu'il y a à aller apprendre (et à mettre sur le CV).

Rien ici ne lit ni n'écrit `score` : le score mesure l'intérêt de l'offre.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass
from datetime import date
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent
ME_PATH = ROOT / "me.yaml"

LEVELS = {"highschool": 0, "bsc": 1, "bsc_final": 2, "msc": 3, "phd": 4}
LEVEL_LABEL = {
    "highschool": "lycée",
    "bsc": "bachelor",
    "bsc_final": "dernière année de bachelor",
    "msc": "master",
    "phd": "doctorat",
}
# Verdict d'éligibilité à TROIS niveaux (27/09/2026, décision de Ben) — purement informatif :
#   ok         : rien à signaler ;
#   a_risque   : négociable — « MSc or equivalent », qualifications « preferred », début un peu
#                tôt, durée ou calendrier discutable, droit au travail / visa (jamais bloquant).
#                Il postule quand même, la raison est citée ;
#   hors_cible : le non négociable seulement — doctorat exigé, programme réservé aux inscrits
#                d'une université d'un autre pays, dates objectivement impossibles.
OK, A_RISQUE, HORS_CIBLE = "ok", "a_risque", "hors_cible"
BLOQUANT = HORS_CIBLE  # alias de compatibilité (requirements.py) — « bloquant » = hors cible
VERDICT_LABEL = {OK: "ok", A_RISQUE: "à risque", HORS_CIBLE: "hors cible"}
# Formules qui rendent une exigence négociable : au pire « à risque ».
NEGOTIABLE_RE = re.compile(
    r"or equivalent|ou équivalent|equivalent experience|equivalent practical|preferred|preferably|"
    r"ideally|nice to have|a plus|desirable|souhait|de préférence|idéalement",
    re.I,
)
# Un début avant la disponibilité est « un peu tôt » (négociable) ; seule une fenêtre déjà
# PASSÉE est objectivement impossible.
# Garde-fous de citation (le LLM confond « located in Canada for the duration »
# avec un pays de diplôme ou un droit au travail) : la citation d'un pays de
# diplôme doit parler d'études, celle d'un droit au travail sans sponsoring de
# un REFUS explicite de sponsoring. Exiger que la personne obtienne une autorisation
# avant l'embauche ne dit pas qui la sponsorise et ne suffit donc pas.
DEGREE_QUOTE_RE = re.compile(
    r"degree|program|programme|enrol|student|universit|school|college|studies|étud|inscri|"
    r"bachelor|master|phd|diplôm|diploma",
    re.I,
)
NO_SPONSOR_QUOTE_RE = re.compile(
    r"(?:without|no|not (?:provide|offer|support)|won't|will not|cannot|can't|unable to)\s+"
    r"(?:\w+\s+){0,4}(?:sponsor|sponsorship)|"
    r"(?:do\s+not|don't)\s+sponsor|"
    r"(?:sponsor|sponsorship)\s+(?:is\s+)?(?:not|unavailable|unsupported)|"
    r"(?:must|need to|required to)\s+(?:already\s+)?(?:be|have)\s+(?:currently\s+)?"
    r"(?:(?:authori[sz]ed|eligible|the right)\s+to\s+work|"
    r"work\s+authori[sz]ation|authori[sz]ation\s+to\s+work)",
    re.I,
)


def degree_country_cited(quote: str) -> bool:
    return bool(DEGREE_QUOTE_RE.search(quote or ""))


def no_sponsorship_cited(quote: str) -> bool:
    return bool(NO_SPONSOR_QUOTE_RE.search(quote or ""))


COUNTRY_LABEL = {
    "US": "États-Unis",
    "CA": "Canada",
    "GB": "Royaume-Uni",
    "UK": "Royaume-Uni",
    "CH": "Suisse",
    "FR": "France",
    "DE": "Allemagne",
    "NL": "Pays-Bas",
    "IE": "Irlande",
    "SG": "Singapour",
    "JP": "Japon",
    "AU": "Australie",
    "IL": "Israël",
}
# Union européenne + EEE : droit au travail d'un citoyen français sans sponsoring.
EU_EEA = {
    "AT",
    "BE",
    "BG",
    "HR",
    "CY",
    "CZ",
    "DK",
    "EE",
    "FI",
    "FR",
    "DE",
    "GR",
    "HU",
    "IE",
    "IT",
    "LV",
    "LT",
    "LU",
    "MT",
    "NL",
    "PL",
    "PT",
    "RO",
    "SK",
    "SI",
    "ES",
    "SE",
    "IS",
    "LI",
    "NO",
}
COUNTRY_LABEL_IN = {
    "US": "aux États-Unis",
    "CA": "au Canada",
    "GB": "au Royaume-Uni",
    "CH": "en Suisse (EPFL)",
    "FR": "en France",
    "DE": "en Allemagne",
}
ACQUIS, PARTIEL, MANQUANT = "acquis", "partiel", "manquant"
# Domaines académiques seulement : le cours arrive (automne 2026) ou est au plan (BA5/BA6).
EN_COURS, AU_PROGRAMME = "en_cours", "au_programme"
_STATUS_RANK = {MANQUANT: 0, PARTIEL: 1, AU_PROGRAMME: 2, EN_COURS: 3, ACQUIS: 4}

_SPOKEN = {
    "english": "anglais",
    "anglais": "anglais",
    "french": "français",
    "français": "français",
    "francais": "français",
    "hebrew": "hébreu",
    "hébreu": "hébreu",
    "hebreu": "hébreu",
    "spanish": "espagnol",
    "espagnol": "espagnol",
    "dutch": "néerlandais",
    "nederlands": "néerlandais",
    "néerlandais": "néerlandais",
    "german": "allemand",
    "deutsch": "allemand",
    "allemand": "allemand",
    "italian": "italien",
    "italiano": "italien",
    "italien": "italien",
    "mandarin": "mandarin",
    "chinese": "mandarin",
    "chinois": "mandarin",
    "japanese": "japonais",
    "japonais": "japonais",
    "portuguese": "portugais",
    "portugais": "portugais",
    "arabic": "arabe",
    "arabe": "arabe",
}
_LEVEL_ACQUIS = re.compile(r"natif|native|courant|fluent|bilingu|c1|c2|professional|full", re.I)
_LEVEL_PARTIEL = re.compile(
    r"notion|basic|débutant|beginner|a1|a2|b1|intermédiaire|intermediate", re.I
)
_SOFT_RE = re.compile(
    r"\bplus\b|nice|beneficial|advantage|prefer|souhait|atout|bonus|appreciated", re.I
)
_DOC_KINDS: list[tuple[str, re.Pattern[str]]] = [
    ("transcript", re.compile(r"transcript|grade|relev|bulletin|notes|academic record", re.I)),
    ("cv", re.compile(r"\bcv\b|resume|résumé|curriculum", re.I)),
    ("cover_letter", re.compile(r"cover letter|motivation|lettre", re.I)),
]
_SPLIT_RE = re.compile(r"\s*(?:/|,|&|\bor\b|\band\b|\bou\b|\bet\b)\s*")


@dataclass(slots=True)
class Gap:
    """Une exigence confrontée au profil — toujours avec la phrase de l'annonce."""

    categorie: str
    exigence: str
    statut: str
    citation: str = ""
    dur: bool = True
    # `niveau` fait foi (ok | a_risque | hors_cible). `bloquant` / `preavis` en sont
    # dérivés pour les lecteurs historiques (hors cible / à risque).
    bloquant: bool = False
    note: str = ""
    preavis: bool = False
    niveau: str = OK

    def __post_init__(self) -> None:
        if self.niveau == OK and (self.bloquant or self.preavis):
            self.niveau = HORS_CIBLE if self.bloquant else A_RISQUE
        self.bloquant = self.niveau == HORS_CIBLE
        self.preavis = self.niveau == A_RISQUE

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(slots=True)
class Fit:
    verdict: str
    fit_gaps: list[Gap]
    skill_gaps: list[Gap]

    def to_columns(self) -> dict:
        """Colonnes `opportunity` à écrire — jamais `score`."""
        return {
            "fit_verdict": self.verdict,
            "fit_gaps": [g.to_dict() for g in self.fit_gaps],
            "skill_gaps": [g.to_dict() for g in self.skill_gaps],
        }


def load_me(path: Path = ME_PATH) -> dict:
    with path.open(encoding="utf-8") as fh:
        return yaml.safe_load(fh) or {}


# Nom d'une langue dans une annonce (anglais, français, quelques noms d'origine) → son code
# ISO 639-1. Toutes les langues que l'app propose (`app/scripts/gen-places.mjs`) : le profil
# d'un compte les déclare par code, une exigence les nomme.
_LANGUAGE_NAMES: dict[str, tuple[str, ...]] = {
    "ar": ("arabic", "arabe"),
    "bg": ("bulgarian", "bulgare"),
    "bn": ("bengali", "bangla"),
    "ca": ("catalan",),
    "cs": ("czech", "tchèque", "tcheque"),
    "da": ("danish", "danois", "dansk"),
    "de": ("german", "allemand", "deutsch"),
    "el": ("greek", "grec"),
    "en": ("english", "anglais"),
    "es": ("spanish", "espagnol", "español", "castellano"),
    "et": ("estonian", "estonien"),
    "fa": ("persian", "farsi", "persan"),
    "fi": ("finnish", "finnois", "suomi"),
    "fr": ("french", "français", "francais"),
    "he": ("hebrew", "hébreu", "hebreu"),
    "hi": ("hindi",),
    "hr": ("croatian", "croate"),
    "hu": ("hungarian", "hongrois"),
    "id": ("indonesian", "indonésien", "indonesien"),
    "it": ("italian", "italien", "italiano"),
    "ja": ("japanese", "japonais"),
    "ko": ("korean", "coréen", "coreen"),
    "lt": ("lithuanian", "lituanien"),
    "lv": ("latvian", "letton"),
    "ms": ("malay", "malais"),
    "nl": ("dutch", "néerlandais", "neerlandais", "nederlands", "flemish"),
    "no": ("norwegian", "norvégien", "norvegien", "norsk"),
    "pl": ("polish", "polonais", "polski"),
    "pt": ("portuguese", "portugais", "português"),
    "ro": ("romanian", "roumain"),
    "ru": ("russian", "russe"),
    "sk": ("slovak", "slovaque"),
    "sl": ("slovenian", "slovene", "slovène"),
    "sr": ("serbian", "serbe"),
    "sv": ("swedish", "suédois", "suedois", "svenska"),
    "th": ("thai", "thaï"),
    "tr": ("turkish", "turc"),
    "uk": ("ukrainian", "ukrainien"),
    "ur": ("urdu", "ourdou"),
    "vi": ("vietnamese", "vietnamien"),
    "zh": ("chinese", "chinois", "mandarin", "cantonese", "cantonais"),
}
LANGUAGE_CODES: dict[str, str] = {
    name: code for code, names in _LANGUAGE_NAMES.items() for name in names
}


def me_from_profile(row: dict | None) -> dict:
    """Profil d'éligibilité d'UN COMPTE, d'après ce qu'il a déclaré dans l'app (sa ligne
    `profile`) — le fichier `me.yaml` est celui du propriétaire, jamais celui d'un autre.

    Ce que le compte n'a pas déclaré est INCONNU, jamais supposé : sans niveau d'études la
    règle du niveau ne joue pas, sans durée maximale aucune durée n'est trop longue, et ses
    compétences, ses documents, son pays d'inscription, son inscription à l'université et sa
    disponibilité à temps partiel — que l'app ne demande pas — ne sont jugés contre rien."""
    row = row or {}
    return {
        "declared_in_app": True,
        "identity": {
            "study_level": row.get("study_level") or None,
            "school": row.get("school") or None,
            "enrollment_country": row.get("school_country") or None,
            "citizenships": row.get("citizenships") or [],
            "study_year": row.get("study_year"),
            "graduation_year": row.get("graduation_year"),
        },
        "availability": {
            "earliest_start": row.get("earliest_start") or None,
            "max_full_time_months": row.get("max_full_time_months") or None,
        },
        "work_rights": [str(c) for c in row.get("work_countries") or []],
        "spoken_codes": [str(c).lower() for c in row.get("languages") or []],
    }


# --------------------------------------------------------------------------- #
# Profil
# --------------------------------------------------------------------------- #
def _norm(s: str) -> str:
    s = (s or "").replace("’", "'").lower().strip()
    s = re.sub(r"\s+", " ", s)
    return s.strip(" .;:")


def _ym(raw: object) -> tuple[int, int] | None:
    m = re.fullmatch(r"\s*(20\d\d)-(0[1-9]|1[0-2])\s*", str(raw or ""))
    return (int(m.group(1)), int(m.group(2))) if m else None


def parse_window(raw: object) -> tuple[tuple[int, int], tuple[int, int]] | None:
    """« 2026-10..2026-11 » ou « 2026-10 » → ((2026, 10), (2026, 11)). Sinon None."""
    if raw in (None, ""):
        return None
    parts = str(raw).split("..")
    lo = _ym(parts[0])
    hi = _ym(parts[1]) if len(parts) > 1 else lo
    if lo is None or hi is None or hi < lo:
        return None
    return lo, hi


def _fmt_window(w: tuple[tuple[int, int], tuple[int, int]]) -> str:
    (y1, m1), (y2, m2) = w
    a = f"{y1}-{m1:02d}"
    return a if (y1, m1) == (y2, m2) else f"{a} → {y2}-{m2:02d}"


def _overlaps(a: tuple, b: tuple) -> bool:
    return a[0] <= b[1] and b[0] <= a[1]


class Profile:
    """Vue typée de me.yaml (tolérante : une clé absente = valeur neutre), ou du profil qu'un
    compte a déclaré dans l'app (`me_from_profile`) : là, une valeur absente est INCONNUE."""

    def __init__(self, me: dict) -> None:
        ident = me.get("identity") or {}
        avail = me.get("availability") or {}
        skills = me.get("skills") or {}
        # Profil déclaré dans l'app : rien de ce qui manque n'est supposé, et les notes ne
        # parlent ni d'un fichier ni du calendrier d'un autre.
        self.declared: bool = bool(me.get("declared_in_app"))
        self.level: str = str(ident.get("study_level") or ("" if self.declared else "bsc"))
        self.level_now: str = str(ident.get("level_now") or "")
        self.final_year_from = _ym(ident.get("final_year_from"))
        # None = inconnu (profil de l'app, qui ne le demande pas) : la règle ne juge rien.
        self.enrolled: bool | None = (
            None if self.declared else bool(ident.get("enrolled", True))
        )
        # Pays d'inscription (ISO-2) : une annonce qui exige d'être inscrit dans un
        # programme d'un AUTRE pays est un blocage administratif.
        self.enrollment_country: str = str(ident.get("enrollment_country") or "").strip().upper()
        # Pays où le droit au travail est acquis sans sponsoring (ISO-2). Vide =
        # tout « droit au travail exigé sans sponsoring » bloque.
        self.work_rights: set[str] = {
            str(c).strip().upper() for c in (me.get("work_rights") or []) if str(c).strip()
        }
        self.max_full_time_months: float = float(
            avail.get("max_full_time_months") or (float("inf") if self.declared else 6)
        )
        self.part_time: bool | None = (
            None if self.declared else bool(avail.get("part_time", True))
        )
        # Langues déclarées dans l'app, par code ; `spoken` (me.yaml) les nomme avec un niveau.
        self.spoken_codes: set[str] = {str(c) for c in me.get("spoken_codes") or []}
        self.earliest_start = _ym(avail.get("earliest_start"))
        self.commitments: list[tuple[tuple, tuple, str]] = []
        for b in avail.get("commitments") or avail.get("busy") or []:
            w = parse_window(f"{b.get('from')}..{b.get('to')}")
            if w:
                self.commitments.append((w[0], w[1], str(b.get("what") or "")))
        # Domaines académiques : (statut, libellé du cours, note) par formulation.
        self.academics: dict[str, tuple[str, str, str]] = {}
        acad = me.get("academics") or {}
        for statut, key in (
            (ACQUIS, "acquired"),
            (EN_COURS, "in_progress"),
            (AU_PROGRAMME, "upcoming"),
        ):
            for item in acad.get(key) or []:
                if not isinstance(item, dict) or not item.get("name"):
                    continue
                course = str(item.get("course") or "")
                note = str(item.get("note") or "")
                for label in [item["name"], *(item.get("aliases") or [])]:
                    self.academics.setdefault(_norm(label), (statut, course, note))
        # Formulations académiques triées longues d'abord (pour la recherche de phrase).
        self._academic_phrases = sorted(self.academics, key=len, reverse=True)
        self.acquired = {_norm(x) for x in skills.get("acquired") or []}
        self.not_yet = {_norm(x) for x in skills.get("not_yet") or []}
        self.aliases = {_norm(k): _norm(v) for k, v in (skills.get("aliases") or {}).items()}
        self.spoken: dict[str, str] = {}
        for item in me.get("spoken_languages") or []:
            name = _SPOKEN.get(_norm(item.get("name")), _norm(item.get("name")))
            self.spoken[name] = _norm(item.get("level"))
        self.documents: dict[str, dict] = {
            str(k): (v or {}) for k, v in (me.get("documents") or {}).items()
        }

    def alias(self, name: str) -> str:
        return self.aliases.get(name, name)

    def skill_status(self, name: str) -> tuple[str, str]:
        """(statut, note) pour un langage / domaine / outil demandé."""
        n = self.alias(_norm(name))
        if not n:
            return MANQUANT, "exigence vide"
        if n in self.acquired:
            return ACQUIS, ""
        if n in self.not_yet:
            return MANQUANT, "explicitement pas encore fait"
        for a in self.acquired:
            if a.startswith(n + " ") and re.search(r"basic|base", a):
                return PARTIEL, f"bases seulement ({a})"
        parts = [p for p in _SPLIT_RE.split(n) if p and p != n]
        if len(parts) > 1:
            sts = [self.skill_status(p)[0] for p in parts]
            if all(s == ACQUIS for s in sts):
                return ACQUIS, ""
            if any(s != MANQUANT for s in sts):
                detail = ", ".join(f"{p} : {s}" for p, s in zip(parts, sts, strict=True))
                return PARTIEL, f"en partie — {detail}"
        return MANQUANT, "absent de me.yaml"

    def academic_status(self, name: str, *, phrase: bool) -> tuple[str, str] | None:
        """Domaine académique couvert par le cursus → (statut, note « cours »). None sinon.
        `phrase` : accepter aussi une formulation contenue dans l'exigence (« degree in
        computer science ») — réservé aux `domains`, jamais aux technos."""
        n = _norm(name)
        hit = self.academics.get(n)
        if hit is None and phrase:
            # Seules les formulations multi-mots peuvent se lire DANS une exigence
            # (« degree in computer science ») : un mot seul (« architecture »,
            # « electronics ») ferait passer « Cloud Architecture » pour un cours.
            for ph in self._academic_phrases:
                if " " in ph and re.search(rf"(?<![^\W\d_]){re.escape(ph)}(?![^\W\d_])", n):
                    hit = self.academics[ph]
                    break
        if hit is None:
            return None
        statut, course, note = hit
        return statut, " — ".join(x for x in (course, note) if x)

    def domain_status(self, name: str, *, phrase: bool = True) -> tuple[str, str]:
        """Un domaine : d'abord le cursus (acquis / en cours / au programme), sinon
        une techno (jamais requalifiée par le domaine)."""
        acad = self.academic_status(name, phrase=phrase)
        return acad if acad is not None else self.skill_status(name)

    def spoken_status(self, name: str) -> tuple[str, str] | None:
        """(statut, note) d'une langue demandée ; None quand on ne peut pas le dire — profil de
        l'app et langue que l'app ne propose pas : ni acquise ni manquante."""
        if self.declared:
            code = LANGUAGE_CODES.get(_norm(name))
            if code is None:
                return None
            if code in self.spoken_codes:
                return ACQUIS, "déclarée dans ton profil"
            return MANQUANT, "langue non déclarée dans ton profil"
        key = _SPOKEN.get(_norm(name), _norm(name))
        level = self.spoken.get(key)
        if level is None:
            return MANQUANT, "langue non parlée"
        if _LEVEL_ACQUIS.search(level):
            return ACQUIS, level
        if _LEVEL_PARTIEL.search(level):
            return PARTIEL, level
        return PARTIEL, level

    def document_status(self, kind: str) -> tuple[str, str]:
        doc = self.documents.get(kind)
        if not doc:
            return PARTIEL, "à préparer"
        return str(doc.get("statut") or PARTIEL), str(doc.get("note") or "")


def doc_kind(label: str) -> str:
    for kind, rx in _DOC_KINDS:
        if rx.search(label or ""):
            return kind
    return "autre"


# --------------------------------------------------------------------------- #
# Verdict
# --------------------------------------------------------------------------- #
def _engagement(req: dict, prof: Profile, today: date) -> Gap | None:
    """Temps plein / durée / fenêtre de début contre la disponibilité.

    Décaler un semestre est possible : un temps plein n'est plus bloquant en
    soi. Seul bloque — par PRÉAVIS — un début que même un décalage ne rattrape
    pas : fenêtre entièrement avant `earliest_start` (ou déjà passée). Une
    durée au-delà d'un semestre est « à vérifier » (partiel), jamais bloquante.
    Engagement non précisé → jamais bloquant (un temps partiel reste possible).
    """
    com = req.get("commitment") or {}
    dur = req.get("duration_months") or {}
    st = req.get("start_window") or {}
    commitment = com.get("value")
    months = dur.get("value")
    try:
        months = float(months) if months is not None else None
    except (TypeError, ValueError):
        months = None
    window = parse_window(st.get("value"))
    if commitment is None and months is None and window is None:
        return None
    quotes = " ; ".join(q for q in (com.get("quote"), dur.get("quote"), st.get("quote")) if q)

    parts: list[str] = []
    if commitment == "full_time":
        parts.append("temps plein")
    elif commitment == "part_time":
        parts.append("temps partiel")
    if months is not None:
        parts.append(f"{months:g} mois")
    if window is not None:
        parts.append(f"début {_fmt_window(window)}")
    exigence = "Engagement : " + " · ".join(parts)

    earliest = prof.earliest_start or (today.year, today.month)
    earliest_txt = f"{earliest[0]}-{earliest[1]:02d}"
    too_soon = window is not None and window[1] < earliest
    # Objectivement impossible = fenêtre entièrement passée ; sinon un peu tôt, négociable.
    soon_level = HORS_CIBLE if too_soon and window[1] < (today.year, today.month) else A_RISQUE
    too_long = months is not None and months > prof.max_full_time_months
    hits = [what for lo, hi, what in prof.commitments if window and _overlaps(window, (lo, hi))]
    negotiable = (
        " — un peu tôt, à négocier"
        if prof.declared
        else " — un peu tôt, à négocier (décalage d'un semestre)"
    )
    why_soon = (
        f"début {_fmt_window(window)} avant {earliest_txt}"
        + (f" ({hits[0]})" if hits else "")
        + (" — objectivement impossible" if soon_level == HORS_CIBLE else negotiable)
        if window is not None
        else ""
    )
    limit = "ta durée maximale" if prof.declared else "un semestre libérable"
    why_long = (
        f"{months:g} mois > {prof.max_full_time_months:g} ({limit}) : à vérifier"
        if months is not None
        else ""
    )
    feasible = "faisable" if prof.declared else "faisable en libérant un semestre"

    if commitment == "part_time":
        if prof.part_time is None:
            # L'app ne demande pas si le compte peut travailler à temps partiel : dit, pas jugé.
            return Gap("engagement", exigence, PARTIEL, quotes, note="temps partiel demandé")
        if prof.part_time:
            return Gap(
                "engagement", exigence, ACQUIS, quotes, note="temps partiel possible toute l'année"
            )
        return Gap(
            "engagement", exigence, MANQUANT, quotes, niveau=HORS_CIBLE, note="pas de temps partiel"
        )

    if commitment == "full_time":
        if too_soon:
            return Gap("engagement", exigence, MANQUANT, quotes, niveau=soon_level, note=why_soon)
        if too_long:
            return Gap("engagement", exigence, PARTIEL, quotes, niveau=A_RISQUE, note=why_long)
        if months is None and window is None:
            return Gap(
                "engagement",
                exigence,
                PARTIEL,
                quotes,
                note="temps plein : durée et début non précisés",
            )
        return Gap("engagement", exigence, ACQUIS, quotes, note=feasible)

    notes: list[str] = []
    if too_soon:
        notes.append(f"début {_fmt_window(window)} avant {earliest_txt} : temps partiel seulement")
    if too_long:
        notes.append(why_long)
    if notes:
        return Gap(
            "engagement",
            exigence,
            PARTIEL,
            quotes,
            niveau=A_RISQUE,
            note="temps plein non précisé — " + " ; ".join(notes),
        )
    return Gap("engagement", exigence, ACQUIS, quotes, note="faisable (engagement non précisé)")


def assess(requirements: dict | None, me: dict, today: date | None = None) -> Fit:
    """Verdict d'éligibilité + écarts de compétences pour UNE annonce."""
    req = requirements or {}
    prof = Profile(me)
    today = today or date.today()
    fit_gaps: list[Gap] = []
    skill_gaps: list[Gap] = []

    # 1) Niveau d'études — au-dessus du sien = bloquant (rien ne le rattrape à temps).
    lvl = req.get("study_level") or {}
    mn = lvl.get("min")
    # Niveau du compte inconnu (profil de l'app sans niveau) : rien à comparer.
    if mn in LEVELS and (prof.level in LEVELS or not prof.declared):
        need, have = LEVELS[mn], LEVELS.get(prof.level, 1)
        if (
            mn == "bsc_final"
            and prof.level == "bsc"
            and prof.final_year_from
            and (today.year, today.month) >= prof.final_year_from
        ):
            have = need
        statut = ACQUIS if have >= need else MANQUANT
        me_label = LEVEL_LABEL.get(prof.level, prof.level)
        quote = lvl.get("quote") or ""
        if statut == ACQUIS:
            niveau = OK
        elif mn == "phd" and not NEGOTIABLE_RE.search(quote):
            niveau = HORS_CIBLE  # doctorat exigé : non négociable
        else:
            niveau = A_RISQUE  # master / dernière année : « or equivalent », se négocie
        fit_gaps.append(
            Gap(
                "niveau",
                f"Niveau d'études : {LEVEL_LABEL[mn]} minimum",
                statut,
                quote,
                niveau=niveau,
                note=f"toi : {me_label}" + (f" ({prof.level_now})" if prof.level_now else ""),
            )
        )

    # 2) Inscription universitaire pendant le stage.
    enr = req.get("enrollment_required") or {}
    if enr.get("value") is True and prof.enrolled is not None:
        fit_gaps.append(
            Gap(
                "inscription",
                "Inscription universitaire pendant le stage",
                ACQUIS if prof.enrolled else MANQUANT,
                enr.get("quote") or "",
                niveau=OK if prof.enrolled else HORS_CIBLE,
                note="inscrit en continu" if prof.enrolled else "pas d'inscription possible",
            )
        )

    # 3) Engagement : temps plein / durée / fenêtre de début.
    eng = _engagement(req, prof, today)
    if eng is not None:
        fit_gaps.append(eng)

    # 4) Pays du diplôme exigé (« pursuing a degree program in the US ») : inscrit
    #    ailleurs = bloquant, rien ne le rattrape d'ici la deadline.
    dc = req.get("degree_country") or {}
    country = str(dc.get("value") or "").strip().upper()
    if country and degree_country_cited(str(dc.get("quote") or "")):
        same = bool(prof.enrollment_country) and country == prof.enrollment_country
        # Un compte de l'app ne déclare pas son pays d'inscription : à vérifier, pas tranché.
        unknown = prof.declared and not prof.enrollment_country
        fit_gaps.append(
            Gap(
                "pays",
                f"Inscrit dans un programme : {COUNTRY_LABEL.get(country, country)}",
                ACQUIS if same else PARTIEL if unknown else MANQUANT,
                dc.get("quote") or "",
                # Non négociable, même en « preferred » — quand on sait où il est inscrit.
                niveau=OK if same else A_RISQUE if unknown else HORS_CIBLE,
                note=(
                    "toi : inscrit "
                    + COUNTRY_LABEL_IN.get(prof.enrollment_country, prof.enrollment_country)
                    if prof.enrollment_country
                    else "toi : pays d'inscription non renseigné"
                    + ("" if prof.declared else " (me.yaml)")
                ),
            )
        )

    # 5) Droit au travail : exigé SANS sponsoring = bloquant (sauf pays où le
    #    droit est acquis, me.yaml `work_rights`) ; sponsoring proposé = ok.
    wa = req.get("work_authorization") or {}
    wa_value = wa.get("value")
    if wa_value == "sponsorship_available":
        fit_gaps.append(
            Gap(
                "visa",
                "Droit au travail : sponsoring de visa proposé",
                ACQUIS,
                wa.get("quote") or "",
                niveau=OK,
                note="l'employeur sponsorise",
            )
        )
    elif wa_value == "required_no_sponsorship" and no_sponsorship_cited(str(wa.get("quote") or "")):
        wa_country = str(wa.get("country") or "").strip().upper()
        has_right = bool(wa_country) and (
            wa_country in prof.work_rights or ("EU" in prof.work_rights and wa_country in EU_EEA)
        )
        where = f" ({COUNTRY_LABEL.get(wa_country, wa_country)})" if wa_country else ""
        fit_gaps.append(
            Gap(
                "visa",
                f"Droit au travail exigé sans sponsoring{where}",
                ACQUIS if has_right else MANQUANT,
                wa.get("quote") or "",
                niveau=OK if has_right else A_RISQUE,  # jamais hors cible : se négocie, à confirmer
                note=(
                    "droit acquis"
                    if has_right
                    else "sans sponsoring : droit au travail à confirmer avant de candidater"
                ),
            )
        )

    # 4) Compétences — informatif, jamais dans le verdict.
    for categorie, key in (("langage", "languages"), ("domaine", "domains"), ("outil", "tools")):
        for item in req.get(key) or []:
            if not isinstance(item, dict):
                continue
            name = " ".join(str(item.get("name") or "").split())
            if not name:
                continue
            # « Dutch » rangé par le LLM dans les langages : langue parlée.
            if _norm(name) in _SPOKEN or _norm(name) in LANGUAGE_CODES:
                spoken = prof.spoken_status(name)
                if spoken is None:
                    continue
                statut, note = spoken
                quote = item.get("quote") or ""
                soft = bool(_SOFT_RE.search(quote))
                skill_gaps.append(
                    Gap(
                        "langue",
                        name,
                        statut,
                        quote,
                        dur=bool(item.get("hard")) and not soft,
                        note=note,
                    )
                )
                continue
            if prof.declared:
                continue  # compétences jamais déclarées dans l'app : aucun écart inventé
            statut, note = prof.domain_status(name, phrase=categorie == "domaine")
            skill_gaps.append(
                Gap(
                    categorie,
                    name,
                    statut,
                    item.get("quote") or "",
                    dur=bool(item.get("hard")),
                    note=note,
                )
            )
    for item in req.get("spoken_languages") or []:
        if not isinstance(item, dict):
            continue
        name = " ".join(str(item.get("name") or "").split())
        if not name:
            continue
        level = " ".join(str(item.get("level") or "").split())
        quote = item.get("quote") or ""
        spoken = prof.spoken_status(name)
        if spoken is None:
            continue
        statut, note = spoken
        soft = bool(_SOFT_RE.search(f"{level} {quote}"))
        skill_gaps.append(
            Gap(
                "langue",
                name + (f" ({level})" if level else ""),
                statut,
                quote,
                dur=not soft,
                note=note,
            )
        )
    for doc in req.get("documents") or []:
        label = " ".join(str(doc or "").split())
        if not label or prof.declared:  # documents : pas déclarés dans l'app non plus
            continue
        statut, note = prof.document_status(doc_kind(label))
        skill_gaps.append(Gap("document", label, statut, note=note))

    # Formule négociable dans la citation → au pire « à risque » (sauf pays du diplôme).
    for g in fit_gaps:
        if g.niveau == HORS_CIBLE and g.categorie != "pays" and NEGOTIABLE_RE.search(g.citation):
            g.niveau, g.bloquant, g.preavis = A_RISQUE, False, True
    _RANK = {HORS_CIBLE: 0, A_RISQUE: 1, OK: 2}
    fit_gaps.sort(key=lambda g: (_RANK[g.niveau], _STATUS_RANK[g.statut]))
    skill_gaps.sort(key=lambda g: (not g.dur, _STATUS_RANK[g.statut]))
    if any(g.niveau == HORS_CIBLE for g in fit_gaps):
        verdict = HORS_CIBLE
    elif any(g.niveau == A_RISQUE for g in fit_gaps):
        verdict = A_RISQUE
    else:
        verdict = OK
    return Fit(verdict, fit_gaps, skill_gaps)


def _niveau_of(d: dict) -> str:
    n = d.get("niveau")
    if n in (OK, A_RISQUE, HORS_CIBLE):
        return str(n)
    return HORS_CIBLE if d.get("bloquant") else A_RISQUE if d.get("preavis") else OK


def risk_reasons(fit_gaps: list[dict] | list[Gap]) -> list[str]:
    """Raisons « à risque » (négociables) — citées, il postule quand même."""
    out: list[str] = []
    for g in fit_gaps:
        d = g.to_dict() if isinstance(g, Gap) else g
        if _niveau_of(d) == A_RISQUE:
            out.append(str(d.get("exigence") or ""))
    return out


notice_reasons = risk_reasons  # ancien nom (« préavis »)


def blocking_reasons(fit_gaps: list[dict] | list[Gap]) -> list[str]:
    """Raisons HORS CIBLE (non négociables : doctorat, pays du diplôme, dates impossibles)."""
    out: list[str] = []
    for g in fit_gaps:
        d = g.to_dict() if isinstance(g, Gap) else g
        if _niveau_of(d) == HORS_CIBLE:
            out.append(str(d.get("exigence") or ""))
    return out


out_of_scope_reasons = blocking_reasons
