"""Publications et recherche : le copilote répond depuis la liste `research` du profil (brief
du 26/10 : Jump Trading, labos, programmes de recherche demandent « publications », « lien
arXiv », « research experience », « papers / posters »).

Règle dure : rien d'inventé. Liste vide → la question est à la personne, jamais un « en
cours » ni un « N/A » écrit à sa place ; un travail soumis ou en préparation n'est cité
qu'avec son statut, et toujours « à vérifier » ; « avez-vous publié ? » ne reçoit « Yes » que
d'un article publié, accepté ou d'une prépublication en ligne. Profil fictif.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

from apply import cloud, research
from apply import profile as prof
from tests.copilot_forms import one, question, resolve
from tests.test_copilot_fill_all import Model, profile

SOURCE = "profile:research"
# Un modèle qui écrirait n'importe quoi si on le laissait faire.
INVENTS = "I am currently working on a paper about reinforcement learning for market making."


def text(key: str, label: str, **more) -> dict:
    return question(key, label, type="textarea", widget="textarea", **more)


def researcher(*items: dict) -> dict:
    p = profile()
    p["research"] = list(items)
    return p


def work(**more) -> dict:
    """Un article publié, premier auteur — `more` change ce qu'il faut."""
    return {
        "kind": "paper",
        "title": "Sparse Attention for Limit Order Books",
        "authors": ["Ada Martin", "Bo Chen"],
        "position": 1,
        "venue": "ICML 2026",
        "date": "2026-07",
        "status": "published",
        "link": "https://arxiv.org/abs/2607.01234",
        "supervisor": "",
        **more,
    }


PUBLISHED_LINE = (
    "Sparse Attention for Limit Order Books — Ada Martin, Bo Chen (first author) — "
    "ICML 2026, July 2026 — https://arxiv.org/abs/2607.01234"
)


class WhatSheListedTests(unittest.TestCase):
    def test_a_published_paper_is_written_from_her_list_and_left_to_check(self) -> None:
        model = Model(raw=INVENTS)
        f = one(researcher(work()), text("pubs", "Publications"), llm=model)
        self.assertEqual(f["value"], PUBLISHED_LINE)
        self.assertEqual((f["kind"], f["source"], f["flag"]), ("known", SOURCE, "a_valider"))
        self.assertTrue(f["advice"]["why"])
        self.assertEqual(model.prompts, [])

    def test_a_submitted_or_unfinished_work_is_cited_with_its_status_and_the_reason_says_so(
        self,
    ) -> None:
        for status, written, said in (
            ("submitted", "submitted", "soumis"),
            ("in_preparation", "in preparation", "en préparation"),
        ):
            with self.subTest(status=status):
                item = work(status=status, venue="NeurIPS 2026", date="2026", link="")
                f = one(researcher(item), text("pubs", "Publications"))
                self.assertEqual(
                    f["value"],
                    "Sparse Attention for Limit Order Books — Ada Martin, Bo Chen (first "
                    f"author) — NeurIPS 2026, 2026 — {written}",
                )
                self.assertEqual(f["flag"], "a_valider")
                self.assertIn(said, f["advice"]["why"])
                self.assertIn("Sparse Attention for Limit Order Books", f["advice"]["why"])

    def test_a_status_she_did_not_give_is_never_made_up(self) -> None:
        f = one(researcher(work(status="")), text("pubs", "Publications"))
        self.assertNotRegex(f["value"], r"published|accepted|submitted|preparation")
        self.assertIn("statut", f["advice"]["why"])


HAVE_YOU = "Have you published any research papers?"


class HaveYouPublishedTests(unittest.TestCase):
    def ask(self, *items: dict) -> dict:
        return one(researcher(*items), question("pub", HAVE_YOU, ["Yes", "No"]))

    def test_a_published_paper_says_yes(self) -> None:
        f = self.ask(work())
        self.assertEqual((f["value"], f["kind"], f["source"]), ("Yes", "choice", SOURCE))
        self.assertEqual((f["confidence"], f["flag"]), ("high", None))

    def test_an_accepted_paper_or_a_preprint_online_says_yes_to_check(self) -> None:
        for item, said in (
            (work(status="accepted"), "accepté"),
            (work(kind="preprint", status="submitted", venue="arXiv"), "prépublication"),
        ):
            with self.subTest(said=said):
                f = self.ask(item)
                self.assertEqual((f["value"], f["flag"]), ("Yes", "a_valider"))
                self.assertIn(said, f["advice"]["why"])

    def test_a_poster_or_a_report_alone_is_left_to_her_with_the_reason(self) -> None:
        for kind, said in (("poster", "poster"), ("report", "rapport"), ("thesis", "mémoire")):
            with self.subTest(kind=kind):
                f = self.ask(work(kind=kind, status="published"))
                self.assertEqual((f["value"], f["kind"]), ("", "unknown"))
                self.assertIn(said, f["advice"]["why"])

    def test_a_paper_not_yet_out_never_says_yes(self) -> None:
        for status in ("submitted", "in_preparation", ""):
            with self.subTest(status=status):
                f = self.ask(work(status=status))
                self.assertEqual((f["value"], f["kind"]), ("", "unknown"))
                self.assertIn("Sparse Attention", f["advice"]["why"])

    def test_an_empty_list_never_says_no(self) -> None:
        f = self.ask()
        self.assertEqual((f["value"], f["kind"], f["flag"]), ("", "unknown", "a_remplir"))
        self.assertIn("Réglages", f["advice"]["why"])


class HowManyTests(unittest.TestCase):
    def test_a_count_is_hers_to_give_even_from_a_full_list(self) -> None:
        # Sa liste n'est peut-être pas complète : un nombre ne se déduit pas d'elle.
        for q in (
            question("n", "How many peer-reviewed publications do you have?", ["0", "1-2", "3+"]),
            text("n", "Number of publications"),
        ):
            with self.subTest(label=q["label"]):
                f = one(researcher(work(), work(title="Another Paper")), q)
                self.assertEqual((f["value"], f["kind"]), ("", "unknown"))
                self.assertIn("2", f["advice"]["why"])


REPORT = work(
    kind="report",
    title="Market Impact Estimation",
    authors=["Ada Martin"],
    venue="LIONS lab, EPFL",
    date="2026-01",
    status="",
    link="",
    supervisor="Prof. V. Cevher",
)
POSTER = work(kind="poster", title="Order Flow Toxicity", venue="EPFL Research Day", link="")


class WhichWorksAnswerTests(unittest.TestCase):
    def test_a_publications_question_cites_neither_a_report_nor_a_thesis(self) -> None:
        f = one(researcher(work(), REPORT), text("pubs", "Publications"))
        self.assertEqual(f["value"], PUBLISHED_LINE)

    def test_a_report_alone_does_not_answer_publications(self) -> None:
        f = one(researcher(REPORT), text("pubs", "Publications"))
        self.assertEqual((f["value"], f["kind"]), ("", "unknown"))
        self.assertIn("Market Impact Estimation", f["advice"]["why"])

    def test_a_poster_is_cited_and_flagged_unless_the_question_asks_for_posters(self) -> None:
        f = one(researcher(work(), POSTER), text("pubs", "Publications"))
        self.assertIn("Poster: Order Flow Toxicity", f["value"])
        self.assertIn("poster", f["advice"]["why"])
        f = one(researcher(POSTER), text("pubs", "Papers / posters"))
        self.assertIn("Poster: Order Flow Toxicity", f["value"])
        self.assertNotIn("poster", f["advice"]["why"])

    def test_research_experience_cites_every_work_with_its_supervisor(self) -> None:
        f = one(researcher(work(), REPORT), text("r", "Describe your research experience."))
        self.assertEqual(
            f["value"],
            PUBLISHED_LINE + "\nResearch project report: Market Impact Estimation — Ada Martin "
            "— LIONS lab, EPFL, January 2026 — supervised by Prof. V. Cevher",
        )
        self.assertEqual(f["flag"], "a_valider")

    def test_any_work_is_research_experience_to_check(self) -> None:
        f = one(
            researcher(REPORT),
            question("r", "Do you have any prior research experience?", ["Yes", "No"]),
        )
        self.assertEqual((f["value"], f["flag"]), ("Yes", "a_valider"))
        self.assertIn("Market Impact Estimation", f["advice"]["why"])

    def test_her_thesis_title(self) -> None:
        thesis = work(kind="thesis", title="Learning to Quote", authors=["Ada Martin"])
        f = one(researcher(work(), thesis), question("t", "Title of your Master's thesis"))
        self.assertEqual((f["value"], f["flag"]), ("Learning to Quote", "a_valider"))
        f = one(researcher(work()), question("t", "Title of your Master's thesis"))
        self.assertEqual((f["value"], f["kind"]), ("", "unknown"))


class LinksTests(unittest.TestCase):
    def test_the_link_of_her_only_paper(self) -> None:
        f = one(researcher(work(), REPORT), question("l", "arXiv link"))
        self.assertEqual((f["value"], f["source"]), ("https://arxiv.org/abs/2607.01234", SOURCE))

    def test_an_arxiv_field_never_receives_another_kind_of_link(self) -> None:
        f = one(researcher(work(link="https://doi.org/10.1/x")), question("l", "arXiv link"))
        self.assertEqual((f["value"], f["kind"]), ("", "unknown"))
        self.assertIn("arXiv", f["advice"]["why"])

    def test_several_links_in_one_line_are_hers_to_choose(self) -> None:
        two = (work(), work(title="Another Paper", link="https://arxiv.org/abs/2608.00001"))
        f = one(researcher(*two), question("l", "Link to your paper"))
        self.assertEqual((f["value"], f["kind"]), ("", "unknown"))
        self.assertIn("Another Paper", f["advice"]["why"])

    def test_a_scholar_profile_is_not_in_her_list(self) -> None:
        # Le vrai champ du banc (Mistral, Ashby) : son profil n'a pas ce lien, la liste n'y
        # répond pas — même pleine.
        f = one(researcher(work()), question("s", "Google Scholar", required=False))
        self.assertEqual((f["value"], f["kind"], f["flag"]), ("", "unknown", "optionnel"))
        self.assertIn("Google Scholar", f["advice"]["why"])


class WhereHerListComesFromTests(unittest.TestCase):
    def test_an_account_s_list_reaches_the_worker(self) -> None:
        row = {"data": {"identity": {"first_name": "Ada"}, "research": [work()]}, "answers": []}
        p, _bank, _docs = cloud.profile_from_rows(row, None, user_id="u1", key=None)
        self.assertEqual(research.items(p)[0]["title"], "Sparse Attention for Limit Order Books")

    def test_the_owner_s_file_may_hold_it(self) -> None:
        # La liste blanche du fichier local (apply/profile.example.yaml) admet la section.
        self.assertEqual(prof.closed_profile(researcher(work()))["research"][0]["kind"], "paper")


MISTRAL = (
    Path(__file__).resolve().parents[2]
    / "extension/bench/fixtures/ashby/mistral-research-engineer-eval/dom.html"
)


class RealFormTests(unittest.TestCase):
    """Le banc : « Research Engineer - Eval Platform » de Mistral (Ashby, enregistré le 12/10).
    Ses liens, tels que la page les pose : Twitter, GitHub, Google Scholar, Design Portfolio."""

    def test_the_mistral_links_block(self) -> None:
        html = MISTRAL.read_text(encoding="utf-8")
        labels = re.findall(
            r"<label[^>]*>(Twitter|GitHub|Google Scholar|Design Portfolio)</label>", html
        )
        self.assertEqual(labels, ["Twitter", "GitHub", "Google Scholar", "Design Portfolio"])
        p = researcher(work())
        p["links"] = {**(p.get("links") or {}), "github": "https://github.com/ada"}
        qs = [question(label, label, required=False) for label in labels]
        fields = resolve(p, qs, provider="ashby")
        scholar = fields["Google Scholar"]
        self.assertEqual(
            (scholar["value"], scholar["kind"], scholar["source"]), ("", "unknown", SOURCE)
        )
        self.assertIn("Google Scholar", scholar["advice"]["why"])
        self.assertEqual(fields["GitHub"]["value"], "https://github.com/ada")
        for f in fields.values():
            self.assertNotIn("arxiv", str(f["value"]))


class WhatAsksForHerResearchTests(unittest.TestCase):
    def test_questions_about_her_research(self) -> None:
        for label, topic in (
            ("Publications", research.PUBLICATIONS),
            ("Please list any publications (journal, conference, arXiv).", research.PUBLICATIONS),
            ("Have you published any research papers?", research.PUBLICATIONS),
            ("Papers / posters", research.PUBLICATIONS),
            ("Peer-reviewed publications (if any)", research.PUBLICATIONS),
            ("arXiv link", research.LINK),
            ("Link to your paper", research.LINK),
            ("Please provide links to any publications", research.LINK),
            ("Google Scholar", research.SCHOLAR),  # Mistral, banc Ashby
            ("ORCID iD", research.SCHOLAR),
            ("Describe your research experience.", research.RESEARCH),
            ("Do you have any prior research experience?", research.RESEARCH),
            ("Research projects", research.RESEARCH),
            ("Title of your Master's thesis", research.THESIS),
            ("Bachelor thesis topic", research.THESIS),
        ):
            with self.subTest(label=label):
                self.assertEqual(research.asked(label), topic)

    def test_questions_that_are_not_about_her_research(self) -> None:
        for label in (
            "Why are you interested in this research role?",
            "Have you read any of our publications?",
            "What are your research interests?",
            "Would you like to publish your work during the internship?",
            "Job posting publication date",
            "Research Engineer - Eval Platform: why Mistral?",
            "Describe a hypothesis you tested.",
            "Which programming languages do you use?",
            "Website",
        ):
            with self.subTest(label=label):
                self.assertIsNone(research.asked(label))


class NothingInTheProfileTests(unittest.TestCase):
    def test_an_empty_list_leaves_the_question_to_her_and_nothing_is_written(self) -> None:
        model = Model(raw=INVENTS)
        f = one(researcher(), text("pubs", "Please list your publications, if any."), llm=model)
        self.assertEqual((f["value"], f["kind"], f["source"]), ("", "unknown", SOURCE))
        self.assertEqual(f["flag"], "a_remplir")
        self.assertIn("Réglages", f["advice"]["why"])
        self.assertEqual(model.prompts, [])

    def test_she_can_say_nothing_in_one_click_never_said_for_her(self) -> None:
        f = one(researcher(), text("pubs", "Publications"))
        self.assertEqual(f["value"], "")
        self.assertEqual(f["advice"]["choices"], [{"label": "Répondre « N/A »", "value": "N/A"}])
        self.assertEqual(f["advice"]["add"], "publication")

    def test_the_form_s_own_way_of_saying_nothing_is_the_one_offered(self) -> None:
        f = one(
            researcher(),
            text("pubs", "Publications", help="Write None if you have no publications."),
        )
        self.assertEqual(f["value"], "")
        self.assertEqual(f["advice"]["choices"][0]["value"], "None")

    def test_an_optional_field_is_simply_left_empty(self) -> None:
        f = one(researcher(), text("pubs", "Publications", required=False))
        self.assertEqual((f["value"], f["flag"]), ("", "optionnel"))
        self.assertNotIn("choices", f["advice"])
        self.assertIn("laisse ce champ vide", f["advice"]["why"])

    def test_a_list_never_gets_a_typed_nothing(self) -> None:
        f = one(researcher(), question("pub", HAVE_YOU, ["Yes", "No"]))
        self.assertNotIn("choices", f["advice"])


class HerOwnWordsTests(unittest.TestCase):
    def test_a_project_question_her_bank_answers_keeps_her_text(self) -> None:
        bank = {"project": {"text": "I built a toy exchange in C++.", "sources": ["cv"]}}
        label = "Tell us about a research project you are proud of."
        f = one(researcher(work()), text("p", label), bank=bank)
        self.assertEqual(f["source"], "answers:project")

    def test_what_she_wrote_herself_is_never_touched(self) -> None:
        q = text("pubs", "Publications")
        first = resolve(researcher(work()), [q])
        first["pubs"].update(value="My own list.", edited=True, source="ben")
        again = resolve(researcher(work()), [q], previous={"fields": list(first.values())})
        self.assertEqual(again["pubs"]["value"], "My own list.")


if __name__ == "__main__":
    unittest.main()
