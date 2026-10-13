"""La discipline n'est jamais devinée (test réel du 13/10, point 25).

Constat : « Electrical Engineering » choisi sur plusieurs formulaires pour « Communication
Systems » — une discipline VOISINE, lue par le modèle dans les mots de la liste, que la personne
refuse. La règle (décision de Ben du 13/10 au soir, qui retire la discipline de ce que le modèle
peut lire) : la discipline du profil telle quelle, sinon ses autres noms DÉCLARÉS
(`education.field_aliases`), dans l'ordre où elle les a écrits ; aucun n'est une option de la
liste : la question est à elle, avec sa raison — jamais une discipline proche, ni par une règle,
ni par un modèle.

Sur le vrai formulaire du premier envoi (HRT, bloc « Education » de Greenhouse) et sur une liste
ordinaire d'un formulaire sans API. Le profil est fictif ; rien n'est codé pour une personne.
"""

from __future__ import annotations

import copy
import unittest

from apply import copilot
from apply import profile as prof
from apply.planner import Planner
from tests.test_copilot_fill_all import (
    LISTS,
    READINGS,
    SCHEMA,
    SURVEY,
    URL,
    Model,
    fill,
    profile,
    told,
)

DISCIPLINE = "page:discipline--0"
NEIGHBOUR = "Computer Science and Electrical Engineering"


def asked_of(model: Model) -> set[str]:
    return {q["question"] for batch in model.asked for q in batch}


class TheEducationBlockTests(unittest.TestCase):
    def test_a_neighbouring_discipline_is_never_proposed_by_the_model(self) -> None:
        # Le modèle sait « lire » la discipline (c'est ce qu'il faisait le 13/10) : on ne la lui
        # demande plus.
        model = Model(READINGS)
        f = fill(told(), llm=model)[DISCIPLINE]
        self.assertIn(f["value"], ("", None))
        self.assertEqual(f["kind"], "unknown")
        self.assertNotIn("Discipline", asked_of(model))
        for prompt in model.prompts:
            self.assertNotIn("Communication Systems", prompt)
        # La question est à elle : elle lit pourquoi, et la liste de la page est là pour choisir.
        self.assertIn("Communication Systems", f["advice"]["why"])
        self.assertNotIn("choices", f["advice"])
        self.assertEqual(f["options"], LISTS["disciplines"])

    def test_the_reason_says_how_to_never_be_asked_again(self) -> None:
        # Sans autre nom déclaré : la raison dit où les écrire.
        bare = fill()[DISCIPLINE]["advice"]["why"]
        self.assertIn("Réglages", bare)
        # Avec des noms déclarés qui ne sont pas dans CETTE liste : elle les voit cités.
        named = fill(profile(field_aliases=["Systèmes de communication", "Telecommunications"]))
        why = named[DISCIPLINE]["advice"]["why"]
        self.assertIn("Systèmes de communication", why)
        self.assertIn("Telecommunications", why)

    def test_her_declared_names_are_tried_in_her_order(self) -> None:
        # Deux de ses noms sont des options : le premier qu'elle a écrit gagne, quel que soit
        # l'ordre de la liste.
        first = fill(profile(field_aliases=["Computer Engineering", "Computer Science"]))[
            DISCIPLINE
        ]
        self.assertEqual(
            (first["value"], first["confidence"], first["flag"]),
            ("Computer Engineering", "high", None),
        )
        other = fill(profile(field_aliases=["Computer Science", "Computer Engineering"]))[
            DISCIPLINE
        ]
        self.assertEqual(other["value"], "Computer Science")
        # Sa discipline elle-même passe avant tous ses autres noms.
        own = fill(profile(field="Mathematics", field_aliases=["Computer Science"]))[DISCIPLINE]
        self.assertEqual(own["value"], "Mathematics")

    def test_her_names_are_read_before_any_model(self) -> None:
        model = Model(READINGS)
        p = told(field_aliases=["Computer Science"])
        f = fill(p, llm=model)[DISCIPLINE]
        self.assertEqual(
            (f["value"], f["source"], f["confidence"]),
            ("Computer Science", "profile:education.field", "high"),
        )
        self.assertNotIn("Discipline", asked_of(model))

    def test_a_name_that_only_looks_like_an_option_is_not_one(self) -> None:
        # « Computer Science » n'est pas « Computer Science and Electrical Engineering » : jamais
        # de sous-chaîne.
        lists = {**LISTS, "disciplines": [NEIGHBOUR, "Electrical Engineering", "Engineering"]}
        f = fill(profile(field_aliases=["Computer Science"]), lists=lists)[DISCIPLINE]
        self.assertIn(f["value"], ("", None))
        self.assertEqual(f["kind"], "unknown")

    def test_yesterdays_reading_is_dropped_unless_she_validated_it(self) -> None:
        # Un dossier préparé avant ce correctif porte la lecture du modèle, jamais relue : elle ne
        # revient pas.
        before = copilot.resolve(
            Planner(told(), {}, llm=None),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )
        old = next(x for x in before["fields"] if x["key"] == DISCIPLINE)
        old.update(
            value=NEIGHBOUR,
            kind="choice",
            source="llm:choice",
            confidence="medium",
            flag="a_valider",
            advice={
                "why": "Ton profil dit « Communication Systems ». La plus proche.",
                "basis": "Communication Systems",
            },
        )
        again = fill(told(), previous=copy.deepcopy(before))[DISCIPLINE]
        self.assertIn(again["value"], ("", None))
        # Relue par elle (« ok » dans le panneau) : c'est SA réponse, elle reste.
        old["reviewed_at"] = "2026-10-13T18:00:00+00:00"
        kept = fill(told(), previous=copy.deepcopy(before))[DISCIPLINE]
        self.assertEqual(kept["value"], NEIGHBOUR)


class TheProfileOfAnyAccountTests(unittest.TestCase):
    def test_names_declared_in_settings_reach_the_brain(self) -> None:
        # Un compte qui n'est pas le propriétaire : son profil vient de la base (Réglages).
        from apply import cloud

        data = {
            "education": {"field": "Communication Systems", "field_aliases": ["Computer Science"]}
        }
        loaded, _bank, _documents = cloud.profile_from_rows(
            {"data": data}, None, user_id="u", key=None
        )
        self.assertEqual(prof.aliases_for("major", loaded), ["Computer Science"])


def lever(options: list[str], label: str = "Field of study") -> dict:
    """Un formulaire sans API (Lever) : la discipline est une liste ordinaire de la page."""
    question = {
        "key": "cards[a][field0]",
        "label": label,
        "help": "",
        "type": "multi_value_single_select",
        "widget": "native_select",
        "options": options,
        "optionsState": "complete",
        "required": True,
        "visible": True,
        "group": None,
        "dependsOn": None,
        "prefilled": False,
        "from": ["dom"],
    }
    return {
        "provider": "lever",
        "step": {"index": 0, "count": 1, "title": None},
        "questions": [question],
    }


def on_lever(p: dict, options: list[str], *, llm=None, label: str = "Field of study") -> dict:
    dossier = copilot.resolve(
        Planner(p, {}, llm=llm),
        survey=lever(options, label),
        schema=None,
        token="acme",
        job_id="42",
        url="https://jobs.lever.co/acme/42/apply",
        provider="lever",
        form_urls=["https://jobs.lever.co/acme/42/apply"],
    )
    (f,) = dossier["fields"]
    return f


class AnOrdinaryListTests(unittest.TestCase):
    OPTIONS = ["Business", "Computer Science", "Electrical Engineering", "Mathematics", "Other"]

    def test_no_neighbour_there_either(self) -> None:
        model = Model(
            {"Field of study": ("Electrical Engineering", "La plus proche.", ["Computer Science"])}
        )
        f = on_lever(profile(), self.OPTIONS, llm=model)
        self.assertIn(f["value"], ("", None))
        self.assertEqual(model.prompts, [])
        self.assertIn("Communication Systems", f["advice"]["why"])

    def test_an_option_that_contains_her_discipline_is_not_her_discipline(self) -> None:
        # Relecture du 13/10 : « Electrical Engineering and Communication Systems » était choisie,
        # sûre, parce qu'elle CONTIENT « Communication Systems » — une autre discipline.
        options = ["Electrical Engineering and Communication Systems", "Mathematics", "Other"]
        f = on_lever(profile(), options)
        self.assertIn(f["value"], ("", None))
        self.assertEqual(f["kind"], "unknown")
        self.assertIn("Communication Systems", f["advice"]["why"])
        # Pareil pour un de ses autres noms.
        longer = ["Computer Science and Business", "Mathematics"]
        f = on_lever(profile(field_aliases=["Computer Science"]), longer)
        self.assertIn(f["value"], ("", None))

    def test_her_declared_name_answers_it(self) -> None:
        f = on_lever(profile(field_aliases=["Computer Science"]), self.OPTIONS)
        self.assertEqual(
            (f["value"], f["confidence"], f["flag"]), ("Computer Science", "high", None)
        )

    def test_a_free_text_field_gets_her_discipline_as_she_wrote_it(self) -> None:
        survey = lever([], "Major")
        survey["questions"][0] |= {"type": "input_text", "widget": "text", "optionsState": "none"}
        del survey["questions"][0]["options"]
        dossier = copilot.resolve(
            Planner(profile(field_aliases=["Computer Science"]), {}),
            survey=survey,
            schema=None,
            token="acme",
            job_id="42",
            url="https://jobs.lever.co/acme/42/apply",
            provider="lever",
            form_urls=["https://jobs.lever.co/acme/42/apply"],
        )
        (f,) = dossier["fields"]
        # Jamais un autre nom à la place du vrai quand rien n'oblige à choisir.
        self.assertEqual(f["value"], "Communication Systems")


if __name__ == "__main__":
    unittest.main()
