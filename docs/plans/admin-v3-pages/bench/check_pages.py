"""Banc admin v3, pages Support et Journal : Playwright SANS fenêtre, 1440 et 390, base locale, données inventées.

Lancé par le banc du lot 5 (KAIRO_BENCH_EXTRA), sur la même app, avec KAIRO_SIM_TRACE=1 (la passerelle
note chaque requête PostgREST : c'est elle qui compte les appels d'une page). Dans l'ordre :
  1. les deux pages pleines (200, 0 erreur console, 0 débordement, 11 px au moins, cibles de 44 px au
     téléphone, aucun identifiant à l'écran, appels mesurés : Support 2, Journal 1, plus la vue d'ensemble
     que la barre de l'admin v3 lit une fois par chargement) ;
  2. les chemins d'accès (vue d'ensemble, lien Journal de Comptes, Santé, palette) et « Trouver un compte » ;
  3. un compte non propriétaire et un visiteur sans session : page introuvable sur les deux adresses ;
  4. « Rendre l'accès » en trois temps (rien d'écrit avant la confirmation, puis le journal) ;
  5. le chargement (sans saut), l'erreur de lecture (une phrase), le plafond des 100 gestes, l'état vide.
Les étapes 4 et 5 écrivent dans la base LOCALE du banc (jetable). Captures et rapport dans KAIRO_BENCH_OUT.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

from check import APP, OTHER, OTHER_ID, OUT, OWNER, SIM, SUPPORT_INBOX, VIEWPORTS, login, new_ctx, overflow, watch, wide_elements

DB = os.environ["KAIRO_TEST_REST_DB_URL"]
HERE = Path(__file__).resolve().parent
SUPPORT, JOURNAL = "/admin/support", "/admin/journal"
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
report: dict = {"checks": [], "calls": {}}


def check(name: str, ok: bool, detail: str = "") -> None:
    report["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
    print(("OK   " if ok else "ÉCHEC ") + name + (f" — {detail}" if detail else ""))


def sql(statement: str) -> str:
    if "127.0.0.1" not in DB and "localhost" not in DB:
        raise SystemExit("la base du banc doit être locale")
    return subprocess.run(["psql", "-X", "-qAt", DB, "-v", "ON_ERROR_STOP=1", "-c", statement], check=True, capture_output=True, text=True).stdout.strip()


def trace(reset: bool = False) -> list[str]:
    with urllib.request.urlopen(f"{SIM}/__trace{'?reset' if reset else ''}") as r:
        return [e["path"] for e in json.load(r)]


def measured(page: Page, path: str, key: str) -> list[str]:
    """Charge la page et rend ses appels `admin_*` (la garde du layout, `kairo_is_owner`, est comptée à part)."""
    page.goto(f"{APP}/login", wait_until="networkidle")  # hors admin : aucun préchargement en cours
    page.wait_for_timeout(300)
    trace(reset=True)
    resp = page.goto(f"{APP}{path}", wait_until="networkidle")
    page.wait_for_timeout(400)
    paths = trace()
    calls = sorted(p for p in paths if p.startswith("rpc/admin_"))
    report["calls"][key] = {"admin": calls, "all": paths}
    check(f"{path} s’ouvre au propriétaire ({key})", bool(resp) and resp.status == 200, str(resp.status if resp else None))
    return calls


def small_text(page: Page) -> list[str]:
    return page.evaluate(
        """() => [...document.querySelectorAll('main *')].filter(e => {
             if (e.closest('.sr-only') || !e.getClientRects().length) return false;
             const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
             return own && parseFloat(getComputedStyle(e).fontSize) < 10.99;
           }).slice(0, 6).map(e => e.tagName.toLowerCase() + '.' + [...e.classList].join('.') + ' ' + getComputedStyle(e).fontSize)"""
    )


def small_targets(page: Page) -> list[str]:
    """Les cibles sous 44 px : celles de la page et celles de la barre du bas (admin v3), sans exception."""
    return page.evaluate(
        """() => [...document.querySelectorAll('main a, main button, main input, main summary, .adm-bar a, .adm-bar button')].filter(e => {
             const r = e.getBoundingClientRect();
             return r.width > 0 && !e.closest('.sr-only') && r.height < 43.5;
           }).slice(0, 8).map(e => e.tagName.toLowerCase() + '.' + [...e.classList].join('.') + ' « ' + e.textContent.trim().slice(0, 24) + ' » ' + Math.round(e.getBoundingClientRect().height) + 'px')"""
    )


def nav_state(page: Page, w: int) -> dict:
    """La navigation de l'admin v3 : la barre (sept entrées) au bureau, la barre du bas (quatre + « Plus ») au téléphone."""
    return page.evaluate(
        """(phone) => {
             const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
             const links = [...document.querySelectorAll(phone ? '.adm-bar a' : '.adm-side-list a.adm-row')].filter(shown);
             const cur = links.filter(a => a.getAttribute('aria-current') === 'page').map(a => a.getAttribute('href'));
             const more = document.querySelector('.adm-bar button');
             return { n: links.length, cur, more: !!more && shown(more) && more.classList.contains('is-lit'), tabs: document.querySelectorAll('.adm-tab').length };
           }""",
        w == 390,
    )


def common(page: Page, path: str, w: int, shot: str) -> None:
    over = overflow(page)
    check(f"{path} sans débordement ({w})", over <= 0, f"{over} px {wide_elements(page) if over > 0 else ''}")
    text = page.locator("main").inner_text()
    check(f"{path} : aucun identifiant technique à l’écran ({w})", not UUID.search(text) and not UUID.search(page.locator("main").inner_html().split("</h1>")[0]))
    tiny = small_text(page)
    check(f"{path} : plancher de 11 px ({w})", not tiny, "; ".join(tiny))
    if w == 390:
        coarse = page.evaluate("matchMedia('(pointer: coarse)').matches")
        low = small_targets(page)
        check(f"{path} : cibles de 44 px au téléphone ({w})", coarse and not low, f"pointeur tactile={coarse} ; " + "; ".join(low))
    nav = nav_state(page, w)
    if w == 390:
        # Support est dans la barre du bas ; Journal est dans la feuille « Plus », dont le bouton s'allume.
        ok = nav["n"] == 4 and nav["tabs"] == 0 and (nav["cur"] == [path] if path == SUPPORT else nav["cur"] == [] and nav["more"])
    else:
        ok = nav["n"] == 7 and nav["cur"] == [path] and nav["tabs"] == 0
    check(f"{path} : plus d’onglets, la barre dit la page courante ({w})", ok, json.dumps(nav, ensure_ascii=False))
    page.screenshot(path=str(OUT / f"{shot}-{w}.png"), full_page=True)


def support_checks(page: Page, w: int) -> None:
    reading = page.locator("p.adm-reading").inner_text()
    check(f"Support : phrase-relevé ({w})", reading == "1 suppression arrêtée, 1 suppression en cours, 1 compte suspendu.", reading)
    gmail = page.get_by_role("link", name="Ouvrir les messages dans Gmail")
    check(f"Support : messages → boîte Gmail filtrée, nouvel onglet ({w})", gmail.get_attribute("href") == SUPPORT_INBOX and gmail.get_attribute("target") == "_blank", gmail.get_attribute("href") or "")
    dels = page.locator("section[aria-labelledby=sp-deletions]").inner_text()
    check(f"Support : suppressions, l’arrêtée d’abord ({w})", 0 <= dels.find("Arrêtée") < dels.find("En cours"), dels.replace("\n", " · ")[:220])
    link = page.locator("section[aria-labelledby=sp-deletions] a").first.get_attribute("href") or ""
    check(f"Support : une suppression mène à la fiche ({w})", link.startswith("/admin/comptes"), "/admin/comptes…" if link.startswith("/admin/comptes") else link)
    blocked = page.locator("section[aria-labelledby=sp-blocked]").inner_text()
    check(f"Support : compte suspendu, sa raison, son geste ({w})", "paiements contestés" in blocked and "Rendre l’accès…" in blocked, blocked.replace("\n", " · ")[:200])
    rows = page.locator(".sp-gestures li")
    texts = rows.all_inner_texts()
    check(f"Support : gestes récents, comptes seulement, 8 au plus ({w})", 1 <= len(texts) <= 8 and not any("Travail rejoué" in t or "Interrupteur" in t for t in texts), f"{len(texts)} lignes · " + texts[0].replace("\n", " · "))
    all_journal = page.get_by_role("link", name="Tout le journal")
    check(f"Support : « Tout le journal » → {JOURNAL}, vue Comptes ({w})", all_journal.get_attribute("href") == f"{JOURNAL}?vue=comptes", all_journal.get_attribute("href") or "")
    rate = page.locator("section[aria-labelledby=sp-messages]").inner_text()
    check(f"Support : limite du formulaire en une phrase ({w})", "5 messages par heure" in rate)


def finder_checks(page: Page, w: int) -> None:
    box = page.get_by_role("searchbox")
    box.fill("lea")
    row = page.locator(".sp-found li", has_text=OTHER)
    row.wait_for(timeout=10000)
    href = row.locator("a.adm-acc").get_attribute("href") or ""
    write = row.get_by_role("link", name="Écrire", exact=True).get_attribute("href")
    check(f"Support : trouver un compte → sa fiche, lui écrire ({w})", OTHER_ID in href and href.startswith("/admin/comptes") and write == f"mailto:{OTHER}", write or "")
    over = overflow(page)
    check(f"Support : résultats sans débordement ({w})", over <= 0, f"{over} px {wide_elements(page) if over > 0 else ''}")
    page.locator("section[aria-labelledby=sp-find]").screenshot(path=str(OUT / f"support-trouver-{w}.png"))
    row.get_by_role("button", name="Autres gestes…").click()
    pal = page.locator(".apal")
    pal.wait_for(state="visible", timeout=10000)
    check(f"Support : « Autres gestes… » ouvre la palette sur ce compte ({w})", OTHER in pal.inner_text(), pal.inner_text().replace("\n", " · ")[:160])
    page.screenshot(path=str(OUT / f"support-palette-{w}.png"))
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    pal.wait_for(state="detached", timeout=5000)
    box.fill("")


def journal_checks(page: Page, w: int) -> None:
    reading = page.locator("p.adm-reading").inner_text()
    check(f"Journal : phrase de tête ({w})", reading == "17 gestes au journal, du plus récent au plus ancien.", reading)
    views = [t.replace("\n", " ").strip() for t in page.locator(".jr-views a").all_inner_texts()]
    check(f"Journal : quatre vues comptées ({w})", views == ["Tous 17", "Comptes 12", "Travaux 3", "Interrupteurs 2"], " · ".join(views))
    days = page.locator(".jr-day h2").all_inner_texts()
    check(f"Journal : un bloc par jour, aujourd’hui en tête ({w})", days[:2] == ["Aujourd’hui", "Hier"] and len(days) >= 6, " · ".join(days))
    first = page.locator(".jr-lines li").first
    stamp = first.locator("time")
    check(f"Journal : heure à l’écran, date entière en infobulle ({w})", bool(re.fullmatch(r"\d{2}:\d{2}", stamp.inner_text())) and " à " in (stamp.get_attribute("title") or ""), f"{stamp.inner_text()} · {stamp.get_attribute('title')}")
    who = first.locator("a.jr-who")
    check(f"Journal : le compte mène à sa fiche ({w})", (who.get_attribute("href") or "").startswith("/admin/comptes") and "@example.org" in who.inner_text())
    check(f"Journal : un compte supprimé se dit, sans lien ({w})", page.locator("span.jr-who", has_text="compte supprimé").count() == 1)


def journal_view_checks(page: Page, w: int) -> None:
    page.locator(".jr-views a", has_text="Travaux").click()
    page.wait_for_url("**/admin/journal?vue=travaux")
    page.wait_for_load_state("networkidle")
    lines = page.locator(".jr-lines li .jr-what").all_inner_texts()
    current = page.locator(".jr-views a[aria-current=true]").inner_text().replace("\n", " ")
    check(f"Journal : ?vue=travaux filtre et le dit ({w})", len(lines) == 3 and all(t.startswith("Travail rejoué") for t in lines) and current.startswith("Travaux"), f"{current} · {len(lines)} lignes · {page.locator('p.adm-reading').inner_text()}")
    page.screenshot(path=str(OUT / f"journal-travaux-{w}.png"), full_page=True)
    page.goto(f"{APP}{JOURNAL}", wait_until="networkidle")
    page.evaluate("document.activeElement?.blur()")
    seen = ""
    for _ in range(40):
        page.keyboard.press("Tab")
        seen = page.evaluate("document.activeElement?.closest('.jr-views') ? getComputedStyle(document.activeElement).outlineStyle + ' ' + getComputedStyle(document.activeElement).outlineWidth : ''")
        if seen:
            break
    check(f"Journal : les vues s’atteignent au clavier, focus visible ({w})", seen.startswith("solid") and not seen.endswith(" 0px"), seen)


def access_checks(page: Page, w: int) -> None:
    """Admin v3, barre : les liens d'attente de la #269 sont partis. Il reste une sortie par ligne, et la barre."""
    page.goto(f"{APP}/admin", wait_until="networkidle")
    line = page.locator(".adm-support")
    check(f"Vue d’ensemble : la ligne Support mène à {SUPPORT} ({w})", line.get_by_role("link", name="Ouvrir Support").get_attribute("href") == SUPPORT)
    check(f"Vue d’ensemble : une seule sortie sur la ligne, Gmail vit dans Support ({w})", line.locator("a").count() == 1 and line.locator("a[target=_blank]").count() == 0, f"{line.locator('a').count()} lien(s)")
    line.screenshot(path=str(OUT / f"matin-support-{w}.png"))
    page.goto(f"{APP}/admin/comptes", wait_until="networkidle")
    more = page.locator(".acc-journal-all").get_by_role("link", name="Journal des gestes")
    check(f"Comptes : le pli Journal est devenu un lien vers {JOURNAL} ({w})", page.locator("details.acc-journal").count() == 0 and more.get_attribute("href") == JOURNAL and more.is_visible())
    check(f"Comptes : sans débordement ({w})", overflow(page) <= 0, str(wide_elements(page)))
    more.screenshot(path=str(OUT / f"comptes-journal-{w}.png"))
    page.goto(f"{APP}/admin/sante", wait_until="networkidle")
    gone = page.locator("#hs-deletions").count() == 0 and page.locator("#hs-blocked").count() == 0 and page.get_by_role("link", name="Voir dans Support").count() == 0
    jobs = page.get_by_role("link", name="Voir les travaux à reprendre")
    check(f"Santé : suppressions et suspendus sont partis dans Support, les travaux se rejouent dans IA ({w})", gone and jobs.count() == 1 and jobs.get_attribute("href") == "/admin/ia#adm-jobs", f"blocs partis={gone} · {jobs.count()} lien vers IA")
    check(f"Santé : sans débordement ({w})", overflow(page) <= 0, str(wide_elements(page)))
    page.screenshot(path=str(OUT / f"sante-support-{w}.png"))
    for word, label, path in (("support", "Aller à Support", SUPPORT), ("journal", "Aller à Journal", JOURNAL)):
        page.goto(f"{APP}/admin/argent", wait_until="networkidle")
        page.evaluate("document.activeElement?.blur()")
        page.keyboard.press("Control+k")
        page.locator(".apal").wait_for(state="visible", timeout=10000)
        page.keyboard.type(word)
        item = page.locator(".apal [cmdk-item]", has_text=label)
        item.first.wait_for(timeout=5000)
        if word == "support":
            page.screenshot(path=str(OUT / f"palette-aller-{w}.png"))
        item.first.click()
        try:
            page.wait_for_url(f"**{path}", timeout=10000)
            ok = True
        except Exception:
            ok = False
        check(f"palette : « {label} » ouvre {path} ({w})", ok, page.url.replace(APP, ""))


def outsider_checks(browser) -> None:
    ctx = new_ctx(browser, VIEWPORTS[1440])
    login(ctx, OTHER)
    page = ctx.new_page()
    for path in (SUPPORT, JOURNAL, f"{JOURNAL}?vue=comptes"):
        trace(reset=True)
        resp = page.goto(f"{APP}{path}", wait_until="networkidle")
        body = page.locator("body").inner_text()
        calls = [p for p in trace() if p.startswith("rpc/admin_")]
        leaked = any(s in body for s in ("Suppressions de compte", "Comptes suspendus", "gestes au journal", "@example.org"))
        check(f"non-propriétaire : {path} → 404, rien de lu", bool(resp) and resp.status == 404 and not leaked and not calls, f"{resp.status if resp else None} · appels admin : {calls}")
    ctx.close()
    ctx = new_ctx(browser, VIEWPORTS[1440])
    page = ctx.new_page()
    for path in (SUPPORT, JOURNAL):
        resp = page.goto(f"{APP}{path}", wait_until="networkidle")
        body = page.locator("body").inner_text()
        closed = (bool(resp) and resp.status == 404) or "/login" in page.url
        check(f"sans session : {path} fermé", closed and "Comptes suspendus" not in body and "au journal" not in body, f"{resp.status if resp else None} · {page.url.replace(APP, '')}")
    ctx.close()


def unblock_checks(page: Page) -> None:
    """« Rendre l'accès » : le bouton déplie l'aperçu, la confirmation écrit, le journal le garde."""
    page.goto(f"{APP}{SUPPORT}", wait_until="networkidle")
    row = page.locator(".sp-blocked li")
    row.get_by_role("button", name="Rendre l’accès…").click()
    preview = row.locator(".hs-confirm")
    preview.wait_for(timeout=5000)
    blocked = sql("select count(*) from public.account_block")
    logged = sql("select count(*) from public.admin_audit_log where action = 'unblock'")
    check("Rendre l’accès : l’aperçu dit ce qui va se passer, rien n’est écrit", "retrouve Kairo" in preview.inner_text() and blocked == "1" and logged == "1", f"{preview.inner_text()[:90]} · suspendus={blocked}")
    page.locator("section[aria-labelledby=sp-blocked]").screenshot(path=str(OUT / "support-rendre-acces-1440.png"))
    preview.get_by_role("button", name="Rendre l’accès", exact=True).click()
    said = page.locator(".sp-said")
    said.wait_for(timeout=10000)
    page.wait_for_load_state("networkidle")
    page.locator("section[aria-labelledby=sp-blocked] >> text=Aucun compte suspendu.").wait_for(timeout=10000)
    blocked = sql("select count(*) from public.account_block")
    logged = sql("select count(*) from public.admin_audit_log where action = 'unblock'")
    check("Rendre l’accès : confirmé, écrit et journalisé", blocked == "0" and logged == "2", f"« {said.inner_text()} » · suspendus={blocked} · au journal={logged}")
    first = page.locator(".sp-gestures li").first.inner_text().replace("\n", " · ")
    reading = page.locator("p.adm-reading").inner_text()
    check("Rendre l’accès : la page se relit (phrase, liste, gestes récents)", first.startswith("Accès rendu") and "suspendu" not in reading, f"{reading} · {first}")
    page.screenshot(path=str(OUT / "support-apres-geste-1440.png"), full_page=True)


def loading_checks(page: Page, path: str, key: str) -> None:
    """La lecture retenue 2,5 s (verrou sur la table du journal) : l'ossature d'abord, puis la page, sans saut."""
    held = subprocess.Popen(["psql", "-X", "-q", DB, "-c", "begin; lock table public.admin_audit_log in access exclusive mode; select pg_sleep(2.5); commit;"], stdout=subprocess.DEVNULL)
    time.sleep(0.4)
    page.goto(f"{APP}{path}", wait_until="commit")
    wait = page.locator("main[data-skeleton]")  # admin v3, finition 1 : le squelette à la forme de la page (avant : `.adm-wait`)
    try:
        wait.wait_for(state="visible", timeout=2000)
        shown = True
    except Exception:
        shown = False
    box = "({ h: document.querySelector('main h1')?.getBoundingClientRect().top, r: document.querySelector('main p.adm-reading')?.getBoundingClientRect().top, t: document.querySelectorAll('.adm-side-list a.adm-row').length })"
    before = page.evaluate(box) if shown else {}
    if shown:
        page.screenshot(path=str(OUT / f"{key}-chargement-1440.png"))
    wait.wait_for(state="detached", timeout=15000)
    page.wait_for_load_state("networkidle")
    after = page.evaluate(box)
    held.wait(timeout=10)
    check(f"{path} : ossature pendant la lecture, puis la page à la même place", shown and before == after and after.get("t") == 7, f"avant {before} · après {after}")


def error_checks(page: Page) -> None:
    sql("revoke execute on function public.admin_audit_recent(integer) from authenticated; revoke execute on function public.admin_health() from authenticated")
    try:
        resp = page.goto(f"{APP}{JOURNAL}", wait_until="networkidle")
        text = page.locator("main").inner_text()
        check("Journal illisible : une phrase, la page tient", bool(resp) and resp.status == 200 and "Le journal n’a pas pu être lu" in text and page.locator(".adm-side-list a.adm-row").count() == 7, text.replace("\n", " · ")[-170:])
        # Chargée directement (jamais passée par Santé) : la phrase est en ambre, pas à l'encre courante.
        tone = page.evaluate("(() => { const p = getComputedStyle(document.querySelector('main p.adm-reading')).color; const t = document.createElement('i'); t.style.color = 'var(--warn)'; document.body.append(t); const w = getComputedStyle(t).color; t.remove(); return [p, w]; })()")
        check("Journal illisible : la phrase porte la couleur d’alerte", tone[0] == tone[1], f"{tone[0]} · attendu {tone[1]}")
        page.screenshot(path=str(OUT / "journal-erreur-1440.png"), full_page=True)
        resp = page.goto(f"{APP}{SUPPORT}", wait_until="networkidle")
        text = page.locator("main").inner_text()
        ok = bool(resp) and resp.status == 200 and text.count("pas pu être lu") >= 4 and page.get_by_role("link", name="Ouvrir les messages dans Gmail").count() == 1 and page.get_by_role("searchbox").count() == 1
        check("Support illisible : une phrase par bloc, Gmail et la recherche restent", ok, page.locator("p.adm-reading").inner_text())
        page.screenshot(path=str(OUT / "support-erreur-1440.png"), full_page=True)
    finally:
        sql("grant execute on function public.admin_audit_recent(integer) to authenticated; grant execute on function public.admin_health() to authenticated")


def cap_checks(page: Page) -> None:
    sql(
        "insert into public.admin_audit_log (at, actor, action, target_user, detail) "
        "select now() - make_interval(hours => 30 + g * 5), public.kairo_owner_id(), 'job_replay', null, '{\"kind\": \"rescore\"}'::jsonb from generate_series(1, 95) g"
    )
    page.goto(f"{APP}{JOURNAL}", wait_until="networkidle")
    reading = page.locator("p.adm-reading").inner_text()
    lines = page.locator(".jr-lines li").count()
    check("Journal : au-delà de 100 gestes, la page le dit et s’arrête à 100", reading.startswith("Les 100 derniers gestes") and "peut-être" in reading and lines == 100, f"{reading} · {lines} lignes")
    check("Journal : 100 lignes sans débordement", overflow(page) <= 0)
    # Les 100 derniers gestes ne portent plus aucun geste de support : la phrase ne dit pas « pour l'instant ».
    sql(
        "insert into public.admin_audit_log (at, actor, action, target_user, detail) "
        "select now() - make_interval(secs => g * 0.001), public.kairo_owner_id(), 'job_replay', null, '{\"kind\": \"rescore\"}'::jsonb from generate_series(1, 100) g"
    )
    page.goto(f"{APP}{SUPPORT}", wait_until="networkidle")
    said = page.locator("section[aria-labelledby=sp-gestures] p.adm-state").inner_text()  # finition 1 : la forme commune des états
    check("Support : aucun geste de support parmi les 100 derniers, la phrase le dit", said.startswith("Aucun geste de support parmi les 100 derniers gestes"), said)


def empty_checks(browser, pages: dict) -> None:
    # Le journal refuse DELETE (déclencheur de la 241) : seul TRUNCATE le vide, et seulement ici, sur la base du banc.
    sql("truncate table public.admin_audit_log; delete from public.account_deletion where true; delete from public.account_block where true")
    for w, page in pages.items():
        page.goto(f"{APP}{SUPPORT}", wait_until="networkidle")
        text = page.locator("main").inner_text()
        ok = "Rien à traiter sur les comptes" in text and "Aucun compte suspendu." in text and "Aucun geste de support pour l’instant" in text
        check(f"Support vide : chaque bloc le dit en une phrase ({w})", ok and overflow(page) <= 0, page.locator("p.adm-reading").inner_text())
        page.screenshot(path=str(OUT / f"support-vide-{w}.png"), full_page=True)
        page.goto(f"{APP}{JOURNAL}", wait_until="networkidle")
        text = page.locator("main").inner_text()
        check(f"Journal vide : une phrase, ni vues ni blocs ({w})", "Aucun geste pour l’instant." in text and page.locator(".jr-views").count() == 0 and page.locator(".jr-day").count() == 0 and overflow(page) <= 0, page.locator("p.adm-reading").inner_text())
        page.screenshot(path=str(OUT / f"journal-vide-{w}.png"), full_page=True)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    subprocess.run(["psql", "-X", "-q", DB, "-v", "ON_ERROR_STOP=1", "-f", str(HERE / "seed-journal.sql")], check=True, stdout=subprocess.DEVNULL)
    with sync_playwright() as p:
        exe = os.environ.get("KAIRO_BENCH_CHROMIUM")
        browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        pages: dict[int, Page] = {}
        errs: list[str] = []
        label = [""]
        for w, size in VIEWPORTS.items():
            ctx = new_ctx(browser, size) if w == 1440 else browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=True, bypass_csp=True)
            ctx.route("**/_vercel/**", lambda route: route.fulfill(status=204, body=""))
            login(ctx, OWNER)
            page = ctx.new_page()
            watch(page, errs, label)
            pages[w] = page
            label[0] = f"support-{w}"
            calls = measured(page, SUPPORT, f"support-{w}")
            # Admin v3, barre : la vue d'ensemble, lue une fois par la mise en page, s'ajoute aux appels de chaque page.
            check(f"Support : 2 appels en parallèle, plus la vue d’ensemble de la barre, rien de plus ({w})", calls == ["rpc/admin_audit_recent", "rpc/admin_health", "rpc/admin_overview"], ", ".join(calls) or "aucun appel tracé (KAIRO_SIM_TRACE=1 ?)")
            common(page, SUPPORT, w, "support")
            support_checks(page, w)
            finder_checks(page, w)
            label[0] = f"journal-{w}"
            calls = measured(page, JOURNAL, f"journal-{w}")
            check(f"Journal : 1 appel, plus la vue d’ensemble de la barre ({w})", calls == ["rpc/admin_audit_recent", "rpc/admin_overview"], ", ".join(calls) or "aucun appel tracé (KAIRO_SIM_TRACE=1 ?)")
            common(page, JOURNAL, w, "journal")
            journal_checks(page, w)
            journal_view_checks(page, w)
            label[0] = f"acces-{w}"
            access_checks(page, w)
        outsider_checks(browser)
        label[0] = "geste"
        unblock_checks(pages[1440])
        label[0] = "chargement"
        loading_checks(pages[1440], JOURNAL, "journal")
        loading_checks(pages[1440], SUPPORT, "support")
        check("aucune erreur console sur tout le parcours", not errs, "; ".join(errs)[:600])
        before = len(errs)
        error_checks(pages[1440])  # les 403 de ces lectures sont attendus : hors du décompte ci-dessus
        del errs[before:]
        cap_checks(pages[1440])
        empty_checks(browser, pages)
        check("aucune erreur console sur les états limites", not errs, "; ".join(errs)[:600])
        browser.close()
    (OUT / "pages-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    failed = [c for c in report["checks"] if not c["ok"]]
    print(f"\n{len(report['checks']) - len(failed)}/{len(report['checks'])} vérifications des pages Support et Journal passées")
    for key, c in report["calls"].items():
        print(f"appels {key} : {', '.join(c['admin'])}  (toutes requêtes : {', '.join(c['all'])})")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
