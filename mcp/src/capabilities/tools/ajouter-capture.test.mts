import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixedClock } from "../../core/clock.js";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { CAP, CAP_SENTINELS, TODAY } from "../../testing/capacites-db.js";
import { TEST_USER, testCtx } from "../../testing/context.js";
import { saisieCtx, saisieDb } from "../../testing/saisie-db.js";
import { NO, YES } from "../../testing/write-db.js";
import ajouterCapture from "./ajouter-capture.js";

type W = ReturnType<typeof saisieDb>;

/** Le bucket privé `interview-files`, simulé : sa politique (le chemin d'une ligne du compte, jamais remplacé, 5 Mo, trois types). */
function withStorage(w: W, opts: { fail?: boolean } = {}): Map<string, Uint8Array> {
  const objects = new Map<string, Uint8Array>();
  (w.client as unknown as { storage: unknown }).storage = {
    from: (bucket: string) => ({
      upload: async (path: string, bytes: Uint8Array, o: { contentType: string; upsert: boolean }) => {
        if (opts.fail) return { data: null, error: { statusCode: "500", message: "Internal Server Error" } };
        assert.equal(bucket, "interview-files");
        assert.equal(o.upsert, false, "jamais remplacée");
        if (!["image/jpeg", "image/png", "image/webp"].includes(o.contentType) || bytes.length > 5 * 1024 * 1024) {
          return { data: null, error: { statusCode: "415", message: "mime type not supported" } };
        }
        const row = w.db.interview_file?.find((f) => f.storage_path === path);
        if (!row || !path.startsWith(`${TEST_USER}/`))
          return { data: null, error: { statusCode: "403", message: "new row violates row-level security policy" } };
        if (objects.has(path)) return { data: null, error: { statusCode: "409", message: "The resource already exists" } };
        objects.set(path, bytes);
        return { data: { path }, error: null };
      },
    }),
  };
  return objects;
}

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("IHDR-fausse-image-png-pour-le-banc"),
]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("fausse-image-jpeg")]);
const b64 = (b: Buffer) => b.toString("base64");
/** Les captures écrites par le test (la base du banc en a déjà une, plantée en sentinelle). */
const added = (w: W) => (w.db.interview_file ?? []).filter((f) => f.id !== "file-1");
const run = (w: W, args: Parameters<typeof ajouterCapture.run>[1], answers: Record<string, unknown> = {}) =>
  ajouterCapture.run(saisieCtx(w, answers), args);

describe("outil ajouter_capture", () => {
  it("question d'abord ; puis la ligne (chemin imposé, empreinte, légende) et l'image dans le bucket privé", async () => {
    const w = saisieDb();
    const objects = withStorage(w);
    await assert.rejects(
      run(w, { entretien_id: CAP.interviewNova, image_base64: b64(PNG), legende: "Énoncé Q2" }),
      (e) => e instanceof InputRequiredSignal && /PNG/.test(JSON.stringify(e)),
    );
    assert.equal(added(w).length, 0, "rien avant la confirmation");
    const out = await run(
      w,
      {
        entretien_id: CAP.interviewNova,
        exercice_id: CAP.exerciseA,
        image_base64: `data:image/png;base64,${b64(PNG)}`,
        legende: "Énoncé Q2",
      },
      { confirmer: YES },
    );
    assert.equal(out.statut, "ajoutee");
    const sha = createHash("sha256").update(PNG).digest("hex");
    const row = added(w)[0] as Record<string, unknown>;
    assert.equal(row.storage_path, `${TEST_USER}/${CAP.interviewNova}/${out.capture?.id}.png`);
    assert.equal(row.mime, "image/png");
    assert.equal(row.bytes, PNG.length);
    assert.equal(row.sha256, sha);
    assert.equal(row.caption, "Énoncé Q2");
    assert.equal(row.exercise_id, CAP.exerciseA);
    assert.match(String(row.import_key), /^mcp:[0-9a-f]{40}$/);
    assert.deepEqual(objects.get(String(row.storage_path)), new Uint8Array(PNG));
    assert.equal(out.capture?.empreinte, sha);
    assert.ok(!JSON.stringify(out).includes(b64(PNG)), "l'image ne ressort jamais");
    assert.ok(!JSON.stringify(out).includes(CAP_SENTINELS.capture), "ni une autre capture");
  });

  it("la même image : rien en double (rejeu ou autre appel) ; deux images : deux captures, à la suite", async () => {
    const w = saisieDb();
    withStorage(w);
    await run(w, { entretien_id: CAP.interviewNova, image_base64: b64(PNG) }, { confirmer: YES });
    const again = await run(w, { entretien_id: CAP.interviewNova, image_base64: b64(PNG) }, { confirmer: YES });
    assert.equal(again.statut, "deja_la");
    assert.equal(added(w).length, 1);
    const second = await run(w, { entretien_id: CAP.interviewNova, image_base64: b64(JPEG) }, { confirmer: YES });
    assert.equal(second.statut, "ajoutee");
    assert.deepEqual(
      added(w).map((f) => f.position),
      [0, 1],
    );
  });

  it("le type se lit dans les octets : un texte, un type annoncé faux, plus de 5 Mo → refusé, rien d'écrit", async () => {
    const w = saisieDb();
    withStorage(w);
    const refused = (args: Parameters<typeof ajouterCapture.run>[1], re: RegExp) =>
      assert.rejects(
        run(w, args, { confirmer: YES }),
        (e) => e instanceof KairoError && e.code === "entree_invalide" && re.test(e.message),
      );
    await refused(
      { entretien_id: CAP.interviewNova, image_base64: b64(Buffer.from("<svg>pas une capture</svg>")) },
      /n'est pas une image JPG, PNG ou WebP/,
    );
    await refused({ entretien_id: CAP.interviewNova, image_base64: b64(PNG), type: "image/jpeg" }, /n'est pas une image/);
    await refused({ entretien_id: CAP.interviewNova, image_base64: `data:image/webp;base64,${b64(PNG)}` }, /n'est pas une image/);
    await refused({ entretien_id: CAP.interviewNova, image_base64: "pas du base64 !!!" }, /n'est pas du base64/);
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    await refused({ entretien_id: CAP.interviewNova, image_base64: b64(big) }, /dépasse 5 Mo/);
    await refused(
      { entretien_id: CAP.interviewAcme, exercice_id: CAP.exerciseA, image_base64: b64(PNG) },
      /n'appartient pas à cet entretien/,
    );
    assert.equal(added(w).length, 0);
  });

  it("refus de confirmation, image refusée par le bucket (ligne retirée), paywall, MCP en ligne : rien ne reste", async () => {
    const w = saisieDb();
    withStorage(w);
    assert.equal((await run(w, { entretien_id: CAP.interviewNova, image_base64: b64(PNG) }, { confirmer: NO })).statut, "refusee");
    assert.equal(added(w).length, 0);

    const f = saisieDb();
    withStorage(f, { fail: true });
    await assert.rejects(
      run(f, { entretien_id: CAP.interviewNova, image_base64: b64(PNG) }, { confirmer: YES }),
      (e) => e instanceof KairoError && e.code === "indisponible" && !/Internal Server Error/.test(e.message),
    );
    assert.equal(added(f).length, 0, "la ligne sans image est retirée");

    const p = saisieDb({ access: false });
    withStorage(p);
    await assert.rejects(
      run(p, { entretien_id: CAP.interviewNova, image_base64: b64(PNG) }, { confirmer: YES }),
      (e) => e instanceof KairoError && e.code === "abonnement_requis",
    );

    const h = saisieDb();
    withStorage(h);
    const http = { ...testCtx({ db: h.client as unknown as SupabaseClient, answers: { confirmer: YES }, clock: fixedClock(TODAY) }) };
    Object.assign(http, { user: { userId: TEST_USER, via: "http-bearer", scopes: [] } });
    await assert.rejects(
      ajouterCapture.run(http, { entretien_id: CAP.interviewNova, image_base64: b64(PNG) }),
      (e) => e instanceof KairoError && e.code === "indisponible" && /MCP en ligne/.test(e.message),
    );
    assert.equal(added(h).length, 0);
  });
});
