"""La date et l'heure qu'un message de recruteur donne — calculées par le code dans les mots
cités, jamais devinées (règle du dépôt : « le calcul ou la question »).

Le modèle ne fait que recopier les mots (« by October 25 at 11:59 PM EST ») ; ici on les lit.
Sans année : la prochaine occurrence à partir du jour de réception. Jour de semaine : le
prochain après la réception (le même jour de semaine que la réception est ambigu : rien).
Format numérique où jour et mois peuvent s'échanger (03/04) : ambigu, rien. Heures dans le
fuseau dit (CET, EST, PT…), sinon dans celui du compte (Europe/Zurich).
"""

from __future__ import annotations

from datetime import UTC, date, datetime

import pytest

from mail.dates import When, duration_of, when_of

# Reçu le mardi 20 octobre 2026 à 10 h à Zurich (8 h UTC).
RECEIVED = datetime(2026, 10, 20, 8, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    ("text", "day"),
    [
        ("by October 25", date(2026, 10, 25)),
        ("before Oct 25th, 2026", date(2026, 10, 25)),
        ("no later than 25 October", date(2026, 10, 25)),
        ("avant le 25 octobre", date(2026, 10, 25)),
        ("d'ici le dimanche 25 oct.", date(2026, 10, 25)),
        ("2026-11-06", date(2026, 11, 6)),
        ("by 25/10/2026", date(2026, 10, 25)),
        ("on 10/25/2026", date(2026, 10, 25)),
        ("by January 5", date(2027, 1, 5)),  # sans année : la prochaine occurrence
        ("within 7 days", date(2026, 10, 27)),
        ("in the next 5 days", date(2026, 10, 25)),
        ("dans les 7 jours", date(2026, 10, 27)),
        ("within one week", date(2026, 10, 27)),
        ("by Friday", date(2026, 10, 23)),
        ("jeudi", date(2026, 10, 22)),
        ("tomorrow", date(2026, 10, 21)),
        ("by end of day today", date(2026, 10, 20)),
        # Le délai donné pour un test (28/10, « tu as une semaine pour faire un HackerRank ») :
        ("You have one week to complete the assessment", date(2026, 10, 27)),
        ("you will have 5 days to complete it", date(2026, 10, 25)),
        ("You'll have 7 days", date(2026, 10, 27)),
        ("tu as une semaine pour le faire", date(2026, 10, 27)),
        ("vous avez 10 jours", date(2026, 10, 30)),
        ("dans un délai de 5 jours ouvrés", date(2026, 10, 27)),
        ("the link expires after 3 days", date(2026, 10, 23)),
        ("within eight days", date(2026, 10, 28)),
        ("within twelve days", date(2026, 11, 1)),
        ("by end of day Friday", date(2026, 10, 23)),  # vendredi, pas le jour de réception
    ],
)
def test_le_jour(text, day):
    got = when_of(text, RECEIVED)
    assert got is not None and got.day == day


@pytest.mark.parametrize(
    "text",
    [
        "03/04/2026",
        "as soon as possible",
        "on Tuesday",
        "in the coming weeks",
        "",
        "October",
        "le 31 février",
        "You have 2 hours to complete the test",  # la durée de l'épreuve, pas un délai
        "You'll have 90 minutes",
        "d'ici 18h",  # une heure du jour sans jour : rien
        "by the end of the week",
    ],
)
def test_rien_quand_ce_n_est_pas_dit(text):
    assert when_of(text, RECEIVED) is None


def test_l_heure_dans_le_fuseau_du_compte():
    got = when_of("on Thursday, October 22 at 2:30 PM", RECEIVED)
    assert got == When(day=date(2026, 10, 22), at=datetime(2026, 10, 22, 12, 30, tzinfo=UTC))
    got = when_of("le 22 octobre à 14h", RECEIVED)
    assert got.at == datetime(2026, 10, 22, 12, 0, tzinfo=UTC)


def test_l_heure_dans_le_fuseau_dit():
    got = when_of("by October 25 at 11:59 PM EST", RECEIVED)
    # 23:59 à New York le 25 (heure d'été encore : EDT, -4) : « EST » = l'heure de New York.
    assert got.at == datetime(2026, 10, 26, 3, 59, tzinfo=UTC)
    assert got.day == date(2026, 10, 25)
    got = when_of("Tuesday 27 October, 9am GMT", RECEIVED)
    assert got.at == datetime(2026, 10, 27, 9, 0, tzinfo=UTC)


def test_dans_72_heures_est_un_instant():
    got = when_of("within 72 hours", RECEIVED)
    assert got.at == datetime(2026, 10, 23, 8, 0, tzinfo=UTC)
    assert got.day == date(2026, 10, 23)
    for text in ("valid for 72 hours", "within 72 hrs", "within 72h", "sous 72h"):
        assert when_of(text, RECEIVED) == got, text


@pytest.mark.parametrize(
    ("text", "minutes"),
    [
        ("The assessment takes 70 minutes", 70),
        ("a 90-minute test", 90),
        ("80 min", 80),
        ("1 hour", 60),
        ("1.5 hours", 90),
        ("1h30", 90),
        ("2 heures", 120),
        ("about an hour", 60),
        ("no time limit", None),
        ("2026", None),
    ],
)
def test_la_duree(text, minutes):
    assert duration_of(text) == minutes


def test_est_et_et_sont_des_mots_francais_pas_un_fuseau():
    got = when_of("le test est à rendre avant le 25 octobre à 23h59", RECEIVED)
    assert got.at == datetime(
        2026, 10, 25, 22, 59, tzinfo=UTC
    )  # 23:59 à Zurich (heure d'hiver ce soir-là)
    got = when_of("le 22 octobre et le 23 octobre", RECEIVED)
    assert got is None  # deux dates : rien
