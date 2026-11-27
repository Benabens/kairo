/** Gardes de l'axe interactions (banc du 27/11, docs/perf-interactions/RAPPORT.md). Chacune ferme une classe de
 * défaut mesurée : une liste longue qui se redessine en entier à chaque geste, une palette qui ferme la fiche
 * dessous ou perd le focus, un survol qui bouge sous le doigt. `npm test`. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const SRC = fileURLToPath(new URL("..", new URL("..", import.meta.url)));
const read = (path: string) => readFileSync(join(SRC, path), "utf8");

/** Les lignes des listes longues (Inbox, Réseau, Entreprises et Pipeline, Courrier) : mémoïsées. */
const ROWS: { file: string; row: string }[] = [
  { file: "components/inbox/inbox-feed.tsx", row: "FeedRow" },
  { file: "components/reseau/contacts-page.tsx", row: "ContactRow" },
  { file: "components/companies/book-table.tsx", row: "Row" },
  { file: "components/companies/book-table.tsx", row: "SummaryRow" },
  { file: "components/mail/courrier.tsx", row: "MailItem" },
];

/** Ce que reçoivent ces lignes et qui n'est pas une donnée : le même objet d'un rendu à l'autre. */
const STABLE: { file: string; decl: RegExp; why: string }[] = [
  { file: "components/inbox/inbox-feed.tsx", decl: /const rowActions = useMemo</, why: "les gestes des lignes de l'Inbox" },
  { file: "components/reseau/contacts-page.tsx", decl: /const openRow = useCallback\(/, why: "l'ouverture d'un contact" },
  { file: "components/companies/book-table.tsx", decl: /const ctx: RowContext = useMemo\(/, why: "le contexte des lignes du tableau" },
  { file: "components/pipeline/funnel.tsx", decl: /const stepCell = useCallback\(/, why: "la colonne Étape du Pipeline" },
  { file: "components/pipeline/funnel.tsx", decl: /const rowProps = useCallback\(/, why: "le glisser des lignes du Pipeline" },
  { file: "components/mail/courrier.tsx", decl: /const pick = useCallback\(/, why: "le choix d'un e-mail" },
];

describe("listes longues", () => {
  for (const { file, row } of ROWS) {
    it(`${row} (${file}) est mémoïsée et ne reçoit aucune fonction refaite à chaque rendu`, () => {
      const text = read(file);
      assert.match(text, new RegExp(`const ${row} = memo\\(`), `${row} doit rester enveloppée dans memo()`);
      // Chaque élément <Row … /> : une flèche dans ses props casserait la mémoïsation (nouvelle fonction à chaque rendu).
      const uses = [...text.matchAll(new RegExp(`<${row}\\b([\\s\\S]*?)/>`, "g"))].map((m) => m[1]);
      assert.ok(uses.length > 0, `${row} n'est plus rendue dans ${file}`);
      for (const props of uses) {
        assert.doesNotMatch(props, /=>/, `fonction en ligne passée à <${row}> : ${props.trim().slice(0, 120)}`);
        assert.doesNotMatch(props, /=\{\{/, `objet en ligne passé à <${row}> : ${props.trim().slice(0, 120)}`);
      }
    });
  }
  for (const { file, decl, why } of STABLE) {
    it(`${why} (${file}) reste mémoïsé`, () => {
      assert.match(read(file), decl, `sans useMemo / useCallback, chaque rendu casse la mémoïsation des lignes`);
    });
  }
  it("la recherche du Réseau filtre la liste en différé (la frappe n'attend pas les lignes)", () => {
    const text = read("components/reseau/contacts-page.tsx");
    assert.match(text, /const deferredQuery = useDeferredValue\(query\)/);
    assert.match(text, /query: deferredQuery,/);
  });
});

describe("palette ⌘K", () => {
  const text = read("components/shell/command-palette.tsx");
  it("Échap est marqué traité avant de fermer : la fiche ouverte dessous reste ouverte", () => {
    assert.match(text, /if \(e\.key === "Escape"\) \{\s*e\.preventDefault\(\);\s*onClose\(\);/);
  });
  it("ouverte sur une fiche, la palette garde le focus (le piège de la fiche la laisse faire)", () => {
    const trap = read("components/modal/use-modal-accessibility.ts");
    assert.match(trap, /const ABOVE_MODAL = "\.cmdk";/);
    assert.match(trap, /!container\.contains\(event\.target\) && !aboveModal\(event\.target\)/);
  });
  it("le focus revient à l'élément qui avait ouvert la palette", () => {
    assert.match(text, /const \[opener\] = useState\(\(\) => \(document\.activeElement instanceof HTMLElement/);
    assert.match(text, /opener\.focus\(\{ preventScroll: true \}\)/);
  });
});

/** Les règles CSS (sélecteur, déclarations, at-rules englobantes) d'une feuille, sans les commentaires. */
function rules(css: string): { selector: string; body: string; at: string[] }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: { selector: string; body: string; at: string[] }[] = [];
  const stack: string[] = [];
  let buf = "";
  for (const ch of text) {
    if (ch === "{") {
      const head = buf.trim();
      buf = "";
      stack.push(head);
    } else if (ch === "}") {
      const head = stack.pop() ?? "";
      if (!head.startsWith("@")) out.push({ selector: head, body: buf, at: stack.filter((h) => h.startsWith("@")) });
      buf = "";
    } else buf += ch;
  }
  return out;
}

describe("survols", () => {
  it("un survol qui déplace ou agrandit est réservé aux pointeurs qui survolent (sinon il reste collé après un tap)", () => {
    const sheets = [join(SRC, "app/globals.css"), ...readdirSync(join(SRC, "styles")).filter((n) => n.endsWith(".css")).map((n) => join(SRC, "styles", n))];
    const offenders: string[] = [];
    for (const sheet of sheets) {
      for (const r of rules(readFileSync(sheet, "utf8"))) {
        if (!r.selector.includes(":hover")) continue;
        if (!/(^|[;\s])(transform|translate|scale|rotate)\s*:/.test(r.body)) continue;
        if (r.at.some((a) => /hover:\s*hover/.test(a))) continue;
        offenders.push(`${sheet.slice(SRC.length)} : ${r.selector.replace(/\s+/g, " ").slice(0, 100)}`);
      }
    }
    assert.deepEqual(offenders, []);
  });
});
