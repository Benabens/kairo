"use server";

/**
 * « Mon CV » adapté à une offre — actions serveur : lire l'Adaptation, lancer le jury, la Demande
 * en plus, enregistrer les décisions, l'en-tête, composer le PDF adapté, le retirer.
 *
 * Toujours sous la session du compte (RLS et droits de la 179). Vercel n'appelle aucun modèle :
 * le jury passe par la file (`cv_jury`). Le PDF se compose ici, sans modèle. Sans compte
 * (démonstration, accès local sans connexion) : un jury fictif, rien n'est écrit.
 * Rien du CV ni de l'en-tête dans un journal.
 */
import { logEvent } from "../log";
import { rateLimit, retryDelayLabel } from "../rate-limit";
import { adaptedVersion, digestOf, effectiveCorrections, parseAdaptation, parseTargets, type Adaptation, type Header, type Targets } from "./adapt";
import {
  applyReview,
  deleteAdaptation,
  headerFromProfile,
  pdfLink,
  readAdaptation,
  readAdaptationById,
  readAdaptations,
  readAdaptedOffers,
  readBaseNow,
  readLastRevision,
  readOffer,
  readReview,
  requestJury,
  requestMore,
  requestReview,
  revertRevision,
  saveChoices,
  saveHeader,
  storePdf,
  type AdaptedEntry,
  type Revision,
} from "./adapt-db";
import { DEMO_STATES, demoAdaptation, demoAdaptedList, demoVariant, type DemoState } from "./adapt-demo";
import { isUuid } from "./db";
import { composePdf, TooLong } from "./pdf";
import { cvAccount as account, cvFailed, type CvAccount, type Done } from "./server";

export type AdaptMode = "db" | "demo" | "closed";
/** Ce que le jury lit : une offre, ou les Cibles de la personne (le Crible, 198). */
export type JuryTarget = { kind: "offer"; opportunityId: string } | { kind: "base" };
export type AdaptLoad =
  | {
      ok: true;
      mode: AdaptMode;
      offer: { title: string; company: string } | null;
      adaptation: Adaptation | null;
      baseCount: number;
      baseChanged: boolean;
      headerDefault: Header;
      /** Le Crible : les Cibles d'aujourd'hui (avant tout jury), et la dernière application au CV de base. */
      targetsNow: Targets | null;
      revision: Revision | null;
    }
  | { ok: false; error: string };
const failed = (err: unknown, fallback: string) => cvFailed(err, fallback, "cv.adapt.failed");

/** Le jury a-t-il lu une autre version du CV de base que celle d'aujourd'hui ? */
function changedSince(adaptation: Adaptation | null, now: { id: string; text: string }[]): boolean {
  if (!adaptation || adaptation.base.length === 0) return false;
  const key = (lines: { id: string; text: string }[]) => lines.map((l) => `${l.id}\u0000${l.text}`).join("\u0001");
  return key(adaptation.base) !== key(now);
}

/** `demo` : l'état montré en démonstration (sans compte seulement ; ignoré sinon). */
export async function loadAdaptation(opportunityId: string, demo?: string): Promise<AdaptLoad> {
  try {
    const me = await account();
    if (!me) {
      const offer = { title: "Technology Developer Intern", company: "Nordlys Bank" };
      const state: DemoState = DEMO_STATES.includes(demo as DemoState) ? (demo as DemoState) : "jury";
      const { adaptation, baseChanged } = demoVariant(String(opportunityId), state);
      return { ok: true, mode: "demo", offer, adaptation, baseCount: 10, baseChanged, headerDefault: { name: "Camille Martin", contacts: [] }, targetsNow: null, revision: null };
    }
    const [read, now, header, offer] = await Promise.all([
      readAdaptation(me.sb, String(opportunityId)),
      readBaseNow(me.sb),
      headerFromProfile(me.sb, me.userId).catch(() => ({ name: "", contacts: [] })),
      readOffer(me.sb, String(opportunityId)),
    ]);
    if (!read.available) return { ok: true, mode: "closed", offer, adaptation: null, baseCount: now.length, baseChanged: false, headerDefault: header, targetsNow: null, revision: null };
    return { ok: true, mode: "db", offer, adaptation: read.adaptation, baseCount: now.length, baseChanged: changedSince(read.adaptation, now), headerDefault: header, targetsNow: null, revision: null };
  } catch (err) {
    return failed(err, "L'adaptation n'a pas pu être lue. Recharge la page.");
  }
}

/** Les Cibles d'aujourd'hui (profil, entreprises rêve et cible), comme la base les copiera. */
async function targetsNow(me: CvAccount): Promise<Targets> {
  const [profile, companies] = await Promise.all([
    me.sb.from("profile").select("headline,keywords").order("created_at").limit(1).maybeSingle(),
    me.sb.from("company_target").select("company,tier,position").order("tier").order("position").limit(60),
  ]);
  return parseTargets({ headline: profile.data?.headline ?? "", keywords: profile.data?.keywords ?? [], companies: companies.data ?? [] });
}

/** Le Crible (jury sans offre, contre les Cibles) : `demo` comme pour une offre. */
export async function loadReview(demo?: string): Promise<AdaptLoad> {
  try {
    const me = await account();
    if (!me) {
      const state: DemoState = DEMO_STATES.includes(demo as DemoState) ? (demo as DemoState) : "jury";
      const { adaptation, baseChanged } = demoVariant("", state, "base");
      return { ok: true, mode: "demo", offer: null, adaptation, baseCount: 10, baseChanged, headerDefault: { name: "", contacts: [] }, targetsNow: demoAdaptation("", "base").targets, revision: null };
    }
    const [read, now, targets, revision] = await Promise.all([readReview(me.sb), readBaseNow(me.sb), targetsNow(me).catch(() => parseTargets({})), readLastRevision(me.sb)]);
    const empty: Header = { name: "", contacts: [] };
    if (!read.available) return { ok: true, mode: "closed", offer: null, adaptation: null, baseCount: now.length, baseChanged: false, headerDefault: empty, targetsNow: targets, revision: null };
    // Appliqué : le CV de base a changé PARCE QUE le Crible y est entré — ce n'est pas un « CV changé depuis ».
    const changed = changedSince(read.adaptation, now) && !read.adaptation?.appliedAt;
    return { ok: true, mode: "db", offer: null, adaptation: read.adaptation, baseCount: now.length, baseChanged: changed, headerDefault: empty, targetsNow: targets, revision };
  } catch (err) {
    return failed(err, "Le jury n'a pas pu être lu. Recharge la page.");
  }
}

export async function loadJury(target: JuryTarget, demo?: string): Promise<AdaptLoad> {
  return target.kind === "base" ? loadReview(demo) : loadAdaptation(target.opportunityId, demo);
}

export async function startJuryFor(target: JuryTarget): Promise<AdaptLoad> {
  if (target.kind === "offer") return startJuryAction(target.opportunityId);
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration ne lance pas de jury." };
    await requestReview(me.sb);
    logEvent("info", "cv.review.requested", {});
    return loadReview();
  } catch (err) {
    return failed(err, "Le jury n'a pas pu être lancé. Réessaie.");
  }
}

export type ApplyResult = { ok: true; load: AdaptLoad } | { ok: false; error: string };

/** « Appliquer à mon CV de base » : la version que la base tient, une Révision pour revenir. */
export async function applyReviewAction(adaptationId: string): Promise<ApplyResult> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration ne change pas de CV." };
    await applyReview(me.sb, String(adaptationId));
    logEvent("info", "cv.review.applied", {});
    return { ok: true, load: await loadReview() };
  } catch (err) {
    return failed(err, "Ton CV de base n'a pas été changé. Réessaie.");
  }
}

export type RevertResult = { ok: true; restored: number; kept: number } | { ok: false; error: string };

export async function revertRevisionAction(revisionId: string): Promise<RevertResult> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration ne change pas de CV." };
    const got = await revertRevision(me.sb, String(revisionId));
    logEvent("info", "cv.review.reverted", { restored: got.restored, kept: got.kept });
    return { ok: true, ...got };
  } catch (err) {
    return failed(err, "L'application n'a pas été annulée. Réessaie.");
  }
}

/** Les CV déjà adaptés à une offre (liste de Mon CV). */
export async function adaptationsListAction(): Promise<AdaptedEntry[]> {
  try {
    const me = await account();
    if (!me) return demoAdaptedList();
    return await readAdaptations(me.sb);
  } catch {
    return [];
  }
}

export async function startJuryAction(opportunityId: string): Promise<AdaptLoad> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration ne lance pas de jury." };
    await requestJury(me.sb, String(opportunityId));
    logEvent("info", "cv.jury.requested", {});
    return loadAdaptation(opportunityId);
  } catch (err) {
    return failed(err, "Le jury n'a pas pu être lancé. Réessaie.");
  }
}

export async function requestMoreAction(adaptationId: string, text: string): Promise<Done> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration n'envoie rien à l'IA." };
    await requestMore(me.sb, String(adaptationId), String(text ?? ""));
    logEvent("info", "cv.jury.more", {});
    return { ok: true };
  } catch (err) {
    return failed(err, "La demande n'est pas partie. Réessaie.");
  }
}

async function write(op: (me: CvAccount) => Promise<void>, fallback: string): Promise<Done> {
  try {
    const me = await account();
    if (!me) return { ok: true }; // démonstration : l'écran garde le geste en mémoire
    await op(me);
    return { ok: true };
  } catch (err) {
    return failed(err, fallback);
  }
}

export async function saveChoicesAction(adaptationId: string, decisions: unknown, manual: unknown): Promise<Done> {
  return write((me) => saveChoices(me.sb, String(adaptationId), decisions, manual), "Ta décision n'a pas été enregistrée. Réessaie.");
}

export async function saveHeaderAction(adaptationId: string, header: unknown): Promise<Done> {
  return write(async (me) => void (await saveHeader(me.sb, String(adaptationId), header)), "L'en-tête n'a pas été enregistré. Réessaie.");
}

function parsedDemo(demo: { decisions: unknown; manual: unknown; header: unknown } | undefined): Partial<Adaptation> {
  if (!demo) return {};
  const parsed = parseAdaptation({ decisions: demo.decisions, manual: demo.manual, header: demo.header });
  return { decisions: parsed.decisions, manual: parsed.manual, header: parsed.header };
}

export type PdfResult = { ok: true; url: string; digest: string } | { ok: false; error: string; overflow?: number };

/**
 * Compose le PDF de la Version adaptée telle que la base la tient (décisions et corrections, jamais
 * celles de l'écran), avec l'en-tête que l'écran montre (enregistré d'abord : pré-rempli depuis le
 * profil, il ne l'était pas encore), le range, et rend un lien court. `demo` : en démonstration
 * seulement, les gestes gardés à l'écran.
 */
export async function composePdfAction(adaptationId: string, opportunityId: string, header: unknown, demo?: { decisions: unknown; manual: unknown }): Promise<PdfResult> {
  try {
    const me = await account();
    if (me) {
      const limit = await rateLimit(me.sb, "cv_pdf");
      if (!limit.allowed) return { ok: false, error: `Trop de PDF composés d'affilée. Réessaie dans ${retryDelayLabel(limit.retryAfter)}.` };
      await saveHeader(me.sb, String(adaptationId), header);
    }
    const a = me ? await readAdaptationById(me.sb, String(adaptationId)) : { ...demoAdaptation(String(opportunityId)), ...parsedDemo(demo ? { ...demo, header } : undefined) };
    if (a.header.name.trim() === "") return { ok: false, error: "Écris ton nom dans l'en-tête du PDF." };
    const version = adaptedVersion(a.base, effectiveCorrections(a));
    const pdf = await composePdf(version, a.header);
    const digest = digestOf(version, a.header);
    if (!me) return { ok: true, url: `data:application/pdf;base64,${Buffer.from(pdf).toString("base64")}`, digest };
    await storePdf(me.sb, me.userId, a.id, pdf, digest);
    logEvent("info", "cv.adapted.pdf", { bytes: pdf.length });
    return { ok: true, url: await pdfLink(me.sb, me.userId, a.id, 300), digest };
  } catch (err) {
    if (err instanceof TooLong) return { ok: false, error: err.message, overflow: err.overflowLines };
    return failed(err, "Le PDF n'a pas pu être composé. Réessaie.");
  }
}

export async function pdfLinkAction(adaptationId: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration ne garde pas de PDF." };
    if (!isUuid(adaptationId)) return { ok: false, error: "Adaptation inconnue." };
    return { ok: true, url: await pdfLink(me.sb, me.userId, adaptationId, 300) };
  } catch (err) {
    return failed(err, "Le PDF n'a pas pu être ouvert.");
  }
}

export async function deleteAdaptationAction(adaptationId: string): Promise<Done> {
  return write((me) => deleteAdaptation(me.sb, me.userId, String(adaptationId)), "L'adaptation n'a pas été supprimée. Réessaie.");
}

/** Les offres qui ont un PDF adapté (listes : « CV adapté »). */
export async function adaptedOffersAction(): Promise<string[]> {
  try {
    const me = await account();
    return me ? await readAdaptedOffers(me.sb) : [];
  } catch {
    return [];
  }
}
