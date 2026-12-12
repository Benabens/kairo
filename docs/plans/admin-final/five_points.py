"""Derniers détails de /admin : les cinq points, mesurés et photographiés (Playwright SANS fenêtre, 1440 et 390).

Lancé par le banc du lot 5, sur la même app et les mêmes données :
  KAIRO_BENCH_OUT=/tmp/admin-final KAIRO_BENCH_EXTRA=$PWD/docs/plans/admin-final/five_points.py \\
    docs/plans/admin-lot-5/bench/run.sh
`KAIRO_SHOT=avant` : photographie l'ancien code sans rien vérifier. Captures : $KAIRO_BENCH_OUT/<point>-<avant|apres>.png.
"""

from __future__ import annotations

import os
import sys

from check import APP, OTHER, OUT, OWNER, VIEWPORTS, check, login, new_ctx, overflow, report, watch
from playwright.sync_api import Page, sync_playwright

SHOT = os.environ.get("KAIRO_SHOT", "apres")
AFTER = SHOT == "apres"

# Filets entre le titre d'une section et la première ligne de sa liste : bords visibles de la tête et de la liste.
RULES = """() => [...document.querySelectorAll('.adm-am-head + .adm-rows')].map(ul => {
  const on = (e, side) => parseFloat(getComputedStyle(e)[`border${side}Width`]) > 0 ? 1 : 0;
  return on(ul.previousElementSibling, 'Bottom') + on(ul, 'Top');
})"""

# Contraste réel (le navigateur peint les couleurs, fond composé compris) du texte et du filet de la ligne choisie.
CONTRAST = """() => {
  const item = document.querySelector('.apal [cmdk-item][data-selected=true]');
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true });
  const paint = (...colors) => { g.clearRect(0, 0, 1, 1); for (const k of colors) { g.fillStyle = k; g.fillRect(0, 0, 1, 1); } return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const lum = (p) => { const [r, v, b] = p.map(x => x / 255).map(x => x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * v + .0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
  const box = getComputedStyle(document.querySelector('.apal')).backgroundColor;
  const s = getComputedStyle(item);
  const row = paint(box, s.backgroundColor);
  const ring = s.boxShadow.includes('inset') ? s.boxShadow.replace(/ 0px.*$/, '') : null;
  const texts = [item, ...item.querySelectorAll('span')].map(e => ratio(paint(getComputedStyle(e).color), row));
  return { text: Math.min(...texts), ring: ring ? ratio(paint(box, ring), paint(box)) : 0, n: document.querySelectorAll('.apal [cmdk-item][data-selected=true]').length, label: item.innerText };
}"""


def verify(name: str, ok: bool, detail: str = "") -> None:
    if AFTER:
        check(name, ok, detail)


def shot(target, name: str) -> None:
    target.screenshot(path=str(OUT / f"{name}-{SHOT}.png"))


def section(page: Page, heading: str):
    return page.locator("section", has=page.locator(f"#{heading}"))


def matin(page: Page, w: int) -> None:
    page.goto(f"{APP}/admin", wait_until="networkidle")
    titles = page.locator("main").inner_text()
    verify(f"1. l’état vient avant le travail ({w})", "Bloqué : notation des offres (" in titles and "offres bloqué" not in titles and "offres en échec" not in titles)
    verify(f"1. Ce matin sans débordement ({w})", overflow(page) <= 0)
    shot(page.locator("section", has=page.locator("[class*=adm-treat]")).first, f"1-accord-{w}")


def filets(page: Page, w: int) -> None:
    for tab, heading in (("ia", "adm-ai-cap"), ("sante", "hs-switches")):
        page.goto(f"{APP}/admin/{tab}", wait_until="networkidle")
        rules = page.evaluate(RULES)
        verify(f"2. {tab} : un seul filet sous chaque titre de liste ({w})", bool(rules) and set(rules) == {1}, str(rules))
        shot(section(page, heading), f"2-filet-{tab}-{w}")


def suppressions(page: Page, w: int) -> None:
    page.goto(f"{APP}/admin/sante", wait_until="networkidle")
    lines = [t.strip() for t in section(page, "hs-deletions").inner_text().split("\n") if t.strip()]
    bad = [t for t in lines if t.startswith("·") or t.endswith("·")]
    verify(f"3. Suppressions : aucun séparateur orphelin ({w})", "demandée par la personne" in lines and not bad, str(bad))
    shot(section(page, "hs-deletions"), f"3-separateur-{w}")


def palette(page: Page, w: int) -> None:
    page.goto(f"{APP}/admin", wait_until="networkidle")
    page.evaluate("document.activeElement?.blur()")
    page.keyboard.press("Control+k")
    page.locator(".apal [cmdk-item]").first.wait_for(timeout=10000)
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(100)
    if AFTER:
        keys = page.evaluate(CONTRAST)
        verify(f"4. clavier : une ligne choisie, texte ≥ 4,5 et filet ≥ 2 ({w})", keys["n"] == 1 and keys["text"] >= 4.5 and keys["ring"] >= 2, str(keys))
    shot(page.locator(".apal"), f"4-palette-{w}")
    page.locator(".apal [cmdk-item]").nth(3).hover()
    page.wait_for_timeout(100)
    if AFTER:
        mouse = page.evaluate(CONTRAST)
        verify(f"4. souris : la même marque sur la ligne survolée ({w})", mouse["n"] == 1 and mouse["label"] != keys["label"] and mouse["ring"] == keys["ring"], str(mouse))
        page.keyboard.type("lea")
        page.locator(".apal [cmdk-item]", has_text=OTHER).hover()
        page.wait_for_timeout(100)
        named = page.evaluate(CONTRAST)
        verify(f"4. compte choisi : le nom reste lisible ({w})", named["text"] >= 4.5, str(named))


def travaux(page: Page, w: int) -> None:
    page.goto(f"{APP}/admin/sante", wait_until="networkidle")
    part = section(page, "hs-jobs")
    total = part.locator(".adm-jobs-wide tbody tr").count() if AFTER else 0
    visible = part.locator("tbody tr:visible")
    if w == 390:
        shot(part, "5-travaux-390")
        if not AFTER:
            return
        label = part.locator("summary").inner_text()
        verify("5. 390 : trois travaux, le pli compte le reste et les échecs", visible.count() == 3 and f"{total - 3} autres" in label and "en échec" in label, label)
        # Au clavier : le pli est natif.
        part.locator("summary").focus()
        page.keyboard.press("Enter")
        verify("5. 390 : le pli ouvert (clavier) montre tous les travaux", visible.count() == total, f"{visible.count()} sur {total}")
        verify("5. 390 : pli ouvert sans débordement", overflow(page) <= 0)
        shot(part, "5-travaux-ouvert-390")
    else:
        verify("5. 1440 : la table entière, sans pli", visible.count() == total and total > 4 and not part.locator("summary").is_visible(), f"{visible.count()} sur {total}")


def main() -> int:
    report["checks"].clear()
    with sync_playwright() as p:
        exe = os.environ.get("KAIRO_BENCH_CHROMIUM")
        browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for w, size in VIEWPORTS.items():
            ctx = new_ctx(browser, size)
            login(ctx, OWNER)
            page = ctx.new_page()
            errs: list[str] = []
            watch(page, errs, [str(w)])
            for step in (matin, filets, suppressions, palette, travaux):
                step(page, w)
            verify(f"aucune erreur console ({w})", not errs, "; ".join(errs)[:500])
            ctx.close()
        browser.close()
    failed = [c for c in report["checks"] if not c["ok"]]
    print(f"\n{len(report['checks']) - len(failed)}/{len(report['checks'])} vérifications des cinq points passées")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
