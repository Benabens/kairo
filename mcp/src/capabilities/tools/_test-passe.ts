/**
 * La règle « test passé » de l'app (`app/src/lib/interviews/outcome.ts`, copiée par `sync:link`) dans
 * les outils `ajouter_entretien`, `rattacher_entretien` et `mettre_a_jour_entretien` : quand un test
 * en ligne rattaché est derrière la personne (date passée, ou résultat donné ; jamais « annulé »),
 * l'étape « Test en ligne passé » s'ajoute au parcours, la carte se recalcule (« à passer » est clos)
 * et les échéances de CE test sont marquées faites — jamais supprimées, réversibles depuis l'app
 * (Retirer l'étape ; décocher l'échéance). Calculé AVANT la question, écrit après elle.
 */
import { z } from "zod";
import type { Ctx } from "../../core/context.js";
import type { UniteJournal } from "../../kairo/annulation.js";
import { isOwner } from "../../kairo/ecritures.js";
import {
  type LinkApplicationRow,
  type LinkPlan,
  planTestDoneFor,
  type TestDonePlan,
  testDoneSummary,
  writeTestDone,
} from "../../kairo/rattachement.js";
import { personText } from "../../kairo/ressources.js";

export const testClos = z
  .object({
    etape: z.string().describe("L'étape ajoutée au parcours (« Test en ligne passé du 2026-10-29 »)."),
    prochaine_action: z.string().nullable(),
    echeances_closes: z.number().int().describe("Échéances de ce test marquées faites (jamais supprimées)."),
    echeances_a_cocher: z.number().int().describe("Plusieurs tests possibles : échéances laissées ouvertes, à cocher par la personne."),
  })
  .nullable()
  .describe("Test en ligne rattaché et passé : « à passer » clos sur la candidature (règle de l'app). null = rien à clore.");

export type TestClos = z.infer<typeof testClos>;

/** Ce que la règle écrirait ; `null` aussi quand la carte dépend d'un dossier en préparation (à faire dans l'app). */
export async function planTestPasse(
  ctx: Ctx,
  input: {
    interview: { id: string; kind: string; held_on: string; title: string | null; outcome: string; platform: string | null };
    app: LinkApplicationRow;
    after?: LinkPlan | null;
  },
): Promise<TestDonePlan | null> {
  const computed = await planTestDoneFor(ctx.db, {
    userId: ctx.user.userId,
    interview: input.interview,
    app: input.app,
    owner: await isOwner(ctx.db),
    now: ctx.clock.now(),
    after: input.after,
  });
  return computed.kind === "plan" ? computed.plan : null;
}

/** La phrase de la question : ce qui sera clos. */
export function testQuestion(plan: TestDonePlan): string {
  const n = plan.close.length;
  return [
    `Le test est passé : l'étape « Test en ligne passé » s'ajoute à son parcours et « Test en ligne à passer » se clôt (prochaine action : « ${personText(plan.application.nextAction, 200) ?? "—"} »).`,
    n ? ` ${n > 1 ? `${n} échéances de ce test seront marquées faites` : "L'échéance de ce test sera marquée faite"} (pas supprimée).` : "",
    plan.ambiguous ? ` ${plan.ambiguous} échéances de test à des dates différentes restent ouvertes : Kairo ne choisit pas laquelle.` : "",
  ].join("");
}

export async function writeTestPasse(
  ctx: Ctx,
  input: { app: LinkApplicationRow; carteLue: string; plan: TestDonePlan },
  journal?: UniteJournal,
): Promise<{ out: NonNullable<TestClos>; message: string }> {
  const written = await writeTestDone(ctx.db, { ...input, now: ctx.clock.now() }, journal);
  ctx.log.info("écriture", { action: "test_passe", closed: written.echeancesCloses, ambiguous: input.plan.ambiguous });
  const out = {
    etape: `Test en ligne passé du ${input.plan.event.occurredAt.slice(0, 10)}`,
    prochaine_action: personText(input.plan.application.nextAction, 200),
    echeances_closes: written.echeancesCloses,
    echeances_a_cocher: input.plan.ambiguous,
  };
  return { out, message: testDoneSummary({ close: Array(written.echeancesCloses).fill(""), ambiguous: input.plan.ambiguous }) };
}
