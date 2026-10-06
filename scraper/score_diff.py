"""Photographie des scores avant un re-scoring, puis bilan des mouvements.

    uv run python score_diff.py snapshot /tmp/kairo-scores-before.json
    uv run python score_diff.py compare  /tmp/kairo-scores-before.json     # après le rescore

Le bilan répond aux questions de Ben après un changement de profil : combien
d'offres renotées, combien de mouvements significatifs (≥ 10 points), ce qui
monte et descend le plus, et par famille de titre — les postes new-grad /
graduate / PhD tombent-ils, les stages remontent-ils ? Aucune écriture en base.
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
from collections import defaultdict
from pathlib import Path

from dotenv import load_dotenv

import db
import personal

ROOT = Path(__file__).resolve().parent
_PAGE = 1000
_SELECT = "id,title,company,kind,space,score,score_version,rule_action"
SIGNIFICANT = 10
FAMILIES: list[tuple[str, re.Pattern[str]]] = [
    ("PhD", re.compile(r"\bphd\b|doctora|\bph\.d", re.I)),
    (
        "New grad / graduate 2027",
        re.compile(
            r"new[\s-]?grad|graduate\b|early careers?|entry[\s-]level|university grad", re.I
        ),
    ),
    (
        "Stage / intern",
        re.compile(
            r"\bintern(ship|s)?\b|\bstage\b|stagiaire|co-?op\b|working student|werkstudent|praktik",
            re.I,
        ),
    ),
    (
        "Senior / lead",
        re.compile(r"\bsenior\b|\bsr\.?\b|\blead\b|\bstaff\b|principal|manager|director", re.I),
    ),
]


def fetch_scores(client) -> dict[str, dict]:
    rows: dict[str, dict] = {}
    offset = 0
    while True:
        page = (
            client.table(personal.VIEW)
            .select(_SELECT)
            .or_(personal.NOT_DROPPED)
            .order("id")
            .range(offset, offset + _PAGE - 1)
            .execute()
            .data
        )
        for r in page:
            rows[r["id"]] = r
        offset += len(page)
        if len(page) < _PAGE:
            return rows


def family_of(title: str, kind: str) -> str:
    for name, rx in FAMILIES:
        if rx.search(title or ""):
            return name
    return "Stage / intern" if kind == "internship" else "Autre"


def compare(before: dict[str, dict], after: dict[str, dict]) -> str:
    moved: list[tuple[dict, int, int]] = []
    for oid, b in before.items():
        a = after.get(oid)
        if a is None or a.get("score") is None or b.get("score") is None:
            continue
        if a.get("score_version") != b.get("score_version"):
            moved.append((a, int(b["score"]), int(a["score"])))
    if not moved:
        return "Aucune offre renotée depuis la photo."
    deltas = [na - nb for _, nb, na in moved]
    up = sum(1 for d in deltas if d > 0)
    down = sum(1 for d in deltas if d < 0)
    sig_up = sum(1 for d in deltas if d >= SIGNIFICANT)
    sig_down = sum(1 for d in deltas if d <= -SIGNIFICANT)
    lines = [
        f"Renotées : {len(moved)} · moyenne {statistics.mean(nb for _, nb, _ in moved):.1f} → "
        f"{statistics.mean(na for _, _, na in moved):.1f} · "
        f"↑ {up} / ↓ {down} / = {len(moved) - up - down} · "
        f"mouvements ≥ {SIGNIFICANT} pts : {sig_up} hausses, {sig_down} baisses",
    ]
    old90 = [(r, nb, na) for r, nb, na in moved if nb >= 90]
    new90 = sum(1 for _, _, na in moved if na >= 90)
    lines.append(
        f"Anciens 90+ : {len(old90)}, dont "
        f"{sum(1 for _, _, na in old90 if na >= 90)} toujours 90+ · "
        f"90+ après : {new90}"
    )
    fam: dict[str, list[tuple[int, int]]] = defaultdict(list)
    for r, nb, na in moved:
        fam[family_of(r.get("title") or "", r.get("kind") or "")].append((nb, na))
    lines.append("\nPar famille de titre (moyenne avant → après, part ≥ 70 avant → après) :")
    for name in [*(n for n, _ in FAMILIES), "Autre"]:
        pairs = fam.get(name)
        if not pairs:
            continue
        mb = statistics.mean(p[0] for p in pairs)
        ma = statistics.mean(p[1] for p in pairs)
        sb = sum(1 for p in pairs if p[0] >= 70) / len(pairs) * 100
        sa = sum(1 for p in pairs if p[1] >= 70) / len(pairs) * 100
        lines.append(
            f"  {name:<26} {len(pairs):>5}  {mb:5.1f} → {ma:5.1f}   {sb:4.0f} % → {sa:4.0f} %"
        )
    for label, key in (
        ("Plus fortes hausses", lambda x: -(x[2] - x[1])),
        ("Plus fortes baisses", lambda x: x[2] - x[1]),
    ):
        lines.append(f"\n{label} :")
        for r, nb, na in sorted(moved, key=key)[:8]:
            title = " ".join((r.get("title") or "").split())[:52]
            lines.append(f"  {nb:>3} → {na:<3}  {(r.get('company') or '')[:18]:<18} {title}")
    return "\n".join(lines)


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="Photo des scores / bilan d'un re-scoring.")
    ap.add_argument("action", choices=["snapshot", "compare"])
    ap.add_argument("path", type=Path)
    args = ap.parse_args()
    client = db.get_client()
    if args.action == "snapshot":
        rows = fetch_scores(client)
        args.path.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
        scored = sum(1 for r in rows.values() if r.get("score") is not None)
        print(f"Photo : {len(rows)} offres (hors écartées), {scored} notées → {args.path}")
        return
    before = json.loads(args.path.read_text(encoding="utf-8"))
    print(compare(before, fetch_scores(client)))


if __name__ == "__main__":
    main()
