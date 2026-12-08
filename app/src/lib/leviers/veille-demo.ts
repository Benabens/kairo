/**
 * Veille de la démo (mode sans Supabase) : une cible et un post, de quoi montrer la page. Rien de
 * réel : l'auteur, le lien et le contenu sont inventés.
 */
import type { DemandOffers, SkillDemand } from "./demand";
import type { SkillPost } from "./veille";

export function demoVeille(): SkillPost[] {
  return [
    {
      id: "5c11a000-0000-4000-8000-000000000001",
      summary: "Ce qu'un ingénieur de terrain en IA devrait savoir faire en 2026 : livrer chez le client, du prototype à la production.",
      skills: ["Python", "TypeScript", "RAG", "Évals", "Docker", "Kubernetes", "SQL", "Communication client"],
      author: "Exemple de la démo",
      sourceUrl: "https://example.com/post-demo",
      postedOn: null,
      savedOn: "2026-11-15",
      origin: "mcp",
      role: "Forward Deployed Engineer",
      priority: { Python: "core", RAG: "core", Évals: "core", TypeScript: "useful", Docker: "useful", Kubernetes: "bonus" },
      projects: [
        { title: "Un agent qui répond sur les documents d'une PME, déployé", detail: "Avec ses évals et son coût par requête.", done: true },
        { title: "Une intégration de bout en bout dans l'outil d'un client fictif", detail: null, done: false },
      ],
      sources: [{ url: "https://example.com/roadmap-demo", title: "La roadmap complète", author: null }],
      notes: null,
      imagePath: null,
    },
    {
      id: "5c11a000-0000-4000-8000-000000000002",
      summary: "Les équipes data cherchent du SQL solide et des pipelines testés plus que des modèles.",
      skills: ["SQL", "dbt", "Python"],
      author: "Exemple de la démo",
      sourceUrl: null,
      postedOn: null,
      savedOn: "2026-11-10",
      origin: "app",
      role: null,
      priority: {},
      projects: [],
      sources: [],
      notes: null,
      imagePath: null,
    },
  ];
}

/** Ce que demanderaient les offres de la cible de démo (inventé, mode sans Supabase seulement). */
export function demoDemand(): SkillDemand {
  const s = (key: string, label: string, offers: number, priority: "core" | "useful" | "bonus" | null, held = false) => ({ key, label, offers, priority, held });
  return {
    role: "Forward Deployed Engineer",
    words: ["Forward", "Deployed", "Engineer"],
    offers: 14,
    skills: [
      s("python", "Python", 13, "core", true),
      s("llm", "LLM", 11, null),
      s("api", "API / REST", 9, null, true),
      s("rag", "RAG", 8, "core"),
      s("typescript", "TypeScript", 7, "useful", true),
      s("docker", "Docker", 6, "useful"),
      s("sql", "SQL", 6, null, true),
      s("agents", "Agents IA (outils)", 5, null),
      s("evals", "Évaluation de LLM (evals)", 4, "core"),
      s("aws", "AWS", 4, null),
      s("kubernetes", "Kubernetes", 3, "bonus"),
      s("react", "React", 3, null, true),
      s("ci-cd", "CI/CD", 2, null),
      s("system-design", "System design", 2, null),
    ],
    next: { key: "rag", label: "RAG", offers: 8, priority: "core", basis: "offers" },
    held: { python: "competences", api: "cv", typescript: "competences", sql: "cv", react: "cv" },
  };
}

/** Offres de démo d'une compétence (inventées, mode sans Supabase seulement). */
export function demoDemandOffers(skill: string | null): DemandOffers {
  const o = (n: number, title: string, company: string, location: string, postedOn: string) => ({
    id: `de300000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    title,
    company,
    location,
    kind: "internship",
    postedOn,
  });
  const offers = [
    o(1, "Forward Deployed Engineer, Intern", "Exemple AI", "Paris", "2026-12-04"),
    o(2, "Forward Deployed Engineer (Stage 6 mois)", "Démo Labs", "Zurich", "2026-11-28"),
    o(3, "Forward Deployed Software Engineer", "Société fictive", "Londres", "2026-11-19"),
  ];
  return { total: skill ? 11 : 14, offers };
}
