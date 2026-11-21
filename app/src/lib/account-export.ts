/**
 * Export du compte (migration 223) : le fichier s'assemble dans le navigateur. La route
 * `/api/account/export` rend le manifeste (sections et leur nombre de lignes, ce qui ne sort pas,
 * fichiers en liens signés) ; chaque section se lit ensuite par pages (`kairo_account_export_page`, curseur),
 * en direct de Supabase : un compte a vite plus que les 4,5 Mo qu'une réponse de Vercel laisse
 * passer (40 000 notes d'offres ≈ 39 Mo pour le propriétaire).
 */

export type ExportSection = { section: string; table?: string; rows: number; page_rows: number; about?: string };

export type ExportManifest = { format: string; sections?: ExportSection[]; [key: string]: unknown };

export type ExportFile = ExportManifest & {
  data: Record<string, unknown[]>;
  /** Sections revenues avec un autre nombre de lignes que le manifeste (lignes changées pendant l'export). */
  mismatches: { section: string; expected: number; got: number }[];
};

/** Une page : les lignes, et le curseur de la suivante (`null` à la dernière). */
export type ExportPage = { rows: unknown[]; next: string[] | null };

export type FetchPage = (section: string, after: string[] | null, limit: number) => Promise<ExportPage>;

/** Sections lues en même temps : assez pour aller vite, pas assez pour saturer la base. */
const CONCURRENCY = 4;

/**
 * Le fichier complet : le manifeste, plus `data` (chaque section, ses lignes dans l'ordre de sa
 * clé). Dans une section, les pages se suivent par curseur ; plusieurs sections se lisent à la
 * fois. Une page en erreur fait échouer l'export entier — jamais un fichier incomplet sans le dire.
 * Un manifeste sans `sections` (format d'avant la 223) est déjà le fichier : il sort tel quel.
 */
export async function assembleExport(
  manifest: ExportManifest,
  fetchPage: FetchPage,
  onProgress?: (done: number, total: number) => void,
): Promise<ExportFile> {
  if (!Array.isArray(manifest.sections)) return manifest as ExportFile;
  const sections = manifest.sections;
  const data: Record<string, unknown[]> = Object.fromEntries(sections.map((s) => [s.section, []]));
  const queue = sections.filter((s) => s.rows > 0);
  let done = sections.length - queue.length;
  onProgress?.(done, sections.length);

  let next = 0;
  let failed = false;
  const worker = async () => {
    while (next < queue.length && !failed) {
      const s = queue[next++];
      const rows = data[s.section];
      let after: string[] | null = null;
      do {
        const page: ExportPage = await fetchPage(s.section, after, Math.max(1, s.page_rows)).catch((err: unknown) => {
          failed = true; // les autres lecteurs s'arrêtent à leur page en cours
          throw err;
        });
        rows.push(...page.rows);
        after = page.next;
      } while (after && !failed);
      onProgress?.(++done, sections.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));

  const mismatches = sections
    .filter((s) => data[s.section].length !== s.rows)
    .map((s) => ({ section: s.section, expected: s.rows, got: data[s.section].length }));
  return { ...manifest, data, mismatches };
}
