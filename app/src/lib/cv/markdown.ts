/**
 * « Mon CV » — l'export en Markdown (module pur) : toute la préparation, ou celle d'un
 * entretien, à coller dans un agent IA ou à garder. Ce qui vient du modèle et n'a pas été
 * repris se signale ; ce qui est « à confirmer » le dit, avec les nombres sans source.
 * Aucun identifiant interne, aucun en-tête du CV (coordonnées).
 */
import { FAMILY_LABEL, type Card, type Family, type Offer } from "./interview";
import { sheetView, STORY_PARTS, type CvLine, type Grounding, type Proposal, type SheetView, type StoryPart } from "./sheet";

const STORY_LABEL: Record<StoryPart, string> = { situation: "Situation", goal: "Objectif", action: "Ce que j'ai fait", result: "Résultat" };
const KIND_LABEL = { technical: "technique", behavioral: "comportementale" } as const;

const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " · ").trim();
const frDate = (iso: string): string => iso.slice(0, 10).split("-").reverse().join("/");

function mark(shown: { by: string; grounding?: Grounding }): string {
  if (shown.by === "cv") return "lu dans le CV";
  if (shown.by !== "model" || !shown.grounding) return "";
  const g = shown.grounding;
  if (!g.toConfirm) return "proposition";
  return g.missingNumbers.length ? `proposition, à confirmer : ${g.missingNumbers.join(", ")} sans source` : "proposition, à confirmer";
}

const suffix = (shown: { by: string; grounding?: Grounding }): string => {
  const m = mark(shown);
  return m ? ` (${m})` : "";
};

function block(line: CvLine, view: SheetView, heading: string): string[] {
  const out = [`${heading} ${oneLine(line.text)}`, ""];
  if (line.sheet.notes.trim()) out.push(`- Notes : ${oneLine(line.sheet.notes)}`, "");
  const parts = STORY_PARTS.map((p) => view.story[p]).filter((s) => s !== null);
  if (parts.length) {
    out.push("**Histoire**");
    for (const s of parts) out.push(`- ${STORY_LABEL[s.part]}${suffix(s)} : ${oneLine(s.value)}`);
    out.push("");
  }
  if (view.figures.length) {
    out.push("**Chiffres**");
    for (const f of view.figures) {
      const defend = f.value.defend.trim() ? ` Pour le défendre : ${oneLine(f.value.defend)}` : "";
      out.push(`- **${f.value.value}** — ${oneLine(f.value.what)}.${defend}${suffix(f)}`);
    }
    out.push("");
  }
  if (view.links.length) {
    out.push("**Liens**");
    for (const l of view.links) out.push(`- [${l.value.label || l.value.url}](${l.value.url})${suffix(l)}`);
    out.push("");
  }
  if (view.diagram) {
    out.push(`**Diagramme**${view.diagram.value.title ? ` — ${view.diagram.value.title}` : ""}${suffix(view.diagram)}`, "```mermaid", view.diagram.value.mermaid.trim(), "```", "");
  }
  if (view.questions.length) {
    out.push("**Questions probables**");
    for (const q of view.questions) {
      out.push(`- ${q.value.question} (${KIND_LABEL[q.value.kind]}${mark(q) ? `, ${mark(q)}` : ""})`);
      if (q.value.answer.trim()) out.push(`  Réponse : ${oneLine(q.value.answer)}`);
    }
    out.push("");
  }
  if (view.pitfalls.length) {
    out.push("**Pièges**");
    for (const p of view.pitfalls) out.push(`- Ne dis pas « ${p.value.avoid} », dis « ${p.value.say} »${p.value.why.trim() ? ` — ${oneLine(p.value.why)}` : ""}${suffix(p)}`);
    out.push("");
  }
  if (view.dontClaim.length) {
    out.push("**À ne pas affirmer**");
    for (const d of view.dontClaim) out.push(`- ${oneLine(d.value.text)}${d.value.why.trim() ? ` — ${oneLine(d.value.why)}` : ""}${suffix(d)}`);
    out.push("");
  }
  return out;
}

const LEGEND =
  "> Ce que j'ai écrit moi-même est sans marque. « Proposition » : écrit par un modèle, pas encore repris par moi. « À confirmer » : aucune source vérifiée, ne le tiens pas pour acquis.";
const AGENT =
  "> N'invente aucun fait ni aucun chiffre. Fais-moi passer un entretien, une question à la fois, et creuse chaque chiffre jusqu'à ce que je le justifie.";

/** Toute la préparation, dans l'ordre du CV, rubrique par rubrique. */
export function cvMarkdown(lines: CvLine[], proposals: Map<string, Proposal | null>, opts: { today: string; forAgent?: boolean }): string {
  const out = ["# Mon CV — préparation aux entretiens", "", `> Export de Kairo du ${frDate(opts.today)} : mon CV, ligne par ligne, avec ma préparation.`, LEGEND];
  if (opts.forAgent) out.push(AGENT);
  out.push("");
  let section: string | null = null;
  for (const line of lines) {
    const parent = line.parentId ? lines.find((l) => l.id === line.parentId) : undefined;
    const title = line.section ?? parent?.section ?? null;
    if (title && title !== section) {
      out.push(`## ${title}`, "");
      section = title;
    }
    out.push(...block(line, sheetView(line, proposals.get(line.id) ?? null, lines), line.kind === "bullet" ? "####" : "###"));
  }
  return `${out.join("\n").trimEnd()}\n`;
}

/** La Préparation d'un entretien : l'offre, les lignes choisies, puis les questions et les réponses préparées. */
export function interviewMarkdown(input: {
  offer: Offer;
  family: Family;
  lines: CvLine[];
  all: CvLine[];
  proposals: Map<string, Proposal | null>;
  deck: Card[];
  today: string;
  forAgent?: boolean;
}): string {
  const out = [
    `# Entretien — ${input.offer.title}, ${input.offer.company}`,
    "",
    `> Export de Kairo du ${frDate(input.today)}. Famille de poste : ${FAMILY_LABEL[input.family]}.`,
    LEGEND,
  ];
  if (input.forAgent) out.push(AGENT);
  out.push("", "## Les lignes de mon CV à raconter", "");
  for (const line of input.lines) out.push(...block(line, sheetView(line, input.proposals.get(line.id) ?? null, input.all), "###"));
  out.push("## Questions et réponses préparées", "");
  for (const card of input.deck) {
    out.push(`**${card.question}**`, card.prepared?.trim() ? `${card.prepared.trim()}${card.proposed ? " _(proposition)_" : ""}` : "_Pas encore de réponse préparée._", "");
  }
  return `${out.join("\n").trimEnd()}\n`;
}
