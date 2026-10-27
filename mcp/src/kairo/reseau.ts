/**
 * Réseau (schéma `reseau`, migrations 013-024, 117, 145) — LECTURE SEULE, au nom du compte
 * (RLS `owner_id = auth.uid()` + verrou du paywall).
 *
 * Ce qui sort : le nom de la personne du carnet, son intitulé, ses organisations avec le TYPE de
 * lien tel qu'enregistré (y travaille, stage, y a travaillé, y connaît quelqu'un, ou « à préciser »
 * — jamais deviné, migration 117), et la date du dernier contact. Ce qui ne sort JAMAIS : e-mail,
 * téléphone, LinkedIn, anniversaire, notes, faits, interactions, contexte de rencontre, preuves,
 * carnet importé (`carnet_entry`). Rien n'est envoyé à personne : Kairo ne contacte jamais.
 *
 * Entreprise ↔ organisation : clé normalisée du nom ou alias EXPLICITE (`organization_alias`),
 * jamais par ressemblance (CLAUDE.md « Réseau »).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { jour, lireOuAbsent } from "./lecture.js";
import { companyKey, foldText, personText } from "./ressources.js";
import { inline } from "./tiers.js";

export const RELATION_FR: Record<string, string> = {
  current: "y travaille",
  intern: "y est ou y a été en stage",
  past: "y a travaillé",
  knows_someone: "y connaît quelqu'un",
};
const A_PRECISER = "lien à préciser";

interface PersonRow {
  id: string;
  first_name: string | null;
  last_name: string | null;
  descriptor: string | null;
  title: string | null;
  last_contact_at: string | null;
}
interface LinkRow {
  person_id: string;
  org_id: string;
  role: string | null;
  relation_kind: string | null;
  is_primary: boolean | null;
  end_date: string | null;
}

export interface Contact {
  id: string;
  nom: string;
  intitule: string | null;
  organisations: { nom: string; lien: string; role: string | null; principale: boolean }[];
  dernier_contact_le: string | null;
}

export interface FiltresContacts {
  entreprise?: string;
  texte?: string;
  limite: number;
}

export async function listContacts(sb: SupabaseClient, f: FiltresContacts): Promise<Contact[] | null> {
  const t = sb.schema("reseau");
  const [people, links, orgs, aliases] = await Promise.all([
    lireOuAbsent<PersonRow>(() =>
      t
        .from("person")
        .select("id,first_name,last_name,descriptor,title,last_contact_at")
        .order("last_contact_at", { ascending: false, nullsFirst: false })
        .limit(2000),
    ),
    lireOuAbsent<LinkRow>(() =>
      t.from("person_organization").select("person_id,org_id,role,relation_kind,is_primary,end_date").limit(5000),
    ),
    lireOuAbsent<{ id: string; name: string }>(() => t.from("organization").select("id,name").limit(2000)),
    lireOuAbsent<{ organization_id: string; match_key: string }>(() =>
      t.from("organization_alias").select("organization_id,match_key").limit(5000),
    ),
  ]);
  if (!people.disponible) return null;
  const orgName = new Map(orgs.rows.map((o) => [o.id, o.name]));

  // Organisations désignées par le nom demandé : clé du nom OU alias explicite.
  let wantedOrgs: Set<string> | null = null;
  if (f.entreprise) {
    const key = companyKey(f.entreprise);
    wantedOrgs = new Set([
      ...orgs.rows.filter((o) => companyKey(o.name) === key).map((o) => o.id),
      ...aliases.rows.filter((a) => a.match_key === key).map((a) => a.organization_id),
    ]);
  }
  const byPerson = new Map<string, LinkRow[]>();
  for (const l of links.rows) byPerson.set(l.person_id, [...(byPerson.get(l.person_id) ?? []), l]);

  const words = f.texte ? foldText(f.texte).split(/\s+/).filter(Boolean) : [];
  const out: Contact[] = [];
  for (const p of people.rows) {
    const mine = byPerson.get(p.id) ?? [];
    if (wantedOrgs && !mine.some((l) => wantedOrgs.has(l.org_id))) continue;
    const nom = inline([p.first_name, p.last_name].filter(Boolean).join(" ") || p.descriptor || "", 120) || "(sans nom)";
    const organisations = mine
      .filter((l) => orgName.has(l.org_id))
      .sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)))
      .map((l) => ({
        nom: inline(orgName.get(l.org_id), 120),
        lien: l.relation_kind ? (RELATION_FR[l.relation_kind] ?? A_PRECISER) : A_PRECISER,
        role: personText(l.role, 120),
        principale: l.is_primary === true,
      }));
    if (words.length > 0) {
      const hay = foldText([nom, p.title ?? "", ...organisations.map((o) => o.nom)].join(" "));
      if (!words.every((w) => hay.includes(w))) continue;
    }
    out.push({ id: p.id, nom, intitule: personText(p.title, 160), organisations, dernier_contact_le: jour(p.last_contact_at) });
    if (out.length >= f.limite) break;
  }
  return out;
}
