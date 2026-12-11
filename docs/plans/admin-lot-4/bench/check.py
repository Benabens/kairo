"""Vérifications du banc admin lot 4 : Playwright SANS fenêtre, 1440 et 390, /admin/sante et la palette ⌘K.

0 erreur console, 0 débordement horizontal (page, puis palette ouverte), les six tâches et leur état,
« Rejouer » d'une cause et l'interrupteur (aperçu → confirmer, ou Échap qui replie), la palette au
clavier (⌘K → saisie → Entrée → aperçu → Échap), focus gardé dans la palette et rendu à l'ouverture,
temps d'ouverture, non-propriétaire → 404. Captures et rapport dans docs/plans/admin-lot-4/. Lancé par
run.sh.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import BrowserContext, Page, sync_playwright

SIM = os.environ["KAIRO_SIM_URL"]
APP = os.environ["KAIRO_BENCH_APP"]
OUT = Path(os.environ["KAIRO_BENCH_OUT"]).resolve()
OWNER = os.environ["KAIRO_OWNER_EMAIL"]
OTHER = "lea.martin@example.org"
VIEWPORTS = {1440: (1440, 900), 390: (390, 844)}
OPEN_BUDGET_MS = 150
report: dict = {"checks": [], "errors": [], "timings": {}}


def check(name: str, ok: bool, detail: str = "") -> None:
    report["checks"].append({"name": name, "ok": ok, "detail": detail})
    print(("OK   " if ok else "ÉCHEC ") + name + (f" — {detail}" if detail else ""))


def login(ctx: BrowserContext, email: str) -> None:
    page = ctx.new_page()
    page.goto(f"{APP}/login", wait_until="networkidle")
    page.get_by_label("Adresse email").fill(email)
    page.get_by_role("button", name="Recevoir un lien et un code").click()
    page.wait_for_selector(".login-msg", timeout=20000)
    with urllib.request.urlopen(f"{SIM}/__mailbox") as r:
        mails = [m for m in json.load(r) if m["to"] == email]
    link = mails[-1]["link"]
    page.goto(link, wait_until="networkidle")
    page.locator("form button[type=submit]").first.click()
    page.wait_for_url(lambda u: "/auth/" not in u, timeout=20000)
    page.wait_for_load_state("networkidle")
    landed = page.url
    page.close()
    if "/login" in landed:
        raise SystemExit(f"connexion de {email} refusée : lien {link.split('?')[0]} → {landed}")


def new_ctx(browser, size) -> BrowserContext:
    ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, bypass_csp=True)
    ctx.route("**/_vercel/**", lambda route: route.fulfill(status=204, body=""))
    return ctx


def watch(page: Page, label: str) -> list[str]:
    errs: list[str] = []
    page.on("console", lambda m: errs.append(f"{label} console: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(f"{label} pageerror: {e}"))
    return errs


def overflow(page: Page) -> int:
    return page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")


def focus_inside(page: Page, selector: str) -> bool:
    return page.evaluate(f"!!document.activeElement && !!document.activeElement.closest({json.dumps(selector)})")


def sante_checks(page: Page, w: int) -> None:
    rows = page.locator(".hs-tasks tbody tr")
    labels = [t.strip() for t in rows.locator("th").all_inner_texts()]
    check(
        f"six tâches du jour ({w})",
        labels == ["Recherche d’offres", "Passes de la journée", "Résumé du matin", "Sauvegarde", "Veille des modèles", "Contrôle horaire"],
        " · ".join(labels),
    )
    backup = rows.nth(3).inner_text()
    others = [rows.nth(i).inner_text() for i in (0, 1, 2, 4, 5)]
    check(f"Sauvegarde en retard, les autres à l’heure ({w})", "En retard" in backup and all("À l’heure" in o for o in others), backup.replace("\n", " "))
    reading = page.locator(".hs-reading").inner_text()
    check(f"phrase de tête ({w})", reading.startswith("À regarder : Sauvegarde en retard"), reading)
    check(f"échecs par cause ({w})", page.locator(".hs-causes li").count() >= 3, page.locator(".hs-causes").inner_text().replace("\n", " · "))
    check(f"marge : 62 % et le trait du cycle ({w})", "62" in page.locator(".hs-margin").inner_text() and page.locator(".hs-meter-pace").count() == 2)
    if w == 1440:
        check("courrier coupé, avec sa raison", "quota Gmail atteint" in page.locator(".hs-switches").inner_text())
    support = page.locator("#hs-deletions").locator("xpath=../..").inner_text()
    check(f"suppressions : en cours et arrêtée ({w})", "En cours" in support and "Arrêtée" in support, support.replace("\n", " · ")[:200])
    check(f"suspendu avec sa raison ({w})", "paiements contestés" in page.locator("#hs-blocked").locator("xpath=../..").inner_text())
    sentry = page.locator("a.hs-out").get_attribute("href") or ""
    check(f"Sentry : un lien, sans jeton ({w})", sentry.startswith("https://benabens.sentry.io/") and "token" not in sentry, sentry)

    # Interrupteur : l'aperçu s'ouvre, Échap le replie et rend le focus au bouton.
    # À 1440 le courrier est coupé (données du banc) ; à 390, rallumé par le passage à 1440.
    verb = "Rallumer" if w == 1440 else "Couper"
    trigger = page.locator(".hs-switches li", has_text="Courrier").get_by_role("button", name=f"{verb}…")
    trigger.click()
    confirm = page.locator(".hs-switches .hs-confirm")
    preview = confirm.inner_text()
    check(f"interrupteur : aperçu avant d’agir ({w})", f"{verb} la lecture du courrier" in preview, preview.replace("\n", " · "))
    page.screenshot(path=str(OUT / f"sante-{w}-apercu.png"), full_page=False, clip=_clip(page, ".hs-switches", w))
    page.keyboard.press("Escape")
    check(
        f"interrupteur : Échap replie, focus rendu ({w})",
        confirm.count() == 0 and page.evaluate("document.activeElement?.textContent?.trim()") == f"{verb}…",
    )
    if w == 1440:
        # Sur la base LOCALE seulement : rallumer le courrier, puis rejouer une cause.
        trigger.click()
        page.locator(".hs-switches .hs-confirm").get_by_role("button", name="Rallumer", exact=True).click()
        page.locator(".hs-switches + .hs-result, .hs-result").first.wait_for(timeout=15000)
        res = page.locator(".hs-result").first.inner_text()
        check("interrupteur : confirmé, effet dit", res.startswith("Rallumé"), res)
        page.wait_for_load_state("networkidle")
        check("interrupteur : la page relue le montre allumé", "Coupé" not in page.locator(".hs-switches").inner_text())
        first = page.locator(".hs-causes li").first
        first.get_by_role("button", name="Rejouer").click()
        prev = page.locator(".hs-causes .hs-confirm p").inner_text()
        check("rejouer une cause : aperçu chiffré", "repartent en file" in prev or "repart en file" in prev, prev)
        page.locator(".hs-causes .hs-confirm").get_by_role("button").first.click()
        page.locator(".hs-causes ~ .hs-result").wait_for(timeout=20000)
        done = page.locator(".hs-causes ~ .hs-result").inner_text()
        check("rejouer une cause : résultat dit", "remis en file" in done or "Aucun travail" in done, done)


def _clip(page: Page, selector: str, w: int) -> dict:
    box = page.locator(selector).bounding_box() or {"x": 0, "y": 0, "width": w, "height": 400}
    return {"x": 0, "y": max(0, box["y"] - 80), "width": VIEWPORTS[w][0], "height": min(VIEWPORTS[w][1], box["height"] + 260)}


def open_palette(page: Page, how: str) -> float:
    t0 = time.perf_counter()
    if how == "keys":
        page.keyboard.press("Control+k")
    else:
        page.locator(".apal-open").click()
    page.locator(".apal").wait_for(state="visible", timeout=10000)
    return (time.perf_counter() - t0) * 1000


def palette_checks(page: Page, w: int) -> None:
    page.evaluate("document.activeElement?.blur()")
    first = open_palette(page, "keys")
    check(f"palette : ⌘K l’ouvre ({w})", page.locator(".apal input").evaluate("e => e === document.activeElement"))
    page.keyboard.press("Escape")
    page.locator(".apal").wait_for(state="detached")
    warm = open_palette(page, "keys")
    report["timings"][f"palette-{w}"] = {"first_ms": round(first), "warm_ms": round(warm)}
    check(f"palette : ouverture ≤ {OPEN_BUDGET_MS} ms ({w})", warm <= OPEN_BUDGET_MS, f"1re {first:.0f} ms (chargement compris), ensuite {warm:.0f} ms")
    over = overflow(page)
    check(f"palette ouverte sans débordement ({w})", over <= 0, f"{over} px")
    page.screenshot(path=str(OUT / f"palette-{w}.png"))

    # Le chemin au clavier : une action sur un compte, puis le compte, puis l'aperçu.
    page.keyboard.type("suspendre")
    page.keyboard.press("Enter")
    scope = page.locator(".apal-scope").inner_text()
    check(f"palette : l’action demande le compte ({w})", "choisis le compte" in scope, scope)
    page.keyboard.type("lea")
    page.locator(".apal [cmdk-item]", has_text="lea.martin@example.org").wait_for(timeout=10000)
    page.screenshot(path=str(OUT / f"palette-{w}-compte.png"))
    page.keyboard.press("Enter")
    title = page.locator(".apal-title")
    title.wait_for(timeout=5000)
    check(f"palette : Entrée → aperçu ({w})", title.inner_text() == "Suspendre lea.martin@example.org", title.inner_text())
    check(f"palette : le bouton de confirmation a le focus ({w})", page.evaluate("document.activeElement?.textContent?.trim()") == "Suspendre")
    page.screenshot(path=str(OUT / f"palette-{w}-apercu.png"))
    for _ in range(6):
        page.keyboard.press("Tab")
    check(f"palette : Tab reste dans la palette ({w})", focus_inside(page, ".apal"))
    page.keyboard.press("Escape")
    check(f"palette : Échap revient à la liste ({w})", page.locator(".apal input").count() == 1 and page.locator(".apal-title").count() == 0)
    page.keyboard.press("Escape")
    page.locator(".apal").wait_for(state="detached", timeout=5000)
    check(f"palette : Échap la ferme ({w})", page.locator(".apal").count() == 0)

    # Ouverte au bouton : le focus revient au bouton.
    open_palette(page, "click")
    page.keyboard.press("Escape")
    page.locator(".apal").wait_for(state="detached", timeout=5000)
    check(f"palette : focus rendu au bouton ({w})", page.evaluate("document.activeElement?.classList.contains('apal-open')"))


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        exe = os.environ.get("KAIRO_BENCH_CHROMIUM")
        browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for w, size in VIEWPORTS.items():
            ctx = new_ctx(browser, size)
            login(ctx, OWNER)
            page = ctx.new_page()
            errs = watch(page, f"sante-{w}")
            resp = page.goto(f"{APP}/admin/sante", wait_until="networkidle")
            ok = bool(resp) and resp.status == 200 and page.url.endswith("/admin/sante")
            check(f"/admin/sante s'ouvre au propriétaire ({w})", ok, f"{resp.status if resp else None} {page.url}")
            if ok:
                page.wait_for_timeout(300)
                over = overflow(page)
                check(f"/admin/sante sans débordement ({w})", over <= 0, f"{over} px")
                page.screenshot(path=str(OUT / f"sante-{w}.png"), full_page=True)
                sante_checks(page, w)
                page.goto(f"{APP}/admin/sante", wait_until="networkidle")
                palette_checks(page, w)
                check(f"/admin/sante sans erreur console ({w})", not errs, "; ".join(errs)[:500])
                report["errors"] += errs
            ctx.close()
        ctx = new_ctx(browser, VIEWPORTS[1440])
        login(ctx, OTHER)
        page = ctx.new_page()
        resp = page.goto(f"{APP}/admin/sante", wait_until="networkidle")
        check("non-propriétaire : /admin/sante → 404", bool(resp) and resp.status == 404, str(resp.status if resp else None))
        check("non-propriétaire : pas de palette", page.locator(".apal-open").count() == 0)
        ctx.close()
        browser.close()
    (OUT / "bench-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    failed = [c for c in report["checks"] if not c["ok"]]
    print(f"\n{len(report['checks']) - len(failed)}/{len(report['checks'])} vérifications passées")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
