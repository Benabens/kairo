"""Mermaid après la montée de dompurify (Playwright SANS fenêtre). Deux vérifications, rien ne sort de la machine.

1. La vraie page : /cv/imprimer en démonstration dessine son diagramme (1440 et 390), sans erreur console.
     cd app && NEXT_PUBLIC_SUPABASE_URL= NEXT_PUBLIC_SUPABASE_ANON_KEY= DEV_SKIP_AUTH=true npx next dev --turbopack -p 3146
2. Un banc à part (esbuild, la config LUE dans components/cv/mermaid.tsx) : plusieurs types de schémas se dessinent, et ce
   qu'un TEXTE de schéma peut imposer à DOMPurify est relevé (les avis de 3.4.x portent sur `SAFE_FOR_TEMPLATES`).

  cd scraper && uv run python ../docs/plans/admin-ia-deps/mermaid_check.py
"""

from __future__ import annotations

import re
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import Browser, sync_playwright

APP_DIR = Path(__file__).resolve().parents[3] / "app"
BASE = "http://localhost:3146"

ENTRY = """
import DOMPurify from "dompurify";
import mermaid from "mermaid";
const seen = [];
const sanitize = DOMPurify.sanitize.bind(DOMPurify);
DOMPurify.sanitize = (text, config) => { seen.push(config ?? null); return sanitize(text, config); };
const base = __CONFIG__;
let n = 0;
window.kairo = {
  version: DOMPurify.version,
  async draw(source, extra = {}) {
    mermaid.initialize({ ...base, ...extra });
    seen.length = 0;
    await mermaid.parse(source);
    const { svg } = await mermaid.render("m" + n++, source);
    return {
      svg,
      calls: seen.length,
      templates: seen.some((c) => c && c.SAFE_FOR_TEMPLATES),
    };
  },
};
"""

FLOW = 'flowchart LR\n  A[Ordre reçu] --> B["{{ prix }} ${qte}"]'
TYPES = {
    "flowchart": FLOW,
    "sequence": "sequenceDiagram\n  Client->>Serveur: Ordre\n  Serveur-->>Client: Accusé",
    "classe": "classDiagram\n  class Carnet\n  Carnet : +ajouter(ordre)",
    "état": "stateDiagram-v2\n  [*] --> Ouvert\n  Ouvert --> [*]",
    "entité": "erDiagram\n  COMPTE ||--o{ ORDRE : passe",
    "gantt": "gantt\n  title Projet\n  dateFormat YYYY-MM-DD\n  section A\n  Tache :a1, 2026-01-01, 5d",
    "mindmap": "mindmap\n  root((CV))\n    Projet\n    Stage",
}
# Chaque texte pose aussi une couleur anodine : la retrouver dans le SVG prouve que sa config a bien été lue.
MARK = "#c01dfe"
DIRECTIVE = '%%{init: {"theme": "base", "themeVariables": {"primaryColor": "' + MARK + '"}, "dompurifyConfig": {"SAFE_FOR_TEMPLATES": true}}}%%\n' + FLOW
FRONT = f'---\nconfig:\n  theme: base\n  themeVariables:\n    primaryColor: "{MARK}"\n  dompurifyConfig:\n    SAFE_FOR_TEMPLATES: true\n---\n' + FLOW
HOSTILE = 'flowchart LR\n  A["<img src=x onerror=alert(1)>"] --> B["<script>alert(2)</script>"]\n  click A "javascript:alert(3)"'

failed: list[str] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    print(("OK   " if ok else "ÉCHEC ") + name + (f" — {detail}" if detail else ""))
    if not ok:
        failed.append(name)


def app_config() -> str:
    source = (APP_DIR / "src/components/cv/mermaid.tsx").read_text(encoding="utf-8")
    found = re.search(r"m\.initialize\((\{.*?\})\);", source, re.S)
    if not found:
        raise SystemExit("config de mermaid introuvable dans components/cv/mermaid.tsx")
    return found[1]


def harness(browser: Browser, tmp: Path) -> None:
    bundle = tmp / "bundle.js"
    subprocess.run(
        [str(APP_DIR / "node_modules/.bin/esbuild"), "--bundle", "--format=iife", "--log-level=error", f"--outfile={bundle}"],
        input=ENTRY.replace("__CONFIG__", app_config()), text=True, cwd=APP_DIR, check=True,
    )
    (tmp / "index.html").write_text('<!doctype html><meta charset="utf-8"><body><script src="bundle.js"></script>', encoding="utf-8")
    page = browser.new_page()
    dialogs: list[str] = []
    page.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))
    page.goto((tmp / "index.html").as_uri())
    version = page.evaluate("window.kairo.version")
    check("DOMPurify embarqué ≥ 3.5.0", tuple(int(x) for x in version.split(".")) >= (3, 5, 0), version)
    for name, source in TYPES.items():
        r = page.evaluate("([s]) => window.kairo.draw(s)", [source])
        check(f"schéma « {name} » dessiné", "<svg" in r["svg"] and "Syntax error" not in r["svg"], f"{r['calls']} passages par DOMPurify")
    # Témoin : posée par NOTRE code, l'option est bien vue par le relevé. Sans lui, « jamais vue » ne prouverait rien.
    witness = page.evaluate("([s]) => window.kairo.draw(s, { dompurifyConfig: { SAFE_FOR_TEMPLATES: true } })", [FLOW])
    check("témoin : le relevé voit SAFE_FOR_TEMPLATES quand le code la pose", witness["templates"])
    page.reload()
    for name, source in (("directive %%{init}%%", DIRECTIVE), ("en-tête YAML", FRONT)):
        r = page.evaluate("([s]) => window.kairo.draw(s)", [source])
        check(f"témoin : la config écrite dans le texte ({name}) est lue", MARK in r["svg"].lower())
        check(f"un texte de schéma ({name}) n'active pas SAFE_FOR_TEMPLATES", r["calls"] > 0 and not r["templates"])
        page.reload()
    r = page.evaluate("([s]) => window.kairo.draw(s)", [HOSTILE])
    inert = page.evaluate(
        """(svg) => { const d = document.createElement('div'); d.innerHTML = svg; document.body.append(d);
             const bad = [...d.querySelectorAll('*')].filter(e => e.localName === 'script'
               || [...e.attributes].some(a => a.name.startsWith('on') || /javascript:/i.test(a.value)));
             return bad.map(e => e.localName); }""",
        r["svg"],
    )
    page.wait_for_timeout(300)
    check("schéma hostile : ni script, ni gestionnaire, ni lien javascript:", not inert and not dialogs, f"{inert} {dialogs}")
    page.close()


def real_page(browser: Browser, out: Path) -> None:
    for w, h in ((1440, 900), (390, 844)):
        page = browser.new_page(viewport={"width": w, "height": h})
        errs: list[str] = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "_vercel" not in m.text else None)
        page.goto(f"{BASE}/cv/imprimer", wait_until="networkidle")
        diagram = page.locator("figure.cv-diagram svg")
        diagram.first.wait_for(timeout=60000)
        text = diagram.first.text_content() or ""
        box = diagram.first.bounding_box() or {"width": 0, "height": 0}
        check(f"/cv/imprimer : le diagramme se dessine ({w})", "Ordre reçu" in text and "Transactions" in text and box["width"] > 100, f"{box['width']:.0f}×{box['height']:.0f}")
        check(f"/cv/imprimer : aucune erreur console ({w})", not errs, "; ".join(errs)[:300])
        page.locator("figure.cv-diagram").first.screenshot(path=str(out / f"mermaid-{w}.png"))
        page.close()


def main() -> int:
    with tempfile.TemporaryDirectory() as d, sync_playwright() as p:
        browser = p.chromium.launch()
        harness(browser, Path(d))
        real_page(browser, Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.gettempdir()))
        browser.close()
    print(f"\n{'tout passe' if not failed else f'{len(failed)} échec(s)'}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
