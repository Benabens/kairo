"""Rapport d'entonnoir (`funnel.py`) : rendu et lecture Stripe, sans réseau."""

from __future__ import annotations

import io
import json
import urllib.error
from datetime import date

import funnel

WEEK = {
    "semaine": "2026-11-30",
    "inscrits": 10,
    "profil_rempli": 8,
    "abonnes": 3,
    "offre_notee": 3,
    "offre_retenue": 2,
    "candidature": 2,
    "assistant_connecte": 1,
    "payants_aujourd_hui": 3,
    "resilies": 0,
}


def test_render_gives_counts_and_rates_from_signups():
    out = funnel.render({"depuis": "2026-09-01", "semaines": [WEEK]})
    assert "80 %" in out and "30 %" in out and "10 %" in out
    assert "@" not in out


def test_render_says_when_nobody_signed_up():
    assert "Aucune inscription" in funnel.render({"depuis": "2026-09-01", "semaines": []})


class Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def test_stripe_checkout_counts_sessions_without_any_address():
    pages = [
        {
            "data": [
                {"id": "cs_1", "status": "complete", "customer_details": {"email": "x@y.z"}},
                {"id": "cs_2", "status": "expired"},
            ],
            "has_more": True,
        },
        {"data": [{"id": "cs_3", "status": "expired"}], "has_more": False},
    ]
    seen = []

    def opener(req, timeout):
        seen.append(req.full_url)
        return Resp(json.dumps(pages[len(seen) - 1]).encode())

    out = funnel.stripe_checkout(date(2026, 11, 1), "rk_test_x", opener=opener)
    assert "3 ouvertes" in out and "1 payées" in out and "2 abandonnées" in out
    assert "x@y.z" not in out
    assert "starting_after=cs_2" in seen[1]


def test_stripe_checkout_says_when_the_key_cannot_read():
    def opener(req, timeout):
        raise urllib.error.HTTPError(req.full_url, 403, "no", {}, None)

    assert "HTTP 403" in funnel.stripe_checkout(date(2026, 11, 1), "rk", opener=opener)
    assert "pas de clé" in funnel.stripe_checkout(date(2026, 11, 1), None)
