import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { cvRules, type Judge, readJury, readOffer } from "../../kairo/cv.js";
import { shown } from "../../kairo/cv-mask.js";
import { correctionText, JUDGE_LABEL, offerArg, perimeterOf, SEVERITY_MARK, SEVERITY_WORD, stateOf, verdictText } from "./_cv.js";

const STATUS: Record<string, "en_file" | "pret" | "quota" | "en_pause" | "fermee" | "echec"> = {
  queued: "en_file",
  done: "pret",
  quota: "quota",
  cap: "en_pause",
  closed: "fermee",
  error: "echec",
};
const MARK = { bloquant: SEVERITY_MARK.blocking, important: SEVERITY_MARK.important, mineur: SEVERITY_MARK.minor } as const;
const STATE_LABEL: Record<string, string> = {
  a_decider: "à décider",
  a_confirmer: "à confirmer (« Je confirme » ou rien)",
  sans_correction: "sans correction possible",
  gardee: "gardée",
  modifiee: "modifiée",
  ecartee: "écartée",
  remplacee: "écartée (une autre correction de la ligne a été gardée)",
};

const objection = z.object({
  id: z.string().describe("Identifiant (o1, o2…, d1… pour ta demande) : à passer à `decider_jury`."),
  gravite: z.enum(["bloquant", "important", "mineur"]).nullable(),
  ligne: z.string().nullable().describe("La ligne citée mot pour mot, ou null (tout le CV)."),
  pourquoi: z.array(z.string()),
  correction: z.string(),
  etat: z.enum(["a_decider", "a_confirmer", "sans_correction", "gardee", "modifiee", "ecartee", "remplacee"]),
  en_conflit_avec: z.array(z.string()).describe("Corrections d'autres juges sur la même ligne qui ne peuvent pas entrer avec celle-ci."),
  aussi: z
    .array(z.string())
    .describe("Les autres juges qui font la même objection (même ligne, même geste) : une seule décision vaut pour tous."),
});

export default defineTool({
  name: "resultat_jury",
  title: "Mon CV : le résultat du jury",
  description:
    "Lit le jury du CV : sans `offre_id`, le jury SANS offre (contre les cibles de la personne) ; avec, le jury de cette offre. Rend, " +
    "dès qu'il est prêt, le verdict de chaque juge (Filtre ATS, Recruteur 10 secondes, Manager technique) en une phrase, ses " +
    "objections (la ligne citée mot pour mot, la gravité, le pourquoi, UNE correction et son état), puis l'ordre de bataille (les " +
    "corrections les plus rentables d'abord, pour toutes les candidatures ou propres à l'offre / aux cibles). Dit s'il est encore en " +
    "file. Ce résultat est À MONTRER à la personne tel quel : rien ne s'applique sans sa décision (`decider_jury`).",
  input: z.object({ offre_id: offerArg }),
  output: z.object({
    statut: z.enum(["pas_lance", "en_file", "pret", "quota", "en_pause", "fermee", "echec"]),
    perimetre: z.string(),
    juges: z.array(z.object({ juge: z.string(), verdict: z.string(), objections: z.array(objection) })),
    ta_demande: z
      .object({ texte: z.string(), statut: z.string().nullable(), corrections: z.array(objection), restantes: z.number().int() })
      .nullable(),
    ordre_de_bataille: z.array(
      z.object({
        rang: z.number().int(),
        objection: z.string(),
        ligne: z.string().nullable(),
        pourquoi: z.string(),
        portee: z.string().nullable(),
        decidee: z.boolean(),
      }),
    ),
    progression: z.string(),
    application: z.string().nullable().describe("Crible : appliqué à ton CV de base, quand ; offre : état du PDF adapté."),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const offerId = input.offre_id ?? null;
    const offer = offerId ? await readOffer(ctx.db, offerId) : null;
    const row = await readJury(ctx.db, offerId);
    const empty = { juges: [], ta_demande: null, ordre_de_bataille: [], progression: "", application: null };
    if (!row) {
      return {
        statut: "pas_lance" as const,
        perimetre: offerId ? (offer ? `${shown(offer.title)} · ${shown(offer.company)}` : "Offre inconnue") : "Tes cibles",
        ...empty,
      };
    }
    const a = row.adaptation;
    const statut = STATUS[a.juryStatus ?? "error"] ?? "echec";
    const perimetre = perimeterOf(a, offer);
    if (statut !== "pret") return { statut, perimetre, ...empty };
    const all = [...a.objections, ...a.requestCorrections];
    const conflicts = cvRules.conflictsOf(all);
    const lineText = (id: string | null) => (id ? shown(a.base.find((b) => b.id === id)?.text ?? "(ligne retirée)", 300) : null);
    // Sous un Juge : SA gravité et SA raison ; une objection fondue apparaît sous chacun de ses Juges (« aussi »).
    const show = (o: (typeof all)[number], judge?: Judge) => {
      const mine = judge ? o.reasons.filter((r) => r.judge === judge) : o.reasons;
      const severity = (judge && mine[0]?.severity) || o.severity;
      return {
        id: o.id,
        gravite: severity ? SEVERITY_WORD[severity] : null,
        ligne: lineText(o.line),
        pourquoi: (mine.length ? mine : o.reasons).map((r) => shown(r.reason, 420)),
        correction: correctionText(o, a),
        etat: stateOf(o, a),
        en_conflit_avec: (o.line ? (conflicts.get(o.line) ?? []) : []).filter((x) => x.id !== o.id).map((x) => x.id),
        aussi: judge ? o.judges.filter((j): j is Judge => j !== judge && j !== "request").map((j) => JUDGE_LABEL[j]) : [],
      };
    };
    const verdicts = cvRules.verdictsOf(a);
    const juges = (["ats", "recruiter", "manager"] as const).map((j) => {
      const v = verdicts.find((x) => x.judge === j);
      return {
        juge: JUDGE_LABEL[j],
        verdict: verdictText(v?.said ?? null, v?.worst ?? null),
        objections: a.objections.filter((o) => o.judges.includes(j)).map((o) => show(o, j)),
      };
    });
    const scopeLabel = { everywhere: "Toutes tes candidatures", here: a.scope === "base" ? "Tes cibles" : "Cette offre" } as const;
    const p = cvRules.progressOf(a);
    const applied =
      a.scope === "base"
        ? a.appliedAt
          ? `Appliqué à ton CV de base le ${a.appliedAt.slice(0, 10)}.`
          : null
        : a.pdfAt
          ? `PDF adapté composé le ${a.pdfAt.slice(0, 10)}.`
          : null;
    return {
      statut,
      perimetre,
      juges,
      ta_demande:
        a.request || a.requestCorrections.length
          ? {
              texte: shown(a.request, 2000),
              statut: a.requestStatus,
              corrections: a.requestCorrections.map((o) => show(o)),
              restantes: Math.max(0, 2 - a.requestCount),
            }
          : null,
      ordre_de_bataille: cvRules.battleOf(a).map((b, i) => ({
        rang: i + 1,
        objection: b.objection.id,
        ligne: lineText(b.objection.line),
        pourquoi: shown(b.why, 300),
        portee: b.scope ? scopeLabel[b.scope] : null,
        decidee: b.decided,
      })),
      progression: `${p.decided} décidée${p.decided > 1 ? "s" : ""} sur ${p.total}`,
      application: applied,
    };
  },

  render(out) {
    if (out.statut === "pas_lance") return `Pas encore de jury (${out.perimetre}). Lance-le avec \`lancer_jury\`.`;
    if (out.statut === "en_file")
      return `Le jury lit ton CV (${out.perimetre}) : une à deux minutes. Relis avec \`resultat_jury\` ensuite.`;
    if (out.statut !== "pret") {
      const why = {
        quota: "quota du mois atteint",
        en_pause: "le jury est en pause pour tout Kairo",
        fermee: "le jury n'est pas ouvert sur ton compte",
        echec: "le jury n'a pas pu lire ton CV : relance-le",
      }[out.statut];
      return `Pas de résultat (${out.perimetre}) : ${why}.`;
    }
    const block = (o: z.infer<typeof objection>) => {
      const sev = o.gravite ? `${MARK[o.gravite]} ` : "";
      const conflict = o.en_conflit_avec.length ? ` — en conflit avec ${o.en_conflit_avec.join(", ")}` : "";
      const also = o.aussi.length ? ` (aussi : ${o.aussi.join(", ")})` : "";
      return [
        `  ${o.id} · ${sev}« ${o.ligne ?? "tout le CV"} »${also}`,
        ...o.pourquoi.map((r) => `     Pourquoi : ${r}`),
        `     Correction : ${o.correction}`,
        `     État : ${STATE_LABEL[o.etat]}${conflict}`,
      ].join("\n");
    };
    const judges = out.juges.map((j) => [`${j.juge} : ${j.verdict}`, ...j.objections.map(block)].join("\n"));
    const request = out.ta_demande
      ? [`Ta demande : « ${out.ta_demande.texte} »`, ...out.ta_demande.corrections.map(block)].join("\n")
      : null;
    const battle = out.ordre_de_bataille.length
      ? [
          "Ordre de bataille (le plus rentable d'abord) :",
          ...out.ordre_de_bataille.map(
            (b) =>
              `  ${b.rang}. ${b.objection} « ${b.ligne ?? "tout le CV"} »${b.portee ? ` [${b.portee}]` : ""}${b.pourquoi ? ` — ${b.pourquoi}` : ""}${b.decidee ? " ✓" : ""}`,
          ),
        ].join("\n")
      : null;
    return [
      `Jury — ${out.perimetre}`,
      "",
      judges.join("\n\n"),
      request ? `\n${request}` : "",
      battle ? `\n${battle}` : "",
      `\n${out.progression}.${out.application ? ` ${out.application}` : ""} Rien ne s'applique sans ta décision.`,
    ]
      .filter(Boolean)
      .join("\n");
  },
});
