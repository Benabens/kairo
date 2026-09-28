/**
 * Changements de poste — point d'entrée déterministe (sans LLM).
 *
 * Les notifications LinkedIn ont une forme fixe (« X a commencé un nouveau
 * poste de Y chez Z », « X started a new position as Y at Z »). Ce module les
 * reconnaît et en tire une extraction de capture, que la Capture montre à Ben
 * comme n'importe quelle proposition : RIEN n'est appliqué sans sa validation.
 *
 * Phase 2 (non branchée, décision du brief 28/09) : le lecteur des e-mails
 * LinkedIn via Gmail appellera `extractionFromNotice(corps, contacts)` et
 * déposera le résultat dans la même file de validation. LinkedIn n'est jamais
 * scrapé.
 */
import { foldText } from "../search";
import type { Extraction } from "./capture";
import type { Contact } from "./types";

export interface JobChangeNotice {
  personName: string;
  role: string | null;
  org: string;
  /** L'extrait exact de la notification (citation du lien « actuel »). */
  quote: string;
}

const NAME = String.raw`(?<name>\p{Lu}[\p{L}'’.-]*(?:\s+(?:de|du|van|von|der|la|le|\p{Lu}[\p{L}'’.-]*)){0,4})`;
const ROLE = String.raw`(?<role>[^.!\n]+?)`;
const ORG = String.raw`(?<org>[^.!\n]+?)`;
const END = String.raw`\s*(?:[.!\n]|$)`;

const PATTERNS: RegExp[] = [
  // FR — « Paul Martin a commencé un nouveau poste de Trader chez Goldman Sachs »
  new RegExp(String.raw`${NAME}\s+a\s+commencé\s+un\s+nouveau\s+poste(?:\s*(?::|de|d'|en\s+tant\s+que|comme)\s*${ROLE})?\s+(?:chez|à|au\s+sein\s+de)\s+${ORG}${END}`, "u"),
  // FR — « Félicitez Paul Martin pour son nouveau poste de Trader chez Goldman Sachs »
  new RegExp(String.raw`Félicitez\s+${NAME}\s+pour\s+son\s+nouveau\s+poste(?:\s*(?:de|d'|en\s+tant\s+que|comme)\s*${ROLE})?\s+(?:chez|à|au\s+sein\s+de)\s+${ORG}${END}`, "u"),
  // FR — « Paul Martin vient de rejoindre Goldman Sachs en tant que Trader »
  new RegExp(String.raw`${NAME}\s+vient\s+de\s+rejoindre\s+${ORG}(?:\s+(?:en\s+tant\s+que|comme)\s+${ROLE})?${END}`, "u"),
  // EN — « Paul Martin started a new position as Trader at Goldman Sachs »
  new RegExp(String.raw`${NAME}\s+(?:has\s+)?started\s+a\s+new\s+(?:position|job|role)(?:\s+as\s+${ROLE})?\s+at\s+${ORG}${END}`, "u"),
  // EN — « Congratulate Paul Martin for starting a new position as Trader at Goldman Sachs »
  new RegExp(String.raw`Congratulate\s+${NAME}\s+(?:for|on)\s+starting\s+a\s+new\s+(?:position|job|role)(?:\s+as\s+${ROLE})?\s+at\s+${ORG}${END}`, "u"),
];

const clean = (s: string | undefined) => s?.trim().replace(/\s+/g, " ").replace(/[,;:]+$/, "") || null;

/** La notification décrit-elle un nouveau poste ? null sinon — jamais deviné. */
export function parseJobChangeNotice(text: string): JobChangeNotice | null {
  const t = text.replace(/\s+/g, " ").trim();
  for (const re of PATTERNS) {
    const m = t.match(re);
    const name = clean(m?.groups?.name);
    const org = clean(m?.groups?.org);
    if (m && name && org) {
      return { personName: name, role: clean(m.groups?.role), org, quote: m[0].replace(/[\s.!]+$/, "").trim() };
    }
  }
  return null;
}

/**
 * Une notification reconnue → extraction de capture (même contrat que le LLM).
 * Le contact est reconnu sur son nom complet (sans accents ni casse) ; sinon
 * c'est un nouveau contact. `is_interaction` = faux : lire une notification
 * n'est pas un échange, le dernier contact ne bouge pas.
 */
export function extractionFromNotice(notice: JobChangeNotice, contacts: Contact[]): Extraction {
  const key = foldText(notice.personName);
  const match = contacts.find((c) => c.nameKnown && foldText(c.name) === key) ?? null;
  const [first, ...rest] = notice.personName.split(/\s+/);
  return {
    isExisting: match !== null,
    matchedSlug: match?.slug ?? null,
    isInteraction: false,
    summary: `${notice.personName} a commencé un nouveau poste${notice.role ? ` (${notice.role})` : ""} chez ${notice.org}.`,
    firstName: match ? match.firstName : first,
    lastName: match ? match.lastName : rest.join(" ") || null,
    descriptor: null,
    title: notice.role,
    phone: null,
    phoneCountry: null,
    email: null,
    metContext: null,
    birthday: null,
    city: null,
    organizations: [
      {
        name: notice.org,
        kind: "entreprise",
        relation: "current",
        role: notice.role,
        start: null,
        end: null,
        newPosition: true,
        quote: notice.quote,
      },
    ],
    facts: [],
    events: [],
    tags: [],
  };
}
