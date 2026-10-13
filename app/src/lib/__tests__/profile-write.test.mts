/**
 * Écriture du profil avant / après la migration 101 (`profile.alert_email`) — fonction pure,
 * sans réseau : l'accueil et Réglages ne tombent pas si l'app est en ligne avant la colonne.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { writeProfileFields } = await import("../data");

const fields = { headline: "Stage", alert_threshold: 75, alert_email: true };
const MISSING = "Could not find the 'alert_email' column of 'profile' in the schema cache";

describe("writeProfileFields", () => {
  it("écrit tout quand la base a la colonne", async () => {
    const written: object[] = [];
    await writeProfileFields(fields, async (row) => {
      written.push(row);
      return { error: null };
    });
    assert.deepEqual(written, [fields]);
  });

  it("sans la colonne, le reste du profil s'écrit quand même", async () => {
    const written: object[] = [];
    await writeProfileFields(fields, async (row) => {
      written.push(row);
      return { error: "alert_email" in row ? { message: MISSING } : null };
    });
    assert.deepEqual(written, [fields, { headline: "Stage", alert_threshold: 75 }]);
  });

  it("une autre erreur n'est ni rejouée ni avalée", async () => {
    let calls = 0;
    await assert.rejects(
      writeProfileFields(fields, async () => {
        calls += 1;
        return { error: { message: "new row violates row-level security policy" } };
      }),
      /row-level security/,
    );
    assert.equal(calls, 1);
  });
});
