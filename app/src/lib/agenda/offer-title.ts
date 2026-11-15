const MAIL_ACK_TITLE = /^(?:thanks?|thank you|merci)\b.*\b(?:apply|applying|applied|application|candidature)\b/i;

/** Un accusé de réception n'est jamais présenté comme l'intitulé du poste. */
export function agendaOfferTitle(title: string, company: string | null, source: string | null): string {
  if (source === "custom:email" && MAIL_ACK_TITLE.test(title.trim())) {
    return company ? `Poste chez ${company} — intitulé à confirmer` : "Poste — intitulé à confirmer";
  }
  return title;
}
