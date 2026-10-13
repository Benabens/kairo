"""Le texte des offres de tête : chez qui il manque (règles pures de `head_text`)."""

from __future__ import annotations

import head_text


def row(company: str, score: int, text: str | None = None, source: str = "linkedin") -> dict:
    return {
        "id": f"{company}-{score}",
        "title": "Stage",
        "company": company,
        "source": source,
        "score": score,
        "description": text,
    }


def facts(lines: list[head_text.Employer]) -> list[tuple]:
    return [(line.company, line.offers, line.best, line.direct) for line in lines]


def test_the_offers_without_text_are_grouped_by_employer_the_most_blocking_first():
    head = [
        row("NVIDIA", 88),
        row("MBDA", 92),
        row("Mbda Inc.", 85),  # même employeur : casse et forme juridique ne comptent pas
        row("MBDA", 88),
        row("Acme", 99, "Join the team. You will build services with Python."),
    ]
    assert facts(head_text.missing(head, {"nvidia": 225})) == [
        ("MBDA", 3, 92, 0),
        ("NVIDIA", 1, 88, 225),
    ]


def test_a_blank_description_is_no_text_and_a_short_one_is_a_text():
    head = [row("Alpha", 90, "  \n "), row("Beta", 80, "Stage de six mois."), row("Gamma", 70, "")]
    assert facts(head_text.missing(head, {})) == [("Alpha", 1, 90, 0), ("Gamma", 1, 70, 0)]


def test_an_offer_without_a_usable_company_name_is_still_counted():
    lines = head_text.missing([row("", 81), row("Confidentiel", 80)], {})
    assert sum(line.offers for line in lines) == 2


def test_the_report_says_how_much_of_the_head_a_direct_source_already_reaches():
    head = [row("MBDA", 92), row("MBDA", 88), row("NVIDIA", 88), row("Acme", 99, "Texte.")]
    text = head_text.render(head, head_text.missing(head, {"nvidia": 225}), "internship")
    assert "3 des 4 premières offres (internship) n'ont pas de texte" in text
    assert "par source : linkedin 3" in text
    assert "1 chez un employeur qui a déjà une source directe" in text
    assert "2 chez 1 employeur sans aucune source lisible" in text
    assert text.index("MBDA") < text.index("NVIDIA")


def test_a_head_with_all_its_texts_says_so():
    head = [row("Acme", 99, "Texte.")]
    assert "ont toutes leur texte" in head_text.render(head, head_text.missing(head, {}), "job")
