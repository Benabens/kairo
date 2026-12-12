"""Le pli des travaux dans les DEUX onglets qui les listent, IA et Santé (Playwright SANS fenêtre, 1440 et 390).

Lancé par le banc du lot 5, sur la même app et les mêmes données :
  KAIRO_BENCH_OUT=/tmp/ia-deps KAIRO_BENCH_EXTRA=$PWD/docs/plans/admin-ia-deps/jobs_fold_check.py \\
    docs/plans/admin-lot-5/bench/run.sh
`KAIRO_SHOT=avant` : photographie l'ancien code sans rien vérifier. Captures : $KAIRO_BENCH_OUT/<onglet>-travaux-<l>-<avant|apres>.png.

Rien ne dépend des classes du pli : on compte les lignes VISIBLES, on lit le libellé, on ouvre au clavier. La référence
est la table entière à 1440 ; le libellé est comparé aux états des lignes qu'il cachait.
"""

from __future__ import annotations

import os
import re
import sys

from check import APP, OUT, OWNER, VIEWPORTS, check, login, new_ctx, overflow, report, watch
from playwright.sync_api import Page, sync_playwright

SHOT = os.environ.get("KAIRO_SHOT", "apres")
if SHOT not in ("avant", "apres"):
    raise SystemExit(f"KAIRO_SHOT={SHOT} : « avant » ou « apres »")
AFTER = SHOT == "apres"
TABS = (("ia", "adm-jobs"), ("sante", "hs-jobs"))
full: dict[str, list[str]] = {}


def contents(rows) -> list[str]:
    """Le texte de chaque ligne, indépendant de la mise en page et de l'heure qui passe, trié."""
    return sorted(re.sub(r"\s+|il y a \d+ (?:min|h|j)", "", t) for t in rows.all_text_contents())


def label_counts(label: str, rest: int) -> tuple[int, int]:
    """(échecs, bloqués) que le libellé annonce cachés."""
    if "tous en échec" in label:
        return rest, 0
    if "tous bloqués" in label:
        return 0, rest
    m = re.search(r": (\d+) en échec, (\d+) bloqués?$", label)
    return (int(m[1]), int(m[2])) if m else (-1, -1)


def jobs(page: Page, tab: str, heading: str, w: int) -> None:
    page.goto(f"{APP}/admin/{tab}", wait_until="networkidle")
    part = page.locator("section", has=page.locator(f"#{heading}"))
    rows = part.locator("tbody tr:visible")
    part.screenshot(path=str(OUT / f"{tab}-travaux-{w}-{SHOT}.png"))
    if not AFTER:
        return
    summary = part.locator("summary:visible")
    if w == 1440:
        full[tab] = contents(rows)
        check(f"{tab} 1440 : la table entière, sans pli", len(full[tab]) > 4 and summary.count() == 0, f"{len(full[tab])} lignes")
        return
    total = len(full[tab])
    shown = rows.count()
    check(f"{tab} 390 : trois travaux puis un pli", shown == 3 and summary.count() == 1, f"{shown} visibles sur {total}")
    if summary.count() != 1:
        return
    label = summary.inner_text().strip()
    summary.focus()
    page.keyboard.press("Enter")  # Le pli est natif : il s'ouvre au clavier.
    check(f"{tab} 390 : pli ouvert, tous les travaux, une fois chacun", contents(rows) == full[tab], f"{rows.count()} sur {total}")
    stacked = part.locator(".adm-jobs:visible").evaluate_all(
        "els => els.map(e => [e.scrollWidth - e.clientWidth, getComputedStyle(e.querySelector('tbody tr')).display])"
    )
    ok = len(stacked) == 2 and all(spill <= 0 and display == "flex" for spill, display in stacked)
    check(f"{tab} 390 : les deux listes empilées, sans défilement de côté", ok, str(stacked))
    hidden = rows.all_inner_texts()[shown:]
    stuck = sum("Bloqué" in t for t in hidden)
    ok = label.startswith(f"Voir les {total - 3} autres") and label_counts(label, len(hidden)) == (len(hidden) - stuck, stuck)
    check(f"{tab} 390 : le libellé compte ce qu'il cache", ok, f"« {label} » pour {len(hidden) - stuck} en échec, {stuck} bloqués")
    check(f"{tab} 390 : pli ouvert sans débordement", overflow(page) <= 0)
    part.screenshot(path=str(OUT / f"{tab}-travaux-ouvert-390-{SHOT}.png"))


def main() -> int:
    report["checks"].clear()
    with sync_playwright() as p:
        exe = os.environ.get("KAIRO_BENCH_CHROMIUM")
        browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for w, size in sorted(VIEWPORTS.items(), reverse=True):  # 1440 d'abord : il donne le total.
            ctx = new_ctx(browser, size)
            login(ctx, OWNER)
            page = ctx.new_page()
            errs: list[str] = []
            watch(page, errs, [str(w)])
            for tab, heading in TABS:
                jobs(page, tab, heading, w)
            if AFTER:
                check(f"pli des travaux : aucune erreur console ({w})", not errs, "; ".join(errs)[:500])
            ctx.close()
        browser.close()
    failed = [c for c in report["checks"] if not c["ok"]]
    print(f"\n{len(report['checks']) - len(failed)}/{len(report['checks'])} vérifications du pli passées")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
