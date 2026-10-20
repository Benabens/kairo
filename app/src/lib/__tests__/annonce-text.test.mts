/** Texte d'une annonce (fiche) : ce que la base garde (Markdown des reprises Indeed par JobSpy,
 * HTML des pages carrières, texte brut) devient des blocs sûrs — titres, paragraphes, listes,
 * gras, italique, liens web. Rien de l'annonce n'est jamais exécuté ni réécrit. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { annonceBlocks, annonceText } = await import("../annonce-text");

describe("Markdown des reprises Indeed (JobSpy)", () => {
  it("défait les échappements et lit paragraphes et puces", () => {
    assert.deepEqual(annonceBlocks("You will be immersed in our day\\-to\\-day activities.\n\n\nAs a participant, you will:\n\n\n* Receive training\n* H ave the opportunity\n"), [
      { kind: "paragraph", inlines: [{ text: "You will be immersed in our day-to-day activities." }] },
      { kind: "paragraph", inlines: [{ text: "As a participant, you will:" }] },
      // La coquille de l'annonce (« H ave ») reste telle quelle : Kairo ne réécrit pas l'employeur.
      { kind: "list", ordered: false, items: [[{ text: "Receive training" }], [{ text: "H ave the opportunity" }]] },
    ]);
    assert.deepEqual(annonceBlocks("Python, C\\+\\+ or Java \\- 2\\.5 days\\!"), [
      { kind: "paragraph", inlines: [{ text: "Python, C++ or Java - 2.5 days!" }] },
    ]);
  });

  it("rend le gras, l'italique et les liens web ; un lien d'un autre type reste du texte", () => {
    assert.deepEqual(annonceBlocks("**Location:** Paris, *French is a plus* \\- see [our policy](https://www.goldmansachs.com/careers/policy.html)."), [
      {
        kind: "paragraph",
        inlines: [
          { text: "Location:", strong: true },
          { text: " Paris, " },
          { text: "French is a plus", em: true },
          { text: " - see " },
          { text: "our policy", href: "https://www.goldmansachs.com/careers/policy.html" },
          { text: "." },
        ],
      },
    ]);
    assert.deepEqual(annonceBlocks("Click [here](javascript:alert(1)) or <https://example.com/jobs>"), [
      { kind: "paragraph", inlines: [{ text: "Click here or " }, { text: "https://example.com/jobs", href: "https://example.com/jobs" }] },
    ]);
    // Un astérisque échappé ou isolé n'ouvre pas d'italique ; snake_case non plus.
    assert.deepEqual(annonceBlocks("2 \\* 3 = 6, see my_var_name and 5 * 4"), [
      { kind: "paragraph", inlines: [{ text: "2 * 3 = 6, see my_var_name and 5 * 4" }] },
    ]);
  });

  it("une ligne en gras isolée est un intertitre, la ligne de texte qui la précède reste un paragraphe", () => {
    assert.deepEqual(annonceBlocks("A team where everyone makes play happen.\n**Game Design Intern**\n\n\n**Location: Hyderabad, India**"), [
      { kind: "paragraph", inlines: [{ text: "A team where everyone makes play happen." }] },
      { kind: "heading", inlines: [{ text: "Game Design Intern" }] },
      { kind: "heading", inlines: [{ text: "Location: Hyderabad, India" }] },
    ]);
  });

  it("échantillon réel : titres soulignés, gras tapé par l'employeur, marqueurs orphelins, entités", () => {
    assert.deepEqual(annonceBlocks("Role Summary\n============\n\nWe want a \\*\\*Principal Product Manager\\*\\* in Zurich.\n\n**2027 Program – AI \\&amp; Data \\| UBS**\n========\n\nFor more, visit our* *AI Guidelines**.*"), [
      { kind: "heading", inlines: [{ text: "Role Summary" }] },
      { kind: "paragraph", inlines: [{ text: "We want a " }, { text: "Principal Product Manager", strong: true }, { text: " in Zurich." }] },
      { kind: "heading", inlines: [{ text: "2027 Program – AI & Data | UBS" }] },
      // Conversion ratée en amont : le marqueur orphelin « ** » tombe, le texte reste.
      { kind: "paragraph", inlines: [{ text: "For more, visit our* " }, { text: "AI Guidelines.", em: true }] },
    ]);
  });

  it("un titre se lit comme un titre, même collé au texte par JobSpy", () => {
    assert.deepEqual(
      annonceBlocks("**About the program**Our Off\\-Cycle Internship Program offers internships.\n\n### **Basic Qualifications**\n\n* Strong programming skills\n\n  \n**About the division**\n\nOur strategists solve problems."),
      [
        { kind: "heading", inlines: [{ text: "About the program" }] },
        { kind: "paragraph", inlines: [{ text: "Our Off-Cycle Internship Program offers internships." }] },
        { kind: "heading", inlines: [{ text: "Basic Qualifications" }] },
        { kind: "list", ordered: false, items: [[{ text: "Strong programming skills" }]] },
        { kind: "heading", inlines: [{ text: "About the division" }] },
        { kind: "paragraph", inlines: [{ text: "Our strategists solve problems." }] },
      ],
    );
    // « ***  » : JobSpy colle la première puce au titre en gras qui la précède.
    assert.deepEqual(annonceBlocks("**Submitting Your Application*** Each applicant may apply to up to 4 combinations.\n* A single applicant should not create multiple email addresses"), [
      { kind: "heading", inlines: [{ text: "Submitting Your Application" }] },
      {
        kind: "list",
        ordered: false,
        items: [[{ text: "Each applicant may apply to up to 4 combinations." }], [{ text: "A single applicant should not create multiple email addresses" }]],
      },
    ]);
  });
});

describe("HTML des pages carrières (Greenhouse, Lever…)", () => {
  it("titres, paragraphes, listes et entités ; le script n'est jamais rendu", () => {
    const html =
      "<h2>Who we are</h2> <h3>About Stripe</h3> <p>Stripe is a financial&nbsp;infrastructure platform &mdash; from the world&rsquo;s largest\n   enterprises.</p>" +
      "<ul><li>Ship <strong>production code</strong></li><li>Work with a <em>mentor</em></li></ul>" +
      "<ol><li>First</li><li>Second<br>line</li></ol>" +
      '<p><a href="https://stripe.com/jobs/university">Learn more</a> or <a href="javascript:alert(1)">this</a>.</p>' +
      "<script>alert('x')</script><style>p{color:red}</style><!-- note -->";
    assert.deepEqual(annonceBlocks(html), [
      { kind: "heading", inlines: [{ text: "Who we are" }] },
      { kind: "heading", inlines: [{ text: "About Stripe" }] },
      { kind: "paragraph", inlines: [{ text: "Stripe is a financial infrastructure platform — from the world’s largest enterprises." }] },
      { kind: "list", ordered: false, items: [[{ text: "Ship " }, { text: "production code", strong: true }], [{ text: "Work with a " }, { text: "mentor", em: true }]] },
      { kind: "list", ordered: true, items: [[{ text: "First" }], [{ text: "Second\nline" }]] },
      { kind: "paragraph", inlines: [{ text: "Learn more", href: "https://stripe.com/jobs/university" }, { text: " or this." }] },
    ]);
  });

  it("un paragraphe tout en gras est un intertitre ; le texte hors balise de bloc reste lu", () => {
    const html = '<div class="content-intro"><p>SpaceX was founded&nbsp;to go to Mars.</p></div><p><strong>LEAD SOFTWARE ENGINEER&nbsp;(FULL STACK)</strong></p> Trailing text<br/>after a break';
    assert.deepEqual(annonceBlocks(html), [
      { kind: "paragraph", inlines: [{ text: "SpaceX was founded to go to Mars." }] },
      { kind: "heading", inlines: [{ text: "LEAD SOFTWARE ENGINEER (FULL STACK)" }] },
      { kind: "paragraph", inlines: [{ text: "Trailing text\nafter a break" }] },
    ]);
  });

  it("le Markdown tapé dans l'éditeur HTML et les adresses nues sont lus aussi", () => {
    assert.deepEqual(annonceBlocks("<p>Apply at https://boards.greenhouse.io/affirm, it takes **5 minutes**.</p><p>***</p><p>**This job description is not a contractual document.**</p>"), [
      {
        kind: "paragraph",
        inlines: [{ text: "Apply at " }, { text: "https://boards.greenhouse.io/affirm", href: "https://boards.greenhouse.io/affirm" }, { text: ", it takes " }, { text: "5 minutes", strong: true }, { text: "." }],
      },
      { kind: "heading", inlines: [{ text: "This job description is not a contractual document." }] },
    ]);
  });

  it("du HTML échappé une fois (« &lt;p&gt; ») est lu comme du HTML", () => {
    assert.deepEqual(annonceBlocks("&lt;p&gt;Hello &amp;amp; welcome&lt;/p&gt;"), [{ kind: "paragraph", inlines: [{ text: "Hello & welcome" }] }]);
  });
});

describe("texte brut et garde-fous", () => {
  it("le texte brut garde ses lignes, ses puces (•, -, –) et ses astérisques de calcul", () => {
    assert.deepEqual(annonceBlocks("Description de l'unité : basé à Grenoble.\nMissions :\n• Développer des batteries\n– Tester des piles\n\nProfil : Bac+5, snake_case, 2*3*4 et https://www.emploi.cea.fr/offre."), [
      { kind: "paragraph", inlines: [{ text: "Description de l'unité : basé à Grenoble.\nMissions :" }] },
      { kind: "list", ordered: false, items: [[{ text: "Développer des batteries" }], [{ text: "Tester des piles" }]] },
      {
        kind: "paragraph",
        inlines: [{ text: "Profil : Bac+5, snake_case, 2*3*4 et " }, { text: "https://www.emploi.cea.fr/offre", href: "https://www.emploi.cea.fr/offre" }, { text: "." }],
      },
    ]);
  });

  it("rien d'exécutable ne passe : image, data:, javascript:, gestionnaires d'événements", () => {
    const blocks = annonceBlocks('<p>Hi<img src=x onerror="alert(1)"> <a href="data:text/html,<script>alert(1)</script>">x</a> <a href=" JAVASCRIPT:alert(1)">y</a> <a href="mailto:jobs@example.com">mail</a></p>');
    assert.deepEqual(blocks, [{ kind: "paragraph", inlines: [{ text: "Hi x y " }, { text: "mail", href: "mailto:jobs@example.com" }] }]);
  });

  it("rien à lire : aucun bloc", () => {
    assert.deepEqual(annonceBlocks(""), []);
    assert.deepEqual(annonceBlocks(null), []);
    assert.deepEqual(annonceBlocks("  \n   "), []);
    assert.deepEqual(annonceBlocks("<p> </p><div></div>"), []);
  });
});

describe("texte simple (Mon CV : mots-clés, famille de poste)", () => {
  it("HTML et Markdown deviennent du texte sans balise, sans entité ni marque", () => {
    assert.equal(
      annonceText("<h2>Who we are</h2><p>Payments&nbsp;at <strong>Stripe</strong> &amp; more.</p><ul><li>Ship code</li><li>Learn <a href=\"https://x.y\">Rust</a></li></ul><script>x()</script>"),
      "Who we are\n\nPayments at Stripe & more.\n\n• Ship code\n• Learn Rust",
    );
    assert.equal(annonceText("**About**Our day\\-to\\-day.\n\n* C\\+\\+"), "About\n\nOur day-to-day.\n\n• C++");
    assert.equal(annonceText(null), "");
  });
});
