"""Le contrat du mode sobre (sober.py, docs/egress.md § Garde-fou) : variable d'abord, base au plus
toutes les 30 min, 402 = sobre, sinon le dernier état connu gardé sur disque. Sans réseau."""

from __future__ import annotations

import pytest

import sober


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


class Refused(Exception):
    def __init__(self, code=None, message="", details="") -> None:
        super().__init__(message)
        self.code, self.message, self.details = code, message, details


@pytest.fixture(autouse=True)
def _isolated(tmp_path, monkeypatch):
    monkeypatch.setenv("KAIRO_SOBER_CACHE", str(tmp_path / "sober.json"))
    monkeypatch.delenv("KAIRO_SOBER_MODE", raising=False)
    sober.reset_memo()
    yield
    sober.reset_memo()


def reader(*values):
    calls = []

    def read(_client):
        calls.append(1)
        v = values[min(len(calls), len(values)) - 1]
        if isinstance(v, BaseException):
            raise v
        return v

    return read, calls


def test_la_variable_l_emporte_sur_la_base() -> None:
    read, calls = reader(False)
    assert sober.sober_mode(object(), read=read, env={"KAIRO_SOBER_MODE": "1"}) is True
    assert sober.sober_mode(object(), read=read, env={"KAIRO_SOBER_MODE": "off"}) is False
    assert calls == []


def test_la_base_est_relue_au_plus_toutes_les_trente_minutes() -> None:
    clock, (read, calls) = Clock(), reader(False, True)
    assert sober.sober_mode(object(), read=read, clock=clock, env={}) is False
    clock.t += 1799
    assert sober.sober_mode(object(), read=read, clock=clock, env={}) is False
    assert len(calls) == 1
    clock.t += 2
    assert sober.sober_mode(object(), read=read, clock=clock, env={}) is True
    assert len(calls) == 2


@pytest.mark.parametrize(
    "exc",
    [
        Refused(code=402, message="JSON could not be generated"),  # corps non JSON (postgrest)
        Refused(message="Payment Required"),
        Refused(message="Service restricted: exceed_egress_quota"),
    ],
)
def test_un_refus_402_vaut_mode_sobre(exc) -> None:
    read, _ = reader(exc)
    assert sober.sober_mode(object(), read=read, env={}) is True


def test_base_injoignable_le_dernier_etat_connu_sur_disque() -> None:
    clock = Clock()
    read, _ = reader(True)
    assert sober.sober_mode(object(), read=read, clock=clock, env={}) is True
    sober.reset_memo()  # un autre processus, plus tard
    read, _ = reader(ConnectionError("réseau"))
    assert sober.sober_mode(object(), read=read, clock=clock, env={}) is True


def test_rien_de_connu_et_base_injoignable_faux() -> None:
    read, _ = reader(ConnectionError("réseau"))
    assert sober.sober_mode(object(), read=read, env={}) is False


def test_sans_client_le_fichier_seul() -> None:
    assert sober.sober_mode(None, env={}) is False
