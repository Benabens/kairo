"""Appels `admin_*` par page, au chargement entier : le même relevé sur n'importe quel commit (avant / après).

Lancé par le banc du lot 5 (KAIRO_BENCH_EXTRA), avec KAIRO_SIM_TRACE=1. Ne dépend que de `check.py`
(connexion, adresses), donc il tourne tel quel sur une copie de main : c'est lui qui a rempli la colonne
« avant » de la table de docs/ADMIN.md. Il ne vérifie rien : il écrit `calls.json` dans KAIRO_BENCH_OUT.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.request

from playwright.sync_api import sync_playwright

from check import APP, OTHER_ID, OUT, OWNER, SIM, VIEWPORTS, login, new_ctx

PAGES = {
    "Vue d’ensemble": "/admin",
    "Comptes": "/admin/comptes",
    "Comptes, fiche en lien direct": f"/admin/comptes?compte={OTHER_ID}",
    "Page d’un compte": f"/admin/comptes/{OTHER_ID}",
    "Argent": "/admin/argent",
    "IA": "/admin/ia",
    "Santé": "/admin/sante",
    "Support": "/admin/support",
    "Journal": "/admin/journal",
}


def trace(reset: bool = False) -> list[str]:
    with urllib.request.urlopen(f"{SIM}/__trace{'?reset' if reset else ''}") as r:
        return [e["path"] for e in json.load(r)]


def main() -> int:
    out: dict[str, list[str]] = {}
    with sync_playwright() as p:
        exe = os.environ.get("KAIRO_BENCH_CHROMIUM")
        browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        ctx = new_ctx(browser, VIEWPORTS[1440])
        login(ctx, OWNER)
        page = ctx.new_page()
        for name, path in PAGES.items():
            page.goto(f"{APP}/login", wait_until="networkidle")  # hors admin : aucun préchargement en cours
            page.wait_for_timeout(300)
            trace(reset=True)
            resp = page.goto(f"{APP}{path}", wait_until="networkidle")
            page.wait_for_timeout(400)
            calls = sorted(c for c in trace() if c.startswith("rpc/admin_"))
            out[name] = calls
            print(f"appels, {name} ({resp.status if resp else None}) : {len(calls)} — {', '.join(calls)}")
        browser.close()
    (OUT / "calls.json").write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
