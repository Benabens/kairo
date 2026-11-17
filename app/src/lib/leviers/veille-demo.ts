/**
 * Veille de la démo (mode sans Supabase) : une cible et un post, de quoi montrer la page. Rien de
 * réel : l'auteur, le lien et le contenu sont inventés.
 */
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
