#!/usr/bin/env python3
"""Contrôle de la recherche « admin v3, sidebar » (docs/plans/admin-v3-recherche.md + ce dossier).

    python3 docs/plans/admin-v3-refs/check.py              # contrôle hors ligne, code de sortie 0 = tout passe
    python3 docs/plans/admin-v3-refs/check.py --self-test  # prouve que chaque règle sait échouer
    python3 docs/plans/admin-v3-refs/check.py --live       # rejoue chaque lien « lu » et affiche son code HTTP

Règles (brief du 13/12/2026) :
  1. chaque capture citée existe, pèse au plus 250 Ko, fait au plus 1600 px de large ; 12 à 20 captures ;
     aucune image du dossier sans légende ; chaque légende porte sa source (lien) et sa date ;
  2. chaque lien de sources.md est sur une ligne qui note son code HTTP ; un lien « lu » répondait 2xx ;
     chaque lien du document principal figure dans sources.md ;
  3. aucune adresse e-mail dans les fichiers texte ajoutés ;
  4. le document principal a ses sections 1 à 7 et fait 300 à 500 lignes ; CHANTIERS.md le cite.

Bibliothèque standard seulement.
"""
from __future__ import annotations

import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

REFS = Path(__file__).resolve().parent
DOC = REFS.parent / "admin-v3-recherche.md"
CHANTIERS = REFS.parent.parent / "CHANTIERS.md"

MAX_BYTES = 250 * 1000
MAX_WIDTH = 1600
MIN_CAPTURES, MAX_CAPTURES = 12, 20
MIN_LINES, MAX_LINES = 300, 500

WEBP = re.compile(r"[\w.-]+\.webp")
URL = re.compile(r"https?://[^\s<>)\]|`\"]+")
CODE_CELL = re.compile(r"\|\s*(\d{3})\s*\|")
DATE = re.compile(r"\b\d{2}/\d{2}/\d{4}\b")
MAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
UNREACHABLE = re.compile(r"^#+\s.*inaccessible", re.I)
HEADING = re.compile(r"^#+\s")


def clean(url: str) -> str:
    return url.rstrip(".,;:")


def webp_width(data: bytes) -> int | None:
    """Largeur d'un WebP (VP8X, VP8 avec perte, VP8L sans perte), `None` si ce n'en est pas un."""
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    kind = data[12:16]
    if kind == b"VP8X":
        return int.from_bytes(data[24:27], "little") + 1
    if kind == b"VP8 ":
        return struct.unpack("<H", data[26:28])[0] & 0x3FFF
    if kind == b"VP8L":
        return (int.from_bytes(data[21:25], "little") & 0x3FFF) + 1
    return None


def check_captures(refs: Path, doc_text: str) -> list[str]:
    errors: list[str] = []
    legend = refs / "captures.md"
    if not legend.is_file():
        return ["captures.md manque"]
    lines = legend.read_text(encoding="utf-8").splitlines()
    cited: dict[str, str] = {}
    for line in lines:
        for name in WEBP.findall(line):
            cited.setdefault(name, line)
    if not MIN_CAPTURES <= len(cited) <= MAX_CAPTURES:
        errors.append(f"captures.md légende {len(cited)} captures (attendu : {MIN_CAPTURES} à {MAX_CAPTURES})")
    for name, line in sorted(cited.items()):
        path = refs / name
        if not path.is_file():
            errors.append(f"capture citée mais absente : {name}")
            continue
        data = path.read_bytes()
        if len(data) > MAX_BYTES:
            errors.append(f"{name} pèse {len(data) // 1000} Ko (> 250 Ko)")
        width = webp_width(data)
        if width is None:
            errors.append(f"{name} n'est pas un WebP lisible")
        elif width > MAX_WIDTH:
            errors.append(f"{name} fait {width} px de large (> {MAX_WIDTH})")
        if not URL.search(line) or not DATE.search(line):
            errors.append(f"{name} : la légende doit porter sa source (lien) et sa date (jj/mm/aaaa)")
    for path in sorted(refs.glob("*.webp")):
        if path.name not in cited:
            errors.append(f"image sans légende dans captures.md : {path.name}")
    for name in sorted(set(WEBP.findall(doc_text))):
        if name not in cited:
            errors.append(f"le document cite {name}, absent de captures.md")
    return errors


def read_sources(text: str) -> tuple[dict[str, int | None], set[str]]:
    """Chaque lien de sources.md → son code noté (ou `None`), et ceux de la section « Inaccessibles »."""
    codes: dict[str, int | None] = {}
    unreachable: set[str] = set()
    in_unreachable = False
    for line in text.splitlines():
        if HEADING.match(line):
            in_unreachable = bool(UNREACHABLE.match(line))
        urls = [clean(u) for u in URL.findall(line)]
        if not urls:
            continue
        cell = CODE_CELL.search(line)
        for url in urls:
            codes[url] = int(cell.group(1)) if cell else None
            if in_unreachable:
                unreachable.add(url)
    return codes, unreachable


def check_sources(refs: Path, doc_text: str) -> list[str]:
    errors: list[str] = []
    path = refs / "sources.md"
    if not path.is_file():
        return ["sources.md manque"]
    codes, unreachable = read_sources(path.read_text(encoding="utf-8"))
    if not codes:
        errors.append("sources.md ne contient aucun lien")
    for url, code in codes.items():
        if code is None:
            errors.append(f"lien sans code HTTP noté : {url}")
        elif url not in unreachable and not 200 <= code < 300:
            errors.append(f"lien « lu » qui ne répondait pas 2xx ({code}) : {url}")
    for url in sorted({clean(u) for u in URL.findall(doc_text)}):
        if url not in codes:
            errors.append(f"lien du document absent de sources.md : {url}")
    return errors


def check_mail(paths: list[Path]) -> list[str]:
    errors: list[str] = []
    for path in paths:
        if not path.is_file():
            continue
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if MAIL.search(line):
                errors.append(f"adresse e-mail dans {path.name}, ligne {n}")
    return errors


def check_doc(doc_text: str, chantiers_text: str) -> list[str]:
    errors: list[str] = []
    if not doc_text:
        return ["admin-v3-recherche.md manque"]
    count = len(doc_text.splitlines())
    if not MIN_LINES <= count <= MAX_LINES:
        errors.append(f"le document fait {count} lignes (attendu : {MIN_LINES} à {MAX_LINES})")
    for n in range(1, 8):
        if not re.search(rf"^## {n}\. ", doc_text, re.M):
            errors.append(f"section « ## {n}. » absente du document")
    if "admin-v3-recherche.md" not in chantiers_text:
        errors.append("docs/CHANTIERS.md ne cite pas admin-v3-recherche.md")
    return errors


def run(refs: Path, doc: Path, chantiers: Path) -> list[str]:
    doc_text = doc.read_text(encoding="utf-8") if doc.is_file() else ""
    chantiers_text = chantiers.read_text(encoding="utf-8") if chantiers.is_file() else ""
    texts = [doc, *sorted(refs.glob("*.md")), *sorted(refs.glob("*.py")), *sorted(refs.glob("*.sh"))]
    return [
        *check_doc(doc_text, chantiers_text),
        *check_captures(refs, doc_text),
        *check_sources(refs, doc_text),
        *check_mail(texts),
    ]


def live(refs: Path) -> int:
    """Rejoue chaque lien « lu ». Échec seulement s'il a disparu (404, 410, 5xx, pas de réponse)."""
    codes, unreachable = read_sources((refs / "sources.md").read_text(encoding="utf-8"))
    gone = 0
    for url, noted in codes.items():
        if url in unreachable:
            continue
        out = subprocess.run(
            ["curl", "-sL", "-o", "/dev/null", "-m", "25", "-A", "Mozilla/5.0", "-w", "%{http_code}", url],
            capture_output=True, text=True, check=False,
        ).stdout.strip() or "000"
        dead = out in {"000", "404", "410"} or out.startswith("5")
        gone += dead
        print(f"{out}  (noté {noted})  {'DISPARU  ' if dead else ''}{url}")
    return 1 if gone else 0


def fake_webp(width: int, size: int) -> bytes:
    head = b"RIFF" + struct.pack("<I", size - 8) + b"WEBPVP8X" + struct.pack("<I", 10) + b"\x00\x00\x00\x00"
    head += (width - 1).to_bytes(3, "little") + (99).to_bytes(3, "little")
    return head + b"\x00" * (size - len(head))


def self_test() -> int:
    """Chaque règle doit refuser un dossier fautif, et le dossier juste doit passer."""
    row = "| `{n}` | https://example.org/page | 13/12/2026 | à regarder |"
    good_doc = "\n".join(["# t", *[f"## {i}. s" for i in range(1, 8)], "https://example.org/page", *["x"] * 300])
    failures: list[str] = []

    def build(root: Path, *, heavy=False, wide=False, missing=False, orphan=False, no_code=False, dead=False, mail=False, few=False) -> list[str]:
        refs = root / "refs"
        refs.mkdir()
        names = [f"{i:02d}-a.webp" for i in range(1, (5 if few else 13))]
        for i, name in enumerate(names):
            if missing and i == 0:
                continue
            (refs / name).write_bytes(fake_webp(1700 if wide and i == 0 else 1440, 300_000 if heavy and i == 0 else 4_000))
        if orphan:
            (refs / "99-seule.webp").write_bytes(fake_webp(800, 4_000))
        (refs / "captures.md").write_text("\n".join(row.format(n=n) for n in names), encoding="utf-8")
        code = "" if no_code else ("404 |" if dead else "200 |")
        tail = "\nécrire à " + "quelqu.un" + "@" + "exemple.org" if mail else ""
        (refs / "sources.md").write_text(f"## Lues\n| https://example.org/page | {code} doc |{tail}\n", encoding="utf-8")
        (root / "doc.md").write_text(good_doc, encoding="utf-8")
        (root / "CHANTIERS.md").write_text("plan = admin-v3-recherche.md", encoding="utf-8")
        return run(refs, root / "doc.md", root / "CHANTIERS.md")

    cases = {
        "juste": ({}, None),
        "trop lourde": ({"heavy": True}, "pèse"),
        "trop large": ({"wide": True}, "de large"),
        "citée absente": ({"missing": True}, "absente"),
        "sans légende": ({"orphan": True}, "sans légende"),
        "trop peu": ({"few": True}, "légende 4 captures"),
        "sans code": ({"no_code": True}, "sans code HTTP"),
        "lien mort": ({"dead": True}, "2xx"),
        "adresse": ({"mail": True}, "adresse e-mail"),
    }
    for label, (flags, expected) in cases.items():
        with tempfile.TemporaryDirectory() as tmp:
            errors = build(Path(tmp), **flags)
        ok = (not errors) if expected is None else any(expected in e for e in errors)
        if not ok:
            failures.append(f"{label} : attendu {expected!r}, obtenu {errors}")
    for failure in failures:
        print("ÉCHEC auto-test —", failure)
    print(f"auto-test : {len(cases) - len(failures)}/{len(cases)}")
    return 1 if failures else 0


def main() -> int:
    if "--self-test" in sys.argv:
        return self_test()
    if "--live" in sys.argv:
        return live(REFS)
    errors = run(REFS, DOC, CHANTIERS)
    for error in errors:
        print("✗", error)
    if not errors:
        print("✓ admin-v3 : captures, sources, adresses et document conformes")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
