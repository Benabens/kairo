/**
 * Suppression d'un compte — tests SANS réseau : tous les fichiers du compte sont trouvés
 * (sous-dossiers et pages de 1 000 compris) ; un abonnement déjà terminé ou inconnu de Stripe
 * ne bloque pas la suppression, un abonnement en cours est résilié.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { cancelIfRunning, deleteCustomerIfAny, listFilesUnder } = await import("../account-delete");

type Entry = { name: string; id: string | null };

/** Un compartiment en mémoire qui répond comme l'API Storage : un niveau à la fois, dossiers à id null. */
function bucketOf(paths: string[]) {
  const calls: string[] = [];
  return {
    calls,
    async list(prefix: string, { limit, offset }: { limit: number; offset: number }) {
      calls.push(`${prefix}@${offset}`);
      const level = new Map<string, Entry>();
      for (const path of paths) {
        if (!path.startsWith(`${prefix}/`)) continue;
        const [head, ...rest] = path.slice(prefix.length + 1).split("/");
        level.set(head, { name: head, id: rest.length ? null : `id-${path}` });
      }
      return { data: [...level.values()].slice(offset, offset + limit), error: null };
    },
  };
}

describe("listFilesUnder", () => {
  it("descend dans les dossiers d'un entretien ou d'une candidature", async () => {
    const paths = ["u1/cv.pdf", "u1/i1/c1.png", "u1/i1/c2.png", "u1/i2/a/b.png"];
    const bucket = bucketOf([...paths, "u2/cv.pdf"]);
    assert.deepEqual((await listFilesUnder(bucket, "u1")).sort(), paths.sort());
  });

  it("lit toutes les pages au-delà de 1 000 fichiers", async () => {
    const paths = Array.from({ length: 2500 }, (_, i) => `u1/f${i}.pdf`);
    const bucket = bucketOf(paths);
    assert.equal((await listFilesUnder(bucket, "u1")).length, 2500);
    assert.deepEqual(bucket.calls, ["u1@0", "u1@1000", "u1@2000"]);
  });

  it("une erreur de liste arrête tout", async () => {
    const bucket = { list: async () => ({ data: null, error: { message: "boom" } }) };
    await assert.rejects(listFilesUnder(bucket, "u1"), /boom/);
  });
});

describe("cancelIfRunning", () => {
  function subscriptions(status: string | Error) {
    const cancelled: string[] = [];
    return {
      cancelled,
      async retrieve() {
        if (status instanceof Error) throw status;
        return { status };
      },
      async cancel(id: string) {
        cancelled.push(id);
        return {};
      },
    };
  }

  it("résilie un abonnement en cours", async () => {
    const s = subscriptions("active");
    assert.equal(await cancelIfRunning(s, "sub_1"), "canceled");
    assert.deepEqual(s.cancelled, ["sub_1"]);
  });

  it("ne rappelle pas Stripe pour un abonnement déjà terminé", async () => {
    for (const status of ["canceled", "incomplete_expired"]) {
      const s = subscriptions(status);
      assert.equal(await cancelIfRunning(s, "sub_1"), "already-ended");
      assert.deepEqual(s.cancelled, []);
    }
  });

  it("un abonnement inconnu de Stripe ne bloque pas, une autre erreur si", async () => {
    const missing = Object.assign(new Error("No such subscription"), { code: "resource_missing" });
    assert.equal(await cancelIfRunning(subscriptions(missing), "sub_1"), "already-ended");
    await assert.rejects(cancelIfRunning(subscriptions(new Error("réseau")), "sub_1"), /réseau/);
  });
});


describe("deleteCustomerIfAny", () => {
  function customers(fail?: Error & { code?: string }) {
    const deleted: string[] = [];
    return {
      deleted,
      async del(id: string) {
        if (fail) throw fail;
        deleted.push(id);
        return { id, deleted: true };
      },
    };
  }

  it("supprime le client Stripe (et sa carte) quand le compte en a un", async () => {
    const c = customers();
    assert.equal(await deleteCustomerIfAny(c, "cus_1"), "deleted");
    assert.deepEqual(c.deleted, ["cus_1"]);
  });

  it("ne fait rien sans client, et un client déjà absent ne bloque pas", async () => {
    const c = customers();
    assert.equal(await deleteCustomerIfAny(c, null), "none");
    assert.deepEqual(c.deleted, []);
    const missing = Object.assign(new Error("No such customer"), { code: "resource_missing" });
    assert.equal(await deleteCustomerIfAny(customers(missing), "cus_x"), "none");
  });

  it("toute autre erreur arrête la suppression (le compte reste, on peut relancer)", async () => {
    const boom = Object.assign(new Error("api down"), { code: "api_error" });
    await assert.rejects(() => deleteCustomerIfAny(customers(boom), "cus_1"));
  });
});
