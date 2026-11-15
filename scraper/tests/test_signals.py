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
            "You must be comfortable collaborating with PhD-level scientists.",
            "Vous avez un bon niveau en Python et travaillerez avec des docteurs (PhD).",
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


FR = "Vélizy-Villacoublay, A8, FR"


class FrenchLevelWordingTests(unittest.TestCase):
    """Phrases relevées le 13/10/2026 dans les stages français du catalogue qui ont leur
    texte : la lecture d'avant n'y voyait aucun niveau."""

    def test_french_enrolment_sentences_ask_for_a_master(self) -> None:
        for text in (
            "Actuellement en dernière année de cycle d'Ingénieur ou équivalent avec une "
            "spécialisation en Traitement d'Images ou Intelligence Artificielle.",
            "Actuellement en Bac+5/4 en école d'ingénieurs ou université, avec une "
            "spécialisation en informatique, génie logiciel ou domaine connexe.",
            "Vous suivez un cursus de niveau **BAC+5** avec une spécialisation en informatique "
            "et vous recherchez un stage pour une durée de **6 mois** ?",
            "Vos qualifications * Vous êtes étudiant.e BAC+5 en ingénierie en spécialisation IA.",
            "Actuellement en Master 2 (ou équivalent école d'ingénieur / université) en Data "
            "Science, Chimie computationnelle ou domaine connexe.",
            "Vous êtes actuellement en Master 2 / Bac+5 (école d'ingénieur ou université).",
            "Nous recherchons un(e) candidat(e) en dernière année d’école d'ingénieur ou de "
            "commerce, spécialisé en Data Science.",
            "**Profil :** M1 ou M2 en alternance",
        ):
            got = read("STAGE - Ingénieur Logiciel - C++ & IA (F/H)", text, location=FR)
            self.assertEqual((got.get("level"), got.get("level_sure")), ("msc", True), text)

    def test_an_equivalent_diploma_is_the_same_level_an_equivalent_experience_is_a_wish(
        self,
    ) -> None:
        diploma = read("Stage R&D", "Vous préparez un Bac+5 ou équivalent en informatique.")
        self.assertEqual((diploma.get("level"), diploma.get("level_sure")), ("msc", True))
        experience = read(
            "Research Intern",
            "Currently pursuing a Master's degree, or equivalent practical experience.",
        )
        self.assertEqual((experience.get("level"), experience.get("level_sure")), ("msc", False))

    def test_a_list_that_starts_at_the_bachelor_stays_open(self) -> None:
        for text in (
            "Niveau d études *BAC + 3 validé, BAC + 4 validé, BAC + 5 validé ou en cours*",
            "Vous êtes étudiant(e) en Licence 3, Master 1 ou Master 2 en informatique.",
        ):
            self.assertNotIn("level", read("Stagiaire école (F/H)", text, location=FR), text)

    def test_inline_bullets_are_separate_sentences(self) -> None:
        # Indeed rend les listes sur une ligne, puces « * » : chaque puce est une phrase.
        blob = (
            "What you'll bring * Are in the final year of a degree in Computer Science, "
            "Artificial Intelligence, Software Engineering, or a related field * Have basic "
            "experience with Python through coursework * Our mentors hold a PhD"
        )
        got = read("IA Engineer Intern (x/f/m) - Paris", blob, location="Paris, A8, FR")
        self.assertEqual((got.get("level"), got.get("level_sure")), ("bsc_final", False))
        self.assertIn("final year", got["level_quote"])

    def test_final_year_of_a_bachelor_or_master_is_open_to_bachelors(self) -> None:
        text = (
            "This internship is intended for students enrolled in their penultimate/final year "
            "of education in an accredited full-time Bachelors or Masters degree program."
        )
        self.assertNotIn("level", read("Software Engineering Intern, 2027", text))


class SixMonthsInFranceTests(unittest.TestCase):
    """En France, un stage de six mois est le plus souvent le stage de fin d'études : sans
    autre indice, c'est signalé (« à vérifier »), jamais tranché."""

    PARIS = "Paris, Île-de-France, France"

    def test_six_months_in_france_is_flagged(self) -> None:
        for title, text in (
            ("Stage - 6 mois - Quantitative Algo Trading – Rates F/H", None),
            ("Software Engineer Internship (6 months from feb/march 2027)", None),
            (
                "STAGE - ASSISTANT DATA SCIENTIST (F/H/X)",
                "**Pour 6 mois à partir de janvier 2027**",
            ),
            ("Stage Data Scientist IA", "**Durée du stage :** 6 mois conventionnés."),
            ("Stage - Développeur Python", "Stage de six mois à pourvoir dès que possible."),
        ):
            got = read(title, text, location=self.PARIS, space="internship")
            self.assertEqual((got.get("level"), got.get("level_sure")), ("msc", False), title)
            self.assertRegex(got["level_quote"], r"(?i)(6|six)[ -]?mo")

    def test_elsewhere_six_months_says_nothing(self) -> None:
        got = read(
            "2027 - Software Engineer Intern, Dublin - 6 Month Internship",
            location="Dublin, County Dublin, Ireland",
            space="internship",
        )
        self.assertNotIn("level", got)

    def test_a_range_or_another_duration_says_nothing(self) -> None:
        for title in (
            "Stage 4 à 6 mois - Data Engineer",
            "Stage de 3-6 mois - Développeur",
            "Stage 2 mois - Assistant développeur",
            "Stage de 16 mois en alternance",
        ):
            got = read(title, location=self.PARIS, space="internship")
            self.assertNotIn("level", got, title)

    def test_a_stated_level_wins_over_the_duration(self) -> None:
        opened = read(
            "Stage - Data",
            "Étudiant(e) de niveau Bac+3 à Bac+5 en informatique. Stage de 6 mois.",
            location=self.PARIS,
            space="internship",
        )
        self.assertNotIn("level", opened)
        asked = read(
            "Stage - Data",
            "Vous préparez un diplôme de niveau Bac+5. Stage de 6 mois.",
            location=self.PARIS,
            space="internship",
        )
        self.assertEqual((asked["level"], asked["level_sure"]), ("msc", True))

    def test_only_an_internship_is_read_that_way(self) -> None:
        self.assertNotIn(
            "level", read("CDD 6 mois - Data Analyst", location=self.PARIS, space="job")
        )
        self.assertNotIn("level", read("Stage - 6 mois - Data", location=self.PARIS))


class ContractTypeTests(unittest.TestCase):
    """Une annonce rangée en stage par la recherche qui l'a trouvée n'en est pas forcément
    un : LinkedIn rend aussi des postes salariés. Le titre, puis le texte, le disent."""

    def test_a_title_that_names_no_internship_is_flagged(self) -> None:
        for title in (
            "Research Engineer, Cybersecurity RL (Reinforcement Learning)",  # Anthropic, Zurich
            "Data Scientist",  # CFM, Paris
            "Quantitative Researcher",
            "Entry-Level Quantitative Researcher",
            "Ingénieur Machine Learning IA",
            "Software Development Engineer – 2026",
            "Graduate Software Engineer",
        ):
            self.assertEqual(read(title, space="internship").get("role"), "unmarked", title)

    def test_a_word_for_internship_in_any_language_settles_it(self) -> None:
        for title in (
            "Machine Learning Intern 2027 (Dublin)",
            "Quantitative Research Internship (2027 Start)",
            "Stage : Distillation de modèles de conduite autonome",
            "STAGE 2027 - Scientific Machine Learning",
            "Stagiaire école (F/H) - développeur Data Science et IA",
            "Praktikum Softwareentwicklung (m/w/d)",
            "Werkstudent Data Engineering",
            "Masterarbeit im Bereich Machine Learning",
            "Trading Production Engineer University Co - Op Placement 2027",
            "Summer Analyst 2027 - Global Markets",
            "Student Researcher, 2027",
            "Campus Systems Engineer (Intern)",
            "Alternance - Data Scientist",
            "Thèse CIFRE - Apprentissage par renforcement",
            "Graduate Trainee - Technology",
            "AI Residency Program",
            "Stagista Data Analyst",
            "Becario/a de Ingeniería de Datos",
            "Afstudeerstage AI",
            "[NAVER Cloud] 월드 모델 ML 엔지니어 (체험형 인턴)",
            "软件工程实习生",
            "ソフトウェアエンジニア インターン",
        ):
            self.assertNotIn("role", read(title, space="internship"), title)

    def test_a_real_internship_is_never_flagged_for_being_written_in_another_language(
        self,
    ) -> None:
        # Mots composés et langues du nord et de l'est de l'Europe : un vrai stage qui serait
        # pris pour un poste salarié perdrait la moitié de sa note.
        for title in (
            "Pflichtpraktikum Softwareentwicklung (m/w/d)",
            "Auslandspraktikum im Bereich Data Science",
            "Praktikant/in Machine Learning",
            "Werkstudententätigkeit Backend",
            "HiWi (m/w/d) Machine Learning",
            "Praxissemester Embedded Systems",
            "Exjobb inom maskininlärning",
            "Examensarbete 30 hp - Datorseende",
            "Sommarjobb 2027 - Utvecklare",
            "Praktik i softwareudvikling",
            "Studentermedhjælper til dataanalyse",
            "Harjoittelija, ohjelmistokehitys",
            "Kesätyö 2027: ohjelmistokehittäjä",
            "Staż w dziale IT",
            "Praktyki letnie - programista",
            "Stáž - vývojář softwaru",
            "Stagiu de practică - Inginer software",
            "Estagiário de Engenharia de Dados",
            "Pasantía en Ciencia de Datos",
            "Tirocinante sviluppo software",
            "Staj - Yazılım Mühendisi",
            "Gyakornok - szoftverfejlesztő",
            "Стажер-разработчик",
            "Spring Week 2027 - Technology",
            "Year in Industry - Software Engineering",
        ):
            self.assertNotIn("role", read(title, space="internship"), title)
        for text in (
            "Wir suchen eine Praktikantin oder einen Praktikanten im Pflichtpraktikum.",
            "Jako stażysta dołączysz do zespołu backendowego na trzy miesiące.",
            "Harjoittelijana pääset mukaan tuotekehitystiimiin kesän ajaksi.",
        ):
            self.assertNotIn("role", read("Software Developer", text, space="internship"), text)

    def test_the_text_can_say_it_when_the_title_does_not(self) -> None:
        said = (
            "This is a 12-week internship. Interns are paired with a mentor and ship a project "
            "to production, with the support of the whole engineering team around them."
        )
        self.assertNotIn(
            "role", read("Software Development Engineer – 2026", said, space="internship")
        )
        silent = (
            "CDI. Vous rejoignez l'équipe Data et concevez les modèles de recommandation du "
            "site, de la collecte des données jusqu'à leur mise en production, en autonomie."
        )
        got = read("Ingénieur Machine Learning IA", silent, space="internship")
        self.assertEqual(got.get("role"), "unmarked")
        # Même court, un texte qui le dit suffit.
        self.assertNotIn("role", read("Data Scientist", "Internship.", space="internship"))
        self.assertNotIn(
            "role",
            read("Data Scientist", "Ce stage de 6 mois est conventionné.", space="internship"),
        )

    def test_words_a_salaried_posting_also_uses_do_not_make_it_an_internship(self) -> None:
        # « stage » (étape), « PhD » (souhaité), « students » (les clients), « summer »…
        noise = (
            "We are an early-stage startup. A PhD is a plus. Our users are students and summer "
            "is our peak season. You own every stage of the pipeline, in close Zusammenarbeit "
            "with the placement team, and join our fellowship of engineers."
        )
        got = read("Machine Learning Engineer", noise, space="internship")
        self.assertEqual(got.get("role"), "unmarked")

    def test_a_senior_title_is_never_an_internship_whatever_the_text_says(self) -> None:
        text = "You will mentor our interns and lead the Sim2Real roadmap. " * 5
        for title in (
            "Senior Machine Learning Engineer - Sim2Real & Machine Modeling",
            "Sr. Data Engineer",
            "Staff Software Engineer",
            "Lead Data Scientist",
            "Principal Researcher",
            "Head of Machine Learning",
            "Ingénieur logiciel confirmé (H/F)",
        ):
            self.assertEqual(read(title, text, space="internship").get("role"), "senior", title)
        self.assertNotIn("role", read("Senior Leadership Internship Programme", space="internship"))
        self.assertEqual(
            read("Technical Leadership Associate", space="internship").get("role"), "unmarked"
        )

    def test_a_senior_word_does_not_outweigh_a_posting_that_says_internship(self) -> None:
        # « Mentor our interns » ne fait pas un stage ; « this is an internship » si.
        for title, text in (
            (
                "Assistant(e) Directeur Marketing H/F",
                "Stage de 6 mois. Convention de stage obligatoire.",
            ),
            ("Assistant to the Head of Sales", "This is a 6-month internship based in London."),
        ):
            self.assertNotIn("role", read(title, text, space="internship"), title)
        # Sans texte, l'assistant d'un directeur n'est pas un poste confirmé : à vérifier.
        for title in ("Assistant(e) Directeur Marketing H/F", "Assistant to the Head of Sales"):
            self.assertEqual(read(title, space="internship").get("role"), "unmarked", title)

    def test_compound_and_student_words_are_internships_too(self) -> None:
        for title in (
            "Meewerkstage Marketing",
            "Onderzoeksstage Data Science",
            "Masterand (m/w/d) Machine Learning",
            "Beca de formación en Ingeniería de Datos",
            "Undergraduate Research Assistant",
            "Teaching Assistant - Algorithms",
        ):
            self.assertNotIn("role", read(title, space="internship"), title)
        text = "Wir bieten eine Masterarbeit im Bereich Reinforcement Learning an."
        self.assertNotIn("role", read("Software Developer", text, space="internship"))

    def test_other_spaces_and_private_offers_are_left_alone(self) -> None:
        for extra in ({"space": "job"}, {"space": "program"}, {}):
            self.assertNotIn("role", read("Senior Data Scientist", **extra), extra)
        # Ajoutée à la main : c'est le compte qui l'a rangée en stage, pas une recherche. Ni le
        # type de contrat ni la durée ne sont lus, à la notation comme au recalcul.
        mine = read(
            "Data Scientist - 6 mois",
            location="Paris, France",
            space="internship",
            added_by="a11ce000-0000-4000-8000-0000000a11ce",
        )
        self.assertNotIn("role", mine)
        self.assertNotIn("level", mine)


class LevelCueGuardTests(unittest.TestCase):
    """Phrases qui ressemblaient à une exigence de niveau et n'en sont pas (relecture du 13/10)."""

    def test_sentences_that_only_look_like_a_level(self) -> None:
        for text in (
            "In the last year, we grew our team from 20 to 60 engineers.",
            "Vous êtes en charge de la gestion de Master Data et de sa qualité.",
            "Vous êtes en mesure de travailler avec des équipes de niveau international.",
            "Actuellement en forte croissance, nous recrutons un Master Data Manager.",
        ):
            self.assertNotIn("level", read("Software Engineer Intern", text), text)

    def test_a_range_or_an_experience_is_not_a_six_month_internship(self) -> None:
        paris = "Paris, Île-de-France, France"
        for title, text in (
            ("Stage entre 4 et 6 mois - Data Engineer", None),
            ("Stage Data", "Une première expérience de 6 mois minimum est demandée."),
            ("Stage Data", "At least 6 months of experience with Python is expected."),
        ):
            got = read(title, text, location=paris, space="internship")
            self.assertNotIn("level", got, (title, text))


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
            got = read(title)
            # Quelques mots d'un titre ne prouvent pas la langue de travail : à vérifier.
            self.assertEqual((got.get("lang"), got.get("lang_sure")), (lang, False), title)

    def test_a_gender_marker_alone_is_only_a_hint(self) -> None:
        # « (m/w/d) » figure aussi sur des annonces rédigées en anglais.
        got = read("Software Engineer Intern (m/w/d)", location="Berlin, Germany")
        self.assertEqual((got.get("lang"), got.get("lang_sure")), ("de", False))

    def test_script_and_full_text_are_sure(self) -> None:
        self.assertIs(read("Python量化开发实习", location="Shenzhen, China")["lang_sure"], True)
        text = (
            "Wir suchen eine Werkstudentin oder einen Werkstudenten für unser Team. Du arbeitest "
            "mit Python und unterstützt die Entwicklung der Plattform. Deine Aufgaben sind "
            "vielfältig und du bist Teil eines agilen Teams, das sich auf dich freut."
        )
        got = read("Software Engineer Intern", text)
        self.assertEqual((got["lang"], got["lang_sure"]), ("de", True))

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
            # Un « no » ou un « not » ailleurs dans la phrase n'est pas un refus.
            "No problem if you need a visa: we sponsor work permits.",
            "We provide visa sponsorship for candidates who are not EU citizens.",
            "If you do not have work authorization yet, we will sponsor your visa.",
            # « Pas pour tous les postes » n'est pas un refus.
            "We do sponsor visas! However, we aren't able to successfully sponsor visas for "
            "every role and every candidate.",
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
            # Relevés dans le catalogue du 12/10 :
            "Authorized to work in the United States without requiring employer-sponsored "
            "visa sponsorship.",
            "This position is not eligible for Visa sponsorship",
            "H-1B Visa Sponsorship Not Available, W2 only.",
            "Sponsorship for US Employment Authorization is not available now or in the future.",
            "Although we're unable to provide visa sponsorship at this time, we welcome you.",
            "The company does not provide work permit sponsorship for this role.",
            "Eligible to work in Ireland without the need for current or future visa sponsorship",
            "PLEASE ONLY APPLY IF YOU DO NOT NEED SPONSORSHIP TO WORK IN CANADA NOW OR LATER.",
            "We do not sponsor applicants for employment visa status.",
            "Individuals applying for this position will not be eligible for immigration "
            "sponsorship.",
            "You must have the right to work in the UK.",
            "Employment eligibility to work with American Express in the United States is "
            "required as the company will not pursue visa sponsorship for these positions.",
            "Guardian Life is not currently or in the foreseeable future sponsoring "
            "employment-based visas (e.g., such as an H-1B).",
            "**Sponsorship:** Not available",
            "We do not offer any type of employment-based immigration sponsorship for this "
            "program.",
            "This role is not eligible for Mastercard’s work authorization sponsorship.",
            "WE ARE UNABLE TO CONSIDER CANDIDATES WHO REQUIRE SPONSORSHIP**",
            "Please note that immigration sponsorship is not offered for this specific opening.",
            "Applicants for this position must not now, nor at any point in the future, require "
            "sponsorship for employment.",
            "Nutanix will not provide a visa or work permit sponsorship for this position.",
            "Immigration-related employment benefits, for example visa sponsorship, are not "
            "available for this position",
            "without the need for current or future employer-sponsored work authorization.",
            "Any candidate requiring sponsorship, now or in the future, will not be considered.",
            "No immigration support/sponsorship offered for this role.",
            # Une balise en ligne ne coupe pas la phrase en deux.
            "Barclays will <strong>not</strong> offer or consider offering sponsorship for "
            "work visas.",
        ):
            self.assertEqual(read("Software Engineer Intern", text).get("sponsor"), "refused", text)

    def test_other_meanings_of_the_words(self) -> None:
        for text in (
            "We're redefining employer-sponsored healthcare through innovative solutions.",
            "Provide technical advice and support to Visa's client institutions and processors.",
            "You must be able to access data under U.S. export laws without sponsorship for an "
            "export license.",
            "<p>Our events are sponsored by partners</p><p>We do not compromise on quality</p>",
            # Ni refus ni offre : des avantages, ou une promesse que personne ne fait.
            "The role is non-exempt and is not eligible for company-sponsored benefits.",
            "Sponsorship for future full-time roles is not guaranteed.",
            # Une question du formulaire n'est pas une phrase de l'employeur.
            "Will you now or in the future require sponsorship for employment visa status?",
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

    def test_an_extracted_offer_whose_own_quote_refuses_is_not_trusted(self) -> None:
        # Relevé en base : l'extraction dit « sponsoring proposé » et cite… un refus.
        sentence = "Barclays will not offer or consider offering sponsorship for work visas."
        got = read(
            "Technology Developer Summer Internship",
            sentence,
            requirements={
                "work_authorization": {"value": "sponsorship_available", "quote": sentence}
            },
        )
        self.assertEqual(got["sponsor"], "refused")

    def test_a_stored_authorization_to_obtain_is_not_a_refusal(self) -> None:
        quote = "Must obtain work authorization in country of employment at the time of hire."
        got = read(
            "Software Engineering Intern",
            quote,
            requirements={
                "work_authorization": {"value": "required_no_sponsorship", "quote": quote}
            },
        )
        self.assertNotIn("sponsor", got)

    def test_a_stored_explicit_refusal_stays_refused(self) -> None:
        quote = "We are unable to sponsor visas for this position."
        got = read(
            "Software Engineering Intern",
            quote,
            requirements={
                "work_authorization": {"value": "required_no_sponsorship", "quote": quote}
            },
        )
        self.assertEqual(got["sponsor"], "refused")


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

    def test_a_negative_sentence_names_no_country(self) -> None:
        got = read(
            "Software Engineer Intern",
            "You do not need to be a US citizen to apply. We hire everywhere.",
            location="Remote",
        )
        self.assertNotIn("countries", got)

    def test_version_is_stamped_and_empty_facts_are_left_out(self) -> None:
        got = read("NVIDIA 2027", location="Hybrid")
        self.assertEqual(got, {"v": signals.VERSION})


class NoTextTests(unittest.TestCase):
    """Une annonce sans texte : rien n'a pu être lu au-delà du titre. Le fait est noté, pour
    que le classement le dise (`feasibility._level`)."""

    def offer(self, **over) -> dict:
        return {
            "title": "Stage Data Scientist",
            "location": "Paris, Île-de-France, France",
            "space": "internship",
            "description": None,
            **over,
        }

    def test_an_offer_without_its_text_says_so(self) -> None:
        self.assertIs(signals.read(self.offer())["no_text"], True)
        self.assertIs(signals.read(self.offer(description="  "))["no_text"], True)
        self.assertIs(signals.read(self.offer(description="<p> </p>"))["no_text"], True)
        self.assertIs(signals.read(self.offer(space="job"))["no_text"], True)

    def test_any_text_is_a_text(self) -> None:
        self.assertNotIn("no_text", signals.read(self.offer(description="Mission : modèles.")))

    def test_a_title_that_names_the_bachelor_says_the_level_is_open(self) -> None:
        for title in (
            "Bachelor Thesis Intern",
            "Undergraduate Research Intern",
            "Stage Bac+3 développement",
            "Software Engineer Intern (Bachelor/Master)",
        ):
            got = signals.read(self.offer(title=title))
            self.assertIs(got.get("level_open"), True, title)
            self.assertNotIn("level", got, title)
        # Un titre muet, ou qui demande plus : rien d'ouvert à noter.
        self.assertNotIn("level_open", signals.read(self.offer()))
        self.assertNotIn("level_open", signals.read(self.offer(title="PhD Intern")))

    def test_what_has_no_text_by_nature_is_left_alone(self) -> None:
        # Un programme, un hackathon : pas d'annonce à lire. Une offre ajoutée à la main :
        # c'est le compte qui la connaît.
        self.assertNotIn("no_text", signals.read(self.offer(space="program")))
        self.assertNotIn("no_text", signals.read(self.offer(added_by="someone")))


if __name__ == "__main__":
    unittest.main()
