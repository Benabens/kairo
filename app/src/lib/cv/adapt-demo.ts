/**
 * « Mon CV » adapté, sans base (démonstration, développement local) : le CV FICTIF de la
 * démonstration de Mon CV et un jury tel que le worker l'écrirait. Rien n'est enregistré.
 */
import type { Adaptation, BaseLine, Objection, Scope } from "./adapt";
import type { AdaptedEntry } from "./adapt-db";
import { demoCv } from "./demo";

export function demoAdaptation(opportunityId: string, scope: Scope = "offer"): Adaptation {
  const base: BaseLine[] = demoCv().map((r) => ({ id: r.id, position: r.position, kind: r.kind, section: r.section, parentId: r.parentId, text: r.text }));
  const at = (n: number) => base[n - 1].id;
  const objections: Objection[] = [
    {
      id: "o1",
      line: at(10),
      severity: "blocking",
      judges: ["ats"],
      reasons: [{ judge: "ats", reason: "L'offre demande pandas et Git ; ta ligne d'outils les cite, mais pas ta ligne de langages, que le filtre lit d'abord." }],
      correction: { action: "rewrite", text: "Outils : Git, Linux, pandas, NumPy", unsourced: ["NumPy"], from: {} },
    },
    {
      id: "o2",
      line: at(6),
      severity: "important",
      judges: ["recruiter", "manager"],
      reasons: [
        { judge: "recruiter", reason: "Ton projet le plus proche du poste arrive après le stage : il doit venir en premier.", severity: "important" },
        { judge: "manager", reason: "C'est la ligne que je creuserai : mets-la en avant.", severity: "minor" },
      ],
      correction: { action: "move", before: at(3), after: null, scope: "section" },
    },
    {
      id: "o3",
      line: at(7),
      severity: "important",
      judges: ["manager"],
      reasons: [{ judge: "manager", reason: "Un million d'ordres par seconde sur un portable : je te demanderai comment tu l'as mesuré." }],
      correction: { action: "clarify", text: "Moteur d'appariement, 1 000 000 d'ordres par seconde mesurés sur un portable (banc d'essai maison)", unsourced: ["banc", "maison"], from: {} },
    },
    {
      id: "o6",
      line: at(7),
      severity: "minor",
      judges: ["recruiter"],
      reasons: [{ judge: "recruiter", reason: "Trop long pour une puce : le chiffre doit sauter aux yeux." }],
      correction: { action: "rewrite", text: "Moteur d'appariement en C++ : 1 000 000 d'ordres par seconde", unsourced: [], from: {} },
    },
    {
      id: "o4",
      line: at(8),
      severity: "minor",
      judges: ["recruiter"],
      reasons: [{ judge: "recruiter", reason: "Sans lien avec ce poste, elle prend une ligne." }],
      correction: { action: "remove" },
    },
    {
      id: "o5",
      line: at(9),
      severity: "important",
      judges: ["ats"],
      reasons: [{ judge: "ats", reason: "L'offre demande Java ; rien dans ton CV ne le prouve." }],
      correction: null,
      dropped: { why: "skill", terms: ["Java"] },
    },
  ];
  return {
    id: scope === "base" ? "00000000-0000-4000-8000-00000000c71b" : "00000000-0000-4000-8000-00000000d3e0",
    opportunityId: scope === "base" ? "" : opportunityId,
    scope,
    targets:
      scope === "base"
        ? { headline: "Stage data ou développement", keywords: ["Python", "SQL"], companies: [{ company: "Nordlys Bank", tier: 1 }, { company: "Atelier Rhône", tier: 2 }] }
        : { headline: "", keywords: [], companies: [] },
    // Ce que le worker écrit depuis le 02/11 : le verdict de chaque Juge dans ses mots, puis l'ordre de bataille.
    verdicts: {
      ats: "Passe, mais de justesse sur les mots-clés : Java manque et NumPy n'est cité nulle part.",
      recruiter: "Hésiterait : ton meilleur projet arrive après le stage.",
      manager: "Intéressé, mais il va appuyer sur ton million d'ordres par seconde.",
    },
    battle: [
      { id: "o2", scope: "here", why: "Le projet le plus proche du poste doit être vu dans les dix premières secondes." },
      { id: "o3", scope: "everywhere", why: "Un chiffre que tu sauras expliquer vaut pour toutes tes candidatures." },
      { id: "o1", scope: "here", why: "C'est le premier filtre : sans les mots de l'offre, personne ne lit le reste." },
      { id: "o4", scope: "here", why: "Une ligne de gagnée pour ce qui compte ici." },
    ],
    appliedAt: null,
    base,
    baseAt: new Date().toISOString(),
    juryStatus: "done",
    juryAt: new Date().toISOString(),
    juryRetryAt: null,
    objections,
    request: "Précise que le stage était à temps plein",
    requestStatus: "done",
    requestCount: 1,
    requestCorrections: [
      {
        id: "d1",
        line: at(3),
        severity: null,
        judges: ["request"],
        reasons: [{ judge: "request", reason: "Tu as demandé de préciser que le stage était à temps plein." }],
        correction: { action: "clarify", text: "Atelier Rhône — Analyste de données (stage à temps plein) · Lyon · juin – août 2025", unsourced: [], from: { "temps plein": "request" } },
      },
    ],
    decisions: {},
    manual: [],
    header: { name: "Camille Martin", contacts: ["camille.martin@example.org", "github.com/camille-martin"] },
    pdfAt: null,
    pdfDigest: null,
  };
}

/**
 * Les états de la page, en démonstration seulement (`?etat=` dans l'adresse ; ignoré dès qu'un
 * compte est connecté) : pour voir et tester chaque cas sans base.
 */
export type DemoState = "jury" | "attente" | "quota" | "rien" | "nouveau" | "change";
export const DEMO_STATES: readonly DemoState[] = ["jury", "attente", "quota", "rien", "nouveau", "change"];

export function demoVariant(opportunityId: string, state: DemoState, scope: Scope = "offer"): { adaptation: Adaptation | null; baseChanged: boolean } {
  const a = demoAdaptation(opportunityId, scope);
  const empty = { ...a, objections: [], verdicts: {}, battle: [], request: "", requestStatus: null, requestCount: 0, requestCorrections: [] };
  switch (state) {
    case "attente":
      return { adaptation: { ...empty, juryStatus: "queued", juryAt: null }, baseChanged: false };
    case "quota":
      return { adaptation: { ...empty, juryStatus: "quota", juryAt: null, juryRetryAt: "2026-11-01T00:00:00Z" }, baseChanged: false };
    case "rien":
      return { adaptation: empty, baseChanged: false };
    case "nouveau":
      return { adaptation: null, baseChanged: false };
    case "change":
      return { adaptation: a, baseChanged: true };
    default:
      return { adaptation: a, baseChanged: false };
  }
}


/** Deux CV déjà adaptés, en démonstration (la liste de Mon CV). */
export function demoAdaptedList(): AdaptedEntry[] {
  return [
    { id: "00000000-0000-4000-8000-00000000d3e0", opportunityId: "op-001", title: "Technology Developer Intern", company: "Nordlys Bank", juryStatus: "done", juryAt: "2026-10-28T09:00:00Z", pdfAt: "2026-10-28T09:20:00Z" },
    { id: "00000000-0000-4000-8000-00000000d3e1", opportunityId: "op-002", title: "Quantitative Research Intern", company: "Harbor Capital", juryStatus: "done", juryAt: "2026-10-30T15:00:00Z", pdfAt: null },
  ];
}
