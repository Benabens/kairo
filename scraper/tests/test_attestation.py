"""Cases de consentement : les reconnaître par des règles ÉCRITES (jamais par un modèle), lire
leur sens, repérer une clause étrangère, puis appliquer le choix de la personne, type par
type (docs/archive/copilote/COPILOT-SPEC.md § 7.5). Les formulations « vraies » sont celles
relevées le 07/10 sur les 14 formulaires du banc (extension/bench/fixtures/greenhouse, retiré
le 02/12/2026) ; les autres viennent de la spec. Rien ici ne se calcule : chaque attendu est
écrit."""

from __future__ import annotations

import unittest

from apply import attestation as att

ALL_CHECK = dict.fromkeys(att.TYPES, "check")

# Formulations réelles (employeur → case), et le type attendu.
REAL = [
    (
        "By checking this box, I consent to Pinterest collecting, storing, and processing my "
        "responses to the demographic data surveys above. *",
        ("data_processing",),
    ),
    (
        "En cochant cette case, je signifie mon consentement à ce que Doctolib recueille, stocke "
        "et traite mes réponses aux questionnaires démographiques ci-dessus.",
        ("data_processing",),
    ),
    (
        "By checking this box, I agree to allow JetBrains to retain my data for future "
        "opportunities for employment for up to 2190 days after the conclusion of consideration "
        "of my current application for employment.",
        ("data_retention",),
    ),
    (
        "En cochant cette case, je donne à Doctolib l'autorisation de conserver mes données pour "
        "un usage en rapport aux futurs postes à pourvoir, ceci pour un maximum de 730 jours "
        "après la fin du traitement de ma présente candidature à un emploi.",
        ("data_retention",),
    ),
    (
        "Communication des offres d'emploi — Je souhaite recevoir des informations liées à des "
        "offres d'emplois de la part de Doctolib par email",
        ("marketing",),
    ),
    (
        "Please review and acknowledge Cloudflare's Candidate Privacy Policy "
        "(cloudflare.com/candidate-privacy-notice/). — Acknowledge/Confirm",
        ("privacy_notice",),
    ),
]

# Une formulation par type (spec § 7.5, libellés de Réglages) et quelques variantes.
BY_TYPE = [
    ("I certify that the information provided is true and correct.", ("truthfulness",)),
    ("Je certifie que ces informations sont exactes.", ("truthfulness",)),
    ("Ich bestätige, dass meine Angaben wahrheitsgemäß und vollständig sind.", ("truthfulness",)),
    ("I have read the privacy policy.", ("privacy_notice",)),
    ("J'ai lu la politique de confidentialité.", ("privacy_notice",)),
    ("Ich habe die Datenschutzerklärung gelesen.", ("privacy_notice",)),
    (
        "J'accepte que mes données soient traitées pour cette candidature.",
        ("data_processing",),
    ),
    ("I consent to the processing of my personal data.", ("data_processing",)),
    ("Conserver ma candidature pour d'autres postes.", ("data_retention",)),
    ("Rejoindre la communauté de talents, être recontacté.", ("talent_pool",)),
    ("Add me to your talent pool", ("talent_pool",)),
    ("Recevoir des offres et des nouvelles par e-mail.", ("marketing",)),
    ("Yes, I want to receive the newsletter", ("marketing",)),
    ("J'accepte une vérification de mes antécédents.", ("background_check",)),
    ("I consent to a background check.", ("background_check",)),
    ("Je déclare ne pas avoir été condamné.", ("criminal_record",)),
    ("I declare that I have no criminal record.", ("criminal_record",)),
    (
        "Je ne suis visé par aucune sanction ni restriction d'exportation.",
        ("sanctions",),
    ),
    ("Je ne suis lié par aucune clause de non-concurrence.", ("non_compete",)),
    ("I am not bound by any non-compete agreement.", ("non_compete",)),
]


class RecognizeTests(unittest.TestCase):
    def test_the_real_boxes_of_the_bench_are_recognized(self) -> None:
        for label, types in REAL:
            with self.subTest(label=label[:50]):
                r = att.read(label)
                self.assertEqual((r.types, r.sense, r.foreign), (types, "accept", ()))

    def test_one_wording_per_type_in_french_english_german(self) -> None:
        for label, types in BY_TYPE:
            with self.subTest(label=label[:50]):
                r = att.read(label)
                self.assertEqual((r.types, r.foreign), (types, ()))
                self.assertEqual(r.sense, "accept")

    def test_a_box_can_carry_several_types(self) -> None:
        r = att.read(
            "I certify that my answers are accurate and I have read the Privacy Notice; I consent "
            "to the processing of my data."
        )
        self.assertEqual(r.types, ("truthfulness", "privacy_notice", "data_processing"))

    def test_what_no_written_rule_knows_has_no_type(self) -> None:
        for label in (
            "I am willing to relocate to Zurich",
            "Remote",
            "I am 18 years of age or older",
            "Select all that apply",
            "",
        ):
            with self.subTest(label=label):
                self.assertEqual(att.read(label).types, ())

    def test_a_box_turned_the_other_way_is_read_as_refusal(self) -> None:
        for label in (
            "Tick this box if you do NOT want to receive our news",
            "Cochez cette case pour ne pas recevoir nos offres",
            "I do not wish to receive marketing communications",
            "Ich möchte keinen Newsletter erhalten",
        ):
            with self.subTest(label=label):
                r = att.read(label)
                self.assertEqual((r.types, r.sense), (("marketing",), "refuse"))
        convicted = att.read("Cochez si vous avez été condamné")
        self.assertEqual((convicted.types, convicted.sense), (("criminal_record",), "refuse"))
        self.assertEqual(att.read("I have been convicted of a crime").sense, "refuse")

    def test_a_foreign_clause_is_named(self) -> None:
        cases = {
            "I certify the accuracy of my answers and I agree to binding arbitration": "arbitrage",
            "I have read the privacy policy and waive my right to a jury trial": "renonciation",
            "J'accepte le traitement de mes données et la cession de mes droits": (
                "cession de droits"
            ),
            "I agree to the Terms of Service and the Privacy Policy, which I have read": (
                "conditions générales"
            ),
            "I certify my answers are true and authorize a direct debit": "prélèvement",
        }
        for label, clause in cases.items():
            with self.subTest(label=label[:40]):
                r = att.read(label)
                self.assertTrue(r.types)
                self.assertEqual(r.foreign, (clause,))

    def test_a_wording_the_person_filed_is_known_by_its_fingerprint(self) -> None:
        label = "Yes — keep me posted about Acme life"
        self.assertEqual(att.read(label).types, ())
        mine = {att.fingerprint(label): {"type": "marketing", "checked_means": "accept"}}
        self.assertEqual(att.read(label, mine).types, ("marketing",))
        # Même formulation à la casse, aux espaces et à la ponctuation près ; pas une voisine.
        self.assertEqual(
            att.read("  yes - KEEP me posted about ACME life. ", mine).types, ("marketing",)
        )
        self.assertEqual(att.read("Yes — keep me posted about Acme jobs", mine).types, ())
        # Rangée « inconnue » par la personne : elle restera posée.
        other = {att.fingerprint(label): {"type": "other", "checked_means": "accept"}}
        self.assertEqual(att.read(label, other).types, ())
        # Le sens qu'ELLE a donné fait foi.
        inverse = {att.fingerprint(label): {"type": "marketing", "checked_means": "refuse"}}
        self.assertEqual(att.read(label, inverse).sense, "refuse")
        self.assertRegex(att.fingerprint(label), r"^[0-9a-f]{24}$")


class DecideTests(unittest.TestCase):
    def decide(self, label: str, choices: dict[str, str]):
        return att.decide(att.read(label), choices)

    def test_every_type_on_check_applies_the_agreement(self) -> None:
        d = self.decide("I certify that the information provided is true and correct.", ALL_CHECK)
        self.assertEqual((d.action, d.value, d.types), ("check", True, ("truthfulness",)))

    def test_no_line_means_ask_never_agreement(self) -> None:
        # Tout autre compte que Ben : aucune règle écrite.
        d = self.decide("I certify that the information provided is true and correct.", {})
        self.assertEqual((d.action, d.value, d.why), ("ask", None, "no_rule"))
        d = self.decide("I have read the privacy policy.", {"privacy_notice": "ask"})
        self.assertEqual((d.action, d.value, d.why), ("ask", None, "no_rule"))

    def test_one_type_to_ask_and_the_whole_box_is_asked(self) -> None:
        both = "I certify that my answers are accurate and I have read the Privacy Notice"
        d = self.decide(both, {"truthfulness": "check"})
        self.assertEqual((d.action, d.why), ("ask", "no_rule"))
        d = self.decide(both, {"truthfulness": "check", "privacy_notice": "check"})
        self.assertEqual((d.action, d.value), ("check", True))

    def test_leave_never_ticks(self) -> None:
        d = self.decide("Yes, I want to receive the newsletter", {"marketing": "leave"})
        self.assertEqual((d.action, d.value), ("leave", False))
        # Un type sur « laisser » suffit : l'accord n'est pas entier.
        both = "I have read the Privacy Notice and want to receive the newsletter"
        d = self.decide(both, {"privacy_notice": "check", "marketing": "leave"})
        self.assertEqual((d.action, d.value), ("leave", False))

    def test_the_agreement_not_the_gesture(self) -> None:
        # « Cocher pour moi » sur une case tournée à l'envers : elle reste décochée.
        d = self.decide("Tick this box if you do NOT want to receive our news", ALL_CHECK)
        self.assertEqual((d.action, d.value), ("check", False))
        d = self.decide("Cochez si vous avez été condamné", ALL_CHECK)
        self.assertEqual((d.action, d.value), ("check", False))
        # Refuser une case à l'envers voudrait la cocher : ça, la personne le décide.
        d = self.decide(
            "Tick this box if you do NOT want to receive our news", {"marketing": "leave"}
        )
        self.assertEqual((d.action, d.value, d.why), ("ask", None, "unclear"))

    def test_unknown_foreign_or_unclear_is_always_asked_even_for_ben(self) -> None:
        d = self.decide("I am willing to relocate to Zurich", ALL_CHECK)
        self.assertEqual((d.action, d.why), ("ask", "unknown"))
        d = self.decide(
            "I certify the accuracy of my answers and I agree to binding arbitration", ALL_CHECK
        )
        self.assertEqual((d.action, d.why, d.clause), ("ask", "foreign", "arbitrage"))
        d = self.decide(
            "I want to receive news — tick if you do not want to receive partner offers", ALL_CHECK
        )
        self.assertEqual((d.action, d.why), ("ask", "unclear"))

    def test_a_choice_outside_the_list_is_not_an_agreement(self) -> None:
        d = self.decide("I have read the privacy policy.", {"privacy_notice": "toujours"})
        self.assertEqual(d.action, "ask")


class AcknowledgmentTests(unittest.TestCase):
    """Onzième type (migration 088, décision du 09/10) : l'accusé de lecture. Il est le type de
    ce qui n'engage à rien d'autre ; une case qui a déjà un type ne dépend pas de lui."""

    ROLE = (
        "Reminder that you can only apply for one role. — I am aware that I can only apply to "
        "one position and I confirm that this is the role I am most interested in."
    )

    def test_a_plain_acknowledgment_is_its_own_type(self) -> None:
        for text in (
            self.ROLE,
            "I acknowledge that the role is on site",
            "J'ai bien lu la description du poste",
            "Acknowledge/Confirm",  # (avant la 088 : aucun type, donc toujours posée)
        ):
            self.assertEqual(att.read(text).types, ("acknowledgment",), text)
        self.assertEqual(att.decide(att.read(self.ROLE), ALL_CHECK).action, "check")
        self.assertEqual(att.decide(att.read(self.ROLE), ALL_CHECK).value, True)

    def test_a_box_that_already_has_a_type_only_depends_on_that_type(self) -> None:
        # Qui a ses dix règles d'avant la 088 (sans ligne pour le onzième) garde ses cases.
        ten = {k: v for k, v in ALL_CHECK.items() if k != "acknowledgment"}
        for text in (
            "I have read the Privacy Policy",
            "I acknowledge and certify that my answers are true and accurate",
        ):
            reading = att.read(text)
            self.assertNotIn("acknowledgment", reading.types, text)
            self.assertEqual(att.decide(reading, ten).action, "check", text)

    def test_without_her_rule_or_with_a_foreign_clause_it_is_asked(self) -> None:
        ten = {k: v for k, v in ALL_CHECK.items() if k != "acknowledgment"}
        self.assertEqual(
            (att.decide(att.read(self.ROLE), ten).action, att.decide(att.read(self.ROLE), ten).why),
            ("ask", "no_rule"),
        )
        self.assertEqual(att.decide(att.read(self.ROLE), {}).action, "ask")
        foreign = "I acknowledge that any dispute will be resolved by binding arbitration"
        self.assertEqual(
            (
                att.decide(att.read(foreign), ALL_CHECK).action,
                att.decide(att.read(foreign), ALL_CHECK).why,
            ),
            ("ask", "foreign"),
        )
        self.assertEqual(
            att.decide(att.read(self.ROLE), {**ALL_CHECK, "acknowledgment": "leave"}).action,
            "leave",
        )

    def test_a_single_option_list_is_an_acknowledgment_by_its_shape(self) -> None:
        # « Acknowledge », « Confirmed » : aucun mot reconnu, mais rien à y choisir.
        bare = att.as_acknowledgment(att.read("Travel requirement — Confirmed"))
        self.assertEqual(bare.types, ("acknowledgment",))
        # Un type déjà reconnu reste le sien ; une clause étrangère reste là.
        self.assertEqual(
            att.as_acknowledgment(att.read("I have read the Privacy Policy")).types,
            ("privacy_notice",),
        )
        clause = att.as_acknowledgment(att.read("Agreement — I waive my right to a jury trial"))
        self.assertEqual(att.decide(clause, ALL_CHECK).action, "ask")


if __name__ == "__main__":
    unittest.main()
