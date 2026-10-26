import { test } from "node:test";
import assert from "node:assert/strict";
import { getDocumentProxy } from "unpdf";
import { adaptedVersion, type BaseLine } from "../cv/adapt.ts";
import { composePdf, TooLong } from "../cv/pdf.ts";
import { entryParts } from "../cv/entry.ts";

/** Un CV fictif, à la façon du CV d'un étudiant (une page). */
const BASE: BaseLine[] = [
  { id: "ed", position: 0, kind: "education", section: "EDUCATION", parentId: null, text: "Université du Léman — School of Computing · Expected Graduation: Jan 2028\nBachelor of Science in Computer Science" },
  { id: "ed1", position: 1, kind: "bullet", section: "EDUCATION", parentId: "ed", text: "Relevant Coursework: Algorithms (5.5/6), Machine Learning, Databases" },
  { id: "xp", position: 2, kind: "experience", section: "WORK EXPERIENCE", parentId: null, text: "Atelier Rhône, Data Analyst Intern; Lyon · Jun – Sep 2025" },
  { id: "xp1", position: 3, kind: "bullet", section: "WORK EXPERIENCE", parentId: "xp", text: "Automated the weekly report with pandas, from 4 h to 20 minutes." },
  { id: "pr", position: 4, kind: "project", section: "PROJECTS", parentId: null, text: "Carnet — order-book simulator · github.com/camille/carnet\nC++, CMake" },
  { id: "pr1", position: 5, kind: "bullet", section: "PROJECTS", parentId: "pr", text: "Matching engine with price-time priority; 1,000+ orders per second → measured on a laptop ≈ 2 GHz." },
  { id: "pq", position: 6, kind: "project", section: "PROJECTS", parentId: null, text: "Other Projects: Verilog digital-logic library (42/42 self-checking testbenches); networking project in C (in a\npair); Reed-Solomon QR-code generator." },
  { id: "sk", position: 7, kind: "skills", section: "SKILLS", parentId: null, text: "Languages: Python, C++, SQL, Java — and Ελληνικά" },
];
const HEADER = { name: "Camille Martin", contacts: ["camille@example.org", "+33 6 00 00 00 00", "github.com/camille"] };

async function textOf(bytes: Uint8Array): Promise<{ pages: number; text: string; fonts: Set<string> }> {
  const pdf = await getDocumentProxy(bytes.slice(), { disableFontFace: true });
  let text = "";
  const fonts = new Set<string>();
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    for (const item of content.items) if ("str" in item) text += `${item.str}\n`;
    for (const style of Object.values(content.styles)) fonts.add((style as { fontFamily: string }).fontFamily);
  }
  return { pages: pdf.numPages, text, fonts };
}

test("une page, l'en-tête, les rubriques en capitales, les dates à droite, les puces — en Times, texte lisible par un ATS", async () => {
  const bytes = await composePdf(adaptedVersion(BASE, []), HEADER);
  assert.equal(String.fromCharCode(...bytes.slice(0, 5)), "%PDF-");
  const { pages, text } = await textOf(bytes);
  assert.equal(pages, 1);
  for (const want of ["Camille Martin", "camille@example.org", "EDUCATION", "WORK EXPERIENCE", "Jun – Sep 2025", "Atelier Rhône,", "Bachelor of Science in Computer Science", "•", "Languages:", "Algorithms (5.5/6)"]) {
    assert.ok(text.includes(want), `manque « ${want} »`);
  }
  // Une suite de ligne (« pair); … ») se recolle : ce n'est pas une ligne de technologies.
  assert.ok(/in a pair\)|in a\s*\npair\)/.test(text));
  // Ce que Times ne sait pas écrire est remplacé, jamais une erreur : « → », « ≈ », le grec.
  assert.ok(text.includes("->") && text.includes("~"));
});

test("la ligne d'une entrée : ce qui est à droite (dates, lien), ce qui est en gras (l'organisation)", () => {
  assert.deepEqual(entryParts("Atelier Rhône, Data Analyst Intern; Lyon · Jun – Sep 2025"), { bold: "Atelier Rhône,", rest: " Data Analyst Intern; Lyon", right: "Jun – Sep 2025" });
  assert.deepEqual(entryParts("NanoLab (spin-off), AI & Automation · Remote · Jun – Sep 2024"), { bold: "NanoLab", rest: " (spin-off), AI & Automation", right: "Remote · Jun – Sep 2024" });
  assert.deepEqual(entryParts("Carnet — order-book simulator · github.com/camille/carnet"), { bold: "Carnet", rest: " — order-book simulator", right: "github.com/camille/carnet" });
  assert.deepEqual(entryParts("Scout camp, Co-director · Jul 2025"), { bold: "Scout camp,", rest: " Co-director", right: "Jul 2025" });
  assert.deepEqual(entryParts("BABOO-like club, Founder · 2025"), { bold: "BABOO-like club,", rest: " Founder", right: "2025" });
  // Pas de date ni de lien en fin : tout reste à gauche.
  assert.deepEqual(entryParts("Chess club · treasurer"), { bold: "Chess club", rest: " · treasurer", right: "" });
});

test("même mise en forme pour tous : deux CV différents, mêmes polices", async () => {
  const a = await textOf(await composePdf(adaptedVersion(BASE, []), HEADER));
  const b = await textOf(await composePdf(adaptedVersion(BASE.slice(0, 4), []), { name: "Alex Doe", contacts: [] }));
  assert.deepEqual([...a.fonts].sort(), [...b.fonts].sort());
});

test("trop long pour une page même resserré : refusé, avec ce qui dépasse", async () => {
  const long: BaseLine[] = [{ id: "xp", position: 0, kind: "experience", section: "EXPERIENCE", parentId: null, text: "Atelier Rhône · 2025" }];
  for (let i = 1; i <= 90; i += 1) long.push({ id: `b${i}`, position: i, kind: "bullet", section: "EXPERIENCE", parentId: "xp", text: `Bullet number ${i}: automated a weekly report end to end with pandas and a scheduled pipeline.` });
  await assert.rejects(composePdf(adaptedVersion(long, []), HEADER), (err: unknown) => err instanceof TooLong && err.overflowLines > 0);
});
