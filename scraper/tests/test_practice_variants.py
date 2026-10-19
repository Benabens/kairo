"""Exercices inventés SUR LE MODÈLE des miens (`practice_variants.py`) : jamais une copie de
l'exercice d'origine, et toujours jouable — la solution du modèle passe ses tests d'exemple,
le code de départ les fait échouer (exécutés par le même harnais que « S'entraîner »).

Exercices INVENTÉS ici ; le modèle est simulé (aucun appel réel).
"""

from __future__ import annotations

import json

import practice_variants as pv

SOURCE = {
    "title": "Fusionner deux carnets d'ordres",
    "summary": "Réunir achats et ventes en un carnet trié.",
    "statement": (
        "On reçoit deux tables d'ordres, les achats et les ventes. Écrire merge_books(bids, asks) "
        "qui rend une seule table triée par prix décroissant pour les achats."
    ),
    "rules": ["Les quantités nulles sont retirées.", "L'index est remis de 0 à n-1."],
    "signature": "merge_books(bids, asks)",
    "language": "Python",
}

GOOD = {
    "title": "Compter les séries de hausses",
    "summary": "Compter les suites de rendements positifs consécutifs.",
    "statement": (
        "Écris longest_up_run(returns) qui rend la longueur de la plus longue suite "
        "de rendements strictement positifs."
    ),
    "rules": ["Une liste vide rend 0."],
    "signature": "longest_up_run(returns: list) -> int",
    "imports": [],
    "example_tests": (
        "def test_une_serie():\n    assert longest_up_run([0.1, 0.2, -0.1, 0.3]) == 2\n\n\n"
        "def test_vide():\n    assert longest_up_run([]) == 0\n"
    ),
    "solution": (
        "def longest_up_run(returns):\n    best = run = 0\n    for r in returns:\n"
        "        run = run + 1 if r > 0 else 0\n        best = max(best, run)\n    return best\n"
    ),
    "difficulty": "easy",
    "time_limit_minutes": 10,
}


def test_une_variante_differente_n_a_aucun_probleme_de_copie():
    assert pv.copy_problems(SOURCE, GOOD) == []


def test_une_variante_qui_reprend_le_titre_la_fonction_ou_la_consigne_est_refusee():
    copied = {
        **GOOD,
        "title": "fusionner deux carnets d’ordres",
        "signature": "merge_books(bids: list, asks: list) -> list",
        "statement": (
            "Voici : on reçoit deux tables d'ordres, les achats et les ventes, à fusionner."
        ),
    }
    assert pv.copy_problems(SOURCE, copied) == [
        "titre repris de l'exercice d'origine",
        "même fonction que l'exercice d'origine (merge_books)",
        # Jamais les mots de l'exercice d'origine dans ce que le script affiche.
        "consigne reprise de l'exercice d'origine (6 mots de suite)",
    ]


def test_une_variante_incomplete_est_refusee_avec_ce_qui_manque():
    assert pv.shape_problems(
        {**GOOD, "signature": "pas une signature", "example_tests": "assert True"}
    ) == [
        "signature illisible",
        "aucun test d'exemple (def test_…)",
    ]
    assert pv.shape_problems({k: v for k, v in GOOD.items() if k != "solution"}) == [
        "pas de solution de référence"
    ]


def test_une_variante_jouable_passe_la_verification():
    assert pv.verify(GOOD) == []


def test_une_solution_fausse_ou_des_tests_qui_passent_sans_rien_coder_sont_refuses():
    wrong = {**GOOD, "solution": "def longest_up_run(returns):\n    return 0\n"}
    assert pv.verify(wrong) == ["la solution du modèle ne passe pas ses tests (failed)"]
    empty = {**GOOD, "example_tests": "def test_rien():\n    assert True\n"}
    assert pv.verify(empty) == ["les tests passent sans rien coder"]


def test_le_code_du_modele_tourne_sans_les_secrets_de_l_environnement(monkeypatch):
    # Le script charge les clés du compte dans son environnement : le code écrit par le modèle,
    # exécuté pour la vérification, ne doit jamais les voir.
    monkeypatch.setenv("KAIRO_TEST_SECRET", "ne-doit-pas-fuir")
    leaky = {
        **GOOD,
        "signature": "leak() -> str",
        "solution": "import os\n\ndef leak():\n    return os.environ.get('KAIRO_TEST_SECRET')\n",
        "example_tests": "def test_rien_ne_fuit():\n    assert leak() is None\n",
    }
    assert pv.verify(leaky) == []


def test_la_reponse_du_modele_se_lit_meme_entouree_de_texte():
    text = (
        "Voici l'exercice :\n```json\n"
        + json.dumps(GOOD, ensure_ascii=False)
        + "\n```\nBon entraînement."
    )
    assert pv.parse_answer(text)["title"] == GOOD["title"]


class FakeClient:
    model = "fake-model"

    def __init__(self, answers):
        self.answers = list(answers)
        self.calls = 0

    def complete(self, system, user, max_out=4096, schema=None):
        self.calls += 1
        return json.dumps(self.answers.pop(0), ensure_ascii=False)


def test_le_generateur_reessaie_une_copie_puis_garde_la_variante_jouable():
    copy = {**GOOD, "title": SOURCE["title"]}
    client = FakeClient([copy, GOOD])
    made = pv.generate(SOURCE, client, attempts=2)
    assert client.calls == 2
    assert made.variant is not None and made.variant["title"] == GOOD["title"]
    assert "solution" not in made.variant  # la solution n'est jamais gardée
    assert made.problems == ["essai 1 : titre repris de l'exercice d'origine"]


def test_le_generateur_rend_les_raisons_quand_rien_ne_tient():
    client = FakeClient([{**GOOD, "solution": "def longest_up_run(returns):\n    return 0\n"}] * 2)
    made = pv.generate(SOURCE, client, attempts=2)
    assert made.variant is None
    assert made.problems == [
        "essai 1 : la solution du modèle ne passe pas ses tests (failed)",
        "essai 2 : la solution du modèle ne passe pas ses tests (failed)",
    ]


# Même texte que `starterOf` de l'app (témoin : `prep-catalog.test.mts`).
STARTER = "import pandas as pd\n\n\ndef f(x):\n    # Ton code ici\n    raise NotImplementedError\n"


def test_le_code_de_depart_est_celui_que_l_app_montre():
    assert pv.starter({"imports": ["import pandas as pd"], "signature": "f(x)"}) == STARTER
