"""Relais de sortie du navigateur du cloud (apply/egress.py) : HTTPS vers une adresse
publique, rien d'autre — quel que soit le nom demandé."""

from __future__ import annotations

import socket
import threading

import pytest

from apply.egress import EgressProxy, public_address


def ask(proxy: EgressProxy, request: bytes) -> bytes:
    host, port = proxy.url.removeprefix("http://").split(":")
    with socket.create_connection((host, int(port)), timeout=5) as s:
        s.sendall(request)
        return s.recv(200)


def connect(target: str) -> bytes:
    return f"CONNECT {target} HTTP/1.1\r\nHost: {target}\r\n\r\n".encode()


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.0.0.5",
        "192.168.1.1",
        "169.254.169.254",
        "100.64.0.1",
        "0.0.0.0",
        "::1",
        "fd12::1",
        "fe80::1",
        "::ffff:10.0.0.1",
        "::ffff:169.254.169.254",
        "64:ff9b::a00:1",
        "pas une adresse",
    ],
)
def test_private_and_local_addresses_are_not_public(address):
    assert public_address(address) is False


def test_a_public_address_is_public():
    assert public_address("140.82.121.4") is True


@pytest.mark.parametrize(
    "addresses",
    [["169.254.169.254"], ["10.0.0.5"], ["127.0.0.1"], ["140.82.121.4", "10.0.0.5"], []],
)
def test_a_name_that_leads_inside_is_refused(addresses):
    with EgressProxy(resolve=lambda _host: addresses) as proxy:
        assert ask(proxy, connect("form.example.com:443")).startswith(b"HTTP/1.1 403")


def test_only_https_on_its_port_goes_out():
    reached: list[str] = []

    def resolve(host: str) -> list[str]:
        reached.append(host)
        return ["140.82.121.4"]

    with EgressProxy(resolve=resolve) as proxy:
        assert ask(proxy, connect("form.example.com:80")).startswith(b"HTTP/1.1 403")
        assert ask(proxy, connect("form.example.com:5432")).startswith(b"HTTP/1.1 403")
        plain = b"GET http://form.example.com/ HTTP/1.1\r\nHost: form.example.com\r\n\r\n"
        assert ask(proxy, plain).startswith(b"HTTP/1.1 403")
    assert reached == []


def test_an_allowed_connection_reaches_the_address_that_was_checked():
    """Le relais se connecte à l'adresse vérifiée, et relaie dans les deux sens."""
    upstream = socket.create_server(("127.0.0.1", 0))
    port = upstream.getsockname()[1]

    def echo() -> None:
        conn, _ = upstream.accept()
        with conn:
            conn.sendall(b"pong:" + conn.recv(100))

    threading.Thread(target=echo, daemon=True).start()
    real = socket.create_connection

    def to_test_server(address, timeout=None):
        assert address == ("203.0.113.9", 443)  # l'adresse rendue par la résolution
        return real(("127.0.0.1", port), timeout=timeout)

    with (
        EgressProxy(resolve=lambda _h: ["203.0.113.9"], allowed=lambda _a: True) as proxy,
        pytest.MonkeyPatch.context() as patch,
    ):
        host, proxy_port = proxy.url.removeprefix("http://").split(":")
        patch.setattr(socket, "create_connection", to_test_server)
        with real((host, int(proxy_port)), timeout=5) as s:
            s.sendall(connect("form.example.com:443"))
            assert s.recv(200).startswith(b"HTTP/1.1 200")
            s.sendall(b"ping")
            assert s.recv(200) == b"pong:ping"
    upstream.close()


def test_a_real_browser_behind_the_relay_cannot_reach_a_local_service():
    """Bout en bout, sans internet : un service qui écoute sur la machine de l'exécuteur
    (la boucle locale, comme le serait un service interne de l'hébergeur) ne reçoit RIEN
    d'une page ouverte par le navigateur — relais seul, sans aucune règle de requête."""
    sync_api = pytest.importorskip("playwright.sync_api")
    hits: list[bytes] = []
    service = socket.create_server(("127.0.0.1", 0))
    service.settimeout(0.2)
    port = service.getsockname()[1]
    stop = threading.Event()

    def listen() -> None:
        while not stop.is_set():
            try:
                conn, _ = service.accept()
            except OSError:
                continue
            with conn:
                hits.append(conn.recv(200))
                conn.sendall(b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok")

    threading.Thread(target=listen, daemon=True).start()
    probe = "u => fetch(u, {mode: 'no-cors'}).then(r => r.status, () => 'refusé')"
    try:
        with EgressProxy() as proxy, sync_api.sync_playwright() as p:
            try:
                browser = p.chromium.launch(
                    headless=True, proxy={"server": proxy.url, "bypass": "<-loopback>"}
                )
            except sync_api.Error:
                pytest.skip("Chromium de Playwright absent")
            page = browser.new_page()
            for target in (f"http://127.0.0.1:{port}/", f"http://localhost:{port}/"):
                # Navigation directe puis requête de page : aucune ne doit arriver.
                response = page.goto(target)
                assert response is None or response.status == 403
                page.evaluate(probe, target)
            assert hits == []
            # Témoin : sans relais, la même navigation atteint bien le service.
            direct = p.chromium.launch(headless=True).new_page()
            assert direct.goto(f"http://127.0.0.1:{port}/").status == 200
            assert len(hits) == 1
    finally:
        stop.set()
        service.close()
