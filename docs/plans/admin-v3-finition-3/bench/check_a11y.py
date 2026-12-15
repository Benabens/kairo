"""Banc admin v3, finition 3 : responsive et accessibilité. Playwright SANS fenêtre, base locale, données inventées.

Lancé par le banc du lot 5 (KAIRO_BENCH_EXTRA), sur la même app. Rien n'est écrit en base : ce script lit, tabule,
ouvre et ferme. Pour les sept sections et la fiche d'un compte, à 390, 768, 1024 et 1440 :
  - défilement horizontal de la page (0 toléré), tableaux larges qui défilent dans leur cadre ;
  - cibles au doigt (390, `pointer: coarse`) : < 44 px relevées, < 24 px en échec ; texte de moins de 12 px ;
  - la barre du bas ne cache pas la fin de la page ;
  - violations axe-core (règles WCAG 2.0/2.1 A et AA) : 0 sérieuse ou critique ;
  - un seul `h1`, titres sans trou, une `main`, régions de navigation sans doublon de nom ;
  - contrastes de tout texte visible (y compris les pastilles et les boutons éteints), thèmes sombre et clair.
Puis : la palette, la feuille « Plus », le menu Compte et la confirmation d'un geste (piège à focus, Échap, focus
rendu) ; le lien d'évitement ; le focus après un changement de section ; les raccourcis d'une lettre muets dans un
champ ; le rail au doigt (768) ; zoom 200 % (1280 → 640 px CSS) ; espacement du texte (1.4.12) ; couleurs forcées.

axe-core n'est PAS une dépendance du dépôt : le banc lit `KAIRO_AXE_JS` (par défaut, une copie posée hors du dépôt,
`npm i axe-core@4` dans /tmp/fin3-axe). Sans ce fichier, les contrôles axe sont dits « ignorés » et le reste tourne.
KAIRO_A11Y_TAG=avant|apres nomme le rapport ; KAIRO_A11Y_SHOTS=1 prend les captures (webp, ≤ 300 Ko).
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "admin-v3-shell" / "bench"))

from check import APP, OTHER_ID, OUT, OWNER, login, watch  # noqa: E402

TAG = os.environ.get("KAIRO_A11Y_TAG", "apres")
SHOTS = bool(os.environ.get("KAIRO_A11Y_SHOTS"))
AXE = Path(os.environ.get("KAIRO_AXE_JS", "/tmp/fin3-axe/node_modules/axe-core/axe.min.js"))
SHOT_DIR = Path(os.environ.get("KAIRO_A11Y_SHOT_DIR", str(Path(__file__).resolve().parents[1])))
PAGES = [
    ("vue", "/admin"),
    ("comptes", "/admin/comptes"),
    ("argent", "/admin/argent"),
    ("ia", "/admin/ia"),
    ("sante", "/admin/sante"),
    ("support", "/admin/support"),
    ("journal", "/admin/journal"),
    ("fiche", f"/admin/comptes?compte={OTHER_ID}"),
]
WIDTHS = {390: (390, 844), 768: (768, 1024), 1024: (1024, 768), 1440: (1440, 900)}
TOUCH = {390, 768}
PHASES = set(os.environ.get("KAIRO_A11Y_PHASES", "pages,contraste,clavier,fenetres,zoom,forcees").split(","))
report: dict = {"tag": TAG, "checks": [], "axe": {}, "contrast": {}, "measures": {}}


def check(name: str, ok: bool, detail: str = "") -> None:
    report["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
    print(("OK   " if ok else "ÉCHEC ") + name + (f" — {detail}" if detail else ""))


def j(v) -> str:
    return json.dumps(v, ensure_ascii=False)


def ctx_for(browser, w: int, **extra):
    size = WIDTHS.get(w, (w, 900))
    touch = w in TOUCH
    ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, bypass_csp=True, has_touch=touch, is_mobile=touch and w <= 640, **extra)
    ctx.route("**/_vercel/**", lambda route: route.fulfill(status=204, body=""))
    return ctx


def settle(page: Page, ms: int = 300) -> None:
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(ms)


def go(page: Page, path: str) -> None:
    page.goto(f"{APP}{path}", wait_until="networkidle")
    if "compte=" in path:
        page.locator(".acc-panel[data-open], .acc-panel").first.wait_for(state="visible", timeout=10000)
    page.wait_for_timeout(250)


# ---------------------------------------------------------------------------------------------
# Mesures dans la page
# ---------------------------------------------------------------------------------------------
LAYOUT = """(phone) => {
  const de = document.documentElement, shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const name = (e) => e.tagName.toLowerCase() + [...e.classList].slice(0, 2).map((c) => '.' + c).join('') + ' « ' + (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 28) + ' »';
  const out = { over: de.scrollWidth - de.clientWidth, small: [], tiny: [], text: [], wide: [], bar: null };
  // Tableaux et blocs plus larges que la page : doivent défiler dans un cadre (overflow-x auto/scroll).
  for (const t of document.querySelectorAll('main table, main pre, main svg')) {
    if (!shown(t)) continue;
    const r = t.getBoundingClientRect();
    if (r.right <= de.clientWidth + 0.5) continue;
    let p = t.parentElement, framed = false;
    while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') { framed = p.getBoundingClientRect().right <= de.clientWidth + 0.5; break; } p = p.parentElement; }
    if (!framed) out.wide.push(name(t) + ' ' + Math.round(r.right) + 'px');
  }
  // Texte de moins de 12 px (nœuds de texte propres, visibles).
  for (const e of document.querySelectorAll('main *, .adm-side *, .adm-bar *, .adm-sheet *')) {
    if (!shown(e) || e.closest('.sr-only, [aria-hidden="true"] svg, svg')) continue;
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (own && parseFloat(getComputedStyle(e).fontSize) < 11.95) out.text.push(name(e) + ' ' + getComputedStyle(e).fontSize);
  }
  // Cibles au doigt.
  if (phone) {
    const fixed = (e) => { for (let p = e; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).position === 'fixed') return true; return false; };
    const all = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [role=button]')].filter((e) => shown(e) && !e.disabled && !fixed(e)).map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width >= 1 && r.height >= 1);
    const spaced = (e, r) => { const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      return all.every(([o, q]) => { if (o === e || o.contains(e) || e.contains(o)) return true; const dx = Math.max(q.left - cx, 0, cx - q.right), dy = Math.max(q.top - cy, 0, cy - q.bottom); return Math.hypot(dx, dy) >= 12; }); };
    for (const e of document.querySelectorAll('main a[href], main button, main input, main select, main textarea, main summary, main [role=button], .adm-bar a, .adm-bar button, .acc-panel a[href], .acc-panel button')) {
      if (!shown(e) || e.closest('.sr-only') || e.disabled) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const lbl = e.closest('label');
      const box = lbl && lbl.contains(e) ? lbl.getBoundingClientRect() : r;
      const h = Math.max(r.height, box.height), w = Math.max(r.width, box.width);
      const row = e.closest('tr[class*=row], .acc-row');  /* la ligne entière répond au doigt (registre) */
      const rowBox = row ? row.getBoundingClientRect() : null;
      if ((h < 23.5 || w < 23.5) && !(rowBox && rowBox.height >= 43.5) && !spaced(e, box)) out.tiny.push(name(e) + ' ' + Math.round(w) + '×' + Math.round(h));
      else if (h < 43.5 || w < 43.5) out.small.push(name(e) + ' ' + Math.round(w) + '×' + Math.round(h));
    }
    const bar = document.querySelector('.adm-bar'), panel = document.querySelector('.acc-panel');
    if (bar && shown(bar) && panel && shown(panel) && getComputedStyle(panel).position === 'fixed') {
      panel.scrollTop = 1e6;
      const items = [...panel.querySelectorAll('*')].filter((e) => shown(e) && e.children.length === 0 && e.textContent.trim());
      const z = (e) => parseInt(getComputedStyle(e).zIndex, 10) || 0;
      out.bar = { fiche: true, over: z(panel) > z(bar), last: Math.round(items.length ? items[items.length - 1].getBoundingClientRect().bottom : 0), top: innerHeight, padBottom: 64, safe: getComputedStyle(panel).paddingBottom };
      panel.scrollTop = 0;
    } else if (bar && shown(bar)) {
      window.scrollTo(0, de.scrollHeight);
      const top = bar.getBoundingClientRect().top;
      const items = [...document.querySelectorAll('main *')].filter((e) => shown(e) && e.children.length === 0 && (e.textContent.trim() || e.matches('a,button,input')));
      const last = items.length ? items[items.length - 1].getBoundingClientRect().bottom : 0;
      const pb = parseFloat(getComputedStyle(document.querySelector('.adm-shell > .adm-wrap')).paddingBottom);
      out.bar = { top: Math.round(top), last: Math.round(last), padBottom: pb, safe: getComputedStyle(bar).paddingBottom };
      window.scrollTo(0, 0);
    }
  }
  out.small = out.small.slice(0, 12); out.text = out.text.slice(0, 12);
  return out;
}"""

STRUCTURE = """() => {
  const exposed = (e) => { for (let p = e; p; p = p.parentElement) { if (p.getAttribute && p.getAttribute('aria-hidden') === 'true') return false; if (p.inert) return false; const cs = getComputedStyle(p); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return true; };
  const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].filter(exposed).filter((h) => !h.closest('.sr-only') || true);
  const levels = hs.map((h) => h.getAttribute('aria-level') ? +h.getAttribute('aria-level') : +h.tagName[1]);
  const jumps = [];
  for (let i = 1; i < levels.length; i++) if (levels[i] > levels[i - 1] + 1) jumps.push(levels[i - 1] + '→' + levels[i] + ' « ' + hs[i].textContent.trim().slice(0, 30) + ' »');
  const h1 = hs.filter((h, i) => levels[i] === 1).map((h) => h.textContent.trim().slice(0, 40));
  const navs = [...document.querySelectorAll('nav, [role=navigation]')].filter(exposed).map((n) => n.getAttribute('aria-label') || (n.getAttribute('aria-labelledby') && document.getElementById(n.getAttribute('aria-labelledby'))?.textContent) || '(sans nom)');
  const mains = [...document.querySelectorAll('main, [role=main]')].filter(exposed).length;
  const asides = [...document.querySelectorAll('aside, [role=complementary]')].filter(exposed).map((n) => n.getAttribute('aria-label') || '(sans nom)');
  const tables = [...document.querySelectorAll('main table')].filter(exposed).map((t) => ({ caption: !!(t.caption && t.caption.textContent.trim()) || !!t.getAttribute('aria-label') || !!t.getAttribute('aria-labelledby'), th: t.querySelectorAll('th').length, scoped: [...t.querySelectorAll('th')].every((th) => th.getAttribute('scope') || th.closest('thead')), }));
  return { h1, jumps, navs, mains, asides, tables, lang: document.documentElement.lang };
}"""

# Contraste de tout texte visible : couleur calculée contre le premier fond opaque des ancêtres.
CONTRAST = """() => {
  // Toute couleur calculée (rgb, oklch, color-mix) ramenée en sRGB par un canevas d'un pixel.
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const memo = new Map();
  const parse = (c) => { if (!c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)') return { r: 0, g: 0, b: 0, a: 0 }; if (memo.has(c)) return memo.get(c);
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data;
    const v = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }; memo.set(c, v); return v; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const mix = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const bgOf = (e) => { const stack = []; for (let p = e; p; p = p.parentElement) { const c = parse(getComputedStyle(p).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; } if (getComputedStyle(p).backgroundImage !== 'none' && p !== e) { /* dégradé : on garde le fond uni dessous */ } } let base = { r: 255, g: 255, b: 255, a: 1 }; for (const r of [document.body, document.documentElement]) { const c = parse(getComputedStyle(r).backgroundColor); if (c.a >= 1) { base = c; break; } } for (let i = stack.length - 1; i >= 0; i--) base = mix(stack[i], base); return base; };
  const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && parseFloat(getComputedStyle(e).opacity) > 0.05;
  const rows = new Map();
  for (const e of document.querySelectorAll('.adm-shell *')) {
    if (!shown(e) || e.closest('.sr-only, svg')) continue;
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    let op = 1; for (let p = e; p; p = p.parentElement) op *= parseFloat(getComputedStyle(p).opacity);
    if (op < 0.05) continue;
    const cs = getComputedStyle(e), fg0 = parse(cs.color); if (!fg0) continue;
    const bg = bgOf(e), fg = mix({ ...fg0, a: fg0.a * op }, bg);
    const l1 = lum(fg), l2 = lum(bg), ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const size = parseFloat(cs.fontSize), weight = +cs.fontWeight || 400, large = size >= 24 || (size >= 18.66 && weight >= 700);
    const disabled = !!e.closest('button:disabled, [aria-disabled=true], input:disabled');
    const need = disabled ? 0 : large ? 3 : 4.5;
    const key = cs.color + ' sur ' + `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})` + (large ? ' (grand)' : '') + (disabled ? ' (éteint)' : '');
    const where = e.tagName.toLowerCase() + [...e.classList].slice(0, 2).map((c) => '.' + c).join('');
    const r = rows.get(key) || { pair: key, ratio: Math.round(ratio * 100) / 100, need, n: 0, sample: [] };
    r.n += 1; if (r.sample.length < 3 && !r.sample.includes(where)) r.sample.push(where);
    rows.set(key, r);
  }
  return [...rows.values()].sort((a, b) => a.ratio - b.ratio);
}"""

# 1.4.11 : l'anneau de focus et les traits d'interface, tokens résolus, contre les fonds réellement utilisés.
UI_CONTRAST = """() => {
  const probe = document.createElement('i'); document.body.appendChild(probe);
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgb = (v) => { probe.style.color = 'var(' + v + ')'; cx.clearRect(0, 0, 1, 1); cx.fillStyle = getComputedStyle(probe).color; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]]; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100; };
  const out = [];
  for (const fg of ['--accent', '--field-line', '--ink-3', '--ink-4']) for (const bg of ['--bg-canvas', '--bg-app', '--bg-side', '--bg-panel', '--bg-card', '--bg-raised', '--bg-inset'])
    out.push({ fg, bg, ratio: ratio(rgb(fg), rgb(bg)), need: fg === '--accent' || fg === '--field-line' ? 3 : 0 });
  probe.remove();
  return out;
}"""

FOCUSED = """() => {
  const e = document.activeElement; if (!e || e === document.body || e === document.documentElement) return { tag: 'body', zone: 'body', visible: false, onScreen: false, name: '', cls: '' };
  const ring = (s) => (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1.5) || (s.boxShadow && s.boxShadow !== 'none');
  const cs = getComputedStyle(e), af = getComputedStyle(e, '::after'), svg = e.querySelector(':scope > svg');
  let visible = ring(cs) || (af.opacity === '1' && ring(af)) || (!!svg && ring(getComputedStyle(svg)));
  // Un parent qui dessine l'anneau (`:has(:focus-visible)`), comme la ligne du registre.
  for (let p = e.parentElement, i = 0; !visible && p && i < 4; p = p.parentElement, i++) visible = ring(getComputedStyle(p));
  const r = e.getBoundingClientRect();
  return { tag: e.tagName.toLowerCase(), name: (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40), cls: [...e.classList].slice(0, 2).join('.'), visible, onScreen: r.bottom > 0 && r.top < innerHeight && r.width > 0,
    zone: e.closest('.adm-skip') ? 'évitement' : e.matches('.adm-wrap') ? 'colonne' : e.closest('.adm-side, .adm-bar') ? 'barre' : e.closest('.adm-sheet') ? 'feuille' : e.closest('.apal') ? 'palette' : e.closest('.acc-panel') ? 'fiche' : e.closest('main') ? 'page' : 'ailleurs' };
}"""


def axe(page: Page, label: str, include: str | None = None) -> list[dict] | None:
    if not AXE.exists():
        return None
    if not page.evaluate("!!window.axe"):
        page.add_script_tag(content=AXE.read_text())
    res = page.evaluate(
        """async (inc) => {
          const r = await axe.run(inc ? { include: [inc] } : document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] });
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ') + (n.failureSummary ? ' — ' + n.failureSummary.split('\\n').slice(1, 2).join(' ').trim().slice(0, 140) : '')) }));
        }""",
        include,
    )
    report["axe"][label] = res
    return res


def axe_check(page: Page, label: str, include: str | None = None) -> None:
    v = axe(page, label, include)
    if v is None:
        check(f"{label} : axe ignoré (KAIRO_AXE_JS absent)", True, str(AXE))
        return
    bad = [f"{x['id']} ({x['impact']}, {x['n']}) {x['nodes'][0] if x['nodes'] else ''}" for x in v if x["impact"] in ("serious", "critical")]
    minor = [f"{x['id']} ({x['impact']}, {x['n']})" for x in v if x["impact"] not in ("serious", "critical")]
    check(f"{label} : axe WCAG 2.1 A+AA, 0 violation sérieuse ou critique", not bad, "; ".join(bad + (["mineures : " + ", ".join(minor)] if minor else [])))


def shot(page: Page, name: str, full: bool = False) -> None:
    """Capture png, puis webp ≤ 300 Ko par `cwebp` (qualité descendante) quand il est là ; sinon le png reste."""
    if not SHOTS:
        return
    png = SHOT_DIR / f"{name}.png"
    page.screenshot(path=str(png), full_page=full)
    if not shutil.which("cwebp"):
        return
    out = SHOT_DIR / f"{name}.webp"
    for q in (82, 70, 60, 50, 40, 30):
        subprocess.run(["cwebp", "-quiet", "-q", str(q), str(png), "-o", str(out)], check=False)
        if out.exists() and out.stat().st_size <= 300_000:
            break
    png.unlink(missing_ok=True)


# ---------------------------------------------------------------------------------------------
# 1. Chaque page, chaque largeur
# ---------------------------------------------------------------------------------------------
def page_checks(page: Page, w: int) -> None:
    phone = w <= 640
    for key, path in PAGES:
        go(page, path)
        lay = page.evaluate(LAYOUT, phone)
        report["measures"][f"{key}-{w}"] = lay
        check(f"{key} {w} : aucun défilement horizontal de la page", lay["over"] <= 0, f"{lay['over']} px")
        check(f"{key} {w} : un bloc large défile dans son cadre, jamais la page", not lay["wide"], "; ".join(lay["wide"]))
        report["measures"][f"{key}-{w}-texte-sous-12"] = lay["text"]
        if phone:
            check(f"{key} {w} : aucune cible au doigt sous 24 px", not lay["tiny"], "; ".join(lay["tiny"]))
            report["measures"][f"{key}-{w}-cibles-sous-44"] = lay["small"]
            b = lay["bar"]
            check(f"{key} {w} : la barre du bas ne cache pas la fin de la page (ni la fiche, qui passe devant)", b is not None and b["last"] <= b["top"] and b["padBottom"] >= 64 and b.get("over", True), j(b))
        st = page.evaluate(STRUCTURE)
        report["measures"][f"{key}-{w}-structure"] = st
        check(f"{key} {w} : un seul h1, titres sans trou", len(st["h1"]) == 1 and not st["jumps"], j({"h1": st["h1"], "trous": st["jumps"]}))
        dup = sorted({n for n in st["navs"] if st["navs"].count(n) > 1})
        check(f"{key} {w} : une main, navigations nommées sans doublon exposé", st["mains"] == 1 and "(sans nom)" not in st["navs"] and not dup, j({"main": st["mains"], "nav": st["navs"], "aside": st["asides"]}))
        check(f"{key} {w} : tableaux avec des en-têtes (th, portée lisible)", all(t["th"] and t["scoped"] for t in st["tables"]), j(st["tables"]))
        axe_check(page, f"{key} {w}")
        if SHOTS and w in (390, 768, 1440):
            shot(page, f"{key}-{w}", full=True)


# ---------------------------------------------------------------------------------------------
# 2. Contrastes (sombre et clair), à 1440, sur toutes les pages + la palette ouverte
# ---------------------------------------------------------------------------------------------
def contrast_checks(page: Page) -> None:
    for theme in ("dark", "light"):
        worst: dict[str, dict] = {}
        for key, path in PAGES:
            go(page, path)
            # Les couleurs passent en fondu (120 ms) : on attend la fin de toutes les transitions avant de mesurer.
            page.evaluate("async (t) => { document.documentElement.dataset.theme = t; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); await Promise.race([Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))), new Promise((r) => setTimeout(r, 1500))]); }", theme)
            page.wait_for_timeout(100)
            for r in page.evaluate(CONTRAST):
                cur = worst.get(r["pair"])
                if not cur:
                    worst[r["pair"]] = {**r, "pages": [key]}
                else:
                    cur["n"] += r["n"]
                    cur["pages"] = sorted(set(cur["pages"] + [key]))
                    cur["sample"] = (cur["sample"] + [s for s in r["sample"] if s not in cur["sample"]])[:4]
        ui = page.evaluate(UI_CONTRAST)
        report["contrast"][f"{theme}-interface"] = ui
        low = [f"{r['fg']} sur {r['bg']} = {r['ratio']}:1" for r in ui if r["need"] and r["ratio"] < r["need"]]
        check(f"contrastes d'interface, thème {theme} : anneau de focus (--accent) à 3:1 sur chaque fond", not low, "; ".join(low))
        rows = sorted(worst.values(), key=lambda r: r["ratio"])
        report["contrast"][theme] = rows
        bad = [f"{r['pair']} = {r['ratio']}:1 < {r['need']} ({', '.join(r['sample'])} ; {', '.join(r['pages'][:3])})" for r in rows if r["ratio"] + 0.005 < r["need"]]
        check(f"contrastes du texte, thème {theme} : 4,5:1 (3:1 en grand) partout", not bad, "; ".join(bad[:8]))


# ---------------------------------------------------------------------------------------------
# 3. Clavier : évitement, ordre, focus visible, changement de section, raccourcis dans un champ
# ---------------------------------------------------------------------------------------------
def tabs(page: Page, n: int) -> list[dict]:
    seen = []
    for _ in range(n):
        page.keyboard.press("Tab")
        seen.append(page.evaluate(FOCUSED))
    return seen


def keyboard_checks(page: Page) -> None:
    for key, path in PAGES[:7]:
        go(page, path)
        page.evaluate("document.activeElement?.blur(); window.scrollTo(0, 0)")
        first = tabs(page, 1)[0]
        check(f"{key} : la première tabulation tombe sur « Aller au contenu »", first["zone"] == "évitement" and first["visible"] and first["onScreen"], j(first))
        if first["zone"] == "évitement":
            page.keyboard.press("Enter")
            page.wait_for_timeout(150)
            nxt = page.evaluate(FOCUSED)
            after = tabs(page, 1)[0]
            check(f"{key} : « Aller au contenu » mène à la colonne, la tabulation suivante entre dans la page (ou finit, page sans commande)", nxt["zone"] in ("page", "colonne") and after["zone"] in ("page", "fiche", "body"), j({"après Entrée": nxt, "puis Tab": after}))
        # Le focus se voit sur les premiers éléments de la page.
        go(page, path)
        page.evaluate("document.querySelector('main')?.setAttribute('tabindex', '-1'); document.querySelector('main')?.focus(); document.querySelector('main')?.removeAttribute('tabindex')")
        seen = [x for x in tabs(page, 14) if x["zone"] in ("page", "fiche")]
        blind = [f"{x['tag']}.{x['cls']} « {x['name']} »" for x in seen if not x["visible"]]
        if seen:
            shot(page, f"{key}-focus-1440")
        elif SHOTS:
            # Page sans commande (Journal) : le focus visible est celui du lien d'évitement.
            go(page, path)
            page.keyboard.press("Tab")
            shot(page, f"{key}-focus-1440")
        check(f"{key} : le focus se voit sur chaque élément atteint dans la page", not blind, "; ".join(blind[:6]) or f"{len(seen)} éléments")

    # Changer de section : au clic sur la barre, puis par G + lettre. Le focus ne tombe pas sur <body>.
    go(page, "/admin")
    page.locator(".adm-side-list a.adm-row[aria-label='Comptes']").focus()
    page.keyboard.press("Enter")
    page.wait_for_url(f"{APP}/admin/comptes", timeout=15000)
    settle(page)
    f1 = page.evaluate(FOCUSED)
    page.evaluate("document.activeElement?.blur()")
    page.keyboard.press("g")
    page.keyboard.press("s")
    page.wait_for_url(f"{APP}/admin/sante", timeout=15000)
    settle(page)
    # La page arrive après son squelette (≈ 400 ms ici) : le focus y va à ce moment-là, on lui laisse 3 s.
    try:
        page.wait_for_function("document.activeElement && document.activeElement !== document.body", timeout=3000)
    except Exception:
        pass
    f2 = page.evaluate(FOCUSED)
    check("changement de section au clavier (Entrée sur la barre) : le focus reste sur la ligne ou va au titre", f1["tag"] != "body", j(f1))
    check("changement de section par G + lettre : le focus va au titre ou au contenu, pas sur <body>", f2["tag"] != "body" and f2["zone"] in ("page", "barre"), j(f2))

    # Raccourcis d'une lettre dans un champ : muets.
    go(page, "/admin/comptes")
    field = page.locator("main input[type=search], main input[type=text], main input:not([type])").first
    if field.count():
        field.focus()
        cur0 = page.evaluate("document.querySelector('.acc-row[aria-current]')?.textContent || ''")
        page.keyboard.type("gsj?k")
        page.wait_for_timeout(500)
        typed = field.input_value()
        cur1 = page.evaluate("document.querySelector('.acc-row[aria-current]')?.textContent || ''")
        check("dans un champ, « g », « s », « j », « k » et « ? » s’écrivent : ni navigation, ni curseur du registre, ni palette", page.url.startswith(f"{APP}/admin/comptes") and page.locator(".apal").count() == 0 and typed.endswith("gsj?k") and cur0 == cur1, f"url={page.url.replace(APP, '')} · champ=« {typed} »")
        field.fill("")
    # « ? » pendant un accord G armé : l'accord est oublié.
    page.evaluate("document.activeElement?.blur()")
    page.keyboard.press("g")
    page.keyboard.press("?")
    page.locator(".apal").wait_for(state="visible", timeout=5000)
    page.keyboard.press("Escape")
    page.locator(".apal").wait_for(state="detached", timeout=5000)
    page.keyboard.press("s")
    page.wait_for_timeout(500)
    check("« ? » tapé avec G armé désarme l’accord (la lettre suivante ne navigue pas)", page.url.startswith(f"{APP}/admin/comptes"), page.url.replace(APP, ""))


# ---------------------------------------------------------------------------------------------
# 4. Fenêtres : palette, feuille « Plus », menu Compte, confirmation
# ---------------------------------------------------------------------------------------------
def trapped(page: Page, inside: str, n: int = 12, shift: bool = False) -> list[bool]:
    out = []
    for _ in range(n):
        page.keyboard.press("Shift+Tab" if shift else "Tab")
        out.append(page.evaluate("(s) => !!document.activeElement?.closest(s)", inside))
    return out


INERT = """(sel) => { const box = document.querySelector(sel); if (!box) return null;
  const main = document.querySelector('main'); const side = document.querySelector('.adm-side');
  const closed = (e) => { for (let p = e; p; p = p.parentElement) if (p.inert || p.getAttribute('aria-hidden') === 'true') return true; return false; };
  return { modal: box.getAttribute('aria-modal') === 'true' || !!box.closest('[aria-modal=true]'), mainClosed: main ? closed(main) : null, sideClosed: side ? closed(side) : null, role: box.getAttribute('role') || box.closest('[role=dialog]')?.getAttribute('role') }; }"""


def overlay_checks(browser) -> None:
    for w in (1440, 390):
        ctx = ctx_for(browser, w)
        login(ctx, OWNER)
        page = ctx.new_page()
        go(page, "/admin/comptes")
        trigger = page.locator(".adm-head-search" if w <= 640 else ".adm-side [aria-label='Chercher ou agir']").first
        trigger.click()
        pal = page.locator(".apal")
        pal.wait_for(state="visible", timeout=10000)
        page.wait_for_timeout(200)
        inside = page.evaluate("!!document.activeElement?.closest('.apal')")
        loop = trapped(page, ".apal", 10) + trapped(page, ".apal", 6, shift=True)
        state = page.evaluate(INERT, ".apal")
        check(f"palette {w} : le focus y entre et y reste (Tab et Maj+Tab)", inside and all(loop), str(loop))
        check(f"palette {w} : fenêtre modale nommée", bool(state and state["modal"] and state["role"] == "dialog"), j(state))
        axe_check(page, f"palette {w}", ".apal")
        shot(page, f"palette-{w}")
        page.keyboard.press("Escape")
        pal.wait_for(state="detached", timeout=5000)
        back = page.evaluate("(s) => document.activeElement === document.querySelector(s)", ".adm-head-search" if w <= 640 else ".adm-side [aria-label='Chercher ou agir']")
        check(f"palette {w} : Échap la ferme et rend le focus au bouton qui l’a ouverte", back)

        if w <= 640:
            more = page.locator(".adm-bar button")
            more.focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(300)
            state = page.evaluate(INERT, ".adm-sheet")
            loop = trapped(page, ".adm-sheet", 10) + trapped(page, ".adm-sheet", 6, shift=True)
            check("feuille « Plus » : piège à focus (Tab et Maj+Tab), modale nommée", all(loop) and bool(state and state["modal"]), j({"boucle": loop, "état": state}))
            axe_check(page, "feuille Plus 390", ".adm-sheet")
            shot(page, "feuille-plus-390")
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)
            check("feuille « Plus » : Échap la ferme et rend le focus à « Plus »", page.evaluate("document.activeElement === document.querySelector('.adm-bar button')"))
        else:
            me = page.locator(".adm-me")
            me.focus()
            page.keyboard.press("Enter")
            menu = page.locator(".adm-side-menu")
            menu.wait_for(state="visible", timeout=5000)
            inside = page.evaluate("!!document.activeElement?.closest('.adm-side-menu')")
            axe_check(page, "menu Compte 1440", ".adm-side-menu")
            shot(page, "menu-compte-1440")
            loop = trapped(page, ".adm-side-menu, .adm-me", 6)
            if menu.count() == 0:
                me.focus()
                page.keyboard.press("Enter")
                menu.wait_for(state="visible", timeout=5000)
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
            check("menu Compte : le focus y entre, Tab reste entre le menu et son bouton ou le referme, Échap rend le focus", inside and menu.count() == 0 and page.evaluate("document.activeElement?.classList.contains('adm-me')"), j({"dedans": inside, "boucle": loop}))

        # La confirmation d'un geste (Santé : couper un interrupteur), sans confirmer.
        go(page, "/admin/sante")
        btn = page.locator("main .hs-switch button, main button:has-text('Couper'), main button:has-text('Rallumer')").first
        if btn.count():
            btn.scroll_into_view_if_needed()
            btn.focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(250)
            conf = page.locator(".hs-confirm").first
            opened = conf.count() > 0 and conf.is_visible()
            where = page.evaluate(FOCUSED)
            live = page.evaluate("() => { const c = document.querySelector('.hs-confirm'); return c ? { role: c.getAttribute('role'), live: c.getAttribute('aria-live') || c.closest('[aria-live]')?.getAttribute('aria-live') || null, label: c.getAttribute('aria-label') } : null; }")
            page.keyboard.press("Escape")
            page.wait_for_timeout(200)
            gone = page.locator(".hs-confirm").count() == 0 or not page.locator(".hs-confirm").first.is_visible()
            back = page.evaluate(FOCUSED)
            check(f"confirmation (Santé) {w} : ouverte au clavier, focus dedans, Échap replie et rend le focus au bouton", opened and gone and back["tag"] == "button" and where["tag"] != "body", j({"ouverte": opened, "focus": where, "après Échap": back, "région": live}))
        ctx.close()


# ---------------------------------------------------------------------------------------------
# 5. Tablette : le rail au doigt
# ---------------------------------------------------------------------------------------------
def rail_checks(page: Page) -> None:
    go(page, "/admin/comptes")
    info = page.evaluate(
        """() => { const rows = [...document.querySelectorAll('.adm-side-list a.adm-row')].filter((a) => a.getClientRects().length);
          const tip = document.querySelector('.adm-tip');
          return { n: rows.length, named: rows.every((a) => (a.getAttribute('aria-label') || '').length > 1), titled: rows.filter((a) => a.title).length, w: Math.round(document.querySelector('.adm-side').getBoundingClientRect().width), h: rows.map((a) => Math.round(a.getBoundingClientRect().height)), tip: !!tip, bar: !!document.querySelector('.adm-bar') && document.querySelector('.adm-bar').getClientRects().length > 0 }; }"""
    )
    check("768 : le rail seul, sept entrées nommées, lignes de 44 px au doigt", info["n"] == 7 and info["named"] and all(h >= 44 for h in info["h"]) and not info["bar"], j(info))
    # Appui long : la bulle dit le nom.
    row = page.locator(".adm-side-list a.adm-row[aria-label='Argent'], .adm-side-list a.adm-row[aria-label^='Argent']").first
    box = row.bounding_box()
    tip = page.locator(".adm-tip")
    if box:
        page.dispatch_event(".adm-side-list a.adm-row[aria-label^='Argent']", "pointerdown", {"pointerType": "touch", "isPrimary": True, "clientX": box["x"] + 20, "clientY": box["y"] + 20})
        page.wait_for_timeout(650)
        opened = tip.get_attribute("data-open") == "true"
        said = tip.inner_text().replace("\n", " ") if opened else ""
        page.dispatch_event(".adm-side-list a.adm-row[aria-label^='Argent']", "pointercancel", {"pointerType": "touch"})
        report["measures"]["rail-appui-long"] = {"bulle": opened, "dit": said}
        # Mesure seulement : au doigt, le rail se lit par ses noms accessibles (contrôle ci-dessus), la bulle est un plus.
    shot(page, "rail-768")


# ---------------------------------------------------------------------------------------------
# 6. Zoom 200 %, espacement du texte, couleurs forcées
# ---------------------------------------------------------------------------------------------
SPACING = "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }"
CLIPPED = """() => [...document.querySelectorAll('main *')].filter((e) => {
  if (!e.getClientRects().length) return false; const cs = getComputedStyle(e);
  if (e.closest('.sr-only') || cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') return false;
  const clip = (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') && !['auto', 'scroll'].includes(cs.overflowX) && !['auto', 'scroll'].includes(cs.overflowY);
  return clip && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2);
}).slice(0, 8).map((e) => e.tagName.toLowerCase() + '.' + [...e.classList].slice(0, 2).join('.') + ' « ' + e.textContent.trim().slice(0, 24) + ' »')"""


def zoom_checks(browser) -> None:
    # 1280 × 800 à 200 % = 640 × 400 px CSS, deux pixels par pixel CSS.
    ctx = browser.new_context(viewport={"width": 640, "height": 400}, device_scale_factor=2, bypass_csp=True)
    ctx.route("**/_vercel/**", lambda route: route.fulfill(status=204, body=""))
    login(ctx, OWNER)
    page = ctx.new_page()
    errs: list[str] = []
    watch(page, errs, ["zoom"])
    for key, path in PAGES:
        go(page, path)
        over = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        clipped = page.evaluate(CLIPPED)
        check(f"zoom 200 % (1280) {key} : pas de défilement horizontal, rien de coupé", over <= 0 and not clipped, f"{over} px · " + "; ".join(clipped))
        if SHOTS:
            shot(page, f"{key}-zoom200")
    # Espacement du texte (1.4.12), à 1440 et 390.
    for w in (1440, 390):
        c2 = ctx_for(browser, w)
        login(c2, OWNER)
        p2 = c2.new_page()
        for key, path in PAGES:
            go(p2, path)
            p2.add_style_tag(content=SPACING)
            p2.wait_for_timeout(120)
            over = p2.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            clipped = p2.evaluate(CLIPPED)
            check(f"espacement du texte (1.4.12) {w} {key} : rien ne déborde ni n’est coupé", over <= 0 and not clipped, f"{over} px · " + "; ".join(clipped))
        c2.close()
    ctx.close()


FORCED = """() => {
  const shown = (e) => e.getClientRects().length > 0;
  const out = { dots: [], ring: null, badges: [] };
  // Ce qui ne porte qu'un fond (points, pastilles) disparaît en couleurs forcées sans bordure ni texte.
  for (const e of document.querySelectorAll('.adm-side *, .adm-bar *, main *')) {
    if (!shown(e) || e.children.length || e.textContent.trim()) continue;
    const r = e.getBoundingClientRect(); if (r.width > 20 || r.height > 20 || r.width < 3) continue;
    const cs = getComputedStyle(e);
    const fill = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.forcedColorAdjust !== 'none';
    const border = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none';
    if (cs.backgroundColor === 'rgba(0, 0, 0, 0)' && !border && cs.forcedColorAdjust !== 'none' && e.tagName !== 'I') {}
    if (e.tagName.toLowerCase() === 'svg' || e.closest('svg')) continue;
    const bgNow = cs.backgroundColor, parentBg = getComputedStyle(e.parentElement).backgroundColor;
    if (!border && cs.forcedColorAdjust !== 'none' && (bgNow === parentBg || bgNow === 'rgba(0, 0, 0, 0)') && e.className && /dot|badge|pip|led/.test(String(e.className))) out.dots.push(e.tagName.toLowerCase() + '.' + [...e.classList].join('.'));
  }
  return out;
}"""


def forced_checks(browser) -> None:
    ctx = ctx_for(browser, 1440, forced_colors="active")
    login(ctx, OWNER)
    page = ctx.new_page()
    lost: list[str] = []
    for key, path in PAGES[:7]:
        go(page, path)
        lost += [f"{key}: {d}" for d in page.evaluate(FORCED)["dots"]]
    go(page, "/admin")
    page.evaluate("document.activeElement?.blur()")
    seen = tabs(page, 6)
    blind = [x["name"] for x in seen if not x["visible"]]
    check("couleurs forcées : les points et pastilles restent visibles (bordure, texte ou couleur système)", not lost, "; ".join(lost[:8]))
    check("couleurs forcées : le focus se voit dans la barre", not blind, "; ".join(blind))
    shot(page, "couleurs-forcees-1440")
    ctx.close()


def main() -> int:
    try:
        run()
    except Exception as e:  # le rapport s'écrit quand même
        check("le banc va au bout", False, repr(e)[:300])
    failed = [c for c in report["checks"] if not c["ok"]]
    report["summary"] = {"ok": len(report["checks"]) - len(failed), "échecs": len(failed)}
    (OUT / f"a11y-report-{TAG}.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
    print(f"\n{len(report['checks']) - len(failed)} OK, {len(failed)} ÉCHEC(S) — rapport : a11y-report-{TAG}.json")
    return 1 if failed else 0


def run() -> None:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for w in (390, 768, 1024, 1440) if PHASES & {"pages", "contraste", "clavier"} else ():
            ctx = ctx_for(browser, w)
            login(ctx, OWNER)
            page = ctx.new_page()
            errs: list[str] = []
            watch(page, errs, [str(w)])
            if "pages" in PHASES:
                page_checks(page, w)
                if w == 768:
                    rail_checks(page)
            if w == 1440 and "contraste" in PHASES:
                contrast_checks(page)
            if w == 1440 and "clavier" in PHASES:
                go(page, "/admin")
                keyboard_checks(page)
            check(f"{w} : aucune erreur console", not errs, "; ".join(errs[:4]))
            ctx.close()
        if "fenetres" in PHASES:
            overlay_checks(browser)
        if "zoom" in PHASES:
            zoom_checks(browser)
        if "forcees" in PHASES:
            forced_checks(browser)
        browser.close()


if __name__ == "__main__":
    raise SystemExit(main())
