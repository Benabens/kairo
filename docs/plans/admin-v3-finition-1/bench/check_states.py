"""Banc admin v3, finition 1 : les trois états de chaque section (en lecture, lecture ratée, vide).

Playwright SANS fenêtre, 1440 et 390, base LOCALE jetable, données inventées. Lancé par le banc du lot 5
(KAIRO_BENCH_EXTRA), sur la même app, avec KAIRO_SIM_TRACE=1 (la passerelle note chaque requête : c'est
elle qui compte les appels d'une page). Ni la passerelle ni l'app ne sont modifiées pour ce banc :

  * en lecture : au chargement direct, les lectures propres à la page (toutes sauf la vue d'ensemble, que la
    mise en page attend pour ses pastilles) dorment 2,5 s dans la base du banc ; d'une section à l'autre, un
    verrou de table les retient 3 s. Le squelette est mesuré (géométrie, `layout-shift`), capturé, puis la page
    arrive et on remesure ;
  * lecture ratée : le droit d'exécuter la fonction est retiré au rôle `authenticated` le temps d'un
    chargement, puis rendu (`finally`) ;
  * vide : en toute fin, les données de la base du banc sont effacées.

Dans l'ordre : pages pleines et budget d'appels ; squelettes (chargement direct aux deux largeurs, puis
d'une section à l'autre par la barre) ; lectures ratées ; la fiche d'un compte (état, puis entrée et sortie) ;
le trait d'attente au-delà de 1600 px ; la garde (404) ; les gestes (la page est-elle à jour après chacun ?) ; le vide.

L'étape « gestes » se lance aussi SEULE contre une app qui vient de démarrer (KAIRO_STATES_PHASES=gestes) : le
premier geste y est à froid, serveur compris. C'est ainsi que « Rendre l'accès » se figeait.
Captures (png ; celles du dépôt sont converties par `cwebp -q 82`) et rapport dans KAIRO_BENCH_OUT.
KAIRO_STATES_PHASES=plein,squelette,rate,fiche,large,garde,gestes,vide choisit les étapes (toutes par défaut).
"""

from __future__ import annotations

import contextlib
import json
import os
import random
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

from check import APP, OTHER, OTHER_ID, OUT, OWNER, SIM, VIEWPORTS, login, new_ctx, overflow, watch, wide_elements

DB = os.environ["KAIRO_TEST_REST_DB_URL"]
PHASES = set(os.environ.get("KAIRO_STATES_PHASES", "plein,squelette,rate,fiche,large,garde,gestes,vide").split(","))
HOLD_S = 3.0
SLOW_S = 2.5
report: dict = {"checks": [], "calls": {}, "measures": {}}

# clé, adresse, titre, appels attendus (le budget de docs/ADMIN.md), lectures à faire rater, ce que la page doit dire alors
SECTIONS = [
    ("vue", "/admin", "Vue d’ensemble", ["rpc/admin_accounts", "rpc/admin_jobs_health", "rpc/admin_overview"], ["admin_overview"], ["La vue d’ensemble n’a pas pu être lue"]),
    ("comptes", "/admin/comptes", "Comptes", ["rpc/admin_accounts", "rpc/admin_accounts_money", "rpc/admin_overview"], ["admin_accounts"], ["Les comptes n’ont pas pu être lus"]),
    ("argent", "/admin/argent", "Argent", ["rpc/admin_money_detail", "rpc/admin_overview"], ["admin_money_detail"], ["Le détail par compte n’a pas pu être lu"]),
    ("ia", "/admin/ia", "IA", ["rpc/admin_ai_detail", "rpc/admin_jobs_health", "rpc/admin_overview"], ["admin_ai_detail", "admin_jobs_health"], ["Le coût par usage n’a pas pu être lu", "Les comptes au plafond n’ont pas pu être lus", "Les travaux à reprendre n’ont pas pu être lus"]),
    ("sante", "/admin/sante", "Santé", ["rpc/admin_health", "rpc/admin_overview"], ["admin_health"], ["L’état du service n’a pas pu être lu"]),
    ("support", "/admin/support", "Support", ["rpc/admin_audit_recent", "rpc/admin_health", "rpc/admin_overview"], ["admin_health", "admin_audit_recent"], ["n’ont pas pu être lu", "Le journal n’a pas pu être lu"]),
    ("journal", "/admin/journal", "Journal", ["rpc/admin_audit_recent", "rpc/admin_overview"], ["admin_audit_recent"], ["Le journal n’a pas pu être lu"]),
]
# Les phrases du vide : aucune ne doit tenir la place d'une lecture ratée.
EMPTY_WORDS = ["Rien à traiter", "Aucun compte", "Aucun geste", "Aucun paiement", "Aucun échec", "Aucun travail", "Rien à signaler", "Aucune suppression"]
# Les tables que lisent les fonctions de l'admin : `llm_job` (vue d'ensemble, comptes, IA, santé, fiche) et le journal.
LOCK = "begin; lock table public.llm_job, public.admin_audit_log in access exclusive mode; select pg_sleep(%s); commit;"

INIT = """
(() => {
  window.__cls = { sum: 0, n: 0, entries: [] };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        window.__cls.sum += e.value; window.__cls.n += 1;
        window.__cls.entries.push({ v: +e.value.toFixed(5), t: Math.round(e.startTime), input: e.hadRecentInput,
          main: (e.sources || []).some(s => { const n = s.node && (s.node.nodeType === 1 ? s.node : s.node.parentElement); return !!(n && n.closest('main')); }),
          src: (e.sources || []).slice(0, 3).map(s => s.node ? (s.node.nodeName + '.' + (s.node.className || '')).slice(0, 60) : '?') });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (e) { window.__cls.error = String(e); }
  // L'opacité de la première barre au moment où elle entre dans le document : le délai est tenu par le CSS.
  window.__sk = { first: null };
  new MutationObserver(() => {
    if (window.__sk.first !== null) return;
    const bar = document.querySelector('main[data-skeleton] .adm-sk');
    if (bar) window.__sk.first = getComputedStyle(bar).opacity;
  }).observe(document, { childList: true, subtree: true });
})();
"""

GEOM = """() => {
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { top: +(r.top + scrollY).toFixed(1), left: +r.left.toFixed(1), h: +r.height.toFixed(1), w: +r.width.toFixed(1) }; };
  const main = document.querySelector('main');
  const shown = (e) => e && e.getClientRects().length > 0;
  const side = document.querySelector('.adm-side'), bar = document.querySelector('.adm-bar');
  const out = { h1: box(main.querySelector('h1')), lead: box(main.querySelector(':scope > p.adm-reading, :scope > .acc-main > p.acc-totals')),
    side: shown(side) ? box(side) : null, bar: shown(bar) ? box(bar) : null, links: document.querySelectorAll('.adm-side-list a.adm-row').length,
    mainTop: box(main).top, mainH: box(main).h, h2: {}, view: innerHeight };
  main.querySelectorAll('h2').forEach(h => { const k = h.id || h.textContent.trim(); if (shown(h) && k) out.h2[k] = box(h).top; });
  return out;
}"""


def check(name: str, ok: bool, detail: str = "") -> None:
    report["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
    print(("OK   " if ok else "ÉCHEC ") + name + (f" — {detail}" if detail else ""), flush=True)


def sql(statement: str) -> str:
    if "127.0.0.1" not in DB and "localhost" not in DB:
        raise SystemExit("la base du banc doit être locale")
    return subprocess.run(["psql", "-X", "-qAt", DB, "-v", "ON_ERROR_STOP=1", "-c", statement], check=True, capture_output=True, text=True).stdout.strip()


def rights(fns: list[str], give: bool) -> None:
    """Retire (ou rend) au rôle `authenticated` le droit d'exécuter ces fonctions, quelles que soient leurs signatures."""
    names = ", ".join(f"'{f}'" for f in fns)
    verb = "grant execute on function %s to authenticated" if give else "revoke execute on function %s from authenticated"
    sql(f"do $$ declare r record; begin for r in select oid::regprocedure as sig from pg_proc where pronamespace = 'public'::regnamespace and proname in ({names}) loop execute format('{verb}', r.sig); end loop; end $$;")


def trace(reset: bool = False) -> list[str]:
    with urllib.request.urlopen(f"{SIM}/__trace{'?reset' if reset else ''}") as r:
        return [e["path"] for e in json.load(r)]


def hold() -> subprocess.Popen:
    held = subprocess.Popen(["psql", "-X", "-q", DB, "-c", LOCK % HOLD_S], stdout=subprocess.DEVNULL)
    time.sleep(0.4)
    return held


SLOW_ON = """do $$ declare r record; pass text; begin
  for r in select oid, proname, oid::regprocedure as sig, pronargs, proretset, pg_get_function_arguments(oid) as args, pg_get_function_result(oid) as ret
           from pg_proc where pronamespace = 'public'::regnamespace and proname in (%s) loop
    select coalesce(string_agg('$' || i, ', ' order by i), '') into pass from generate_series(1, r.pronargs) i;
    execute format('alter function %%s rename to %%I', r.sig, r.proname || '_lent');
    execute format('create function public.%%I(%%s) returns %%s language plpgsql as $f$ begin perform pg_sleep(%s); return %%s public.%%I(%%s); end $f$',
                   r.proname, r.args, r.ret, case when r.proretset then 'query select * from' else '' end, r.proname || '_lent', pass);
  end loop; end $$;"""
SLOW_OFF = """do $$ declare r record; begin
  for r in select p.oid::regprocedure as slow, o.oid::regprocedure as sig, p.proname as name from pg_proc p join pg_proc o
           on o.proname = p.proname || '_lent' and o.proargtypes = p.proargtypes and o.pronamespace = p.pronamespace where p.pronamespace = 'public'::regnamespace loop
    execute format('drop function %s', r.slow);
    execute format('alter function %s rename to %I', r.sig, r.name);
  end loop; end $$;"""


@contextlib.contextmanager
def slow(calls: list[str]):
    """Les lectures propres à la page dorment, la vue d'ensemble répond : la mise en page est là, la page attend."""
    names = ", ".join(f"'{c.removeprefix('rpc/')}'" for c in calls if c != "rpc/admin_overview")
    sql(SLOW_ON % (names, SLOW_S))
    try:
        yield
    finally:
        sql(SLOW_OFF)


def shot(page: Page, name: str, full: bool = True) -> None:
    """Pleine page. Au téléphone, la fenêtre prend la hauteur du document le temps de la prise : la barre du
    bas (fixe) se pose alors en bas de la capture, au lieu de couper la page à la hauteur du premier écran."""
    size = page.viewport_size
    tall = full and size is not None and size["width"] < 700
    if tall:
        height = page.evaluate("Math.max(document.documentElement.scrollHeight, innerHeight)")
        page.set_viewport_size({"width": size["width"], "height": int(height)})
        page.wait_for_timeout(120)
    try:
        page.screenshot(path=str(OUT / f"{name}.png"), full_page=full and not tall)
    finally:
        if tall:
            page.set_viewport_size(size)


def shifts(before: dict, after: dict) -> dict:
    """Ce qui a bougé entre le squelette et la page : le titre, la phrase de tête, chaque tête de section du squelette."""
    moved = {}
    for key in ("h1", "lead", "side", "bar"):
        b, a = before.get(key), after.get(key)
        if b and a:
            d = max(abs(a["top"] - b["top"]), abs(a["left"] - b["left"]))
            if key != "lead":
                d = max(d, abs(a["h"] - b["h"]))
            if d > 0.5:
                moved[key] = round(d, 1)
    if before.get("lead") and after.get("lead") and abs(after["lead"]["h"] - before["lead"]["h"]) > 0.5:
        moved["lead.h"] = round(after["lead"]["h"] - before["lead"]["h"], 1)
    lead_h = moved.pop("lead.h", 0)
    heads = {}
    for hid, top in before["h2"].items():
        if hid in after["h2"]:
            d = round(after["h2"][hid] - top, 1)
            if abs(d) > 0.5:
                heads[hid] = d
    # La première tête de section n'est précédée que de ce qui est fixe et de la phrase de tête : elle ne
    # peut bouger que de ce dont la phrase dépasse sa réserve. Les suivantes suivent des listes dont la
    # longueur vient de la base : leur écart est une mesure, rapportée, pas une promesse.
    order = sorted(before["h2"], key=lambda h: before["h2"][h])
    first_gap = round(heads.get(order[0], 0) - lead_h, 1) if order else 0
    return {"fixed": moved, "lead_h": lead_h, "first_head_gap": first_gap, "heads": heads,
            "missing_h2": [h for h in before["h2"] if h not in after["h2"]], "page_only_h2": [h for h in after["h2"] if h not in before["h2"]]}


# ---------------------------------------------------------------------------------------------
def full_checks(page: Page, w: int) -> None:
    """Les sept pages pleines : 200, le même budget d'appels qu'avant ce lot, aucune phrase d'erreur."""
    for key, path, title, expected, _, _ in SECTIONS:
        page.goto(f"{APP}/login", wait_until="networkidle")
        page.wait_for_timeout(300)
        trace(reset=True)
        resp = page.goto(f"{APP}{path}", wait_until="networkidle")
        page.wait_for_timeout(400)
        calls = sorted(p for p in trace() if p.startswith("rpc/admin_"))
        report["calls"][f"{key}-{w}"] = calls
        check(f"{path} : {len(expected)} appels, les mêmes qu’avant ({w})", bool(resp) and resp.status == 200 and calls == expected, ", ".join(calls) or "aucun appel tracé (KAIRO_SIM_TRACE=1 ?)")
        text = page.locator("main").inner_text()
        check(f"{path} pleine : aucun bloc ne se dit non lu, titre « {title} » ({w})", "pas pu être" not in text and "lecture ratée" not in text and page.locator("main h1").inner_text() == title and page.locator("main[data-skeleton]").count() == 0)
        over = overflow(page)
        check(f"{path} pleine sans débordement ({w})", over <= 0, f"{over} px {wide_elements(page) if over > 0 else ''}")
        unread = page.locator(".adm-badge.is-unread").count()
        check(f"{path} pleine : aucune pastille « non lu » ({w})", unread == 0, str(unread))
        cls = page.evaluate("window.__cls")
        report["measures"][f"cls-sans-attente-{key}-{w}"] = cls
        check(f"{path} : décalage de mise en page nul au chargement sans attente ({w})", cls["sum"] == 0, json.dumps(cls, ensure_ascii=False)[:300])
        report["measures"][f"barre-vue-sans-attente-{key}-{w}"] = page.evaluate("window.__sk.first")


def skeleton_checks(page: Page, w: int) -> None:
    """Chargement direct, lectures retenues : le squelette à la forme de la page, puis la page sans rien bouger."""
    for key, path, title, calls, _, _ in SECTIONS:
        page.goto(f"{APP}/login", wait_until="networkidle")
        lent = slow(calls)
        lent.__enter__()
        t0 = time.time()
        page.goto(f"{APP}{path}", wait_until="commit")
        sk = page.locator("main[data-skeleton]")
        try:
            sk.wait_for(state="visible", timeout=2500)
            seen = round(time.time() - t0, 2)
        except Exception:
            seen = None
        if seen is None:
            check(f"{path} : squelette pendant la lecture ({w})", False, "aucun squelette en 2,5 s : la page attend-elle la lecture avant de rendre ?")
            lent.__exit__(None, None, None)
            continue
        first_opacity = page.evaluate("window.__sk.first")
        page.wait_for_timeout(350)  # les barres n’apparaissent qu’après 190 ms
        before = page.evaluate(GEOM)
        page.evaluate("window.__nav = [document.querySelector('.adm-side'), document.querySelector('.adm-bar')]")
        a11y = page.evaluate(
            """() => { const m = document.querySelector('main[data-skeleton]'); const s = m.querySelector('[role=status]'); const b = m.querySelector('.adm-sk');
                 const cs = getComputedStyle(b);
                 return { busy: m.getAttribute('aria-busy'), said: s ? s.textContent.trim() : '', bars: m.querySelectorAll('.adm-sk').length,
                          anim: cs.animationName, delay: cs.animationDelay, dur: cs.animationDuration, timing: cs.animationTimingFunction, opacity: cs.opacity,
                          h1: m.querySelector('h1').textContent.trim(), small: [...m.querySelectorAll('*')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 10.99 && !e.closest('.sr-only')).length }; }"""
        )
        over = overflow(page)
        sk.wait_for(state="detached", timeout=20000)
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(300)
        lent.__exit__(None, None, None)
        after = page.evaluate(GEOM)
        cls = page.evaluate("window.__cls")
        kept = page.evaluate("window.__nav.every((n, i) => n && n.isConnected && n === document.querySelector(i ? '.adm-bar' : '.adm-side'))")
        dots = page.locator(".adm-badge").count()
        check(f"{path} : la barre du squelette est celle de la page, jamais démontée, et ses pastilles sont arrivées ({w})", kept and dots > 0, f"même nœud : {kept} · {dots} pastilles")
        moved = shifts(before, after)
        report["measures"][f"squelette-{key}-{w}"] = {"vu_apres_s": seen, "opacite_a_l_entree": first_opacity, "a11y": a11y, "cls": cls, "bouge": moved, "hauteur_squelette": before["mainH"], "hauteur_page": after["mainH"]}
        check(f"{path} : squelette vu pendant la lecture, sous le vrai titre, la barre en place ({w})", a11y["h1"] == title and a11y["bars"] > 0 and (before["links"] == 7 if w == 1440 else before["bar"] is not None), f"vu après {seen} s · {a11y['bars']} barres")
        check(f"{path} : `aria-busy` et la phrase du lecteur d’écran ({w})", a11y["busy"] == "true" and a11y["said"].startswith("Lecture"), a11y["said"])
        check(f"{path} : les barres entrent invisibles, délai tenu par le CSS, sans minuterie ({w})", first_opacity == "0" and a11y["anim"].startswith("adm-sk-in") and a11y["delay"].startswith("0.19s") and a11y["opacity"] != "0", f"opacité à l’entrée {first_opacity} · {a11y['anim']} après {a11y['delay']}")
        check(f"{path} : squelette sans débordement ni texte sous 11 px ({w})", over <= 0 and a11y["small"] == 0, f"{over} px · {a11y['small']} textes")
        check(f"{path} : CLS = 0 entre le squelette et la page ({w})", cls.get("error") is None and cls["sum"] == 0, json.dumps(cls, ensure_ascii=False)[:400])
        check(f"{path} : le titre, le haut de la phrase de tête et la barre ne bougent pas ({w})", not moved["fixed"], json.dumps(moved["fixed"], ensure_ascii=False))
        check(f"{path} : chaque tête de section du squelette existe dans la page ({w})", not moved["missing_h2"], ", ".join(moved["missing_h2"]))
        check(f"{path} : la première tête de section ne suit que la phrase de tête ({w})", abs(moved["first_head_gap"]) <= 0.5, f"écart {moved['first_head_gap']} px · phrase de tête {moved['lead_h']:+} px")
        print(f"     mesure ({key}, {w}) : phrase de tête {moved['lead_h']:+} px · têtes {json.dumps(moved['heads'], ensure_ascii=False)} · têtes de la page seule : {moved['page_only_h2']}", flush=True)


def skeleton_shots(page: Page, w: int) -> None:
    """Les captures des squelettes, dans un passage à part : une capture pleine page redimensionne la fenêtre
    le temps de la prise, ce que `layout-shift` relève (marqué « après un geste »). La mesure se fait donc
    sans capture, et la capture sans mesure."""
    for key, path, _, calls, _, _ in SECTIONS:
        page.goto(f"{APP}/login", wait_until="networkidle")
        with slow(calls):
            page.goto(f"{APP}{path}", wait_until="commit")
            sk = page.locator("main[data-skeleton]")
            try:
                sk.wait_for(state="visible", timeout=2500)
                page.wait_for_timeout(350)
                shot(page, f"{key}-lecture-{w}")
            except Exception as e:
                check(f"{path} : capture du squelette ({w})", False, str(e)[:160])
            page.wait_for_load_state("networkidle")


def reduced_motion_checks(browser) -> None:
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, bypass_csp=True, reduced_motion="reduce")
    ctx.route("**/_vercel/**", lambda route: route.fulfill(status=204, body=""))
    login(ctx, OWNER)
    page = ctx.new_page()
    with slow(["rpc/admin_money_detail"]):
        page.goto(f"{APP}/admin/argent", wait_until="commit")
        page.locator("main[data-skeleton]").wait_for(state="visible", timeout=2500)
        page.wait_for_timeout(350)
        anim = page.evaluate("getComputedStyle(document.querySelector('main[data-skeleton] .adm-sk')).animationName")
        page.wait_for_load_state("networkidle")
    check("mouvement réduit : la pulsation du squelette est coupée", "adm-sk-pulse" not in anim and "adm-sk-in" in anim, anim)
    ctx.close()


def client_nav_checks(page: Page) -> None:
    """D'une section à l'autre par la barre, lectures retenues : le squelette de la section visée, la barre immobile."""
    page.goto(f"{APP}/admin", wait_until="networkidle")
    page.evaluate("document.querySelector('.adm-side').__kept = true")
    for key, path, title, _, _, _ in SECTIONS[1:] + SECTIONS[:1]:
        page.wait_for_timeout(300)
        side = page.evaluate("JSON.stringify(document.querySelector('.adm-side').getBoundingClientRect())")
        page.evaluate("window.__cls = { sum: 0, n: 0, entries: [] }")
        held = hold()
        page.locator(f".adm-side-list a.adm-row[href='{path}']").click()
        sk = page.locator("main[data-skeleton]")
        try:
            sk.wait_for(state="visible", timeout=2500)
            h1 = page.locator("main[data-skeleton] h1").inner_text()
            shown = True
        except Exception:
            h1, shown = "", False  # la page était déjà en mémoire (préchargée) : pas de squelette, pas d'attente
        before = page.evaluate(GEOM) if shown else None
        if shown:
            sk.wait_for(state="detached", timeout=20000)
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(250)
        held.wait(timeout=15)
        after = page.evaluate(GEOM)
        # Le CLS de la norme écarte les entrées qui suivent un geste (ici le clic). On les garde toutes dans le
        # rapport, et on exige en plus qu'aucune, geste ou non, ne vienne du contenu : seule la ligne active
        # de la barre (son fond, qui suit le clic) a le droit de bouger.
        cls = page.evaluate("window.__cls")
        standard = round(sum(e["v"] for e in cls["entries"] if not e["input"]), 5)
        in_main = [e for e in cls["entries"] if e["main"]]
        same = page.evaluate("JSON.stringify(document.querySelector('.adm-side').getBoundingClientRect())") == side and page.evaluate("document.querySelector('.adm-side').__kept === true")
        moved = shifts(before, after) if before else {"fixed": {}, "first_head_gap": 0, "lead_h": 0, "heads": {}}
        report["measures"][f"navigation-{key}"] = {"squelette": shown, "cls_norme": standard, "cls": cls, "bouge": moved}
        check(f"vers {path} par la barre : {'le squelette de la section' if shown else 'page déjà en mémoire'}, la barre immobile et jamais remontée", same and page.locator("main h1").inner_text() == title and (not shown or h1 == title), f"squelette={shown}")
        check(f"vers {path} par la barre : CLS = 0, aucun décalage dans le contenu, rien de fixe ne bouge", standard == 0 and not in_main and not moved["fixed"] and abs(moved["first_head_gap"]) <= 0.5,
              json.dumps({"cls_norme": standard, "apres_geste": [e for e in cls["entries"] if e["input"]], "dans_main": in_main, "fixe": moved["fixed"], "premiere_tete": moved["first_head_gap"]}, ensure_ascii=False)[:400])


def failed_checks(page: Page, w: int) -> None:
    """Une lecture ratée : le bloc le dit à sa place, la page tient, jamais un zéro ni la phrase du vide."""
    for key, path, title, _, fns, said in SECTIONS:
        rights(fns, give=False)
        try:
            resp = page.goto(f"{APP}{path}", wait_until="networkidle")
            text = page.locator("main").inner_text()
            states = page.evaluate("[...document.querySelectorAll('main [data-state]')].map(e => e.dataset.state)")
            ok = bool(resp) and resp.status == 200 and all(s in text for s in said) and page.locator("main h1").inner_text() == title and "failed" in states
            check(f"{path}, lecture ratée : la page tient et le dit à sa place ({w})", ok, " · ".join(t for t in text.split("\n") if "pas pu" in t)[:260])
            tone = page.evaluate("(() => { const e = document.querySelector('main [data-state=failed]'); if (!e) return ['', '']; const t = document.createElement('i'); t.style.color = 'var(--warn)'; document.body.append(t); const want = getComputedStyle(t).color; t.remove(); const el = e.matches('p, span') ? e : (e.querySelector('dd + dd, small, p') || e); return [getComputedStyle(el).color, want]; })()")
            check(f"{path}, lecture ratée : en ambre, et dit en toutes lettres ({w})", tone[0] == tone[1] and tone[0] != "", f"{tone[0]} · attendu {tone[1]}")
            over = overflow(page)
            check(f"{path}, lecture ratée : sans débordement ({w})", over <= 0, f"{over} px {wide_elements(page) if over > 0 else ''}")
            if key == "vue":
                # La barre ne dit plus « tout va bien » sans l'avoir lu : un point neutre et un nom lu qui le dit.
                dots = page.evaluate("[...document.querySelectorAll('.adm-badge.is-unread')].filter(e => e.getClientRects().length).map(e => ({ text: e.textContent.trim(), bg: getComputedStyle(e).backgroundColor }))")
                names = page.evaluate("[...document.querySelectorAll('.adm-side-list a.adm-row, .adm-bar a, .adm-bar button')].filter(e => e.getClientRects().length).map(e => e.getAttribute('aria-label') || e.textContent.trim())")
                unread = [n for n in names if "état non lu" in n]
                red = page.evaluate("(() => { const t = document.createElement('i'); t.style.color = 'var(--danger)'; document.body.append(t); const c = getComputedStyle(t).color; t.remove(); return c; })()")
                check(f"barre, vue d’ensemble non lue : un point neutre sans nombre, le nom lu le dit ({w})", len(dots) >= 1 and all(d["text"] == "" and d["bg"] != red for d in dots) and len(unread) >= 1, f"{len(dots)} points · {unread}")
                if w == 1440:
                    check("barre, vue d’ensemble non lue : Argent, IA et Santé, ces trois-là seulement (1440)", sorted(unread) == ["Argent, état non lu", "IA, état non lu", "Santé, état non lu"], str(unread))
                events = page.locator("main").inner_text()
                check(f"{path}, vue d’ensemble non lue : ni chiffre ni « rien à traiter » ({w})", "Rien à traiter" not in events and page.locator("main .adm-num").count() == 0)
            if key == "ia":
                check(f"{path}, travaux non lus : la phrase de la palette ne promet rien à rejouer ({w})", "Rejouer les échecs" not in text)
            if key != "vue":
                lies = [word for word in EMPTY_WORDS if word in text] if key in ("comptes", "sante", "journal") else []
                check(f"{path}, lecture ratée : aucune phrase du vide à la place ({w})", not lies, ", ".join(lies))
            shot(page, f"{key}-ratee-{w}")
        finally:
            rights(fns, give=True)
    # Les variantes : le reste de la page s'affiche quand UNE lecture rate.
    variants = [
        ("vue-partielle", "/admin", ["admin_accounts", "admin_jobs_health"], ["pas pu être"], True),
        ("comptes-revenu", "/admin/comptes", ["admin_accounts_money"], ["Le revenu par compte n’a pas pu être lu"], True),
        ("argent-vue", "/admin/argent", ["admin_overview"], ["Les chiffres n’ont pas pu être lus"], True),
        ("ia-vue", "/admin/ia", ["admin_overview"], ["lecture ratée", "Le coût par compte n’a pas pu être lu"], True),
    ]
    for name, path, fns, said, keeps in variants:
        rights(fns, give=False)
        try:
            resp = page.goto(f"{APP}{path}", wait_until="networkidle")
            text = page.locator("main").inner_text()
            rest = page.locator("main h2").count() >= 1 or page.locator("main table").count() >= 1
            check(f"{path} sans {' ni '.join(fns)} : dit à sa place, le reste de la page s’affiche ({w})", bool(resp) and resp.status == 200 and all(s in text for s in said) and rest == keeps, " · ".join(t for t in text.split("\n") if "pas pu" in t or "ratée" in t)[:260])
            if name == "comptes-revenu":
                # Jamais « 0 € » à la place d'un revenu qu'on n'a pas pu lire : chaque case porte un tiret.
                cells = page.evaluate("[...document.querySelectorAll('td.acc-col-revenu')].map(td => td.textContent.replace('revenu', '').trim())")
                check(f"{path} sans le revenu : chaque case de la colonne porte un tiret, jamais un montant ({w})", len(cells) > 0 and all(c == "—" for c in cells), ", ".join(sorted(set(cells)))[:120])
                # La vue « En perte » se lit sur ce revenu : sa puce ne dit pas 0, et sa liste ne dit pas « aucun compte ».
                chip = page.locator("main nav.acc-views a.acc-view", has_text="En perte")
                count = chip.locator(".acc-view-n [aria-hidden]").inner_text() if chip.locator(".acc-view-n [aria-hidden]").count() else chip.locator(".acc-view-n").inner_text()
                chip.click()
                state = page.locator("main p.adm-state[data-state='failed']").last
                said_view = state.inner_text() if state.count() else ""
                check(f"{path} sans le revenu : « En perte » ne compte pas 0 et sa liste dit que la marge est inconnue ({w})", count == "—" and "marge de chaque compte est inconnue" in said_view and "Aucun compte" not in page.locator("main").inner_text(), f"puce « {count} » · {said_view}")
                shot(page, f"comptes-en-perte-ratee-{w}")
                page.locator("main nav.acc-views a.acc-view", has_text="Tous").click()
            if w == 1440:
                shot(page, f"{name}-ratee-{w}")
        finally:
            rights(fns, give=True)


def card_checks(page: Page, w: int) -> None:
    """La fiche d'un compte : son squelette pendant la lecture, puis une chronologie illisible qui ne fait pas tomber la fiche."""
    page.goto(f"{APP}/admin/comptes", wait_until="networkidle")
    held = hold()
    page.locator(f"a.acc-link[href*='{OTHER_ID}']").first.click()
    panel = page.locator(".acc-panel")
    panel.wait_for(state="visible", timeout=5000)
    sk = panel.locator("[data-skeleton]")
    try:
        sk.wait_for(state="visible", timeout=2500)
        page.wait_for_timeout(350)
        titles = sk.locator("h3").all_inner_texts()
        facts_before = panel.locator("dl.acc-facts > div").count()
        top_before = panel.locator("h3", has_text="Chronologie").first.bounding_box()["y"] - panel.locator("dl.acc-facts").bounding_box()["y"]
        shot(page, f"fiche-lecture-{w}", full=False)
        shown = True
    except Exception:
        titles, shown, facts_before, top_before = [], False, 0, 0.0
    sk.wait_for(state="detached", timeout=20000)
    page.wait_for_load_state("networkidle")
    held.wait(timeout=15)
    real = panel.locator("h3").all_inner_texts()
    check(f"fiche : squelette à sa forme pendant la lecture, sous ses vrais titres ({w})", shown and all(t in real for t in titles) and len(titles) == 2, f"{titles} → {real}")
    facts_after = panel.locator("dl.acc-facts > div").count()
    top_after = panel.locator("h3", has_text="Chronologie").first.bounding_box()["y"] - panel.locator("dl.acc-facts").bounding_box()["y"]
    # Mesuré depuis le haut des chiffres : la ligne sous l'adresse peut gagner une ligne (« venu par … », lu avec la fiche).
    check(f"fiche : ses chiffres tiennent leur place, la chronologie ne descend pas à leur arrivée ({w})", shown and facts_before == facts_after == 8 and abs(top_after - top_before) <= 0.5, f"{facts_before} → {facts_after} chiffres · chronologie {top_after - top_before:+.1f} px")
    rights(["admin_account_timeline"], give=False)
    try:
        page.goto(f"{APP}/admin/comptes?compte={OTHER_ID}", wait_until="networkidle")
        panel.wait_for(state="visible", timeout=5000)
        text = panel.inner_text()
        check(f"fiche, chronologie illisible : la fiche tient, la chronologie le dit ({w})", "pas pu être lu" in text and OTHER in text and "Rien à montrer" not in text, " · ".join(t for t in text.split("\n") if "pas pu" in t)[:200])
        panel.locator("[data-state='failed']").first.scroll_into_view_if_needed()
        shot(page, f"fiche-ratee-{w}", full=False)
    finally:
        rights(["admin_account_timeline"], give=True)


# Ce qui joue sur la fiche, image par image, pendant un geste (attributs, animations, position).
PANEL_WATCH = """() => {
  const w = (window.__pw = { seen: [], on: true }), t0 = performance.now();
  const tick = () => {
    const p = document.querySelector('.acc-panel');
    if (p) {
      for (const a of p.getAnimations()) { const k = a.transitionProperty + ' ' + Math.round(a.effect.getComputedTiming().duration) + (p.hasAttribute('data-leaving') ? ' sortie' : ' entrée'); if (!w.seen.includes(k)) w.seen.push(k); }
      w.last = Math.round(performance.now() - t0);
    }
    if (w.on) requestAnimationFrame(tick);
  };
  tick();
}"""
PANEL_STOP = "() => { window.__pw.on = false; return window.__pw; }"


def panel_motion_checks(page: Page, w: int) -> None:
    """Rien au premier rendu d'une adresse de fiche ; fermée à la souris, elle sort en 180 ms ; au clavier, d'un coup."""
    panel = page.locator(".acc-panel")
    address = f"{APP}/admin/comptes?compte={OTHER_ID}"
    page.add_init_script("(" + PANEL_WATCH + ")()")  # dès la première image
    page.goto(address, wait_until="networkidle")
    first = page.evaluate(PANEL_STOP)
    check(f"fiche ouverte par son adresse : rien ne s’anime au premier rendu ({w})", panel.count() == 1 and first["seen"] == [] and first.get("last") is not None, json.dumps(first, ensure_ascii=False))

    def close(how: str) -> dict:
        page.evaluate(PANEL_WATCH)
        page.keyboard.press("Escape") if how == "clavier" else panel.locator(".acc-close").click()
        panel.wait_for(state="detached", timeout=4000)
        return page.evaluate(PANEL_STOP)

    out = close("souris")
    page.wait_for_timeout(80)
    back = page.evaluate("document.activeElement?.getAttribute('href') ?? ''")
    check(f"fiche fermée à la souris : elle sort en 180 ms (transform, opacity), puis le focus est sur sa ligne ({w})", sorted(out["seen"]) == ["opacity 180 sortie", "transform 180 sortie"] and OTHER_ID in back and "compte=" not in page.url.split("/admin/comptes")[1], f"{out['seen']} · focus {back}")
    page.locator(f"a.acc-link[href*='{OTHER_ID}']").first.click()
    panel.wait_for(state="visible")
    page.wait_for_timeout(350)
    out = close("clavier")
    check(f"fiche fermée par Échap : aucune sortie ({w})", out["seen"] == [], str(out["seen"]))
    # Rouverte pendant sa sortie : elle revient, elle ne disparaît pas.
    page.locator(f"a.acc-link[href*='{OTHER_ID}']").first.click()
    page.wait_for_timeout(350)
    page.evaluate(f"""() => {{ document.querySelector('.acc-close').dispatchEvent(new MouseEvent('click', {{ bubbles: true, cancelable: true, detail: 1 }}));
      setTimeout(() => document.querySelector("a.acc-link[href*='{OTHER_ID}']").dispatchEvent(new MouseEvent('click', {{ bubbles: true, cancelable: true, detail: 1 }})), 70); }}""")
    page.wait_for_timeout(700)
    state = page.evaluate("(() => { const p = document.querySelector('.acc-panel'); return p ? { sort: p.hasAttribute('data-leaving'), inerte: p.inert, opacite: getComputedStyle(p).opacity } : null; })()")
    check(f"fiche rouverte pendant sa sortie : elle est là, entière ({w})", state == {"sort": False, "inerte": False, "opacite": "1"}, json.dumps(state, ensure_ascii=False))
    page.emulate_media(reduced_motion="reduce")
    out = close("souris")
    check(f"fiche fermée à la souris, mouvement réduit : aucune sortie ({w})", out["seen"] == [], str(out["seen"]))
    page.emulate_media(reduced_motion="no-preference")


def wide_line_checks(browser) -> None:
    """Au-delà de 1600 px, la page centrée glisse moins que la barre : le trait d'attente suit la barre, pas la page."""
    ctx = new_ctx(browser, (1920, 900))
    login(ctx, OWNER)
    page = ctx.new_page()
    page.goto(f"{APP}/admin/argent", wait_until="networkidle")
    spot = """() => { const x = (s) => document.querySelector(s).getBoundingClientRect(); const l = x('.adm-progress'), c = x('.adm-side-clip');
      return { trait: Math.round(l.left * 10) / 10, barre: Math.round(c.right * 10) / 10, droite: Math.round(l.right), haut: l.top, ecran: innerWidth }; }"""
    rest = page.evaluate(spot)
    gap = rest["trait"] - rest["barre"]
    for name in ("repli", "dépli"):
        page.locator(".adm-side-toggle").click()
        page.evaluate("for (const a of document.getAnimations()) { a.pause(); }")
        path = []
        for t in (0, 60, 120, 180):
            page.evaluate("(t) => { for (const a of document.getAnimations()) a.currentTime = t; }", t)
            path.append(page.evaluate(spot))
        page.evaluate("for (const a of document.getAnimations()) a.finish()")
        page.wait_for_timeout(150)
        end = page.evaluate(spot)
        steps = [round(p["trait"] - p["barre"] - gap, 1) for p in path]
        moved = round(path[-1]["trait"] - path[0]["trait"])
        check(f"1920 px, {name} : le trait d’attente garde son écart à la barre pendant tout le trajet, et finit au bord droit", all(abs(d) <= 1 for d in steps) and abs(moved) > 100 and end["droite"] == end["ecran"] and end["haut"] == 0, json.dumps({"écart en plus": steps, "trajet": moved, "au repos": end}, ensure_ascii=False))
    ctx.close()


BLOCKED_ID = "00000000-0000-4000-8000-00000000a004"
BLOCK = f"insert into public.account_block (user_id, reason, blocked_at) values ('{BLOCKED_ID}', 'paiements contestés', now() - interval '5 days') on conflict (user_id) do nothing"


def gesture_checks(browser) -> None:
    """Après chaque geste, la page affichée est à jour, sans rechargement. Un échec se voit par intermittence :
    chaque geste est répété, processeur ralenti quatre fois, le premier dans un navigateur neuf (cache vide)."""
    ctx = new_ctx(browser, VIEWPORTS[1440])
    login(ctx, OWNER)
    page = ctx.new_page()
    cdp = ctx.new_cdp_session(page)

    def settled(locator, n: int = 0) -> bool:
        end = time.time() + 6
        while time.time() < end:
            if locator.count() == n:
                return True
            page.wait_for_timeout(50)
        return False

    none_blocked = page.locator("section[aria-labelledby=sp-blocked]", has_text="Aucun compte suspendu.")
    stuck = []
    for i in range(16):
        if i == 1:
            cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        sql(BLOCK)
        page.goto(f"{APP}/admin/support", wait_until="load")
        line = page.locator(".sp-blocked li")
        line.get_by_role("button", name="Rendre l’accès…").click()
        line.locator(".hs-confirm").get_by_role("button", name="Rendre l’accès", exact=True).click()
        fresh = settled(none_blocked, 1)
        if i == 0:
            check("« Rendre l’accès », premier geste de la première page : la liste se met à jour", fresh)
        if not fresh:
            stuck.append(i)
    check("« Rendre l’accès » 16 fois : jamais figé", not stuck, f"figé aux essais {stuck}" if stuck else "0 figé sur 16")

    random.seed(7)
    stuck = 0
    for _ in range(15):
        sql(BLOCK)
        page.goto(f"{APP}/admin/support", wait_until="networkidle")
        page.locator(".sp-blocked li").wait_for()
        sql("delete from public.account_block where true")
        page.evaluate("(d) => { window.next.router.refresh(); setTimeout(() => window.next.router.refresh(), d); }", random.randint(0, 80))
        stuck += not settled(none_blocked, 1)
    check("deux relectures empilées exprès (0 à 80 ms d’écart), 15 fois : la page finit à jour", stuck == 0, f"{stuck} figée(s) sur 15")

    bad = []
    for _ in range(4):  # la fiche : suspendre, puis rendre ; la ligne, la fiche et la barre d'actions suivent
        page.goto(f"{APP}/admin/comptes?compte={OTHER_ID}", wait_until="networkidle")
        panel = page.locator(".acc-panel")
        bar = panel.locator(".acc-actbar")
        bar.get_by_role("button", name="Suspendre", exact=True).click()
        panel.get_by_role("button", name="Suspendre l’accès", exact=True).click()
        if not (settled(bar.get_by_role("button", name="Rendre l’accès", exact=True), 1) and settled(panel.locator(".acc-panel-sub", has_text="Suspendu"), 1)):
            bad.append("suspendre")
        bar.get_by_role("button", name="Rendre l’accès", exact=True).click()
        if not (settled(bar.get_by_role("button", name="Suspendre", exact=True), 1) and settled(panel.locator(".acc-panel-sub", has_text="Suspendu"), 0)):
            bad.append("rendre")
    check("fiche : suspendre puis rendre l’accès, 4 fois : la fiche est à jour", not bad, ", ".join(bad))

    bad = []
    for _ in range(3):  # Santé : couper puis rallumer un interrupteur
        page.goto(f"{APP}/admin/sante", wait_until="networkidle")
        line = page.locator(".hs-switches li", has_text="Courrier")
        for _ in range(2):
            off = "Coupé" in line.inner_text()
            verb, want = ("Rallumer", "Allumé") if off else ("Couper", "Coupé")
            line.get_by_role("button", name=f"{verb}…").click()
            line.locator(".hs-confirm").get_by_role("button", name=verb, exact=True).click()
            if not settled(line.locator(".health-mark", has_text=want), 1):
                bad.append(verb)
    check("Santé : couper et rallumer un interrupteur, 3 fois : la ligne est à jour", not bad, ", ".join(bad))

    sql("drop table if exists public.zz_fin1_jobs; create table public.zz_fin1_jobs as select * from public.llm_job")
    back = "update public.llm_job j set status = b.status, attempts = b.attempts, last_error = b.last_error, started_at = b.started_at, finished_at = b.finished_at, run_after = b.run_after from public.zz_fin1_jobs b where b.id = j.id"
    bad, counts = [], []
    try:
        for how in ("ligne", "palette", "ligne", "palette"):  # IA : un travail par sa ligne, tous par la palette
            # La ligne ne relit pas la page, c'est voulu (replayJobAction) : elle garde « Remis en file. » sous les yeux.
            page.goto(f"{APP}/admin/ia", wait_until="networkidle")
            replay = page.locator("main .adm-jobs button", has_text="Rejouer")
            n = replay.count()
            failed = int(sql("select count(*) from public.llm_job where status = 'failed'"))
            if how == "ligne":
                replay.first.click()
            else:
                page.keyboard.press("Meta+k")
                page.locator(".apal input").wait_for()
                page.keyboard.type("rejouer")
                page.locator(".apal [cmdk-item]", has_text="Rejouer les échecs").click()
                page.locator(".apal-title").wait_for()
                page.locator(".apal").get_by_role("button", name="Rejouer", exact=False).last.click()
            end = time.time() + 6
            while time.time() < end and replay.count() >= n:
                page.wait_for_timeout(50)
            left = int(sql("select count(*) from public.llm_job where status = 'failed'"))
            page.wait_for_timeout(300)
            shown = replay.count()
            said = page.locator("main .adm-jobs .adm-done", has_text="Remis en file").count()
            page.reload(wait_until="networkidle")
            truth = replay.count()
            counts.append(f"{how} : {n} → {shown} boutons (rechargée : {truth}), échecs {failed} → {left}, « Remis en file » {said}")
            if not (n > 0 and (said == 1 and shown == n - 1 and truth < n if how == "ligne" else left < failed and shown == truth)):
                bad.append(how)
            sql(back)
    finally:
        sql(back + "; drop table public.zz_fin1_jobs")
    check("IA : un travail rejoué garde « Remis en file. » sur sa ligne ; tous rejoués par la palette, la page montre ce qu’un rechargement montre", not bad, " · ".join(counts))
    ctx.close()


def guard_checks(browser) -> None:
    """La garde : un autre compte et un visiteur sans session reçoivent la page introuvable, y compris quand une lecture rate."""
    ctx = new_ctx(browser, VIEWPORTS[1440])
    login(ctx, OTHER)
    page = ctx.new_page()
    anon = new_ctx(browser, VIEWPORTS[1440]).new_page()
    rights(["admin_overview"], give=False)
    try:
        for _, path, title, _, _, _ in SECTIONS:
            resp = page.goto(f"{APP}{path}", wait_until="networkidle")
            body = page.locator("body").inner_text()
            check(f"{path} : page introuvable pour un autre compte, aucun squelette ni titre de l’admin", bool(resp) and resp.status == 404 and page.locator(".adm-side, main[data-skeleton], .adm-state").count() == 0 and "pas pu" not in body, str(resp.status if resp else None))
            resp = anon.goto(f"{APP}{path}", wait_until="networkidle")
            check(f"{path} : fermé à un visiteur sans session", bool(resp) and (resp.status == 404 or "/login" in anon.url) and anon.locator(".adm-side, main[data-skeleton]").count() == 0, f"{resp.status if resp else None} · {anon.url.replace(APP, '')}")
    finally:
        rights(["admin_overview"], give=True)
    ctx.close()


def empty_checks(pages: dict) -> None:
    """Une base sans rien : chaque bloc dit en une phrase ce qu'il n'y a pas. Écrit dans la base LOCALE du banc (jetable)."""
    # Le journal refuse DELETE (déclencheur de la 241) : seul TRUNCATE le vide, et seulement ici, sur la base du banc.
    for statement in [
        "truncate table public.admin_audit_log",
        "delete from public.account_deletion where true",
        "delete from public.account_block where true",
        "delete from public.llm_job where true",
        "delete from public.llm_usage where true",
        "delete from public.subscription_mrr_event where true",
        "delete from public.subscription where true",
        "delete from public.signup_attribution where true",
        "delete from public.admin_daily where true",
        "delete from public.sentinel_run where true",
        "delete from auth.users where id <> public.kairo_owner_id()",
    ]:
        try:
            sql(statement)
        except subprocess.CalledProcessError as e:
            print(f"     (vide) non exécuté : {statement} — {e.stderr.strip()[:160]}", flush=True)
    expected = {
        "vue": ["Rien à traiter", "Aucun compte pour l’instant"],
        # Le propriétaire reste toujours dans le registre : la table n'est vide que sous un filtre (contrôle à part).
        "comptes": ["aucun compte hors le tien"],
        "argent": ["Aucun", "Pas encore de courbe"],
        "ia": ["Aucun"],
        "sante": [],
        "support": ["Rien à traiter sur les comptes", "Aucun compte suspendu.", "Aucun geste de support pour l’instant"],
        "journal": ["Aucun geste pour l’instant."],
    }
    for w, page in pages.items():
        for key, path, title, _, _, _ in SECTIONS:
            resp = page.goto(f"{APP}{path}", wait_until="networkidle")
            text = page.locator("main").inner_text()
            states = page.evaluate("[...document.querySelectorAll('main [data-state]')].map(e => e.dataset.state + ' : ' + e.textContent.trim().slice(0, 90))")
            report["measures"][f"vide-{key}-{w}"] = states
            ok = bool(resp) and resp.status == 200 and all(s in text for s in expected[key]) and "pas pu être" not in text and "lecture ratée" not in text
            check(f"{path} vide : chaque bloc le dit en une phrase, sans se dire non lu ({w})", ok and overflow(page) <= 0, " | ".join(states)[:420])
            bang = [s for s in states if "!" in s or "—" in s]
            check(f"{path} vide : ni point d’exclamation ni tiret long ({w})", not bang, " | ".join(bang))
            shot(page, f"{key}-vide-{w}")
            if key == "comptes":
                page.locator("main nav.acc-views a.acc-view", has_text="Payants").click()
                state = page.locator("main p.adm-state[data-state='empty']")
                said = state.inner_text() if state.count() == 1 else ""
                current = page.locator("main nav.acc-views a.acc-view[aria-current='true']").inner_text()
                check(f"{path} : un filtre sans compte le dit, et la table s’efface ({w})", said == "Aucun compte dans cette vue." and page.locator("main table.acc-table").count() == 0 and current.startswith("Payants"), f"{said} | vue : {current}")
                page.wait_for_timeout(300)  # la puce change de fond en fondu : la capture attend qu'il soit posé
                shot(page, f"comptes-vide-filtre-{w}")


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    # Le journal du banc est vide : on y pose les mêmes gestes inventés que le banc des pages (rejouable).
    seed = Path(__file__).resolve().parents[2] / "admin-v3-pages" / "bench" / "seed-journal.sql"
    if PHASES & {"plein", "squelette"} and sql("select count(*) from public.admin_audit_log") == "0":
        subprocess.run(["psql", "-X", "-q", DB, "-v", "ON_ERROR_STOP=1", "-f", str(seed)], check=True, stdout=subprocess.DEVNULL)
    with sync_playwright() as p:
        exe = os.environ.get("KAIRO_BENCH_CHROMIUM")
        browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        pages: dict[int, Page] = {}
        errs: list[str] = []
        label = [""]
        for w, size in VIEWPORTS.items():
            ctx = new_ctx(browser, size) if w == 1440 else browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=True, bypass_csp=True)
            ctx.route("**/_vercel/**", lambda route: route.fulfill(status=204, body=""))
            ctx.add_init_script(INIT)
            login(ctx, OWNER)
            page = ctx.new_page()
            watch(page, errs, label)
            pages[w] = page
        for w, page in pages.items():
            if "plein" in PHASES:
                label[0] = f"plein-{w}"
                full_checks(page, w)
            if "squelette" in PHASES:
                label[0] = f"squelette-{w}"
                skeleton_checks(page, w)
                skeleton_shots(page, w)
        if "squelette" in PHASES:
            label[0] = "navigation"
            client_nav_checks(pages[1440])
            reduced_motion_checks(browser)
        check("aucune erreur console sur les pages pleines et les squelettes", not errs, "; ".join(errs)[:700])
        before = len(errs)
        for w, page in pages.items():
            if "rate" in PHASES:
                failed_checks(page, w)
            if "fiche" in PHASES:
                card_checks(page, w)
                panel_motion_checks(page, w)
        del errs[before:]  # les refus de ces lectures sont voulus
        if "large" in PHASES:
            wide_line_checks(browser)
        if "garde" in PHASES:
            guard_checks(browser)
        if "gestes" in PHASES:
            gesture_checks(browser)
        if "vide" in PHASES:
            before = len(errs)
            empty_checks(pages)
            check("aucune erreur console sur les états vides", len(errs) == before, "; ".join(errs[before:])[:700])
        browser.close()
    (OUT / "states-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    failed = [c for c in report["checks"] if not c["ok"]]
    print(f"\n{len(report['checks']) - len(failed)}/{len(report['checks'])} vérifications des états passées")
    for c in failed:
        print(f"  ÉCHEC {c['name']} — {c['detail']}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
