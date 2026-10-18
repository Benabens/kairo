"""« Que ça remplisse tout » (décision du 09/10, premier vrai essai) — sur le VRAI formulaire
de l'essai : relevé de la page et schéma public de l'annonce wehrtyou/8257369, listes
d'éducation du board, tels que relevés le 09/10. Le profil est fictif ; rien n'est codé pour
une personne, une école ou un employeur : tout vient du profil, du formulaire, ou d'un fait
du profil LU par le modèle dans les mots d'une liste et vérifié par le code — et tout ce qui
n'est pas un fait porte sa RAISON et ses alternatives (`advice`), pour le panneau.

Depuis le 13/10 (« il ne devine plus : il demande », tests/test_copilot_asks.py) : une question
sans fait du profil pour y répondre n'est posée à aucun modèle ; elle est à la personne."""

from __future__ import annotations

import copy
import json
import unittest
from pathlib import Path

from apply import copilot
from apply import fill as brain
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


def told(**education) -> dict:
    """Le même, qui a dit ce que ce formulaire demande d'elle : le pays de son lycée, son
    emploi, comment elle connaît ses offres. Aucun n'est, tel quel, une option de ses listes."""
    p = profile(high_school_country="France", **education)
    p["employment"] = {"current": "EPFL — Teaching Assistant"}
    p["application"] = {"heard_from": "Un ami m'en a parlé"}
    return p


# Ce que le modèle lit de ces faits, dans les mots des listes du formulaire.
READINGS = {
    "How did you hear": ("Word of Mouth", "C'est du bouche-à-oreille.", ["Other"]),
    "Where did you attend high school": ("Europe", "La France est en Europe.", []),
    "Please list your current or most recent employer": (
        "Other - Research",
        "Un poste à l'université.",
        ["Other - No Former Employment", "Une option qui n'existe pas"],
    ),
    "Discipline": (
        "Computer Science and Electrical Engineering",
        "La plus proche de ta discipline.",
        ["Computer Engineering", "Computer Science"],
    ),
}


def fill(
    p: dict | None = None, *, lists=LISTS, llm=None, previous=None, survey=SURVEY, retained=None
) -> dict:
    dossier = copilot.resolve(
        Planner(p or profile(), {}, llm=llm),
        survey=survey,
        schema=SCHEMA,
        token="wehrtyou",
        job_id="8257369",
        previous=previous,
        url=URL,
        education=lists,
        retained=retained,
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

    def test_months_come_from_the_profile_never_from_an_assumption(self) -> None:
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
        # Le profil ne dit pas le mois : il n'est jamais supposé (décision du 13/10) — à elle.
        asked = fill()
        for key in ("page:start-month--0", "page:end-month--0"):
            self.assertEqual((asked[key]["value"], asked[key]["kind"]), ("", "unknown"), key)
            self.assertIn("mois", asked[key]["advice"]["why"])
            self.assertNotIn("choices", asked[key]["advice"])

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

    def test_a_block_renumbered_by_the_page_is_still_the_first_one(self) -> None:
        # Test réel du 17/10 (point 33) : le CV déposé, Greenhouse le lit et recrée le bloc —
        # `school--1`, `degree--1`… sans plus aucun `--0`. C'est toujours le premier diplôme.
        renumbered = copy.deepcopy(SURVEY)
        for q in renumbered["questions"]:
            q["key"] = q["key"].replace("--0", "--1")
        p = profile(start_month=9, graduation_month=1, field_aliases=["Computer Science"])
        f = fill(p, survey=renumbered)
        self.assertEqual(
            {
                key: (f[f"page:{key}--1"]["value"], f[f"page:{key}--1"]["source"])
                for key in (
                    "school",
                    "degree",
                    "discipline",
                    "start-month",
                    "start-year",
                    "end-month",
                    "end-year",
                )
            },
            {
                "school": ("EPFL", "profile:education.school"),
                "degree": ("Bachelor's Degree", "profile:education.degree"),
                "discipline": ("Computer Science", "profile:education.field"),
                "start-month": ("September", "profile:education.start_month"),
                "start-year": ("2024", "profile:education.start_year"),
                "end-month": ("January", "profile:education.graduation_month"),
                "end-year": ("2028", "profile:education.graduation_year"),
            },
        )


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
    """« Reminder that you can only apply for one role » · une seule option : un accusé de
    lecture (onzième type de case, 088). Cochée par la règle de la personne pour ce type,
    posée sinon — jamais choisie par défaut ni par un modèle."""

    OPTION = (
        "I am aware that I can only apply to one position and I confirm that this is the role "
        "I am most interested in."
    )

    def one_role(self, choices: dict, llm=None) -> dict:
        dossier = copilot.resolve(
            Planner(profile(), {}, llm=llm),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
            attestation={"choices": choices, "wordings": {}},
        )
        return {x["key"]: x for x in dossier["fields"]}[ONE_ROLE]

    def test_her_rule_ticks_it(self) -> None:
        from apply import attestation as att

        f = self.one_role(dict.fromkeys(att.TYPES, "check"))
        self.assertEqual(
            (f["kind"], f["value"], f["source"], f["flag"]),
            ("attestation", self.OPTION, "rule:acknowledgment", None),
        )
        self.assertEqual(
            f["attestation"], {"types": ["acknowledgment"], "rule": "check", "sense": "accept"}
        )

    def test_without_her_rule_for_this_type_it_is_asked(self) -> None:
        from apply import attestation as att

        ten = {t: "check" for t in att.TYPES if t != "acknowledgment"}
        for choices in (ten, {}, {**ten, "acknowledgment": "ask"}):
            f = self.one_role(choices)
            self.assertEqual(f["kind"], "attestation")
            self.assertIn(f["value"], ("", None, []))
            self.assertEqual(f["attestation"], {"types": ["acknowledgment"], "ask": "no_rule"})

    def test_never_by_a_model(self) -> None:
        loud = Model({"": ("I am aware", "x", [])})
        f = self.one_role({}, llm=loud)
        self.assertIn(f["value"], ("", None, []))
        self.assertNotIn(f["label"], {q["question"] for batch in loud.asked for q in batch})


class JudgmentTests(unittest.TestCase):
    """Une liste que ni le profil ni une règle ne tranchent, mais dont le profil porte le FAIT :
    le modèle le lit dans les mots de la liste, le code vérifie que l'option en est une, et le
    champ est « à vérifier » avec sa raison (le fait brut d'abord) et ses alternatives. Jamais
    sur un sensible, une attestation, un diplôme, une moyenne — ni sans fait à lire."""

    def test_each_fact_she_gave_is_read_as_one_option_of_its_list_with_reason_and_alternatives(
        self,
    ) -> None:
        model = Model({**CANDIDATE, **READINGS})
        f = fill(told(), llm=model)
        how = f[HOW_HEARD]
        self.assertEqual(
            (how["value"], how["kind"], how["source"], how["confidence"], how["flag"]),
            ("Word of Mouth", "choice", "llm:choice", "medium", "a_valider"),
        )
        self.assertEqual(
            how["advice"]["why"],
            "Ton profil dit « Un ami m'en a parlé ». C'est du bouche-à-oreille.",
        )
        self.assertEqual(how["advice"]["basis"], "Un ami m'en a parlé")
        # Les alternatives : des options de la liste, deux au plus, jamais la réponse elle-même.
        self.assertEqual(how["advice"]["choices"], [{"label": "Other", "value": "Other"}])
        self.assertEqual(f[WHERE_SCHOOL]["value"], "Europe")
        self.assertEqual(f[EMPLOYER]["value"], "Other - Research")
        self.assertEqual(
            [c["value"] for c in f[EMPLOYER]["advice"]["choices"]],
            ["Other - No Former Employment"],
        )
        self.assertEqual(len(model.prompts), 1)  # un seul appel pour tout le formulaire
        # Ce qu'aucun fait ne dit n'a pas été demandé au modèle, et n'a aucune réponse.
        asked = {q["question"] for q in model.asked[0]}
        # La discipline non plus (13/10 au soir, tests/test_copilot_discipline.py) : la dire dans
        # les mots d'une liste, c'est en choisir une voisine.
        self.assertNotIn("Discipline", asked)
        self.assertIn(f["page:discipline--0"]["value"], ("", None))
        for key in (OFFICE, SECOND_OFFICE, WHEN_HEARD, DEADLINES, FULL_TIME):
            self.assertNotIn(f[key]["label"], asked, key)
            self.assertIn(f[key]["value"], ("", None), key)

    def test_an_answer_outside_the_list_is_thrown_away(self) -> None:
        f = fill(
            told(),
            llm=Model(
                {
                    "How did you hear": ("LinkedIn", "x", []),
                    "Where did you attend high school": ("europe", "x", []),
                }
            ),
        )
        for key in (HOW_HEARD, WHERE_SCHOOL):
            self.assertIn(f[key]["value"], ("", None), key)
            self.assertEqual(f[key]["kind"], "unknown")
            self.assertTrue(f[key]["advice"]["why"], key)

    def test_the_model_may_decline_and_the_person_reads_why(self) -> None:
        model = Model(
            {
                **READINGS,
                "Where did you attend high school": (None, "Aucune région ne dit ce pays.", []),
            }
        )
        f = fill(told(), llm=model)
        where = f[WHERE_SCHOOL]
        self.assertIn(where["value"], ("", None))
        self.assertEqual((where["source"], where["flag"]), ("llm:none", "a_remplir"))
        self.assertEqual(where["advice"]["why"], "Aucune région ne dit ce pays.")
        self.assertNotIn("choices", where["advice"])
        # Sans raison lisible : la phrase par défaut, qui cite le fait.
        mute = fill(told(), llm=Model({"Where did you attend high school": (None, "", [])}))
        self.assertIn("« France »", mute[WHERE_SCHOOL]["advice"]["why"])

    def test_what_the_model_never_reads_and_never_answers(self) -> None:
        loud = Model({"": ("Yes", "x", [])})  # répond « Yes » à tout ce qu'on lui pose
        p = told(gpa="5.4", gpa_scale=6)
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
        # Ni identité, ni droit au travail, ni moyenne — ni l'offre, ni le reste du profil : il
        # ne lit que le fait de chaque question posée.
        for secret in (
            "Candidat",
            "t@example.com",
            "+33 7",
            "Lausanne",
            "sponsorship_required",
            "5.4",
            "London, United Kingdom",
            "2028",
        ):
            self.assertNotIn(secret, prompt, secret)
        facts = sorted(q["fact"] for q in loud.asked[0])
        self.assertEqual(
            facts,
            [
                "Comment elle a connu l'offre : Un ami m'en a parlé",
                "Emploi actuel ou le plus récent : EPFL — Teaching Assistant",
                "Pays du lycée : France",
            ],
        )
        self.assertEqual(f[VISA]["value"], "")
        self.assertIn(f[ONE_ROLE]["value"], ("", None, []))

    def test_a_question_only_the_page_asks_is_guarded_by_its_wording(self) -> None:
        # Une question que seule la page pose n'a pas été classée par le planificateur : c'est
        # son libellé qui la garde hors du modèle (droit au travail, engagement, moyenne, pronoms).
        extra = copy.deepcopy(SURVEY)
        template = next(q for q in SURVEY["questions"] if q["key"] == "question_69651300")
        guarded = {
            "x-work": "Are you legally authorized to work in the United Kingdom?",
            "x-terms": "I agree to the terms of the candidate policy",
            "x-pronouns": "What are your pronouns?",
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
        # (Un profil qui a des faits à lire : le modèle est réellement appelé.)
        f = fill(told(), llm=loud, survey=extra)
        asked = {q["question"] for q in loud.asked[0]}
        self.assertTrue(asked)
        for key, label in guarded.items():
            self.assertNotIn(label, asked, key)
            if key != "x-work":
                self.assertIn(f[f"page:{key}"]["value"], ("", None), key)
        # Le droit au travail que seule la page demande : la réponse du PROFIL (GB : non), sensible.
        work = f["page:x-work"]
        self.assertEqual(
            (work["kind"], work["value"], work["source"]), ("sensitive", "No", "profile:(local)")
        )
        # Une préférence : aucun fait du profil n'y répond — ni posée au modèle, ni devinée.
        self.assertNotIn("Which track do you prefer?", asked)
        plain = f["page:x-plain"]
        self.assertEqual((plain["value"], plain["kind"]), ("", "unknown"))
        self.assertEqual(plain["advice"]["why"], brain.WHY_NOT_IN_PROFILE)

    def test_the_degree_of_the_education_block_is_never_asked_even_when_unplaced(self) -> None:
        loud = Model({"": ("Master's Degree", "x", [])})
        f = fill(told(degree="Diplôme d'État"), llm=loud)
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
        f = fill(told(), llm=model, survey=one)
        self.assertTrue(all(len(q["options"]) >= 2 for q in model.asked[0]))
        self.assertIn(f["page:x-team"]["value"], ("", None))

    def test_a_reading_is_remembered_not_asked_again(self) -> None:
        model = Model(READINGS)
        first = copilot.resolve(
            Planner(told(), {}, llm=model),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )
        again = fill(told(), llm=model, previous=first)
        self.assertEqual(len(model.prompts), 1)
        before = {x["key"]: x for x in first["fields"]}
        for key in (HOW_HEARD, WHERE_SCHOOL, EMPLOYER, "page:discipline--0"):
            self.assertEqual(
                (again[key]["value"], again[key]["source"], again[key].get("advice")),
                (before[key]["value"], before[key]["source"], before[key].get("advice")),
                key,
            )

    def test_a_reading_does_not_outlive_the_fact_it_read(self) -> None:
        # Elle corrige son profil : la lecture d'hier ne vaut plus, le modèle relit.
        model = Model(READINGS)
        first = copilot.resolve(
            Planner(told(), {}, llm=model),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )
        moved = told()
        moved["education"]["high_school_country"] = "Japan"
        fresh = Model({"Where did you attend high school": ("Asia", "Le Japon est en Asie.", [])})
        again = fill(moved, llm=fresh, previous=first)
        self.assertEqual(again[WHERE_SCHOOL]["value"], "Asia")
        self.assertEqual(again[WHERE_SCHOOL]["advice"]["basis"], "Japan")

    def test_a_guess_made_before_the_13th_is_never_replayed(self) -> None:
        # Dossier préparé avant la décision : le modèle y avait deviné, sans fait à l'appui.
        first = copilot.resolve(
            Planner(profile(), {}, llm=None),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )
        for x in first["fields"]:
            if x["key"] == WHEN_HEARD:
                x.update(
                    kind="choice",
                    value="University Program",
                    source="llm:choice",
                    confidence="medium",
                    flag="a_valider",
                    advice={"why": "Ton profil ne le dit pas : estimation."},
                )
        again = fill(previous=first)[WHEN_HEARD]
        self.assertEqual((again["value"], again["kind"]), ("", "unknown"))
        # Sauf si elle l'avait validée : c'est alors sa réponse.
        for x in first["fields"]:
            if x["key"] == WHEN_HEARD:
                x["reviewed_at"] = "2026-10-12T10:00:00.000Z"
        kept = fill(previous=first)[WHEN_HEARD]
        self.assertEqual((kept["value"], kept["source"]), ("University Program", "llm:choice"))

    def test_what_the_person_chose_is_neither_asked_nor_replaced(self) -> None:
        model = Model(READINGS)
        first = copilot.resolve(
            Planner(told(), {}, llm=model),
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
        again = fill(told(), llm=fresh, previous=first)
        self.assertEqual(
            (again[HOW_HEARD]["value"], again[HOW_HEARD]["edited"]), ("Referral", True)
        )
        self.assertNotIn("advice", again[HOW_HEARD])
        self.assertEqual(fresh.prompts, [])  # tout le reste était déjà lu

    def test_a_broken_reply_or_a_model_down_changes_nothing(self) -> None:
        quiet = fill(told(), llm=None)
        for model in (
            Model(raw="désolé, pas de JSON"),
            Model(raw='{"answers": "non"}'),
            Model(fails=True),
        ):
            f = fill(told(), llm=model)
            for key in (HOW_HEARD, WHERE_SCHOOL, EMPLOYER):
                self.assertEqual(
                    (f[key]["value"], f[key]["kind"], f[key]["advice"]),
                    (quiet[key]["value"], quiet[key]["kind"], quiet[key]["advice"]),
                    key,
                )

    def test_a_reason_is_one_short_line_without_a_link(self) -> None:
        long = "Parce que. " * 60
        f = fill(
            told(),
            llm=Model(
                {
                    "How did you hear": ("Other", "Voir https://exemple.test/pourquoi", []),
                    "Where did you attend high school": ("Europe", long, []),
                }
            ),
        )
        # Une raison qui envoie ailleurs, ou trop longue, n'est pas montrée : reste le fait lu.
        self.assertEqual(f[HOW_HEARD]["advice"]["why"], "Ton profil dit « Un ami m'en a parlé ».")
        self.assertEqual(f[WHERE_SCHOOL]["advice"]["why"], "Ton profil dit « France ».")

    def test_a_memo_serves_a_second_pass_without_a_second_call(self) -> None:
        # Le worker repasse quand le dossier a changé sous lui : le modèle n'est pas rappelé.
        model = Model(READINGS)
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
        one = copilot.resolve(Planner(told(), {}, llm=model), **kwargs)
        two = copilot.resolve(Planner(told(), {}, llm=None), **kwargs)
        self.assertEqual(len(model.prompts), 1)
        pick = lambda d: {x["key"]: (x["value"], x.get("advice")) for x in d["fields"]}  # noqa: E731
        self.assertEqual(pick(one)[HOW_HEARD], pick(two)[HOW_HEARD])
        self.assertEqual(pick(two)[HOW_HEARD][0], "Word of Mouth")

    def test_without_a_judge_nothing_is_chosen(self) -> None:
        model = Model(READINGS)
        d = copilot.resolve(
            Planner(told(), {}, llm=model),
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
    """Les listes ORDINAIRES (`judged`) : celles où la mémoire du compte et la lecture d'un fait
    du profil s'appliquent. Hors de portée d'un modèle, quoi qu'il arrive : le droit au travail,
    l'identité et la démographie, les notes, les consentements — et ce qu'un formulaire hostile
    glisserait dans une option. Les questions sont celles du banc. (Depuis le 13/10, être
    « ordinaire » ne suffit plus pour être posée au modèle : il faut un fait à lire, `fact_of`.)"""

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
        yes_no = ["Yes", "No"]
        never = [
            # Droit au travail, immigration : le profil les porte, le modèle ne pourrait que parier.
            (
                "Are you currently eligible to work in the United States?",
                ["Yes, I am currently eligible", "No, I am not currently eligible"],
                False,
            ),
            ("Do you need a permit to work in Switzerland?", yes_no, False),
            ("What is your nationality?", ["French", "Swiss", "Other"], False),
            ("Citizenship Status", ["U.S. citizen", "Permanent resident", "Other"], False),
            (
                "If you selected a response to the prior question other than “none of the above,” "
                "please confirm",
                ["U.S. citizen", "U.S. non-citizen national", "U.S. permanent resident"],
                True,
            ),
            # Identité, démographie : les règles de la personne, jamais un prompt.
            ("Pronouns", ["she/her/hers", "he/him/his", "they/them/theirs"], False),
            ("What best describes you?", ["Man", "Woman", "Non-binary", "Other"], False),
            ("Are you Hispanic/Latino?", yes_no, False),
            ("Military status", ["Active duty", "Veteran", "None"], False),
            ("Do you identify as LGBTQ+?", yes_no, False),
            ("Which group do you belong to?", ["18-24", "25-34", "I don't wish to answer"], False),
            # Consentements et accusés de lecture : la règle écrite de la personne.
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
            ("Do you consent to a background check?", yes_no, False),
            # Notes et scores : tirés du profil et convertis par le code, ou à la personne.
            ("Expected degree classification", ["First", "2:1", "2:2"], False),
            ("What is your current academic performance rating?", ["Top 5%", "Top 10%"], False),
            ("SAT Score", ["1500-1600", "1400-1490"], False),
            ("Provide your best result on ACT:", ["34-36", "30-33"], False),
        ]
        for label, options, many in never:
            self.assertFalse(brain.judged(self.field(label, options, many)), label)

    def test_ordinary_lists(self) -> None:
        yes_no = ["Yes", "No"]
        asked = [
            # Provenance, préférences, dates, employeur, mobilité.
            ("How did you hear about this role?", ["Google search", "JetBrains' website"], False),
            ("How did you hear about this job?", ["LinkedIn", "Databricks Careers Site"], True),
            ("First location preference:", ["San Francisco, CA", "Seattle, WA"], False),
            (
                "If you were offered full-time employment with Datadog, "
                "when would you be able to start?",
                ["April", "May", "June"],
                False,
            ),
            ("What is your graduation date?", ["Fall 2026", "Spring 2027"], False),
            ("Please list your current or most recent employer.", ["Airbnb", "Other"], False),
            ("Where did you attend high school/secondary school?", ["Europe", "Asia"], False),
            # Déclarations, Oui / Non, intentions que le code ne reconnaît pas.
            (
                "What are your salary expectations?",
                ["less than 40 000 EUR", "40 000 - 45 000"],
                False,
            ),
            ("Do you accept the listed salary range?", yes_no, False),
            ("Are you, or is a relative, a government official?", yes_no, False),
            (
                "Have you ever worked for Figma before, as an employee or a contractor?",
                yes_no,
                False,
            ),
            ("Have you interviewed with Jane Street before?", yes_no, False),
            ("Are you at least 18 years of age?", yes_no, False),
            ("Are you able to perform the essential functions of this role?", yes_no, False),
            ("Are you available for a 6-month internship?", yes_no, False),
            ("Disposez-vous d’une convention de stage ?", yes_no, False),
            (
                "Do you have any upcoming offer deadlines?",
                ["Less than 2 weeks", "2 to 4 weeks"],
                False,
            ),
            ("What best describes your situation?", ["Student", "Professional", "Other"], False),
            ("Which programming languages do you have experience with?", ["C", "C#", "C++"], True),
            ("Highest degree obtained", ["Bachelor's", "Master's", "PhD"], False),
            ("Secondary Major", ["Aerospace Engineering", "Actuarial Science", "None"], False),
        ]
        for label, options, many in asked:
            self.assertTrue(brain.judged(self.field(label, options, many)), label)

    def test_a_guarded_option_is_never_offered_to_the_model(self) -> None:
        # « How did you hear about us? » est une provenance ; certaines de ses options (vraies
        # listes du banc) disent une appartenance qu'aucun profil ne permet de déduire.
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
        for hidden in (
            "I agree to relocate at my own expense",
            "I understand that relocation is not covered",
            "Prefer not to say",
            "Only if you sponsor my visa",
        ):
            office = self.field("Which office do you prefer?", ["London", "New York", hidden])
            self.assertEqual(brain.offered(office), ["London", "New York"], hidden)
        # Une liste faite surtout de ce qu'on lui cache n'est pas à lui.
        mostly = self.field(
            "Which community do you prefer?",
            ["Women in Tech", "Veterans network", "Latinx in Tech", "Other", "None"],
        )
        self.assertEqual(brain.offered(mostly), ["Other", "None"])
        self.assertFalse(brain.judged(mostly))
        # Une liste trop longue pour être un choix au jugement (2 961 écoles) : pas de prompt.
        long = self.field("Which team do you prefer?", [f"Team {i}" for i in range(151)])
        self.assertFalse(brain.judged(long))
        self.assertTrue(brain.judged(self.field("Which team do you prefer?", ["Team 1", "Team 2"])))

    def read(self, f: dict, model: Model, p: dict | None = None) -> dict:
        """Une question, lue par le modèle (`judge`) ; rend le champ."""
        brain.judge([f], profile=p or profile(), llm=brain.Memo(model))
        return f

    def test_a_list_without_a_fact_to_read_is_never_put_to_the_model(self) -> None:
        model = Model({"": ("London", "x", [])})
        f = self.read(self.field("Which office do you prefer?", ["London", "New York"]), model)
        self.assertEqual(model.prompts, [])
        self.assertEqual((f["value"], f["advice"]), ("", {"why": brain.WHY_NOT_IN_PROFILE}))
        # Un fait que le modèle n'a pas le droit de lire (l'adresse) : pareil.
        country = self.field("Country", ["Switzerland", "France"])
        country |= {"source": "profile:identity.country", "wanted": "CH"}
        self.read(country, model)
        self.assertEqual((model.prompts, country["value"]), ([], ""))

    def test_an_option_the_model_was_not_offered_is_thrown_away(self) -> None:
        options = ["Company website", "Women in Tech", "LinkedIn", "Career fair"]

        def how() -> dict:
            f = self.field("How did you find this role?", options)
            return f | {"source": "profile:application.heard_from", "wanted": "Un ami"}

        stubborn = Model({"How did you find": ("Women in Tech", "x", ["LinkedIn"])})
        f = self.read(how(), stubborn)
        asked = stubborn.asked[0][0]
        self.assertEqual(asked["options"], ["Company website", "LinkedIn", "Career fair"])
        self.assertEqual(asked["fact"], "Comment elle a connu l'offre : Un ami")
        self.assertIn(f["value"], ("", None))
        # Et une alternative non offerte n'est jamais proposée d'un clic.
        polite = Model({"How did you find": ("LinkedIn", "x", ["Women in Tech", "Career fair"])})
        g = self.read(how(), polite)
        self.assertEqual(
            (g["value"], [c["value"] for c in g["advice"]["choices"]]),
            ("LinkedIn", ["Career fair"]),
        )

    def test_a_fact_of_the_profile_is_never_read_upwards(self) -> None:
        # Le profil prépare un bachelor : le modèle peut le lire dans une liste de niveaux, jamais
        # comme un diplôme au-dessus — ni comme un diplôme tout court quand le sien est illisible.
        levels = ["High school", "Bachelor's", "Master's", "PhD"]

        def level(mine: str = "Bachelor of Science") -> dict:
            f = self.field("Highest level you will hold when you start", levels)
            return f | {"source": "profile:education.degree", "wanted": mine}

        for answer, kept in (("Master's", ""), ("PhD", ""), ("Bachelor's", "Bachelor's")):
            model = Model({"Highest level": (answer, "x", ["Master's", "High school"])})
            self.assertEqual(self.read(level(), model)["value"], kept, answer)
        g = self.read(
            level(), Model({"Highest level": ("Bachelor's", "x", ["Master's", "High school"])})
        )
        self.assertEqual([c["value"] for c in g["advice"]["choices"]], ["High school"])
        unknown = profile(degree="Diplôme d'État")
        h = self.read(
            level("Diplôme d'État"), Model({"Highest level": ("Bachelor's", "x", [])}), unknown
        )
        self.assertEqual(h["value"], "")

    def test_the_model_reason_never_carries_an_address_or_a_contact(self) -> None:
        for why in (
            "Envoie ton CV à recrutement@exemple.test pour valider.",
            "Va sur kairo-verif.com avant d'envoyer.",
            "Appelle le 06 12 34 56 78.",
        ):
            f = self.field("How did you find this role?", ["LinkedIn", "Career fair"])
            f |= {"source": "profile:application.heard_from", "wanted": "Un salon"}
            self.read(f, Model({"How did you find": ("Career fair", why, [])}))
            self.assertEqual(f["advice"]["why"], "Ton profil dit « Un salon ».", why)


class PageOnlySensitiveTests(unittest.TestCase):
    """Constat du banc (9 formulaires) : « Are you Hispanic/Latino? », posée seulement par la
    page, arrivait comme une question ordinaire — ni protégée, ni servie par le profil."""

    def survey(self, **over) -> dict:
        extra = copy.deepcopy(SURVEY)
        template = next(q for q in SURVEY["questions"] if q["key"] == "question_69651300")
        extra["questions"].append(
            {
                **template,
                "key": "hispanic_ethnicity",
                "label": "Are you Hispanic/Latino?",
                "options": None,
                "optionsState": "none",
                **over,
            }
        )
        return extra

    def test_it_is_a_sensitive_question_answered_by_her_own_rule_never_by_a_model(self) -> None:
        p = profile()
        p["eeo"]["hispanic"] = "Decline to self-identify"
        loud = Model({"": ("Yes", "x", [])})
        f = fill(p, llm=loud, survey=self.survey())["page:hispanic_ethnicity"]
        self.assertEqual(
            (f["kind"], f["class"], f["source"]), ("sensitive", "eeo", "profile:(local)")
        )
        # La liste standard de Greenhouse, que le relevé ne donne pas : sa réponse s'y trouve.
        self.assertEqual((f["value"], f["answered"]), ("Decline To Self Identify", True))
        self.assertNotIn("Hispanic", " ".join(loud.prompts))

    def test_without_her_answer_it_stays_hers_and_protected(self) -> None:
        f = fill(llm=Model({"": ("Yes", "x", [])}), survey=self.survey())["page:hispanic_ethnicity"]
        self.assertEqual((f["kind"], f["value"], f["answered"]), ("sensitive", "", False))

    def test_an_ordinary_page_only_question_is_not_answered_as_a_fact(self) -> None:
        # Seule la protection des questions sensibles est reprise : « Which university… » posée
        # par la page seule ne devient pas « EPFL », sûre, sans que la personne la relise.
        extra = copy.deepcopy(SURVEY)
        template = next(q for q in SURVEY["questions"] if q["key"] == "question_69651296")
        extra["questions"].append(
            {**template, "key": "x-uni", "label": "Which university do you attend?"}
        )
        f = fill(survey=extra)["page:x-uni"]
        self.assertEqual((f["kind"], f["value"]), ("unknown", ""))

    def test_the_class_of_a_sensitive_question_follows_its_subject(self) -> None:
        for label, cls in (
            ("Military status", "eeo"),
            ("Do you identify as LGBTQ+?", "eeo"),
            ("Are you legally authorized to work in the United Kingdom?", "work_auth"),
            ("Citizenship Status", "work_auth"),
        ):
            self.assertEqual(copilot.field_class({"kind": "sensitive", "label": label}), cls, label)


class StabilityTests(unittest.TestCase):
    """Même question → même réponse, d'un formulaire à l'autre, pour UN compte (constat du banc :
    la même question recevait « Search Engine » puis « Optiver Website »)."""

    def first(self) -> dict:
        return copilot.resolve(
            Planner(told(), {}, llm=Model(READINGS)),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )

    def test_what_the_account_answered_elsewhere_is_reused_her_own_answer_first(self) -> None:
        first = self.first()
        hers = copy.deepcopy(first)
        for x in hers["fields"]:
            if x["key"] == OFFICE:
                x.update(kind="choice", value="New York", edited=True)
            if x["key"] == WHERE_SCHOOL:
                x["reviewed_at"] = "2026-10-13T10:00:00.000Z"  # « ok » : elle l'a validée
        rows = brain.remembered([hers, first])
        silent = Model({"": ("Other", "x", [])})
        d = copilot.resolve(
            Planner(profile(), {}, llm=None),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8052083",
            url=URL,
            education=LISTS,
            judge=brain.Memo(silent, rows),
        )
        f = {x["key"]: x for x in d["fields"]}
        # Sa propre réponse d'abord ; sinon une lecture qu'elle a validée — sans modèle.
        self.assertEqual(
            (f[OFFICE]["value"], f[OFFICE]["source"], f[OFFICE]["flag"]),
            ("New York", "memory", "a_valider"),
        )
        self.assertIn("autre candidature", f[OFFICE]["advice"]["why"])
        self.assertEqual(
            (f[WHERE_SCHOOL]["value"], f[WHERE_SCHOOL]["source"]), ("Europe", "memory")
        )
        self.assertIn("validée", f[WHERE_SCHOOL]["advice"]["why"])
        # Une lecture qu'elle n'a PAS relue n'est pas sa réponse : jamais rejouée ailleurs.
        self.assertIn(f[HOW_HEARD]["value"], ("", None))
        asked = {q["question"] for batch in silent.asked for q in batch}
        self.assertNotIn(f[OFFICE]["label"], asked)
        self.assertNotIn(f[WHERE_SCHOOL]["label"], asked)

    def test_memory_never_carries_a_sensitive_answer_a_box_or_a_text(self) -> None:
        first = self.first()
        for x in first["fields"]:
            if x["key"] == VISA:
                x.update(value="No", edited=True)  # même corrigée par elle : jamais en mémoire
            if x["key"] == OFFICE:
                x.update(kind="choice", value="London", edited=True)
        rows = brain.remembered([first])
        labels = {label for label, _ in rows}
        by_key = {x["key"]: x for x in first["fields"]}
        for x in first["fields"]:
            if x["kind"] in ("sensitive", "attestation", "file", "free_text", "unknown"):
                self.assertNotIn(brain.Memo.key(x)[0], labels, x["label"])
        # Un fait du profil n'est pas un « choix » à rejouer : il se relit dans le profil du jour.
        degree = by_key["page:degree--0"]
        self.assertEqual((degree["kind"], degree["source"]), ("choice", "profile:education.degree"))
        self.assertNotIn(brain.Memo.key(degree), rows)
        # Sa réponse, oui ; une lecture du modèle qu'elle n'a pas relue, non.
        self.assertIn(brain.Memo.key(by_key[OFFICE]), rows)
        self.assertNotIn(brain.Memo.key(by_key[HOW_HEARD]), rows)

    def test_without_a_memory_given_the_same_question_gets_the_same_answer_in_the_process(
        self,
    ) -> None:
        # Le banc et les scripts qui n'ont pas la mémoire du compte : une par client et par profil.
        flip = iter(["Word of Mouth", "Other", "Referral"])

        class Fickle(Model):
            def complete(self, system, user, _max=0, schema=None):
                self.answers = {"How did you hear": (next(flip), "x", [])}
                return super().complete(system, user, _max, schema)

        model = Fickle()
        one = fill(told(), llm=model)[HOW_HEARD]["value"]
        two = fill(told(), llm=model)[HOW_HEARD]["value"]
        self.assertEqual((one, two), ("Word of Mouth", "Word of Mouth"))
        # Un autre compte (autre profil) ne reçoit jamais la réponse du premier.
        other = fill(told(field="Mathematics"), llm=model)[HOW_HEARD]["value"]
        self.assertNotEqual(other, "Word of Mouth")


class WholeFormTests(unittest.TestCase):
    """Le formulaire du premier vrai envoi (36 champs) : ce qui reste à la personne."""

    def complete(self) -> dict:
        p = told(
            gpa="5.4",
            gpa_scale=6,
            high_school="Lycée Kléber, Strasbourg",
            start_month=9,
            graduation_month=7,
            # Sa discipline n'est pas dans la liste de ce board : elle a déclaré son autre nom.
            field_aliases=["Computer Science"],
        )
        p["links"] = {"github": "https://github.com/test"}
        p["eeo"]["disability"] = "I don't wish to answer"
        return p

    def left(self, f: dict) -> list[str]:
        shown = [x for x in f.values() if x["kind"] != "hidden" and x.get("survey_key")]
        self.assertEqual(len(shown), 36)
        # (Les deux documents se joignent depuis l'appareil : hors de ce compte.)
        return sorted(
            x["label"][:40]
            for x in shown
            if x["value"] in ("", None, []) and x["type"] != "input_file"
        )

    OPTIONAL = [
        "Preferred First Name",  # facultatif : rien à y mettre
        "Do you have any upcoming offer deadlines",  # facultatif, sans objet
        "If yes, what company (or companies) do y",  # facultatif
        "If other, please specify",  # facultatif
        "If you equally prefer two office locatio",  # facultatif
        "Reminder that you can only apply for one",  # accusé de lecture : à la personne
    ]
    # Ce qu'elle seule sait, et que rien dans un profil ne dit : posé, jamais deviné.
    HERS = ["When did you first hear about HRT?", "Please select your top preferred HRT off"]

    def test_with_a_complete_profile_only_what_she_alone_knows_is_asked(self) -> None:
        f = fill(self.complete(), llm=Model({**CANDIDATE, **READINGS}))
        self.assertEqual(self.left(f), sorted([*self.OPTIONAL, *self.HERS]))
        # Tout ce qui n'est ni un fait du profil ni sa valeur dit pourquoi.
        for x in f.values():
            if x["flag"] == "a_valider":
                self.assertTrue(x["advice"]["why"], x["label"])
            if x["required"] and x["value"] in ("", None, []) and x["kind"] == "unknown":
                self.assertTrue(x["advice"]["why"], x["label"])

    def test_once_she_answered_and_retained_them_nothing_required_is_left(self) -> None:
        rows = [
            {
                "label": "When did you first hear about HRT?",
                "value": "University Program",
                "scope": "Hudson River Trading",
                "options": None,
                "profile_key": None,
            },
            {
                "label": "Please select your top preferred HRT office location. Return offers "
                "will be specific to the office that you complete your internship in.",
                "value": "London",
                "scope": "Hudson River Trading",
                "options": None,
                "profile_key": None,
            },
        ]
        office = next(q for q in SCHEMA["questions"] if q["fields"][0]["name"] == OFFICE)
        rows[1]["label"] = office["label"]
        f = fill(self.complete(), llm=Model({**CANDIDATE, **READINGS}), retained=rows)
        self.assertEqual(self.left(f), sorted(self.OPTIONAL))
        self.assertEqual(
            (f[WHEN_HEARD]["value"], f[OFFICE]["value"]), ("University Program", "London")
        )
        shown = [x for x in f.values() if x["kind"] != "hidden" and x.get("survey_key")]
        self.assertTrue(
            all(
                not x["required"] or x["kind"] == "attestation"
                for x in shown
                if x["value"] in ("", None, []) and x["type"] != "input_file"
            )
        )
        self.assertEqual(sum(1 for x in shown if x["value"] not in ("", None, [])), 28)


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

    def test_the_facts_added_on_the_13th_too(self) -> None:
        p = told()
        p["availability"] |= {"semester_end": "2027-07-10", "next_semester_start": "2027-09-13"}
        p["application"]["relative_at_employer"] = "no"
        self.assertIs(prof.closed_profile(p), p)


if __name__ == "__main__":
    unittest.main()
