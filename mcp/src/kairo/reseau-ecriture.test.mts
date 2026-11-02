/**
 * Réseau : le MCP écrit EXACTEMENT ce qu'écrit l'app.
 *
 * 1. La copie des règles pures (`generated/reseau-rules.ts`) est à jour (empreinte, sinon
 *    `npm run sync:reseau`) et rend ce que rendent les fonctions de l'app.
 * 2. Les écritures : les VRAIES actions serveur de l'app (`reseau/actions.ts` — `saveCapture`,
 *    `updateContact`, `setContactTie`, `addInteraction`), regroupées par esbuild avec la session de Next
 *    remplacée par le faux Supabase, écrivent sur une base ; le MCP écrit sur une base identique ; les
 *    lignes doivent être les mêmes (hors identifiants et horodatages).
 *
 * Hors du monorepo (image `mcp/` seule), la source de l'app est absente : ces tests le disent et passent.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import type { FakeDb } from "../testing/fake-supabase.js";
import { P, reseauDb, reseauFixtures } from "../testing/reseau-db.js";
import * as copy from "./generated/reseau-rules.js";
import {
  brouillon,
  type CaptureDraft,
  type ContactPatch,
  type Extras,
  INTERACTION_LABELS,
  type InteractionKind,
  insertInteraction,
  lire,
  parisDay,
  patchRow,
  readReseau,
  type Saisie,
  saveDraft,
  TIE_LABELS,
  updatePerson,
} from "./reseau-ecriture.js";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const APP_LIB = path.resolve(MCP, "..", "app", "src", "lib");
const absent = !existsSync(path.join(APP_LIB, "reseau", "actions.ts")) && "source de l'app absente";
const OUT = path.join(MCP, "src", "kairo", "generated", "reseau-rules.ts");
const USER = "00000000-0000-4000-8000-0000000000aa";

type Fn = (...a: unknown[]) => unknown;
type Result = { ok: boolean; error?: string; id?: string };
interface AppActions {
  saveCapture(draft: CaptureDraft): Promise<Result>;
  updateContact(id: string, patch: Record<string, unknown>): Promise<Result>;
  setContactTie(id: string, kind: string | null, label: string | null): Promise<Result>;
  addInteraction(
    id: string,
    input: { kind: string; title: string | null; content: string | null; happenedAt: string | null },
  ): Promise<Result>;
  INTERACTION_LABELS: Record<string, string>;
  TIE_LABELS: Record<string, string>;
}

/** Les actions serveur de l'app, la session de Next remplacée par le client posé dans `globalThis`. */
async function appActions(): Promise<AppActions> {
  const stubs: Record<string, string> = {
    "./server": [
      "export const reseauClient = async () => globalThis.__kairoReseauSb ?? null;",
      'export const reseauSchema = (sb) => sb.schema("reseau");',
      "export const readNetwork = async () => ({});",
      "export const readContactDetail = async () => ({});",
    ].join("\n"),
    "../auth-retry": "export const withClockSkewRetry = (fn) => fn();",
    "./mock": "export const mockCaptureHistory = () => []; export const mockContactDetail = () => ({});",
    "../format": "export const referenceNowMs = () => Date.now();",
  };
  const stub: Plugin = {
    name: "stubs",
    setup(b) {
      b.onResolve({ filter: /^(\.\/server|\.\.\/auth-retry|\.\/mock|\.\.\/format)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "js" }));
    },
  };
  const out = await build({
    stdin: {
      contents: 'export * from "./reseau/actions"; export { INTERACTION_LABELS, TIE_LABELS } from "./reseau/labels";',
      resolveDir: APP_LIB,
      loader: "ts",
      sourcefile: "parite-reseau.ts",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    plugins: [stub],
  });
  const file = path.join(mkdtempSync(path.join(tmpdir(), "kairo-reseau-")), "actions.mjs");
  writeFileSync(file, out.outputFiles[0].text);
  return (await import(pathToFileURL(file).href)) as AppActions;
}

/** Les lignes du Réseau, comparables : sans identifiants ni horodatages, les renvois par slug / nom. */
function rows(db: FakeDb) {
  const slugOf = new Map((db["reseau.person"] ?? []).map((p) => [p.id, p.slug]));
  const orgOf = new Map((db["reseau.organization"] ?? []).map((o) => [o.id, o.name]));
  const strip = (r: Record<string, unknown>) => {
    const { id: _id, created_at: _c, updated_at: _u, ...rest } = r;
    if ("person_id" in rest) rest.person_id = slugOf.get(rest.person_id) ?? rest.person_id;
    if ("org_id" in rest) rest.org_id = orgOf.get(rest.org_id) ?? rest.org_id;
    // Le MCP écrit une valeur absente comme la base la rend (null) ; l'app l'omet parfois : même ligne.
    return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null && v !== undefined));
  };
  const sorted = (t: string) =>
    (db[t] ?? [])
      .map(strip)
      .map((r) => JSON.stringify(r, Object.keys(r).sort()))
      .sort();
  return {
    person: sorted("reseau.person"),
    organization: sorted("reseau.organization"),
    person_organization: sorted("reseau.person_organization"),
    interaction: sorted("reseau.interaction"),
  };
}

const NEW_CASES: { label: string; s: Saisie; extras?: Extras }[] = [
  {
    label: "fiche complète, deux organisations dont une non citée",
    s: {
      note: "Paul Durand, rencontré au forum EPFL aujourd'hui, bosse chez Optiver comme trader à Amsterdam, a fait son stage chez Pictet en 2024. paul.durand@example.org, +33 6 12 34 56 78",
      prenom: "Paul",
      nom: "Durand",
      poste: "Trader",
      ville: "Amsterdam",
      rencontre: "forum EPFL",
      echange: true,
      email: "paul.durand@example.org",
      telephone: "+33 6 12 34 56 78",
      organisations: [
        { nom: "Optiver", lien: "current", citation: "bosse chez Optiver" },
        { nom: "Pictet", lien: "intern", citation: "a fait son stage chez Pictet en 2024", debut: "2024" },
      ],
    },
    extras: { linkedin: "linkedin.com/in/paul-durand", tie: { kind: "connaissance", label: "forum" } },
  },
  {
    label: "sans nom : descripteur ; école sans citation (à préciser)",
    s: {
      note: "Recruteuse du forum EPFL, stand UBS, passée par l'EPFL",
      descripteur: "Recruteuse du forum EPFL",
      organisations: [
        { nom: "UBS", lien: "current" },
        { nom: "EPFL", type: "école" },
      ],
    },
  },
  {
    label: "numéro sans indicatif, pays dit ; résumé donné",
    s: {
      note: "Marc Petit, copain de Léa, 06 12 34 56 78, à Lyon",
      prenom: "Marc",
      nom: "Petit",
      telephone: "06 12 34 56 78",
      telephone_pays: "FR",
      ville: "Lyon",
      resume: "Copain de Léa, vit à Lyon.",
    },
  },
];

const EXISTING_CASES: { label: string; person: string; s: Saisie; extras?: Extras }[] = [
  {
    label: "fiche existante : champs vides complétés, poste gardé, stage ajouté",
    person: P.alice,
    s: {
      note: "Alice Martin, data scientist à Zurich, a fait un stage chez Jane Street en 2023",
      prenom: "Alice",
      poste: "Data Scientist",
      ville: "Zurich",
      organisations: [{ nom: "Jane Street", lien: "intern", citation: "a fait un stage chez Jane Street en 2023", debut: "2023" }],
    },
  },
  {
    label: "nouveau poste : l'ancien terminé (coché), poste remplacé",
    person: P.tom,
    s: {
      note: "Tom Keller vient de rejoindre Optiver comme quant trader",
      poste: "Quant Trader",
      echange: false,
      organisations: [
        { nom: "Optiver", lien: "current", citation: "vient de rejoindre Optiver", nouveau_poste: true, role: "Quant Trader" },
      ],
    },
    extras: { linkedin: "https://www.linkedin.com/in/tom-keller", tie: null },
  },
  {
    label: "lien « à préciser » précisé (jamais un second lien)",
    person: P.sam,
    s: {
      note: "Sam bosse chez Nova Trading",
      organisations: [{ nom: "Nova Trading BV", lien: "current", citation: "bosse chez Nova Trading" }],
    },
  },
  {
    label: "poste actuel requalifié « y a travaillé »",
    person: P.alice,
    s: {
      note: "Alice a quitté Optiver, elle était chez Optiver jusqu'en 2025",
      organisations: [{ nom: "Optiver", lien: "past", citation: "était chez Optiver" }],
    },
  },
];

const PATCHES: ContactPatch[] = [
  { title: "  Senior   Trader " },
  { location: "Genève", metContext: "forum EPFL" },
  { phone: "+41 79 123 45 67" },
  { phone: "0791234567" },
  { email: "tom@example.org", linkedinUrl: "www.linkedin.com/in/tom" },
  { firstName: "Thomas", lastName: "Keller-Muller", descriptor: "Ami de Paul" },
  { linkedinUrl: "https://ch.linkedin.com/in/tom-k/" },
];

const INTERACTIONS: { kind: InteractionKind; title: string | null; content: string | null; happenedAt: string | null }[] = [
  { kind: "message", title: null, content: "  Lui ai écrit pour le referral  ", happenedAt: "2026-01-02" },
  { kind: "call", title: "Appel   de suivi", content: null, happenedAt: null },
  { kind: "note", title: "Note", content: "simple note", happenedAt: "2026-01-05" },
  { kind: "rencontre", title: "Café", content: null, happenedAt: "2025-10-01" },
];

describe("Réseau — copie des règles de l'app", () => {
  it("la copie est à jour (sinon : npm run sync:reseau)", { skip: absent }, async () => {
    const sync = (await import(pathToFileURL(path.join(MCP, "scripts", "sync-reseau.mts")).href)) as {
      bundleReseauRules: () => Promise<string>;
    };
    const { fingerprint } = (await import(pathToFileURL(path.join(MCP, "scripts", "sync-link.mts")).href)) as {
      fingerprint: (s: string) => string;
    };
    const header = /^\/\/ Empreinte du regroupement : ([0-9a-f]{64})$/m.exec(readFileSync(OUT, "utf8"))?.[1];
    assert.equal(header, fingerprint(await sync.bundleReseauRules()), "generated/reseau-rules.ts est périmé : npm run sync:reseau");
  });

  it("rend ce que rendent les fonctions de l'app (numéros, slugs, citations, liens)", { skip: absent }, async () => {
    const lib = (f: string) => import(pathToFileURL(path.join(APP_LIB, "reseau", f)).href) as Promise<Record<string, Fn>>;
    const [phone, contacts, capture, relations, carnet] = await Promise.all([
      lib("phone.ts"),
      lib("contacts.ts"),
      lib("capture.ts"),
      lib("relations.ts"),
      lib("carnet-import.ts"),
    ]);
    const c = copy as unknown as Record<string, Fn>;
    for (const [raw, hint] of [
      ["+33 6 12 34 56 78"],
      ["0791234567"],
      ["06 12 34 56 78", "FR"],
      ["+972 50 123 4567"],
      ["00 44 20 7946 0958"],
    ]) {
      assert.deepEqual(c.normalizePhone?.(raw, hint), phone.normalizePhone?.(raw, hint), raw);
    }
    for (const n of ["Paul Durand", "Élodie Ñúñez", "", "Paul Durand"]) {
      const taken = new Set(["paul-durand"]);
      assert.equal(c.slugFor?.(n, taken), contacts.slugFor?.(n, new Set(taken)));
    }
    const note = "Paul bosse chez UBS depuis 2024, ex-Veltis, il était à Dauphine avec Sarah";
    for (const [q, org] of [
      ["bosse chez UBS", "UBS"],
      ["UBS", "UBS"],
      ["ex-Veltis", "Veltis"],
      ["était à dauphine … sarah", "Dauphine"],
      ["chez Pictet", "Pictet"],
    ]) {
      assert.equal(c.quoteFound?.(note, q, org), capture.quoteFound?.(note, q, org), q);
    }
    for (const v of ["current", "past", null, "", "autre"]) assert.equal(c.relationFromDb?.(v), relations.relationFromDb?.(v));
    for (const u of [
      "https://www.linkedin.com/in/Paul-M/",
      "linkedin.com/in/paul",
      "https://fr.linkedin.com/in/éa",
      "https://example.org/in/x",
    ]) {
      assert.equal(c.linkedinProfileUrl?.(u), carnet.linkedinProfileUrl?.(u), u);
    }
    for (const k of ["RELATION_KINDS", "ORG_KINDS", "INTERACTION_KINDS", "TIE_KINDS"]) {
      assert.deepEqual((copy as Record<string, unknown>)[k], (await lib("types.ts"))[k], k);
    }
  });
});

describe("Réseau — le MCP écrit les lignes de l'app (actions serveur exécutées)", { skip: absent }, () => {
  const today = parisDay(new Date());
  const withApp = async <T,>(db: FakeDb, run: (a: AppActions) => Promise<T>): Promise<T> => {
    const a = await appActions();
    (globalThis as { __kairoReseauSb?: unknown }).__kairoReseauSb = reseauDb({}, db).client;
    try {
      return await run(a);
    } finally {
      delete (globalThis as { __kairoReseauSb?: unknown }).__kairoReseauSb;
    }
  };

  it("libellés de la fiche : ceux de l'app", async () => {
    const a = await appActions();
    assert.deepEqual(INTERACTION_LABELS, a.INTERACTION_LABELS);
    assert.deepEqual(TIE_LABELS, a.TIE_LABELS);
  });

  for (const c of NEW_CASES) {
    it(`nouvelle fiche — ${c.label}`, async () => {
      const mine = reseauDb();
      const r = (await readReseau(mine.client)) as NonNullable<Awaited<ReturnType<typeof readReseau>>>;
      const draft = brouillon(r, lire(r, c.s), c.s.note, today);
      assert.equal(draft.mode, "new");
      await saveDraft(mine.client, USER, draft, today, c.extras);

      const theirs = reseauFixtures();
      await withApp(theirs, async (a) => {
        const res = await a.saveCapture(structuredClone(draft));
        assert.equal(res.ok, true, res.error);
        if (c.extras?.linkedin) assert.equal((await a.updateContact(res.id as string, { linkedinUrl: c.extras.linkedin })).ok, true);
        if (c.extras?.tie) assert.equal((await a.setContactTie(res.id as string, c.extras.tie.kind, c.extras.tie.label)).ok, true);
      });
      assert.deepEqual(rows(mine.db), rows(theirs));
    });
  }

  for (const c of EXISTING_CASES) {
    it(`fiche existante — ${c.label}`, async () => {
      const mine = reseauDb();
      const r = (await readReseau(mine.client)) as NonNullable<Awaited<ReturnType<typeof readReseau>>>;
      const p = r.people.find((x) => x.id === c.person) as (typeof r.people)[number];
      const draft = brouillon(r, lire(r, c.s, p), c.s.note, today);
      assert.equal(draft.mode, "existing");
      assert.ok(draft.changes.length > 0, "un changement de lien au moins");
      await saveDraft(mine.client, USER, draft, today, c.extras);

      const theirs = reseauFixtures();
      await withApp(theirs, async (a) => {
        const res = await a.saveCapture(structuredClone(draft));
        assert.equal(res.ok, true, res.error);
        if (c.extras?.linkedin) assert.equal((await a.updateContact(c.person, { linkedinUrl: c.extras.linkedin })).ok, true);
      });
      assert.deepEqual(rows(mine.db), rows(theirs));
    });
  }

  for (const patch of PATCHES) {
    it(`correction de fiche ${JSON.stringify(patch)}`, async () => {
      const mine = reseauDb();
      await updatePerson(mine.client, P.tom, patchRow(patch));
      const theirs = reseauFixtures();
      await withApp(theirs, async (a) => assert.equal((await a.updateContact(P.tom, { ...patch })).ok, true));
      assert.deepEqual(rows(mine.db), rows(theirs));
    });
  }

  for (const [i, x] of INTERACTIONS.entries()) {
    it(`échange noté n° ${i + 1} (${x.kind})`, async () => {
      const mine = reseauDb();
      await insertInteraction(mine.client, USER, P.tom, { id: `e0000000-0000-4000-8000-00000000000${i}`, ...x }, today);
      const theirs = reseauFixtures();
      await withApp(theirs, async (a) => assert.equal((await a.addInteraction(P.tom, { ...x })).ok, true));
      assert.deepEqual(rows(mine.db), rows(theirs));
    });
  }
});
