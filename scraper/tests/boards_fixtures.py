"""Rejoue des réponses ENREGISTRÉES sur les vrais sites (tests/fixtures/boards/…).

Un connecteur se teste à travers son interface (`listing`, `detail`, `detect`) contre ces
enregistrements : aucun test ne touche le réseau. Les fixtures sont des réponses réelles du
12/10/2026, réduites aux champs lus (et sans aucun nom de personne : le détail Eightfold
porte le recruteur et le manager, retirés à l'enregistrement).
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path

import httpx

from sources.boards.http import PoliteHttp

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "boards"

Route = Callable[[httpx.Request], httpx.Response | None]


def load(relative: str) -> str:
    return (FIXTURES / relative).read_text(encoding="utf-8")


def load_json(relative: str) -> dict | list:
    return json.loads(load(relative))


def replay(*routes: Route, robots: str | None = None) -> tuple[PoliteHttp, list[httpx.Request]]:
    """Client poli branché sur des routes ; rend aussi le journal des requêtes envoyées.

    Une route rend une réponse, ou None si l'URL n'est pas la sienne. Une URL que personne
    ne reconnaît répond 404 : un connecteur qui invente un chemin se voit tout de suite."""
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text=robots) if robots else httpx.Response(404)
        seen.append(request)
        for route in routes:
            response = route(request)
            if response is not None:
                return response
        return httpx.Response(404, json={"message": f"non enregistré : {request.url}"})

    http = PoliteHttp(
        transport=httpx.MockTransport(handler), clock=lambda: 0.0, sleep=lambda _s: None
    )
    return http, seen
