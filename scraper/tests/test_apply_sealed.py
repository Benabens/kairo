"""Chiffrement des réponses sensibles du profil candidat (apply/sealed.py)."""

from __future__ import annotations

import base64

import pytest

from apply import sealed

KEY = bytes(range(32))
ALICE = "11111111-1111-4111-8111-111111111111"
BOB = "22222222-2222-4222-8222-222222222222"
ANSWERS = {"eeo": {"gender": "Decline to self-identify"}, "work_authorization": {"CH": "yes"}}
# Vecteur commun avec app/src/lib/__tests__/sealed.test.mts : clé 00..1f, nonce 12 × 0x07,
# user_id ALICE, clair {"eeo":{"gender":"Female"}}.
VECTOR = "v1.BwcHBwcHBwcHBwcH.dEjDOQAt7dS9v3Tl7jWR6YNmrVHOkux4kt58h3lYOGCYvhQO4we2EgsP5oRp"


def test_sealed_answers_come_back_for_their_user():
    token = sealed.seal(ANSWERS, ALICE, KEY)
    assert sealed.unseal(token, ALICE, KEY) == ANSWERS


def test_the_sealed_text_shows_nothing_of_the_answers():
    token = sealed.seal(ANSWERS, ALICE, KEY)
    assert "Decline" not in token
    assert "Decline" not in base64.urlsafe_b64decode(token.split(".")[2] + "==").decode("latin-1")
    assert sealed.seal(ANSWERS, ALICE, KEY) != token  # nonce neuf à chaque écriture


def test_a_sealed_text_copied_to_another_account_does_not_open():
    token = sealed.seal(ANSWERS, ALICE, KEY)
    with pytest.raises(sealed.SealError):
        sealed.unseal(token, BOB, KEY)


def test_a_wrong_key_or_an_altered_text_does_not_open_and_says_nothing():
    token = sealed.seal(ANSWERS, ALICE, KEY)
    with pytest.raises(sealed.SealError):
        sealed.unseal(token, ALICE, bytes(32))
    head, nonce, body = token.split(".")
    flipped = body[:-2] + ("AA" if body[-2:] != "AA" else "BB")
    with pytest.raises(sealed.SealError) as err:
        sealed.unseal(f"{head}.{nonce}.{flipped}", ALICE, KEY)
    assert body not in str(err.value)


def test_the_format_is_the_one_shared_with_the_app():
    assert sealed.seal({"eeo": {"gender": "Female"}}, ALICE, KEY, nonce=b"\x07" * 12) == VECTOR
    assert sealed.unseal(VECTOR, ALICE, KEY) == {"eeo": {"gender": "Female"}}


def test_the_key_must_be_32_bytes_of_base64():
    assert sealed.load_key(base64.b64encode(KEY).decode()) == KEY
    for bad in ("", "pas du base64 !", base64.b64encode(b"trop court").decode()):
        with pytest.raises(sealed.SealError):
            sealed.load_key(bad)
