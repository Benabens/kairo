"""Le délai de recandidature qu'un employeur énonce dans son annonce — idée de Ben (16 et
20/10) : « si on ne peut postuler que tous les 6 mois, là ça fait 6 mois, c'est bon ».

Les phrases sont celles du catalogue de prod, relevées le 20/10/2026 (lecture seule). La règle
du projet : rien d'inventé — un délai ne s'écrit qu'avec la phrase de l'annonce, mot pour mot.
Une règle de saison (« one application per role each year ») n'a pas de date : elle s'écrit
sans délai, la personne juge.
"""

from __future__ import annotations

import pytest

import reapply_delays
from reapply_delays import Reapply, extract

OPTIVER = (
    "<p><strong>*Optiver has a global application re-apply policy for our intern and graduate "
    "roles. If you have completed an online assessment or interviewed for a quantitative "
    "graduate or internship role at any Optiver location in the past 8 months, please note that "
    "you are not yet eligible to reapply. We welcome you to re-apply after the 8-month cool off "
    "period.</strong></p>"
)
FIGMA = (
    "<p>Candidates may not reapply to the same role while an application is active or within 90 "
    "days of receiving a rejection.</p>"
)
IMC = (
    "<p>Please note:&nbsp;If you have already applied for this position during the current "
    "recruitment season and were not selected, you may reapply when the next recruitment season "
    "begins in Summer 2027.</p>"
)


def test_optiver_states_eight_months_with_the_sentence_that_says_when_it_applies() -> None:
    assert extract(OPTIVER) == Reapply(
        "P8M",
        "If you have completed an online assessment or interviewed for a quantitative graduate "
        "or internship role at any Optiver location in the past 8 months, please note that you "
        "are not yet eligible to reapply.",
    )


def test_figma_states_ninety_days_after_a_rejection() -> None:
    assert extract(FIGMA) == Reapply(
        "P90D",
        "Candidates may not reapply to the same role while an application is active or within "
        "90 days of receiving a rejection.",
    )


def test_a_season_rule_has_no_date_and_its_quote_starts_after_the_html_noise() -> None:
    found = extract(IMC)
    assert found == Reapply(
        None,
        "If you have already applied for this position during the current recruitment season "
        "and were not selected, you may reapply when the next recruitment season begins in "
        "Summer 2027.",
    )
    assert found.quote in IMC


@pytest.mark.parametrize(
    ("text", "wait"),
    [
        ("You can reapply after 6 months.", "P6M"),
        ("Unsuccessful candidates may re-apply after twelve months.", "P12M"),
        ("Please wait at least 3 months before reapplying to Acme.", "P3M"),
        ("You will be able to reapply after a 6-month cooling-off period.", "P6M"),
        ("You may re-apply after one year.", "P1Y"),
        ("If you applied to Acme in the last 12 months, you are not eligible to reapply.", "P12M"),
        ("Candidates can reapply 4 weeks after receiving a decision.", "P4W"),
        ("Vous pourrez postuler à nouveau après un délai de 6 mois.", "P6M"),
        ("Un délai de 12 mois est requis avant toute nouvelle candidature.", "P12M"),
    ],
)
def test_a_delay_reads_in_days_weeks_months_or_years(text: str, wait: str) -> None:
    found = extract(f"<p>{text}</p>")
    assert found is not None and found.wait == wait
    assert found.quote == text


@pytest.mark.parametrize(
    "text",
    [
        # IMC, Optiver
        "You may submit one application per role each year.",
        "*We accept one application per role per year",
        # Maven Securities
        "We can only accept one application per candidate per recruitment cycle, so please "
        "ensure you apply to the role you are most interested in.",
        "We accept only one application per candidate, per recruitment cycle.",
        # Deutsche Bank
        "**Please note you may only make ONE application per recruitment season in the UK.",
        # Deloitte
        "We operate a strict one application per year policy across our Early Careers "
        "opportunities.",
        # Optiver
        "If you have previously applied to this position during this season and have been "
        "unsuccessful, you can reapply once the next recruitment season begins in 2027.",
        # Anthropic (une suggestion : citée, jamais tenue pour une date)
        "You are also welcome to reapply as you gain more experience, but we suggest only "
        "reapplying once per year.",
        "Une seule candidature par saison de recrutement est acceptée.",
    ],
)
def test_a_season_rule_is_quoted_without_a_date(text: str) -> None:
    found = extract(f"<p>{text}</p>")
    assert found is not None and found.wait is None
    assert found.quote == text.lstrip("*")


@pytest.mark.parametrize(
    "text",
    [
        # Un plafond sans période n'est pas un délai (Point72, Pinterest) : apply_limits.py le lit.
        "Please note, you may only submit one application to the Academy program globally.",
        "Please only apply once within the USA or Canada as multiple applications may delay us.",
        # Une durée qui ne parle pas de recandidater.
        "We keep your data for 24 months from your last application activity, then delete it.",
        "The internship lasts 6 months and starts in July.",
        "Option to buy or sell up to 5 days of annual leave once per year.",
        "If you are passionate about inventing, developing, reapplying, and delivering processes.",
        # Une réponse sous 6 semaines n'est pas un délai de recandidature.
        "We will get back to you within 6 weeks of your application; you can reapply anytime.",
        # Hors bornes : rien plutôt qu'un chiffre absurde.
        "You can reapply after 40 years.",
    ],
)
def test_in_doubt_nothing(text: str) -> None:
    assert extract(f"<p>{text}</p>") is None


def test_the_longest_delay_wins_over_a_season_rule_in_the_same_posting() -> None:
    both = IMC + FIGMA
    assert extract(both).wait == "P90D"


class FakeTable:
    def __init__(self, log: list, fail: bool | str) -> None:
        self.log = log
        self.fail = fail
        self.filters: dict = {}
        self.payload: dict | None = None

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
        if self.fail is True:
            raise RuntimeError("column opportunity.reapply_quote does not exist")
        if self.fail and self.filters.get("dedupe_hash") == self.fail:
            raise RuntimeError("Délai refusé : sa citation n'est pas dans le texte")
        self.log.append((self.filters, self.payload))


class FakeClient:
    def __init__(self, fail: bool | str = False) -> None:
        self.log: list = []
        self.fail = fail

    def table(self, name: str) -> FakeTable:
        assert name == "opportunity"
        return FakeTable(self.log, self.fail)


def test_the_scan_writes_the_rule_of_each_posting_that_states_one_and_only_those() -> None:
    client = FakeClient()
    rows = [
        {"dedupe_hash": "h-figma", "description": FIGMA},
        {"dedupe_hash": "h-plain", "description": "Nothing here."},
        {"dedupe_hash": "h-empty", "description": None},
    ]
    assert reapply_delays.sync(client, rows) == 1
    assert client.log == [
        (
            {"dedupe_hash": "h-figma", "added_by": "null"},
            {
                "reapply_wait": "P90D",
                "reapply_quote": "Candidates may not reapply to the same role while an "
                "application is active or within 90 days of receiving a rejection.",
            },
        )
    ]


def test_before_the_migration_the_scan_goes_on(capsys) -> None:
    """Colonnes absentes (migration 151 pas encore appliquée) : l'ingestion ne s'arrête pas."""
    client = FakeClient(fail=True)
    assert reapply_delays.sync(client, [{"dedupe_hash": "h", "description": FIGMA}]) == 0
    assert "délais de recandidature" in capsys.readouterr().out


def test_one_posting_the_base_refuses_does_not_stop_the_others(capsys) -> None:
    client = FakeClient(fail="h-refused")
    rows = [
        {"dedupe_hash": "h-refused", "description": FIGMA},
        {"dedupe_hash": "h-ok", "description": OPTIVER},
    ]
    assert reapply_delays.sync(client, rows) == 1
    assert [filters["dedupe_hash"] for filters, _ in client.log] == ["h-ok"]
    assert "1 refusée" in capsys.readouterr().out
