import { createHash } from "node:crypto";
import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid } from "../../kairo/ecritures.js";
import { interviewById } from "../../kairo/rattachement.js";
import {
  CAPTURE_MAX_BYTES,
  CAPTURE_MIMES,
  type CaptureMime,
  capturePath,
  captureProblem,
  capturesOf,
  exerciseById,
  forgetCapture,
  insertCapture,
  mcpImportKey,
  sniffImage,
  uploadCapture,
} from "../../kairo/saisie.js";
import { inline } from "../../kairo/tiers.js";
import { confirmer, uuidArg } from "./_ecriture.js";
import { interviewLabel } from "./_saisie.js";

/** Une image de 5 Mo en base64 (4 caractères pour 3 octets), plus un éventuel préfixe `data:`. */
const BASE64_MAX = Math.ceil(CAPTURE_MAX_BYTES / 3) * 4 + 64;
const TYPE_LABEL: Record<CaptureMime, string> = { "image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WebP" };
const PAS_DISPONIBLE = "La page Entretiens n'est pas encore ouverte sur ce compte.";
const CAPTURE_HORS_STDIO =
  "Le MCP en ligne n'a pas accès aux fichiers de ton compte : ajoute cette capture depuis l'app (Entretiens › la fiche › Captures), ou avec le MCP local.";

/** Le base64 de l'image (préfixe `data:` et blancs admis) → ses octets ; un texte qui n'en est pas → refusé. */
function decode(raw: string): { bytes: Uint8Array; declared: string | null } {
  const m = raw.trim().match(/^data:([a-z/+.-]+);base64,(.*)$/is);
  const body = (m ? m[2] : raw).replace(/\s+/g, "");
  if (!body || !/^[A-Za-z0-9+/]+={0,2}$/.test(body) || body.length % 4 === 1) {
    throw new KairoError("entree_invalide", "image_base64 n'est pas du base64 : envoie le contenu de l'image encodé en base64.");
  }
  return { bytes: new Uint8Array(Buffer.from(body, "base64")), declared: m ? m[1].toLowerCase() : null };
}

const octets = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`;

export default defineTool({
  name: "ajouter_capture",
  title: "Ajouter une capture à un entretien",
  description:
    "Ajoute une capture d'écran (image PNG, JPEG ou WebP de 5 Mo au plus, en base64) à un entretien noté dans Kairo, ou à l'un de " +
    "ses exercices, comme « Ajouter une capture » dans sa fiche : l'image va dans les captures PRIVÉES du compte, avec sa légende. " +
    "Le type est lu dans les octets de l'image (pas dans son nom) ; la même image déjà ajoutée à cet entretien ne l'est pas deux " +
    "fois. Demande la confirmation avant d'écrire. Ne l'envoie QUE si la personne a fourni l'image et demandé de la garder ; " +
    "l'image n'est jamais relue ni renvoyée par le MCP (elle se regarde dans l'app). L'entretien : `entretiens` ou " +
    "`ajouter_entretien` ; l'exercice : `ajouter_exercices`. Possible avec le MCP local (session du compte) ; le MCP en ligne n'a " +
    "aucun accès aux fichiers du compte et le dit.",
  input: z.object({
    entretien_id: uuidArg("entretien_id").describe("Identifiant de l'entretien (rendu par `entretiens` ou `ajouter_entretien`)."),
    exercice_id: uuidArg("exercice_id")
      .optional()
      .describe("L'exercice de cet entretien que la capture illustre (rendu par `ajouter_exercices`). Absent : la capture de l'entretien."),
    image_base64: z
      .string()
      .min(16)
      .max(BASE64_MAX)
      .describe("Le contenu de l'image encodé en base64 (préfixe « data:image/png;base64, » admis). 5 Mo au plus une fois décodée."),
    type: z
      .enum(CAPTURE_MIMES)
      .optional()
      .describe("Le type annoncé de l'image, s'il est connu ; il doit être celui de son contenu (sinon refus)."),
    legende: z.string().trim().min(1).max(200).optional().describe("Légende donnée par la personne (« Énoncé Q2 »), sinon rien."),
  }),
  output: z.object({
    statut: z.enum(["ajoutee", "deja_la", "refusee"]).describe("deja_la = la même image est déjà dans cet entretien : rien d'écrit."),
    capture: z
      .object({
        id: z.string(),
        entretien_id: z.string(),
        exercice_id: z.string().nullable(),
        type: z.enum(CAPTURE_MIMES),
        octets: z.number().int(),
        empreinte: z.string().describe("SHA-256 de l'image (hex)."),
        legende: z.string().nullable(),
      })
      .nullable(),
    entretien: z.string().describe("« Entreprise — type du AAAA-MM-JJ »."),
    annulation: annulationRef,
    message: z.string(),
  }),
  // Ajout seulement ; la même image rejouée ne crée rien de plus (empreinte, id stable).
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  // En HTTP, l'outil n'est même pas listé (phase 9) : un client en ligne ne propose pas d'envoyer une
  // image qu'on refuserait (et qu'un corps > 1 Mo ferait échouer avant tout message lisible).
  transports: ["stdio-session"],
  unavailable: CAPTURE_HORS_STDIO,

  async run(ctx, input) {
    // Le MCP en ligne n'a aucun droit sur les fichiers du compte (rôle `kairo_mcp`, docs/s3.md) : refusé
    // avant tout. Le moteur le refuse déjà (`transports`) ; gardé ici en défense en profondeur.
    if (ctx.user.via !== "stdio-session") throw new KairoError("indisponible", CAPTURE_HORS_STDIO);
    const { bytes, declared } = decode(input.image_base64);
    const sniffed = sniffImage(bytes.slice(0, 12));
    // La règle de l'app (`captureProblem`) : le type annoncé doit être celui du contenu ; 5 Mo au plus.
    const announced = input.type ?? declared ?? sniffed ?? "inconnu";
    const problem = captureProblem({ name: "L'image", size: bytes.length, type: announced }, bytes.slice(0, 12));
    if (problem || !sniffed) throw new KairoError("entree_invalide", problem ?? "« L'image » n'est pas une image JPG, PNG ou WebP.");
    const mime = sniffed;

    const interview = await interviewById(ctx.db, input.entretien_id);
    const exercise = input.exercice_id ? await exerciseById(ctx.db, input.exercice_id) : null;
    if (exercise && exercise.interview_id !== interview.id) {
      throw new KairoError("entree_invalide", "Cet exercice n'appartient pas à cet entretien.");
    }
    const existing = await capturesOf(ctx.db, interview.id);
    if (existing === null) throw new KairoError("indisponible", PAS_DISPONIBLE);
    const label = interviewLabel(interview);
    const where = exercise ? `${label} › exercice « ${inline(exercise.title, 120)} »` : label;
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const id = stableUuid(ctx.user.userId, "ajouter_capture", interview.id, sha256);
    const caption = input.legende ?? null;
    const out = (statut: "ajoutee" | "deja_la", exerciceId: string | null) => ({
      id,
      entretien_id: interview.id,
      exercice_id: exerciceId,
      type: mime,
      octets: bytes.length,
      empreinte: sha256,
      legende: caption,
      statut,
    });

    // La même image déjà gardée dans cet entretien (empreinte) : rien en double — sauf une ligne
    // de ce même appel restée sans image (panne), que l'on termine.
    const same = existing.find((c) => c.sha256 === sha256);
    if (same && same.id !== id) {
      const { statut: _s, ...capture } = out("deja_la", same.exercise_id);
      return {
        statut: "deja_la" as const,
        capture: { ...capture, id: same.id },
        entretien: label,
        annulation: null,
        message: `Cette image est déjà dans les captures de « ${label} » : rien n'a été ajouté.`,
      };
    }

    await assertWriteAccess(ctx.db);
    const question = `Ajouter cette capture (${TYPE_LABEL[mime]}, ${octets(bytes.length)}) à « ${where} »${caption ? `, légende « ${inline(caption, 120)} »` : ""} ? Elle va dans tes captures privées.`;
    const apercu = [{ objet: `Captures de « ${where} »`, avant: null, apres: `+ ${TYPE_LABEL[mime]}, ${octets(bytes.length)}` }];
    if ((await confirmer(ctx, question, apercu)) === "refuse") {
      return {
        statut: "refusee" as const,
        capture: null,
        entretien: label,
        annulation: null,
        message: "Tu n'as pas confirmé : rien n'a été ajouté.",
      };
    }

    const path = capturePath(ctx.user.userId, interview.id, id, mime);
    const position = Math.min(
      999,
      existing.reduce((max, c) => (Number.isInteger(c.position) ? Math.max(max, c.position + 1) : max), 0),
    );
    const created = await insertCapture(ctx.db, {
      id,
      importKey: mcpImportKey("capture", interview.id, sha256),
      path,
      interviewId: interview.id,
      exerciseId: exercise?.id ?? null,
      mime,
      bytes: bytes.length,
      sha256,
      caption,
      position,
    });
    // La ligne d'abord (la base fixe le chemin), l'image ensuite ; une image refusée → la ligne est retirée.
    let uploaded: "ok" | "already";
    try {
      uploaded = await uploadCapture(ctx.db, path, bytes, mime);
    } catch (err) {
      if (created) await forgetCapture(ctx.db, id);
      throw err;
    }
    ctx.log.info("écriture", { action: "ajouter_capture", mime, bytes: bytes.length, exercise: exercise !== null, replay: !created });
    // Rejeu complet (ligne et image déjà là) : rien de nouveau ; ligne restée sans image : terminée.
    const replay = !created && uploaded === "already";
    // Annuler = retirer l'image et sa ligne, tant que sa légende ou son exercice n'ont pas changé.
    const journal = new Journal();
    if (!replay) {
      journal
        .unite(`Capture (${TYPE_LABEL[mime]})`, `dans « ${where} »`, "retirée")
        .ajout("interview_file", id, { ecrit: { storage_path: path, sha256, caption, exercise_id: exercise?.id ?? null }, fichier: path });
    }
    const annulation = await enregistrer(ctx, "ajouter_capture", journal);
    const { statut: _s, ...capture } = out(replay ? "deja_la" : "ajoutee", same?.exercise_id ?? exercise?.id ?? null);
    return {
      statut: replay ? ("deja_la" as const) : ("ajoutee" as const),
      capture,
      entretien: label,
      annulation,
      message: replay
        ? `Cette image est déjà dans les captures de « ${label} » : rien n'a été ajouté.`
        : `Capture ajoutée à « ${where} » (${TYPE_LABEL[mime]}, ${octets(bytes.length)}) : elle se regarde dans l'app, sur la fiche de l'entretien.`,
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
