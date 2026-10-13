/**
 * Plusieurs comptes — règles pures, sans réseau : qui peut entrer (drapeau d'inscription),
 * ce qui rend valide le profil de recherche d'un nouveau compte, l'empreinte d'une offre
 * privée. Les preuves contre la base sont dans `tenancy-rest.test.mts`. Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";

const { mayEnter, signupOpen } = await import("../access");
const { magicLinkErrorMessage, SIGNUP_CLOSED } = await import("../login-errors");
const { cleanTags, parseOnboarding, HEADLINE_MIN, TAGS_MAX } = await import("../onboarding");
const { EMPTY_PROFILE, privateHash } = await import("../data");
const { firstRead } = await import("../first-read");

const OWNER = "ben@example.com";
function env(vars: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

describe("qui peut entrer", () => {
  afterEach(() => env({ KAIRO_SIGNUP_OPEN: undefined, ALLOWED_EMAIL: undefined }));

  it("inscriptions fermées par défaut : le propriétaire seulement, sans tenir compte de la casse", () => {
    env({ KAIRO_SIGNUP_OPEN: undefined, ALLOWED_EMAIL: OWNER });
    assert.equal(signupOpen(), false);
    assert.equal(mayEnter(OWNER), true);
    assert.equal(mayEnter(" Ben@Example.com "), true);
    assert.equal(mayEnter("alice@example.com"), false);
    assert.equal(mayEnter(null), false);
  });

  it("fermées et sans adresse de propriétaire : personne (refus par défaut)", () => {
    env({ KAIRO_SIGNUP_OPEN: undefined, ALLOWED_EMAIL: "" });
    assert.equal(mayEnter(OWNER), false);
    assert.equal(mayEnter(""), false);
  });

  it("seules les valeurs explicites ouvrent ; une faute de frappe laisse fermé", () => {
    for (const open of ["1", "true", "TRUE", "yes", "on"]) {
      env({ KAIRO_SIGNUP_OPEN: open });
      assert.equal(signupOpen(), true, open);
    }
    for (const closed of ["0", "false", "", "non", "ouvert", " "]) {
      env({ KAIRO_SIGNUP_OPEN: closed });
      assert.equal(signupOpen(), false, JSON.stringify(closed));
    }
  });

  it("inscriptions ouvertes : tout compte entre", () => {
    env({ KAIRO_SIGNUP_OPEN: "1", ALLOWED_EMAIL: OWNER });
    assert.equal(mayEnter("alice@example.com"), true);
    assert.equal(mayEnter(OWNER), true);
  });
});

describe("profil de recherche d'un nouveau compte", () => {
  const filled = {
    headline: "Étudiante en master d'informatique, je cherche un stage de 6 mois en ML.",
    keywords: ["python", " Python ", "machine  learning", ""],
    locations: ["Paris", "Zurich"],
    studyLevel: "msc",
    earliestStart: "2027-02",
    maxFullTimeMonths: "6",
    workCountries: [] as string[],
    visaCountries: [] as string[],
    languages: [] as string[],
  };

  it("pays et langues : facultatifs, vides par défaut — aucune règle de lieu ni de langue", () => {
    const parsed = parseOnboarding(filled, EMPTY_PROFILE);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.deepEqual([parsed.profile.workCountries, parsed.profile.visaCountries, parsed.profile.languages], [[], [], []]);
  });

  it("pays et langues saisis : codes du barème seulement, un pays jamais dans les deux listes", () => {
    const parsed = parseOnboarding(
      { ...filled, workCountries: ["EU", "ch", "Suisse"], visaCountries: ["US", "CH", "EU"], languages: ["fr", "EN", "elfique"] },
      EMPTY_PROFILE,
    );
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.deepEqual(parsed.profile.workCountries, ["EU", "CH"]);
    assert.deepEqual(parsed.profile.visaCountries, ["US"]); // sans visa l'emporte
    assert.deepEqual(parsed.profile.languages, ["fr", "en"]);
  });

  it("un formulaire complet donne le profil à enregistrer, étiquettes nettoyées", () => {
    const parsed = parseOnboarding(filled, EMPTY_PROFILE);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.deepEqual(parsed.profile, {
      ...EMPTY_PROFILE,
      headline: filled.headline,
      keywords: ["python", "machine learning"],
      locations: ["Paris", "Zurich"],
      studyLevel: "msc",
      earliestStart: "2027-02",
      maxFullTimeMonths: 6,
      onboarded: true,
    });
  });

  it("le strict nécessaire suffit : une phrase et un niveau d'études", () => {
    const parsed = parseOnboarding({ ...filled, keywords: [], locations: [], earliestStart: "", maxFullTimeMonths: "" }, EMPTY_PROFILE);
    assert.equal(parsed.ok, true);
    if (parsed.ok) assert.deepEqual([parsed.profile.earliestStart, parsed.profile.maxFullTimeMonths], [null, null]);
  });

  it("chaque champ refusé dit quoi corriger, et rien n'est enregistré", () => {
    const parsed = parseOnboarding(
      { ...filled, headline: "stage", studyLevel: "bac+5", earliestStart: "février", maxFullTimeMonths: "36" },
      EMPTY_PROFILE,
    );
    assert.equal(parsed.ok, false);
    if (parsed.ok) return;
    assert.deepEqual(Object.keys(parsed.errors).sort(), ["earliestStart", "headline", "maxFullTimeMonths", "studyLevel"]);
    assert.match(parsed.errors.headline!, new RegExp(String(HEADLINE_MIN)));
  });

  it("une durée n'est ni décimale, ni nulle, ni un texte", () => {
    for (const months of ["0", "2.5", "six", "-3", "25"]) {
      assert.equal(parseOnboarding({ ...filled, maxFullTimeMonths: months }, EMPTY_PROFILE).ok, false, months);
    }
  });

  it("les étiquettes sont dédoublonnées sans casse et bornées", () => {
    assert.deepEqual(cleanTags(["Go", "go", " GO ", "Rust"]), ["Go", "Rust"]);
    assert.equal(cleanTags(Array.from({ length: 80 }, (_, i) => `tag ${i}`)).length, TAGS_MAX);
  });
});

describe("offre privée", () => {
  it("la même annonce ajoutée par deux comptes a deux empreintes, jamais celle du catalogue", () => {
    const hash = "abc123";
    assert.notEqual(privateHash("alice", hash), privateHash("bob", hash));
    assert.notEqual(privateHash("alice", hash), hash);
    assert.equal(privateHash("alice", hash), privateHash("alice", hash));
  });
});

describe("première lecture d'un compte", () => {
  const job = (kind: string, status: string) => ({ kind, status }) as { kind: "score"; status: "queued" };

  it("rien de noté : la boîte vide dit « pas encore lu », et « en cours » si la notation est lancée", () => {
    const waiting = firstRead({ relevant: 0, dropped: 0, unscored: 36 }, []);
    assert.deepEqual([waiting?.running, waiting?.title], [false, "Pas encore de note."]);
    assert.match(waiting!.body, /^36 offres attendent d'être lues/);
    const running = firstRead({ relevant: 0, dropped: 0, unscored: 36 }, [job("score", "queued")]);
    assert.deepEqual([running?.running, running?.title], [true, "Notation en cours."]);
    assert.match(firstRead({ relevant: 0, dropped: 0, unscored: 1 }, [])!.body, /^1 offre attend d'être lue /);
  });

  it("un job terminé, ou d'un autre type, n'est pas une notation en cours", () => {
    assert.equal(firstRead({ relevant: 0, dropped: 0, unscored: 5 }, [job("score", "done"), job("deadlines", "running")])?.running, false);
  });

  it("dès qu'une offre porte une note (même écartée), ou sans rien à lire : état vide ordinaire", () => {
    assert.equal(firstRead({ relevant: 3, dropped: 0, unscored: 36 }, []), null);
    assert.equal(firstRead({ relevant: 0, dropped: 2, unscored: 36 }, []), null);
    assert.equal(firstRead({ relevant: 0, dropped: 0, unscored: 0 }, []), null);
  });
});

describe("page de connexion : messages d'échec", () => {
  it("ne montre jamais le texte brut du service d'authentification", () => {
    // Refus de la base (inscriptions fermées) : le client d'authentification remonte « {} ».
    const refused = magicLinkErrorMessage({ status: 500 }, true);
    assert.match(refused, /inscriptions sont peut-être fermées/);
    assert.doesNotMatch(refused, /[{}]|Database|error/i);
    assert.match(magicLinkErrorMessage({ status: 500 }, false), /^Le lien n'a pas pu être envoyé\. Réessaie/);
    assert.equal(magicLinkErrorMessage({ status: 422, code: "otp_disabled" }, false), SIGNUP_CLOSED);
    assert.match(magicLinkErrorMessage({ status: 429, code: "over_email_send_rate_limit" }, true), /Attends une minute/);
    assert.match(magicLinkErrorMessage({ status: 422, code: "validation_failed" }, true), /pas valide/);
    assert.match(magicLinkErrorMessage({ status: 400, code: "captcha_failed" }, true), /anti-robot a échoué/);
  });

  it("défi anti-robot : inerte sans clé de site, autorisé par la CSP, jeton transmis à Supabase", async () => {
    const { turnstileSiteKey } = await import("../captcha");
    const before = process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SITE_KEY;
    assert.equal(turnstileSiteKey(), null);
    process.env.TURNSTILE_SITE_KEY = " 0x4AAA ";
    assert.equal(turnstileSiteKey(), "0x4AAA");
    if (before === undefined) delete process.env.TURNSTILE_SITE_KEY;
    else process.env.TURNSTILE_SITE_KEY = before;
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    const csp = read("../../../next.config.ts");
    assert.match(csp, /script-src 'self' 'unsafe-inline' https:\/\/challenges\.cloudflare\.com/);
    assert.match(csp, /frame-src 'self' https:\/\/challenges\.cloudflare\.com/);
    const action = read("../../app/login/actions.ts");
    assert.match(action, /captchaToken \? \{ captchaToken \} : \{\}/);
    assert.match(action, /turnstileSiteKey\(\) && !captchaToken/);
  });
});
