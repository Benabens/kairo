"""Sortie réseau du navigateur du cloud : un relais local qui ne laisse passer que du HTTPS
vers des adresses PUBLIQUES.

Le navigateur de l'exécuteur ouvre des pages que personne chez Kairo n'a écrites. Filtrer
les adresses qu'il demande ne suffit pas : une redirection, ou un nom de domaine qui change
d'adresse entre deux requêtes, mène ailleurs sans repasser par le filtre. Ici le contrôle
est fait là où la connexion s'ouvre : le relais résout le nom LUI-MÊME, refuse toute
adresse non publique (réseau privé de l'hébergeur, métadonnées, boucle locale) et se
connecte à l'adresse qu'il vient de vérifier. Seul `CONNECT hôte:443` est servi : pas de
HTTP en clair, pas d'autre port.

    with EgressProxy() as proxy:
        chromium.launch(proxy={"server": proxy.url, "bypass": "<-loopback>"})
"""

from __future__ import annotations

import contextlib
import ipaddress
import select
import socket
import socketserver
import threading
from collections.abc import Callable

_MAX_HEAD = 8192
_IDLE_SECONDS = 60


def resolve(host: str) -> list[str]:
    infos = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(info[4][0] for info in infos))


# Préfixes IPv6 qui TRADUISENT vers une adresse IPv4 (NAT64) : l'IPv4 visée peut être interne.
_TRANSLATED = (ipaddress.ip_network("64:ff9b::/96"), ipaddress.ip_network("64:ff9b:1::/48"))


def public_address(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    if ip.version == 6:
        if ip.ipv4_mapped is not None:
            return ip.ipv4_mapped.is_global
        if any(ip in net for net in _TRANSLATED):
            return False
    return ip.is_global


class _Handler(socketserver.BaseRequestHandler):
    def _refuse(self) -> None:
        self.request.sendall(b"HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n")

    def handle(self) -> None:
        self.request.settimeout(10)
        head = b""
        try:
            while b"\r\n\r\n" not in head and len(head) < _MAX_HEAD:
                chunk = self.request.recv(1024)
                if not chunk:
                    return
                head += chunk
            method, target, _ = head.split(b"\r\n", 1)[0].decode("ascii").split(" ", 2)
            host, _, port = target.rpartition(":")
            host = host.strip("[]")
            if method != "CONNECT" or port != "443" or not host:
                return self._refuse()
            # TOUTES les adresses du nom doivent être publiques : un nom à deux visages
            # (une publique, une interne) est refusé en entier.
            addresses = self.server.resolve(host)
            if not addresses or not all(self.server.allowed(a) for a in addresses):
                return self._refuse()
            upstream = socket.create_connection((addresses[0], 443), timeout=15)
        except (OSError, ValueError, UnicodeDecodeError):
            with contextlib.suppress(OSError):
                self._refuse()
            return
        with upstream:
            self.request.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
            pair = {self.request: upstream, upstream: self.request}
            try:
                while True:
                    ready, _, _ = select.select(list(pair), [], [], _IDLE_SECONDS)
                    if not ready:
                        return
                    for sock in ready:
                        data = sock.recv(65536)
                        if not data:
                            return
                        pair[sock].sendall(data)
            except OSError:
                return


class _Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


class EgressProxy:
    """Relais de sortie sur la boucle locale, port choisi par le système."""

    def __init__(
        self,
        *,
        resolve: Callable[[str], list[str]] = resolve,
        allowed: Callable[[str], bool] = public_address,
    ) -> None:
        self._server = _Server(("127.0.0.1", 0), _Handler)
        self._server.resolve = resolve
        self._server.allowed = allowed
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self._server.server_address[1]}"

    def __enter__(self) -> EgressProxy:
        self._thread.start()
        return self

    def __exit__(self, *_exc) -> None:
        self._server.shutdown()
        self._server.server_close()
