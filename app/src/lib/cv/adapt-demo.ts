/**
 * « Mon CV » adapté, sans base (démonstration, développement local) : le CV FICTIF de la
 * démonstration de Mon CV et un jury tel que le worker l'écrirait. Rien n'est enregistré.
 */
import type { Adaptation, BaseLine, Objection } from "./adapt";
import { demoCv } from "./demo";

export function demoAdaptation(opportunityId: string): Adaptation {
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
        { judge: "recruiter", reason: "Ton projet le plus proche du poste arrive après le stage : il doit venir en premier." },
        { judge: "manager", reason: "C'est la ligne que je creuserai : mets-la en avant." },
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
    id: "00000000-0000-4000-8000-00000000d3e0",
    opportunityId,
    base,
    baseAt: new Date().toISOString(),
    juryStatus: "done",
    juryAt: new Date().toISOString(),
    juryRetryAt: null,
    objections,
    request: "",
    requestStatus: null,
    requestCount: 0,
    requestCorrections: [],
    decisions: {},
    manual: [],
    header: { name: "Camille Martin", contacts: ["camille.martin@example.org", "github.com/camille-martin"] },
    pdfAt: null,
    pdfDigest: null,
  };
}
