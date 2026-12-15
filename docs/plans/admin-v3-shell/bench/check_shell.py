"""Banc admin v3, la barre latérale : Playwright SANS fenêtre, 1440 / 1280 / 768 / 390, base locale, données inventées.

Lancé par le banc du lot 5 (KAIRO_BENCH_EXTRA), sur la même app, avec KAIRO_SIM_TRACE=1 (la passerelle note
chaque requête PostgREST : c'est elle qui compte les appels). Dans l'ordre :
  1. les sept sections aux quatre largeurs (200, 0 débordement, aucun identifiant, 11 px au moins, la barre
     dit la page courante), captures barre ouverte, en rail et au téléphone ;
  2. le repli : glissé à la souris (rien ne saute, la largeur de la barre ne change pas, images par seconde),
     immédiat au clavier et en mouvement réduit, interruptible, gardé à part de l'app, posé avant le premier
     rendu au rechargement, jamais pendant une saisie ;
  3. le clavier : G puis une lettre, « ? », l'ordre de tabulation et le focus visible, la bulle du rail, le
     menu du compte ;
  4. le budget d'appels : chaque page (4 au plus, la vue d'ensemble une seule fois), zéro appel de la barre en
     passant d'une section à l'autre, un après un geste, un au retour sur l'onglet au plus une fois par minute ;
  5. le bandeau « vue lecture seule », la fiche ouverte à 1280, le téléphone (barre du bas, feuille « Plus ») ;
  6. un compte non propriétaire et un visiteur sans session : page introuvable sur les sept adresses, rien de lu.
Le geste de l'étape 4 (un interrupteur coupé puis rallumé) écrit dans la base LOCALE du banc (jetable) : ce
script se lance donc seul, pas à la suite de check_pages.py. Captures et rapport dans KAIRO_BENCH_OUT.
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.request

from playwright.sync_api import Page, sync_playwright

from check import APP, OTHER, OTHER_ID, OUT, OWNER, SIM, login, new_ctx, overflow, watch, wide_elements

SECTIONS = [
    ("vue", "/admin", "Vue d’ensemble", "v"),
    ("comptes", "/admin/comptes", "Comptes", "c"),
    ("argent", "/admin/argent", "Argent", "a"),
    ("ia", "/admin/ia", "IA", "i"),
    ("sante", "/admin/sante", "Santé", "s"),
    ("support", "/admin/support", "Support", "p"),
    ("journal", "/admin/journal", "Journal", "j"),
]
PATH = {k: p for k, p, _, _ in SECTIONS}
LABELS = [label for _, _, label, _ in SECTIONS]
SIZES = {1440: (1440, 900), 1280: (1280, 800), 768: (768, 1024), 390: (390, 844)}
IN_BAR = ["vue", "comptes", "sante", "support"]
# Les appels `admin_*` d'un chargement entier, par page (mesurés le 14/12) : ceux de la page, plus la vue
# d'ensemble de la barre. Vue d'ensemble, Argent et IA lisaient déjà la vue d'ensemble pour elles-mêmes
# (comme sur main) : sous cache(), la barre et la page partagent la même lecture.
OWN_OVERVIEW = {"vue", "argent", "ia"}
EXPECTED = {
    "vue": ["rpc/admin_accounts", "rpc/admin_jobs_health", "rpc/admin_overview"],
    "comptes": ["rpc/admin_accounts", "rpc/admin_accounts_money", "rpc/admin_overview"],
    "argent": ["rpc/admin_money_detail", "rpc/admin_overview"],
    "ia": ["rpc/admin_ai_detail", "rpc/admin_jobs_health", "rpc/admin_overview"],
    "sante": ["rpc/admin_health", "rpc/admin_overview"],
    "support": ["rpc/admin_audit_recent", "rpc/admin_health", "rpc/admin_overview"],
    "journal": ["rpc/admin_audit_recent", "rpc/admin_overview"],
}
BUDGET = 4
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
report: dict = {"checks": [], "calls": {}, "measures": {}}


def check(name: str, ok: bool, detail: str = "") -> None:
    report["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
    print(("OK   " if ok else "ÉCHEC ") + name + (f" — {detail}" if detail else ""))


def trace(reset: bool = False) -> list[str]:
    with urllib.request.urlopen(f"{SIM}/__trace{'?reset' if reset else ''}") as r:
        return [e["path"] for e in json.load(r)]


def admin_calls() -> list[str]:
    return sorted(p for p in trace() if p.startswith("rpc/admin_"))


def settle(page: Page, ms: int = 400) -> None:
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(ms)


def fresh(page: Page, path: str) -> tuple[int, list[str]]:
    """Un chargement entier, parti d'une page hors de l'admin (aucun préchargement en cours)."""
    page.goto(f"{APP}/login", wait_until="networkidle")
    page.wait_for_timeout(300)
    trace(reset=True)
    resp = page.goto(f"{APP}{path}", wait_until="networkidle")
    page.wait_for_timeout(400)
    return (resp.status if resp else 0), admin_calls()


SHELL = """() => {
  const root = document.documentElement;
  const shown = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const side = document.querySelector('.adm-side');
  const links = [...document.querySelectorAll('.adm-side-list a.adm-row')];
  const bar = [...document.querySelectorAll('.adm-bar a')].filter(shown);
  const more = document.querySelector('.adm-bar button');
  const lab = document.querySelector('.adm-side-list .adm-lab');
  const toggle = document.querySelector('.adm-side-toggle');
  const wrap = document.querySelector('.adm-wrap');
  const sideOn = shown(side);
  return {
    rail: getComputedStyle(root).getPropertyValue('--adm-rail-on').trim(),
    attr: root.dataset.adminSide || '',
    side: sideOn ? Math.round(side.getBoundingClientRect().width) : 0,
    wrap: wrap ? Math.round(wrap.getBoundingClientRect().left) : -1,
    labels: sideOn ? links.map((a) => a.querySelector('.adm-lab').textContent.trim()) : bar.map((a) => a.textContent.trim()),
    names: (sideOn ? links : bar).map((a) => a.getAttribute('aria-label')),
    current: (sideOn ? links : bar).filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.getAttribute('href')),
    navs: [...document.querySelectorAll('nav[aria-label]')].filter(shown).filter((n) => n.closest('.adm-side, .adm-bar') || n.classList.contains('adm-bar')).map((n) => n.getAttribute('aria-label')),
    labelOpacity: lab ? getComputedStyle(lab).opacity : '',
    toggle: shown(toggle),
    more: shown(more) ? { lit: more.classList.contains('is-lit'), name: more.getAttribute('aria-label') } : null,
    barH: shown(document.querySelector('.adm-bar')) ? Math.round(document.querySelector('.adm-bar').getBoundingClientRect().height) : 0,
    tabs: document.querySelectorAll('.adm-tab, .adm-tabs').length,
    chips: shown(document.querySelector('.adm-chips')),
    subs: shown(document.querySelector('.adm-subs')),
  };
}"""

SMALL_TEXT = """() => [...document.querySelectorAll('body *')].filter((e) => {
  if (e.closest('.sr-only, script, style, noscript, svg') || !e.getClientRects().length) return false;
  const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  return own && parseFloat(getComputedStyle(e).fontSize) < 10.99;
}).slice(0, 6).map((e) => e.tagName.toLowerCase() + '.' + [...e.classList].join('.') + ' ' + getComputedStyle(e).fontSize)"""

# Les cibles de la navigation du téléphone : barre du bas, recherche du titre, sommaire de Santé, feuille « Plus ».
SMALL_NAV_TARGETS = """() => [...document.querySelectorAll('.adm-bar a, .adm-bar button, .adm-head-search, .adm-chip, .adm-sheet[data-open=true] a, .adm-sheet[data-open=true] button, .adm-sheet[data-open=true] label')].filter((e) => {
  const r = e.getBoundingClientRect();
  return r.width > 0 && (r.height < 43.5 || r.width < 43.5);
}).map((e) => e.tagName.toLowerCase() + '.' + [...e.classList].join('.') + ' ' + Math.round(e.getBoundingClientRect().width) + '×' + Math.round(e.getBoundingClientRect().height))"""

SMALL_PAGE_TARGETS = """() => [...document.querySelectorAll('main a, main button, main input, main summary')].filter((e) => {
  const r = e.getBoundingClientRect();
  return r.width > 0 && !e.closest('.sr-only') && !e.classList.contains('adm-head-search') && !e.classList.contains('adm-chip') && r.height < 43.5;
}).map((e) => e.tagName.toLowerCase() + '.' + [...e.classList].join('.') + ' « ' + e.textContent.trim().slice(0, 20) + ' » ' + Math.round(e.getBoundingClientRect().height) + 'px')"""

# Le contraste du texte de la barre sur son fond (les jetons peuvent être en oklch : on lit le pixel peint).
CONTRAST = """() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgb = (c, under) => { cx.clearRect(0, 0, 1, 1); if (under) { cx.fillStyle = under; cx.fillRect(0, 0, 1, 1); } cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const lum = (p) => { const [r, g, b] = p.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const bgOf = (e) => { for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && !/rgba?\\(0, 0, 0, 0\\)|transparent/.test(c)) return c; } return getComputedStyle(document.body).backgroundColor; };
  const side = document.querySelector('.adm-side-bg .p') || document.querySelector('.adm-bar');
  const base = getComputedStyle(side).backgroundColor;
  const out = {};
  for (const [name, sel] of [['entrée', '.adm-side-list a.adm-row:not(.is-lit) .adm-lab, .adm-bar a:not(.is-lit)'], ['entrée courante', '.adm-side-list a.adm-row.is-lit .adm-lab, .adm-bar a.is-lit'], ['recherche', '.adm-row.apal-open .adm-lab'], ['touche', '.adm-row.apal-open kbd'], ['marque', '.adm-brand-row .adm-lab span'], ['ancre', '.adm-anc'], ['pastille', '.adm-badge.is-count']]) {
    const e = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length);
    if (!e) continue;
    const own = name === 'pastille' ? getComputedStyle(e).backgroundColor : (e.closest('.is-lit') && name === 'entrée courante' ? bgOf(e.closest('.is-lit').querySelector('.adm-row-bg, .adm-bar-ico') || e) : base);
    const under = rgb(base);
    const bg = rgb(own, 'rgb(' + under.join(',') + ')');
    out[name] = Math.round(ratio(rgb(getComputedStyle(e).color, 'rgb(' + bg.join(',') + ')'), bg) * 100) / 100;
  }
  return out;
}"""

INIT = """(() => {
  const s = (window.__shell = { shifts: [], attrAt: null, paintAt: null });
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) s.shifts.push({ v: e.value, input: e.hadRecentInput }); }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-paint') s.paintAt = e.startTime; }).observe({ type: 'paint', buffered: true });
    const see = () => { if (s.attrAt === null && document.documentElement && document.documentElement.dataset.adminSide) s.attrAt = performance.now(); };
    new MutationObserver(see).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-admin-side'] });
  } catch (e) {}
})()"""

SAMPLER_START = """() => {
  const clip = document.querySelector('.adm-side-clip'), side = document.querySelector('.adm-side'), wrap = document.querySelector('.adm-wrap');
  const icon = document.querySelector('.adm-side-list a.adm-row svg'), h1 = document.querySelector('main h1');
  const f = (window.__frames = []);
  window.__sampling = true;
  const tick = (t) => {
    f.push({ t, x: new DOMMatrix(getComputedStyle(clip).transform).m41, icon: icon.getBoundingClientRect().left, side: side.getBoundingClientRect().width, wrap: wrap.getBoundingClientRect().left, h1: h1 ? h1.getBoundingClientRect().top : 0, over: document.documentElement.scrollWidth - document.documentElement.clientWidth });
    if (window.__sampling) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}"""
SAMPLER_STOP = "() => { window.__sampling = false; return window.__frames; }"


def sampled(page: Page, act, wait_ms: int = 600) -> list[dict]:
    page.evaluate(SAMPLER_START)
    page.wait_for_timeout(80)
    act()
    page.wait_for_timeout(wait_ms)
    return page.evaluate(SAMPLER_STOP)


def motion(frames: list[dict]) -> dict:
    """Ce que disent les images relevées : le trajet du cache, sa durée, le rythme, et ce qui n'a pas bougé."""
    xs = [round(f["x"], 1) for f in frames]
    first = next((i for i in range(1, len(xs)) if xs[i] != xs[i - 1]), None)
    last = max((i for i in range(1, len(xs)) if xs[i] != xs[i - 1]), default=None)
    moving = frames[first - 1 : last + 1] if first is not None and last is not None else []
    gaps = [b["t"] - a["t"] for a, b in zip(moving, moving[1:])]
    all_gaps = [b["t"] - a["t"] for a, b in zip(frames, frames[1:])]
    steps = [abs(b - a) for a, b in zip(xs, xs[1:])]
    return {
        "from": xs[0],
        "to": xs[-1],
        "between": len({x for x in xs if x not in (xs[0], xs[-1])}),
        "ms": round(moving[-1]["t"] - moving[0]["t"]) if moving else 0,
        "fps": round(1000 / (sum(gaps) / len(gaps))) if gaps else 0,
        "worst_gap": round(max(all_gaps), 1) if all_gaps else 0,
        "biggest_step": round(max(steps), 1) if steps else 0,
        "min": min(xs),
        "max": max(xs),
        "icon": round(max(f["icon"] for f in frames) - min(f["icon"] for f in frames), 2),
        "side": sorted({round(f["side"]) for f in frames}),
        "wrap": [w for i, w in enumerate(round(f["wrap"]) for f in frames) if i == 0 or w != round(frames[i - 1]["wrap"])],
        "h1": round(max(f["h1"] for f in frames) - min(f["h1"] for f in frames), 2),
        "over": max(f["over"] for f in frames),
    }


# Le navigateur sans écran de cette machine ne rend qu'une douzaine d'images par seconde, même sur une
# page vide (mesuré : 67 à 100 ms entre deux requestAnimationFrame sur `data:text/html`, fil principal
# au repos). Le rythme d'images ne s'y mesure donc pas. À la place, trois relevés qui ne dépendent pas
# de la cadence : les transitions que la page lance (événements), le trajet lu par l'API Web Animations
# (on fige, on avance à la main), et le travail du fil principal pendant le repli (compteurs du navigateur).
WATCH_RUNS = """() => {
  window.__runs = { run: [], end: [] };
  if (window.__runsOn) return;
  window.__runsOn = true;
  const who = (e) => (e.target.closest && e.target.closest('.adm-side') ? 'barre' : e.target.closest && e.target.closest('.adm-wrap') ? 'contenu' : 'autre');
  document.addEventListener('transitionrun', (e) => window.__runs.run.push({ p: e.propertyName, in: who(e) }), true);
  document.addEventListener('transitionend', (e) => window.__runs.end.push({ p: e.propertyName, in: who(e), s: e.elapsedTime }), true);
}"""
CLIP_X = "Math.round(new DOMMatrix(getComputedStyle(document.querySelector('.adm-side-clip')).transform).m41 * 10) / 10"
GLIDE = """() => {
  const btn = document.querySelector('.adm-side-toggle'), clip = document.querySelector('.adm-side-clip');
  const x = () => Math.round(new DOMMatrix(getComputedStyle(clip).transform).m41 * 10) / 10;
  const press = () => btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  const moving = () => document.getAnimations().filter((a) => a instanceof CSSTransition && a.effect.target.closest('.adm-side'));
  const out = { from: x() };
  press();
  out.start = x();
  let anims = moving();
  out.list = [...new Set(anims.map((a) => a.transitionProperty + ' ' + Math.round(a.effect.getComputedTiming().duration) + 'ms ' + a.effect.getTiming().easing))].sort();
  anims.forEach((a) => a.pause());
  const seek = (ms) => { anims.forEach((a) => { a.currentTime = Math.min(ms, a.effect.getComputedTiming().endTime); }); return x(); };
  out.path = [0, 30, 60, 95, 130, 160, 190].map(seek);
  out.held = seek(70);
  press();
  out.resumed = x();
  const back = moving().find((a) => a.effect.target === clip && a.transitionProperty === 'transform');
  out.back = back ? Math.round(back.effect.getComputedTiming().duration) : null;
  document.getAnimations().forEach((a) => { if (a instanceof CSSTransition) a.finish(); });
  out.end = x();
  return out;
}"""
MOTION_PROPS = {"transform", "opacity", "visibility", "color", "background-color"}


def runs(page: Page, act, wait_ms: int = 500) -> dict:
    """Les transitions que la page a lancées et finies pendant un geste (barre, contenu, ailleurs)."""
    page.evaluate(WATCH_RUNS)
    act()
    page.wait_for_timeout(wait_ms)
    return page.evaluate("window.__runs")


def in_side(r: dict, kind: str = "run") -> list[dict]:
    return [e for e in r[kind] if e["in"] == "barre"]


def glides(r: dict) -> list[str]:
    """Ce qui a glissé dans la barre : transform ou opacity, les deux seules propriétés du repli."""
    return sorted({e["p"] for e in in_side(r) if e["p"] in ("transform", "opacity")})


def shot(page: Page, name: str, full: bool = False) -> None:
    page.screenshot(path=str(OUT / f"{name}.png"), full_page=full)


# ---------------------------------------------------------------------------------------------
# 1. Les sept sections, aux quatre largeurs
# ---------------------------------------------------------------------------------------------
def section_checks(page: Page, w: int, errs: list[str], label: list[str]) -> None:
    for key, path, name, _ in SECTIONS:
        label[0] = f"{key}-{w}"
        before = len(errs)
        resp = page.goto(f"{APP}{path}", wait_until="networkidle")
        page.wait_for_timeout(300)
        ok = bool(resp) and resp.status == 200
        check(f"{path} s’ouvre au propriétaire, sans erreur console ({w})", ok and len(errs) == before, f"{resp.status if resp else None} {'; '.join(errs[before:])[:300]}")
        if not ok:
            continue
        over = overflow(page)
        check(f"{path} sans débordement horizontal ({w})", over <= 0, f"{over} px {wide_elements(page) if over > 0 else ''}")
        text = page.locator("body").inner_text()
        names = " ".join(n or "" for n in page.evaluate("[...document.querySelectorAll('.adm-shell [aria-label], .adm-shell [title]')].map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || ''))"))
        tiny = page.evaluate(SMALL_TEXT)
        check(f"{path} : aucun identifiant technique, 11 px au moins, barre comprise ({w})", not UUID.search(text) and not UUID.search(names) and not tiny, "; ".join(tiny))
        s = page.evaluate(SHELL)
        if w == 390:
            want_cur = [path] if key in IN_BAR else []
            ok = s["side"] == 0 and s["barH"] == 56 and s["labels"] == ["Vue", "Comptes", "Santé", "Support"] and s["current"] == want_cur and s["more"] and s["more"]["lit"] == (key not in IN_BAR) and s["tabs"] == 0
            check(f"{path} : barre du bas (quatre entrées et « Plus »), la page courante dite ({w})", ok, json.dumps({k: s[k] for k in ("labels", "current", "more", "barH", "side")}, ensure_ascii=False))
            low = page.evaluate(SMALL_NAV_TARGETS)
            check(f"{path} : cibles de navigation de 44 px au moins ({w})", page.evaluate("matchMedia('(pointer: coarse)').matches") and not low, "; ".join(low))
            report["measures"].setdefault("cibles de page sous 44 px à 390 (hors navigation)", {})[key] = page.evaluate(SMALL_PAGE_TARGETS)
        else:
            rail = w <= 920
            ok = s["labels"] == LABELS and s["current"] == [path] and s["tabs"] == 0 and s["navs"] == ["Sections de l’administration"] and s["side"] == 216
            ok = ok and s["rail"] == ("1" if rail else "0") and s["wrap"] == (68 if rail else 228) and s["toggle"] == (not rail) and s["labelOpacity"] == ("0" if rail else "1")
            check(f"{path} : sept entrées dans l’ordre, une seule courante, {'rail imposé' if rail else 'barre dépliée'} ({w})", ok, json.dumps({k: s[k] for k in ("labels", "current", "navs", "rail", "wrap", "side", "toggle", "labelOpacity")}, ensure_ascii=False))
        if key == "sante":
            want = {"chips": w <= 920, "subs": 920 < w}
            check(f"Santé : le sommaire est {'en puces collantes' if w <= 920 else 'sous l’entrée, dans la barre'}, à un seul endroit ({w})", s["chips"] == want["chips"] and s["subs"] == want["subs"], f"puces={s['chips']} · barre={s['subs']}")
        if w in (1440, 390) or (w == 768 and key in ("vue", "sante")) or (w == 1280 and key == "comptes"):
            shot(page, f"{key}-{w}")
        if key == "sante" and w in (1440, 390):
            shot(page, f"sante-entiere-{w}", full=True)


def badge_checks(page: Page) -> None:
    page.goto(f"{APP}/admin/journal", wait_until="networkidle")
    s = page.evaluate(SHELL)
    names = dict(zip(LABELS, s["names"]))
    want = names["Argent"] == "Argent, 1 paiement refusé" and names["IA"].startswith("IA, 17 travaux en échec ou bloqués") and names["Santé"] == "Santé, la sentinelle a vu une panne"
    bare = all(names[n] == n for n in ("Vue d’ensemble", "Comptes", "Support", "Journal"))
    check("pastilles : Argent et IA comptent, Santé porte un point, les quatre autres rien ; le nom lu le dit en mots", want and bare, json.dumps(names, ensure_ascii=False))
    seen = page.evaluate(
        """() => [...document.querySelectorAll('.adm-side-list a.adm-row')].map((a) => [...a.querySelectorAll('.adm-badge')].filter((b) => getComputedStyle(b).opacity === '1').map((b) => (b.classList.contains('is-dot') ? 'point ' + b.dataset.tone : b.textContent.trim()) + (b.classList.contains('at-corner') ? ' (coin)' : '')))"""
    )
    check("pastilles : une seule visible par entrée, en bout de ligne quand la barre est dépliée", seen == [[], [], ["1"], ["17"], ["point fail"], [], []], json.dumps(seen, ensure_ascii=False))
    ratios = page.evaluate(CONTRAST)
    report["measures"]["contraste de la barre (sombre)"] = ratios
    check("contraste : chaque texte de la barre à 4,5 au moins sur son fond (thème sombre)", all(v >= 4.5 for v in ratios.values()) and len(ratios) >= 5, json.dumps(ratios, ensure_ascii=False))
    page.goto(f"{APP}/admin?theme=light", wait_until="networkidle")
    page.wait_for_timeout(300)
    ratios = page.evaluate(CONTRAST)
    report["measures"]["contraste de la barre (clair)"] = ratios
    check("contraste : pareil en thème clair", all(v >= 4.5 for v in ratios.values()) and len(ratios) >= 5, json.dumps(ratios, ensure_ascii=False))
    shot(page, "vue-clair-1440")
    page.goto(f"{APP}/admin?theme=dark", wait_until="networkidle")


# ---------------------------------------------------------------------------------------------
# 2. Le repli
# ---------------------------------------------------------------------------------------------
def collapse_checks(page: Page, mod: str) -> None:
    page.goto(f"{APP}/admin/argent", wait_until="networkidle")
    page.wait_for_timeout(300)
    store = "({ admin: localStorage.getItem('kairo.admin.sidebar'), app: localStorage.getItem('kairo.sidebar') })"
    toggle = page.locator(".adm-side-toggle")
    check("repli : le bouton dit son état (déplié)", toggle.get_attribute("aria-expanded") == "true" and toggle.get_attribute("aria-label") == "Replier la barre" and toggle.get_attribute("aria-controls") == "kairo-admin-side")

    page.evaluate(WATCH_RUNS)
    m = motion(sampled(page, lambda: toggle.click()))
    r = page.evaluate("window.__runs")
    props = sorted({e["p"] for e in in_side(r)})
    ends = sorted({round(e["s"] * 1000) for e in in_side(r, "end") if e["p"] == "transform"})
    report["measures"]["repli à la souris"] = {"propriétés animées dans la barre": props, "durée des glissements (ms)": ends, "transitions dans le contenu": [e["p"] for e in r["run"] if e["in"] == "contenu"], "relevé image par image": m}
    check("repli à la souris : seuls transform et opacity s’animent (plus les couleurs du survol), aucune propriété de mise en page", "transform" in props and set(props) <= MOTION_PROPS, json.dumps(props))
    # Depuis admin-v3-finition-2 la colonne suit la barre en transform (API Web Animations, admin-sidebar.tsx › applySide) :
    # toujours aucune transition CSS dans le contenu ; le trajet de la colonne est mesuré par check_motion.py.
    check("repli à la souris : chaque glissement dure 190 ms (durée des tokens), aucune transition CSS dans le contenu", ends == [190] and not [e for e in r["run"] if e["in"] == "contenu"], f"{ends} ms · contenu {[e['p'] for e in r['run'] if e['in'] == 'contenu']}")
    check("repli : la barre garde sa largeur, les pictogrammes ne bougent pas d’un pixel", m["from"] == 0 and m["to"] == -160 and m["side"] == [216] and m["icon"] <= 0.5, f"cache {m['from']} → {m['to']} · largeur {m['side']} · pictogramme ±{m['icon']} px")
    # Avant admin-v3-finition-2 : [228, 68] d'un coup (le contenu passait sous la barre le temps du glissement).
    check("repli : la colonne de contenu suit la barre de 228 à 68 d’un seul mouvement (jamais de retour), sans débordement ni saut vertical", m["wrap"][0] == 228 and m["wrap"][-1] == 68 and all(a > b for a, b in zip(m["wrap"], m["wrap"][1:])) and m["over"] <= 0 and m["h1"] <= 0.5, f"bord gauche {m['wrap']} · titre ±{m['h1']} px · débordement {m['over']}")
    s = page.evaluate(SHELL)
    kept = page.evaluate(store)
    check("repli : gardé sur l’appareil, à part de celui de l’app", s["attr"] == "collapsed" and kept == {"admin": "collapsed", "app": None} and toggle.get_attribute("aria-expanded") == "false" and toggle.get_attribute("aria-label") == "Déplier la barre", json.dumps(kept))
    seen = page.evaluate(
        """() => [...document.querySelectorAll('.adm-side-list a.adm-row')].map((a) => [...a.querySelectorAll('.adm-badge')].filter((b) => getComputedStyle(b).opacity === '1').map((b) => (b.classList.contains('at-corner') ? 'coin' : 'bout')))"""
    )
    check("rail : la même pastille, au coin du pictogramme", seen == [[], [], ["coin"], ["coin"], ["coin"], [], []], json.dumps(seen))

    # Le trajet, lu par l'API Web Animations : on fige les transitions et on les avance à la main.
    # Puis un second appui à 70 ms du premier : le glissement doit repartir de là où il en est.
    g = page.evaluate(GLIDE)
    report["measures"]["trajet du cache (0, 30, 60, 95, 130, 160, 190 ms) puis second appui à 70 ms"] = g
    path = g["path"]
    curve = "transform 190ms cubic-bezier(0.22, 1, 0.36, 1)"
    check("dépli à la souris : le cache part d’où il est (aucun saut à 0 ms) et avance sans à-coup jusqu’au bout, sur la courbe des tokens", g["from"] == -160 and g["start"] == -160 and path[0] == -160 and path[-1] == 0 and all(a <= b for a, b in zip(path, path[1:])) and len(set(path)) >= 5 and curve in g["list"], json.dumps({"trajet": path, "transitions": g["list"]}, ensure_ascii=False))
    check("repli interruptible : un second appui en route repart de la position courante, sans saut, et revient en moins de 190 ms", -160 < g["held"] < 0 and abs(g["resumed"] - g["held"]) <= 0.5 and g["back"] is not None and g["back"] <= 190 and g["end"] == -160, json.dumps({k: g[k] for k in ("held", "resumed", "back", "end")}))

    page.wait_for_timeout(400)  # les événements du trajet figé sont partis avant d'écouter le clavier

    # Le clavier : immédiat (aucune transition lancée dans la barre).
    r = runs(page, lambda: page.keyboard.press(f"{mod}+Backslash"))
    x = page.evaluate(CLIP_X)
    report["measures"]["repli au clavier"] = {"glissements lancés": glides(r), "cache": x}
    check(f"⌘\\ ({mod}+\\) déplie, immédiatement (aucun glissement lancé)", x == 0 and not glides(r), f"cache {x} · {glides(r)}")
    r = runs(page, lambda: page.keyboard.press(f"{mod}+Backslash"))
    x = page.evaluate(CLIP_X)
    check("⌘\\ replie, immédiatement, et le choix est gardé", x == -160 and not glides(r) and page.evaluate(store)["admin"] == "collapsed", f"cache {x} · {glides(r)}")
    toggle.focus()
    r = runs(page, lambda: page.keyboard.press("Enter"))
    x = page.evaluate(CLIP_X)
    check("le bouton activé au clavier (Entrée) : immédiat aussi", x == 0 and not glides(r), f"cache {x} · {glides(r)}")

    # Le travail du fil principal pendant un repli à la souris (sans échantillonneur, qui fausserait le compte).
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")

    def perf() -> dict:
        return {x["name"]: x["value"] for x in cdp.send("Performance.getMetrics")["metrics"]}

    page.mouse.move(700, 500)
    page.wait_for_timeout(400)
    idle0 = perf()
    page.wait_for_timeout(600)
    idle1 = perf()
    box = toggle.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.wait_for_timeout(300)
    # Cinq replis, la médiane : ces durées sont du temps d'horloge, une machine occupée (compilation, autre banc)
    # gonfle un relevé isolé. Entre deux, ⌘\ redéplie d'un coup (aucun glissement, la souris ne bouge pas).
    DUR = ("LayoutDuration", "RecalcStyleDuration", "ScriptDuration", "TaskDuration")
    samples = []
    for i in range(5):
        if i:
            page.keyboard.press(f"{mod}+Backslash")
            page.wait_for_timeout(400)
        before = perf()
        page.mouse.down()
        page.mouse.up()
        page.wait_for_timeout(600)
        after = perf()
        one = {k: round((after[k] - before[k]) * 1000, 1) for k in DUR}
        one.update({k: int(after[k] - before[k]) for k in ("LayoutCount", "RecalcStyleCount")})
        one["work"] = round(one["LayoutDuration"] + one["RecalcStyleDuration"] + one["ScriptDuration"], 1)
        samples.append(one)
    samples.sort(key=lambda c: c["work"])
    cost = samples[len(samples) // 2]
    works = [c["work"] for c in samples]
    rest = {k: round((idle1[k] - idle0[k]) * 1000, 1) for k in DUR}
    report["measures"]["fil principal pendant un repli à la souris (ms sur 600 ms, médiane de 5 ; au repos sur 600 ms)"] = {"repli": cost, "les cinq": works, "repos": rest}
    work = cost["work"]
    check("repli à la souris : mise en page, styles et script tiennent ensemble dans une image (16,7 ms) sur tout le repli (médiane de 5)", page.evaluate(CLIP_X) == -160 and work <= 16.7, f"{work:.1f} ms, les cinq : {works} — {json.dumps(cost)}")
    cdp.detach()
    page.keyboard.press(f"{mod}+Backslash")
    page.wait_for_timeout(200)

    # Mouvement réduit : la souris ne glisse plus.
    page.emulate_media(reduced_motion="reduce")
    r = runs(page, lambda: toggle.click(), 300)
    x = page.evaluate(CLIP_X)
    # Depuis admin-v3-finition-2, les fondus courts restent (couleur du survol, opacité des libellés, 120 ms) : aucun déplacement.
    slow = sorted({(e["p"], round(e["s"] * 1000, 2)) for e in in_side(r, "end") if e["s"] > 0.001})
    moving = [e for e in slow if e[0] in ("transform", "translate", "scale", "rotate") or e[1] > 120]
    check("mouvement réduit : le repli à la souris est immédiat (aucun glissement ; couleurs et opacités gardent un fondu de 120 ms au plus)", x == -160 and not moving, f"cache {x} · transitions {slow}")
    page.emulate_media(reduced_motion="no-preference")

    # Rechargement, barre repliée : l'état est posé avant la première image, rien ne se décale.
    for key, path, _, _ in SECTIONS:
        page.goto(f"{APP}{path}", wait_until="networkidle")
        page.wait_for_timeout(300)
        s = page.evaluate(SHELL)
        t = page.evaluate("window.__shell")
        cls = round(sum(e["v"] for e in t["shifts"] if not e["input"]), 4)
        early = t["attrAt"] is not None and t["paintAt"] is not None and t["attrAt"] <= t["paintAt"]
        ok = s["attr"] == "collapsed" and s["rail"] == "1" and s["wrap"] == 68 and s["labelOpacity"] == "0" and early and cls == 0
        check(f"{path} rechargée en rail : état posé avant la première image, décalage cumulé 0", ok, f"attribut à {t['attrAt'] and round(t['attrAt'])} ms, première image à {t['paintAt'] and round(t['paintAt'])} ms, CLS {cls}, marge {s['wrap']}")
        report["measures"].setdefault("CLS au rechargement en rail", {})[key] = cls
        shot(page, f"{key}-1440-rail")

    # Jamais pendant une saisie.
    page.goto(f"{APP}/admin/support", wait_until="networkidle")
    box = page.get_by_role("searchbox")
    box.click()
    page.keyboard.press(f"{mod}+Backslash")
    page.keyboard.type("gj?")
    page.wait_for_timeout(400)
    s = page.evaluate(SHELL)
    check("pendant une saisie : ni ⌘\\, ni G puis lettre, ni « ? » n’agissent", s["attr"] == "collapsed" and page.url.endswith("/admin/support") and box.input_value() == "gj?" and page.locator(".apal").count() == 0, f"{s['attr']} · {page.url.replace(APP, '')} · « {box.input_value()} »")
    box.fill("")
    page.evaluate("document.activeElement?.blur()")


# ---------------------------------------------------------------------------------------------
# 3. Le clavier
# ---------------------------------------------------------------------------------------------
def keyboard_checks(page: Page, mod: str) -> None:
    # La bulle du rail (la barre est repliée à ce stade).
    page.goto(f"{APP}/admin", wait_until="networkidle")
    page.evaluate("document.activeElement?.blur()")
    tip = page.locator(".adm-tip")
    for _ in range(5):  # « Aller au contenu » (finition 3), la marque, la recherche, Vue d'ensemble, Comptes
        page.keyboard.press("Tab")
        if page.evaluate("document.activeElement?.getAttribute('aria-label')") == "Comptes":
            break
    page.wait_for_timeout(60)
    said = tip.inner_text().replace("\n", " ")
    check("rail : au clavier, la bulle dit l’entrée et son raccourci, sans attendre", tip.get_attribute("data-open") == "true" and said.startswith("Comptes") and "G" in said and said.rstrip().endswith("C"), said)
    page.evaluate("document.activeElement?.blur()")
    page.wait_for_timeout(600)  # une bulle fermée depuis moins de 400 ms rouvre la suivante sans attendre
    # En rail, la ligne garde sa boîte de 200 px derrière le cache : on vise le pictogramme, comme une main.
    page.locator(".adm-side-list a.adm-row", has=page.locator(".adm-lab", has_text="Argent")).hover(position={"x": 20, "y": 19})
    page.wait_for_timeout(120)
    early = tip.get_attribute("data-open")
    page.wait_for_timeout(350)
    said = tip.inner_text().replace("\n", " ")
    check("rail : à la souris, la bulle attend 300 ms et dit la pastille en mots", early == "false" and tip.get_attribute("data-open") == "true" and said.startswith("Argent, 1 paiement refusé"), f"à 120 ms : {early} · {said}")
    shot(page, "bulle-rail-1440")
    page.mouse.move(700, 500)
    page.keyboard.press(f"{mod}+Backslash")  # dépliée pour la suite
    page.wait_for_timeout(100)

    # G puis une lettre.
    went = []
    for key, path, _, letter in SECTIONS[1:] + SECTIONS[:1]:
        page.keyboard.press("g")
        page.keyboard.press(letter)
        try:
            page.wait_for_url(f"{APP}{path}", timeout=10000)
            went.append(letter.upper())
        except Exception:
            went.append(f"{letter.upper()}✗({page.url.replace(APP, '')})")
        settle(page, 150)
    check("G puis la lettre mène à chaque section (C, A, I, S, P, J, V)", went == ["C", "A", "I", "S", "P", "J", "V"], " ".join(went))
    page.keyboard.press("g")
    page.wait_for_timeout(1700)
    page.keyboard.press("j")
    page.wait_for_timeout(400)
    check("G oublié après 1,5 s : la lettre seule ne mène nulle part", page.url == f"{APP}/admin", page.url.replace(APP, ""))

    # « ? » : la liste, dans la palette.
    page.keyboard.press("?")
    pal = page.locator(".apal")
    pal.wait_for(state="visible", timeout=10000)
    rows = page.locator(".apal-keys > div").all_inner_texts()
    rows = [r.replace("\n", " ") for r in rows]
    check("« ? » ouvre la liste des raccourcis dans la palette (10 lignes, ⌘K en tête)", len(rows) == 10 and rows[0].startswith("Chercher ou agir") and any("Aller à Support" in r and r.rstrip().endswith("P") for r in rows), " · ".join(rows))
    shot(page, "raccourcis-1440")
    page.keyboard.press("g")
    page.keyboard.press("c")
    page.wait_for_timeout(300)
    check("palette ouverte : G puis lettre ne navigue pas", page.url == f"{APP}/admin")
    page.keyboard.press("Escape")
    pal.wait_for(state="detached", timeout=5000)

    # L'ordre de tabulation et le focus visible.
    page.goto(f"{APP}/admin/sante", wait_until="networkidle")
    page.evaluate("document.activeElement?.blur(); window.scrollTo(0, 0)")
    seen = []
    for _ in range(22):
        page.keyboard.press("Tab")
        seen.append(
            page.evaluate(
                """() => {
                  const e = document.activeElement; if (!e || e === document.body) return null;
                  const cs = getComputedStyle(e), af = getComputedStyle(e, '::after'), svg = e.querySelector(':scope > svg');
                  const ring = (s) => s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2;
                  const visible = ring(cs) || (af.opacity === '1' && ring(af)) || (!!svg && ring(getComputedStyle(svg)));
                  return { name: e.getAttribute('aria-label') || e.textContent.trim().slice(0, 40), inSide: !!e.closest('.adm-side'), visible };
                }"""
            )
        )
        if seen[-1] and not seen[-1]["inSide"] and any(x and x["inSide"] for x in seen):
            break
    inside = [x["name"] for x in seen if x and x["inSide"]]
    want = ["Kairo, administration : vue d’ensemble", "Chercher ou agir", "Vue d’ensemble", "Comptes", "Argent, 1 paiement refusé"]
    tail = ["Tâches du jour", "Interrupteurs", "Base", "Support", "Journal", "Retour à Kairo"]
    ok = inside[:5] == want and inside[5].startswith("IA, ") and inside[6].startswith("Santé, ") and inside[7:13] == tail and inside[13].startswith("Compte : ") and inside[14:] == ["Replier la barre"]
    check("tabulation : la barre dans l’ordre de lecture (marque, recherche, sections et ancres de Santé, retour, compte, repli), puis la page", ok and seen[-1] and not seen[-1]["inSide"], " → ".join(inside))
    blind = [x["name"] for x in seen if x and x["inSide"] and not x["visible"]]
    check("tabulation : le focus se voit sur chaque élément de la barre", not blind, "; ".join(blind))

    # Le menu du compte.
    page.evaluate("document.activeElement?.blur()")
    me = page.locator(".adm-me")
    me.click()
    menu = page.locator(".adm-side-menu")
    menu.wait_for(state="visible", timeout=5000)
    text = menu.inner_text().replace("\n", " · ")
    focus_in = page.evaluate("!!document.activeElement?.closest('.adm-side-menu')")
    check("menu du compte : thème et déconnexion, le focus y entre", "Thème clair" in text and "Se déconnecter" in text and focus_in and me.get_attribute("aria-expanded") == "true" and me.get_attribute("aria-controls") == menu.get_attribute("id") and me.get_attribute("aria-haspopup") is None, text)
    shot(page, "menu-compte-1440")
    page.keyboard.press("Escape")
    page.wait_for_timeout(100)
    check("menu du compte : Échap le ferme et rend le focus au compte", menu.count() == 0 and page.evaluate("document.activeElement?.classList.contains('adm-me')") is True)


# ---------------------------------------------------------------------------------------------
# 4. Le budget d'appels
# ---------------------------------------------------------------------------------------------
def call_checks(page: Page) -> None:
    for key, path, _, _ in SECTIONS:
        status, calls = fresh(page, path)
        report["calls"][f"chargement {key}"] = calls
        check(f"{path} : {len(EXPECTED[key])} appels au chargement, la vue d’ensemble une seule fois, {BUDGET} au plus", status == 200 and calls == EXPECTED[key] and len(calls) <= BUDGET and calls.count("rpc/admin_overview") == 1, ", ".join(calls) or "aucun appel tracé (KAIRO_SIM_TRACE=1 ?)")
    _, card = fresh(page, f"/admin/comptes?compte={OTHER_ID}")
    report["calls"]["chargement fiche en lien direct"] = card
    check("fiche en lien direct : la barre n’ajoute que la vue d’ensemble, une fois (registre 2 + fiche 2 + barre 1)", card == ["rpc/admin_account", "rpc/admin_account_timeline", "rpc/admin_accounts", "rpc/admin_accounts_money", "rpc/admin_overview"], f"{len(card)} appels : " + ", ".join(card))
    # L'ancienne adresse redirige vers la fiche : deux requêtes, la mise en page rendue deux fois.
    _, old = fresh(page, f"/admin/comptes/{OTHER_ID}")
    report["calls"]["chargement ancienne adresse d’une fiche (redirection)"] = old
    check("ancienne adresse d’une fiche : une redirection, la vue d’ensemble une fois par requête, rien d’autre en plus", sorted(old) == sorted(card + ["rpc/admin_overview"]) and page.url.endswith(f"/admin/comptes?compte={OTHER_ID}"), f"{len(old)} appels : " + ", ".join(old))

    # D'une section à l'autre par la barre : la mise en page n'est pas relue.
    fresh(page, "/admin")
    page.evaluate("document.querySelector('.adm-side').__kept = true")
    moved = {}
    for key, path, name, _ in SECTIONS[1:] + SECTIONS[:1]:
        page.wait_for_timeout(200)
        trace(reset=True)
        page.locator(".adm-side-list a.adm-row", has=page.locator(".adm-lab", has_text=re.compile(f"^{name}$"))).click()
        page.wait_for_url(f"{APP}{path}", timeout=15000)
        settle(page)
        moved[key] = admin_calls()
        report["calls"][f"navigation vers {key}"] = moved[key]
    # Ce que la page lit pour elle-même : son chargement entier, moins la lecture de la barre (sauf si la
    # page se sert elle-même de la vue d'ensemble). Rien du tout : la page était encore en mémoire du routeur.
    alone = {k: [c for c in EXPECTED[k] if c != "rpc/admin_overview" or k in OWN_OVERVIEW] for k in moved}
    ok = all(v == alone[k] or not v for k, v in moved.items()) and sum(1 for v in moved.values() if v) >= 5
    ok = ok and all(v.count("rpc/admin_overview") == 0 for k, v in moved.items() if k not in OWN_OVERVIEW)
    check("d’une section à l’autre par la barre : zéro appel de la barre, la page ne lit que ce qui est à elle", ok, " | ".join(f"{k} : {', '.join(v) or 'rien (déjà en mémoire)'}" for k, v in moved.items()))
    check("d’une section à l’autre : la barre reste montée (le même élément, aucun clignotement)", page.evaluate("document.querySelector('.adm-side').__kept === true"))

    # Un geste : la mise en page est relue une fois, pas plus.
    page.goto(f"{APP}/admin/sante", wait_until="networkidle")
    row = page.locator(".hs-switches li").first
    was = row.locator(".health-mark").inner_text()
    for step in ("geste", "geste inverse"):
        opener = row.get_by_role("button").first
        opener.click()
        confirm = row.locator(".hs-confirm-do button").first
        confirm.wait_for(timeout=5000)
        page.wait_for_timeout(200)
        trace(reset=True)
        confirm.click()
        page.wait_for_timeout(300)
        settle(page, 600)
        calls = [p for p in trace() if p.startswith("rpc/")]
        report["calls"][f"après un {step} (interrupteur)"] = calls
        reads = sorted(c for c in calls if c in ("rpc/admin_overview", "rpc/admin_health"))
        check(f"après un {step} : la vue d’ensemble relue une fois (les pastilles suivent), la page une fois", reads == ["rpc/admin_health", "rpc/admin_overview"], ", ".join(calls))
    check("le geste inverse a remis l’interrupteur comme avant", row.locator(".health-mark").inner_text() == was, was)

    # Le retour sur l'onglet : au plus une relecture par minute, jamais sur un minuteur.
    page.goto(f"{APP}/admin/argent", wait_until="networkidle")
    page.evaluate("(() => { const real = Date.now.bind(Date); window.__skew = 0; Date.now = () => real() + window.__skew; })()")
    back = "document.dispatchEvent(new Event('visibilitychange'))"
    page.wait_for_timeout(1500)
    trace(reset=True)
    page.wait_for_timeout(2500)
    idle = admin_calls()
    page.evaluate(back)
    settle(page, 500)
    soon = admin_calls()
    page.evaluate("window.__skew = 61000")
    page.evaluate(back)
    settle(page, 700)
    after = admin_calls()
    page.evaluate(back)
    settle(page, 500)
    again = admin_calls()
    report["calls"]["retour sur l’onglet après une minute"] = after
    check("sans geste ni retour : aucun appel (pas de minuteur, pas de temps réel)", idle == [], ", ".join(idle))
    check("retour sur l’onglet avant une minute : aucun appel", soon == [], ", ".join(soon))
    check("retour sur l’onglet après une minute : la vue d’ensemble relue une fois, avec la page", after.count("rpc/admin_overview") == 1 and len(after) <= BUDGET, ", ".join(after))
    check("retour suivant, aussitôt : aucun appel de plus", again == after, ", ".join(again))


# ---------------------------------------------------------------------------------------------
# 5. Bandeau, fiche à 1280, téléphone
# ---------------------------------------------------------------------------------------------
def banner_checks(ctx, page: Page, w: int) -> None:
    ctx.add_cookies([{"name": "kairo-view-as", "value": f"{OTHER_ID}|{OTHER.replace('@', '%40')}", "url": APP}])
    page.goto(f"{APP}/admin/argent", wait_until="networkidle")
    where = page.evaluate(
        """() => {
          const b = document.querySelector('.adm-viewing'), h = document.querySelector('main h1');
          return b ? { text: b.innerText.replace(/\\s+/g, ' '), inWrap: !!b.closest('.adm-wrap'), inNav: !!b.closest('.adm-side, .adm-bar, .adm-sheet'), above: b.getBoundingClientRect().bottom <= h.getBoundingClientRect().top + 1, left: Math.round(b.getBoundingClientRect().left), wrap: Math.round(document.querySelector('.adm-wrap').getBoundingClientRect().left) } : null;
        }"""
    )
    ok = bool(where) and where["inWrap"] and not where["inNav"] and where["above"] and where["left"] >= where["wrap"] and where["text"].startswith(f"Vue lecture seule ouverte sur {OTHER}")
    check(f"« Vue lecture seule ouverte » : au-dessus du titre, dans la colonne de contenu, jamais dans la barre ({w})", ok and overflow(page) <= 0, json.dumps(where, ensure_ascii=False))
    shot(page, f"lecture-seule-{w}")
    ctx.clear_cookies(name="kairo-view-as")


def panel_checks(page: Page) -> None:
    """1280 : la fiche ouverte à côté du registre, barre dépliée. Le registre passe en compact et reste lisible."""
    for state in ("expanded", "collapsed"):
        page.goto(f"{APP}/admin", wait_until="networkidle")
        page.evaluate(f"localStorage.setItem('kairo.admin.sidebar', '{state}')")
        page.goto(f"{APP}/admin/comptes?compte={OTHER_ID}", wait_until="networkidle")
        page.locator(".acc-actbar").wait_for(timeout=15000)
        page.wait_for_timeout(400)
        m = page.evaluate(
            """() => {
              const panel = document.querySelector('.acc-panel').getBoundingClientRect(), wrap = document.querySelector('.adm-wrap').getBoundingClientRect();
              const table = document.querySelector('.acc table, .acc-table, .acc-list') || document.querySelector('.acc-main');
              const t = table.getBoundingClientRect();
              const scrim = document.querySelector('.acc-scrim');
              const cells = [...document.querySelectorAll('.acc-main a.adm-acc, .acc-main td:first-child, .acc-main .acc-who')].filter((e) => e.getClientRects().length);
              const cut = cells.filter((e) => e.scrollWidth > e.clientWidth + 1).length;
              return { free: Math.round(panel.left - wrap.left), panel: Math.round(panel.width), tableRight: Math.round(t.right), panelLeft: Math.round(panel.left), scrim: !!scrim && getComputedStyle(scrim).display !== 'none', rows: cells.length, cut, emails: [...document.querySelectorAll('.acc-main')].map((e) => (e.innerText.match(/@example\\.org/g) || []).length)[0] };
            }"""
        )
        report["measures"][f"fiche à 1280, barre {'dépliée' if state == 'expanded' else 'en rail'}"] = m
        ok = not m["scrim"] and m["tableRight"] <= m["panelLeft"] + 1 and m["free"] >= 540 and m["emails"] >= 6 and overflow(page) <= 0
        check(f"1280, barre {'dépliée' if state == 'expanded' else 'en rail'} : la fiche à côté du registre, qui garde {m['free']} px et toutes ses lignes, sans voile ni débordement", ok, json.dumps(m))
        shot(page, f"comptes-fiche-1280{'' if state == 'expanded' else '-rail'}")
    page.evaluate("localStorage.setItem('kairo.admin.sidebar', 'expanded')")


def phone_checks(page: Page) -> None:
    page.goto(f"{APP}/admin/sante", wait_until="networkidle")
    chips = page.evaluate(
        """() => { const n = document.querySelector('.adm-chips'); window.scrollTo(0, 600); const r = n.getBoundingClientRect(); return { top: Math.round(r.top), labels: [...n.querySelectorAll('a')].map((a) => a.textContent.trim()), h: [...n.querySelectorAll('a')].map((a) => Math.round(a.getBoundingClientRect().height)), position: getComputedStyle(n).position }; }"""
    )
    check("Santé au téléphone : le sommaire en puces de 44 px, collant en haut", chips["labels"] == ["Tâches du jour", "Interrupteurs", "Base"] and chips["position"] == "sticky" and chips["top"] == 0 and all(h >= 44 for h in chips["h"]), json.dumps(chips, ensure_ascii=False))
    page.locator(".adm-chip", has_text="Interrupteurs").click()
    page.wait_for_timeout(500)
    hidden = page.evaluate("(() => { const h = document.getElementById('hs-switches').getBoundingClientRect(), c = document.querySelector('.adm-chips').getBoundingClientRect(); return { titre: Math.round(h.top), puces: Math.round(c.bottom) }; })()")
    check("Santé au téléphone : une puce mène à son titre, visible sous le sommaire", hidden["titre"] >= hidden["puces"] and hidden["titre"] < 300, json.dumps(hidden))
    shot(page, "sante-puces-390")

    page.goto(f"{APP}/admin", wait_until="networkidle")
    head = page.evaluate(
        """() => { const b = document.querySelector('.adm-head-search').getBoundingClientRect(), h = document.querySelector('main h1').getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), right: b.left > h.right - 1, sameRow: Math.abs((b.top + b.bottom) / 2 - (h.top + h.bottom) / 2) < 12 }; }"""
    )
    check("téléphone : ⌘K à droite du titre, 44 px", head["w"] >= 44 and head["h"] >= 44 and head["right"] and head["sameRow"], json.dumps(head))
    more = page.locator(".adm-bar button")
    check("téléphone : « Plus » résume les pastilles qu’il cache, en mots", (more.get_attribute("aria-label") or "").startswith("Plus, Argent : 1 paiement refusé ; IA : 17 travaux"), more.get_attribute("aria-label") or "")
    more.click()
    sheet = page.locator(".adm-sheet")
    page.wait_for_timeout(350)
    text = sheet.inner_text().replace("\n", " · ")
    ok = sheet.get_attribute("aria-modal") == "true" and sheet.get_attribute("data-open") == "true" and more.get_attribute("aria-expanded") == "true"
    rows = sheet.locator(".adm-sheet-nav a").all_inner_texts()
    rows = [r.replace("\n", " ").strip() for r in rows]
    check("feuille « Plus » : Argent, IA, Journal, puis retour, compte, thème, déconnexion", ok and [r.split(" ")[0] for r in rows] == ["Argent", "IA", "Journal"] and all(t in text for t in ("Retour à Kairo", "Thème clair", "Se déconnecter")), text)
    low = page.evaluate(SMALL_NAV_TARGETS)
    check("feuille « Plus » : cibles de 44 px au moins, sans débordement", not low and overflow(page) <= 0, "; ".join(low))
    shot(page, "plus-390")
    order = []
    for _ in range(8):
        order.append(page.evaluate("!!document.activeElement?.closest('.adm-sheet')"))
        page.keyboard.press("Tab")
    check("feuille « Plus » : le focus y entre et y reste (Tab en boucle)", all(order), str(order))
    page.keyboard.press("Escape")
    page.wait_for_timeout(350)
    check("feuille « Plus » : Échap la ferme et rend le focus à « Plus »", sheet.get_attribute("data-open") == "false" and sheet.get_attribute("aria-modal") is None and page.evaluate("document.activeElement === document.querySelector('.adm-bar button')") is True)
    more.click()
    page.wait_for_timeout(300)
    sheet.locator(".adm-sheet-nav a", has_text="Journal").click()
    page.wait_for_url(f"{APP}/admin/journal", timeout=15000)
    settle(page, 300)
    s = page.evaluate(SHELL)
    check("feuille « Plus » : une entrée ouvre sa page, la feuille se referme, « Plus » reste allumé", sheet.get_attribute("data-open") == "false" and s["more"]["lit"] and s["current"] == [], json.dumps(s["more"], ensure_ascii=False))
    # La section déjà ouverte : le chemin ne change pas, la feuille doit se fermer quand même et rendre le défilement.
    more.click()
    page.wait_for_timeout(300)
    sheet.locator(".adm-sheet-nav a", has_text="Journal").click()
    page.wait_for_timeout(400)
    locked = page.evaluate("document.body.style.overflow")
    check("feuille « Plus » : toucher la section déjà ouverte la referme et rend le défilement", sheet.get_attribute("data-open") == "false" and locked != "hidden" and page.url == f"{APP}/admin/journal", f"data-open={sheet.get_attribute('data-open')} · overflow=« {locked} »")


# ---------------------------------------------------------------------------------------------
# 6. Les autres comptes
# ---------------------------------------------------------------------------------------------
def outsider_checks(browser) -> None:
    ctx = new_ctx(browser, SIZES[1440])
    login(ctx, OTHER)
    page = ctx.new_page()
    paths = [p for _, p, _, _ in SECTIONS] + [f"/admin/comptes/{OTHER_ID}", f"/admin/comptes?compte={OTHER_ID}", "/admin/journal?vue=comptes"]
    for path in paths:
        trace(reset=True)
        resp = page.goto(f"{APP}{path}", wait_until="networkidle")
        page.wait_for_timeout(200)
        calls = [p for p in trace() if p.startswith("rpc/admin_")]
        body = page.locator("body").inner_text()
        shell = page.locator(".adm-side, .adm-bar, .adm-sheet, .apal-open, .adm-badge").count()
        leaked = any(s in body for s in ("Administration", "paiement refusé", "Chercher ou agir", "@example.org"))
        check(f"non-propriétaire : {path.replace(OTHER_ID, '<compte>')} → 404, ni barre ni pastille, rien de lu", bool(resp) and resp.status == 404 and shell == 0 and not leaked and not calls, f"{resp.status if resp else None} · éléments de la barre : {shell} · appels admin : {calls}")
    shot(page, "non-proprietaire-404-1440")
    ctx.close()
    ctx = new_ctx(browser, SIZES[1440])
    page = ctx.new_page()
    for _, path, _, _ in SECTIONS:
        trace(reset=True)
        resp = page.goto(f"{APP}{path}", wait_until="networkidle")
        calls = [p for p in trace() if p.startswith("rpc/admin_")]
        closed = (bool(resp) and resp.status == 404) or "/login" in page.url
        check(f"sans session : {path} fermé, rien de lu", closed and page.locator(".adm-side, .adm-bar").count() == 0 and not calls, f"{resp.status if resp else None} · {page.url.replace(APP, '')}")
    ctx.close()


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        exe = os.environ.get("KAIRO_BENCH_CHROMIUM")
        browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        errs: list[str] = []
        label = [""]
        pages: dict[int, Page] = {}
        ctxs = {}
        for w, size in SIZES.items():
            ctx = new_ctx(browser, size) if w != 390 else browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=True, bypass_csp=True)
            ctx.route("**/_vercel/**", lambda route: route.fulfill(status=204, body=""))
            ctx.add_init_script(INIT)
            login(ctx, OWNER)
            page = ctx.new_page()
            watch(page, errs, label)
            ctxs[w], pages[w] = ctx, page
            section_checks(page, w, errs, label)
        wide = pages[1440]
        mod = "Meta" if "Mac" in wide.evaluate("navigator.platform") else "Control"
        label[0] = "pastilles"
        badge_checks(wide)
        label[0] = "repli"
        collapse_checks(wide, mod)
        label[0] = "clavier"
        keyboard_checks(wide, mod)
        label[0] = "appels"
        call_checks(wide)
        label[0] = "bandeau"
        banner_checks(ctxs[1440], wide, 1440)
        banner_checks(ctxs[390], pages[390], 390)
        label[0] = "fiche-1280"
        panel_checks(pages[1280])
        label[0] = "telephone"
        phone_checks(pages[390])
        check("aucune erreur console sur tout le parcours du propriétaire", not errs, "; ".join(errs)[:600])
        outsider_checks(browser)
        browser.close()
    (OUT / "shell-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    failed = [c for c in report["checks"] if not c["ok"]]
    print(f"\n{len(report['checks']) - len(failed)}/{len(report['checks'])} vérifications de la barre passées")
    for key, calls in report["calls"].items():
        print(f"appels, {key} : {len(calls)} — {', '.join(calls) or 'aucun'}")
    for key, m in report["measures"].items():
        print(f"mesure, {key} : {json.dumps(m, ensure_ascii=False)}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
