/**
 * Administration › support : les liens « Écrire » (mailto) et « Voir ses messages » (recherche Gmail)
 * construits depuis l'adresse d'un compte, et la boîte filtrée sur le formulaire de support. Aucune
 * lecture de Gmail par l'app : des liens seulement. Valeurs écrites à la main.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const s = await import("../admin/support");

describe("writeHref : « Écrire » ouvre un brouillon adressé au compte", () => {
  it("une adresse simple reste lisible", () => {
    assert.equal(s.writeHref("lea.martin@epfl.ch"), "mailto:lea.martin@epfl.ch");
  });

  it("« + », « ? », « % » et les accents sont encodés, « @ » reste tel quel", () => {
    assert.equal(s.writeHref("ben+kairo@gmail.com"), "mailto:ben%2Bkairo@gmail.com");
    assert.equal(s.writeHref("o'brien?x@ex.com"), "mailto:o'brien%3Fx@ex.com");
    assert.equal(s.writeHref("50%off@ex.com"), "mailto:50%25off@ex.com");
    assert.equal(s.writeHref("élise@exemple.fr"), "mailto:%C3%A9lise@exemple.fr");
  });

  it("espaces autour retirés", () => {
    assert.equal(s.writeHref("  lea@example.org "), "mailto:lea@example.org");
  });

  it("pas d'adresse, ou une adresse qui glisserait un autre destinataire → pas de lien", () => {
    assert.equal(s.writeHref(null), null);
    assert.equal(s.writeHref(""), null);
    assert.equal(s.writeHref("pas une adresse"), null);
    assert.equal(s.writeHref("lea@example.org\nbcc:x@y.z"), null);
    assert.equal(s.writeHref("a b@c.d"), null);
    assert.equal(s.writeHref("lea@example.org&cc=x@y.z"), null);
    assert.equal(s.writeHref('"lea"@example.org'), null);
  });
});

describe("messagesHref : « Voir ses messages » cherche l'adresse dans Gmail (nouvel onglet)", () => {
  it("l'adresse entre guillemets : expéditeur, destinataire, ou citée dans un message du formulaire", () => {
    assert.equal(s.messagesHref("lea@example.org"), "https://mail.google.com/mail/u/0/#search/%22lea%40example.org%22");
  });

  it("caractères spéciaux encodés", () => {
    assert.equal(s.messagesHref("ben+kairo@gmail.com"), "https://mail.google.com/mail/u/0/#search/%22ben%2Bkairo%40gmail.com%22");
    assert.equal(s.messagesHref("élise@exemple.fr"), "https://mail.google.com/mail/u/0/#search/%22%C3%A9lise%40exemple.fr%22");
  });

  it("sans adresse valable → pas de lien", () => {
    assert.equal(s.messagesHref(null), null);
    assert.equal(s.messagesHref("lea@example.org\nx"), null);
  });
});

describe("SUPPORT_INBOX_HREF : les messages du formulaire « Un souci, une idée ? »", () => {
  it("filtre Gmail sur le début du sujet réellement envoyé par /api/support", () => {
    assert.equal(s.SUPPORT_INBOX_HREF, "https://mail.google.com/mail/u/0/#search/subject%3A%22Un%20souci%2C%20une%20id%C3%A9e%22");
  });
});
