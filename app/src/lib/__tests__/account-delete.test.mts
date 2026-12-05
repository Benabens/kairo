/**
 * Suppression d'un compte — tests SANS réseau : tous les fichiers du compte sont trouvés
 * (sous-dossiers et pages de 1 000 compris) ; un abonnement déjà terminé ou inconnu de Stripe
 * ne bloque pas la suppression, un abonnement en cours est résilié.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { cancelIfRunning, confirmationMatches, deleteAccount, deleteCustomerIfAny, listFilesUnder } = await import("../account-delete");
const { ACCOUNT_DELETED_COMMENT } = await import("../account-mail");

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
      async cancel(id: string, params?: { cancellation_details?: { comment?: string } }) {
        cancelled.push(id);
        assert.equal(params?.cancellation_details?.comment, ACCOUNT_DELETED_COMMENT);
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

describe("confirmationMatches : la personne retape l'adresse de son compte", () => {
  it("accepte l'adresse, sans tenir compte de la casse ni des espaces autour", () => {
    assert.equal(confirmationMatches(" Ada@Example.org ", "ada@example.org"), true);
  });
  it("refuse une autre adresse, le vide, l'ancien mot SUPPRIMER, et un compte sans adresse", () => {
    assert.equal(confirmationMatches("bob@example.org", "ada@example.org"), false);
    assert.equal(confirmationMatches("", "ada@example.org"), false);
    assert.equal(confirmationMatches("SUPPRIMER", "ada@example.org"), false);
    assert.equal(confirmationMatches("", ""), false);
    assert.equal(confirmationMatches(null, "ada@example.org"), false);
  });
});

describe("deleteAccount : abonnement, carte, fichiers, données, puis l'e-mail", () => {
  /** Un monde en mémoire : chaque étape note ce qu'elle fait, une étape peut échouer. */
  function world(opts: { fail?: string; status?: string; files?: string[]; stripe?: boolean } = {}) {
    const log: string[] = [];
    const sent: Array<{ to: string; subject: string; text: string }> = [];
    const files = new Set(opts.files ?? ["u1/cv.pdf"]);
    const boom = (step: string) => {
      if (opts.fail === step) throw Object.assign(new Error(step), { code: "api_error" });
    };
    const deps = {
      stripe: opts.stripe === false ? null : {
        subscriptions: {
          async retrieve() { return { status: opts.status ?? "active" }; },
          async cancel(id: string, params?: { cancellation_details?: { comment?: string } }) {
            boom("subscription");
            log.push(`cancel ${id} ${params?.cancellation_details?.comment ?? ""}`.trim());
            return {};
          },
        },
        customers: { async del(id: string) { boom("customer"); log.push(`del ${id}`); return {}; } },
      },
      bucket: (name: string) => ({
        async list(prefix: string) {
          return { data: name === "apply-documents" ? [...files].filter((f) => f.startsWith(`${prefix}/`)).map((f) => ({ name: f.split("/")[1] as string, id: f })) : [], error: null };
        },
        async remove(paths: string[]) {
          if (opts.fail === "files") return { error: { message: "denied" } };
          for (const p of paths) { files.delete(p); log.push(`rm ${p}`); }
          return { error: null };
        },
      }),
      async begin() { boom("begin"); log.push("begin"); },
      async eraseData() { boom("data"); log.push("erase"); },
      async sendMail(to: string, mail: { subject: string; text: string }) { sent.push({ to, ...mail }); return true; },
      now: new Date("2026-12-05T20:00:00Z"),
    };
    return { log, sent, files, deps };
  }
  const target = { userId: "u1", email: "ada@example.org", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_1", subscriptionStatus: "active" };

  it("dans l'ordre : résiliation marquée « compte supprimé », client Stripe, fichiers, données ; puis l'e-mail", async () => {
    const w = world();
    const out = await deleteAccount(target, w.deps);
    assert.deepEqual(out, { ok: true, mailed: true });
    assert.deepEqual(w.log, ["begin", `cancel sub_1 ${ACCOUNT_DELETED_COMMENT}`, "del cus_1", "rm u1/cv.pdf", "erase"]);
    assert.equal(w.sent.length, 1);
    assert.equal(w.sent[0]?.to, "ada@example.org");
    assert.equal(w.sent[0]?.subject, "Ton compte Kairo est supprimé");
    assert.match(w.sent[0]?.text ?? "", /5 décembre 2026/);
  });

  for (const step of ["begin", "subscription", "customer", "files", "data"]) {
    it(`un échec à l'étape « ${step} » arrête tout : rien après, aucun e-mail, le compte peut relancer`, async () => {
      const w = world({ fail: step });
      const out = await deleteAccount(target, w.deps);
      assert.equal(out.ok, false);
      if (!out.ok) {
        assert.equal(out.step, step);
        assert.match(out.message, /ben@kairocareer\.app/);
      }
      assert.equal(w.sent.length, 0);
      assert.ok(!w.log.includes("erase"));
    });
  }

  it("un abonnement déjà terminé n'est pas rappelé chez Stripe ; sans client Stripe, rien à effacer là-bas", async () => {
    const w = world({ status: "canceled" });
    const out = await deleteAccount({ ...target, stripeCustomerId: null, subscriptionStatus: "canceled" }, w.deps);
    assert.equal(out.ok, true);
    assert.deepEqual(w.log, ["begin", "rm u1/cv.pdf", "erase"]);
  });

  it("Stripe injoignable d'ici alors qu'un abonnement court peut-être : on ne supprime pas", async () => {
    const w = world({ stripe: false });
    const out = await deleteAccount(target, w.deps);
    assert.equal(out.ok, false);
    if (!out.ok) assert.equal(out.step, "subscription");
    assert.deepEqual(w.log, ["begin"]);
  });

  it("un compte sans adresse est supprimé sans e-mail", async () => {
    const w = world();
    assert.deepEqual(await deleteAccount({ ...target, email: null }, w.deps), { ok: true, mailed: false });
  });
});
