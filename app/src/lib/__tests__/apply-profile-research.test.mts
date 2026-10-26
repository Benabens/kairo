/** Profil candidat — « Recherche et publications » (brief du 26/10) : la liste de ses travaux que
 * le copilote cite (scraper/apply/research.py lit la même forme). Logique pure. `npm test`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const P = await import("../apply-profile");

const PAPER = {
  kind: "paper",
  title: "Sparse Attention for Limit Order Books",
  authors: ["Ada Martin", "Bo Chen"],
  position: 1,
  venue: "ICML 2026",
  date: "2026-07",
  status: "published",
  link: "https://arxiv.org/abs/2607.01234",
  supervisor: "",
};

/** Le texte que Postgres mesure (`octet_length(data::text)`, migration 050) : « , » et « : » suivis d'une espace. */
function jsonbText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(jsonbText).join(", ")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${jsonbText(v)}`).join(", ")}}`;
  return JSON.stringify(value);
}

describe("profil candidat : recherche et publications", () => {
  it("un profil vide n'en a aucune — rien n'est supposé", () => {
    assert.deepEqual(P.EMPTY_PROFILE.research, []);
    assert.deepEqual(P.cleanProfile({}).research, []);
  });

  it("garde chaque travail tel qu'elle l'a écrit, dans son ordre", () => {
    const p = P.cleanProfile({ research: [PAPER, { ...PAPER, kind: "poster", title: "Order Flow Toxicity", status: "submitted" }] });
    assert.deepEqual(p.research[0], PAPER);
    assert.deepEqual(p.research.map((r) => [r.kind, r.title, r.status]), [["paper", "Sparse Attention for Limit Order Books", "published"], ["poster", "Order Flow Toxicity", "submitted"]]);
  });

  it("un type inconnu ou un titre vide : le travail est ignoré, jamais réparé", () => {
    const p = P.cleanProfile({ research: [{ ...PAPER, kind: "blog" }, { ...PAPER, title: "  " }, "Sparse Attention", null, PAPER] });
    assert.equal(p.research.length, 1);
  });

  it("ce qui sort de sa forme est tu : statut, rang, date, lien", () => {
    const [r] = P.cleanProfile({
      research: [{ ...PAPER, status: "under review", position: 3, date: "juillet 2026", link: "javascript:alert(1)", authors: ["Ada Martin", "", 7, "Bo Chen"] }],
    }).research;
    assert.equal(r.status, "");
    assert.equal(r.position, null); // 3 sur 2 auteurs
    assert.equal(r.date, "");
    assert.equal(r.link, "");
    assert.deepEqual(r.authors, ["Ada Martin", "Bo Chen"]);
    // Un lien sans protocole est lu comme https, une année seule est une date.
    const [s] = P.cleanProfile({ research: [{ ...PAPER, link: "arxiv.org/abs/2607.01234", date: "2026" }] }).research;
    assert.equal(s.link, "https://arxiv.org/abs/2607.01234");
    // Relecture du 26/10 : un lien trop long est refusé, jamais gardé tronqué (comme le worker).
    const [far] = P.cleanProfile({ research: [{ ...PAPER, link: `https://x.org/${"a".repeat(400)}` }] }).research;
    assert.equal(far.link, "");
    assert.equal(s.date, "2026");
  });

  it("le profil le plus long tient dans la base (32 Ko), quels que soient ses caractères", () => {
    const long = (n: number) => "€".repeat(n);
    const item = { kind: "thesis", title: long(400), authors: Array.from({ length: 40 }, () => long(200)), position: 1, venue: long(400), date: "2026-07", status: "in_preparation", link: `https://x.org/${long(900)}`, supervisor: long(300) };
    const many = (n: number, len: number) => Array.from({ length: n }, (_, i) => `${i}${long(len)}`);
    const p = P.cleanProfile({
      identity: { first_name: long(99), last_name: long(99), email: long(200), university_email: long(200), phone: long(40), city: long(99), country: "CH" },
      links: { linkedin: long(300), github: long(300), website: long(300) },
      skills: { programming_languages: many(80, 60) },
      education: {
        school: long(200), degree: long(200), field: long(200), field_aliases: many(30, 200), high_school: long(200), high_school_country: long(99), gpa: long(60),
        gpa_tables: [4, 5, 6, 10, 20, 100].map((to) => ({ name: long(99), to, points: Array.from({ length: 12 }, (_, i) => [i + 0.123456789, (to * i) / 12 + 0.123456789]) })),
      },
      employment: { current: long(200) },
      spoken_languages: many(30, 60),
      role_preference: many(30, 80),
      application: { heard_from: long(200) },
      research: Array.from({ length: 60 }, () => item),
    });
    assert.ok(p.research.length > 0);
    assert.equal(p.education.gpa_tables.length, 6);
    assert.ok(Buffer.byteLength(jsonbText(p)) <= 32768, `${Buffer.byteLength(jsonbText(p))} octets`);
  });
});
