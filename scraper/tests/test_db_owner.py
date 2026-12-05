"""db.owner_id : une base coupée n'est pas un « compte inconnu ».

Bug du 30/11-05/12 : Supabase en 402 (`exceed_egress_quota`), `kairo_owner_id()` refusé, l'erreur
avalée, repli sur ALLOWED_EMAIL absent → `personal.NoAccount` « compte inconnu » dans le scan et la
passe saison. L'e-mail d'échec nommait une variable manquante au lieu de la base coupée.
"""

from __future__ import annotations

import os
import unittest
from unittest import mock

from postgrest.exceptions import APIError

import db
import personal


class _Rpc:
    def __init__(self, outcome: object) -> None:
        self.outcome = outcome

    def execute(self) -> object:
        if isinstance(self.outcome, BaseException):
            raise self.outcome
        return mock.Mock(data=self.outcome)


class _Client:
    def __init__(self, outcome: object) -> None:
        self.outcome = outcome

    def rpc(self, name: str, *_a: object, **_k: object) -> _Rpc:
        assert name == "kairo_owner_id"
        return _Rpc(self.outcome)


RESTRICTED = APIError(
    {
        "message": "Service for this project is restricted due to the following violations: "
        "exceed_egress_quota.",
        "code": None,
    }
)


class OwnerId(unittest.TestCase):
    def test_the_database_names_the_owner(self) -> None:
        self.assertEqual(db.owner_id(_Client("u-1")), "u-1")

    def test_a_restricted_database_is_said_not_hidden(self) -> None:
        with (
            mock.patch.dict(os.environ, {"ALLOWED_EMAIL": ""}),
            self.assertRaises(db.DatabaseUnavailable) as ctx,
        ):
            db.owner_id(_Client(RESTRICTED))
        self.assertIn("exceed_egress_quota", str(ctx.exception))

    def test_a_network_failure_is_not_an_unknown_account_either(self) -> None:
        with self.assertRaises(db.DatabaseUnavailable):
            db.owner_id(_Client(ConnectionError("dns")))

    def test_only_a_missing_function_falls_back_to_the_address(self) -> None:
        missing = APIError({"message": "Could not find the function", "code": "PGRST202"})
        with (
            mock.patch("scoring.routing.owner_email", return_value="ben@example.org"),
            mock.patch("scoring.routing.user_id_for", return_value="u-2") as by_mail,
        ):
            self.assertEqual(db.owner_id(_Client(missing)), "u-2")
        by_mail.assert_called_once()


class ClientOfARestrictedDatabase(unittest.TestCase):
    """Le client reste créé (les workers continus ont leur propre sommeil sur le 402) et c'est la
    première écriture personnelle qui dit pourquoi elle ne peut pas se faire."""

    def _client(self) -> object:
        env = {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "k"}
        with (
            mock.patch.dict(os.environ, {**env, "KAIRO_USER_EMAIL": ""}),
            mock.patch.object(db, "load_dotenv"),
            mock.patch.object(db, "create_client", side_effect=lambda *a, **k: mock.Mock()),
            mock.patch.object(
                db,
                "owner_id",
                side_effect=db.DatabaseUnavailable("base indisponible : exceed_egress_quota"),
            ),
        ):
            return db.get_client()

    def test_the_client_is_still_built(self) -> None:
        client = self._client()
        self.assertIsNone(client.kairo_user_id)

    def test_the_account_error_names_the_database(self) -> None:
        with self.assertRaises(personal.NoAccount) as ctx:
            personal.user_of(self._client())
        self.assertIn("exceed_egress_quota", str(ctx.exception))
        self.assertNotIn("ALLOWED_EMAIL", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
