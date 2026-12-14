"""Banc admin v3, le mouvement : Playwright SANS fenêtre, 1440 et 390, base locale, données inventées.

Lancé par le banc du lot 5 (KAIRO_BENCH_EXTRA), sur la même app. Rien n'est écrit en base : ce script ne
fait que plier, ouvrir, fermer et naviguer. Le navigateur sans écran de cette machine ne rend qu'une
douzaine d'images par seconde : on ne mesure donc pas un rythme d'images, mais ce qui n'en dépend pas
(même méthode que docs/plans/admin-v3-shell/bench/check_shell.py) :
  - ce qui s'anime, lu par l'API Web Animations (propriété, durée, courbe) : on fige, on avance à la main ;
  - la reprise après interruption (un second geste à 70 ms repart de la position courante) ;
  - le travail du fil principal par image (mise en page + styles + script ; borne de l'image la plus chargée,
    médiane de 5, 16,7 ms au plus), et ce que le glissement de la colonne y ajoute (passages alternés) ;
  - les décalages de mise en page (`layout-shift`) pendant le mouvement.
Dans l'ordre : le pliage, la feuille « Plus », la palette, le changement de section, G puis J sur Comptes,
la fiche d'un compte, la bulle du rail, le mouvement réduit élément par élément, puis les planches
d'images clés (KAIRO_MOTION_BOARDS=1). KAIRO_MOTION_TAG=avant|apres nomme le rapport et les planches.
"""

from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import Page, Route, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "admin-v3-shell" / "bench"))

from check import APP, OUT, OWNER, login, new_ctx, watch  # noqa: E402
from check_shell import INIT, SHELL  # noqa: E402

TAG = os.environ.get("KAIRO_MOTION_TAG", "apres")
BOARDS = bool(os.environ.get("KAIRO_MOTION_BOARDS"))
FRAME_MS = 16.7
T_FAST, T_MODAL, T_MED = 120, 180, 190
EASE = "cubic-bezier(0.22, 1, 0.36, 1)"
# Ce qui a le droit de s'animer dans l'admin : transform, opacity, et les couleurs d'un survol ou d'un état.
MOVES = {"transform", "translate", "scale", "rotate"}
FADES = {"opacity", "color", "background-color", "border-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color"}
ALLOWED = MOVES | FADES | {"visibility"}
report: dict = {"tag": TAG, "checks": [], "measures": {}}


def check(name: str, ok: bool, detail: str = "") -> None:
    report["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
    print(("OK   " if ok else "ÉCHEC ") + name + (f" — {detail}" if detail else ""))


def measure(name: str, value) -> None:
    report["measures"][name] = value


def j(v) -> str:
    return json.dumps(v, ensure_ascii=False)


# Dans la page : figer les animations d'une zone, les avancer à la main, les décrire.
TOOLS = """(() => {
  if (window.__m) return;
  const kind = (a) => (a instanceof CSSTransition ? 'transition' : a instanceof CSSAnimation ? 'keyframes' : 'waapi');
  const prop = (a) => a instanceof CSSTransition ? a.transitionProperty : a instanceof CSSAnimation ? a.animationName
    : [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k)).filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)))].join('+');
  const who = (t, pe) => t.tagName.toLowerCase() + [...t.classList].filter((c) => !c.startsWith('is-')).slice(0, 2).map((c) => '.' + c).join('') + (pe || '');
  const m = (window.__m = { held: [], seen: new Set() });
  m.desc = (a) => { const c = a.effect.getComputedTiming(); return { el: who(a.effect.target, a.effect.pseudoElement), kind: kind(a), prop: prop(a), ms: Math.round(c.duration), delay: Math.round(c.delay), easing: a.effect.getTiming().easing }; };
  // `=sélecteur` : la cible elle-même ; `sélecteur` : la cible ou un de ses parents.
  m.inScope = (a, scope) => { const t = a.effect && a.effect.target; return !!t && scope.split(',').map((s) => s.trim()).some((s) => (s[0] === '=' ? t.matches(s.slice(1)) : !!t.closest(s))); };
  m.hold = async (scope, waitMs) => {
    const t0 = performance.now();
    let anims = [];
    for (;;) {
      anims = document.getAnimations().filter((a) => m.inScope(a, scope) && a.playState === 'running' && Number.isFinite(a.effect.getComputedTiming().endTime) && a.effect.getComputedTiming().endTime < 2000);
      if (anims.length || performance.now() - t0 > waitMs) break;
      await new Promise((r) => setTimeout(r, 4));
    }
    anims.forEach((a) => a.pause());
    m.held = anims;
    return anims.map(m.desc);
  };
  m.seek = (ms) => m.held.forEach((a) => { try { a.currentTime = Math.min(ms, a.effect.getComputedTiming().endTime); } catch (e) {} });
  m.release = () => { m.held.forEach((a) => { try { a.finish(); } catch (e) {} }); m.held = []; };
  // Tout ce qui s'anime pendant une fenêtre de temps (pour un trajet qu'on ne fige pas : une navigation).
  m.watch = (scope) => {
    m.seen = new Set(); m.watching = true;
    const tick = () => {
      for (const a of document.getAnimations()) if (m.inScope(a, scope)) { const d = m.desc(a); m.seen.add(d.el + ' · ' + d.kind + ' ' + d.prop + ' ' + d.ms + 'ms'); }
      if (m.watching) setTimeout(tick, 8);
    };
    tick();
  };
  m.unwatch = () => { m.watching = false; return [...m.seen].sort(); };
})()"""

FOLD = """() => {
  const clip = document.querySelector('.adm-side-clip'), wrap = document.querySelector('.adm-shell > .adm-wrap'), side = document.querySelector('.adm-side').getBoundingClientRect();
  const x = new DOMMatrix(getComputedStyle(clip).transform).m41, r1 = (v) => Math.round(v * 10) / 10;
  const edge = side.left + side.width + x, left = wrap.getBoundingClientRect().left, page = (wrap.querySelector(':scope > .adm') || wrap).getBoundingClientRect().left;
  return { clip: r1(x), edge: r1(edge), wrap: r1(left), page: r1(page), margin: parseFloat(getComputedStyle(wrap).marginLeft), under: r1(Math.max(0, edge - left)), gap: r1(left - edge), over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
}"""

# Les transitions et animations déclarées sur un élément, telles que le navigateur les a calculées.
DECLARED = """(sels) => sels.map(([sel, pseudo]) => {
  const e = document.querySelector(sel);
  if (!e) return { sel: sel + (pseudo || ''), missing: true };
  const cs = getComputedStyle(e, pseudo || null), ms = (s) => (s.endsWith('ms') ? parseFloat(s) : parseFloat(s) * 1000);
  const props = cs.transitionProperty.split(', '), durs = cs.transitionDuration.split(', '), delays = cs.transitionDelay.split(', '), eases = cs.transitionTimingFunction.split(/, (?![^(]*\\))/);
  const list = props.map((p, i) => ({ p, ms: Math.round(ms(durs[i % durs.length]) * 100) / 100, delay: ms(delays[i % delays.length]), ease: eases[i % eases.length] })).filter((t) => t.p !== 'none');
  const anim = cs.animationName === 'none' ? null : { name: cs.animationName, ms: ms(cs.animationDuration.split(', ')[0]), count: cs.animationIterationCount };
  return { sel: sel + (pseudo || ''), list, anim };
})"""


def tools(page: Page) -> None:
    page.evaluate(TOOLS)


def hold(page: Page, scope: str, wait_ms: int = 500) -> list[dict]:
    tools(page)
    return page.evaluate("([s, w]) => window.__m.hold(s, w)", [scope, wait_ms])


def seek(page: Page, ms: float) -> None:
    page.evaluate("(ms) => window.__m.seek(ms)", ms)


def release(page: Page) -> None:
    page.evaluate("window.__m && window.__m.release()")


def brief(anims: list[dict]) -> list[str]:
    return sorted({f"{a['el']} · {a['kind']} {a['prop']} {a['ms']}ms{' +' + str(a['delay']) + 'ms' if a['delay'] else ''} {a['easing']}" for a in anims})


def shifts(page: Page, since: int = 0) -> dict:
    """Les décalages de mise en page relevés depuis `since` : hors geste (ceux qui comptent), et après un geste."""
    s = page.evaluate("window.__shell ? window.__shell.shifts : []")[since:]
    return {"hors geste": round(sum(e["v"] for e in s if not e["input"]), 4), "après un geste": round(sum(e["v"] for e in s if e["input"]), 4)}


# Où se produit chaque décalage : dans la fiche d'un compte (son contenu qui arrive), ou dans le fond de la page.
WHERE = """(() => {
  const w = (window.__where = []);
  const zone = (n) => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return !e ? 'retiré' : e.closest('.acc-panel') ? 'fiche' : 'fond'; };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) w.push({ v: e.value, t: Math.round(e.startTime), input: e.hadRecentInput, zones: [...new Set((e.sources || []).map((s) => zone(s.node)))], nodes: (e.sources || []).slice(0, 4).map((s) => { const n = s.node && (s.node.nodeType === 1 ? s.node : s.node.parentElement); return (n ? n.tagName.toLowerCase() + '.' + [...n.classList].join('.') : 'retiré') + ' ' + [s.previousRect.x, s.previousRect.y, s.previousRect.width, s.previousRect.height].map(Math.round).join(',') + ' → ' + [s.currentRect.x, s.currentRect.y, s.currentRect.width, s.currentRect.height].map(Math.round).join(','); }) }); }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
})()"""


def where_mark(page: Page) -> int:
    return page.evaluate("window.__where ? window.__where.length : 0")


def where(page: Page, since: int = 0) -> dict:
    """La somme des décalages depuis `since`, par zone touchée (un décalage qui touche le fond compte pour le fond)."""
    out: dict = {}
    for e in page.evaluate("window.__where || []")[since:]:
        z = "fond" if "fond" in e["zones"] else "fiche" if "fiche" in e["zones"] else "retiré"
        out[z] = round(out.get(z, 0) + e["v"], 4)
    return out


def shift_list(page: Page, since: int = 0) -> list[dict]:
    """Les entrées `layout-shift` depuis `since`, une par image où quelque chose s'est décalé."""
    return page.evaluate("window.__shell ? window.__shell.shifts : []")[since:]


def shift_mark(page: Page) -> int:
    return page.evaluate("window.__shell ? window.__shell.shifts.length : 0")


DUR = ("LayoutDuration", "RecalcStyleDuration", "ScriptDuration")


SLICE_MS = 120  # la tranche du geste : l'appui, son écouteur, et la première image qui le suit


def cost(page: Page, act, reset, n: int = 5, wait_ms: int = 600) -> dict:
    """Le travail du fil principal pendant un geste, médiane de n passages.

    `work` : tout le travail de la fenêtre. `image` : une borne du travail de l'image la plus chargée, le plus
    grand de deux relevés, la tranche du geste (120 ms) et tout le reste de la fenêtre. Le relevé se fait entre
    deux tâches du fil principal, il ne coupe donc jamais la mise à jour d'une image en deux.
    """
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")

    def perf() -> dict:
        return {x["name"]: x["value"] for x in cdp.send("Performance.getMetrics")["metrics"]}

    def spent(a: dict, b: dict) -> float:
        return round(sum((b[k] - a[k]) * 1000 for k in DUR), 1)

    samples = []
    for i in range(n):
        if i:
            reset()
            page.wait_for_timeout(400)
        before = perf()
        act()
        page.wait_for_timeout(SLICE_MS)
        mid = perf()
        page.wait_for_timeout(max(wait_ms - SLICE_MS, 0))
        after = perf()
        one = {k: round((after[k] - before[k]) * 1000, 1) for k in DUR}
        one["LayoutCount"] = int(after["LayoutCount"] - before["LayoutCount"])
        one["work"] = round(sum(one[k] for k in DUR), 1)
        one["geste"], one["suite"] = spent(before, mid), spent(mid, after)
        one["image"] = max(one["geste"], one["suite"])
        samples.append(one)
    cdp.detach()
    samples.sort(key=lambda c: c["work"])
    mid_one = samples[len(samples) // 2]
    images = sorted(c["image"] for c in samples)
    return {"image": images[len(images) // 2], "les images": images, "médiane": mid_one, "les passages": [c["work"] for c in samples]}


def frame_ok(c: dict) -> bool:
    return c["image"] <= FRAME_MS


FRAME_RULE = f"aucune image ne coûte plus de {FRAME_MS} ms au fil principal (borne : la tranche du geste, {SLICE_MS} ms, ou tout le reste de la fenêtre ; médiane de 5)"


def fold_ab(page: Page, mod: str, press, pairs: int = 8) -> None:
    """Ce que le glissement de la colonne ajoute au repli, sur le même build : passages alternés, glissement
    actif puis coupé (sans `CSSTransition`, `applySide` ne mesure ni n'anime rien : le chemin d'avant)."""
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")

    def perf() -> dict:
        return {x["name"]: x["value"] for x in cdp.send("Performance.getMetrics")["metrics"]}

    page.evaluate("() => { window.__CT = window.CSSTransition; }")
    runs: dict = {"avec": [], "sans": []}
    for i in range(pairs * 2):
        mode = "avec" if i % 2 == 0 else "sans"
        page.keyboard.press(f"{mod}+Backslash")  # dépliée, sans trajet
        page.evaluate("(on) => { window.CSSTransition = on ? window.__CT : undefined; }", mode == "avec")
        page.wait_for_timeout(400)
        before = perf()
        press()
        page.wait_for_timeout(60)
        gliding = page.evaluate("document.querySelector('.adm-shell > .adm-wrap').getAnimations().length")
        page.wait_for_timeout(540)
        after = perf()
        runs[mode].append({"work": round(sum((after[k] - before[k]) * 1000 for k in DUR), 1), "mises en page": int(after["LayoutCount"] - before["LayoutCount"]), "glissement": gliding})
        page.evaluate("() => { window.CSSTransition = window.__CT; }")
    cdp.detach()
    med = lambda xs: sorted(xs)[len(xs) // 2]  # noqa: E731
    gaps = sorted(round(a["work"] - b["work"], 1) for a, b in zip(runs["avec"], runs["sans"]))
    lay = {k: sorted({r["mises en page"] for r in v}) for k, v in runs.items()}
    out = {"travail, médiane avec": med([r["work"] for r in runs["avec"]]), "travail, médiane sans": med([r["work"] for r in runs["sans"]]), "écart par paire, médiane": med(gaps), "écarts": gaps, "avec": sorted(r["work"] for r in runs["avec"]), "sans": sorted(r["work"] for r in runs["sans"]), "mises en page": lay}
    measure(f"pliage au clic · ce qu'ajoute le glissement de la colonne ({pairs} paires alternées, ms sur 600 ms)", out)
    ok = all(r["glissement"] == 1 for r in runs["avec"]) and all(r["glissement"] == 0 for r in runs["sans"])
    extra = med([r["mises en page"] for r in runs["avec"]]) - med([r["mises en page"] for r in runs["sans"]])
    check("pliage au clic : le glissement de la colonne ajoute deux mises en page par clic (le départ et l'arrivée), pas une par image", ok and extra <= 2, j({"mises en page": lay, "de plus": extra, "travail, écart par paire (médiane)": med(gaps)}))


def settle(page: Page, ms: int = 400) -> None:
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(ms)


def toggle_click(page: Page) -> None:
    box = page.locator(".adm-side-toggle").bounding_box()
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)


def set_side(page: Page, state: str) -> None:
    page.evaluate(f"localStorage.setItem('kairo.admin.sidebar', '{state}')")


# ---------------------------------------------------------------------------------------------
# 1. Le pliage de la barre
# ---------------------------------------------------------------------------------------------
def fold_checks(page: Page, mod: str) -> None:
    page.goto(f"{APP}/admin", wait_until="networkidle")
    set_side(page, "expanded")
    page.goto(f"{APP}/admin/argent", wait_until="networkidle")
    page.wait_for_timeout(300)
    tools(page)
    rest = page.evaluate(FOLD)
    mark = shift_mark(page)

    # Repli au clic : ce qui s'anime, puis le trajet figé.
    toggle_click(page)
    anims = hold(page, ".adm-side, =.adm-shell > .adm-wrap")
    props = sorted({a["prop"] for a in anims})
    slides = sorted({(a["ms"], a["easing"]) for a in anims if a["prop"] in MOVES})
    path = []
    for t in (0, 30, 60, 95, 130, 160, 190):
        seek(page, t)
        path.append(page.evaluate(FOLD))
    column = [a for a in anims if a["el"].startswith("div.adm-wrap")]
    seek(page, 70)
    held = page.evaluate(FOLD)
    toggle_click(page)  # second geste, en route
    resumed = page.evaluate(FOLD)
    back = hold(page, ".adm-side, =.adm-shell > .adm-wrap", 200)
    release(page)
    page.wait_for_timeout(300)
    end = page.evaluate(FOLD)
    measure("pliage au clic · ce qui s'anime", brief(anims))
    measure("pliage au clic · trajet (0, 30, 60, 95, 130, 160, 190 ms)", {"repos": rest, "bord de la barre": [p["edge"] for p in path], "bord du contenu": [p["wrap"] for p in path], "contenu sous la barre (px)": [p["under"] for p in path], "écart barre-contenu (px)": [p["gap"] for p in path], "marge calculée": sorted({p["margin"] for p in path}), "débordement": max(p["over"] for p in path)})
    measure("pliage au clic · second geste à 70 ms", {"avant": held, "après": resumed, "retour": brief(back), "fin": end})
    check("pliage au clic : seuls transform, opacity et des couleurs s'animent (aucune propriété de mise en page)", bool(anims) and set(props) <= ALLOWED, j(props))
    check(f"pliage au clic : chaque glissement dure {T_MED} ms sur la courbe des tokens", slides == [(T_MED, EASE)], j(slides))
    under = max(p["under"] for p in path)
    check("pliage au clic : le contenu ne passe jamais sous la barre (l'écart reste celui du repos, à 1 px près)", under <= 1 and all(abs(p["gap"] - rest["gap"]) <= 1 for p in path), f"sous la barre : {under} px au plus · écart {[p['gap'] for p in path]} (repos {rest['gap']})")
    check("pliage au clic : la colonne glisse en transform (API Web Animations), sa marge ne change qu'une fois", len(column) == 1 and column[0]["prop"] == "transform" and column[0]["kind"] == "waapi" and len({p["margin"] for p in path}) == 1 and max(p["over"] for p in path) <= 0, j({"colonne": brief(column), "marges": sorted({p["margin"] for p in path}), "débordement": max(p["over"] for p in path)}))
    check("pliage interruptible : un second geste à 70 ms repart de la position courante (barre et contenu), sans saut", abs(resumed["clip"] - held["clip"]) <= 0.5 and abs(resumed["wrap"] - held["wrap"]) <= 0.5 and end["clip"] == rest["clip"] and end["wrap"] == rest["wrap"], j({"barre": [held["clip"], resumed["clip"]], "contenu": [held["wrap"], resumed["wrap"]], "fin": [end["clip"], end["wrap"]]}))
    s = shifts(page, mark)
    measure("pliage au clic · décalages de mise en page", s)
    check("pliage au clic : aucun décalage de mise en page hors geste", s["hors geste"] == 0, j(s))
    # Pendant le mouvement : la marge change une fois (une entrée, dans l'image du clic), puis plus rien ne se décale.
    one = shift_mark(page)
    toggle_click(page)
    page.wait_for_timeout(450)
    during = shift_list(page, one)
    toggle_click(page)
    page.wait_for_timeout(450)
    back = shift_list(page, one)[len(during):]
    measure("pliage au clic · décalages pendant le mouvement (une entrée par image décalée)", {"repli": [round(e["v"], 4) for e in during], "dépli": [round(e["v"], 4) for e in back]})
    check("pliage au clic : pendant le mouvement, la mise en page ne se décale qu'une fois (la marge, dans l'image du clic), jamais image par image", len(during) <= 1 and len(back) <= 1 and all(e["input"] for e in during + back), j({"repli": len(during), "dépli": len(back)}))

    # Écran large (1728) : la page est centrée (1320 px au plus), elle ne bouge que de 80 px. Elle part de sa place.
    page.set_viewport_size({"width": 1728, "height": 1000})
    page.wait_for_timeout(300)
    wide_rest = page.evaluate(FOLD)
    toggle_click(page)
    hold(page, ".adm-side, =.adm-shell > .adm-wrap")
    wide_path = []
    for t in (0, 30, 60, 95, 130, 160, 190):
        seek(page, t)
        wide_path.append(page.evaluate(FOLD))
    release(page)
    page.wait_for_timeout(300)
    wide_end = page.evaluate(FOLD)
    xs = [p["page"] for p in wide_path]
    measure("pliage au clic · écran de 1728 px, bord de la page (0, 30, 60, 95, 130, 160, 190 ms)", {"repos": wide_rest["page"], "trajet": xs, "fin": wide_end["page"], "bord de la barre": [p["edge"] for p in wide_path], "débordement": max(p["over"] for p in wide_path)})
    check("pliage au clic, écran large : la page centrée part de sa place et glisse jusqu'à la nouvelle, sans saut ni passage sous la barre", abs(xs[0] - wide_rest["page"]) <= 0.5 and all(a >= b for a, b in zip(xs, xs[1:])) and abs(xs[-1] - wide_end["page"]) <= 0.5 and wide_end["page"] < wide_rest["page"] and all(p["page"] >= p["edge"] for p in wide_path) and max(p["over"] for p in wide_path) <= 0, j({"repos": wide_rest["page"], "trajet": xs, "fin": wide_end["page"]}))
    toggle_click(page)
    page.wait_for_timeout(350)
    page.set_viewport_size({"width": 1440, "height": 900})
    page.wait_for_timeout(300)

    # Fiche d'un compte ouverte : la colonne ne glisse pas (la fiche, fixe, serait ré-ancrée), la fiche ne bouge pas.
    page.goto(f"{APP}/admin/comptes", wait_until="networkidle")
    page.wait_for_timeout(300)
    tools(page)
    page.locator(".acc-row").nth(1).locator("a.acc-link").click()
    page.locator(".acc-actbar").wait_for(timeout=15000)
    page.wait_for_timeout(400)
    box = "(() => { const r = document.querySelector('.acc-panel').getBoundingClientRect(); return [Math.round(r.left * 10) / 10, Math.round(r.top * 10) / 10]; })()"
    panel0 = page.evaluate(box)
    toggle_click(page)
    with_panel = hold(page, ".adm-side, =.adm-shell > .adm-wrap")
    spots = []
    for t in (0, 60, 130, 190):
        seek(page, t)
        spots.append(page.evaluate(box))
    release(page)
    page.wait_for_timeout(300)
    moved = [a for a in with_panel if a["el"].startswith("div.adm-wrap")]
    measure("pliage au clic · fiche d'un compte ouverte", {"fiche (gauche, haut) à 0, 60, 130, 190 ms": spots, "au repos": panel0, "glissement de la colonne": brief(moved)})
    check("pliage au clic, fiche ouverte : la fiche reste ancrée à l'écran pendant tout le trajet (la colonne ne glisse pas)", not moved and all(sp == panel0 for sp in spots), j({"fiche": spots, "repos": panel0, "colonne": brief(moved)}))
    toggle_click(page)
    page.wait_for_timeout(350)
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.goto(f"{APP}/admin/argent", wait_until="networkidle")
    page.wait_for_timeout(300)
    tools(page)

    # Au clavier : immédiat. Touche tenue : un seul changement d'état. Palette ouverte : rien.
    page.evaluate("(() => { window.__flips = 0; new MutationObserver((l) => { window.__flips += l.length; }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-admin-side'] }); })()")
    page.keyboard.press(f"{mod}+Backslash")
    now = page.evaluate(FOLD)
    late = hold(page, ".adm-side, =.adm-shell > .adm-wrap", 120)
    release(page)
    check("⌘\\ : immédiat, barre et contenu à leur place dans la même image, aucun glissement lancé", now["clip"] == -160 and now["wrap"] == 68 and not [a for a in late if a["prop"] in MOVES], j({"barre": now["clip"], "contenu": now["wrap"], "glissements": brief(late)}))
    page.keyboard.press(f"{mod}+Backslash")
    page.wait_for_timeout(100)
    page.evaluate("window.__flips = 0")
    page.keyboard.down(mod)
    for _ in range(4):
        page.keyboard.down("Backslash")  # la touche reste enfoncée : les appuis suivants sont des répétitions
    page.keyboard.up("Backslash")
    page.keyboard.up(mod)
    page.wait_for_timeout(150)
    flips = page.evaluate("window.__flips")
    measure("⌘\\ tenue (une frappe, trois répétitions) · changements d'état", flips)
    check("⌘\\ tenue : la barre change d'état une seule fois (les répétitions ne comptent pas)", flips == 1, f"{flips} changements")
    if page.evaluate(SHELL)["attr"] == "collapsed":
        page.keyboard.press(f"{mod}+Backslash")
        page.wait_for_timeout(100)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    page.keyboard.press("?")
    page.locator(".apal").wait_for(state="visible", timeout=10000)
    page.wait_for_timeout(150)
    where = page.evaluate("(() => { const e = document.activeElement; return e ? e.tagName.toLowerCase() + '.' + [...e.classList].join('.') : ''; })()")
    page.evaluate("window.__flips = 0")
    page.keyboard.press(f"{mod}+Backslash")
    page.wait_for_timeout(150)
    flips = page.evaluate("window.__flips")
    check("⌘\\ palette ouverte (liste des raccourcis, focus hors d'un champ) : la barre ne bouge pas", flips == 0, f"{flips} changement · focus sur {where}")
    page.keyboard.press("Escape")
    page.locator(".apal").wait_for(state="detached", timeout=5000)
    if page.evaluate(SHELL)["attr"] == "collapsed":
        page.keyboard.press(f"{mod}+Backslash")
        page.wait_for_timeout(100)

    # Le travail du fil principal pendant un repli à la souris.
    box = page.locator(".adm-side-toggle").bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.wait_for_timeout(300)

    def press() -> None:
        page.mouse.down()
        page.mouse.up()

    c = cost(page, press, lambda: page.keyboard.press(f"{mod}+Backslash"))
    measure("pliage au clic · fil principal (ms sur 600 ms, médiane de 5)", c)
    check(f"pliage au clic : {FRAME_RULE}", frame_ok(c), j(c))
    fold_ab(page, mod, press)
    page.keyboard.press(f"{mod}+Backslash")
    page.mouse.move(700, 500)
    page.wait_for_timeout(200)


# ---------------------------------------------------------------------------------------------
# 2. La feuille « Plus » (téléphone)
# ---------------------------------------------------------------------------------------------
SHEET = """() => {
  const s = document.querySelector('.adm-sheet'), c = document.querySelector('.adm-scrim'), cs = getComputedStyle(s), r1 = (v) => Math.round(v * 10) / 10;
  return { y: r1(new DOMMatrix(cs.transform).m42), h: Math.round(s.getBoundingClientRect().height), opacity: r1(parseFloat(cs.opacity) * 100) / 100, visible: cs.visibility, scrim: r1(parseFloat(getComputedStyle(c).opacity) * 100) / 100, scroll: Math.round(window.scrollY), focus: document.activeElement ? document.activeElement.tagName.toLowerCase() + '.' + [...document.activeElement.classList].join('.') : '' };
}"""


def sheet_checks(page: Page) -> None:
    page.goto(f"{APP}/admin/sante", wait_until="networkidle")
    page.wait_for_timeout(300)
    tools(page)
    page.evaluate("window.scrollTo(0, 240)")
    page.wait_for_timeout(150)
    more = page.locator(".adm-bar button")
    before = page.evaluate(SHEET)
    mark = shift_mark(page)

    more.click()
    opening = hold(page, ".adm-sheet, .adm-scrim")
    path = []
    for t in (0, 40, 80, 130, 190):
        seek(page, t)
        path.append(page.evaluate(SHEET))
    seek(page, 70)
    held = page.evaluate(SHEET)
    page.locator(".adm-scrim").click(position={"x": 195, "y": 60})  # second geste, en route : un appui sur le voile
    resumed = page.evaluate(SHEET)
    closing_mid = hold(page, ".adm-sheet, .adm-scrim", 200)
    release(page)
    page.wait_for_timeout(350)

    more.click()
    release_after = hold(page, ".adm-sheet, .adm-scrim")
    release(page)
    page.wait_for_timeout(300)
    opened = page.evaluate(SHEET)
    page.locator(".adm-scrim").click(position={"x": 195, "y": 60})
    closing = hold(page, ".adm-sheet, .adm-scrim")
    down = []
    for t in (0, 40, 80, 130, 180):
        seek(page, t)
        down.append(page.evaluate(SHEET))
    release(page)
    page.wait_for_timeout(350)
    after = page.evaluate(SHEET)

    def dur(anims: list[dict], prop: str, el: str) -> int:
        return max([a["ms"] for a in anims if a["prop"] == prop and a["el"].startswith(el)] or [0])

    enter, leave = dur(opening, "transform", "div.adm-sheet"), dur(closing, "transform", "div.adm-sheet")
    measure("feuille « Plus » · ouverture", brief(opening))
    measure("feuille « Plus » · fermeture", brief(closing))
    measure("feuille « Plus » · trajet à l'ouverture (0, 40, 80, 130, 190 ms)", {"décalage vertical": [p["y"] for p in path], "voile": [p["scrim"] for p in path], "hauteur": path[0]["h"]})
    measure("feuille « Plus » · trajet à la fermeture (0, 40, 80, 130, 180 ms)", {"décalage vertical": [p["y"] for p in down], "voile": [p["scrim"] for p in down]})
    measure("feuille « Plus » · second geste à 70 ms", {"avant": held["y"], "après": resumed["y"], "retour": brief(closing_mid)})
    props = sorted({a["prop"] for a in opening + closing + release_after})
    check("feuille « Plus » : seuls transform et opacity s'animent (plus la visibilité, sans durée)", bool(opening) and set(props) <= ALLOWED, j(props))
    check("feuille « Plus » : durées et courbe des tokens, la sortie ne dure pas plus que l'entrée", enter in (T_MED, T_MODAL) and leave in (T_MED, T_MODAL) and 0 < leave <= enter and all(a["easing"] == EASE for a in opening + closing if a["prop"] == "transform"), f"entrée {enter} ms · sortie {leave} ms")
    scrim_in, scrim_out = dur(opening, "opacity", "div.adm-scrim"), dur(closing, "opacity", "div.adm-scrim")
    check("feuille « Plus » : le voile suit la feuille (mêmes durées, entrée et sortie)", scrim_in == enter and scrim_out == leave, f"voile {scrim_in} / {scrim_out} ms · feuille {enter} / {leave} ms")
    ys = [p["y"] for p in path]
    check("feuille « Plus » : elle monte de sa hauteur à sa place, sans à-coup", ys[0] >= path[0]["h"] - 1 and ys[-1] == 0 and all(a >= b for a, b in zip(ys, ys[1:])), j(ys))
    dys = [p["y"] for p in down]
    check("feuille « Plus » : elle redescend de sa place à sa hauteur, sans à-coup", dys[0] == 0 and dys[-1] >= path[0]["h"] - 1 and all(a <= b for a, b in zip(dys, dys[1:])), j(dys))
    check("feuille « Plus » interruptible : un appui sur le voile à 70 ms la fait redescendre d'où elle est, sans saut", 0 < held["y"] < path[0]["h"] and abs(resumed["y"] - held["y"]) <= 0.5 and bool(closing_mid), j({"avant": held["y"], "après": resumed["y"]}))
    check("feuille « Plus » : fermée, le fond n'a pas défilé et rien ne s'est décalé, ni hors geste ni pendant le mouvement", after["scroll"] == before["scroll"] == 240 and opened["scroll"] == 240 and shifts(page, mark)["hors geste"] == 0 and shifts(page, mark)["après un geste"] == 0, j({"défilement": [before["scroll"], opened["scroll"], after["scroll"]], "décalages": shifts(page, mark)}))
    more.click()
    page.wait_for_timeout(350)
    page.keyboard.press("Escape")
    esc = hold(page, ".adm-sheet, .adm-scrim", 120)
    release(page)
    shut_now = page.evaluate(SHEET)
    page.wait_for_timeout(350)
    check("feuille « Plus » : Échap rend le focus à « Plus »", page.evaluate("document.activeElement === document.querySelector('.adm-bar button')") is True)
    check("feuille « Plus » : Échap la ferme tout de suite, sans trajet (geste du clavier)", not esc and shut_now["y"] >= path[0]["h"] - 1 and shut_now["scrim"] == 0, j({"animations": brief(esc), "décalage vertical": shut_now["y"], "voile": shut_now["scrim"]}))
    more.focus()
    page.keyboard.press("Enter")
    by_key = hold(page, ".adm-sheet, .adm-scrim", 120)
    release(page)
    open_now = page.evaluate(SHEET)
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    more.click()  # puis au doigt : le trajet revient
    again = hold(page, ".adm-sheet, .adm-scrim")
    release(page)
    page.wait_for_timeout(300)
    page.locator(".adm-scrim").click(position={"x": 195, "y": 60})
    page.wait_for_timeout(350)
    check("feuille « Plus » : ouverte au clavier (Entrée sur « Plus »), elle est là tout de suite ; au doigt ensuite, le trajet revient", not by_key and open_now["y"] == 0 and open_now["scrim"] == 1 and dur(again, "transform", "div.adm-sheet") == enter, j({"au clavier": brief(by_key), "décalage vertical": open_now["y"], "voile": open_now["scrim"], "au doigt ensuite": dur(again, "transform", "div.adm-sheet")}))

    def tap() -> None:
        more.click()

    def shut() -> None:
        page.keyboard.press("Escape")

    c = cost(page, tap, shut)
    shut()
    page.wait_for_timeout(300)
    measure("feuille « Plus » · fil principal à l'ouverture (ms sur 600 ms, médiane de 5)", c)
    check(f"feuille « Plus », ouverture : {FRAME_RULE}", frame_ok(c), j(c))


# ---------------------------------------------------------------------------------------------
# 3. La palette
# ---------------------------------------------------------------------------------------------
def palette_checks(page: Page, mod: str, phone: Page) -> None:
    page.goto(f"{APP}/admin/comptes", wait_until="networkidle")
    page.wait_for_timeout(300)
    tools(page)
    opener = page.locator(".adm-row.apal-open")
    opener.focus()
    mark = shift_mark(page)
    page.evaluate("window.__m.watch('.cmdk, .cmdk-back, .apal')")
    page.evaluate("(() => { window.__pal = { down: 0, in: 0 }; document.addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'k') window.__pal.down = performance.now(); }, true); new MutationObserver(() => { if (!window.__pal.in && document.querySelector('.apal')) window.__pal.in = performance.now(); }).observe(document.body, { childList: true, subtree: true }); })()")
    page.keyboard.press(f"{mod}+k")
    pal = page.locator(".apal")
    pal.wait_for(state="visible", timeout=10000)
    page.wait_for_timeout(250)
    first_lag = page.evaluate("Math.round((window.__pal.in - window.__pal.down) * 10) / 10")
    page.keyboard.press("Escape")
    pal.wait_for(state="detached", timeout=5000)
    page.evaluate("window.__pal.in = 0")
    page.keyboard.press(f"{mod}+k")
    pal.wait_for(state="visible", timeout=10000)
    page.wait_for_timeout(250)
    lag = page.evaluate("Math.round((window.__pal.in - window.__pal.down) * 10) / 10")
    focus_in = page.evaluate("!!document.activeElement && !!document.activeElement.closest('.apal')")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(150)
    page.keyboard.press("Escape")
    pal.wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(200)
    seen = page.evaluate("window.__m.unwatch()")
    back = page.evaluate("document.activeElement === document.querySelector('.adm-row.apal-open')")
    s = shifts(page, mark)
    measure("palette · ouverture, liste, fermeture", {"animations vues": seen, "touche → palette dans la page (ms)": {"première ouverture (le code de la palette se charge)": first_lag, "ouvertures suivantes": lag}, "décalages": s})
    check("palette : aucune animation, ni à l'ouverture, ni dans la liste, ni à la fermeture (geste au clavier)", not seen, j(seen))
    check("palette : dans la page moins de 50 ms après la touche (code déjà chargé), le focus y entre, Échap le rend à l'élément d'origine", lag <= 50 and focus_in and back, f"{lag} ms (première ouverture : {first_lag} ms) · focus dedans {focus_in} · rendu {back}")
    check("palette : aucun décalage de mise en page", s["hors geste"] == 0 and s["après un geste"] == 0, j(s))

    def op() -> None:
        page.keyboard.press(f"{mod}+k")

    def shut() -> None:
        page.keyboard.press("Escape")

    c = cost(page, op, shut, wait_ms=400)
    shut()
    page.wait_for_timeout(200)
    measure("palette · fil principal à l'ouverture (ms sur 400 ms, médiane de 5)", c)
    check(f"palette, ouverture : {FRAME_RULE}", frame_ok(c), j(c))

    # Au téléphone : le bouton du titre.
    phone.goto(f"{APP}/admin", wait_until="networkidle")
    phone.wait_for_timeout(300)
    tools(phone)
    phone.evaluate("window.__m.watch('.cmdk, .cmdk-back, .apal')")
    phone.locator(".adm-head-search").click()
    phone.locator(".apal").wait_for(state="visible", timeout=10000)
    phone.wait_for_timeout(250)
    phone.keyboard.press("Escape")
    phone.locator(".apal").wait_for(state="detached", timeout=5000)
    phone.wait_for_timeout(200)
    seen = phone.evaluate("window.__m.unwatch()")
    back = phone.evaluate("document.activeElement === document.querySelector('.adm-head-search')")
    check("palette au téléphone : aucune animation, le focus revient au bouton du titre", not seen and back, f"{j(seen)} · rendu {back}")


# ---------------------------------------------------------------------------------------------
# 4. Le changement de section
# ---------------------------------------------------------------------------------------------
NAV_WATCH = """() => {
  const w = (window.__nav = { t0: performance.now(), log: [], h1: [], blank: 0 });
  const state = () => { const main = document.querySelector('.adm-wrap main'); const h = main && main.querySelector('h1'); return (main ? (main.hasAttribute('data-skeleton') ? 'squelette' : 'page') : 'vide') + ':' + (h ? h.textContent.trim() : ''); };
  let last = state();
  w.log.push({ t: 0, s: last });
  w.obs = new MutationObserver(() => { const s = state(); if (s !== last) { last = s; w.log.push({ t: Math.round(performance.now() - w.t0), s }); } });
  w.obs.observe(document.querySelector('.adm-wrap'), { childList: true, subtree: true, characterData: true });
  w.on = true;
  const tick = () => { const h = document.querySelector('.adm-wrap main h1'); if (h) { const r = h.getBoundingClientRect(); w.h1.push([Math.round(r.left * 10) / 10, Math.round(r.top * 10) / 10]); } else w.blank += 1; if (w.on) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}"""
NAV_STOP = "() => { const w = window.__nav; w.on = false; w.obs.disconnect(); const xs = w.h1.map((p) => p[0]), ys = w.h1.map((p) => p[1]); return { log: w.log, blank: w.blank, h1x: Math.max(...xs) - Math.min(...xs), h1y: Math.max(...ys) - Math.min(...ys) }; }"


def slow_rsc(page: Page, ms: int):
    """Retarde les lectures du routeur (RSC) : la page tarde, le squelette et le trait de navigation se montrent."""

    def handler(route: Route) -> None:
        if route.request.headers.get("rsc") == "1" and "next-router-prefetch" not in route.request.headers:
            page.wait_for_timeout(ms)
        route.continue_()

    page.route("**/admin**", handler)
    return lambda: page.unroute("**/admin**", handler)


def row(page: Page, name: str):
    return page.locator(".adm-side-list a.adm-row", has=page.locator(f".adm-lab:text-is('{name}')"))


def section_checks(page: Page) -> None:
    out = {}
    for label, delay in (("page prête", 0), ("page lente (700 ms)", 700)):
        page.goto(f"{APP}/admin/argent", wait_until="networkidle")
        page.wait_for_timeout(400)
        tools(page)
        undo = slow_rsc(page, delay) if delay else (lambda: None)
        target = row(page, "Journal")
        box = target.bounding_box()
        page.mouse.move(box["x"] + 60, box["y"] + box["height"] / 2)
        page.wait_for_timeout(250)
        mark = shift_mark(page)
        page.evaluate(NAV_WATCH)
        page.evaluate("window.__m.watch('.adm-wrap, .adm-progress')")
        page.mouse.down()
        lit = page.evaluate("(() => { const a = [...document.querySelectorAll('.adm-side-list a.adm-row')].find((x) => x.getAttribute('href') === '/admin/journal'); return { lit: a.classList.contains('is-lit'), fond: getComputedStyle(a.querySelector('.adm-row-bg'), '::before').backgroundColor, url: location.pathname }; })()")
        page.mouse.up()
        page.wait_for_url(f"{APP}/admin/journal", timeout=20000)
        settle(page, 500)
        seen = page.evaluate("window.__m.unwatch()")
        nav = page.evaluate(NAV_STOP)
        undo()
        s = shifts(page, mark)
        out[label] = {"allumée à l'appui": lit, "états du contenu": nav["log"], "images sans titre": nav["blank"], "saut du titre (px)": [nav["h1x"], nav["h1y"]], "animations dans le contenu": seen, "décalages": s}
        check(f"changement de section ({label}) : la ligne s'allume à l'appui, avant que la page parte", lit["lit"] and lit["url"] == "/admin/argent", j(lit))
        check(f"changement de section ({label}) : le contenu ne clignote pas (jamais vide) et le titre ne saute pas", nav["blank"] == 0 and nav["h1x"] <= 0.5 and nav["h1y"] <= 0.5 and not any(e["s"].startswith("vide") for e in nav["log"]), j({"états": nav["log"], "saut": [nav["h1x"], nav["h1y"]]}))
        entry = [a for a in seen if "nav-" not in a and "adm-sk" not in a]
        check(f"changement de section ({label}) : aucune animation d'entrée du contenu (le trait d'attente et le squelette seuls)", not entry, j(seen))
        check(f"changement de section ({label}) : aucun décalage de mise en page hors geste", s["hors geste"] == 0, j(s))
        if delay:
            bar = [a for a in seen if "nav-" in a]
            ok = bool(bar) and all((" nav-run " in a or " nav-show " in a or " nav-done " in a or " transform " in a or " opacity " in a) for a in bar)
            check("page lente : le trait d'attente paraît (après 150 ms), en transform et opacity, sans rien décaler", ok and s["hors geste"] == 0, j(bar))
    measure("changement de section", out)

    # L'appui seul (relâché ailleurs : rien ne part) : le coût de la réponse immédiate.
    page.goto(f"{APP}/admin/argent", wait_until="networkidle")
    page.wait_for_timeout(300)
    box = row(page, "Journal").bounding_box()

    def press() -> None:
        page.mouse.move(box["x"] + 60, box["y"] + box["height"] / 2)
        page.mouse.down()

    def away() -> None:
        page.mouse.move(700, 500)
        page.mouse.up()

    c = cost(page, press, away, wait_ms=300)
    away()
    page.wait_for_timeout(300)
    measure("changement de section · fil principal à l'appui (ms sur 300 ms, médiane de 5)", c)
    check(f"changement de section, réponse à l'appui : {FRAME_RULE}", frame_ok(c) and page.url.endswith("/admin/argent"), j(c))


# ---------------------------------------------------------------------------------------------
# 5. G puis J sur Comptes, chargée en direct
# ---------------------------------------------------------------------------------------------
CURSOR = "(() => { const rows = [...document.querySelectorAll('.acc-row')]; return rows.findIndex((r) => r.classList.contains('is-cursor')); })()"


def chord_checks(page: Page) -> None:
    # 1. Chargement entier de Comptes, puis G J tout de suite : aucune autre touche avant. C'est le cas qui
    #    trompait : sur Mac l'écouteur de la barre se ré-attachait après celui du registre, qui prenait le J.
    page.goto(f"{APP}/admin/comptes", wait_until="networkidle")
    page.wait_for_timeout(600)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    page.evaluate("(() => { window.__moves = 0; new MutationObserver((l) => { window.__moves += l.filter((m) => m.target.classList && m.target.classList.contains('acc-row')).length; }).observe(document.querySelector('.acc-main') || document.body, { attributes: true, attributeFilter: ['class'], subtree: true }); })()")
    page.keyboard.press("g")
    page.keyboard.press("j")
    try:
        page.wait_for_url(f"{APP}/admin/journal", timeout=6000)
        went = True
    except Exception:
        went = False
    moves = page.evaluate("window.__moves") if not went else page.evaluate("window.__moves || 0")
    cur = page.evaluate(CURSOR) if not went else None
    measure("G puis J sur Comptes chargée en direct (première touche après le chargement)", {"arrivé au Journal": went, "déplacements du curseur du registre": moves, "curseur si resté": cur})
    check("Comptes chargée en direct : G puis J ouvre le Journal, le curseur du registre ne bouge pas", went and moves == 0, f"{page.url.replace(APP, '')} · {moves} déplacement(s) du curseur" + (f" · curseur sur la ligne {cur}" if cur is not None else ""))
    settle(page, 200)

    # 2. J et K seuls restent au registre ; accord armé, la touche est à la barre ; G oublié, J revient au registre.
    page.goto(f"{APP}/admin/comptes", wait_until="networkidle")
    page.wait_for_timeout(500)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    page.keyboard.press("j")
    page.wait_for_timeout(120)
    first = page.evaluate(CURSOR)
    page.keyboard.press("j")
    page.wait_for_timeout(120)
    second = page.evaluate(CURSOR)
    page.keyboard.press("k")
    page.wait_for_timeout(120)
    third = page.evaluate(CURSOR)
    check("Comptes : J et K seuls parcourent toujours le registre", (first, second, third) == (0, 1, 0), f"curseur {first} → {second} → {third}")
    page.keyboard.press("g")
    page.keyboard.press("k")  # K n'ouvre aucune section : prise par la barre, le registre ne remonte pas
    page.wait_for_timeout(150)
    stray = page.evaluate(CURSOR)
    page.keyboard.press("j")
    page.wait_for_timeout(150)
    after = page.evaluate(CURSOR)
    page.keyboard.press("g")
    page.wait_for_timeout(1700)
    page.keyboard.press("j")  # G oublié : J revient au registre
    page.wait_for_timeout(150)
    late = page.evaluate(CURSOR)
    measure("accord armé sur Comptes", {"curseur après G K": stray, "puis J seul": after, "G oublié puis J": late, "adresse": page.url.replace(APP, "")})
    check("accord armé : la touche suivante appartient à la barre (G puis K ne remonte pas le registre), l'accord tombe, G oublié rend J au registre", (stray, after, late) == (0, 1, 2) and page.url.endswith("/admin/comptes"), f"G K : curseur {stray} · J : {after} · G … J : {late}")
    settle(page, 200)


# ---------------------------------------------------------------------------------------------
# 6. La fiche d'un compte
# ---------------------------------------------------------------------------------------------
PANEL = """() => {
  const p = document.querySelector('.acc-panel');
  if (!p) return null;
  const cs = getComputedStyle(p), r1 = (v) => Math.round(v * 10) / 10;
  return { x: r1(new DOMMatrix(cs.transform).m41), opacity: Math.round(parseFloat(cs.opacity) * 100) / 100, scroll: Math.round(window.scrollY) };
}"""


def panel_checks(page: Page, w: int) -> None:
    page.goto(f"{APP}/admin/comptes", wait_until="networkidle")
    page.wait_for_timeout(400)
    tools(page)
    page.evaluate("window.scrollTo(0, 120)")
    page.wait_for_timeout(150)
    scroll0 = page.evaluate("Math.round(window.scrollY)")
    mark = shift_mark(page)
    wmark = where_mark(page)
    origin = page.evaluate("document.querySelectorAll('.acc-row')[1].querySelector('a').getAttribute('href')")
    page.locator(".acc-row").nth(1).locator("a.acc-link").click()
    anims = hold(page, "=.acc-panel", 3000)
    path = []
    for t in (0, 40, 80, 130, 190):
        seek(page, t)
        path.append(page.evaluate(PANEL))
    release(page)
    page.locator(".acc-actbar").wait_for(timeout=15000)
    page.wait_for_timeout(300)
    opened = page.evaluate(PANEL)
    page.evaluate("document.querySelector('.acc-panel').__same = true")
    walk = []
    if w > 640:
        page.keyboard.press("j")
        walk = hold(page, "=.acc-panel", 400)
        release(page)
        page.wait_for_timeout(600)
        page.keyboard.press("k")
        page.wait_for_timeout(600)
    same = page.evaluate("!!document.querySelector('.acc-panel') && document.querySelector('.acc-panel').__same === true")
    page.keyboard.press("Escape")
    closing = hold(page, "=.acc-panel", 150)
    release(page)
    page.wait_for_timeout(300)
    gone = page.locator(".acc-panel").count() == 0
    focus = page.evaluate("document.activeElement === document.querySelectorAll('.acc-row')[1].querySelector('a') ? 'la ligne d’origine' : (document.activeElement ? document.activeElement.tagName.toLowerCase() + '.' + [...document.activeElement.classList].join('.') : 'rien')")
    origin = "la ligne d’origine"
    scroll1 = page.evaluate("Math.round(window.scrollY)")
    s = shifts(page, mark)
    zones = where(page, wmark)
    enter = sorted({a["ms"] for a in anims})
    measure(f"fiche d'un compte ({w}) · entrée", brief(anims))
    measure(f"fiche d'un compte ({w}) · trajet (0, 40, 80, 130, 190 ms), sortie, focus, défilement", {"décalage": [p["x"] for p in path if p], "opacité": [p["opacity"] for p in path if p], "sortie": brief(closing), "ligne suivante fiche ouverte (J)": brief(walk), "même élément": same, "focus rendu à": focus, "origine": origin, "défilement": [scroll0, opened["scroll"] if opened else None, scroll1], "décalages": s})
    props = sorted({a["prop"] for a in anims})
    check(f"fiche ({w}) : elle entre en transform et opacity, à {T_MED} ms sur la courbe des tokens (la famille de la feuille)", props == ["opacity", "transform"] and enter == [T_MED] and all(a["easing"] == EASE for a in anims), f"{j(props)} · {enter} ms")
    check(f"fiche ({w}) : fermée d'un coup (la sortie ne dure pas plus que l'entrée), le focus revient à la ligne d'origine", gone and not closing and focus == origin, f"fermée {gone} · sortie {brief(closing)} · focus {focus}")
    check(f"fiche ({w}) : le fond ne défile pas, ni à l'ouverture ni à la fermeture ; aucun décalage hors geste", bool(opened) and opened["scroll"] == scroll0 and scroll1 == scroll0 and s["hors geste"] == 0, j({"défilement": [scroll0, opened["scroll"] if opened else None, scroll1], "décalages": s}))
    # Pendant le mouvement, rien ne se décale image par image. Écran large : le registre fait place à la fiche,
    # une mise en page à l'ouverture et une à la fermeture, dans l'image du geste. Téléphone : la fiche couvre
    # l'écran, le fond ne bouge pas. Le reste est dans la fiche (son contenu remplace son ossature).
    entries = page.evaluate("window.__where || []")[wmark:]
    fond = [e for e in entries if "fond" in e["zones"]]
    measure(f"fiche d'un compte ({w}) · décalages pendant le mouvement, par zone", {"zones": zones, "entrées": entries})
    if w > 1000:
        check(f"fiche ({w}) : le fond ne se décale qu'à l'ouverture et à la fermeture (le registre fait place à la fiche, une mise en page chacune), jamais image par image ni à la ligne suivante", len(fond) <= 2 and all(e["input"] for e in fond), j({"entrées du fond": [{"t": e["t"], "v": round(e["v"], 4)} for e in fond], "zones": zones}))
    else:
        check(f"fiche ({w}) : pendant le mouvement, le fond de la page ne se décale pas (ouverture, fermeture)", not fond, j(zones))
    if w > 1000:
        # Le repli à la souris, puis une fiche ouverte pendant le trajet : la colonne s'arrête, la fiche (fixe) n'est pas ré-ancrée.
        toggle_click(page)
        glide = hold(page, "=.adm-shell > .adm-wrap", 400)
        seek(page, 60)
        page.locator(".acc-row").nth(1).locator("a.acc-link").click()
        page.locator(".acc-panel").wait_for(timeout=15000)
        left = page.evaluate("document.querySelector('.adm-shell > .adm-wrap').getAnimations().length")
        entering = hold(page, "=.acc-panel", 300)
        release(page)
        page.wait_for_timeout(300)
        at = page.evaluate("(() => { const r = document.querySelector('.acc-panel').getBoundingClientRect(); return [Math.round(r.right), innerWidth]; })()")
        check("fiche ouverte pendant le glissement de la colonne : le glissement s'arrête, la fiche garde son ancrage à l'écran", bool(glide) and left == 0 and at[0] == at[1], j({"glissement": brief(glide), "animations restantes sur la colonne": left, "bord droit de la fiche, écran": at, "entrée": brief(entering)}))
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        toggle_click(page)
        page.wait_for_timeout(400)
    if w > 640:
        check("fiche : passer à la ligne suivante au clavier (J) ne rejoue pas l'entrée (le même élément, aucune animation)", same and not walk, f"même élément {same} · {brief(walk)}")
        page.keyboard.press("j")
        page.wait_for_timeout(150)
        page.keyboard.press("Enter")  # la fiche ouverte au clavier
        by_key = hold(page, "=.acc-panel", 1500)
        release(page)
        page.wait_for_timeout(300)
        there = page.locator(".acc-panel").count() == 1
        href = page.evaluate("(() => { const a = document.querySelector('.acc-row[aria-current=\"true\"] a'); return a ? a.getAttribute('href') : null; })()")
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        first = []
        if href:
            page.goto(f"{APP}{href}", wait_until="commit")  # adresse d'une fiche, chargée en entier
            first = hold(page, "=.acc-panel", 2500)
            release(page)
            settle(page, 300)
            page.keyboard.press("Escape")
            page.wait_for_timeout(200)
        check("fiche : ouverte au clavier (Entrée sur une ligne), elle est là tout de suite, sans entrée", there and not by_key, f"ouverte {there} · {brief(by_key)}")
        # Finition 1 a repris le registre : plus d'entrée au premier rendu (c'était un relevé sans verdict).
        check("fiche : ouverte par son adresse, rien ne s'anime au premier rendu", bool(href) and not first, brief(first))
        measure("fiche d'un compte · adresse chargée en entier", {"adresse de la fiche chargée en entier (premier rendu)": brief(first), "adresse": bool(href)})


# ---------------------------------------------------------------------------------------------
# 7. La bulle du rail
# ---------------------------------------------------------------------------------------------
def tip_checks(page: Page, mod: str) -> None:
    page.goto(f"{APP}/admin", wait_until="networkidle")
    page.wait_for_timeout(300)
    tools(page)
    if page.evaluate(SHELL)["attr"] != "collapsed":
        page.keyboard.press(f"{mod}+Backslash")
        page.wait_for_timeout(150)
    page.mouse.move(700, 500)
    page.wait_for_timeout(700)
    row(page, "Argent").hover(position={"x": 20, "y": 19})
    first = hold(page, "=.adm-tip", 700)
    release(page)
    page.wait_for_timeout(200)
    row(page, "IA").hover(position={"x": 20, "y": 19})
    second = hold(page, "=.adm-tip", 250)
    release(page)
    said = page.locator(".adm-tip").inner_text().replace("\n", " ")
    page.mouse.move(700, 500)
    leaving = hold(page, "=.adm-tip", 300)
    release(page)
    page.wait_for_timeout(300)
    measure("bulle du rail", {"première": brief(first), "suivante": brief(second), "sortie": brief(leaving)})
    fade = [a for a in first if a["prop"] == "opacity"]
    check(f"bulle du rail : la première arrive en fondu ({T_FAST} ms, opacité seule), la suivante est là aussitôt", len(fade) == 1 and fade[0]["ms"] == T_FAST and not [a for a in first if a["prop"] in MOVES] and not [a for a in second if a["prop"] == "opacity"] and said.startswith("IA"), j({"première": brief(first), "suivante": brief(second), "dit": said}))
    check("bulle du rail : la sortie ne dure pas plus que l'entrée", all(a["ms"] <= T_FAST for a in leaving if a["prop"] == "opacity"), j(brief(leaving)))
    page.keyboard.press(f"{mod}+Backslash")
    page.wait_for_timeout(150)


# ---------------------------------------------------------------------------------------------
# 8. Ce qui est déclaré, élément par élément ; puis le mouvement réduit
# ---------------------------------------------------------------------------------------------
WIDE = [
    [".adm-side-bg .p", ""], [".adm-side-clip", ""], [".adm-side-in", ""], [".adm-lab", ""], [".adm-row", ""], [".adm-row > .adm-row-bg", ""], [".adm-row > .adm-row-bg", "::before"],
    [".adm-row > svg", ""], [".adm-row.apal-open kbd", ""], [".adm-side-rule", ""], [".adm-badge", ""], [".adm-subs", ""], [".adm-anc", ""], [".adm-subs ~ .adm-row", ""],
    [".adm-side-foot > .adm-row", ""], [".adm-side-toggle", ""], [".adm-tip", ""], [".hs-confirm", ""],
]
NARROW = [[".adm-bar-link", ""], [".adm-bar-ico", ""], [".adm-bar-ico svg", ""], [".adm-head-search", ""], [".adm-chip", ""], [".adm-scrim", ""], [".adm-sheet", ""], [".adm-sheet .adm-row", ""], [".adm-sheet .adm-row > svg", ""]]
ACCOUNTS = [[".acc-row", ""], [".acc-view", ""], [".acc-sort", ""], [".acc-panel", ""], [".acc-panel .adm-sk", ""]]
MORNING = [[".adm-treat-row", ""]]
WAITING = [["main[data-skeleton] .adm-sk", ""]]
# Sous mouvement réduit, ceux dont un fondu court doit rester (couleur ou opacité, 120 ms).
KEEP_FADE = {".adm-lab", ".adm-badge", ".adm-row.apal-open kbd", ".adm-subs", ".adm-row", ".adm-row > .adm-row-bg::before", ".adm-row > svg", ".adm-anc", ".adm-side-toggle", ".adm-tip", ".adm-bar-link", ".adm-bar-ico", ".adm-head-search", ".adm-chip", ".adm-scrim", ".adm-sheet", ".adm-sheet .adm-row", ".adm-sheet .adm-row > svg", ".acc-view", ".acc-sort", ".acc-panel", ".adm-treat-row"}


def declared(page: Page, sels: list) -> list[dict]:
    return page.evaluate(DECLARED, sels)


def gather(wide: Page, phone: Page) -> list[dict]:
    """Chaque élément qui porte une transition ou une animation, dans l'état où il existe."""
    rows: list[dict] = []
    wide.goto(f"{APP}/admin/sante", wait_until="networkidle")
    wide.wait_for_timeout(300)
    try:  # la confirmation en ligne s'ouvre ; rien n'est écrit tant qu'on ne confirme pas
        wide.locator(".hs-switches li").first.get_by_role("button").first.click(timeout=4000)
        wide.locator(".hs-confirm").first.wait_for(timeout=4000)
    except Exception:
        pass
    rows += declared(wide, WIDE)
    wide.keyboard.press("Escape")
    wide.goto(f"{APP}/admin/comptes", wait_until="networkidle")
    wide.locator(".acc-row").nth(1).locator("a.acc-link").click()
    wide.locator(".acc-panel").wait_for(timeout=10000)
    rows += declared(wide, ACCOUNTS)
    wide.keyboard.press("Escape")
    wide.goto(f"{APP}/admin", wait_until="networkidle")
    rows += declared(wide, MORNING)
    undo = slow_rsc(wide, 900)
    row(wide, "Journal").click()
    try:
        wide.locator("main[data-skeleton] .adm-sk").first.wait_for(timeout=3000)
        rows += declared(wide, WAITING)
    except Exception:
        rows += [{"sel": "main[data-skeleton] .adm-sk", "missing": True}]
    wide.wait_for_url(f"{APP}/admin/journal", timeout=20000)
    undo()
    settle(wide, 200)
    phone.goto(f"{APP}/admin/sante", wait_until="networkidle")
    phone.wait_for_timeout(300)
    rows += declared(phone, NARROW)
    return rows


def say(r: dict) -> str:
    if r.get("missing"):
        return f"{r['sel']} : absent"
    t = ", ".join(f"{x['p']} {x['ms']:g}ms{' +' + format(x['delay'], 'g') + 'ms' if x['delay'] else ''}" for x in r["list"]) or "aucune transition"
    return f"{r['sel']} : {t}" + (f" · animation {r['anim']['name']} {r['anim']['ms']:g}ms ×{r['anim']['count']}" if r["anim"] else "")


def declared_checks(wide: Page, phone: Page) -> None:
    rows = gather(wide, phone)
    measure("déclaré, élément par élément (mouvement normal)", [say(r) for r in rows])
    found = [r for r in rows if not r.get("missing")]
    bad = [f"{r['sel']} ({x['p']})" for r in found for x in r["list"] if x["p"] not in ALLOWED and x["ms"] > 0]
    check("déclaré : aucune transition sur une propriété de mise en page, aucun `all`", not bad, "; ".join(bad))
    odd = [f"{r['sel']} ({x['p']} {x['ms']:g}ms)" for r in found for x in r["list"] if x["ms"] not in (0, 80, T_FAST, T_MODAL, T_MED)]
    check("déclaré : chaque durée est celle d'un token (80, 120, 180 ou 190 ms)", not odd, "; ".join(odd))
    acc = next((r for r in found if r["sel"] == ".acc-row"), None)
    check("registre : une ligne ne porte aucune transition (le curseur du clavier répond d'un coup, le survol aussi)", bool(acc) and not [x for x in acc["list"] if x["ms"] > 0], say(acc) if acc else "absent")

    for p in (wide, phone):
        p.emulate_media(reduced_motion="reduce")
    rows = gather(wide, phone)
    measure("déclaré, élément par élément (mouvement réduit)", [say(r) for r in rows])
    found = [r for r in rows if not r.get("missing")]
    moving = [f"{r['sel']} ({x['p']} {x['ms']:g}ms)" for r in found for x in r["list"] if (x["p"] in MOVES or x["p"] == "all") and x["ms"] > 1]
    looping = [f"{r['sel']} ({r['anim']['name']})" for r in found if r["anim"] and r["anim"]["count"] == "infinite" and r["anim"]["ms"] > 1]
    check("mouvement réduit : aucun déplacement (aucune transition de transform de plus de 1 ms), aucune pulsation en boucle", not moving and not looping, "; ".join(moving + looping))
    long = [f"{r['sel']} ({x['p']} {x['ms']:g}ms)" for r in found for x in r["list"] if x["ms"] > T_FAST]
    check(f"mouvement réduit : aucun fondu de plus de {T_FAST} ms", not long, "; ".join(long))
    lost = [r["sel"] for r in found if r["sel"] in KEEP_FADE and not [x for x in r["list"] if x["p"] in FADES and x["ms"] == T_FAST]]
    absent = sorted(KEEP_FADE - {r["sel"] for r in found})
    check(f"mouvement réduit : les fondus courts restent ({T_FAST} ms, couleur ou opacité), élément par élément", not lost and not absent, f"sans fondu : {lost} · absents : {absent}")
    confirm = next((r for r in found if r["sel"] == ".hs-confirm"), None)
    check(f"mouvement réduit : la confirmation de Santé garde son fondu d'opacité ({T_FAST} ms, une fois)", bool(confirm) and bool(confirm["anim"]) and confirm["anim"]["name"] == "hs-open" and confirm["anim"]["ms"] == T_FAST and confirm["anim"]["count"] == "1", say(confirm) if confirm else "absente")

    # En vrai : le repli au clic, la feuille, la fiche.
    wide.goto(f"{APP}/admin/argent", wait_until="networkidle")
    wide.wait_for_timeout(300)
    tools(wide)
    before = wide.evaluate(FOLD)
    wide.evaluate("window.__m.watch('.adm-side, =.adm-shell > .adm-wrap')")
    toggle_click(wide)
    # Une image : la règle globale de globals.css donne 0,01 ms à toute propriété, la valeur se lit à l'image suivante.
    wide.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))")
    now = wide.evaluate(FOLD)
    wide.wait_for_timeout(150)
    seen = wide.evaluate("window.__m.unwatch()")
    moved = [a for a in seen if (" transform " in a or " translate " in a) and not a.endswith(" 0ms")]
    fades = [a for a in seen if " opacity " in a and not a.endswith(" 0ms")]
    check(f"mouvement réduit : le repli au clic est immédiat (barre et contenu en place à l'image suivante), rien ne glisse ; libellés et pastilles gardent un fondu d'opacité de {T_FAST} ms", abs(now["clip"] - before["clip"]) == 160 and abs(now["wrap"] - before["wrap"]) == 160 and not moved and bool(fades) and all(a.endswith(f" {T_FAST}ms") for a in fades), j({"barre": [before["clip"], now["clip"]], "contenu": [before["wrap"], now["wrap"]], "en mouvement": moved, "fondus": fades}))
    toggle_click(wide)
    wide.wait_for_timeout(200)
    wide.goto(f"{APP}/admin/comptes", wait_until="networkidle")
    tools(wide)
    wide.locator(".acc-row").nth(1).locator("a.acc-link").click()
    anims = hold(wide, "=.acc-panel", 3000)
    at = wide.evaluate(PANEL)
    release(wide)
    check("mouvement réduit : la fiche ne glisse pas, elle arrive en fondu court", bool(at) and at["x"] == 0 and sorted({a["prop"] for a in anims}) == ["opacity"] and all(a["ms"] == T_FAST for a in anims), f"{j(at)} · {brief(anims)}")
    wide.keyboard.press("Escape")
    phone.goto(f"{APP}/admin", wait_until="networkidle")
    phone.wait_for_timeout(300)
    tools(phone)
    phone.locator(".adm-bar button").click()
    anims = hold(phone, ".adm-sheet, .adm-scrim", 400)
    at = phone.evaluate(SHEET)
    release(phone)
    fades = sorted({(a["el"].split(".")[1], a["prop"], a["ms"]) for a in anims if a["prop"] != "visibility"})
    check("mouvement réduit : la feuille « Plus » ne monte pas, elle arrive en fondu court avec son voile", at["y"] == 0 and fades == [("adm-scrim", "opacity", T_FAST), ("adm-sheet", "opacity", T_FAST)], f"décalage {at['y']} · {fades}")
    phone.keyboard.press("Escape")
    phone.wait_for_timeout(300)
    for p in (wide, phone):
        p.emulate_media(reduced_motion="no-preference")


# ---------------------------------------------------------------------------------------------
# 9. Les planches d'images clés
# ---------------------------------------------------------------------------------------------
def frame(page: Page, clip: dict | None) -> str:
    return base64.b64encode(page.screenshot(clip=clip) if clip else page.screenshot()).decode()


def board(page: Page, name: str, title: str, rows: list[tuple[str, list[tuple[str, str]]]], frame_w: int) -> None:
    """Une planche : un titre, une rangée d'images par temps du mouvement, chaque image avec sa légende."""
    html = [
        "<!doctype html><meta charset='utf-8'><style>",
        "body{margin:0;padding:28px 28px 20px;background:#0d0e11;color:#e7e8ec;font:14px/1.4 ui-sans-serif,system-ui,-apple-system,'Helvetica Neue',sans-serif;width:max-content}",
        "h1{font-size:18px;font-weight:600;margin:0 0 4px}h2{font-size:13px;font-weight:500;color:#9a9da8;margin:18px 0 8px}",
        ".r{display:flex;gap:14px}figure{margin:0;width:min-content}img{display:block;border:1px solid #2a2c33;border-radius:6px}figcaption{margin-top:6px;font-size:12px;color:#9a9da8;font-variant-numeric:tabular-nums}",
        f"</style><h1>{title}</h1>",
    ]
    for label, frames in rows:
        html.append(f"<h2>{label}</h2><div class='r'>")
        for cap, data in frames:
            html.append(f"<figure><img width='{frame_w}' src='data:image/png;base64,{data}'><figcaption>{cap}</figcaption></figure>")
        html.append("</div>")
    sheet = page.context.new_page()
    sheet.set_content("".join(html), wait_until="load")
    png = OUT / f"{name}.png"
    sheet.locator("body").screenshot(path=str(png))
    sheet.close()
    webp = OUT / f"{name}.webp"
    for q in (82, 72, 62, 50):
        subprocess.run(["cwebp", "-quiet", "-q", str(q), str(png), "-o", str(webp)], check=True)
        if webp.stat().st_size <= 300_000:
            break
    png.unlink()
    print(f"planche {webp.name} : {webp.stat().st_size // 1000} Ko")


def timed(page: Page, times: tuple, clip: dict | None, unit: str = "ms") -> list[tuple[str, str]]:
    out = []
    for t in times:
        seek(page, t)
        # Deux images avant la capture : un transform tourne sur le compositeur, qui doit avoir reçu la position figée.
        page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))")
        out.append((f"{t} {unit}", frame(page, clip)))
    return out


def boards(wide: Page, phone: Page, mod: str) -> None:
    suffix = "" if TAG == "apres" else f"-{TAG}"
    # Le pliage (1440).
    wide.goto(f"{APP}/admin", wait_until="networkidle")
    set_side(wide, "expanded")
    wide.goto(f"{APP}/admin/argent", wait_until="networkidle")
    wide.wait_for_timeout(400)
    tools(wide)
    clip = {"x": 0, "y": 0, "width": 760, "height": 470}
    times = (0, 40, 80, 130, 190)
    toggle_click(wide)
    hold(wide, ".adm-side, =.adm-shell > .adm-wrap")
    wide.mouse.move(700, 600)
    fold = timed(wide, times, clip)
    release(wide)
    wide.wait_for_timeout(300)
    toggle_click(wide)
    hold(wide, ".adm-side, =.adm-shell > .adm-wrap")
    wide.mouse.move(700, 600)
    unfold = timed(wide, times, clip)
    release(wide)
    wide.wait_for_timeout(300)
    board(wide, f"pliage-1440{suffix}", "Pliage de la barre au clic, 1440 px (détail : 760 px de gauche)", [("Repli", fold), ("Dépli", unfold)], 380)
    if TAG != "apres":
        return

    # La feuille « Plus » (390).
    phone.goto(f"{APP}/admin", wait_until="networkidle")
    phone.wait_for_timeout(400)
    tools(phone)
    more = phone.locator(".adm-bar button")
    more.click()
    hold(phone, ".adm-sheet, .adm-scrim")
    up = timed(phone, times, None)
    release(phone)
    phone.wait_for_timeout(300)
    phone.locator(".adm-scrim").click(position={"x": 195, "y": 60})
    hold(phone, ".adm-sheet, .adm-scrim")
    down = timed(phone, (0, 40, 80, 130, 180), None)
    release(phone)
    phone.wait_for_timeout(300)
    board(phone, "feuille-plus-390", "Feuille « Plus », 390 px", [("Ouverture (190 ms)", up), ("Fermeture (180 ms)", down)], 234)

    # La palette (1440 et 390) : rien ne s'anime, quatre états.
    wide.goto(f"{APP}/admin/comptes", wait_until="networkidle")
    wide.wait_for_timeout(300)
    wide.locator(".adm-row.apal-open").focus()
    shots = [("avant ⌘K (focus sur « Chercher ou agir »)", frame(wide, None))]
    wide.keyboard.press(f"{mod}+k")
    wide.locator(".apal").wait_for(state="visible")
    shots.append(("⌘K : ouverte, sans transition", frame(wide, None)))
    wide.keyboard.press("ArrowDown")
    wide.keyboard.press("ArrowDown")
    shots.append(("↓ ↓ : la sélection suit, d'un coup", frame(wide, None)))
    wide.keyboard.press("Escape")
    wide.locator(".apal").wait_for(state="detached")
    shots.append(("Échap : fermée, focus rendu", frame(wide, None)))
    board(wide, "palette-1440", "Palette ⌘K, 1440 px : aucun mouvement (geste au clavier, cent fois par jour)", [("Ouverture, liste, fermeture", shots)], 520)
    phone.goto(f"{APP}/admin", wait_until="networkidle")
    phone.wait_for_timeout(300)
    shots = [("avant", frame(phone, None))]
    phone.locator(".adm-head-search").click()
    phone.locator(".apal").wait_for(state="visible")
    phone.wait_for_timeout(100)
    shots.append(("bouton du titre : ouverte", frame(phone, None)))
    phone.keyboard.type("su")
    phone.wait_for_timeout(200)
    shots.append(("saisie : la liste se réduit, d'un coup", frame(phone, None)))
    phone.keyboard.press("Escape")
    phone.locator(".apal").wait_for(state="detached")
    shots.append(("fermée, focus rendu au bouton", frame(phone, None)))
    board(phone, "palette-390", "Palette, 390 px : aucun mouvement", [("Ouverture, saisie, fermeture", shots)], 234)

    # Le changement de section (1440 et 390), page lente pour voir l'attente.
    for page, w, fw in ((wide, 1440, 520), (phone, 390, 234)):
        page.goto(f"{APP}/admin/argent" if w == 1440 else f"{APP}/admin", wait_until="networkidle")
        page.wait_for_timeout(400)
        undo = slow_rsc(page, 900)
        target = row(page, "Journal") if w == 1440 else page.locator(".adm-bar a", has_text="Support")
        dest = "/admin/journal" if w == 1440 else "/admin/support"
        box = target.bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.wait_for_timeout(200)
        shots = [("avant", frame(page, None))]
        page.mouse.down()
        shots.append(("appui : la ligne s'allume" if w == 1440 else "appui : l'entrée s'allume", frame(page, None)))
        page.mouse.up()
        page.wait_for_timeout(450)
        shots.append(("la page tarde : l'ancienne reste, trait d'attente en haut", frame(page, None)))
        try:
            page.locator("main[data-skeleton]").first.wait_for(state="visible", timeout=6000)
            shots.append(("le squelette de la page suivante", frame(page, None)))
        except Exception:
            pass  # la page est arrivée avant son squelette : une image de moins sur la planche
        page.wait_for_url(f"{APP}{dest}", timeout=20000)
        settle(page, 400)
        shots.append(("la page est là, sans fondu ni saut", frame(page, None)))
        undo()
        board(page, f"section-{w}", f"Changement de section, {w} px (lecture ralentie de 900 ms pour la planche)", [("Lien, attente, page", shots)], fw)

    # La fiche d'un compte (1440 et 390).
    for page, w, fw in ((wide, 1440, 520), (phone, 390, 234)):
        page.goto(f"{APP}/admin/comptes", wait_until="networkidle")
        page.wait_for_timeout(400)
        tools(page)
        page.locator(".acc-row").nth(1).locator("a.acc-link").click()
        hold(page, "=.acc-panel", 3000)
        clip = {"x": 720, "y": 0, "width": 720, "height": 620} if w == 1440 else None
        shots = timed(page, times, clip)
        release(page)
        page.locator(".acc-actbar").wait_for(timeout=15000)
        page.wait_for_timeout(200)
        page.keyboard.press("Escape")
        page.wait_for_timeout(250)
        shots.append(("Échap : fermée d'un coup, focus rendu à la ligne", frame(page, clip)))
        board(page, f"fiche-{w}", f"Fiche d'un compte, {w} px" + (" (détail : 720 px de droite)" if w == 1440 else ""), [("Entrée (190 ms), puis fermeture", shots)], 360 if w == 1440 else 234)

    # La bulle du rail (1440).
    wide.goto(f"{APP}/admin", wait_until="networkidle")
    wide.wait_for_timeout(300)
    tools(wide)
    wide.keyboard.press(f"{mod}+Backslash")
    wide.mouse.move(700, 500)
    wide.wait_for_timeout(700)
    clip = {"x": 0, "y": 0, "width": 420, "height": 330}
    row(wide, "Argent").hover(position={"x": 20, "y": 19})
    shots = [("survol : rien pendant 300 ms", frame(wide, clip))]
    hold(wide, "=.adm-tip", 700)
    shots += timed(wide, (40, 80, 120), clip)
    release(wide)
    wide.wait_for_timeout(150)
    row(wide, "IA").hover(position={"x": 20, "y": 19})
    wide.wait_for_timeout(40)
    shots.append(("ligne suivante : là aussitôt", frame(wide, clip)))
    board(wide, "bulle-rail-1440", "Bulle du rail, 1440 px (détail)", [("Première bulle (fondu de 120 ms), puis la suivante", shots)], 300)
    wide.mouse.move(700, 500)
    wide.keyboard.press(f"{mod}+Backslash")
    wide.wait_for_timeout(150)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        exe = os.environ.get("KAIRO_BENCH_CHROMIUM")
        browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        errs: list[str] = []
        label = [""]
        wide_ctx = new_ctx(browser, (1440, 900))
        phone_ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, bypass_csp=True)
        phone_ctx.route("**/_vercel/**", lambda route: route.fulfill(status=204, body=""))
        pages = []
        for ctx in (wide_ctx, phone_ctx):
            ctx.add_init_script(INIT)
            ctx.add_init_script(WHERE)
            login(ctx, OWNER)
            page = ctx.new_page()
            watch(page, errs, label)
            pages.append(page)
        wide, phone = pages
        mod = "Meta" if "Mac" in wide.evaluate("navigator.platform") else "Control"
        steps = [
            ("pliage", lambda: fold_checks(wide, mod)),
            ("feuille", lambda: sheet_checks(phone)),
            ("palette", lambda: palette_checks(wide, mod, phone)),
            ("section", lambda: section_checks(wide)),
            ("accord", lambda: chord_checks(wide)),
            ("fiche-1440", lambda: panel_checks(wide, 1440)),
            ("fiche-390", lambda: panel_checks(phone, 390)),
            ("bulle", lambda: tip_checks(wide, mod)),
            ("déclaré", lambda: declared_checks(wide, phone)),
        ]
        if BOARDS:
            steps.append(("planches", lambda: boards(wide, phone, mod)))
        for name, step in steps:
            label[0] = name
            try:
                step()
            except Exception as e:  # une étape qui casse ne cache pas les autres
                check(f"étape « {name} » menée au bout", False, f"{type(e).__name__}: {str(e)[:400]}")
                release(wide)
                release(phone)
                for pg in (wide, phone):
                    pg.emulate_media(reduced_motion="no-preference")
                    try:
                        pg.unroute_all()
                        pg.context.route("**/_vercel/**", lambda route: route.fulfill(status=204, body=""))
                    except Exception:
                        pass
        check("aucune erreur console sur tout le parcours", not errs, "; ".join(errs)[:600])
        browser.close()
    (OUT / f"motion-report{'' if TAG == 'apres' else '-' + TAG}.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    failed = [c for c in report["checks"] if not c["ok"]]
    print(f"\n{len(report['checks']) - len(failed)}/{len(report['checks'])} vérifications du mouvement passées ({TAG})")
    for key, m in report["measures"].items():
        print(f"mesure, {key} : {json.dumps(m, ensure_ascii=False)}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
