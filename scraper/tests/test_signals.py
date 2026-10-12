"""Faits lus dans une annonce sans le profil : pays, langue, niveau exigé, sponsoring.

Les titres sont ceux du catalogue (12/10/2026) ; les descriptions sont des phrases types
des pages carrières. LinkedIn ne donne pas de description : le titre doit suffire.
"""

from __future__ import annotations

import unittest

from scoring import signals


def read(title: str, description: str | None = None, location: str = "", **extra) -> dict:
    return signals.read({"title": title, "description": description, "location": location, **extra})


class LevelFromTitleTests(unittest.TestCase):
    def test_end_of_studies_internship_asks_for_a_master(self) -> None:
        for title in (
            "Assistant Quant Analyst (H/F) - stage de fin d’études",
            "Stage de fin d'études - Ingénieur.e Data Scientist H/F",
            "Stage PFE Explainable Aubay Intelligence",
            "Internship – End-of-Studies Research Project",
            "Stage Data Engineering – Paris/IDF | M2 - 6 mois",
            "Machine Learning Intern (Masters) - Summer 2027",
            "Stage Bac+5 - Développeur C++ H/F",
            "Stage ingénieur Bac +4/5 - Data",
            "Masterarbeit im Bereich Machine Learning",
            "Data Scientist Product MS Intern, 2027",
        ):
            got = read(title)
            self.assertEqual((got.get("level"), got.get("level_sure")), ("msc", True), title)

    def test_doctoral_internship(self) -> None:
        for title in (
            "2027 Applied Science Internship - Canada, PhD Student Science Recruiting",
            "Research Scientist Intern (PhD)",
            "Thèse CIFRE - Apprentissage par renforcement",
        ):
            got = read(title)
            self.assertEqual((got.get("level"), got.get("level_sure")), ("phd", True), title)

    def test_open_to_bachelor_when_the_title_lists_it(self) -> None:
        for title in (
            "Quantitative Researcher Intern, Bachelor's or Master's",
            "Software Engineering, Site Reliability Engineering BS/MS Intern, 2027",
            "Software Engineer Intern (BS/MS/PhD)",
            "DevOps & AI Engineering Intern (Undergraduate)",
            "Bachelorarbeit / Masterarbeit Softwareentwicklung",
        ):
            self.assertNotIn("level", read(title), title)

    def test_ambiguous_titles_are_flagged_not_decided(self) -> None:
        got = read("Student Researcher, 2027")
        self.assertEqual((got.get("level"), got.get("level_sure")), ("msc", False))
        got = read("Security Engineer - Final year Intern")
        self.assertEqual((got.get("level"), got.get("level_sure")), ("bsc_final", False))

    def test_plain_internship_says_nothing(self) -> None:
        for title in (
            "Software Engineer Intern (Summer 2027)",
            "Master Data Analyst Intern",
            "Scrum Master Intern",
            "MS Office Support Intern",
        ):
            self.assertNotIn("level", read(title), title)

    def test_the_quote_is_kept(self) -> None:
        got = read("Assistant Quant Analyst (H/F) - stage de fin d’études")
        self.assertIn("fin d", got["level_quote"])


class LevelFromDescriptionTests(unittest.TestCase):
    def test_enrolment_sentence_sets_the_level(self) -> None:
        cases = {
            "Vous préparez un diplôme de niveau Bac+5 (école d'ingénieur ou université).": "msc",
            "Étudiant(e) en dernière année d'école d'ingénieur, vous cherchez un stage.": "msc",
            "You are currently pursuing a PhD in Computer Science or a related field.": "phd",
            "Currently enrolled in a Master's program in Computer Science.": "msc",
            "Must be a current graduate student (MS or PhD).": "msc",
        }
        for text, level in cases.items():
            got = read("Software Engineer Intern", text)
            self.assertEqual((got.get("level"), got.get("level_sure")), (level, True), text)

    def test_sentences_that_describe_the_candidate(self) -> None:
        cases = {
            "Students in their final year of studies (M2 or last year of school)": "msc",
            "* Étudiant·e en dernière année d’école d’ingénieur ou master, option IA": "msc",
            "We are looking for master’s students with a technical background.": "msc",
            "Enrolled in a PhD program in statistics, computer science or mathematics.": "phd",
            "Pursuing MS, or PhD degree from a leading university in computer science.": "msc",
            "De formation supérieure (Master/PhD) en statistiques et mathématiques.": "msc",
        }
        for text, level in cases.items():
            got = read("Research Intern", text)
            self.assertEqual((got.get("level"), got.get("level_sure")), (level, True), text)

    def test_a_wish_is_not_a_requirement(self) -> None:
        got = read(
            "Applied Scientist (Internship)",
            "NICE TO HAVE - Pursuing a PhD / Master in a relevant field (Mathematics, Physics).",
        )
        self.assertEqual((got.get("level"), got.get("level_sure")), ("msc", False))

    def test_bachelor_in_the_sentence_opens_it(self) -> None:
        for text in (
            "Pursuing B.E/ B.Tech/IDD (Dual Degree)/ M.Tech/MSc in computer science.",
            "Students pursuing B.Tech/B.E., BCA, MCA, MSc, or related programs.",
            "Currently pursuing a Bachelor's, Master's or PhD degree in Computer Science.",
            "Pursuing a BS/MS in Computer Science, graduating in 2028.",
            "Étudiant(e) de niveau Bac+3 à Bac+5 en informatique.",
        ):
            self.assertNotIn("level", read("Software Engineer Intern", text), text)

    def test_mentions_that_are_not_requirements(self) -> None:
        for text in (
            "You will work alongside PhD researchers and senior engineers.",
            "Proficiency with MS Office and MS Excel is a plus.",
            "Our mentors hold a Master's degree and will guide you.",
            "You are a student with strong coordination skills and you master Excel.",
            "You will be supporting graduate students with deployment of the dashboard.",
            "You are a self-identified Black or Indigenous student or postdoctoral fellow.",
            "The lab combines research scientists, engineers, PhD students and assistants.",
            "Successful candidates will be prepared for top PhD programs in economics.",
            "Candidates have a keen interest in pursuing a PhD in economics or a related field.",
        ):
            self.assertNotIn("level", read("Software Engineer Intern", text), text)

    def test_html_blocks_are_separate_sentences(self) -> None:
        # Pages carrières : un paragraphe par balise, sans point final.
        blob = (
            "<p>Together, you'll unlock the power of data to shape our business</p> "
            "<ul><li>You are currently based in London</li>"
            "<li>Our mentors hold a PhD and will guide you</li></ul>"
        )
        self.assertNotIn("level", read("Data Science Intern (Summer 2027)", blob))
        asked = "<ul><li>Currently pursuing a Master&#39;s degree in Computer Science</li></ul>"
        self.assertEqual(read("Data Science Intern", asked).get("level"), "msc")

    def test_escaped_markdown_is_read(self) -> None:
        text = "Actuellement en formation de niveau Bac\\+5, vous cherchez un stage de 6 mois."
        got = read("STAGE - Ingénieur Logiciel (F/H)", text)
        self.assertEqual((got.get("level"), got.get("level_sure")), ("msc", True))

    def test_college_student_is_an_undergraduate(self) -> None:
        text = "Employment requires continuance as a student in a college or graduate school."
        self.assertNotIn("level", read("IT Intern", text))

    def test_the_title_wins_over_the_description(self) -> None:
        got = read(
            "Software Engineering BS/MS Intern, 2027",
            "Currently enrolled in a Master's program in Computer Science.",
        )
        self.assertNotIn("level", got)

    def test_extracted_requirements_win_over_everything(self) -> None:
        got = read(
            "Software Engineer Intern",
            "Students of all levels welcome.",
            requirements={"study_level": {"min": "msc", "quote": "Master's students only"}},
        )
        self.assertEqual((got["level"], got["level_sure"]), ("msc", True))
        self.assertEqual(got["level_quote"], "Master's students only")


class LanguageTests(unittest.TestCase):
    def test_script_gives_the_language(self) -> None:
        self.assertEqual(
            read(
                "[NAVER Cloud] 월드 모델 및 이미지 생성 모델 ML 엔지니어 (체험형 인턴)",
                location="13, KR",
            )["lang"],
            "ko",
        )
        self.assertEqual(
            read("【28卒対象】 Data Analyst / データアナリスト - Mercari Group (Internship)")[
                "lang"
            ],
            "ja",
        )
        self.assertEqual(
            read("Python量化开发实习", location="Shenzhen, Guangdong, China")["lang"], "zh"
        )
        self.assertEqual(read("機械学習 新卒採用", location="Tokyo, Tokyo, Japan")["lang"], "ja")
        self.assertEqual(read("מהנדס/ת תוכנה - סטודנט/ית")["lang"], "he")

    def test_latin_title_markers(self) -> None:
        cases = {
            "Stage : Distillation de modèles de conduite autonome vision-langage-action": "fr",
            "Stagiaire Développeur Full Stack H/F": "fr",
            "Werkstudent (m/w/d) Softwareentwicklung": "de",
            "Praktikum im Bereich Data Science": "de",
            "Prácticas de Ingeniería de Software": "es",
            "Stagiair Software Engineering": "nl",
            "Software Engineer Intern (Summer 2027)": "en",
            "Machine Learning Engineer Intern - Summer 2027": "en",
        }
        for title, lang in cases.items():
            self.assertEqual(read(title).get("lang"), lang, title)

    def test_the_description_outweighs_an_english_title(self) -> None:
        text = (
            "Wir suchen eine Werkstudentin oder einen Werkstudenten für unser Team. Du arbeitest "
            "mit Python und unterstützt die Entwicklung der Plattform. Deine Aufgaben sind "
            "vielfältig und du bist Teil eines agilen Teams, das sich auf dich freut."
        )
        self.assertEqual(read("Software Engineer Intern", text)["lang"], "de")

    def test_a_shared_word_is_settled_by_the_country(self) -> None:
        # « Stage » est français et néerlandais.
        self.assertEqual(
            read("Stage Digital Twin", location="Sliedrecht, South Holland, Netherlands")["lang"],
            "nl",
        )
        self.assertEqual(
            read("Stage Data Engineer", location="Paris, Île-de-France, France")["lang"], "fr"
        )
        self.assertNotIn("lang", read("Stage Digital Twin"))

    def test_a_bare_name_says_nothing(self) -> None:
        self.assertNotIn("lang", read("NVIDIA 2027"))
        self.assertNotIn("lang", read(""))


class SponsorshipTests(unittest.TestCase):
    def test_offered(self) -> None:
        for text in (
            "Visa sponsorship is available for this position.",
            "We sponsor visas and help you relocate.",
            "We will provide a skilled worker visa for the right candidate.",
        ):
            self.assertEqual(read("Software Engineer Intern", text).get("sponsor"), "offered", text)

    def test_refused(self) -> None:
        for text in (
            "We are unable to sponsor visas for this role.",
            "Visa sponsorship is not available for this internship.",
            "Applicants must be authorized to work in the United States without sponsorship "
            "now or in the future.",
            "This role does not offer visa sponsorship.",
            "**Visa Sponsorship Available:** No",
        ):
            self.assertEqual(read("Software Engineer Intern", text).get("sponsor"), "refused", text)

    def test_other_meanings_of_the_words(self) -> None:
        for text in (
            "We're redefining employer-sponsored healthcare through innovative solutions.",
            "Provide technical advice and support to Visa's client institutions and processors.",
            "You must be able to access data under U.S. export laws without sponsorship for an "
            "export license.",
            "<p>Our events are sponsored by partners</p><p>We do not compromise on quality</p>",
        ):
            self.assertNotIn("sponsor", read("Systems Engineer", text), text)

    def test_silent_posting(self) -> None:
        self.assertNotIn("sponsor", read("Software Engineer Intern", "Join our team in Berlin."))
        self.assertNotIn("sponsor", read("Software Engineer Intern"))

    def test_extracted_requirements_win(self) -> None:
        got = read(
            "Software Engineer Intern",
            "We are unable to sponsor visas.",
            requirements={
                "work_authorization": {
                    "value": "sponsorship_available",
                    "quote": "Visa sponsorship available for interns",
                }
            },
        )
        self.assertEqual(got["sponsor"], "offered")


class ShapeTests(unittest.TestCase):
    def test_countries_come_from_the_location(self) -> None:
        got = read("Software Engineer Intern", location="London, United Kingdom; New York, NY")
        self.assertEqual(got["countries"], ["GB", "US"])

    def test_the_title_names_the_place_when_the_location_does_not(self) -> None:
        # Cloudflare : lieu « In-Office », la ville est dans le titre.
        got = read("Software Engineer Intern (2027) - Austin, TX", location="In-Office")
        self.assertEqual(got["countries"], ["US"])
        got = read("Machine Learning Intern 2027 (Dublin)", location="Hybrid")
        self.assertEqual(got["countries"], ["IE"])
        # Un sigle de deux lettres dans un titre n'est pas un pays (« IT », « SE »).
        self.assertNotIn("countries", read("Support Intern - IT", location="Hybrid"))
        self.assertNotIn("countries", read("Software Engineer Intern (2027)", location="In-Office"))
        # Le lieu annoncé prime sur le titre.
        got = read("Applied Scientist (Internship in Paris or London)", location="Seoul")
        self.assertEqual(got["countries"], ["KR"])

    def test_the_text_names_the_country_when_nothing_else_does(self) -> None:
        got = read(
            "Spring 2027 Software Engineering Internship/Co-op",
            "To conform to U.S. Government export regulations, applicant must be a U.S. citizen "
            "or lawful permanent resident (ITAR).",
            location="Flexible - Any SpaceX Site",
        )
        self.assertEqual(got["countries"], ["US"])
        got = read(
            "Software Engineer Intern",
            "You must have the right to work in the United Kingdom for the duration.",
            location="Hybrid",
        )
        self.assertEqual(got["countries"], ["GB"])

    def test_version_is_stamped_and_empty_facts_are_left_out(self) -> None:
        got = read("NVIDIA 2027", location="Hybrid")
        self.assertEqual(got, {"v": signals.VERSION})


if __name__ == "__main__":
    unittest.main()
