"""Un champ qui attend un LIEN ne reçoit jamais un texte (test réel du 13/10, point 23).

Constat : chez Lever, les « Prompts » d'une carte « VIDEO PROMPTS… URL » attendaient l'adresse
d'une vidéo non répertoriée (90 secondes, non scriptée) ; le copilote y a collé un texte rédigé.
Ce qu'une question attend se lit dans son libellé, son aide, ou l'en-tête de sa section (que le
relevé porte désormais : `group`). Une vidéo : à la personne, toujours — personne ne l'enregistre
à sa place. Un lien : celui de son profil s'il en est un, sinon à elle ; jamais un texte.

Profil fictif ; la banque de réponses est celle d'un compte quelconque.
"""

from __future__ import annotations

import unittest

from apply import expects
from tests.copilot_forms import one, question, resolve
from tests.test_copilot_asks import left_to_her
from tests.test_copilot_fill_all import Model, profile

VIDEO = (
    "VIDEO PROMPTS - UNLISTED YOUTUBE URL — Record a short, unscripted video (90 seconds at "
    "most) for each prompt and paste its link below."
)
BANK = {
    "project": {"title": "project", "text": "I built a planner used by 40 people.", "sources": []},
    "why_company": {"title": "why", "text": "I like {{company}} a lot.", "sources": []},
    "anything_else": {"title": "else", "text": "I also teach.", "sources": []},
}
PROMPT_1 = "Prompt 1: Tell us about a project you are proud of"
PROMPT_2 = "Prompt 2: Why do you want to join us?"


def area(key: str, label: str, **more) -> dict:
    return question(key, label, type="textarea", widget="textarea", **more)


class AVideoIsNeverWrittenTests(unittest.TestCase):
    def test_the_prompts_of_a_video_section_get_no_text(self) -> None:
        # Sans l'en-tête : un texte libre comme un autre, brouillon de la banque.
        plain = one(profile(), area("p1", PROMPT_1), bank=BANK)
        self.assertEqual((plain["kind"], plain["value"]), ("free_text", BANK["project"]["text"]))
        # Avec : à elle, et elle lit pourquoi.
        f = resolve(
            profile(),
            [area("p1", PROMPT_1, group=VIDEO), area("p2", PROMPT_2, group=VIDEO)],
            bank=BANK,
        )
        for key in ("p1", "p2"):
            left_to_her(self, f[key])
            self.assertIn("vidéo", f[key]["advice"]["why"])
            self.assertEqual(f[key]["expects"], expects.VIDEO)
            self.assertEqual(f[key]["flag"], "a_remplir")
        self.assertIn("VIDEO PROMPTS", f["p1"]["advice"]["why"])

    def test_the_model_is_never_asked_to_write_it(self) -> None:
        model = Model(raw="A long adapted answer about my project, more than forty characters.")
        f = one(profile(), area("p1", PROMPT_1, group=VIDEO), bank=BANK, llm=model)
        left_to_her(self, f)
        self.assertEqual(model.prompts, [])

    def test_the_label_or_its_help_can_say_it_too(self) -> None:
        for q in (
            area("v", "Please record a short video introducing yourself and share the link"),
            area("v", "Introduce yourself", help="Submit an unlisted YouTube video (2 minutes)."),
            question("v", "Video introduction (Loom or YouTube)"),
        ):
            with self.subTest(label=q["label"]):
                f = one(profile(), q, bank=BANK)
                left_to_her(self, f)
                self.assertIn("vidéo", f["advice"]["why"])

    def test_a_fact_of_her_profile_does_not_go_there_either(self) -> None:
        # « University » sous une carte vidéo : ce n'est pas le nom de l'école qu'on attend.
        f = one(
            profile(), question("v", "Prompt 3: Your university and what you study", group=VIDEO)
        )
        left_to_her(self, f)

    def test_a_question_that_only_mentions_video_is_an_ordinary_one(self) -> None:
        for label in (
            "Tell us about your experience with video editing",
            "Why do you want to work on our video games?",
            # Un service cité comme provenance n'est pas une vidéo demandée.
            "How did you hear about us? (LinkedIn, YouTube, job board, friend)",
            "Jane Street Tech Talk on YouTube",
        ):
            with self.subTest(label=label):
                self.assertIsNone(expects.wanted(label))
        f = one(
            profile(), area("p", "Tell us about a project where you used video codecs"), bank=BANK
        )
        self.assertEqual(f["kind"], "free_text")
        self.assertTrue(f["value"])

    def test_what_she_wrote_herself_stays(self) -> None:
        q = area("p1", PROMPT_1, group=VIDEO)
        first = resolve(profile(), [q], bank=BANK)
        first["p1"].update(
            value="https://youtu.be/abc123", edited=True, source="ben", kind="free_text"
        )
        again = resolve(profile(), [q], bank=BANK, previous={"fields": list(first.values())})
        self.assertEqual(again["p1"]["value"], "https://youtu.be/abc123")

    def test_what_she_wrote_by_hand_without_the_edited_mark_stays_too(self) -> None:
        # Une réponse écrite hors de la fiche (directement en base) n'a pas la marque « edited » :
        # elle est d'elle quand même — un lien comme un texte. Jamais remplacée par du vide.
        q = area("p1", PROMPT_1, group=VIDEO)
        for hers in ("https://youtu.be/abc123", "Je la tourne ce soir."):
            with self.subTest(value=hers):
                first = resolve(profile(), [q], bank=BANK)
                first["p1"].update(value=hers, kind="unknown")
                first["p1"].pop("edited", None)
                again = resolve(
                    profile(), [q], bank=BANK, previous={"fields": list(first.values())}
                )
                self.assertEqual(again["p1"]["value"], hers)

    def test_a_text_written_by_an_earlier_version_does_not_survive(self) -> None:
        # Un dossier préparé avant ce correctif portait le brouillon : il n'est pas d'elle.
        q = area("p1", PROMPT_1, group=VIDEO)
        before = resolve(profile(), [area("p1", PROMPT_1)], bank=BANK)
        self.assertTrue(before["p1"]["value"])
        again = resolve(profile(), [q], bank=BANK, previous={"fields": list(before.values())})
        left_to_her(self, again["p1"])

    def test_lists_and_boxes_of_the_section_are_left_alone(self) -> None:
        f = one(
            profile(),
            question("c", "Do you agree to be recorded?", ["Yes", "No"], group=VIDEO),
            bank=BANK,
        )
        self.assertNotIn("vidéo", str((f.get("advice") or {}).get("why") or ""))


class TheReasonSendsNobodyAnywhereTests(unittest.TestCase):
    """Une raison s'affiche comme la parole de Kairo. Elle cite la page — jamais une adresse, un
    domaine ou un numéro que la page y aurait glissé (même garde que les raisons d'un modèle,
    `fill._clean_why`) : un formulaire hostile pourrait y envoyer la personne."""

    def test_a_title_with_an_address_is_not_quoted(self) -> None:
        for title in (
            "VIDEO PROMPTS - upload at evil.example.net/upload",
            "VIDEO PROMPTS - URL (questions: +41 79 000 00 00)",
            "VIDEO PROMPTS - send your video to jobs@evil.example",
        ):
            with self.subTest(title=title):
                f = one(profile(), area("p", PROMPT_1, group=title), bank=BANK)
                left_to_her(self, f)
                why = f["advice"]["why"]
                self.assertIn("vidéo", why)
                for leaked in ("evil", "+41", "@", "example"):
                    self.assertNotIn(leaked, why)

    def test_an_ordinary_title_is_still_quoted(self) -> None:
        f = one(profile(), area("p", PROMPT_1, group=VIDEO), bank=BANK)
        self.assertIn("« VIDEO PROMPTS - UNLISTED YOUTUBE URL", f["advice"]["why"])


class AnOrdinaryQuestionNearbyTests(unittest.TestCase):
    """Relecture du 13/10 : l'aide d'une question ou l'explication d'une section PARLENT souvent
    d'un lien ou d'une vidéo sans en demander — des champs sûrs étaient vidés. Seuls le libellé
    et le TITRE de la section font foi pour tout le champ ; l'aide et l'explication n'écartent
    qu'un texte rédigé."""

    def test_an_email_whose_help_mentions_a_link_keeps_its_answer(self) -> None:
        q = question("e", "Email", help="We will send you a link to the online assessment.")
        f = one(profile(), q)
        self.assertEqual((f["value"], f["source"]), ("t@example.com", "profile:identity.email"))

    def test_her_name_under_a_section_that_explains_a_video_step_keeps_its_answer(self) -> None:
        section = "APPLICATION — Later in the process you will record a short video about yourself."
        f = resolve(
            profile(),
            [question("fn", "First name", group=section), question("sc", "School", group=section)],
        )
        self.assertEqual(f["fn"]["value"], "Test")
        self.assertEqual(f["sc"]["value"], "EPFL")

    def test_a_draft_is_still_kept_out_on_that_evidence(self) -> None:
        # Un texte rédigé, lui, ne part pas là où l'aide dit qu'on attend une vidéo ou un lien.
        section = "APPLICATION — For each prompt, record a short video and paste its link."
        f = one(
            profile(),
            area("p", "Tell us about a project you are proud of", group=section),
            bank=BANK,
        )
        left_to_her(self, f)
        self.assertIn("vidéo", f["advice"]["why"])

    def test_the_title_of_the_section_binds_every_field_in_it(self) -> None:
        f = one(profile(), question("sc", "Prompt 3: your school", group="VIDEO PROMPTS - URL"))
        left_to_her(self, f)

    def test_which_evidence_is_strong(self) -> None:
        self.assertTrue(expects.wanted("Portfolio URL").strong)
        self.assertTrue(expects.wanted("Prompt 1", "", "VIDEO PROMPTS - URL — whatever").strong)
        self.assertFalse(expects.wanted("Prompt 1", "Paste a link to your video").strong)
        self.assertFalse(
            expects.wanted("Prompt 1", "", "Questions — paste a link to a video").strong
        )
        # Le libellé passe devant ce que dit le voisinage.
        asked = expects.wanted("GitHub URL", "", "Profile — you may record a short video later")
        self.assertEqual((asked.kind, asked.strong), (expects.LINK, True))


class ALinkIsNeverATextTests(unittest.TestCase):
    def test_a_link_asked_by_the_label_gets_no_draft(self) -> None:
        for label in (
            "Link to a project you are proud of",
            "Please share a link to something you built",
            "URL of a project you are proud of",
            "Lien vers un projet dont tu es fier",
        ):
            with self.subTest(label=label):
                f = one(profile(), area("l", label), bank=BANK)
                left_to_her(self, f)
                self.assertIn("lien", f["advice"]["why"])

    def test_her_own_links_still_answer_the_links_section(self) -> None:
        p = profile()
        p["links"] = {"linkedin": "https://www.linkedin.com/in/test", "website": "test.example.org"}
        f = resolve(
            p,
            [
                question("li", "LinkedIn URL", group="LINKS"),
                question("pf", "Portfolio URL", group="LINKS"),
                question("gh", "GitHub URL", group="LINKS"),
            ],
        )
        self.assertEqual(f["li"]["value"], "https://www.linkedin.com/in/test")
        self.assertEqual(f["pf"]["value"], "test.example.org")
        # Pas de GitHub dans son profil : vide, et la raison reste celle du profil.
        self.assertIn(f["gh"]["value"], ("", None))
        self.assertIn("GitHub", f["gh"]["advice"]["why"])

    def test_a_fact_that_is_not_a_link_does_not_fill_a_link_field(self) -> None:
        # « School URL » : le nom de l'école n'est pas une adresse.
        f = one(profile(), question("s", "URL of your university page"))
        left_to_her(self, f)
        self.assertIn("lien", f["advice"]["why"])

    def test_a_link_quoted_in_the_question_is_not_a_request_for_one(self) -> None:
        label = (
            "Which of these roles resonates the most with your job search and why? More details "
            "found here: https://blog.example.com/dev-versus-delta"
        )
        self.assertIsNone(expects.wanted(label))
        f = one(profile(), area("r", label), bank=BANK)
        self.assertEqual(f["kind"], "free_text")

    def test_only_an_address_in_one_piece_counts_as_a_link(self) -> None:
        for value in ("https://youtu.be/abc", "linkedin.com/in/test", "www.example.org/a?b=1"):
            self.assertTrue(expects.is_link(value), value)
        for value in ("I built a planner.", "EPFL", "see example.org for more", ""):
            self.assertFalse(expects.is_link(value), value)


if __name__ == "__main__":
    unittest.main()
