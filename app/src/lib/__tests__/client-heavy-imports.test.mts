/** Le JS chargé par CHAQUE écran (layouts racine et du shell) ne tire plus, par import statique, les morceaux lourds
 * qui ne servent qu'après un clic ou une action : supabase-js (~58 Ko compressés), la palette ⌘K (cmdk), le corps de la
 * fiche d'une offre, la fiche d'un contact. Ils passent par `import()` (`useIdleModule`, `browserSupabase`) (chantier
 * chargement, 27/11/2026, `docs/perf-chargement/RAPPORT.md`). Le test suit les imports statiques depuis les layouts, entre dans le navigateur à
 * chaque fichier `"use client"` et échoue si l'un de ces modules y est atteint. `npm test`. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const SRC = fileURLToPath(new URL("..", new URL("..", import.meta.url)));

/** Paquets et modules du dépôt interdits dans le JS commun à tous les écrans. */
const HEAVY_PACKAGES = ["@supabase/ssr", "@supabase/supabase-js", "cmdk", "mermaid", "three", "pdf-lib", "unpdf"];
const HEAVY_FILES = [
  "lib/supabase.ts",
  "components/shell/command-palette.tsx",
  "components/modal/offer-fiche.tsx",
  "components/reseau/contact-modal.tsx",
];
const ENTRIES = ["app/layout.tsx", "app/(shell)/layout.tsx"];

function resolveLocal(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : join(dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function withoutComments(text: string): string {
  return text.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

/** Imports et réexports statiques qui gardent une valeur (les `import type` disparaissent à la compilation). */
function staticImports(text: string): string[] {
  const out: string[] = [];
  // Lignes `//` d'abord : un `/*` dans un commentaire de ligne (`// /api/*`) ne doit pas avaler la suite du fichier.
  const code = withoutComments(text);
  for (const m of code.matchAll(/^\s*(import|export)\s+([^;]*?)\s+from\s+["']([^"']+)["']/gm)) {
    const clause = m[2].trim();
    if (/^type\s/.test(clause)) continue;
    const named = clause.match(/^\{([^}]*)\}$/);
    if (named && named[1].split(",").every((p) => !p.trim() || /^type\s/.test(p.trim()))) continue;
    out.push(m[3]);
  }
  for (const m of code.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) out.push(m[1]);
  return out;
}

/** Fichiers et paquets atteints dans le navigateur depuis les layouts, avec le chemin qui y mène. */
function clientGraph(): { files: Map<string, string[]>; packages: Map<string, string[]> } {
  const files = new Map<string, string[]>();
  const packages = new Map<string, string[]>();
  const seen = new Set<string>();
  const walk = (file: string, client: boolean, path: string[]) => {
    const key = `${file}:${client}`;
    if (seen.has(key)) return;
    seen.add(key);
    const text = readFileSync(file, "utf8");
    // Un fichier d'actions serveur ne part pas dans le navigateur : il y devient une référence.
    // La directive peut suivre un commentaire d'en-tête.
    const head = withoutComments(text);
    if (/^\s*["']use server["']/.test(head)) return;
    const inClient = client || /^\s*["']use client["']/.test(head);
    const here = [...path, relative(SRC, file)];
    if (inClient && !files.has(relative(SRC, file))) files.set(relative(SRC, file), here);
    for (const spec of staticImports(text)) {
      if (spec.startsWith(".") || spec.startsWith("@/")) {
        const target = resolveLocal(file, spec);
        if (target && /\.tsx?$/.test(target)) walk(target, inClient, here);
      } else if (inClient) {
        const pkg = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
        if (!packages.has(pkg)) packages.set(pkg, here);
      }
    }
  };
  for (const entry of ENTRIES) walk(join(SRC, entry), false, []);
  return { files, packages };
}

/** Les fenêtres chargées à part passent par `useIdleModule` (`lib/idle-preload.ts`), jamais par `next/dynamic` :
 * `React.lazy` suspend au premier rendu même fichier téléchargé, et React 19 retient alors l'affichage ~300 ms
 * (mesuré : première ouverture de la palette 330-360 ms au lieu de 5). */
const SLOTS = ["components/shell/command-menu.tsx", "components/modal/detail-modal.tsx", "components/reseau/contact-modal-slot.tsx"];

describe("fenêtres chargées à part", () => {
  it("aucune ne passe par next/dynamic (React.lazy)", () => {
    const offenders = SLOTS.filter((f) => /from\s+["']next\/dynamic["']|\blazy\s*\(/.test(readFileSync(join(SRC, f), "utf8")));
    assert.deepEqual(offenders, []);
  });
});

describe("polices", () => {
  it("JetBrains Mono (code seulement) n'est pas préchargée sur chaque page", () => {
    const layout = readFileSync(join(SRC, "app/layout.tsx"), "utf8");
    const mono = layout.match(/JetBrains_Mono\(\{[\s\S]*?\}\)/)?.[0] ?? "";
    assert.match(mono, /preload:\s*false/);
  });
});

describe("JS commun à tous les écrans", () => {
  const { files, packages } = clientGraph();

  it("le graphe est lu (barre latérale, palette, fenêtres)", () => {
    assert.ok(files.has("components/shell/sidebar.tsx"));
    assert.ok(files.has("components/shell/command-menu.tsx"));
    assert.ok(files.has("components/modal/detail-modal.tsx"));
    assert.ok(files.has("components/reseau/contact-modal-slot.tsx"));
    assert.ok(packages.has("sonner"));
  });

  it("aucun paquet lourd n'y est importé statiquement", () => {
    const offenders = HEAVY_PACKAGES.filter((p) => packages.has(p)).map((p) => `${p} ← ${packages.get(p)!.join(" → ")}`);
    assert.deepEqual(offenders, []);
  });

  it("aucun module chargé à la demande n'y est importé statiquement", () => {
    const offenders = HEAVY_FILES.filter((f) => files.has(f)).map((f) => files.get(f)!.join(" → "));
    assert.deepEqual(offenders, []);
  });
});
