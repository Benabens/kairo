/**
 * Administration › support (admin v2, lot 5) : des liens, rien d'autre. Ben a choisi de ne pas garder les
 * messages en base (pas de table `support_message`, admin-v2-recherche § c-4) : « Écrire » ouvre un
 * brouillon adressé au compte, « Voir ses messages » cherche son adresse dans Gmail, et la vue du matin
 * mène à la boîte filtrée sur le formulaire « Un souci, une idée ? » (`lib/support.ts`). L'app ne lit
 * jamais Gmail. Testé dans `lib/__tests__/admin-support.test.mts`.
 */
import { SUPPORT_SUBJECT } from "../support";

/** La boîte de Ben (premier compte Google connecté du navigateur), recherche dans l'adresse. */
const GMAIL_SEARCH = "https://mail.google.com/mail/u/0/#search/";

/** Une seule « @ », aucun espace, guillemet, chevron ni retour à la ligne (rien qui glisserait un autre destinataire). */
const ADDRESS = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/u;

function address(email: string | null | undefined): string | null {
  const a = (email ?? "").trim();
  return ADDRESS.test(a) ? a : null;
}

/** `mailto:` vers l'adresse du compte ; chaque côté de « @ » encodé (RFC 6068). `null` sans adresse valable. */
export function writeHref(email: string | null | undefined): string | null {
  const a = address(email);
  if (!a) return null;
  const at = a.lastIndexOf("@");
  return `mailto:${encodeURIComponent(a.slice(0, at))}@${encodeURIComponent(a.slice(at + 1))}`;
}

/** Les messages échangés avec ce compte dans Gmail : son adresse entre guillemets (expéditeur, destinataire ou citée). */
export function messagesHref(email: string | null | undefined): string | null {
  const a = address(email);
  return a ? `${GMAIL_SEARCH}${encodeURIComponent(`"${a}"`)}` : null;
}

/** Les messages du formulaire de support : le début de leur sujet, sans le point d'interrogation (Gmail l'ignore). */
export const SUPPORT_INBOX_HREF = `${GMAIL_SEARCH}${encodeURIComponent(`subject:"${SUPPORT_SUBJECT.replace(/\s*\?$/, "")}"`)}`;
