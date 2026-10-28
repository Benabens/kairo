/**
 * Ce qu'un levier peut viser, tiré de ce que le compte a déjà dans Kairo (module pur) : ses
 * candidatures et leurs entreprises, ses entreprises cibles et celles de ses entretiens pour
 * « sert pour » ; les programmes qu'il suit et ses entretiens pour « lié à ». Rien n'est recopié :
 * un levier garde l'identifiant, l'écran relit le nom ici.
 */
import { KIND_LABELS } from "../constants";
import type { InterviewTrace } from "../company-history";
import type { CompanyTarget } from "../targets";
import type { Application, Opportunity } from "../types";
import { fold } from "../agenda/text";
import { formatDateShort } from "../format";
import { resolveCompany } from "../prep/catalog";
import type { Levier } from "./levier";

export interface Choice {
  id: string;
  label: string;
}

export interface LevierChoices {
  /** Les entreprises proposées pour « sert pour » (tapées librement aussi). */
  companies: string[];
  /** Les candidatures du compte (hors ignorées), tous espaces, « Entreprise — poste ». */
  applications: Choice[];
  /** Les offres suivies de l'espace Programmes. */
  programmes: Choice[];
  /** Les entretiens notés dans la page Entretiens, du plus récent au plus ancien. */
  interviews: Choice[];
}

export function levierChoices(input: {
  applications: Readonly<Record<string, Application>>;
  opportunities: Readonly<Record<string, Opportunity>>;
  interviews: readonly InterviewTrace[];
  targets: readonly CompanyTarget[];
}): LevierChoices {
  const tracked = Object.values(input.applications)
    .filter((a) => a.status !== "ignored")
    .flatMap((a) => (input.opportunities[a.opportunityId] ? [{ a, o: input.opportunities[a.opportunityId] }] : []));

  const seen = new Set<string>();
  const companies: string[] = [];
  for (const name of [...input.targets.map((t) => t.company), ...tracked.map(({ o }) => o.company), ...input.interviews.map((i) => i.company)]) {
    const key = fold(name ?? "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    companies.push(name.trim());
  }

  const byLabel = (x: Choice, y: Choice) => x.label.localeCompare(y.label, "fr");
  return {
    companies: companies.sort((x, y) => x.localeCompare(y, "fr")),
    applications: tracked.map(({ a, o }) => ({ id: a.id, label: `${o.company} — ${o.title}` })).sort(byLabel),
    programmes: tracked.filter(({ o }) => o.space === "programmes").map(({ o }) => ({ id: o.id, label: programmeLabel(o) })).sort(byLabel),
    interviews: [...input.interviews].sort((x, y) => y.heldOn.localeCompare(x.heldOn)).map((i) => ({ id: i.id, label: interviewLabel(i) })),
  };
}

export function programmeLabel(o: Pick<Opportunity, "kind" | "title" | "company">): string {
  return `${KIND_LABELS[o.kind] ?? "Programme"} : ${o.title}${o.company && o.company !== o.title ? ` — ${o.company}` : ""}`;
}

export function interviewLabel(i: Pick<InterviewTrace, "company" | "title" | "role" | "heldOn">): string {
  return `${i.company} — ${i.title ?? i.role ?? "Entretien"} (${formatDateShort(`${i.heldOn}T12:00:00Z`)})`;
}

/** Ce que vise « sert pour », en clair : les entreprises, puis les candidatures encore connues. */
export function forLabels(l: Pick<Levier, "forCompanies" | "forApplications">, choices: LevierChoices): string[] {
  const apps = new Map(choices.applications.map((c) => [c.id, c.label]));
  return [...l.forCompanies, ...l.forApplications.flatMap((id) => (apps.has(id) ? [apps.get(id)!] : []))];
}

/**
 * Les fiches de Préparation (Entretiens › Préparation, catalogue du dépôt) des entreprises que le
 * levier sert : un lien par fiche, reconnue par le nom ou un alias écrit, jamais par ressemblance.
 */
export function prepLinks(companies: readonly string[]): { name: string; href: string }[] {
  const seen = new Set<string>();
  return companies.flatMap((c) => {
    const entry = resolveCompany(c);
    if (!entry || seen.has(entry.key)) return [];
    seen.add(entry.key);
    return [{ name: entry.name, href: `/entrainement/preparation/${entry.key}` }];
  });
}
