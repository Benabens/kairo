import type { Metadata } from "next";
import { VeillePage } from "@/components/leviers/veille-page";
import { fetchVeille } from "@/lib/leviers/veille-actions";

export const metadata: Metadata = { title: "Veille compétences" };

/** Leviers › Veille compétences (Entretiens v2, 16/11) : lue au serveur, sous la session du compte. */
export default async function VeilleRoute({ searchParams }: { searchParams: Promise<{ competence?: string | string[] }> }) {
  const [read, sp] = await Promise.all([fetchVeille(), searchParams]);
  const raw = Array.isArray(sp.competence) ? sp.competence[0] : sp.competence;
  const skill = typeof raw === "string" && /^[a-z0-9+#.][a-z0-9+#.-]{0,79}$/.test(raw) ? raw : null;
  return (
    <VeillePage
      key={read.available ? read.posts.length : "off"}
      initial={read.available ? read.posts : []}
      images={read.available ? read.images : {}}
      available={read.available}
      skill={skill}
    />
  );
}
