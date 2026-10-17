"""Profil candidat LOCAL (apply/profile.yaml, gitignoré).

Chaque valeur lue porte sa source (`profile:<chemin>`). « À REMPLIR », vide ou
None = inconnu : le champ reste vide et est signalé. Les sections SENSIBLES (EEO,
droit au travail) sont le DÉFAUT des questions sensibles fermées (Oui / Non, liste),
pré-rempli dans le dossier et corrigeable par Ben dans la fiche (décision du
01/10/2026) ; la réponse à une question sensible ouverte ne sort de ce fichier qu'à
l'envoi.

Questions de diversité (décision du 13/10/2026) : la personne choisit SES réponses une
fois ; « ne pas répondre » est une réponse comme une autre, à choisir — jamais un défaut
silencieux. Sans réponse choisie, la question lui est posée dans le formulaire.
"""

from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
PROFILE_PATH = ROOT / "apply" / "profile.yaml"
ANSWERS_PATH = ROOT / "apply" / "answers.md"
UNKNOWN = "À REMPLIR"


def load_profile(path: Path = PROFILE_PATH) -> dict:
    if not path.exists():
        raise FileNotFoundError(
            f"{path} absent — copier apply/profile.example.yaml en apply/profile.yaml et remplir."
        )
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


EXAMPLE_PATH = ROOT / "apply" / "profile.example.yaml"
# Ce qui n'entre JAMAIS dans le profil (règle non négociable : « Infos candidatures.md »,
# famille, religion), quel que soit l'endroit où la clé se glisse.
_FORBIDDEN_KEY = re.compile(
    r"relig|marital|famil|spouse|conjoint|enfant|child|parent|birth|naissance|"
    r"social.?security|passport|national.?id",
    re.I,
)


class ProfileNotAllowed(ValueError):
    """Le profil porte une clé hors de la liste blanche (le message nomme la clé, jamais
    sa valeur)."""


def _key_paths(node: object, prefix: str = "") -> set[str]:
    if not isinstance(node, dict):
        return set()
    out: set[str] = set()
    for k, v in node.items():
        path = f"{prefix}.{k}" if prefix else str(k)
        out.add(path)
        out |= _key_paths(v, path)
    return out


def closed_profile(profile: dict, example_path: Path = EXAMPLE_PATH) -> dict:
    """Le profil, s'il ne porte QUE des clés de la liste blanche — sinon `ProfileNotAllowed`.

    La liste blanche est `apply/profile.example.yaml` (la structure documentée, dans le
    dépôt) : une clé qui n'y figure pas n'est lue par aucun code, elle n'a rien à faire
    dans le profil. Y entrent les faits ordinaires d'une candidature (identité, études —
    moyenne et cours compris —, disponibilité), jamais ce que les formulaires n'ont pas à
    recevoir de Kairo. Seule souplesse : un pays de plus sous `work_authorization` (code
    ISO-2, mêmes deux réponses que les autres). C'est ce qui garantit qu'une information de
    famille ou de religion n'y entre pas, même par erreur (spec du copilote § 7.2)."""
    example = yaml.safe_load(example_path.read_text(encoding="utf-8")) or {}
    allowed = _key_paths(example)
    country_keys = {
        p.rsplit(".", 1)[1] for p in allowed if re.fullmatch(r"work_authorization\.[A-Z]{2}\..+", p)
    }
    for path in sorted(_key_paths(profile)):
        if _FORBIDDEN_KEY.search(path):
            raise ProfileNotAllowed(f"clé interdite dans le profil : {path}")
        if path in allowed:
            continue
        parts = path.split(".")
        country = parts[0] == "work_authorization" and re.fullmatch(r"[A-Z]{2}", parts[1])
        if country and (len(parts) == 2 or (len(parts) == 3 and parts[2] in country_keys)):
            continue
        raise ProfileNotAllowed(f"clé hors liste blanche (apply/profile.example.yaml) : {path}")
    return profile


PLACEHOLDERS = ("À REMPLIR", "À CONFIRMER", "A REMPLIR", "A CONFIRMER")


def known(value: object) -> bool:
    """Vrai si la valeur est renseignée (ni vide, ni None, ni « À REMPLIR » / « À CONFIRMER… »)."""
    if value is None:
        return False
    s = str(value).strip()
    return bool(s) and not s.upper().startswith(PLACEHOLDERS)


def get(profile: dict, dotted: str) -> tuple[object | None, str]:
    """(valeur ou None si inconnue, source `profile:<chemin>`)."""
    cur: object = profile
    for part in dotted.split("."):
        if not isinstance(cur, dict):
            return None, f"profile:{dotted}"
        cur = cur.get(part)
    return (cur if known(cur) else None), f"profile:{dotted}"


def missing_fields(profile: dict) -> list[str]:
    """Chemins « À REMPLIR » / vides à signaler à Ben (sections sensibles comprises)."""
    out: list[str] = []

    def walk(node: object, prefix: str) -> None:
        if isinstance(node, dict):
            for k, v in node.items():
                walk(v, f"{prefix}.{k}" if prefix else str(k))
        elif isinstance(node, list):
            return
        elif not known(node):
            out.append(prefix)

    walk(profile, "")
    return out


def fingerprint(profile: dict) -> str:
    """Empreinte du profil pour savoir si un dossier est périmé (24 hex).

    Couvre TOUT le profil, réponses sensibles comprises (décision de Ben, 01/10/2026) :
    une réponse sensible fermée est pré-remplie dans le dossier, qui doit donc être
    re-préparé quand elle change. Un condensé de tout le profil ne laisse deviner aucune
    réponse."""
    raw = json.dumps(profile, ensure_ascii=False, sort_keys=True, default=str)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


# --------------------------------------------------------------------------- #
# Réponses sensibles : lues ICI. Question fermée → défaut pré-rempli dans le dossier ;
# question ouverte → lue au moment de l'envoi seulement, jamais écrite dans le dossier.
# --------------------------------------------------------------------------- #
# Pays nommé DANS le libellé (« authorized to work in the UK »). L'abréviation « US » doit
# être écrite en capitales : « contact us » n'est pas un pays.
_COUNTRY_RX = (
    ("US", re.compile(r"\b(?:U\.?S\.?A?\.?|(?i:united states|america))(?![\w.])")),
    ("GB", re.compile(r"\b(?:UK|U\.K\.|(?i:united kingdom|britain))(?![\w.])")),
    ("CH", re.compile(r"\b(switzerland|swiss|suisse)\b", re.I)),
    ("EU", re.compile(r"\b(?:EU|E\.U\.|(?i:european union|europe))(?![\w.])")),
)
# États membres de l'UE : à défaut d'une entrée propre au pays, celle de « EU » vaut.
EU_MEMBERS = frozenset(
    {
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
    }  # fmt: skip
)
# Noms anglais d'un pays (ISO-2), tels qu'on les lit dans un lieu d'annonce ou une liste.
COUNTRY_NAMES: dict[str, tuple[str, ...]] = {
    "AU": ("Australia",),
    "AT": ("Austria",),
    "BE": ("Belgium",),
    "BR": ("Brazil",),
    "CA": ("Canada",),
    "CH": ("Switzerland",),
    "CN": ("China",),
    "DE": ("Germany",),
    "DK": ("Denmark",),
    "ES": ("Spain",),
    "FI": ("Finland",),
    "FR": ("France",),
    "GB": ("United Kingdom", "UK", "Great Britain", "England", "Scotland", "Wales"),
    "IE": ("Ireland",),
    "IL": ("Israel",),
    "IN": ("India",),
    "IT": ("Italy",),
    "JP": ("Japan",),
    "LU": ("Luxembourg",),
    "MX": ("Mexico",),
    "NL": ("Netherlands", "The Netherlands"),
    "NO": ("Norway",),
    "PL": ("Poland",),
    "PT": ("Portugal",),
    "SE": ("Sweden",),
    "SG": ("Singapore",),
    "US": ("USA", "United States", "United States of America", "U.S.", "US"),
}
_EEO_RX = (
    ("gender", re.compile(r"gender|sexe", re.I)),
    ("hispanic", re.compile(r"hispanic|latino", re.I)),
    ("race", re.compile(r"race|ethnic", re.I)),
    ("veteran", re.compile(r"veteran", re.I)),
    ("disability", re.compile(r"disabilit", re.I)),
)
_VISITOR_VISA_RX = re.compile(r"visitor visa|visa or entry permit|entry permit", re.I)
_SUPPORT_RX = re.compile(r"type of (support|sponsorship|assistance)|support you may require", re.I)
SUPPORT_KEY = "work_authorization.sponsorship_support"
# Façons de NE PAS répondre à une question EEO : équivalentes d'un formulaire à l'autre.
_DECLINE_RX = re.compile(
    r"decline|prefer not|(do not|don.?t) wish|(do not|don.?t) want|not to (say|answer|disclose)|"
    r"choose not",
    re.I,
)


def country_code(text: str | None) -> str | None:
    """ISO-2 d'un pays écrit en code (« CH », « IE ») ou en toutes lettres ; None sinon."""
    raw = str(text or "").strip()
    if len(raw) == 2 and raw.isupper() and (raw in COUNTRY_NAMES or raw in EU_MEMBERS):
        return raw
    wanted = normalize(raw)
    for code, names in COUNTRY_NAMES.items():
        if wanted and any(wanted == normalize(n) for n in names):
            return code
    return None


def named_country(text: str) -> str | None:
    """Le pays qu'un libellé nomme en toutes lettres (« to work in Canada », « in Portugal ») ;
    None s'il n'en nomme aucun, ou plusieurs."""
    found = {
        code
        for code, names in COUNTRY_NAMES.items()
        for name in names
        if len(name) >= 5 and re.search(rf"\b{re.escape(name)}\b", text or "", re.I)
    }
    return found.pop() if len(found) == 1 else None


def _wa_entry(profile: dict | None, country: str) -> str:
    """Entrée de `work_authorization` qui vaut pour ce pays : la sienne, sinon celle de
    l'UE pour un État membre (jamais l'inverse, jamais un pays voisin)."""
    wa = (profile or {}).get("work_authorization") or {}
    if isinstance(wa.get(country), dict) or country not in EU_MEMBERS:
        return country
    return "EU" if isinstance(wa.get("EU"), dict) else country


def asked_country(label: str, country: str | None = None) -> str | None:
    """Le pays que vise une question de droit au travail (ISO-2, ou « EU ») : celui que NOMME
    le libellé, sinon celui du poste (`country`). Le pays lui-même — pas l'entrée du profil qui
    en tient lieu (`_wa_entry`)."""
    named = next((c for c, rx in _COUNTRY_RX if rx.search(label)), None) or named_country(label)
    return named or country


def sensitive_key(
    label: str, profile: dict | None = None, country: str | None = None
) -> str | None:
    """Chemin du profil où vit la réponse à cette question sensible (None = aucun).

    Droit au travail / sponsoring : le pays est celui que NOMME le libellé, sinon celui du
    poste (`country`, ISO-2 — « in the country in which you are applying »)."""
    for key, rx in _EEO_RX:
        if rx.search(label):
            return f"eeo.{key}"
    if _VISITOR_VISA_RX.search(label):
        return "work_authorization.visitor_visa_required"
    if _SUPPORT_RX.search(label) and re.search(r"sponsor|authori[sz]", label, re.I):
        return SUPPORT_KEY
    named = next((c for c, rx in _COUNTRY_RX if rx.search(label)), None) or named_country(label)
    if named and named not in ("EU",):
        named = _wa_entry(profile, named)
    where = named or (_wa_entry(profile, country) if country else None)
    if where is None:
        return None
    # La question posée est la PREMIÈRE chose que nomme le libellé : « you must have the right
    # to work in the UK… (we do not offer sponsorship) » demande le droit au travail ; « require
    # sponsorship for work authorization » demande le sponsoring (constat du banc : la première
    # était lue comme la seconde, et « Yes » aurait été faux).
    sponsor = re.search(r"sponsor", label, re.I)
    right = re.search(r"authori[sz]|legally|eligib|right to work|permit|permission", label, re.I)
    if sponsor and (right is None or sponsor.start() < right.start()):
        return f"work_authorization.{where}.sponsorship_required"
    if right:
        return f"work_authorization.{where}.authorized"
    return None


def yes(value: object) -> bool:
    return str(value).strip().lower() in ("yes", "oui", "true")


def sensitive_answer(label: str, profile: dict, country: str | None = None) -> str | None:
    """Réponse à une question sensible, depuis le profil local SEULEMENT, jamais devinée.

    EEO : la valeur telle quelle. Droit au travail / visa : « Yes » / « No ». Type de
    soutien demandé : le texte du profil, seulement si un sponsoring est requis dans le pays
    du poste. None = pas de réponse dans le profil (le champ reste vide et est signalé)."""
    key = sensitive_key(label, profile, country)
    if key is None:
        return None
    if key == SUPPORT_KEY:
        where = _wa_entry(profile, country) if country else None
        needed, _ = get(profile, f"work_authorization.{where}.sponsorship_required")
        text, _ = get(profile, key)
        return str(text) if text is not None and needed is not None and yes(needed) else None
    value, _ = get(profile, key)
    if value is None:
        return None
    if key.startswith("eeo."):
        return str(value)
    return "Yes" if yes(value) else "No"


def sensitive_moot(label: str, profile: dict, country: str | None = None) -> bool:
    """La question est-elle SANS OBJET d'après le profil ? Aujourd'hui : « quel type de
    soutien ? » quand le profil dit qu'aucun sponsoring n'est requis dans le pays du poste."""
    if sensitive_key(label, profile, country) != SUPPORT_KEY or not country:
        return False
    needed, _ = get(
        profile, f"work_authorization.{_wa_entry(profile, country)}.sponsorship_required"
    )
    return needed is not None and not yes(needed)


# Une même réponse à une question de diversité se dit de plusieurs façons d'un formulaire à
# l'autre (« Male » / « Man », « White » / « White (Not Hispanic or Latino) »). Par question, les
# familles de réponses équivalentes, lues sur le texte normalisé. Volontairement étroites :
# « Cisgender man » ou « East Asian » ne sont pas « Male » ni « Asian » — la question est alors
# posée à la personne.
_EEO_SAME = {
    "gender": (r"^(male|man|homme)$", r"^(female|woman|femme)$", r"^non ?binary\b"),
    "race": (
        r"^white\b",
        r"^asian\b",
        r"^black\b",
        r"^(hispanic|latin)",
        r"^(two or more|multiracial|mixed)\b",
        r"american indian|alaska",
        r"hawaiian|pacific islander",
    ),
    "veteran": (r"\bnot\b.*\bveteran\b|^no$", r"^(?!.*\bnot\b).*\bveteran\b|^yes$"),
    "disability": (r"^no\b", r"^yes\b"),
}


def _same_answer(
    key: str | None, answer: str, options: list[str], profile: dict | None
) -> str | None:
    """L'option qui dit la même réponse de diversité dans d'autres mots — si elle est SEULE à
    la dire (deux candidates : pas de pari). Jamais hors des questions de diversité. Une option
    qui en dit PLUS que sa réponse (« White (Not Hispanic or Latino) ») ne vaut que si son
    profil dit aussi ce « plus » : sa réponse à « hispanique ou latino » est « non »."""
    if not key or not key.startswith("eeo."):
        return None
    families = _EEO_SAME.get(key.split(".", 1)[1], ())
    mine = next((rx for rx in families if re.search(rx, normalize(answer))), None)
    if mine is None:
        return None
    hits = [o for o in options if re.search(mine, normalize(o)) and not _DECLINE_RX.search(str(o))]
    hispanic, _ = get(profile or {}, "eeo.hispanic")
    if normalize(str(hispanic or "")) != "no":
        hits = [o for o in hits if "not hispanic" not in normalize(o)]
    return hits[0] if len(hits) == 1 else None


def sensitive_option(
    options: list[str],
    answer: str | None,
    *,
    key: str | None = None,
    profile: dict | None = None,
) -> str | None:
    """Option du formulaire pour une réponse sensible du profil : l'option exacte, ou — si le
    profil dit de ne pas répondre — LA façon de ne pas répondre que propose le formulaire
    (« Decline to self-identify » ↔ « I don't wish to answer »), si elle est unique. `key` :
    le chemin du profil (`eeo.gender`…) ; pour une question de diversité, la même réponse dite
    autrement (`_same_answer`, qui lit dans `profile` ce qu'une option dirait en plus)."""
    if not answer:
        return None
    hit = best_option(options, [answer])
    if hit is None and normalize(answer) in ("yes", "no"):
        # Options en phrases (« Yes, I will require visa sponsorship… ») : celle qui commence
        # par la réponse, si elle est seule à le faire — deux « Yes, … » : pas de pari.
        starts = [o for o in options if re.match(rf"\s*{normalize(answer)}\b", str(o), re.I)]
        hit = starts[0] if len(starts) == 1 else None
    if hit is not None:
        return hit
    if not _DECLINE_RX.search(answer):
        return _same_answer(key, answer, options, profile)
    declines = [o for o in options if _DECLINE_RX.search(o)]
    return declines[0] if len(declines) == 1 else None


# --------------------------------------------------------------------------- #
# Correspondance valeur ↔ options d'une liste (formulaire)
# --------------------------------------------------------------------------- #
_STOPWORDS = {
    "the",
    "of",
    "in",
    "at",
    "and",
    "for",
    "de",
    "la",
    "le",
    "les",
    "du",
    "des",
    "et",
    "d",
    "l",
}


def normalize(text: str) -> str:
    """Accents, casse, ponctuation neutralisés : « École — Fédérale » → « ecole federale »."""
    decomposed = unicodedata.normalize("NFKD", str(text))
    bare = "".join(c for c in decomposed if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", bare.lower()).strip()


def _tokens(text: str) -> frozenset[str]:
    return frozenset(t for t in normalize(text).split() if t not in _STOPWORDS)


def variants(value: str, aliases: list[str] | tuple[str, ...] = ()) -> list[str]:
    """La valeur, ses morceaux (« EPFL — Swiss … » → « EPFL », « Swiss … ») et les alias."""
    out = [str(value)]
    for sep in (" — ", " – ", " - ", " / "):
        if sep in str(value):
            out += [p.strip() for p in str(value).split(sep) if p.strip()]
    out += [m.strip() for m in re.findall(r"\(([^)]+)\)", str(value))]
    out += [str(a) for a in aliases if str(a).strip()]
    return list(dict.fromkeys(o for o in out if o))


def best_option(options: list[str], wanted: list[str]) -> str | None:
    """Option du formulaire qui correspond à l'une des variantes, sans jamais deviner.

    1. égalité après normalisation ; 2. mêmes mots (hors mots vides) ; 3. « Nom (SIGLE) » dont
    les deux parties sont des variantes. Pas de sous-chaîne : « Ecole Polytechnique » n'est PAS
    l'EPFL. Aucune → None."""
    by_norm: dict[str, str] = {}
    for o in options:
        by_norm.setdefault(normalize(o), o)
    for w in wanted:
        hit = by_norm.get(normalize(w))
        if hit is not None and normalize(w):
            return hit
    by_tokens: dict[frozenset[str], list[str]] = {}
    for o in options:
        by_tokens.setdefault(_tokens(o), []).append(o)
    for w in wanted:
        toks = _tokens(w)
        hits = by_tokens.get(toks) if toks else None
        if hits and len(hits) == 1:
            return hits[0]
    # 3. « Nom (SIGLE) » : les DEUX parties sont des noms de la liste demandée (« École
    # Polytechnique Fédérale de Lausanne (EPFL) » pour qui a déclaré les deux).
    names = {normalize(w) for w in wanted if normalize(w)}
    paired = [
        o
        for o in options
        if (m := re.fullmatch(r"(.+?)\s*\(([^()]+)\)\s*", str(o)))
        and normalize(m.group(1)) in names
        and normalize(m.group(2)) in names
    ]
    return paired[0] if len(paired) == 1 else None


def aliases_for(role: str, profile: dict) -> list[str]:
    """Alias déclarés dans le profil pour un rôle (école, majeure)."""
    edu = profile.get("education") or {}
    if role in ("school", "student"):
        return [str(a) for a in (edu.get("school_aliases") or []) if known(a)]
    if role == "major":
        return [str(a) for a in (edu.get("field_aliases") or []) if known(a)]
    return []


def load_answer_bank(path: Path = ANSWERS_PATH) -> dict[str, dict]:
    """answers.md → {id: {"title", "text", "sources": [...]}} (blocs `## <id> — …`)."""
    if not path.exists():
        return {}
    bank: dict[str, dict] = {}
    current: dict | None = None
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            title = line[3:].strip()
            ident = title.split(" — ")[0].strip()
            current = {"title": title, "text": "", "sources": []}
            bank[ident] = current
            continue
        if current is None:
            continue
        stripped = line.strip()
        if stripped.startswith("<!--") and "sources:" in stripped:
            src = stripped.split("sources:", 1)[1].rstrip("->").strip()
            current["sources"] = [s.strip() for s in src.split(",") if s.strip()]
            continue
        current["text"] = (current["text"] + "\n" + line).strip("\n") if current["text"] else line
    for entry in bank.values():
        entry["text"] = entry["text"].strip()
    return bank
