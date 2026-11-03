/**
 * Aide commune aux outils « Mon CV » (refonte du 02/11) — fichier privé du dossier (`_*.ts` : jamais
 * chargé comme capacité). Les libellés sont ceux de l'app (docs/cv-jury/COPY.md, docs/cv-v3/COPY.md).
 */
import { z } from "zod";
import { KairoError } from "../../core/errors.js";
import { type Adaptation, cvRules, type Judge, type Objection, type Severity } from "../../kairo/cv.js";
import { shown } from "../../kairo/cv-mask.js";
import { uuidArg } from "./_ecriture.js";

export const JUDGE_LABEL: Record<Judge, string> = {
  ats: "Filtre ATS",
  recruiter: "Recruteur, 10 secondes",
  manager: "Manager technique",
  request: "Ta demande",
};
export const SEVERITY_WORD: Record<Severity, "bloquant" | "important" | "mineur"> = {
  blocking: "bloquant",
  important: "important",
  minor: "mineur",
};
export const SEVERITY_MARK: Record<Severity, string> = { blocking: "🔴 Bloquant", important: "🟠 Important", minor: "🟡 Mineur" };
const VERDICT_OF: Record<Severity | "none", string> = {
  blocking: "Te rejetterait en l'état.",
  important: "Hésiterait.",
  minor: "Passerait, à des détails près.",
  none: "Rien à redire.",
};

export const offerArg = uuidArg("offre_id")
  .optional()
  .describe(
    "L'offre (identifiant rendu par `suivi`, `chercher`, `meilleures_offres`…). Absent : le jury SANS offre, contre les cibles de la personne (le « crible »).",
  );

export const confirmationArg = z
  .literal(true)
  .describe("Confirmation explicite de la personne, dans l'appel : `true` seulement après qu'elle a dit oui à CE changement.");

/** Le périmètre d'un jury, en mots. */
export function perimeterOf(a: Adaptation, offer: { title: string; company: string } | null): string {
  if (a.scope === "base") {
    const t = cvRules.targetsSummary(a.targets);
    return t ? `Tes cibles : ${t}` : "Sans cibles dites : les postes que ton CV décrit";
  }
  return offer ? `${shown(offer.title)} · ${shown(offer.company)}` : "Une offre retirée de ton catalogue";
}

/** Le verdict d'un Juge : sa phrase, sinon celle de sa Gravité la plus haute. */
export function verdictText(said: string | null, worst: Severity | null): string {
  return said ?? VERDICT_OF[worst ?? "none"];
}

export type ObjectionState = "a_decider" | "a_confirmer" | "sans_correction" | "gardee" | "modifiee" | "ecartee" | "remplacee";

export function stateOf(o: Objection, a: Adaptation): ObjectionState {
  const d = a.decisions[o.id];
  if (d?.replacedBy) return "remplacee";
  if (d?.choice === "dismiss") return "ecartee";
  if (d?.choice === "edit") return "modifiee";
  if (d?.choice === "keep" && cvRules.isDecided(o, d)) return "gardee";
  const tray = cvRules.trayOf(o);
  return tray === "none" ? "sans_correction" : tray === "confirm" ? "a_confirmer" : "a_decider";
}

const DROPPED: Record<string, string> = {
  number: "elle ajoutait un chiffre qu'aucune de tes sources ne donne",
  skill: "elle ajoutait une compétence que rien dans ton CV ne prouve",
  link: "elle ajoutait un lien qu'aucune source ne donne",
  grade: "elle touchait à une note scolaire",
  move: "le déplacement mettait une puce hors de son entrée, ou une entrée au milieu des puces d'une autre",
  contact: "elle touchait à une coordonnée",
};

/** La correction proposée, en une phrase : le geste et le texte. */
export function correctionText(o: Objection, a: Adaptation): string {
  const c = o.correction;
  if (!c)
    return o.dropped
      ? `Aucune correction honnête possible : ${DROPPED[o.dropped.why] ?? "elle inventait"}.`
      : "Aucune correction proposée.";
  if (c.action === "remove") return "Retirer la ligne.";
  if (c.action === "move") {
    const anchor = a.base.find((b) => b.id === (c.before ?? c.after));
    const where = c.before ? "avant" : "après";
    return `${c.scope === "section" ? "Déplacer toute la rubrique" : "Déplacer la ligne"} ${where} « ${shown(anchor?.text ?? "?", 80)} ».`;
  }
  const unsourced = c.unsourced?.length ? ` (à confirmer : ${c.unsourced.join(", ")})` : "";
  return `${c.action === "clarify" ? "Préciser" : "Reformuler"} : « ${shown(c.text ?? "", 400)} »${unsourced}.`;
}

/** Le premier Juge (dans l'ordre du jury) qui porte une Objection : sous lui qu'elle se range. */
export const firstJudge = (o: Objection): Judge =>
  (["ats", "recruiter", "manager", "request"] as const).find((j) => o.judges.includes(j)) ?? "request";

/** Une décision sans abonnement ni jury lu n'a pas lieu d'être : dit tout de suite. */
export function requireRead(a: Adaptation): void {
  if (a.juryStatus === "queued") throw new KairoError("conflit", "Le jury lit encore ton CV : attends son résultat (`resultat_jury`).");
}
