/** Profil candidat — les listes de noms qu'un compte déclare (test réel du 13/10, points 25 et 26) :
 * les autres noms de sa discipline, ses langages de programmation. Logique pure. `npm test`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const P = await import("../apply-profile");

describe("profil candidat : les autres noms de sa discipline, ses langages de programmation", () => {
  it("un profil vide n'en déclare aucun — rien n'est supposé", () => {
    assert.deepEqual(P.EMPTY_PROFILE.education.field_aliases, []);
    assert.deepEqual(P.EMPTY_PROFILE.skills, { programming_languages: [] });
    const p = P.cleanProfile({});
    assert.deepEqual(p.education.field_aliases, []);
    assert.deepEqual(p.skills.programming_languages, []);
  });

  it("garde ses noms dans SON ordre : le premier qu'une liste sait dire est celui qu'elle préfère", () => {
    const p = P.cleanProfile({ education: { field: "Communication Systems", field_aliases: ["Computer Science", "Computer and Communication Sciences"] } });
    assert.deepEqual(p.education.field_aliases, ["Computer Science", "Computer and Communication Sciences"]);
  });

  it("ni vide, ni doublon (à la casse près), ni autre chose qu'un texte ; bornés", () => {
    const p = P.cleanProfile({
      education: { field_aliases: ["  Computer Science ", "", "computer science", 7, null, "Informatique", "x".repeat(300)] },
      skills: { programming_languages: ["Python", "python ", "C++", { name: "Java" }, "C#", "", "TS/JS"], frameworks: ["React"] },
    });
    assert.deepEqual(p.education.field_aliases.slice(0, 2), ["Computer Science", "Informatique"]);
    assert.equal(p.education.field_aliases[2].length, 120);
    assert.deepEqual(p.skills, { programming_languages: ["Python", "C++", "C#", "TS/JS"] });
    // Une liste démesurée est coupée, pas refusée.
    const many = P.cleanProfile({ skills: { programming_languages: Array.from({ length: 80 }, (_, i) => `L${i}`) } });
    assert.equal(many.skills.programming_languages.length, 30);
    assert.equal(P.cleanProfile({ education: { field_aliases: Array.from({ length: 80 }, (_, i) => `D${i}`) } }).education.field_aliases.length, 12);
    // Autre chose qu'une liste : rien.
    assert.deepEqual(P.cleanProfile({ skills: "Python", education: { field_aliases: "Computer Science" } }).skills.programming_languages, []);
  });

  it("une saisie « a, b, c » devient une liste, et une liste se relit telle quelle", () => {
    assert.deepEqual(P.namesFromText("Python, TypeScript ,  C++,, Java, python"), ["Python", "TypeScript", "C++", "Java"]);
    assert.equal(P.namesToText(["Python", "C++"]), "Python, C++");
    assert.deepEqual(P.namesFromText(""), []);
  });
});
