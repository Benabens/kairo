"""Vérifications du banc admin lot 3 : Playwright SANS fenêtre, 1440 et 390, /admin/argent et /admin/ia.

0 erreur console, 0 débordement horizontal, courbe lue au survol et au clavier, « Ce qui a changé »
qui déplie les comptes, « Détail des paiements » sans Stripe, non-propriétaire → 404. Captures et
rapport dans docs/plans/admin-lot-3/. Lancé par run.sh.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import BrowserContext, Page, sync_playwright

SIM = os.environ["KAIRO_SIM_URL"]
APP = os.environ["KAIRO_BENCH_APP"]
OUT = Path(os.environ["KAIRO_BENCH_OUT"]).resolve()
OWNER = os.environ["KAIRO_OWNER_EMAIL"]
OTHER = "lea.martin@example.org"
VIEWPORTS = {1440: (1440, 900), 390: (390, 844)}
report: dict = {"checks": [], "errors": []}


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
    # Le lien ouvre une page de confirmation (un antivirus qui suit le lien ne consomme rien) : on clique.
    page.locator("form button[type=submit]").first.click()
    page.wait_for_url(lambda u: "/auth/" not in u, timeout=20000)
    page.wait_for_load_state("networkidle")
    landed = page.url
    page.close()
    if "/login" in landed:
        raise SystemExit(f"connexion de {email} refusée : lien {link.split('?')[0]} → {landed}")


def new_ctx(browser, size) -> BrowserContext:
    ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, bypass_csp=True)
    # Le script de mesure de Vercel n'existe pas hors Vercel : coupé, comme au lot 1.
    ctx.route("**/_vercel/**", lambda route: route.fulfill(status=204, body=""))
    return ctx


def watch(page: Page, label: str) -> list[str]:
    errs: list[str] = []
    page.on("console", lambda m: errs.append(f"{label} console: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(f"{label} pageerror: {e}"))
    return errs


def overflow(page: Page) -> int:
    return page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")


def chart_checks(page: Page, w: int) -> None:
    svg = page.locator(".adm-chart-plot svg")
    box = svg.bounding_box()
    check(f"courbe à sa vraie largeur ({w})", bool(box) and abs(float(svg.get_attribute("width") or 0) - box["width"]) < 1)
    # Le semis laisse un jour seul entre deux trous : il doit être dessiné (un point), pas disparaître.
    check(f"jour isolé dessiné en point ({w})", page.locator(".adm-chart-lone").count() == 1)
    page.mouse.move(box["x"] + box["width"] * 0.6, box["y"] + 80)
    tip = page.locator(".adm-chart-tip")
    hovered = tip.inner_text() if tip.count() else ""
    check(f"survol : la valeur du jour ({w})", "€" in hovered, hovered.replace("\n", " · "))
    page.screenshot(path=str(OUT / f"argent-{w}-survol.png"), clip={"x": 0, "y": max(0, box["y"] - 60), "width": VIEWPORTS[w][0], "height": box["height"] + 160})
    page.mouse.move(0, 0)
    svg.focus()
    page.keyboard.press("End")
    end = tip.inner_text() if tip.count() else ""
    page.keyboard.press("Home")
    home = tip.inner_text() if tip.count() else ""
    page.keyboard.press("ArrowRight")
    right = tip.inner_text() if tip.count() else ""
    live = page.locator(".adm-chart-plot [aria-live]").inner_text()
    check(
        f"clavier : Fin, Début, flèche ({w})",
        "€" in end and "€" in home and end != home and right != home and live != "",
        f"Fin={end!r} Début={home!r} → {right!r}",
    )
    page.keyboard.press("Escape")
    check(f"Échap efface la lecture ({w})", page.locator(".adm-chart-tip").count() == 0)


def money_checks(page: Page, w: int) -> None:
    page.get_by_role("button", name="Voir les comptes : départs").click()
    # Ouvert, le bouton devient « Masquer » : on le retrouve par le panneau qu'il commande.
    btn = page.locator('button[aria-controls="adm-moves-churn"]')
    panel = page.locator("#adm-moves-churn")
    text = panel.inner_text()
    links = panel.locator("a")
    link = (links.first.get_attribute("href") or "") if links.count() else ""
    check(
        f"« Départs » déplie les comptes ({w})",
        btn.get_attribute("aria-expanded") == "true" and "Compte supprimé" in text and link.startswith("/admin/comptes/"),
        text.replace("\n", " · "),
    )
    page.locator(".adm-fold summary").click()
    # « Lecture chez Stripe… » d'abord : on attend la réponse, pas le message de chargement.
    page.locator(".adm-fold-body p", has_not_text="Lecture").first.wait_for(timeout=15000)
    msg = page.locator(".adm-fold-body").inner_text()
    check(f"détail des paiements sans Stripe ({w})", "Stripe n’est pas branché" in msg, msg)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        # Sans fenêtre ; KAIRO_BENCH_CHROMIUM : un headless-shell déjà en cache si la version attendue manque.
        exe = os.environ.get("KAIRO_BENCH_CHROMIUM")
        browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for w, size in VIEWPORTS.items():
            ctx = new_ctx(browser, size)
            login(ctx, OWNER)
            for tab in ("argent", "ia"):
                page = ctx.new_page()
                errs = watch(page, f"{tab}-{w}")
                resp = page.goto(f"{APP}/admin/{tab}", wait_until="networkidle")
                ok = bool(resp) and resp.status == 200 and page.url.endswith(f"/admin/{tab}")
                check(f"/admin/{tab} s'ouvre au propriétaire ({w})", ok, f"{resp.status if resp else None} {page.url}")
                if not ok:
                    continue
                page.wait_for_timeout(300)
                over = overflow(page)
                check(f"/admin/{tab} sans débordement ({w})", over <= 0, f"{over} px")
                page.screenshot(path=str(OUT / f"{tab}-{w}.png"), full_page=True)
                if tab == "argent":
                    chart_checks(page, w)
                    money_checks(page, w)
                    page.screenshot(path=str(OUT / f"argent-{w}-deplie.png"), full_page=True)
                    check(f"/admin/argent sans débordement une fois déplié ({w})", overflow(page) <= 0)
                if tab == "ia":
                    loss = page.locator(".adm-costly .adm-loss").first.bounding_box()
                    check(f"« en perte » visible sans défiler ({w})", bool(loss) and loss["x"] + loss["width"] <= size[0], str(loss))
                check(f"/admin/{tab} sans erreur console ({w})", not errs, "; ".join(errs)[:500])
                report["errors"] += errs
                page.close()
            ctx.close()
        ctx = new_ctx(browser, VIEWPORTS[1440])
        login(ctx, OTHER)
        page = ctx.new_page()
        for tab in ("argent", "ia"):
            resp = page.goto(f"{APP}/admin/{tab}", wait_until="networkidle")
            check(f"non-propriétaire : /admin/{tab} → 404", bool(resp) and resp.status == 404, str(resp.status if resp else None))
        ctx.close()
        browser.close()
    (OUT / "bench-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    failed = [c for c in report["checks"] if not c["ok"]]
    print(f"\n{len(report['checks']) - len(failed)}/{len(report['checks'])} vérifications passées")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
