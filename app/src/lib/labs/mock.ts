/**
 * Démo (sans Supabase) : un responsable de labo FICTIF, ses publications d'exemple et un
 * brouillon prêt — pour voir l'écran. Aucune personne réelle, aucune publication réelle :
 * adresses en example.org.
 */
import type { LabContact } from "./contact";

const PAPERS = [
  {
    workId: "https://openalex.org/W0000000001",
    title: "Exemple : apprentissage fédéré sous contraintes de communication",
    year: 2026,
    url: "https://example.org/publications/1",
    venue: "Conférence d'exemple",
  },
  {
    workId: "https://openalex.org/W0000000002",
    title: "Exemple : compression de gradients pour réseaux sans fil",
    year: 2025,
    url: "https://example.org/publications/2",
    venue: null,
  },
  {
    workId: "https://openalex.org/W0000000003",
    title: "Exemple : bornes d'information pour l'estimation distribuée",
    year: 2025,
    url: "https://example.org/publications/3",
    venue: "Revue d'exemple",
  },
];

export const MOCK_LAB_CONTACTS: LabContact[] = [
  {
    id: "lab-demo-1",
    firstName: "Camille",
    lastName: "Exemple",
    labName: "Laboratoire d'exemple",
    institution: "Université d'exemple",
    pageUrl: "https://example.org/labo",
    email: "camille@example.org",
    authorRef: "0000-0002-1825-0097",
    period: "juin à août 2027",
    language: "fr",
    opportunityId: null,
    reseauPersonId: null,
    papersRequestedAt: null,
    papersError: null,
    papers: PAPERS,
    drafts: [
      {
        id: "lab-demo-draft-1",
        papers: [PAPERS[0].workId],
        status: "ready",
        subject: "Stage de recherche d'été 2027 — Laboratoire d'exemple",
        body:
          "Bonjour Madame Exemple,\n\n" +
          `J'ai lu « ${PAPERS[0].title} » (2026) — ${PAPERS[0].url}. La façon dont vous bornez le coût de communication m'a donné envie d'en savoir plus.\n\n` +
          "Je suis en 2e année de bachelor en systèmes de communication, et j'ai écrit un Transformer en PyTorch dans un projet personnel.\n\n" +
          "Accueilleriez-vous un stagiaire de recherche dans votre laboratoire de juin à août 2027 ?\n\n" +
          "Je vous remercie de votre lecture,",
        linkedin:
          "Bonjour, vos travaux sur l'apprentissage fédéré m'intéressent beaucoup. Étudiant en 2e année de bachelor, je cherche un stage de recherche dans votre labo de juin à août 2027.",
        cited: [PAPERS[0].workId],
        error: null,
        createdAt: "2026-10-26T09:00:00.000Z",
        readyAt: "2026-10-26T09:00:20.000Z",
      },
    ],
    createdAt: "2026-10-26T08:55:00.000Z",
  },
];
