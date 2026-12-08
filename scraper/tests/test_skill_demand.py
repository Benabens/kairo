"""`skill_demand.py refresh` : le rattrapage des lectures d'offres (migration 242) appelé par
le scan quotidien. Il appelle `opportunity_skill_refresh` par lots jusqu'à épuisement, s'arrête
à son plafond, et ne fait rien (sans rougir) tant que la 242 n'est pas appliquée."""

from __future__ import annotations

import skill_demand


class Missing(Exception):
    code = "PGRST202"


class FakeRpc:
    def __init__(self, client: FakeClient, name: str, args: dict) -> None:
        self.client, self.name, self.args = client, name, args

    def execute(self):
        self.client.calls.append((self.name, self.args))
        if self.client.missing:
            raise Missing("Could not find the function public.opportunity_skill_refresh")
        return type("R", (), {"data": self.client.answers.pop(0)})()


class FakeClient:
    def __init__(self, answers: list[int], missing: bool = False) -> None:
        self.answers, self.missing, self.calls = answers, missing, []

    def rpc(self, name: str, args: dict) -> FakeRpc:
        return FakeRpc(self, name, args)


def test_le_rattrapage_lit_par_lots_jusqu_a_un_lot_incomplet() -> None:
    client = FakeClient([2000, 2000, 731])
    assert skill_demand.refresh(client, batch=2000, max_batches=10) == 4731
    assert client.calls == [("opportunity_skill_refresh", {"p_limit": 2000})] * 3


def test_le_rattrapage_s_arrete_a_son_plafond() -> None:
    client = FakeClient([2000] * 5)
    assert skill_demand.refresh(client, batch=2000, max_batches=3) == 6000
    assert len(client.calls) == 3


def test_sans_la_242_rien_n_est_lu_et_rien_ne_rougit() -> None:
    client = FakeClient([], missing=True)
    assert skill_demand.refresh(client, batch=2000, max_batches=3) is None
    assert len(client.calls) == 1
