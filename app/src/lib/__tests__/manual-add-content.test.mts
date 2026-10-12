/**
 * Ajout à la main SANS adresse reconnue : retrouver l'offre que le compte voit déjà sous ce
 * titre, cette société et ce lieu. L'empreinte d'une annonce de page carrière porte son
 * identifiant depuis l'étape B des sources (`dedupe.offer_hash`, scraper) : l'empreinte de
 * contenu ne la retrouve plus, la comparaison se fait donc sur les lignes, avec la même
 * normalisation (casse, ponctuation, espaces). Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { findOpportunityByContent } = await import("../data");

const DIRECT = {
  id: "cat-1",
  title: "Software Engineer Intern – 2027",
  company: "NVIDIA",
  location: "US, CA, Santa Clara",
  source: "ats:workday:nvidia/NVIDIAExternalCareerSite",
};
// Même société, les mêmes mots dans l'ordre, un de plus : ce n'est pas la même annonce.
const NEIGHBOUR = { ...DIRECT, id: "cat-2", title: "Software Development Engineer Intern 2027" };

type Call = { op: string; args: unknown[] };

function fakeSb(rows: { id: string }[]) {
  const calls: Call[] = [];
  const sb = {
    // Une lecture par `from` : les candidates, puis l'offre retenue (filtrée par `eq("id", …)`).
    from: () => {
      let wanted: string | null = null;
      const builder: Record<string, unknown> = {};
      for (const op of ["select", "ilike", "eq", "order", "limit"]) {
        builder[op] = (...args: unknown[]) => {
          calls.push({ op, args });
          if (op === "eq" && args[0] === "id") wanted = String(args[1]);
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => void) =>
        resolve({ data: wanted ? rows.filter((row) => row.id === wanted) : rows, error: null });
      return builder;
    },
  };
  return { sb: sb as never, calls };
}

describe("findOpportunityByContent", () => {
  it("retrouve l'offre directe à la casse et à la ponctuation près", async () => {
    const { sb, calls } = fakeSb([NEIGHBOUR, DIRECT]);
    const found = await findOpportunityByContent(sb, "software engineer intern - 2027", "Nvidia", "US, CA, Santa Clara");
    assert.equal(found?.id, "cat-1");
    // Les candidates sont lues sur trois colonnes, largement ; l'offre retenue l'est en entier.
    assert.deepEqual(calls.find((c) => c.op === "select")?.args, ["id,title,company,location"]);
    assert.deepEqual(calls.find((c) => c.op === "limit")?.args, [1000]);
    assert.ok(calls.some((c) => c.op === "eq" && c.args[0] === "id" && c.args[1] === "cat-1"));
    // La base ne rend que des candidates (mots du titre et de la société, dans l'ordre).
    assert.deepEqual(
      calls.filter((c) => c.op === "ilike").map((c) => c.args),
      [["title", "%software%engineer%intern%2027%"], ["company", "%nvidia%"]],
    );
  });
  it("un autre lieu est une autre offre", async () => {
    const { sb } = fakeSb([DIRECT]);
    assert.equal(await findOpportunityByContent(sb, DIRECT.title, "NVIDIA", "Israel, Tel Aviv"), null);
  });
  it("aucune candidate", async () => {
    const { sb } = fakeSb([]);
    assert.equal(await findOpportunityByContent(sb, DIRECT.title, "NVIDIA", DIRECT.location), null);
  });
  it("les caractères joker d'un titre ne deviennent pas des jokers", async () => {
    const { sb, calls } = fakeSb([]);
    await findOpportunityByContent(sb, "C_C++ 100% Remote", "Acme", "Paris");
    const [title] = calls.filter((c) => c.op === "ilike").map((c) => c.args);
    assert.deepEqual(title, ["title", "%c\\_c%100%remote%"]);
  });
});
