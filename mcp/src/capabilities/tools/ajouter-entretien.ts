import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import type { Ctx } from "../../core/context.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, depuisDe, ENFANTS_ENTRETIEN, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, isOwner } from "../../kairo/ecritures.js";
import {
  type InterviewRow,
  type LinkApplicationRow,
  type LinkComputation,
  linkApplicationById,
  planLinkFor,
  STEP_LABELS,
  trackedBriefs,
  writeLink,
} from "../../kairo/rattachement.js";
import { aliasGroups, keysOf } from "../../kairo/recandidature.js";
import { companyKey, personText } from "../../kairo/ressources.js";
import {
  exercisesOf,
  INTERVIEW_KINDS,
  insertInterview,
  interviewIdentity,
  interviewsOn,
  OUTCOMES,
  parseInterview,
  titleKey,
} from "../../kairo/saisie.js";
import { inline } from "../../kairo/tiers.js";
import { candidatureRef, stepLabel as columnLabel, confirmer, offerLabel, uuidArg } from "./_ecriture.js";
import { candidatureOf, linkedApplication } from "./_entretiens.js";
import { CAPTURES_HORS_MCP, entretienSaisi, entretienSaisiOf, interviewLabel, outcomeLabel, RIEN_INVENTE } from "./_saisie.js";
import { planTestPasse, type TestClos, testClos, testQuestion, writeTestPasse } from "./_test-passe.js";

const NE_PAS = "Ne pas rattacher";

export default defineTool({
  name: "ajouter_entretien",
  title: "Ajouter un entretien ou un test",
  description:
    "Note un entretien ou un test passé (ou à venir) dans la page Entretiens de Kairo — test en ligne CodeSignal / HackerRank, " +
    "appel de présélection, entretien technique, superday… — exactement comme le formulaire « Ajouter » de l'app. " +
    "Le rattache à une candidature du Pipeline comme le bouton « Rattacher » (étape datée ajoutée au parcours, carte recalculée, " +
    "échéance d'un rendez-vous à venir) : avec `candidature_id` si la personne l'a désignée ; sinon Kairo lui propose LUI-MÊME " +
    "les candidatures de la même entreprise et elle choisit (ne choisis jamais à sa place). Même entreprise + même jour + même " +
    "intitulé (ou même type, sans intitulé) déjà notés : rien n'est ajouté en double, l'outil le dit (complète alors avec `ajouter_exercices` / " +
    "`mettre_a_jour_entretien`). Demande la confirmation avant d'écrire. Énoncés d'un test : appelle ensuite " +
    `\`ajouter_exercices\` avec l'identifiant rendu. ${RIEN_INVENTE} ${CAPTURES_HORS_MCP}`,
  input: z.object({
    entreprise: z.string().trim().min(1).max(200).describe("Nom de l'entreprise, tel que la personne le donne."),
    type: z
      .enum(INTERVIEW_KINDS)
      .describe(
        "online_test = test en ligne (OA, CodeSignal, HackerRank, Codility…) ; phone_screen = appel de présélection ; " +
          "technical = entretien technique ; behavioral = entretien comportemental ; case_study = étude de cas ; " +
          "final_round = superday / dernier tour ; other = autre. Si rien ne l'indique, demande à la personne.",
      ),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "date : AAAA-MM-JJ")
      .describe("Jour du test ou de l'entretien, AAAA-MM-JJ (« hier » = la veille de la date du jour). Inconnu : demande-le."),
    intitule: z
      .string()
      .max(200)
      .optional()
      .describe("Intitulé tel qu'il est donné (« CodeSignal General Coding Assessment », « Tour 2 »). Absent : ne rien mettre."),
    poste: z.string().max(200).optional().describe("Le poste visé, s'il est donné."),
    plateforme: z.string().max(120).optional().describe("CodeSignal, HackerRank, Zoom… s'il est donné."),
    langage: z.string().max(60).optional().describe("Langage utilisé (Python, C++…), s'il est donné."),
    duree_minutes: z.number().int().min(1).max(1440).optional().describe("Durée en minutes, seulement si elle est donnée."),
    resultat: z
      .enum(OUTCOMES)
      .optional()
      .describe(
        "pending = en attente (défaut) ; passed = réussi ; rejected = refusé / échoué ; no_news = sans nouvelles ; cancelled = annulé.",
      ),
    notes: z
      .string()
      .max(20000)
      .optional()
      .describe("Notes de la personne, recopiées. Jamais relues ensuite par le MCP (elles restent dans l'app)."),
    candidature_id: uuidArg("candidature_id")
      .optional()
      .describe("La candidature à laquelle la personne veut le rattacher (rendue par `suivi`). Absente : Kairo propose et elle choisit."),
    sans_candidature: z.boolean().optional().describe("true = la personne ne veut pas le rattacher à une candidature."),
  }),
  output: z.object({
    statut: z
      .enum(["ajoute", "deja_note", "refusee"])
      .describe("deja_note = même entreprise, même jour, même intitulé déjà notés : rien d'écrit ; refusee = rien d'écrit."),
    entretien: entretienSaisi.nullable().describe("L'entretien ajouté, ou celui déjà noté."),
    candidature: candidatureRef.nullable().describe("La candidature rattachée (à son étape après l'ajout), ou null."),
    etape_ajoutee: z.string().nullable().describe("L'étape ajoutée au parcours de la candidature, ou null."),
    colonne_avant: z.string().nullable(),
    echeance_ajoutee: z.boolean(),
    meme_jour: z.array(entretienSaisi).describe("Autres entretiens notés ce jour-là chez cette entreprise (intitulé différent)."),
    exercices_deja_notes: z.number().int().describe("Pour un entretien déjà noté : ses exercices."),
    test_clos: testClos,
    annulation: annulationRef,
    message: z.string(),
  }),
  // Rattaché, il déplace la carte et clôt des échéances (comme `rattacher_entretien`) : destructif au
  // sens MCP (phase 9). Rejouer la même demande ne crée rien de plus (id stable, doublon détecté).
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    if (input.candidature_id && input.sans_candidature) {
      throw new KairoError("entree_invalide", "candidature_id et sans_candidature s'excluent : choisis l'un ou l'autre.");
    }
    const fields = parseInterview({
      company: input.entreprise,
      role: input.poste,
      title: input.intitule,
      kind: input.type,
      heldOn: input.date,
      platform: input.plateforme,
      language: input.langage,
      durationMinutes: input.duree_minutes,
      outcome: input.resultat ?? "pending",
      notes: input.notes,
    });
    const sameDay = await interviewsOn(ctx.db, fields.heldOn);
    if (sameDay === null) throw new KairoError("indisponible", "La page Entretiens n'est pas encore ouverte sur ce compte.");
    const groups = await aliasGroups(ctx.db);
    const keys = new Set(keysOf(fields.company, groups));
    const sameCompany = sameDay.filter((r) => keys.has(companyKey(r.company)));
    const label = interviewLabel({ company: fields.company, kind: fields.kind, held_on: fields.heldOn, title: fields.title });
    const base = {
      candidature: null,
      etape_ajoutee: null,
      colonne_avant: null,
      echeance_ajoutee: false,
      exercices_deja_notes: 0,
      test_clos: null as TestClos,
      annulation: null,
    };

    // ---- déjà noté (même entreprise, même jour, même intitulé — ou un côté sans intitulé et le même type) : rien en double
    const wanted = titleKey(fields.title);
    const dup = sameCompany.find((r) => {
      const t = titleKey(r.title);
      return (t !== "" && t === wanted) || (r.kind === fields.kind && (t === "" || wanted === "" || t === wanted));
    });
    if (dup) return alreadyNoted(ctx, dup, base);
    const meme_jour = sameCompany.map(entretienSaisiOf);
    // Paywall AVANT toute question (y compris « à quelle candidature ? ») : rien à choisir pour un refus (phase 9).
    await assertWriteAccess(ctx.db);

    // ---- la candidature : désignée, ou choisie PAR la personne parmi celles de la même entreprise
    let app: LinkApplicationRow | null = null;
    let sansCandidature = "";
    /** Rattachement choisi PAR la personne dans le formulaire : parmi combien de candidatures. */
    let choisiParmi = 0;
    if (input.candidature_id) {
      app = await linkApplicationById(ctx.db, input.candidature_id);
      if (app.status === "ignored") {
        throw new KairoError(
          "entree_invalide",
          "Cette candidature est mise de côté : remets-la dans ton Pipeline avant d'y rattacher un entretien.",
        );
      }
    } else if (!input.sans_candidature) {
      const cands = (await trackedBriefs(ctx.db)).filter((a) => a.opportunity && keys.has(companyKey(a.opportunity.company)));
      if (cands.length === 0) {
        sansCandidature = `Aucune candidature suivie chez ${inline(fields.company, 120)} : il sera noté sans rattachement.`;
      } else {
        const labels = uniqueLabels(cands.map((a) => `${offerLabel(a.opportunity)} (${columnLabel(a.status)})`));
        const choice = await ctx.input.elicit("candidature", {
          message: `À quelle candidature rattacher « ${label} » ? Kairo ne choisit jamais à ta place.`,
          schema: z.object({
            candidature: z
              .enum([...labels, NE_PAS] as unknown as [string, ...string[]])
              .describe("La candidature de ce test ou de cet entretien."),
          }),
          // Client sans élicitation : la personne choisit dans la conversation, l'assistant rappelle avec son choix.
          choix: [
            ...cands.map((a, i) => ({ libelle: labels[i] ?? offerLabel(a.opportunity), arguments: { candidature_id: a.id } })),
            { libelle: NE_PAS, arguments: { sans_candidature: true } },
          ],
        });
        if (choice.action !== "accept") return refused(meme_jour, base);
        const i = labels.indexOf(choice.content.candidature);
        const picked = i >= 0 ? cands[i] : undefined;
        choisiParmi = cands.length;
        if (picked) app = await linkApplicationById(ctx.db, picked.id);
      }
    }

    // ---- ce que le rattachement écrira (règle de l'app), calculé avant la question
    const identity = interviewIdentity(ctx.user.userId, fields);
    const virtual: InterviewRow = {
      id: identity.id,
      application_id: null,
      company: fields.company,
      role: fields.role,
      title: fields.title,
      kind: fields.kind,
      held_on: fields.heldOn,
    };
    const computed: LinkComputation | null = app
      ? await planLinkFor(ctx.db, { userId: ctx.user.userId, interview: virtual, app, owner: await isOwner(ctx.db), now: ctx.clock.now() })
      : null;
    const linkTo = app && computed?.kind === "plan" ? app : null;
    const plan = computed?.kind === "plan" ? computed.plan : null;
    // Un test en ligne déjà passé : « à passer » se clôt avec le rattachement (règle de l'app).
    const test = linkTo
      ? await planTestPasse(ctx, {
          interview: { ...virtual, outcome: fields.outcome, platform: fields.platform },
          app: linkTo,
          after: plan,
        })
      : null;

    const step = plan ? `${STEP_LABELS[plan.event.step] ?? plan.event.step} du ${plan.event.occurredAt.slice(0, 10)}` : null;
    const after = test?.application.status ?? plan?.application.status ?? app?.status ?? null;
    const details = [
      fields.role ? `poste ${inline(fields.role, 120)}` : null,
      fields.platform ? inline(fields.platform, 60) : null,
      fields.language ? inline(fields.language, 60) : null,
      fields.durationMinutes ? `${fields.durationMinutes} min` : null,
      `résultat ${outcomeLabel(fields.outcome)}`,
      fields.notes ? "tes notes" : null,
    ].filter(Boolean);
    const card =
      app && after && after !== app.status
        ? `la carte passe de ${columnLabel(app.status)} à ${columnLabel(after)}`
        : app
          ? `la carte reste en ${columnLabel(app.status)}`
          : "";
    const question = [
      `Ajouter à tes entretiens « ${label} » (${details.join(" · ")}) ?`,
      linkTo
        ? plan
          ? `Rattaché à « ${offerLabel(linkTo.opportunity)} » : l'étape « ${step} » s'ajoute à son parcours ; ${card}.${
              plan.echeance ? ` Son échéance du ${plan.echeance.dueDay} s'ajoute à la page Échéances.` : ""
            }`
          : `Rattaché à « ${offerLabel(linkTo.opportunity)} » (cette étape est déjà notée ce jour-là dans son parcours : seul le lien s'écrit).`
        : app
          ? `La carte de « ${offerLabel(app.opportunity)} » dépend de son dossier en préparation : l'entretien sera noté SANS rattachement ; rattache-le ensuite depuis sa fiche dans l'app.`
          : sansCandidature || "Sans rattachement à une candidature.",
      test ? testQuestion(test) : "",
      meme_jour.length
        ? `Déjà noté ce jour-là chez ${inline(fields.company, 120)} : ${meme_jour.map((m) => `« ${m.intitule ?? m.type} »`).join(", ")} — celui-ci en est un autre.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    const apercu = [
      { objet: "Tes entretiens", avant: null, apres: `+ ${label}` },
      ...(linkTo ? [{ objet: `Lien de « ${label} »`, avant: null, apres: offerLabel(linkTo.opportunity) }] : []),
      ...(app && after && after !== app.status
        ? [{ objet: offerLabel(app.opportunity), avant: columnLabel(app.status), apres: columnLabel(after) }]
        : []),
      ...(linkTo && plan ? [{ objet: "Parcours de la candidature", avant: null, apres: `+ ${step}` }] : []),
      ...(test ? [{ objet: "Test en ligne à passer", avant: "à passer", apres: "passé" }] : []),
    ];
    if ((await confirmer(ctx, question, apercu)) === "refuse") return refused(meme_jour, base);

    // ---- écritures : l'entretien (lien posé à la création, comme le formulaire), puis l'étape (règle de l'app)
    const created = await insertInterview(ctx.db, { ...identity, fields, applicationId: linkTo?.id ?? null });
    if (!created) return alreadyNoted(ctx, { ...virtual, application_id: linkTo?.id ?? null }, base);
    // Annuler = retirer l'entretien et ce que son rattachement a écrit, tant que rien n'y a été ajouté.
    const journal = new Journal();
    const unite = journal
      .unite(label, "noté", "retiré de tes entretiens")
      .ajout("interview", identity.id, { depuis: await depuisDe(ctx.db, "interview", identity.id), sans_enfants: ENFANTS_ENTRETIEN });
    let written = { etapeAjoutee: false, echeanceAjoutee: false, carteLue: linkTo?.updated_at ?? "" };
    let closed: Awaited<ReturnType<typeof writeTestPasse>> | null = null;
    if (linkTo && (plan || test)) {
      try {
        if (plan)
          written = await writeLink(ctx.db, { userId: ctx.user.userId, interviewId: identity.id, link: null, app: linkTo, plan }, unite);
        if (test) closed = await writeTestPasse(ctx, { app: linkTo, carteLue: written.carteLue, plan: test }, unite);
      } catch (err) {
        if (err instanceof KairoError && err.code === "conflit") {
          throw new KairoError(
            "conflit",
            `L'entretien est noté et rattaché à « ${offerLabel(linkTo.opportunity)} », mais sa candidature vient d'être modifiée ailleurs : ` +
              "relance `rattacher_entretien` pour ajouter son étape au parcours.",
          );
        }
        throw err;
      }
    }
    const annulation = await enregistrer(ctx, "ajouter_entretien", journal);
    ctx.log.info("écriture", { action: "ajouter_entretien", kind: fields.kind, linked: linkTo !== null, step: plan?.event.step ?? null });
    const next = test ? personText(test.application.nextAction, 200) : plan ? personText(plan.application.nextAction, 200) : null;
    const message = [
      `Ajouté à tes entretiens : « ${label} » (résultat : ${outcomeLabel(fields.outcome)}).`,
      choisiParmi
        ? `Kairo t'a proposé ${choisiParmi > 1 ? `${choisiParmi} candidatures` : "ta candidature"} chez ${inline(fields.company, 120)} ; ${
            linkTo ? "tu as choisi celle-ci dans le formulaire" : "tu as choisi de ne pas le rattacher"
          } (l'assistant n'a rien choisi).`
        : "",
      linkTo
        ? plan
          ? `Rattaché à « ${offerLabel(linkTo.opportunity)} » ; étape « ${step} » ajoutée à son parcours ; ${
              after !== linkTo.status
                ? `carte : ${columnLabel(linkTo.status)} → ${columnLabel(after ?? linkTo.status)}`
                : `carte restée en ${columnLabel(linkTo.status)}`
            }.`
          : `Rattaché à « ${offerLabel(linkTo.opportunity)} » (étape déjà notée ce jour-là).`
        : app
          ? "Noté sans rattachement (carte dépendante de son dossier) : rattache-le depuis sa fiche dans l'app."
          : "Sans rattachement à une candidature.",
      closed?.message ?? "",
      next ? `Prochaine action : « ${next} ».` : "",
      written.echeanceAjoutee && plan?.echeance ? `Échéance du ${plan.echeance.dueDay} ajoutée (page Échéances).` : "",
      "Énoncés : `ajouter_exercices` avec cet entretien. Captures : `ajouter_capture`.",
    ];
    return {
      ...base,
      statut: "ajoute" as const,
      entretien: entretienSaisiOf(virtual),
      candidature: linkTo ? candidatureOf(linkTo, after ?? linkTo.status) : null,
      etape_ajoutee: linkTo && plan ? step : null,
      colonne_avant: linkTo ? columnLabel(linkTo.status) : null,
      echeance_ajoutee: written.echeanceAjoutee,
      test_clos: closed?.out ?? null,
      annulation,
      meme_jour,
      message: message.filter(Boolean).join(" "),
    };
  },

  render(out) {
    return `${out.entretien ? `${out.message} · entretien ${out.entretien.id}` : out.message}${annulationTexte(out.annulation)}`;
  },
});

/** Des libellés de choix distincts (deux candidatures au même intitulé : « n° 2 »). */
function uniqueLabels(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((l) => {
    const n = (seen.get(l) ?? 0) + 1;
    seen.set(l, n);
    return n === 1 ? l : `${l} n° ${n}`;
  });
}

function refused(meme_jour: z.infer<typeof entretienSaisi>[], base: Record<string, unknown>) {
  return {
    ...(base as {
      candidature: null;
      etape_ajoutee: null;
      colonne_avant: null;
      echeance_ajoutee: false;
      exercices_deja_notes: number;
      test_clos: null;
      annulation: null;
    }),
    statut: "refusee" as const,
    entretien: null,
    meme_jour,
    message: "Tu n'as pas confirmé : rien n'a été ajouté.",
  };
}

/** Déjà noté : on le dit, avec ce qui reste à faire (exercices, étape manquante) — aucune question, rien d'écrit. */
async function alreadyNoted(
  ctx: Ctx,
  row: { id: string; application_id: string | null; company: string; title: string | null; kind: string; held_on: string },
  base: Record<string, unknown>,
) {
  const [exercises, linked] = await Promise.all([exercisesOf(ctx.db, row.id), linkedApplication(ctx.db, row.application_id)]);
  let missingStep = false;
  if (linked) {
    const computed = await planLinkFor(ctx.db, {
      userId: ctx.user.userId,
      interview: { ...row, role: null },
      app: linked,
      owner: await isOwner(ctx.db),
      now: ctx.clock.now(),
    });
    missingStep = computed.kind === "plan" && computed.plan !== null;
  }
  const label = interviewLabel(row);
  const message = [
    `Déjà noté dans tes entretiens : « ${label} »${exercises.length ? `, avec ${exercises.length} exercice${exercises.length > 1 ? "s" : ""}` : ""}. Rien n'a été ajouté en double.`,
    linked
      ? `Rattaché à « ${offerLabel(linked.opportunity)} »${missingStep ? ", mais son étape manque au parcours : `rattacher_entretien` l'ajoute" : ""}.`
      : "Pas rattaché à une candidature (`rattacher_entretien` pour le faire).",
    "Pour le compléter : `ajouter_exercices` (énoncés), `mettre_a_jour_entretien` (résultat, notes).",
  ];
  return {
    ...(base as { etape_ajoutee: null; colonne_avant: null; echeance_ajoutee: false; test_clos: null; annulation: null }),
    statut: "deja_note" as const,
    entretien: entretienSaisiOf(row),
    candidature: linked ? candidatureOf(linked) : null,
    meme_jour: [],
    exercices_deja_notes: exercises.length,
    message: message.join(" "),
  };
}
