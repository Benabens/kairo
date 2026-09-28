"""Profil candidat LOCAL (apply/profile.yaml, gitignoré) — jamais en base.

Chaque valeur lue porte sa source (`profile:<chemin>`). « À REMPLIR », vide ou
None = inconnu : le champ reste vide et est signalé. Les clés SENSIBLES (EEO,
droit au travail) ne sortent jamais du planificateur : elles sont injectées à
l'envoi seulement, depuis ce fichier.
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
SENSITIVE_SECTIONS = ("eeo", "work_authorization")


def load_profile(path: Path = PROFILE_PATH) -> dict:
    if not path.exists():
        raise FileNotFoundError(
            f"{path} absent — copier apply/profile.example.yaml en apply/profile.yaml et remplir."
        )
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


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


def public_view(profile: dict) -> dict:
    """Le profil SANS ses sections sensibles (ce que le planificateur peut citer)."""
    return {k: v for k, v in profile.items() if k not in SENSITIVE_SECTIONS}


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

    Couvre les valeurs PUBLIQUES et seulement la PRÉSENCE des réponses sensibles
    (renseignée ou non), jamais leur valeur : le dossier (en base) ne doit rien
    permettre de déduire d'une réponse sensible.
    """
    presence: dict[str, bool] = {}

    def walk(node: object, prefix: str) -> None:
        if isinstance(node, dict):
            for k, v in node.items():
                walk(v, f"{prefix}.{k}")
        else:
            presence[prefix] = known(node)

    for section in SENSITIVE_SECTIONS:
        walk(profile.get(section) or {}, section)
    payload = {"public": public_view(profile), "sensitive_present": presence}
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, default=str)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


# --------------------------------------------------------------------------- #
# Réponses sensibles : lues ICI, au moment de l'envoi (ou pour savoir si elles
# existent) — jamais écrites dans le dossier.
# --------------------------------------------------------------------------- #
_COUNTRY_RX = (
    ("US", re.compile(r"\b(u\.?s\.?a?|united states|america)\b", re.I)),
    ("GB", re.compile(r"\b(uk|united kingdom|britain)\b", re.I)),
    ("CH", re.compile(r"\b(switzerland|swiss|suisse)\b", re.I)),
    ("EU", re.compile(r"\b(eu|european union|europe)\b", re.I)),
)
_EEO_RX = (
    ("gender", re.compile(r"gender|sexe", re.I)),
    ("hispanic", re.compile(r"hispanic|latino", re.I)),
    ("race", re.compile(r"race|ethnic", re.I)),
    ("veteran", re.compile(r"veteran", re.I)),
    ("disability", re.compile(r"disabilit", re.I)),
)
_VISITOR_VISA_RX = re.compile(r"visitor visa|visa or entry permit|entry permit", re.I)


def sensitive_key(label: str) -> str | None:
    """Chemin du profil où vit la réponse à cette question sensible (None = aucun)."""
    for key, rx in _EEO_RX:
        if rx.search(label):
            return f"eeo.{key}"
    if _VISITOR_VISA_RX.search(label):
        return "work_authorization.visitor_visa_required"
    country = next((c for c, rx in _COUNTRY_RX if rx.search(label)), None)
    if country is None:
        return None
    if re.search(r"sponsor", label, re.I):
        return f"work_authorization.{country}.sponsorship_required"
    if re.search(r"authori[sz]ed|legally|eligible|right to work|permit", label, re.I):
        return f"work_authorization.{country}.authorized"
    return None


def sensitive_answer(label: str, profile: dict) -> str | None:
    """Réponse à une question sensible, depuis le profil local SEULEMENT, jamais devinée.

    EEO : la valeur telle quelle. Droit au travail / visa : « Yes » / « No ».
    None = pas de réponse dans le profil (le champ reste vide et est signalé)."""
    key = sensitive_key(label)
    if key is None:
        return None
    value, _ = get(profile, key)
    if value is None:
        return None
    if key.startswith("eeo."):
        return str(value)
    return "Yes" if str(value).strip().lower() in ("yes", "oui", "true") else "No"


# --------------------------------------------------------------------------- #
# Correspondance valeur ↔ options d'une liste (formulaire)
# --------------------------------------------------------------------------- #
_STOPWORDS = {
    "the", "of", "in", "at", "and", "for", "de", "la", "le", "les", "du", "des", "et", "d", "l",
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

    1. égalité après normalisation ; 2. mêmes mots (hors mots vides). Pas de
    sous-chaîne : « Ecole Polytechnique » n'est PAS l'EPFL. Aucune → None."""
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
    return None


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
