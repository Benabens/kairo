"""Le plafond de candidatures qu'un employeur énonce dans son annonce (« you may submit a
maximum of 2 applications ») — test réel du 13/10 : les 4 offres Millennium étaient dans la
file « À envoyer » alors que l'employeur en accepte 2.

Les phrases sont celles du catalogue de prod, relevées le 13/10/2026 (lecture seule). La règle
du projet : rien d'inventé — un plafond ne s'écrit qu'avec la phrase de l'annonce, mot pour
mot ; dans le doute (fenêtre de temps, total composé, autre sens), rien.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

import apply_limits
from apply_limits import Limit, extract

FIXTURES = Path(__file__).parent / "fixtures" / "boards" / "eightfold"

MILLENNIUM = (
    "<p>2027 Quantitative Research Intern - Paris</p><p></p><p>If you are interested in more "
    "than one business or office location, you may submit a maximum of 2 applications.</p>"
    "<p>  </p><p><b>Job Title</b></p>"
)


def test_the_millennium_posting_states_two_applications_with_its_own_sentence() -> None:
    assert extract(MILLENNIUM) == Limit(
        2,
        "If you are interested in more than one business or office location, you may submit "
        "a maximum of 2 applications.",
    )


def test_the_recorded_millennium_posting_is_read_the_same_way() -> None:
    """L'annonce réellement enregistrée par le connecteur (réponse de l'API Eightfold)."""
    recorded = json.loads((FIXTURES / "mlp_job_755957778850.json").read_text(encoding="utf-8"))
    found = extract(recorded["job_description"])
    assert found is not None and found.max == 2
    # Le vrai texte porte des espaces insécables entre ces mots : la citation les garde tels
    # quels (elle se vérifie mot pour mot), la lecture ne s'y arrête pas.
    assert "\xa0" in found.quote
    assert " ".join(found.quote.split()).endswith("you may submit a maximum of 2 applications.")
    assert found.quote in recorded["job_description"]


@pytest.mark.parametrize(
    ("sentence", "expected"),
    [
        # Brown Brothers Harriman
        ("**Candidates should submit applications for a maximum of two positions.", 2),
        # ByteDance, TikTok
        (
            "Candidates may apply to a maximum of two positions across Our Company and its "
            "affiliates globally.",
            2,
        ),
        # World Bank Group
        ("Note: Please limit your applications to a maximum of three positions.", 3),
    ],
)
def test_limits_stated_without_a_time_window_are_read(sentence: str, expected: int) -> None:
    found = extract(f"About the role. {sentence} We look forward to it.")
    assert found is not None
    assert found.max == expected
    assert found.quote in sentence  # mot pour mot, jamais reformulée


@pytest.mark.parametrize(
    "sentence",
    [
        # Coinbase, Figma, Optiver, Salesforce : un plafond PAR PÉRIODE. Le tenir demanderait
        # les dates d'envoi ; le lire comme un plafond tout court bloquerait à tort.
        "Application Limit: Candidates may submit a maximum of 3 applications "
        "within a 6-month period.",
        "These limits apply to all roles: Candidates may submit up to 5 applications "
        "during any rolling 30-day period.",
        "Applicants may submit up to three application per calendar year across all open roles.",
        "To get the best candidate experience, please consider applying for a maximum of "
        "3 roles within 12 months.",
        # Thales : un total composé (1 + 3), pas « 3 ».
        "You can apply for one primary role and up to 3 additional roles.",
        # Marotta Controls : rien à voir avec des candidatures.
        "The Engineering Intern may be required to lift and/or move items weighing up to "
        "20 pounds This position will be on-site.",
        # Ce que l'employeur recrute, pas ce que la personne peut envoyer.
        "Apply now! We are hiring for up to 5 positions in Zurich.",
        "You will manage a maximum of 3 applications in production.",
        # Un nombre qui n'en est pas un, ou hors de toute vraisemblance.
        "You may submit a maximum of 250 applications.",
        "You may submit a maximum of 0 applications.",
    ],
)
def test_in_doubt_nothing_is_read(sentence: str) -> None:
    assert extract(f"About the role. {sentence} More text.") is None


def test_no_text_no_limit() -> None:
    assert extract(None) is None
    assert extract("") is None
    assert extract("A plain posting without any such sentence.") is None


def test_the_quote_is_always_a_verbatim_slice_of_the_posting() -> None:
    """La citation se vérifie : elle est dans le texte tel qu'il est en base, sans balise."""
    for text in (
        MILLENNIUM,
        "x\nCandidates may apply to a maximum of two positions across Our Company.\ny",
    ):
        found = extract(text)
        assert found is not None
        assert found.quote in text
        assert "<" not in found.quote and ">" not in found.quote and "\n" not in found.quote
        assert len(found.quote) <= apply_limits.MAX_QUOTE


def test_a_sentence_too_long_to_quote_is_not_cut_it_is_dropped() -> None:
    """Une citation coupée ne se vérifierait plus mot pour mot : plutôt rien."""
    long = "you may submit a maximum of 2 applications " + ("and so on " * 60) + "."
    assert extract(long) is None


class FakeTable:
    def __init__(self, log: list, fail: bool) -> None:
        self.log, self.fail, self.payload, self.filters = log, fail, None, {}

    def update(self, payload):
        self.payload = payload
        return self

    def eq(self, column, value):
        self.filters[column] = value
        return self

    def is_(self, column, value):
        self.filters[column] = value
        return self

    def execute(self):
        if self.fail:
            raise RuntimeError("column opportunity.apply_limit does not exist")
        self.log.append((self.filters, self.payload))


class FakeClient:
    def __init__(self, fail: bool = False) -> None:
        self.log: list = []
        self.fail = fail

    def table(self, name: str) -> FakeTable:
        assert name == "opportunity"
        return FakeTable(self.log, self.fail)


def test_the_scan_writes_the_limit_of_each_posting_that_states_one_and_only_those() -> None:
    client = FakeClient()
    rows = [
        {"dedupe_hash": "h-mlp", "description": MILLENNIUM},
        {"dedupe_hash": "h-plain", "description": "Nothing here."},
        {"dedupe_hash": "h-empty", "description": None},
    ]
    assert apply_limits.sync(client, rows) == 1
    assert client.log == [
        (
            {"dedupe_hash": "h-mlp", "added_by": "null"},
            {
                "apply_limit": 2,
                "apply_limit_quote": "If you are interested in more than one business or office "
                "location, you may submit a maximum of 2 applications.",
            },
        )
    ]


def test_before_the_migration_the_scan_goes_on(capsys) -> None:
    """Colonne absente (migration 111 pas encore appliquée) : l'ingestion ne s'arrête pas."""
    assert (
        apply_limits.sync(FakeClient(fail=True), [{"dedupe_hash": "h", "description": MILLENNIUM}])
        == 0
    )
    assert "plafonds de candidatures" in capsys.readouterr().out
