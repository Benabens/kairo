/**
 * Réseau de démonstration — mode fixtures SEULEMENT (sans config Supabase),
 * pour que l'espace Réseau s'affiche et se vérifie sans toucher à la base de
 * Ben. Jamais écrit en base, jamais utilisé quand Supabase est configuré.
 */
import { MOCK_NOW_MS, MOCK_OPPORTUNITIES } from "../mock-data";
import { orgNameKey } from "./capture";
import { addDays } from "./dates";
import type { CaptureHistoryItem } from "./capture";
import type { Affiliation, Contact, ContactDetail, Group, NetworkLink, NetworkSnapshot, Organization } from "./types";

const TODAY = new Date(MOCK_NOW_MS).toISOString().slice(0, 10);
const ago = (days: number) => addDays(TODAY, -days);

const ORGS: Organization[] = [
  { id: "org-anthropic", name: "Anthropic", kind: "entreprise" },
  { id: "org-mistral", name: "Mistral AI", kind: "entreprise" },
  { id: "org-stripe", name: "Stripe", kind: "entreprise" },
  { id: "org-epfl", name: "EPFL", kind: "école" },
  { id: "org-hf", name: "Hugging Face", kind: "entreprise" },
  { id: "org-commune", name: "Commune de Bougy-Villars", kind: "entreprise" },
];
const ORG = Object.fromEntries(ORGS.map((o) => [o.id, o]));

let n = 0;
function link(orgId: string, over: Partial<Affiliation> = {}): Affiliation {
  const o = ORG[orgId];
  n += 1;
  return {
    linkId: `link-${n}`,
    orgId,
    orgName: o.name,
    orgKind: o.kind,
    relation: "current",
    role: null,
    startDate: null,
    endDate: null,
    isPrimary: false,
    evidence: null,
    ...over,
  };
}

function person(id: string, over: Partial<Contact>): Contact {
  const first = over.firstName ?? null;
  const last = over.lastName ?? null;
  const known = Boolean(first);
  return {
    id,
    slug: id,
    firstName: first,
    lastName: last,
    descriptor: null,
    name: known ? [first, last].filter(Boolean).join(" ") : (over.descriptor ?? "Contact sans nom"),
    nameKnown: known,
    title: null,
    location: null,
    tags: [],
    phone: null,
    email: null,
    linkedinUrl: null,
    birthday: null,
    birthdayHasYear: false,
    metAt: null,
    metOn: null,
    metContext: null,
    summary: null,
    lastContactAt: null,
    followUpEveryMonths: null,
    createdAt: `${ago(120)}T09:00:00Z`,
    affiliations: [],
    groupIds: [],
    ...over,
  };
}

const CONTACTS: Contact[] = [
  person("lea-perrin", {
    firstName: "Léa",
    lastName: "Perrin",
    title: "Research Engineer",
    location: "Londres",
    tags: ["anthropic", "epfl", "interprétabilité"],
    email: "lea.perrin@example.com",
    metAt: "Au forum EPFL",
    metOn: ago(200),
    metContext: "stand Anthropic, discussion interprétabilité",
    summary: "Research Engineer chez Anthropic, ancienne de l'EPFL. Rencontrée au forum, prête à relire un CV.",
    lastContactAt: ago(26),
    followUpEveryMonths: 1,
    affiliations: [
      link("org-anthropic", { role: "Research Engineer", isPrimary: true, startDate: "2025-09-01", evidence: "Research Engineer chez Anthropic" }),
      link("org-epfl", { relation: "past", role: "Master SC", endDate: "2025-01-01" }),
    ],
    groupIds: ["grp-ai"],
  }),
  person("recruteur-anthropic", {
    descriptor: "Recruteur Anthropic du forum",
    tags: ["anthropic", "forum"],
    metAt: "Au forum EPFL",
    metOn: ago(200),
    lastContactAt: ago(200),
    affiliations: [link("org-anthropic", { role: "Recruteur" })],
  }),
  person("paul-martin", {
    firstName: "Paul",
    lastName: "Martin",
    title: "ML Engineer",
    location: "Paris",
    tags: ["mistral", "epfl"],
    phone: "+33 6 12 34 56 78",
    birthday: `2000-${TODAY.slice(5, 7)}-${String(Math.min(28, Number(TODAY.slice(8, 10)) + 5)).padStart(2, "0")}`,
    metAt: "Au hackathon LauzHack",
    metOn: ago(400),
    lastContactAt: ago(75),
    affiliations: [
      link("org-mistral", { isPrimary: true, role: "ML Engineer", startDate: "2026-06-01" }),
      link("org-hf", { relation: "intern", role: "Stagiaire", startDate: "2025-06-01", endDate: "2025-08-31", evidence: "a fait son stage chez Hugging Face l'été dernier" }),
    ],
    groupIds: ["grp-ai", "grp-epfl"],
  }),
  person("chiara-rossi", {
    firstName: "Chiara",
    lastName: "Rossi",
    title: "Étudiante MA2",
    tags: ["epfl", "finance"],
    metContext: "cours de probas",
    lastContactAt: ago(8),
    affiliations: [
      link("org-epfl", { role: "Étudiante" }),
      link("org-stripe", { relation: "knows_someone", evidence: "sa sœur est chez Stripe" }),
    ],
    groupIds: ["grp-epfl"],
  }),
  person("maire-bougy", {
    descriptor: "Maire de Bougy-Villars",
    tags: ["epfl", "maire", "ubs"],
    phone: "+41 76 000 00 00",
    metContext: "interview SHS à l'EPFL",
    summary: "Maire de Bougy-Villars, rencontré lors d'une interview SHS à l'EPFL. Ancien d'UBS, bien introduit.",
    lastContactAt: ago(140),
    affiliations: [link("org-commune", { role: "Maire", isPrimary: true })],
  }),
  // Connue de nom seulement (aucune rencontre, aucun échange) : la démo de « Sans chemin » dans Réseau › Chemins.
  person("sofia-marin", {
    firstName: "Sofia",
    lastName: "Marin",
    title: "Research Scientist",
    tags: ["mistral"],
    affiliations: [link("org-mistral", { role: "Research Scientist", isPrimary: true }), link("org-epfl", { relation: "past", endDate: "2023-01-01" })],
    groupIds: ["grp-epfl"],
  }),
];

const GROUPS: Group[] = [
  { id: "grp-ai", name: "IA", tone: "violet", position: 0, memberIds: ["lea-perrin", "paul-martin"] },
  { id: "grp-epfl", name: "Promo EPFL", tone: "cyan", position: 1, memberIds: ["paul-martin", "chiara-rossi", "sofia-marin"] },
];

function mockLinks(): NetworkLink[] {
  const byKey = new Map(ORGS.map((o) => [orgNameKey(o.name), o]));
  const out: NetworkLink[] = [];
  for (const o of MOCK_OPPORTUNITIES) {
    if (o.score === 0 || (o.deadline && o.deadline < TODAY)) continue;
    const org = byKey.get(orgNameKey(o.company));
    if (!org) continue;
    for (const c of CONTACTS) {
      for (const a of c.affiliations) {
        if (a.orgId === org.id) {
          out.push({ opportunityId: o.id, personId: c.id, organizationId: org.id, organizationName: org.name, relation: a.relation });
        }
      }
    }
  }
  return out;
}

export function mockNetworkSnapshot(): NetworkSnapshot {
  return {
    contacts: CONTACTS,
    groups: GROUPS,
    organizations: ORGS,
    reminders: [
      { id: "rem-1", personId: "lea-perrin", kind: "event", dueDate: addDays(TODAY, 2), angle: "Lui envoyer le CV avant sa relecture", factId: null, status: "pending" },
    ],
    links: mockLinks(),
    linksAvailable: true,
    groupsAvailable: true,
  };
}

/** Détail de démonstration d'une fiche (faits, interactions) — fixtures seulement. */
export function mockContactDetail(personId: string): ContactDetail {
  const c = CONTACTS.find((x) => x.id === personId);
  if (!c) return { personId, facts: [], interactions: [], reminders: [], related: [], tie: null, tieAvailable: true };
  const first = c.firstName ?? "le contact";
  return {
    personId,
    facts: [
      { id: `${personId}-f1`, kind: "topic", content: `Parle volontiers de ${c.tags[0] ?? "son métier"}`, resurfaceOn: null, createdAt: `${ago(60)}T10:00:00Z` },
      { id: `${personId}-f2`, kind: "preference", content: "Préfère un message court à un appel", resurfaceOn: null, createdAt: `${ago(30)}T10:00:00Z` },
    ],
    interactions: c.lastContactAt
      ? [
          { id: `${personId}-i1`, kind: "message", title: "Relance LinkedIn", content: `Message à ${first} après la rencontre.`, happenedAt: c.lastContactAt, createdAt: `${c.lastContactAt}T10:00:00Z` },
          ...(c.metOn ? [{ id: `${personId}-i0`, kind: "rencontre" as const, title: "Première rencontre", content: c.metContext, happenedAt: c.metOn, createdAt: `${c.metOn}T10:00:00Z` }] : []),
        ]
      : [],
    reminders: mockNetworkSnapshot().reminders.filter((r) => r.personId === personId),
    related: personId === "lea-perrin" ? [{ linkId: "plink-1", personId: "recruteur-anthropic", name: "Recruteur Anthropic du forum", how: "Collègue chez Anthropic", kind: "collegue" }] : [],
    tie: null,
    tieAvailable: true,
  };
}

/** Historique de démonstration de la page Capture — fixtures seulement. */
export function mockCaptureHistory(): CaptureHistoryItem[] {
  return [
    { id: "cap-3", personId: "chiara-rossi", label: "Fiche complétée", summary: "Révisé les probas ensemble ; sa sœur est chez Stripe.", happenedAt: ago(8), createdAt: `${ago(8)}T18:10:00Z` },
    { id: "cap-2", personId: "paul-martin", label: "Changement de poste", summary: "Paul Martin a commencé un nouveau poste (ML Engineer) chez Mistral AI.", happenedAt: ago(75), createdAt: `${ago(75)}T09:00:00Z` },
    { id: "cap-1", personId: "lea-perrin", label: "Nouveau contact", summary: "Research Engineer chez Anthropic, rencontrée au forum EPFL.", happenedAt: ago(200), createdAt: `${ago(200)}T16:30:00Z` },
  ];
}
