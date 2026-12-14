"""Vérifications du banc admin lot 5 : Playwright SANS fenêtre, 1440 et 390, les cinq pages du lot, la fiche et la palette.

Chaque page : 200 au propriétaire, 0 erreur console, 0 débordement horizontal, une capture pleine page.
Puis : la ligne Support de la vue d'ensemble (une seule sortie, vers Support : le lien Gmail filtré sur le
vrai sujet y vit depuis l'admin v3, vérifié par check_pages.py), le parcours des inscrits
(étapes en mots, barres, tableau par semaine), la table des travaux empilée à 390, la fiche (« Écrire »
et « Voir ses messages »), la palette (« Écrire à … » → lien, sans rien écrire). Non-propriétaire → 404
sur les cinq adresses (les sept : docs/plans/admin-v3-shell/bench/check_shell.py). Captures et rapport dans docs/plans/admin-lot-5/. Lancé par run.sh.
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
OTHER_ID = "00000000-0000-4000-8000-00000000a001"
VIEWPORTS = {1440: (1440, 900), 390: (390, 844)}
SUPPORT_INBOX = "https://mail.google.com/mail/u/0/#search/subject%3A%22Un%20souci%2C%20une%20id%C3%A9e%22"
PAGES = {
    "matin": "/admin",
    "comptes": "/admin/comptes",
    "fiche": f"/admin/comptes?compte={OTHER_ID}",
    "compte": f"/admin/comptes/{OTHER_ID}",
    "argent": "/admin/argent",
    "ia": "/admin/ia",
    "sante": "/admin/sante",
}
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


def watch(page: Page, errs: list[str], label: list[str]) -> None:
    page.on("console", lambda m: errs.append(f"{label[0]} console: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(f"{label[0]} pageerror: {e}"))


def overflow(page: Page) -> int:
    return page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")


def wide_elements(page: Page) -> list[str]:
    """Ce qui dépasse le viewport, pour dire d'où vient un débordement."""
    return page.evaluate(
        """() => [...document.querySelectorAll('body *')]
          .filter(e => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1
                    && !e.closest('.stats-scroll, .sr-only, [aria-hidden=true]'))
          .slice(0, 5).map(e => e.tagName.toLowerCase() + '.' + [...e.classList].join('.'))"""
    )


def matin_checks(page: Page, w: int) -> None:
    support = page.locator(".adm-support")
    # Admin v3, sidebar : la ligne garde UNE sortie, vers Support ; le lien Gmail (filtré sur le sujet) vit dans Support.
    links = support.locator("a")
    href = links.first.get_attribute("href") or ""
    check(f"Vue d’ensemble : la ligne Support a une seule sortie, vers Support ({w})", links.count() == 1 and href == "/admin/support", f"{links.count()} lien(s) · {href}")
    check(f"Vue d’ensemble : la ligne Support n’ouvre aucun nouvel onglet ({w})", support.locator("a[target=_blank]").count() == 0)
    check(f"Vue d’ensemble : pas de chiffre d’activation en tête ({w})", "activation" not in page.locator("main").inner_text().lower())


def argent_checks(page: Page, w: int) -> None:
    steps = page.locator(".adm-funnel li")
    labels = [t.split("\n")[0].strip() for t in steps.all_inner_texts()]
    check(
        f"Argent : parcours en six étapes ({w})",
        labels[:1] == ["Inscrits"] and len(labels) == 6,
        " · ".join(labels),
    )
    counts = [int(n) for n in steps.locator(".adm-funnel-n").all_inner_texts()]
    check(f"Argent : les inscrits en tête, aucune étape au-dessus ({w})", counts[:1] and counts[0] >= 9 and max(counts) == counts[0] and counts[2] >= 1, str(counts))
    bars = page.locator(".adm-funnel-bar").count()
    check(f"Argent : une barre par étape ({w})", bars == 6, str(bars))
    details = page.locator("details.adm-chart-table", has_text="Semaine par semaine")
    details.locator("summary").click()
    rows = details.locator("tbody tr").count()
    check(f"Argent : tableau par semaine ouvert ({w})", rows >= 5, f"{rows} semaines")
    spill = details.locator(".stats-scroll").evaluate("e => e.scrollHeight - e.clientHeight")
    check(f"Argent : tableau ouvert entier, sans boîte qui coupe ({w})", spill <= 0 or w == 1440, f"{spill} px")
    over = overflow(page)
    check(f"Argent : tableau ouvert sans débordement ({w})", over <= 0, f"{over} px {wide_elements(page) if over > 0 else ''}")
    section = page.locator("section", has=page.locator("#adm-money-funnel"))
    section.screenshot(path=str(OUT / f"argent-parcours-{w}.png"))


def jobs_checks(page: Page, w: int) -> None:
    table = page.locator(".adm-jobs:visible").first  # IA : au téléphone la table entière est cachée, c’est le pli qu’on voit.
    if table.count() == 0:
        check(f"IA : table des travaux présente ({w})", False)
        return
    if w == 390:
        head_hidden = table.locator("thead").evaluate("e => e.getBoundingClientRect().height <= 1")
        row = table.locator("tbody tr").first
        display = row.evaluate("e => getComputedStyle(e).display")
        check(f"IA : travaux en lignes empilées ({w})", head_hidden and display == "flex", f"thead caché={head_hidden}, tr={display}")
        scroll = table.evaluate("e => e.scrollWidth - e.clientWidth")
        check(f"IA : la table ne défile pas de côté ({w})", scroll <= 0, f"{scroll} px")
    table.screenshot(path=str(OUT / f"ia-travaux-{w}.png"))


def fiche_checks(page: Page, w: int) -> None:
    bar = page.locator(".acc-actbar")
    bar.wait_for(timeout=15000)
    write = bar.get_by_role("link", name="Écrire", exact=True)
    msgs = bar.get_by_role("link", name="Voir ses messages")
    check(f"fiche : Écrire = mailto ({w})", write.get_attribute("href") == f"mailto:{OTHER}", write.get_attribute("href") or "")
    mhref = msgs.get_attribute("href") or ""
    check(
        f"fiche : Voir ses messages = recherche Gmail, nouvel onglet ({w})",
        mhref == "https://mail.google.com/mail/u/0/#search/%22lea.martin%40example.org%22" and msgs.get_attribute("target") == "_blank",
        mhref,
    )
    page.locator(".acc-panel").screenshot(path=str(OUT / f"fiche-{w}.png"))


def palette_checks(page: Page, w: int) -> None:
    page.evaluate("document.activeElement?.blur()")
    page.keyboard.press("Control+k")
    page.locator(".apal").wait_for(state="visible", timeout=10000)
    page.keyboard.type("écrire")
    item = page.locator(".apal [cmdk-item]", has_text="Écrire à")
    item.first.wait_for(timeout=5000)
    check(f"palette : « Écrire à … » proposé ({w})", item.count() >= 1)
    page.keyboard.press("Enter")
    page.keyboard.type("lea")
    page.locator(".apal [cmdk-item]", has_text=OTHER).wait_for(timeout=10000)
    over = overflow(page)
    check(f"palette ouverte sans débordement ({w})", over <= 0, f"{over} px")
    page.screenshot(path=str(OUT / f"palette-ecrire-{w}.png"))
    # Entrée : la palette se ferme et suit le lien mailto (aucune navigation réelle en headless).
    # Le dernier `0` : sans lui, evaluate() appellerait la fonction renvoyée par l'expression.
    page.evaluate("window.__hrefs = []; window.open = (u) => { window.__hrefs.push(u); return null; }; 0")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.locator(".apal").wait_for(state="detached", timeout=5000)
    page.keyboard.press("Control+k")
    page.locator(".apal").wait_for(state="visible", timeout=10000)
    page.keyboard.type("voir les messages")
    page.keyboard.press("Enter")
    page.keyboard.type("lea")
    page.locator(".apal [cmdk-item]", has_text=OTHER).wait_for(timeout=10000)
    page.keyboard.press("Enter")
    page.locator(".apal").wait_for(state="detached", timeout=5000)
    opened = page.evaluate("window.__hrefs")
    check(
        f"palette : « Voir les messages de » ouvre Gmail dans un nouvel onglet ({w})",
        opened == ["https://mail.google.com/mail/u/0/#search/%22lea.martin%40example.org%22"],
        json.dumps(opened),
    )


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        exe = os.environ.get("KAIRO_BENCH_CHROMIUM")
        browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for w, size in VIEWPORTS.items():
            ctx = new_ctx(browser, size)
            login(ctx, OWNER)
            page = ctx.new_page()
            errs: list[str] = []
            label = [""]
            watch(page, errs, label)
            for key, path in PAGES.items():
                label[0] = f"{key}-{w}"
                before = len(errs)
                resp = page.goto(f"{APP}{path}", wait_until="networkidle")
                ok = bool(resp) and resp.status == 200
                check(f"{path} s’ouvre au propriétaire ({w})", ok, f"{resp.status if resp else None}")
                if not ok:
                    continue
                if key == "fiche":
                    page.locator(".acc-actbar").wait_for(timeout=15000)
                page.wait_for_timeout(300)
                over = overflow(page)
                check(f"{path} sans débordement ({w})", over <= 0, f"{over} px {wide_elements(page) if over > 0 else ''}")
                page.screenshot(path=str(OUT / f"{key}-{w}.png"), full_page=True)
                if key == "matin":
                    matin_checks(page, w)
                elif key == "argent":
                    argent_checks(page, w)
                elif key == "ia":
                    jobs_checks(page, w)
                elif key == "fiche":
                    fiche_checks(page, w)
                check(f"{path} sans erreur console ({w})", len(errs) == before, "; ".join(errs[before:])[:500])
            label[0] = f"palette-{w}"
            page.goto(f"{APP}/admin", wait_until="networkidle")
            before = len(errs)
            palette_checks(page, w)
            check(f"palette sans erreur console ({w})", len(errs) == before, "; ".join(errs[before:])[:500])
            report["errors"] += errs
            ctx.close()
        ctx = new_ctx(browser, VIEWPORTS[1440])
        login(ctx, OTHER)
        page = ctx.new_page()
        for key in ("matin", "comptes", "argent", "ia", "sante"):
            resp = page.goto(f"{APP}{PAGES[key]}", wait_until="networkidle")
            check(f"non-propriétaire : {PAGES[key]} → 404", bool(resp) and resp.status == 404, str(resp.status if resp else None))
        check("non-propriétaire : ni palette ni barre", page.locator(".apal-open, .adm-side, .adm-bar").count() == 0)
        ctx.close()
        browser.close()
    (OUT / "bench-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    failed = [c for c in report["checks"] if not c["ok"]]
    print(f"\n{len(report['checks']) - len(failed)}/{len(report['checks'])} vérifications passées")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
