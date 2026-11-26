"""L'alerte e-mail : ce qu'elle annonce, ce qu'elle tait, ce qu'elle écrit (règles pures).

Les filtres en base (offres récentes, note corrigée, copies cachées, deux comptes) sont
prouvés à travers un vrai PostgREST par tests/test_alerts_rest.py.
"""

from __future__ import annotations

from html import unescape
from types import SimpleNamespace

import pytest

import alerts

ACME = "acme|software engineer intern|zurich|internship"


def offer(n: int, score: int, key: str = "", **more) -> dict:
    return {
        "id": f"o{n}",
        "title": f"Stage {n}",
        "company": "Acme",
        "location": "Zurich",
        "score": score,
        "score_reason": "",
        "url": f"https://jobs.example/{n}",
        "deadline": None,
        "cluster_key": key,
        **more,
    }


def ids(rows: list[dict]) -> list[str]:
    return [r["id"] for r in rows]


def test_the_same_posting_seen_on_two_sources_is_announced_once_by_its_best_reading():
    fresh, silent = alerts.pick([offer(1, 84, ACME), offer(2, 90, ACME), offer(3, 80)], set())
    assert ids(fresh) == ["o2", "o3"]
    assert ids(silent) == ["o1"]


def test_a_posting_already_announced_under_another_source_stays_silent():
    fresh, silent = alerts.pick([offer(1, 90, ACME), offer(2, 80)], {"o1"})
    assert ids(fresh) == ["o2"]
    assert ids(silent) == ["o1"]


def test_two_offers_too_thin_to_compare_are_two_postings():
    fresh, silent = alerts.pick([offer(1, 90), offer(2, 80, None)], set())
    assert ids(fresh) == ["o1", "o2"]
    assert silent == []


NOW = alerts.datetime(2026, 11, 24, 8, 10, tzinfo=alerts.UTC)


def test_the_mail_lists_five_offers_and_counts_the_others():
    # Objet gardé par Ben (24/11/2026) : N = toutes les offres retenues, même au-delà des lignes.
    offers = [offer(n, 99 - n) for n in range(24)]
    subject, text, body = alerts.build_email(offers, 75, "https://app.example", now=NOW)
    assert subject == "Kairo : 24 nouvelles offres à 75 ou plus"
    assert "Stage 4\n" in text and "Stage 5\n" not in text
    assert "Et 19 autres dans ton Inbox." in text and "Et 19 autres dans ton Inbox." in body
    assert body.count('href="https://app.example/offres/') == 5
    assert "https://app.example/inbox" in text and "https://app.example/inbox" in body
    assert body.count('class="btn"') == 1  # un seul bouton : l'Inbox


def test_each_line_opens_the_offer_in_kairo_never_the_raw_posting():
    _, text, body = alerts.build_email([offer(1, 91)], 75, "https://app.example", now=NOW)
    assert "https://app.example/offres/o1" in text and "https://app.example/offres/o1" in body
    assert "jobs.example" not in text and "jobs.example" not in body


def test_deadlines_of_the_week_come_first_then_the_best_scores():
    offers = [
        offer(1, 98),
        offer(2, 97),
        offer(3, 80, deadline="2026-11-27"),
        offer(4, 79, deadline="2026-11-25"),
        offer(5, 96, deadline="2026-12-20"),  # au-delà de 7 jours : rangée par sa note
        offer(6, 95),
        offer(7, 94),
    ]
    _, text, body = alerts.build_email(offers, 75, "https://app.example", now=NOW)
    order = [line.split(" · ")[1] for line in text.splitlines() if line[:2].isdigit()]
    assert order == ["Stage 4", "Stage 3", "Stage 1", "Stage 2", "Stage 5"]
    assert "Clôture bientôt" in body and "Les mieux notées" in body
    assert "Clôture demain" in text and "Clôture vendredi 27 novembre" in text
    assert "Et 2 autres dans ton Inbox." in text
    assert "les échéances proches d'abord" in text


def test_the_why_sentence_never_announces_deadlines_that_are_not_there():
    _, text, body = alerts.build_email([offer(1, 91)], 75, "https://app.example", now=NOW)
    assert "à ton seuil de 75 ou plus, les mieux notées d'abord." in text
    assert "échéances" not in text and "échéances" not in unescape(body)


def test_titles_lose_the_punctuation_a_source_left_hanging():
    o = {**offer(1, 91), "title": "Software Engineer: Intern Opportunities for Students,"}
    _, text, _ = alerts.build_email([o], 75, "https://app.example", now=NOW)
    assert "91 · Software Engineer: Intern Opportunities for Students\n" in text


def test_without_a_close_deadline_the_mail_has_no_section_labels():
    _, _, body = alerts.build_email([offer(1, 91)], 75, "https://app.example", now=NOW)
    assert "Clôture bientôt" not in body and "Les mieux notées" not in body


def test_the_raw_reason_never_reaches_the_mail_only_a_sentence_from_facts():
    raw = "Suisse : sans visa · intérêt 88 — python, c++ ; seniorité ok (rank-v7)"
    o = offer(1, 91, kind="internship", title="SWE Intern (Summer 2027)", score_reason=raw)
    _, text, body = alerts.build_email([o], 75, "https://app.example", now=NOW)
    said = "Stage d'été 2027, sans visa."
    assert said in text and said in unescape(body)
    assert "rank-v7" not in body and "intérêt" not in body and "python" not in body


def test_the_mail_never_counts_what_it_lists_in_full():
    subject, text, body = alerts.build_email([offer(1, 91)], 75, "https://app.example", now=NOW)
    assert subject == "Kairo : 1 nouvelle offre à 75 ou plus"
    assert "autre" not in text and "autre" not in body


def test_one_offer_left_over_is_said_in_the_singular():
    offers = [offer(n, 99 - n) for n in range(6)]
    _, text, _ = alerts.build_email(offers, 75, "https://app.x", now=NOW)
    assert "Et 1 autre dans ton Inbox." in text


def test_the_mail_says_where_the_threshold_is_set_and_how_to_stop_it():
    _, text, body = alerts.build_email([offer(1, 91)], 75, "https://app.example", now=NOW)
    assert "https://app.example/reglages#email-du-jour" in text
    assert "https://app.example/reglages#email-du-jour" in body
    assert "Ne plus le recevoir" in text and "Ne plus le recevoir" in body
    assert "{{" not in body


def test_a_signed_unsubscribe_link_replaces_the_settings_fallback():
    link = "https://app.example/desinscription?t=v1.x"
    _, text, body = alerts.build_email(
        [offer(1, 91)], 75, "https://app.example", now=NOW, unsubscribe_url=link
    )
    assert f"Ne plus le recevoir : {link}" in text and f'href="{link}"' in body


def test_an_offer_title_cannot_inject_markup_into_the_mail():
    _, _, body = alerts.build_email(
        [offer(1, 91, title="<script>alert(1)</script>")], 75, "https://app.example", now=NOW
    )
    assert "<script>" not in body and "&lt;script&gt;" in body


def test_the_scan_says_so_when_the_day_nears_the_free_mail_quota():
    assert alerts.quota_warning(40, 39) is None
    said = alerts.quota_warning(50, 30)
    assert said is not None
    assert "environ 80 sur 24 h, estimation" in said
    assert "50 alerte(s)" in said and "30 compte(s) connecté(s)" in said
    assert "100 par jour" in said


class _Query:
    """Une requête sur `profile` ; `broken` = ce que la base répond au filtre d'adhésion."""

    def __init__(self, broken: str) -> None:
        self.broken = broken

    def select(self, *_a):
        return self

    def eq(self, column, _value):
        if column == "alert_email":
            raise RuntimeError(self.broken)
        return self

    def limit(self, *_a):
        return self

    def execute(self):
        return SimpleNamespace(data=[{"alert_threshold": 80}])


def _client(broken: str):
    return SimpleNamespace(kairo_user_id="owner-1", table=lambda _name: _Query(broken))


def test_before_the_opt_in_column_exists_only_the_scan_account_is_written_to():
    before = _client("column profile.alert_email does not exist")
    assert alerts.asked(before) == [("owner-1", 80)]


def test_another_database_failure_is_not_mistaken_for_a_missing_column():
    with pytest.raises(RuntimeError, match="timeout"):
        alerts.asked(_client("canceling statement due to statement timeout"))


def test_the_scan_account_is_served_first_and_the_others_take_turns_under_the_cap():
    accounts = [(name, 75) for name in ("a", "b", "me", "c", "d")]
    served = lambda day: [who for who, _ in alerts.turn(accounts, "me", 2, day)]  # noqa: E731
    assert served(0) == ["me", "a", "b", "c", "d"]
    assert served(1) == ["me", "c", "d", "a", "b"]  # ceux qui attendaient hier passent devant
    assert served(2) == ["me", "a", "b", "c", "d"]
    assert alerts.turn([("me", 75)], "me", 2, 5) == [("me", 75)]
    assert alerts.turn([], "me", 2, 5) == []
