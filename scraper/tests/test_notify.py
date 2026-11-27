"""Le résumé du jour côté scraper : le jeton « Ne plus recevoir » (vecteur partagé avec l'app),
les en-têtes envoyés à Resend, et les faits d'une ligne lus dans ce qu'écrit le classement.

Le rendu complet de l'e-mail et ses règles : tests/test_alerts.py."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace

import alerts
from notify import facts, unsubscribe
from scoring import feasibility

SECRET = "secret-de-test"
USER = "6b1f8f3e-2d1c-4a6b-9c1e-1f2a3b4c5d6e"
NOW = datetime(2026, 11, 24, 8, 15, tzinfo=UTC)
# Même vecteur que app/src/lib/__tests__/unsubscribe.test.mts : s'il change d'un côté, l'app
# refuse tous les liens que le scraper signe.
VECTOR = "v1.6b1f8f3e-2d1c-4a6b-9c1e-1f2a3b4c5d6e.20261124.OnrACCaryfEAliyFgdpz12gCdjGnl7Iv"


def test_the_token_is_the_one_the_app_verifies():
    assert unsubscribe.token(SECRET, USER, NOW) == VECTOR


def test_without_a_secret_the_footer_points_to_settings_and_no_header_is_sent(monkeypatch):
    monkeypatch.delenv("KAIRO_UNSUB_SECRET", raising=False)
    link, headers = unsubscribe.links("https://app.example", USER, NOW)
    assert link == "https://app.example/reglages#email-du-jour"
    assert headers == {}


def test_with_a_secret_the_footer_and_the_one_click_headers_carry_the_same_token(monkeypatch):
    monkeypatch.setenv("KAIRO_UNSUB_SECRET", SECRET)
    link, headers = unsubscribe.links("https://app.example", USER, NOW)
    assert link == f"https://app.example/desinscription?t={VECTOR}"
    assert headers == {
        "List-Unsubscribe": f"<https://app.example/api/alerts/unsubscribe?t={VECTOR}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }


class _Response:
    def raise_for_status(self) -> None:
        return None


def _stub_selection(monkeypatch, offer: dict) -> list[dict]:
    """Une offre à annoncer, une adresse, aucun marquage réel ; rend la liste des envois."""
    monkeypatch.setattr(alerts, "candidates", lambda *_a: [offer])
    monkeypatch.setattr(alerts, "known", lambda *_a: set())
    monkeypatch.setattr(alerts, "triaged", lambda *_a: set())
    monkeypatch.setattr(alerts, "recipient", lambda _c: "ada@example.com")
    monkeypatch.setattr(alerts.personal, "mark", lambda *_a, **_k: None)
    monkeypatch.setattr(alerts, "app_url", lambda: "https://app.example")
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    sent: list[dict] = []
    monkeypatch.setattr(
        alerts.httpx, "post", lambda *_a, **kw: sent.append(kw["json"]) or _Response()
    )
    return sent


OFFER = {
    "id": "o1", "title": "SWE Intern", "company": "Acme", "location": "Zurich", "score": 91,
    "score_reason": "", "url": "https://jobs.example/1", "deadline": None, "cluster_key": "",
}  # fmt: skip


def test_the_mail_leaves_with_the_one_click_unsubscribe_headers(monkeypatch):
    monkeypatch.setenv("KAIRO_UNSUB_SECRET", SECRET)
    sent = _stub_selection(monkeypatch, OFFER)
    client = SimpleNamespace(kairo_user_id=USER)
    assert alerts.send_alerts(client, 75, now=NOW, log=lambda _m: None) == (1, [])
    assert sent[0]["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert f"/api/alerts/unsubscribe?t={VECTOR}>" in sent[0]["headers"]["List-Unsubscribe"]
    assert f"/desinscription?t={VECTOR}" in sent[0]["html"]


def test_without_a_secret_the_mail_leaves_without_headers(monkeypatch):
    monkeypatch.delenv("KAIRO_UNSUB_SECRET", raising=False)
    sent = _stub_selection(monkeypatch, OFFER)
    client = SimpleNamespace(kairo_user_id=USER)
    assert alerts.send_alerts(client, 75, now=NOW, log=lambda _m: None) == (1, [])
    assert "headers" not in sent[0]
    assert "https://app.example/reglages#email-du-jour" in sent[0]["text"]


# Faits d'une ligne. La phrase de lieu est écrite par le classement (`feasibility._place`) :
# les tests la font écrire par lui, pour qu'un changement de gabarit casse ici et pas en silence.


def _place_note(countries: list[str], seeker: feasibility.Seeker, sponsor: str | None = None):
    signals = {"countries": countries, **({"sponsor": sponsor} if sponsor else {})}
    _factor, note, flags = feasibility._place(signals, seeker)  # noqa: SLF001 — gabarit lu
    return f"{note} · intérêt 88 — python (rank-v7)", flags


SWISS = feasibility.Seeker(work=frozenset({"CH"}), visa=frozenset({"US", "DE"}))


def test_a_country_without_visa_is_read_from_the_ranking_sentence():
    reason, flags = _place_note(["CH"], SWISS)
    assert facts.visa_of(reason, flags) == ("Suisse", "sans")


def test_a_visa_country_is_read_with_the_need_the_ranking_flagged():
    reason, flags = _place_note(["US"], SWISS)
    assert facts.visa_of(reason, flags) == ("États-Unis", "à obtenir")
    reason, flags = _place_note(["DE"], SWISS, sponsor="offered")
    assert facts.visa_of(reason, flags) == ("Allemagne", "sponsorisé")


def test_a_country_out_of_reach_says_nothing_about_a_visa():
    reason, flags = _place_note(["JP"], SWISS)
    assert facts.visa_of(reason, flags) is None


def test_the_sentence_says_kind_period_visa_and_target_without_the_raw_reason():
    reason, flags = _place_note(["US"], SWISS)
    offer = {
        "kind": "internship",
        "title": "Quant Research Intern, Summer 2027",
        "score_reason": reason,
        "rank_flags": [*flags, "entreprise:cible", "eligibilite:à-vérifier"],
    }
    said = facts.sentence_of(offer)
    assert said == (
        "Stage d'été 2027, visa à obtenir pour les États-Unis, dans tes entreprises cibles ;"
        " vérifie que l'annonce t'est ouverte."
    )
    assert "intérêt" not in said and "rank-v7" not in said


def test_an_offer_without_facts_is_said_plainly():
    assert facts.sentence_of({"kind": None, "title": "Analyst"}) == "Offre."
    assert facts.period_of("Off-cycle Trader") == "hors été"
    assert facts.period_of("Analyst") is None


def test_a_city_is_written_only_when_it_is_sure():
    assert facts.city_of("Switzerland, Zurich") == "Zurich"
    assert facts.city_of("Cambridge, ENG, GB") == "Cambridge"
    assert facts.city_of("東京") is None
    assert facts.city_of("") is None and facts.city_of(None) is None


def test_the_country_takes_its_french_article():
    assert facts.with_article("Suisse") == "la Suisse"
    assert facts.with_article("Allemagne") == "l'Allemagne"
    assert facts.with_article("Royaume-Uni") == "le Royaume-Uni"
    assert facts.with_article("États-Unis") == "les États-Unis"
    assert facts.with_article("Israël") == "Israël"
    assert facts.with_article("Atlantide") is None
