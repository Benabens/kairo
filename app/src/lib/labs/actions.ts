"use server";

/**
 * Écrire à un labo — actions serveur (migration 211). Vercel n'appelle jamais un modèle ni
 * OpenAlex : il écrit la demande, le worker la lit (job `lab_contact`). Tout passe sous la
 * session du compte (RLS, verrou du paywall, cadence des RPC) ; aucun contenu au journal.
 */
import { persistManualOpportunity, type ManualAddResult } from "../data";
import { saveCapture } from "../reseau/actions";
import { serverSupabase } from "../server-supabase";
import { labContactInput, labRequestTitle, MAX_PAPERS, type LabContact, type LabContactRaw, type LabField } from "./contact";
import { readLabContact, readLabContacts, type LabRead } from "./db";
import { MOCK_LAB_CONTACTS } from "./mock";

const DEMO = "Mode démo (sans Supabase) : rien n'est enregistré.";

export type LabActionResult = { ok: true } | { ok: false; error: string };
export type LabAddResult =
  | { ok: true; contact: LabContact; added: ManualAddResult | null }
  | { ok: false; error: string; errors?: Partial<Record<LabField, string>> };

export async function fetchLabContacts(): Promise<LabRead> {
  const sb = await serverSupabase();
  if (!sb) return { contacts: MOCK_LAB_CONTACTS };
  return readLabContacts(sb);
}

/** Le message d'une RPC ou d'une contrainte, sans son préfixe technique. */
function said(error: { message?: string } | null | undefined, fallback: string): string {
  const message = error?.message ?? "";
  // Sans abonnement, la politique `paywall` refuse l'écriture avant toute garde (row-level security).
  if (/Abonnement Kairo requis|row-level security/i.test(message)) return "Abonnement Kairo requis : abonne-toi pour continuer.";
  if (/lab_draft_cap/.test(message)) return "8 brouillons par jour au plus : réessaie demain.";
  if (/lab_contact_limit/.test(message)) return "50 responsables de labo au plus : retires-en un pour en ajouter un autre.";
  if (/trop de demandes/.test(message)) return "Trop de demandes d'affilée : réessaie dans quelques minutes.";
  if (/identifiant ORCID ou OpenAlex manquant/.test(message)) return "Ajoute d'abord son identifiant ORCID ou OpenAlex.";
  if (/de 1 à 3 publications/.test(message)) return `Choisis de 1 à ${MAX_PAPERS} publications.`;
  return fallback;
}

/**
 * Ajoute un responsable de labo et sa demande : une offre PRIVÉE (`lab_request`, la page du labo
 * comme annonce) suivie au Pipeline, dans « Repéré ». Tout ou rien : si la carte ne naît pas, le
 * responsable est retiré.
 */
export async function addLabContact(raw: LabContactRaw): Promise<LabAddResult> {
  const input = labContactInput(raw);
  if (!input.ok) return { ok: false, error: "Corrige les champs signalés.", errors: input.errors };
  const sb = await serverSupabase();
  if (!sb) return { ok: false, error: DEMO };
  const v = input.value;
  const { data, error } = await sb
    .from("lab_contact")
    .insert({
      first_name: v.firstName,
      last_name: v.lastName,
      lab_name: v.labName,
      institution: v.institution,
      page_url: v.pageUrl,
      email: v.email,
      author_ref: v.authorRef,
      period: v.period,
      language: v.language,
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: said(error, "Le responsable n'a pas pu être ajouté. Réessaie.") };
  const id = (data as { id: string }).id;
  let added: ManualAddResult;
  try {
    added = await persistManualOpportunity(sb, {
      title: labRequestTitle(v),
      company: v.institution,
      location: "",
      url: v.pageUrl,
      space: "programmes",
      status: "saved",
      kind: "lab_request",
      source: "custom:lab",
      fresh: id,
    });
  } catch {
    await sb.from("lab_contact").delete().eq("id", id);
    return { ok: false, error: "La demande n'a pas pu entrer au Pipeline : rien n'a été ajouté. Réessaie." };
  }
  const { error: linkError } = await sb.from("lab_contact").update({ opportunity_id: added.opportunity.id }).eq("id", id);
  if (linkError) {
    // Tout ou rien : la carte créée pour ce responsable (fresh) repart avec lui.
    await sb.from("opportunity").delete().eq("id", added.opportunity.id);
    await sb.from("lab_contact").delete().eq("id", id);
    return { ok: false, error: "La demande n'a pas pu entrer au Pipeline : rien n'a été ajouté. Réessaie." };
  }
  const contact = await readLabContact(sb, id);
  if (!contact) return { ok: false, error: "Ajouté, mais la relecture a échoué : recharge la page." };
  return { ok: true, contact, added };
}

export async function requestLabPapers(contactId: string): Promise<LabActionResult> {
  const sb = await serverSupabase();
  if (!sb) return { ok: false, error: DEMO };
  const { error } = await sb.rpc("lab_request_papers", { p_contact: contactId });
  return error ? { ok: false, error: said(error, "La lecture n'a pas pu être demandée. Réessaie.") } : { ok: true };
}

export async function requestLabDraft(contactId: string, papers: string[]): Promise<LabActionResult> {
  if (papers.length < 1 || papers.length > MAX_PAPERS) return { ok: false, error: `Choisis de 1 à ${MAX_PAPERS} publications.` };
  const sb = await serverSupabase();
  if (!sb) return { ok: false, error: DEMO };
  const { error } = await sb.rpc("lab_request_draft", { p_contact: contactId, p_papers: papers });
  return error ? { ok: false, error: said(error, "Le brouillon n'a pas pu être demandé. Réessaie.") } : { ok: true };
}

/** Retire le responsable, ses publications et ses brouillons ; la carte du Pipeline reste. */
export async function removeLabContact(contactId: string): Promise<LabActionResult> {
  const sb = await serverSupabase();
  if (!sb) return { ok: false, error: DEMO };
  const { error } = await sb.from("lab_contact").delete().eq("id", contactId);
  return error ? { ok: false, error: said(error, "Le responsable n'a pas pu être retiré. Réessaie.") } : { ok: true };
}

/**
 * Le responsable entre au Réseau : une fiche avec ce que la personne a saisi, sans lien
 * d'organisation (à poser par elle dans le Réseau, jamais deviné). Une seule fois.
 */
export async function addLabContactToReseau(contactId: string): Promise<LabActionResult> {
  const sb = await serverSupabase();
  if (!sb) return { ok: false, error: DEMO };
  const c = await readLabContact(sb, contactId);
  if (!c) return { ok: false, error: "Responsable introuvable : recharge la page." };
  if (c.reseauPersonId) return { ok: true };
  const where = c.labName ? `${c.labName}, ${c.institution}` : c.institution;
  const saved = await saveCapture({
    mode: "new",
    personId: null,
    personName: `${c.firstName} ${c.lastName}`,
    note: "",
    summary: `Responsable de labo — ${where}. Page : ${c.pageUrl}. Ajouté depuis Labos › Écrire à un labo.`,
    isInteraction: false,
    firstName: c.firstName,
    lastName: c.lastName,
    descriptor: "",
    title: c.labName ? `Responsable — ${c.labName}` : "Responsable de labo",
    phone: "",
    email: c.email ?? "",
    metContext: "Demande de stage de recherche",
    city: "",
    birthday: null,
    tags: ["labo"],
    changes: [],
    facts: [],
    events: [],
  });
  if (!saved.ok) return { ok: false, error: saved.error };
  if (saved.id) await sb.from("lab_contact").update({ reseau_person_id: saved.id }).eq("id", contactId);
  return { ok: true };
}
