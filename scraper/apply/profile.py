"""Profil candidat LOCAL (apply/profile.yaml, gitignoré) — jamais en base.

Chaque valeur lue porte sa source (`profile:<chemin>`). « À REMPLIR », vide ou
None = inconnu : le champ reste vide et est signalé. Les clés SENSIBLES (EEO,
droit au travail) ne sortent jamais du planificateur : elles sont injectées à
l'envoi seulement, depuis ce fichier.
"""

from __future__ import annotations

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
