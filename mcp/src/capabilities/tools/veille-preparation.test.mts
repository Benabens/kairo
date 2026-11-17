/**
 * Leviers › Veille compétences (`ajouter_veille`, `veille_competences`) et ajouts privés de
 * préparation (`noter_preparation`, `mes_ajouts` de `preparation_entretien`) — migration 221.
 * Officiel seulement sur un domaine officiel de la fiche ; le catalogue public n'est jamais touché.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { PREP_CATALOGUE } from "../../kairo/generated/prep-catalogue.js";
import { blockedAddress, fetchImage, imageUrl, transport } from "../../kairo/veille-capture.js";
import { TEST_USER } from "../../testing/context.js";
import { trainingCtx, trainingDb } from "../../testing/training-db.js";
import { YES } from "../../testing/write-db.js";
import ajouterVeille from "./ajouter-veille.js";
import annuler from "./annuler.js";
import modifierVeille from "./modifier-veille.js";
import noterPrep from "./noter-preparation.js";
import preparation from "./preparation-entretien.js";
import retirerVeille from "./retirer-veille.js";
import veille from "./veille-competences.js";

type W = ReturnType<typeof trainingDb>;
const POST = {
  resume: "Les équipes data cherchent du SQL solide et des pipelines Python testés, plus que des notebooks.",
  competences: ["Python", "PostgreSQL", "python", "dbt"],
  auteur: "Une ingénieure data",
  lien: "https://www.linkedin.com/posts/une-ingenieure_data-activity-1?utm_source=share&utm_medium=member_desktop",
  date_post: "2026-01-08",
};
const add = (w: W, args: Parameters<typeof ajouterVeille.run>[1]) => ajouterVeille.run(trainingCtx(w), args);
const edit = (w: W, args: Parameters<typeof modifierVeille.run>[1]) => modifierVeille.run(trainingCtx(w), args);
const prep = (w: W, args: Parameters<typeof noterPrep.run>[1], answers: Record<string, unknown> = { confirmer: YES }) =>
  noterPrep.run(trainingCtx(w, answers), args);
const undo = (w: W, jeton: string) => annuler.run(trainingCtx(w, { confirmer: YES }), { jeton });

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("IHDR-capture-du-post")]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("autre-capture-jpeg")]);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

const FDE = {
  resume: "Ce que je viserais pour devenir Forward Deployed Engineer en 2026 : livrer chez le client, du prototype à la prod.",
  competences: ["Python", "TypeScript", "RAG"],
  lien: "https://www.linkedin.com/posts/fde-2026-activity-9?utm_source=share",
  auteur: "Une ingénieure FDE",
  role: "Forward Deployed Engineer",
  priorites: [
    { competence: "python", niveau: "indispensable" as const },
    { competence: "Kubernetes", niveau: "bonus" as const },
  ],
  projets: [
    { titre: "Un agent RAG déployé chez un client fictif", detail: "Avec ses évals." },
    { titre: "Une intégration de bout en bout" },
  ],
  sources: [{ url: "https://example.org/roadmap-fde", titre: "La roadmap", auteur: "A. Martin" }],
  notes: "À commencer après les partiels.",
};

/** Le transport des images, simulé : une adresse → une réponse. */
function images(routes: Record<string, { status: number; location?: string; bytes?: Buffer }>): string[] {
  const seen: string[] = [];
  transport.get = async (url) => {
    seen.push(url.toString());
    const r = routes[url.toString()];
    if (!r) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return { status: r.status, location: r.location ?? null, bytes: new Uint8Array(r.bytes ?? Buffer.alloc(0)) };
  };
  return seen;
}

describe("outil ajouter_veille", () => {
  it("écrit sans question, garde les compétences citées sans doublon et l'adresse sans suivi", async () => {
    const w = trainingDb();
    const out = await add(w, POST);
    assert.equal(out.statut, "ajoutee");
    const [row] = w.db.skill_post;
    assert.deepEqual(row?.skills, ["Python", "PostgreSQL", "dbt"]);
    assert.equal(row?.source_url, "https://www.linkedin.com/posts/une-ingenieure_data-activity-1");
    assert.equal(row?.origin, "mcp");
    assert.equal(row?.posted_on, "2026-01-08");
    assert.equal(row?.role, undefined, "un simple post n'écrit rien de la cible");
    assert.ok(out.annulation);
  });

  it("une écriture solo : pas d'argument `confirme`, une raison écrite", () => {
    assert.ok(ajouterVeille.solo && ajouterVeille.solo.length >= 20);
    assert.equal("confirme" in ajouterVeille.input.shape, false);
  });

  it("le même post (même adresse) : rien en double ; http : refusé", async () => {
    const w = trainingDb();
    await add(w, POST);
    const again = await add(w, { ...POST, lien: "https://www.linkedin.com/posts/une-ingenieure_data-activity-1#comments" });
    assert.equal(again.statut, "deja_la");
    assert.match(again.message, /modifier_veille/);
    assert.equal(w.db.skill_post.length, 1);
    await assert.rejects(
      add(w, { ...POST, lien: "http://example.org/post" }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
  });

  it("une cible : rôle, priorités (compétence ajoutée si absente), projets, sources, notes, capture en base64", async () => {
    const w = trainingDb();
    const out = await add(w, { ...FDE, image_base64: `data:image/png;base64,${PNG.toString("base64")}` });
    assert.equal(out.statut, "ajoutee");
    assert.equal(out.capture.statut, "gardee");
    const [row] = w.db.skill_post;
    assert.equal(row?.role, "Forward Deployed Engineer");
    assert.deepEqual(row?.skills, ["Python", "TypeScript", "RAG", "Kubernetes"]);
    assert.deepEqual(row?.skill_priority, { Python: "core", Kubernetes: "bonus" });
    assert.deepEqual(row?.projects, [
      { title: "Un agent RAG déployé chez un client fictif", detail: "Avec ses évals.", done: false },
      // Pas de clé à null : la base (222) la refuse (bug vu en prod le 18/11).
      { title: "Une intégration de bout en bout", done: false },
    ]);
    assert.deepEqual(row?.sources, [{ url: "https://example.org/roadmap-fde", title: "La roadmap", author: "A. Martin" }]);
    assert.equal(row?.notes, "À commencer après les partiels.");
    // Le chemin imposé par la base et l'empreinte des octets ; les octets attendent dans la boîte.
    assert.equal(row?.image_path, `${TEST_USER}/${out.fiche.id}.png`);
    assert.equal(row?.image_mime, "image/png");
    assert.equal(row?.image_bytes, PNG.length);
    assert.equal(row?.image_sha256, sha(PNG));
    const [box] = w.db.skill_post_image_inbox;
    assert.equal(box?.post_id, out.fiche.id);
    assert.equal(box?.data, `\\x${PNG.toString("hex")}`);
    assert.equal(box?.sha256, sha(PNG));
    assert.match(out.message, /cible « Forward Deployed Engineer »/);
    assert.match(out.message, /2 projets à faire/);
  });

  it("annuler retire la fiche (et sa capture en attente part avec elle)", async () => {
    const w = trainingDb();
    const out = await add(w, { ...FDE, image_base64: PNG.toString("base64") });
    assert.ok(out.annulation);
    await undo(w, out.annulation.jeton);
    assert.equal(w.db.skill_post.length, 0);
  });

  it("une source qui n'est pas https, un base64 qui n'est pas une image : refusés, rien d'écrit", async () => {
    const w = trainingDb();
    await assert.rejects(
      add(w, { ...FDE, sources: [{ url: "http://example.org/x" }] }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
    await assert.rejects(
      add(w, { ...FDE, image_base64: Buffer.from("du texte, pas une image").toString("base64") }),
      (e) => e instanceof KairoError && /PNG, JPEG ou WebP/.test(e.message),
    );
    assert.equal(w.db.skill_post.length, 0);
  });

  it("capture par adresse : suivie à la main, type lu aux octets ; refusée par son site → fiche gardée sans", async () => {
    const real = transport.get;
    try {
      const seen = images({
        "https://media.example.org/post.png": { status: 302, location: "/cdn/post-final.png" },
        "https://media.example.org/cdn/post-final.png": { status: 200, bytes: PNG },
        "https://media.example.org/prive.png": { status: 403 },
      });
      const w = trainingDb();
      const ok = await add(w, { ...FDE, image_url: "https://media.example.org/post.png" });
      assert.equal(ok.capture.statut, "gardee");
      assert.deepEqual(seen, ["https://media.example.org/post.png", "https://media.example.org/cdn/post-final.png"]);
      assert.equal(w.db.skill_post[0]?.image_sha256, sha(PNG));
      const ko = await add(w, { ...POST, image_url: "https://media.example.org/prive.png" });
      assert.equal(ko.statut, "ajoutee");
      assert.equal(ko.capture.statut, "refusee");
      assert.match(ko.message, /Capture non gardée/);
      assert.equal(w.db.skill_post[1]?.image_path, undefined);
    } finally {
      transport.get = real;
    }
  });
});

describe("capture par adresse : garde-fous réseau", () => {
  it("https seulement, aucune adresse privée, locale ou réservée (écrite en chiffres ou atteinte par redirection)", async () => {
    for (const bad of [
      "http://example.org/a.png",
      "https://127.0.0.1/a.png",
      "https://10.1.2.3/a.png",
      "https://[::1]/a.png",
      "https://[::ffff:192.168.1.1]/a.png",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/a.png",
      "https://intranet/a.png",
      "https://svc.internal/a.png",
      "https://user:pw@example.org/a.png",
      "https://example.org:8443/a.png",
    ]) {
      assert.throws(
        () => imageUrl(bad),
        (e) => e instanceof KairoError,
        bad,
      );
    }
    assert.equal(imageUrl("https://media.licdn.com/dms/image/x.png").hostname, "media.licdn.com");
    for (const ip of [
      "10.0.0.1",
      "172.20.1.1",
      "192.168.0.10",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
    ])
      assert.equal(blockedAddress(ip), true, ip);
    for (const ip of ["93.184.216.34", "2606:4700::6810:84e5"]) assert.equal(blockedAddress(ip), false, ip);
    const real = transport.get;
    try {
      images({ "https://cdn.example.org/a.png": { status: 301, location: "https://169.254.169.254/x.png" } });
      await assert.rejects(fetchImage("https://cdn.example.org/a.png", new AbortController().signal), (e) => e instanceof KairoError);
      images({
        "https://a.example.org/1": { status: 302, location: "https://a.example.org/2" },
        "https://a.example.org/2": { status: 302, location: "https://a.example.org/3" },
        "https://a.example.org/3": { status: 302, location: "https://a.example.org/4" },
        "https://a.example.org/4": { status: 302, location: "https://a.example.org/5" },
      });
      await assert.rejects(fetchImage("https://a.example.org/1", new AbortController().signal), /redirections/);
    } finally {
      transport.get = real;
    }
  });
});

describe("outil modifier_veille", () => {
  it("cocher un projet par son titre ; une liste donnée remplace ; seuls les changements s'écrivent ; annuler remet", async () => {
    const w = trainingDb();
    const { fiche } = await add(w, FDE);
    const id = String(fiche.id);
    const out = await edit(w, {
      id,
      cocher: [{ projet: "une intégration de bout en bout", fait: true }],
      notes: "À commencer après les partiels.",
    });
    assert.equal(out.statut, "modifiee");
    assert.deepEqual(out.changements, ["projets"], "les notes identiques ne s'écrivent pas");
    assert.equal((w.db.skill_post[0]?.projects as { done: boolean }[])[1]?.done, true);
    const role = await edit(w, { id, role: null, sources: [] });
    assert.deepEqual(role.changements.sort(), ["rôle visé", "sources"]);
    assert.equal(w.db.skill_post[0]?.role, null);
    assert.ok(role.annulation);
    await undo(w, role.annulation.jeton);
    assert.equal(w.db.skill_post[0]?.role, "Forward Deployed Engineer");
    assert.equal((w.db.skill_post[0]?.sources as unknown[]).length, 1);
    assert.equal((await edit(w, { id, notes: "À commencer après les partiels." })).statut, "inchangee");
    await assert.rejects(
      edit(w, { id, cocher: [{ projet: "Projet inconnu", fait: true }] }),
      (e) => e instanceof KairoError && /Un agent RAG/.test(e.message),
    );
  });

  it("une nouvelle capture remplace l'attendue ; annuler remet l'ancienne empreinte (la nouvelle ne sera jamais rangée)", async () => {
    const w = trainingDb();
    const { fiche } = await add(w, { ...FDE, image_base64: PNG.toString("base64") });
    const id = String(fiche.id);
    const out = await edit(w, { id, image_base64: JPEG.toString("base64") });
    assert.equal(out.capture.statut, "gardee");
    assert.equal(w.db.skill_post[0]?.image_path, `${TEST_USER}/${id}.jpg`);
    assert.equal(w.db.skill_post[0]?.image_sha256, sha(JPEG));
    assert.equal(w.db.skill_post_image_inbox.length, 1, "une seule capture en attente par fiche");
    assert.ok(out.annulation);
    await undo(w, out.annulation.jeton);
    assert.equal(w.db.skill_post[0]?.image_path, `${TEST_USER}/${id}.png`);
    assert.equal(w.db.skill_post[0]?.image_sha256, sha(PNG));
    const gone = await edit(w, { id, retirer_capture: true });
    assert.equal(gone.capture.statut, "retiree");
    assert.equal(w.db.skill_post[0]?.image_path, null);
    assert.equal(w.db.skill_post[0]?.image_sha256, null);
  });

  it("fiche inconnue : introuvable", async () => {
    const w = trainingDb();
    await assert.rejects(
      edit(w, { id: "5c11a000-0000-4000-8000-00000000dead", notes: "x" }),
      (e) => e instanceof KairoError && e.code === "introuvable",
    );
  });
});

describe("outil retirer_veille", () => {
  it("retire sans question ; annuler la remet à l'identique (même id, même cible) ; déjà absente : rien", async () => {
    const w = trainingDb();
    const { fiche } = await add(w, FDE);
    const id = String(fiche.id);
    const before = { ...w.db.skill_post[0] };
    const out = await retirerVeille.run(trainingCtx(w), { id });
    assert.equal(out.statut, "retiree");
    assert.equal(w.db.skill_post.length, 0);
    assert.ok(out.annulation);
    await undo(w, out.annulation.jeton);
    assert.equal(w.db.skill_post[0]?.id, id);
    assert.deepEqual(w.db.skill_post[0]?.projects, before.projects);
    assert.equal(w.db.skill_post[0]?.role, before.role);
    await retirerVeille.run(trainingCtx(w), { id });
    assert.equal((await retirerVeille.run(trainingCtx(w), { id })).statut, "deja_absente");
  });
});

describe("outil veille_competences", () => {
  it("les plus citées, une fois par fiche, sous un seul nom ; filtre par compétence", async () => {
    const w = trainingDb();
    await add(w, POST);
    await add(w, {
      resume: "Retour d'entretien : on m'a demandé du SQL et de la conception de système.",
      competences: ["SQL", "System design"],
      lien: "https://www.linkedin.com/posts/autre-activity-2",
    });
    const out = await veille.run(trainingCtx(w), {});
    assert.equal(out.total, 2);
    assert.deepEqual(out.plus_citees[0], { competence: "SQL", fiches: 2, indispensable: 0, derniere_fois: "2026-01-10" });
    const sql = await veille.run(trainingCtx(w), { competence: "postgres" });
    assert.equal(sql.total, 2, "« postgres » = SQL dans le vocabulaire");
    const dbt = await veille.run(trainingCtx(w), { competence: "dbt" });
    assert.equal(dbt.total, 1);
    assert.match(veille.render(out), /SQL \(2\)/);
  });

  it("base sans la 221 : indisponible", async () => {
    const w = trainingDb({ withoutTables: ["skill_post"] });
    await assert.rejects(veille.run(trainingCtx(w), {}), (e) => e instanceof KairoError && e.code === "indisponible");
  });
});

describe("outil noter_preparation", () => {
  const optiver = PREP_CATALOGUE.companies.find((c) => c.key === "optiver");
  const round = optiver?.rounds[0];

  it("source sur le domaine officiel de la fiche : officiel ; complète un tour du catalogue", async () => {
    const w = trainingDb();
    const out = await prep(w, {
      entreprise: "Optiver",
      tour: round?.title ?? "",
      resume: "Le test en ligne mêle calcul mental et séquences, à faire d'une traite.",
      source_url: "https://optiver.com/working-at-optiver/career-opportunities/",
      source_libelle: "Page carrières",
      citation: "online assessment",
    });
    assert.equal(out.statut, "ajoute");
    assert.equal(out.fiabilite, "officiel");
    assert.equal(out.tour_du_catalogue, true);
    const [row] = w.db.prep_entry;
    assert.equal(row?.company_key, "optiver");
    assert.equal(row?.round_slug, round?.slug);
    assert.equal(row?.reliability, "official");
    assert.equal(row?.checked_on, "2026-01-10", "lu aujourd'hui par défaut");
  });

  it("autre domaine, ou pas de fiche : retours de candidats, avec la raison", async () => {
    const w = trainingDb();
    const reddit = await prep(w, {
      entreprise: "Optiver",
      tour: "Entretien avec un trader",
      resume: "Un candidat dit qu'on lui a fait estimer le nombre de stations-service en Suisse.",
      source_url: "https://www.reddit.com/r/quant/comments/abc",
    });
    assert.equal(reddit.fiabilite, "retours de candidats");
    assert.equal(reddit.tour_du_catalogue, false);
    assert.match(reddit.pourquoi, /reddit\.com n'est pas un domaine officiel/);
    assert.equal(w.db.prep_entry[0]?.round_slug, "entretien-avec-un-trader");
    const nova = await prep(w, {
      entreprise: "Nova Trading",
      tour: "Test en ligne",
      resume: "HackerRank de 90 minutes, deux exercices.",
      source_url: "https://novatrading.example/careers",
    });
    assert.equal(nova.fiabilite, "retours de candidats");
    assert.match(nova.pourquoi, /pas de fiche/);
    assert.equal(w.db.prep_entry[1]?.company_key, "nova-trading");
  });

  it("même tour : mis à jour, pas doublé ; identique : rien ; annuler remet comme avant", async () => {
    const w = trainingDb();
    const base = { entreprise: "Jane Street", tour: "Final", resume: "Trois entretiens d'affilée, dont un de probas." } as const;
    await prep(w, base);
    const up = await prep(w, { ...base, resume: "Trois entretiens d'affilée : probas, code, et un de mise en situation." });
    assert.equal(up.statut, "mis_a_jour");
    assert.equal(w.db.prep_entry.length, 1);
    assert.equal(
      (await prep(w, { ...base, resume: "Trois entretiens d'affilée : probas, code, et un de mise en situation." }, {})).statut,
      "deja_la",
    );
    assert.ok(up.annulation);
    await annuler.run(trainingCtx(w, { confirmer: YES }), { jeton: up.annulation.jeton });
    assert.equal(w.db.prep_entry[0]?.summary, base.resume);
  });

  it("preparation_entretien rend tes ajouts à part du catalogue", async () => {
    const w = trainingDb();
    await prep(w, { entreprise: "Jane Street", tour: "Final", resume: "Trois entretiens d'affilée, dont un de probas." });
    const out = await preparation.run(trainingCtx(w), { entreprise: "Jane Street" });
    assert.equal(out.mes_ajouts.length, 1);
    assert.equal(out.mes_ajouts[0]?.fiabilite, "retours de candidats");
    assert.equal(out.mes_ajouts[0]?.tour_du_catalogue, true);
    assert.match(preparation.render(out), /## Tes ajouts \(privés, pas le catalogue de Kairo\)/);
    const other = await preparation.run(trainingCtx(w), { entreprise: "Optiver" });
    assert.equal(other.mes_ajouts.length, 0);
  });

  it("citation de plus de 25 mots : refusée", async () => {
    const w = trainingDb();
    await assert.rejects(
      prep(w, { entreprise: "Optiver", tour: "Test", resume: "Un résumé assez long.", citation: Array(30).fill("mot").join(" ") }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
  });
});
