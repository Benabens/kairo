"""« Que ça remplisse tout » (décision du 09/10, premier vrai essai) — sur le VRAI formulaire
de l'essai : relevé de la page et schéma public de l'annonce wehrtyou/8257369, listes
d'éducation du board, tels que relevés le 09/10. Le profil est fictif ; rien n'est codé pour
une personne, une école ou un employeur : tout vient du profil, du formulaire, ou d'un choix
du modèle vérifié par le code — et tout ce qui n'est pas un fait porte sa RAISON et ses
alternatives (`advice`), pour le panneau."""

from __future__ import annotations

import copy
import json
import unittest
from pathlib import Path

from apply import copilot
from apply import profile as prof
from apply.planner import Planner
from tests.test_apply_pinterest import PROFILE as BASE

FIX = Path(__file__).parent / "fixtures"
SURVEY = json.loads((FIX / "copilot" / "wehrtyou_8257369_survey.json").read_text(encoding="utf-8"))
SCHEMA = json.loads((FIX / "greenhouse_wehrtyou_8257369.json").read_text(encoding="utf-8"))
LISTS = json.loads((FIX / "copilot" / "wehrtyou_education.json").read_text(encoding="utf-8"))
URL = "https://boards.greenhouse.io/embed/job_app?for=wehrtyou&token=8257369"

GPA, SCALE, WRITE_IN = "question_69651287", "question_69651288", "question_69651289"
HIGH_SCHOOL, VISA, ONE_ROLE = "question_69651291", "question_69651302", "question_69651303"
FULL_TIME, WHERE_SCHOOL, EMPLOYER = "question_69651290", "question_69651292", "question_69651293"
DEADLINES, WHEN_HEARD, HOW_HEARD = "question_69651295", "question_69651297", "question_69651298"
OFFICE, SECOND_OFFICE = "question_69651300", "question_69651301"


class Model:
    """Faux modèle : répond aux questions qu'on lui pose d'après leur libellé (début), garde
    ce qu'il a reçu. `answers` : début du libellé → (option, raison, alternatives)."""

    def __init__(
        self,
        answers: dict[str, tuple] | None = None,
        *,
        raw: str | None = None,
        fails: bool = False,
    ) -> None:
        self.answers, self.raw, self.fails = answers or {}, raw, fails
        self.prompts: list[str] = []
        self.asked: list[list[dict]] = []

    def complete(self, system: str, user: str, _max: int = 0, schema=None) -> str:
        self.prompts.append(system + "\n" + user)
        if self.fails:
            raise RuntimeError("modèle indisponible")
        if self.raw is not None:
            return self.raw
        asked = json.loads(user.split("QUESTIONS\n", 1)[1])
        self.asked.append(asked)
        rows = []
        for q in asked:
            hit = next(
                (a for start, a in self.answers.items() if q["question"].startswith(start)), None
            )
            if hit is not None:
                option, why, alternatives = hit
                rows.append(
                    {
                        "key": q["key"],
                        "option": option,
                        "why": why,
                        "alternatives": list(alternatives),
                    }
                )
        return json.dumps({"answers": rows}, ensure_ascii=False)


CANDIDATE = {
    "How did you hear": (
        "HRT Job Board",
        "L'offre vient du site carrières de l'entreprise.",
        ["University Job Board", "Not in the list", "Other", "Referral"],
    ),
    "When did you first hear": (
        "University Program",
        "Tu es en bachelor : c'est le plus plausible.",
        ["High School"],
    ),
    "Please select your top preferred": (
        "London",
        "L'offre est à Londres et à New York ; ton école est en Europe.",
        ["New York"],
    ),
    "If you equally prefer": (None, "Rien ne dit que tu hésites entre deux bureaux.", []),
    "Do you have any upcoming offer deadlines": (
        None,
        "Aucune option ne dit « non » : la question ne s'applique pas sans offre en cours.",
        [],
    ),
    "Based on your expected graduation date": (
        "August 2028",
        "Tu finis tes études en 2028.",
        ["February 2029"],
    ),
    "Where did you attend high school": ("Europe", "Ton lycée est en France.", []),
    "Please list your current or most recent employer": (
        "Other - Research",
        "Ton emploi actuel est à l'université.",
        ["Other - No Former Employment"],
    ),
    "Discipline": (
        "Computer Science and Electrical Engineering",
        "La plus proche de « Communication Systems ».",
        ["Computer Engineering", "Computer Science"],
    ),
}


def profile(**education) -> dict:
    """Le profil fictif des tests, avec ce qu'il faut pour ce formulaire (poste à Londres et
    à New York : les deux pays sont dans la table du droit au travail)."""
    p = copy.deepcopy(BASE)
    p["education"] |= {"school_aliases": ["Ecole Polytechnique Fédérale de Lausanne"], **education}
    p["work_authorization"]["GB"] = {"authorized": "no", "sponsorship_required": "yes"}
    return p


def fill(p: dict | None = None, *, lists=LISTS, llm=None, previous=None, survey=SURVEY) -> dict:
    dossier = copilot.resolve(
        Planner(p or profile(), {}, llm=llm),
        survey=survey,
        schema=SCHEMA,
        token="wehrtyou",
        job_id="8257369",
        previous=previous,
        url=URL,
        education=lists,
    )
    return {f["key"]: f for f in dossier["fields"]}


class EducationBlockTests(unittest.TestCase):
    """Le bloc « Education » de Greenhouse (école, diplôme, discipline, dates) n'est pas dans
    l'API : il vient de la page. Il se remplit depuis le profil, sans modèle."""

    def test_school_degree_and_years_come_straight_from_the_profile(self) -> None:
        f = fill()
        school = f["page:school--0"]
        self.assertEqual(
            (school["value"], school["source"], school["confidence"], school["flag"]),
            ("EPFL", "profile:education.school", "high", None),
        )
        # L'école s'écrit dans une liste à recherche : ses autres noms officiels l'accompagnent.
        self.assertEqual(
            school["hints"], {"variants": ["Ecole Polytechnique Fédérale de Lausanne"]}
        )
        degree = f["page:degree--0"]
        self.assertEqual(
            (degree["value"], degree["source"], degree["confidence"]),
            ("Bachelor's Degree", "profile:education.degree", "high"),
        )
        self.assertEqual(degree["options"], LISTS["degrees"])
        self.assertEqual(
            (f["page:start-year--0"]["value"], f["page:end-year--0"]["value"]), ("2024", "2028")
        )
        self.assertEqual(f["page:end-year--0"]["source"], "profile:education.graduation_year")
        for key in ("page:school--0", "page:degree--0", "page:start-year--0", "page:end-year--0"):
            self.assertNotIn("advice", f[key], key)

    def test_a_degree_above_the_profile_is_never_written(self) -> None:
        for mine, option in (
            ("Bachelor of Science", "Bachelor's Degree"),
            ("MSc in Data Science", "Master's Degree"),
            ("PhD", "Doctor of Philosophy (Ph.D.)"),
        ):
            with self.subTest(mine=mine):
                self.assertEqual(fill(profile(degree=mine))["page:degree--0"]["value"], option)
        # Diplôme que le code ne sait pas situer : rien n'est supposé.
        unknown = fill(profile(degree="Diplôme d'État"))["page:degree--0"]
        self.assertIn(unknown["value"], ("", None))
        self.assertEqual(unknown["kind"], "unknown")

    def test_two_names_for_the_same_level_are_not_a_dilemma(self) -> None:
        # Constaté sur un vrai board (banc du 09/10) : « Bachelors » ET « Bachelor's Degree ».
        def degree(options: list[str]) -> dict:
            return fill(lists={**LISTS, "degrees": options})["page:degree--0"]

        both = [
            "Associates",
            "Bachelors",
            "Bachelor's Degree",
            "Masters",
            "Master's Degree",
            "Accelerated Master's",
        ]
        self.assertEqual(
            (degree(both)["value"], degree(both)["confidence"]), ("Bachelor's Degree", "high")
        )
        self.assertEqual(degree(["Bachelors", "Bachelor of Arts", "Masters"])["value"], "Bachelors")
        # Jamais le nom générique d'un AUTRE niveau, quel que soit l'ordre de la liste.
        self.assertEqual(degree(["Masters", "Doctorate", "Bachelors"])["value"], "Bachelors")
        # Deux diplômes PRÉCIS du même niveau, aucun n'est celui du profil : pas de pari.
        precise = degree(["Bachelor of Arts", "Bachelor of Engineering", "Master of Science"])
        self.assertIn(precise["value"], ("", None))
        self.assertIn("Bachelor of Science", precise["advice"]["why"])
        # Le diplôme du profil, mot pour mot dans la liste : lui.
        self.assertEqual(
            degree(["Bachelor of Arts", "Bachelor of Science"])["value"], "Bachelor of Science"
        )

    def test_the_code_takes_the_exact_discipline_or_an_alias_never_a_neighbour(self) -> None:
        # « Communication Systems » n'est pas dans la liste de ce board : sans alias ni
        # modèle, à la personne.
        alone = fill()["page:discipline--0"]
        self.assertIn(alone["value"], ("", None))
        self.assertEqual(alone["options"], LISTS["disciplines"])
        self.assertIn("Communication Systems", alone["advice"]["why"])
        # Un alias déclaré dans le profil est une option de la liste : c'est elle, sûre.
        aliased = fill(profile(field_aliases=["Computer Science and Electrical Engineering"]))[
            "page:discipline--0"
        ]
        self.assertEqual(
            (aliased["value"], aliased["confidence"]),
            ("Computer Science and Electrical Engineering", "high"),
        )
        # La discipline du profil est dans la liste : pas besoin d'alias.
        exact = fill(profile(field="Mathematics"))["page:discipline--0"]
        self.assertEqual(
            (exact["value"], exact["source"]), ("Mathematics", "profile:education.field")
        )

    def test_months_come_from_the_profile_or_are_a_stated_assumption(self) -> None:
        known = fill(profile(start_month=10, graduation_month="July"))
        self.assertEqual(
            (known["page:start-month--0"]["value"], known["page:start-month--0"]["confidence"]),
            ("October", "high"),
        )
        self.assertEqual(
            (known["page:end-month--0"]["value"], known["page:end-month--0"]["confidence"]),
            ("July", "high"),
        )
        self.assertNotIn("advice", known["page:start-month--0"])
        # Le profil ne dit pas le mois : une hypothèse, dite comme telle, avec ses voisines.
        guess = fill()
        start, end = guess["page:start-month--0"], guess["page:end-month--0"]
        self.assertEqual(
            (start["value"], start["confidence"], start["flag"]),
            ("September", "medium", "a_valider"),
        )
        self.assertEqual(
            (end["value"], end["confidence"], end["flag"]), ("June", "medium", "a_valider")
        )
        self.assertIn("profil", start["advice"]["why"])
        self.assertEqual([c["value"] for c in start["advice"]["choices"]], ["August", "October"])
        self.assertEqual([c["value"] for c in end["advice"]["choices"]], ["May", "July"])

    def test_without_the_board_lists_the_page_driver_gets_the_value_and_its_variants(self) -> None:
        f = fill(lists=None)
        degree = f["page:degree--0"]
        self.assertEqual(degree["value"], "Bachelor's Degree")
        self.assertIn("Bachelor of Science", degree["hints"]["variants"])
        discipline = f["page:discipline--0"]
        # La liste n'est pas connue : la valeur du profil est essayée, « à vérifier ».
        self.assertEqual(
            (discipline["value"], discipline["confidence"]), ("Communication Systems", "medium")
        )
        self.assertIn("advice", discipline)

    def test_an_empty_profile_fact_leaves_the_field_to_the_person_and_says_why(self) -> None:
        bare = profile()
        bare["education"] = {"degree": "Bachelor of Science"}
        f = fill(bare)
        for key in ("page:school--0", "page:start-year--0", "page:end-year--0"):
            self.assertIn(f[key]["value"], ("", None), key)
            self.assertIn("profil", f[key]["advice"]["why"], key)

    def test_what_the_person_wrote_in_the_block_is_never_replaced(self) -> None:
        first = copilot.resolve(
            Planner(profile(), {}, llm=None),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )
        for f in first["fields"]:
            if f["key"] == "page:end-month--0":
                f.update(value="August", edited=True)
            if f["key"] == "page:degree--0":
                f.update(value="Other", edited=True)
        again = fill(previous=first)
        self.assertEqual(
            (again["page:end-month--0"]["value"], again["page:end-month--0"]["edited"]),
            ("August", True),
        )
        self.assertEqual(again["page:degree--0"]["value"], "Other")
        self.assertNotIn("advice", again["page:end-month--0"])

    def test_only_the_first_education_entry_is_filled(self) -> None:
        second = copy.deepcopy(SURVEY)
        second["questions"].append(
            {**next(q for q in SURVEY["questions"] if q["key"] == "school--0"), "key": "school--1"}
        )
        self.assertIn(fill(survey=second)["page:school--1"]["value"], ("", None))


class WorkAuthorizationTests(unittest.TestCase):
    def test_a_post_in_two_countries_with_the_same_answer_in_the_profile_is_answered(self) -> None:
        # Londres et New York : la table du profil dit « sponsoring requis » pour les deux.
        visa = fill()[VISA]
        self.assertEqual(
            (visa["value"], visa["kind"], visa["source"], visa["answered"]),
            ("Yes", "sensitive", "profile:(local)", True),
        )

    def test_two_countries_with_two_answers_or_one_missing_stay_with_the_person(self) -> None:
        mixed = profile()
        mixed["work_authorization"]["GB"] = {"authorized": "yes", "sponsorship_required": "no"}
        self.assertEqual(fill(mixed)[VISA]["value"], "")
        missing = profile()
        del missing["work_authorization"]["GB"]
        self.assertEqual(fill(missing)[VISA]["value"], "")

    def test_never_from_a_model(self) -> None:
        class Loud:
            prompts: list[str] = []

            def complete(self, system: str, user: str, _max: int = 0, schema=None) -> str:
                Loud.prompts.append(system + user)
                return json.dumps(
                    {"answers": [{"key": VISA, "option": "No", "why": "x", "alternatives": []}]}
                )

        missing = profile()
        del missing["work_authorization"]["GB"]
        self.assertEqual(fill(missing, llm=Loud())[VISA]["value"], "")
        self.assertNotIn("visa sponsorship", " ".join(Loud.prompts))


class HighSchoolTests(unittest.TestCase):
    def test_a_question_asking_for_the_school_never_gets_a_year(self) -> None:
        # Constaté le 09/10 : l'année du bac écrite, « sûre », dans « write in your high school ».
        f = fill(profile(high_school_year=2024))[HIGH_SCHOOL]
        self.assertNotEqual(f["value"], "2024")
        self.assertIn(f["value"], ("", None))
        self.assertIn("profil", f["advice"]["why"])
        named = fill(profile(high_school="Lycée Kléber, Strasbourg", high_school_year=2024))[
            HIGH_SCHOOL
        ]
        self.assertEqual(
            (named["value"], named["source"], named["confidence"]),
            ("Lycée Kléber, Strasbourg", "profile:education.high_school", "high"),
        )

    def test_a_question_asking_for_the_year_still_gets_it(self) -> None:
        from apply.greenhouse import Question

        planner = Planner(profile(high_school="Lycée Kléber", high_school_year=2024), {}, llm=None)
        year = planner.field_for(
            Question(
                label="What year did you graduate high school?",
                name="q",
                type="input_text",
                required=True,
                options=[],
                description="",
            ),
            {},
        )
        self.assertEqual(
            (year["value"], year["source"]), ("2024", "profile:education.high_school_year")
        )


class GradeTests(unittest.TestCase):
    def test_no_grade_in_the_profile_the_person_is_told_and_nothing_is_written(self) -> None:
        f = fill()
        for key in (GPA, SCALE):
            self.assertIn(f[key]["value"], ("", None), key)
            self.assertEqual(f[key]["kind"], "unknown")
            self.assertIn("moyenne", f[key]["advice"]["why"])
        self.assertIn(f[WRITE_IN]["value"], ("", None))

    def test_a_grade_is_converted_to_the_closest_offered_scale_and_says_how(self) -> None:
        f = fill(profile(gpa="5.4", gpa_scale=6))
        gpa, scale, raw = f[GPA], f[SCALE], f[WRITE_IN]
        # 5.4 sur 6 → 4.5 sur 5 (« 4.26 - 4.50 ») ; l'autre échelle : 3.6 sur 4 (« 3.51 - 3.75 »).
        self.assertEqual(
            (gpa["value"], gpa["kind"], gpa["source"], gpa["confidence"], gpa["flag"]),
            ("4.26 - 4.50", "choice", "profile:education.gpa", "medium", "a_valider"),
        )
        self.assertEqual(
            (scale["value"], scale["confidence"], scale["flag"]),
            ("0.0 - 5.0", "medium", "a_valider"),
        )
        why = gpa["advice"]["why"]
        for part in ("5.4 / 6", "4.5", "0.0 - 5.0"):
            self.assertIn(part, why)
        self.assertEqual(
            gpa["advice"]["choices"],
            [
                {
                    "label": "Convertir sur 0.0 - 4.0 : 3.6, tranche « 3.51 - 3.75 »",
                    "value": "3.51 - 3.75",
                    "also": {SCALE: "0.0 - 4.0"},
                }
            ],
        )
        # Le champ libre « sans conversion » reçoit la moyenne telle que la personne l'écrit.
        self.assertEqual(
            (raw["value"], raw["source"], raw["confidence"]),
            ("5.4 / 6", "profile:education.gpa", "medium"),
        )
        self.assertIn("sans conversion", raw["advice"]["why"])

    def test_a_grade_written_with_its_scale_in_one_string_works_the_same(self) -> None:
        self.assertEqual(fill(profile(gpa="16/20"))[GPA]["value"], "3.76 - 4.0")
        self.assertEqual(fill(profile(gpa="16/20"))[SCALE]["value"], "0.0 - 5.0")

    def test_a_grade_on_an_offered_scale_is_placed_without_conversion(self) -> None:
        f = fill(profile(gpa="3.7", gpa_scale="4"))
        self.assertEqual((f[GPA]["value"], f[SCALE]["value"]), ("3.51 - 3.75", "0.0 - 4.0"))
        self.assertNotIn("converti", f[GPA]["advice"]["why"])
        self.assertEqual(f[GPA]["confidence"], "medium")  # toujours « à vérifier »

    def test_a_grade_without_its_scale_is_only_copied_and_the_person_is_told(self) -> None:
        f = fill(profile(gpa="5.4"))
        self.assertIn(f[GPA]["value"], ("", None))
        self.assertIn("échelle", f[GPA]["advice"]["why"])
        self.assertEqual(f[WRITE_IN]["value"], "5.4")

    def test_what_the_person_chose_herself_is_kept_and_the_other_field_is_not_forced(self) -> None:
        first = copilot.resolve(
            Planner(profile(gpa="5.4", gpa_scale=6), {}, llm=None),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )
        for f in first["fields"]:
            if f["key"] == GPA:
                f.update(value="3.51 - 3.75", edited=True)
            if f["key"] == SCALE:
                f.update(value="0.0 - 4.0", edited=True)
        again = fill(profile(gpa="5.4", gpa_scale=6), previous=first)
        self.assertEqual((again[GPA]["value"], again[SCALE]["value"]), ("3.51 - 3.75", "0.0 - 4.0"))
        self.assertNotIn("advice", again[GPA])


class GradePairTests(unittest.TestCase):
    """La tranche et son échelle vont ensemble : ce que la personne a choisi d'un côté tient
    l'autre, au lieu de le contredire."""

    def again(self, key: str, value: str) -> dict:
        p = profile(gpa="5.4", gpa_scale=6)
        first = copilot.resolve(
            Planner(p, {}, llm=None),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )
        for f in first["fields"]:
            if f["key"] == key:
                f.update(value=value, edited=True)
        return fill(p, previous=first)

    def test_her_bracket_brings_its_scale(self) -> None:
        f = self.again(GPA, "3.51 - 3.75")
        self.assertEqual((f[GPA]["value"], f[GPA]["edited"]), ("3.51 - 3.75", True))
        self.assertEqual((f[SCALE]["value"], f[SCALE]["flag"]), ("0.0 - 4.0", "a_valider"))

    def test_her_scale_brings_its_bracket(self) -> None:
        f = self.again(SCALE, "0.0 - 4.0")
        self.assertEqual((f[SCALE]["value"], f[SCALE]["edited"]), ("0.0 - 4.0", True))
        self.assertEqual(f[GPA]["value"], "3.51 - 3.75")
        self.assertNotIn("choices", f[GPA]["advice"])  # plus qu'une proposition sur cette échelle

    def test_a_choice_of_hers_outside_my_conversions_leaves_the_other_to_her(self) -> None:
        f = self.again(GPA, "First-Class Honours (UK)")
        self.assertEqual(f[GPA]["value"], "First-Class Honours (UK)")
        self.assertIn(f[SCALE]["value"], ("", None))
        self.assertTrue(f[SCALE]["advice"]["why"])


class ConsentShapedTests(unittest.TestCase):
    def test_a_single_option_acknowledgement_is_a_consent_box_never_answered_by_default(
        self,
    ) -> None:
        # « Reminder that you can only apply for one role » · une seule option : un accusé de
        # lecture. Aucun des dix types : posée à la personne, même avec toutes ses règles.
        from apply import attestation as att

        rules = {"choices": dict.fromkeys(att.TYPES, "check"), "wordings": {}}
        dossier = copilot.resolve(
            Planner(profile(), {}, llm=None),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
            attestation=rules,
        )
        f = {x["key"]: x for x in dossier["fields"]}[ONE_ROLE]
        self.assertEqual(f["kind"], "attestation")
        self.assertIn(f["value"], ("", None, []))
        self.assertEqual(f["attestation"], {"types": [], "ask": "unknown"})


class JudgmentTests(unittest.TestCase):
    """Les listes que ni le profil ni une règle ne tranchent : le modèle en choisit UNE option,
    le code vérifie qu'elle est dans la liste, et le champ est « à vérifier » avec sa raison et
    ses alternatives. Jamais sur un sensible, une attestation, un diplôme, une moyenne."""

    def test_each_remaining_list_gets_one_option_of_its_own_list_with_reason_and_alternatives(
        self,
    ) -> None:
        model = Model(CANDIDATE)
        f = fill(profile(high_school_country="France"), llm=model)
        how = f[HOW_HEARD]
        self.assertEqual(
            (how["value"], how["kind"], how["source"], how["confidence"], how["flag"]),
            ("HRT Job Board", "choice", "llm:choice", "medium", "a_valider"),
        )
        self.assertEqual(how["advice"]["why"], "L'offre vient du site carrières de l'entreprise.")
        # Les alternatives : des options de la liste, deux au plus, jamais la réponse elle-même.
        self.assertEqual(
            how["advice"]["choices"],
            [
                {"label": "University Job Board", "value": "University Job Board"},
                {"label": "Other", "value": "Other"},
            ],
        )
        self.assertEqual(f[OFFICE]["value"], "London")
        self.assertEqual([c["value"] for c in f[OFFICE]["advice"]["choices"]], ["New York"])
        self.assertEqual(f[FULL_TIME]["value"], "August 2028")
        self.assertEqual(f[WHERE_SCHOOL]["value"], "Europe")
        self.assertEqual(f[EMPLOYER]["value"], "Other - Research")
        self.assertEqual(f[WHEN_HEARD]["value"], "University Program")
        self.assertEqual(
            f["page:discipline--0"]["value"], "Computer Science and Electrical Engineering"
        )
        self.assertEqual(f["page:discipline--0"]["confidence"], "medium")
        self.assertEqual(len(model.prompts), 1)  # un seul appel pour tout le formulaire

    def test_an_answer_outside_the_list_is_thrown_away(self) -> None:
        f = fill(
            llm=Model(
                {
                    "How did you hear": ("LinkedIn", "x", []),
                    "Please select your top preferred": ("london", "x", []),
                }
            )
        )
        for key in (HOW_HEARD, OFFICE):
            self.assertIn(f[key]["value"], ("", None), key)
            self.assertEqual(f[key]["kind"], "unknown")

    def test_the_model_may_decline_and_the_person_reads_why(self) -> None:
        model = Model(CANDIDATE)
        f = fill(llm=model)
        second = f[SECOND_OFFICE]
        self.assertIn(second["value"], ("", None))
        self.assertEqual((second["source"], second["flag"]), ("llm:none", "optionnel"))
        self.assertIn("hésites", second["advice"]["why"])
        self.assertNotIn("choices", second["advice"])
        # « Offer deadlines » : une offre concurrente est un fait qui engage — jamais posée.
        self.assertNotIn(f[DEADLINES]["label"], {q["question"] for q in model.asked[0]})
        self.assertEqual((f[DEADLINES]["value"], f[DEADLINES]["source"]), ("", "(aucune source)"))

    def test_what_the_model_never_reads_and_never_answers(self) -> None:
        loud = Model({"": ("Yes", "x", [])})  # répond « Yes » à tout ce qu'on lui pose
        p = profile(gpa="5.4", gpa_scale=6)
        del p["work_authorization"]["GB"]  # le sponsoring reste sans réponse : pas pour le modèle
        f = fill(p, llm=loud)
        prompt = loud.prompts[0]
        asked = {q["question"] for q in loud.asked[0]}
        by_label = {x["label"]: x for x in f.values()}
        for label, x in by_label.items():
            if x["kind"] in ("sensitive", "attestation") or x["key"] in (
                GPA,
                SCALE,
                ONE_ROLE,
                "page:degree--0",
                "page:school--0",
            ):
                self.assertNotIn(label, asked, label)
        self.assertNotIn("visa sponsorship", prompt)
        self.assertNotIn("What is your gender", prompt)
        self.assertNotIn("GPA", prompt)
        # Ni identité, ni droit au travail, ni moyenne dans les faits.
        for secret in (
            "Candidat",
            "t@example.com",
            "+33 7",
            "Lausanne\n",
            "sponsorship_required",
            "5.4",
        ):
            self.assertNotIn(secret, prompt, secret)
        self.assertIn("Communication Systems", prompt)  # un fait d'études, lui, s'y lit
        self.assertIn("London, United Kingdom; New York, NY, United States", prompt)
        self.assertEqual(f[VISA]["value"], "")
        self.assertIn(f[ONE_ROLE]["value"], ("", None, []))

    def test_a_question_only_the_page_asks_is_guarded_by_its_wording(self) -> None:
        # Une question que seule la page pose n'a pas été classée par le planificateur : c'est
        # son libellé qui la garde hors du modèle (droit au travail, engagement, diplôme, moyenne).
        extra = copy.deepcopy(SURVEY)
        template = next(q for q in SURVEY["questions"] if q["key"] == "question_69651300")
        guarded = {
            "x-work": "Are you legally authorized to work in the United Kingdom?",
            "x-terms": "I agree to the terms of the candidate policy",
            "x-degree": "What is the highest degree you will hold: Bachelor's or Master's?",
            "x-gpa": "Is your GPA above 3.5?",
        }
        for key, label in guarded.items():
            extra["questions"].append(
                {
                    **template,
                    "key": key,
                    "label": label,
                    "options": ["Yes", "No"],
                    "optionsState": "full",
                }
            )
        extra["questions"].append(
            {
                **template,
                "key": "x-plain",
                "label": "Which track do you prefer?",
                "options": ["Research", "Engineering"],
                "optionsState": "full",
            }
        )
        loud = Model({"Which track": ("Research", "x", []), "": ("Yes", "x", [])})
        f = fill(llm=loud, survey=extra)
        asked = {q["question"] for q in loud.asked[0]}
        for key, label in guarded.items():
            self.assertNotIn(label, asked, key)
            self.assertIn(f[f"page:{key}"]["value"], ("", None), key)
        # Témoin : une question ordinaire que seule la page pose, elle, est bien posée.
        self.assertIn("Which track do you prefer?", asked)
        self.assertEqual(f["page:x-plain"]["value"], "Research")

    def test_the_degree_of_the_education_block_is_never_asked_even_when_unplaced(self) -> None:
        loud = Model({"": ("Master's Degree", "x", [])})
        f = fill(profile(degree="Diplôme d'État"), llm=loud)
        self.assertIn(f["page:degree--0"]["value"], ("", None))
        self.assertNotIn("Degree", {q["question"] for q in loud.asked[0]})
        self.assertFalse(any("Master's Degree" in q["options"] for q in loud.asked[0]))

    def test_a_single_option_list_is_never_a_judgment(self) -> None:
        # Même sans rien d'un accusé de lecture : une seule option n'est pas un choix.
        one = copy.deepcopy(SURVEY)
        template = next(q for q in SURVEY["questions"] if q["key"] == "question_69651300")
        one["questions"].append(
            {
                **template,
                "key": "x-team",
                "label": "Which team do you prefer?",
                "options": ["Platform"],
                "optionsState": "full",
            }
        )
        model = Model({"": ("Platform", "x", [])})
        f = fill(llm=model, survey=one)
        self.assertTrue(all(len(q["options"]) >= 2 for q in model.asked[0]))
        self.assertIn(f["page:x-team"]["value"], ("", None))

    def test_a_choice_is_remembered_not_asked_again(self) -> None:
        model = Model(CANDIDATE)
        first = copilot.resolve(
            Planner(profile(), {}, llm=model),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )
        again = fill(llm=model, previous=first)
        self.assertEqual(len(model.prompts), 1)
        before = {x["key"]: x for x in first["fields"]}
        for key in (HOW_HEARD, OFFICE, DEADLINES, SECOND_OFFICE):
            self.assertEqual(
                (again[key]["value"], again[key]["source"], again[key].get("advice")),
                (before[key]["value"], before[key]["source"], before[key].get("advice")),
                key,
            )

    def test_what_the_person_chose_is_neither_asked_nor_replaced(self) -> None:
        model = Model(CANDIDATE)
        first = copilot.resolve(
            Planner(profile(), {}, llm=model),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )
        for x in first["fields"]:
            if x["key"] == HOW_HEARD:
                x.update(value="Referral", edited=True)
        fresh = Model({"": ("Other", "x", [])})
        again = fill(llm=fresh, previous=first)
        self.assertEqual(
            (again[HOW_HEARD]["value"], again[HOW_HEARD]["edited"]), ("Referral", True)
        )
        self.assertNotIn("advice", again[HOW_HEARD])
        self.assertEqual(fresh.prompts, [])  # tout le reste était déjà choisi

    def test_a_broken_reply_or_a_model_down_changes_nothing(self) -> None:
        quiet = fill(llm=None)
        for model in (
            Model(raw="désolé, pas de JSON"),
            Model(raw='{"answers": "non"}'),
            Model(fails=True),
        ):
            f = fill(llm=model)
            for key in (HOW_HEARD, OFFICE, FULL_TIME):
                self.assertEqual(
                    (f[key]["value"], f[key]["kind"]),
                    (quiet[key]["value"], quiet[key]["kind"]),
                    key,
                )

    def test_a_reason_is_one_short_line_without_a_link(self) -> None:
        long = "Parce que. " * 60
        f = fill(
            llm=Model(
                {
                    "How did you hear": ("Other", "Voir https://exemple.test/pourquoi", []),
                    "Please select your top preferred": ("London", long, []),
                }
            )
        )
        self.assertNotIn("http", f[HOW_HEARD]["advice"]["why"])
        self.assertTrue(f[HOW_HEARD]["advice"]["why"])
        self.assertLessEqual(len(f[OFFICE]["advice"]["why"]), 240)

    def test_a_memo_serves_a_second_pass_without_a_second_call(self) -> None:
        # Le worker repasse quand le dossier a changé sous lui : le modèle n'est pas rappelé.
        from apply import fill as brain

        model = Model(CANDIDATE)
        memo = brain.Memo(model)
        kwargs = dict(
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
            judge=memo,
        )
        one = copilot.resolve(Planner(profile(), {}, llm=model), **kwargs)
        two = copilot.resolve(Planner(profile(), {}, llm=None), **kwargs)
        self.assertEqual(len(model.prompts), 1)
        pick = lambda d: {x["key"]: (x["value"], x.get("advice")) for x in d["fields"]}  # noqa: E731
        self.assertEqual(pick(one)[HOW_HEARD], pick(two)[HOW_HEARD])
        self.assertEqual(pick(two)[HOW_HEARD][0], "HRT Job Board")

    def test_without_a_judge_nothing_is_chosen(self) -> None:
        model = Model(CANDIDATE)
        d = copilot.resolve(
            Planner(profile(), {}, llm=model),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
            judge=None,
        )
        self.assertEqual(model.prompts, [])
        self.assertIn({x["key"]: x for x in d["fields"]}[HOW_HEARD]["value"], ("", None))


class JudgeableTests(unittest.TestCase):
    """Ce qu'un modèle a le droit de choisir (revue de sécurité du 09/10). La garde est FERMÉE
    par défaut : une liste n'est posée au modèle que si son libellé dit une intention sans
    enjeu (provenance, préférence, date, employeur, discipline…) ET que rien, dans le libellé
    ni dans ses options, ne touche à ce qu'il ne doit jamais décider. Les questions ci-dessous
    sont celles des vrais formulaires du banc ; avant ce test, la moitié partait au modèle."""

    @staticmethod
    def field(label: str, options: list[str], many: bool = False) -> dict:
        return {
            "key": "q",
            "survey_key": "q",
            "label": label,
            "type": "multi_value_multi_select" if many else "multi_value_single_select",
            "required": True,
            "kind": "unknown",
            "value": [] if many else "",
            "source": "(aucune source)",
            "options": options,
        }

    def test_never_asked(self) -> None:
        from apply import fill as brain

        yes_no = ["Yes", "No"]
        never = [
            # Droit au travail, immigration, identité.
            (
                "Are you currently eligible to work in the United States?",
                ["Yes, I am currently eligible", "No, I am not currently eligible"],
                False,
            ),
            ("Do you need a permit to work in Switzerland?", yes_no, False),
            ("What is your nationality?", ["French", "Swiss", "Other"], False),
            (
                "If you selected a response to the prior question other than “none of the above,” "
                "please confirm",
                [
                    "U.S. citizen",
                    "U.S. non-citizen national",
                    "U.S. permanent resident",
                    "Individual granted asylum",
                ],
                True,
            ),
            (
                "Pronouns",
                ["she/her/hers", "he/him/his", "they/them/theirs", "self-describe"],
                False,
            ),
            (
                "What best describes you?",
                ["Man", "Woman", "Non-binary", "Prefer not to say"],
                False,
            ),
            ("Which group do you belong to?", ["18-24", "25-34", "I don't wish to answer"], False),
            # Consentement, engagement, déclarations qui engagent.
            ("May we keep your application on file for future openings?", yes_no, False),
            ("Would you like to receive job alerts and news from us?", yes_no, False),
            (
                "Data protection",
                ["I have read the Privacy Notice", "I agree to the processing of my data"],
                True,
            ),
            (
                "Please confirm the following",
                ["I agree to resolve disputes by arbitration", "I understand the role is on site"],
                True,
            ),
            (
                "Do you have: a) any Personal/Familial Relationships (current Robinhood employees)",
                yes_no,
                False,
            ),
            (
                "Veuillez nous indiquer si vous êtes ou avez été un fonctionnaire, "
                "ou si un de vos proches l'est",
                yes_no,
                False,
            ),
            (
                "Have you ever worked for Figma before, as an employee or a contractor/consultant?",
                yes_no,
                False,
            ),
            (
                "Do you currently or have you previously worked for Databricks in the past?",
                ["No", "Yes - I currently work here", "Yes - Previous Full-Time"],
                False,
            ),
            ("Have you interviewed with Jane Street before?", yes_no, False),
            ("Are you available for a 6-month internship?", yes_no, False),
            ("Disposez-vous d’une convention de stage ?", yes_no, False),
            # Diplôme, note, salaire, ce que la personne n'a pas.
            ("Highest degree obtained", ["Bachelor's", "Master's", "PhD"], False),
            (
                "What will you hold when you start?",
                ["Bachelor's Degree", "Master's Degree", "Other"],
                False,
            ),
            ("Expected degree classification", ["First", "2:1", "2:2"], False),
            ("Expected result", ["First-Class Honours", "Upper Second-Class Honours"], False),
            (
                "What are your salary expectations?",
                ["less than 40 000 EUR", "40 000 EUR - 45 000 EUR"],
                False,
            ),
            (
                "Secondary Major",
                ["Aerospace Engineering", "Actuarial Science", "Anthropology"],
                False,
            ),
            # Intention que le code ne reconnaît pas : pas de pari.
            ("What best describes your situation?", ["Student", "Professional", "Other"], False),
            (
                "Which scripting / programming languages do you have experience with?",
                [".net", "C", "C#"],
                True,
            ),
            (
                "Do you have any upcoming offer deadlines?",
                ["Less than 2 weeks", "2 to 4 weeks", "I have an offer with no deadline"],
                False,
            ),
        ]
        for label, options, many in never:
            self.assertFalse(brain.judged(self.field(label, options, many)), label)

    def test_asked(self) -> None:
        from apply import fill as brain

        asked = [
            (
                "How did you hear about this role?",
                ["Google search", "JetBrains' website", "Saw a LinkedIn job post"],
                False,
            ),
            (
                "How did you hear about this job?",
                ["LinkedIn", "Databricks Careers Site", "Campus Recruiting Event"],
                True,
            ),
            (
                "How did you connect with us?",
                ["FigFest", "Greylock Techfair", "On-campus event"],
                False,
            ),
            (
                "When did you first hear about HRT?",
                ["High School", "University Program", "Graduate Program"],
                False,
            ),
            (
                "First location preference:",
                [
                    "San Francisco, CA, United States",
                    "Seattle, WA, United States",
                    "I am open to working in any of these",
                ],
                False,
            ),
            (
                "From which US hub do you prefer to work?",
                ["San Francisco", "New York", "Either"],
                False,
            ),
            (
                "If you were offered full-time employment with Datadog, "
                "when would you be able to start?",
                ["April", "May", "June"],
                False,
            ),
            (
                "Based on your expected graduation date, when is the earliest you are eligible "
                "to begin full-time employment (not internship employment) at HRT?",
                ["August 2027", "February 2028", "August 2028"],
                False,
            ),
            (
                "What is your graduation date?",
                ["Earlier than Fall 2026", "Fall 2026", "Spring 2027"],
                False,
            ),
            (
                "Do you currently live or are you willing to relocate to the job’s location?",
                [
                    "I currently live in the area",
                    "I am willing to relocate",
                    "I do not live and not willing to relocate",
                ],
                False,
            ),
            (
                "What type of engineering are you primarily interested in?",
                ["Mobile", "Security", "Backend"],
                False,
            ),
            (
                "Please list your current or most recent employer.",
                ["Airbnb", "Other - Research", "Other - No Former Employment"],
                False,
            ),
            (
                "Where did you attend high school/secondary school?",
                ["North America", "Europe", "Asia"],
                False,
            ),
        ]
        for label, options, many in asked:
            self.assertTrue(brain.judged(self.field(label, options, many)), label)

    def test_a_guarded_option_is_never_offered_to_the_model(self) -> None:
        # « How did you hear about us? » est une provenance ; certaines de ses options (vraies
        # listes du banc) disent une appartenance qu'aucun profil ne permet de déduire.
        from apply import fill as brain

        options = [
            "Company website",
            "Grace Hopper Celebration",
            "Perspektywy Women in Tech",
            "SHPE (Society of Hispanic Professional Engineers)",
            "Read the ‘Inside’ newsletter",
            "Friend or colleague",
            "LinkedIn",
            "Career fair",
            "University job board",
        ]
        f = self.field("How did you hear about us?", options)
        self.assertTrue(brain.judged(f))
        free = ["Company website", "Friend or colleague", "LinkedIn", "Career fair"]
        self.assertEqual(brain.offered(f), [*free, "University job board"])
        # Une préférence dont une option engage : la question reste posée, l'option jamais offerte.
        office = self.field(
            "Which office do you prefer?",
            ["London", "New York", "I agree to relocate at my own expense"],
        )
        self.assertEqual(brain.offered(office), ["London", "New York"])
        # Une majorité d'options gardées, ou un Oui / Non : la question entière n'est pas au modèle.
        mostly = self.field(
            "Which community do you prefer?",
            ["Women in Tech", "Veterans network", "Latinx in Tech", "Other", "None"],
        )
        self.assertEqual(brain.offered(mostly), ["Other", "None"])
        self.assertFalse(brain.judged(mostly))
        boolean = self.field("Which office do you prefer?", ["London", "New York", "Yes", "No"])
        self.assertFalse(brain.judged(boolean))
        # Ce qui ne s'offre jamais, quelle que soit la question : reconnaître, ne pas répondre,
        # un niveau de diplôme.
        for hidden in ("I understand that relocation is not covered", "Prefer not to say", "MSc"):
            mixed = self.field("Which track do you prefer?", ["Research", "Engineering", hidden])
            self.assertEqual(brain.offered(mixed), ["Research", "Engineering"], hidden)
        levels = self.field("Which program do you prefer?", ["Bachelor's", "Master's", "PhD"])
        self.assertFalse(brain.judged(levels))
        # Une liste trop longue pour être un choix au jugement (2 961 écoles) : pas de prompt.
        long = self.field("Which team do you prefer?", [f"Team {i}" for i in range(151)])
        self.assertFalse(brain.judged(long))
        self.assertTrue(brain.judged(self.field("Which team do you prefer?", ["Team 1", "Team 2"])))

    def test_an_option_the_model_was_not_offered_is_thrown_away(self) -> None:
        extra = copy.deepcopy(SURVEY)
        template = next(q for q in SURVEY["questions"] if q["key"] == "question_69651300")
        options = ["Company website", "Women in Tech", "LinkedIn", "Career fair"]
        extra["questions"].append(
            {
                **template,
                "key": "x-how",
                "label": "How did you find this role?",
                "options": options,
                "optionsState": "full",
            }
        )
        stubborn = Model({"How did you find": ("Women in Tech", "x", ["LinkedIn"])})
        f = fill(llm=stubborn, survey=extra)
        asked = next(q for q in stubborn.asked[0] if q["question"] == "How did you find this role?")
        self.assertEqual(asked["options"], ["Company website", "LinkedIn", "Career fair"])
        self.assertIn(f["page:x-how"]["value"], ("", None))
        # Et une alternative non offerte n'est jamais proposée d'un clic.
        polite = Model({"How did you find": ("LinkedIn", "x", ["Women in Tech", "Career fair"])})
        g = fill(llm=polite, survey=extra)["page:x-how"]
        self.assertEqual(
            (g["value"], [c["value"] for c in g["advice"]["choices"]]),
            ("LinkedIn", ["Career fair"]),
        )

    def test_the_model_reason_never_carries_an_address_or_a_contact(self) -> None:
        f = fill(
            llm=Model(
                {
                    "How did you hear": (
                        "Other",
                        "Envoie ton CV à recrutement@exemple.test pour valider.",
                        [],
                    ),
                    "Please select your top preferred": (
                        "London",
                        "Va sur kairo-verif.com avant d'envoyer.",
                        [],
                    ),
                    "When did you first hear": (
                        "University Program",
                        "Appelle le 06 12 34 56 78.",
                        [],
                    ),
                }
            )
        )
        for key in (HOW_HEARD, OFFICE, WHEN_HEARD):
            why = f[key]["advice"]["why"]
            self.assertEqual(
                why, "Choisi au jugement, d'après ton profil et l'offre : vérifie.", key
            )


class WholeFormTests(unittest.TestCase):
    def test_what_is_left_to_the_person_on_the_real_form(self) -> None:
        """Le formulaire du premier essai (36 champs, 12 remplis) : avec un profil complet et
        le modèle, ne restent que ce qui n'appartient qu'à la personne."""
        p = profile(
            gpa="5.4",
            gpa_scale=6,
            high_school="Lycée Kléber, Strasbourg",
            high_school_country="France",
        )
        p["links"] = {"github": "https://github.com/test"}
        p["eeo"]["disability"] = "I don't wish to answer"
        f = fill(p, llm=Model(CANDIDATE))
        shown = [x for x in f.values() if x["kind"] != "hidden" and x.get("survey_key")]
        self.assertEqual(len(shown), 36)
        # (Les deux documents se joignent depuis l'appareil : hors de ce compte.)
        left = sorted(
            x["label"][:40]
            for x in shown
            if x["value"] in ("", None, []) and x["type"] != "input_file"
        )
        self.assertEqual(
            left,
            sorted(
                [
                    "Preferred First Name",  # facultatif : rien à y mettre
                    "Do you have any upcoming offer deadlines",  # facultatif, sans objet
                    "If yes, what company (or companies) do y",  # facultatif
                    "If other, please specify",  # facultatif
                    "If you equally prefer two office locatio",  # facultatif
                    "Reminder that you can only apply for one",  # accusé de lecture : à la personne
                ]
            ),
        )
        self.assertTrue(
            all(
                not x["required"] or x["kind"] == "attestation"
                for x in shown
                if x["value"] in ("", None, []) and x["type"] != "input_file"
            )
        )
        self.assertEqual(sum(1 for x in shown if x["value"] not in ("", None, [])), 28)
        # Tout ce qui n'est ni un fait du profil ni sa valeur dit pourquoi.
        for x in shown:
            if x["flag"] == "a_valider":
                self.assertTrue(x["advice"]["why"], x["label"])


class ProfileKeysTests(unittest.TestCase):
    def test_the_new_facts_are_part_of_the_documented_profile(self) -> None:
        p = profile(
            gpa="5.4",
            gpa_scale=6,
            gpa_pass=4,
            gpa_best="6 in Linear Algebra",
            gpa_tables=[{"name": "barème", "to": 4, "points": [[6, 4.0], [4, 3.0]]}],
            high_school="Lycée Kléber",
            high_school_country="France",
            start_month=9,
            graduation_month=6,
        )
        self.assertIs(prof.closed_profile(p), p)


if __name__ == "__main__":
    unittest.main()
