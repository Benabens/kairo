"""Mémoire du scan : ne relire du catalogue que ce qui a bougé (docs/egress.md § « Mémoire du
scan », migration 235).

L'ingestion (`db.upsert_opportunities`) relisait chaque offre que le scan revoyait (la ligne et
la lecture du compte) pour savoir si elle avait changé ; la plupart reviennent à l'identique.
Sa décision est une fonction pure de ce que le scan apporte et de la ligne en base (`_merge`,
`_changed`). La mémoire garde, pour chaque offre trouvée INCHANGÉE par son empreinte d'upsert :
son id, l'empreinte de ce que le scan apportait, l'horizon de la lecture (xid) et si la lecture
du compte avait une valeur. À la passe suivante, une offre que le scan rapporte à l'identique
et que la base dit intacte depuis (`kairo_catalogue_delta` : ni la ligne ni la lecture n'ont
été écrites, par personne) recevrait la même décision : inchangée, sans être relue.

Où elle vit : un fichier par compte. Sur Railway (disque perdu à chaque passe), dans un bucket
DÉDIÉ (`KAIRO_MEMORY_S3_*`, par rclone ; jamais celui des sauvegardes : le scraper n'a pas à
pouvoir les effacer) ; sans lui, pas de mémoire. Ailleurs (Mac), `~/.cache/kairo/scan-memory`
(`KAIRO_SCAN_MEMORY_DIR`). Perdue, illisible, ou migration 235 absente : rien n'est sauté, tout
est relu comme avant, et elle se reconstruit au fil des passes. `KAIRO_SCAN_MEMORY=0` l'éteint.
Elle ne vaut que pour une base (le projet de SUPABASE_URL) et pour le code qui décide
(`logic`, empreinte donnée par db.py) : l'un ou l'autre change, elle repart de zéro.
Elle ne contient ni texte ni lecture : des identifiants, des empreintes et des numéros.
"""

from __future__ import annotations

import contextlib
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

VERSION = 1
KEEP_DAYS = 30  # une offre que le scan ne revoit plus est oubliée
_CHUNK = 2000  # empreintes par appel (corps POST, pas d'URL)
_REMOTE = "memory"


def fingerprint(row: dict, columns: list[str]) -> str:
    """Empreinte de ce que le scan apporte pour une offre (colonnes fournies seulement)."""
    payload = {c: row[c] for c in columns if c in row}
    text = json.dumps(payload, sort_keys=True, default=str, ensure_ascii=False)
    return hashlib.md5(text.encode("utf-8", "surrogatepass")).hexdigest()


def _today() -> int:
    return int(time.time() // 86400)


def _function_missing(exc: Exception) -> bool:
    text = f"{getattr(exc, 'code', '')} {exc}"
    return "PGRST202" in text or "Could not find the function" in text


def rclone_env(env: dict[str, str] | None = None) -> dict[str, str] | None:
    """Configuration rclone du bucket de la mémoire, ou None (pas de bucket, pas de rclone).
    Répétition sans bucket : RCLONE_CONFIG_MEMORY_TYPE=local et KAIRO_MEMORY_S3_BUCKET=<dossier>."""
    env = dict(os.environ if env is None else env)
    if not env.get("KAIRO_MEMORY_S3_BUCKET") or not shutil.which("rclone"):
        return None
    env["RCLONE_CONFIG"] = "/dev/null"
    kind = env.setdefault("RCLONE_CONFIG_MEMORY_TYPE", "s3")
    if kind == "s3":
        needed = (
            "KAIRO_MEMORY_S3_ENDPOINT",
            "KAIRO_MEMORY_S3_ACCESS_KEY_ID",
            "KAIRO_MEMORY_S3_SECRET_ACCESS_KEY",
        )
        if not all(env.get(v) for v in needed):
            return None
        env.update(
            RCLONE_CONFIG_MEMORY_PROVIDER="Other",
            RCLONE_CONFIG_MEMORY_ENDPOINT=env["KAIRO_MEMORY_S3_ENDPOINT"],
            RCLONE_CONFIG_MEMORY_ACCESS_KEY_ID=env["KAIRO_MEMORY_S3_ACCESS_KEY_ID"],
            RCLONE_CONFIG_MEMORY_SECRET_ACCESS_KEY=env["KAIRO_MEMORY_S3_SECRET_ACCESS_KEY"],
            RCLONE_CONFIG_MEMORY_REGION=env.get("KAIRO_MEMORY_S3_REGION") or "auto",
            RCLONE_CONFIG_MEMORY_FORCE_PATH_STYLE=env.get("KAIRO_MEMORY_S3_PATH_STYLE") or "false",
            RCLONE_CONFIG_MEMORY_NO_CHECK_BUCKET="true",
        )
    return env


def _rclone(env: dict[str, str], src: str, dst: str) -> bool:
    try:
        done = subprocess.run(
            [
                "rclone",
                "copyto",
                "--contimeout",
                "15s",
                "--timeout",
                "30s",
                "--retries",
                "2",
                src,
                dst,
            ],
            env=env,
            capture_output=True,
            timeout=120,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return done.returncode == 0


class Memory:
    """La mémoire d'un compte. Entrée : empreinte d'upsert → [id, empreinte de l'apport,
    horizon (xid), lecture avec valeur, jour de la dernière vérification]."""

    def __init__(
        self,
        user_id: str,
        path: Path,
        env: dict[str, str] | None = None,
        *,
        project: str = "",
        logic: str = "",
    ) -> None:
        self.user_id = user_id
        self.path = path
        self.env = env
        self.project = project
        self.logic = logic
        self.remote = (
            f"{_REMOTE}:{env['KAIRO_MEMORY_S3_BUCKET']}/scan-memory/{user_id}.json.gz"
            if env
            else None
        )
        self.entries: dict[str, list[Any]] = {}
        # Entrées retirées par cette passe (la base a bougé) : celle d'une passe parallèle ne
        # revient à la fusion que si elle est plus récente.
        self.dropped: dict[str, int] = {}
        self.horizon: int | None = None
        self.skipped = 0

    @classmethod
    def open(cls, client: Any, logic: str = "") -> Memory | None:
        """La mémoire du compte de ce client, chargée ; None si elle ne peut pas durer.
        `logic` : empreinte du code qui décide (une entrée d'un autre code est ignorée)."""
        user_id = getattr(client, "kairo_user_id", None)
        if not user_id or os.environ.get("KAIRO_SCAN_MEMORY") == "0":
            return None
        env = rclone_env()
        if env is None and os.environ.get("RAILWAY_SERVICE_NAME"):
            return None  # disque éphémère, pas de bucket : elle mourrait avec la passe
        root = os.environ.get("KAIRO_SCAN_MEMORY_DIR") or Path.home() / ".cache/kairo/scan-memory"
        project = urlparse(os.environ.get("SUPABASE_URL") or "").netloc
        memory = cls(
            str(user_id), Path(root) / f"{user_id}.json.gz", env, project=project, logic=logic
        )
        memory.entries = memory._read(fetch=True)
        return memory

    def _read(self, *, fetch: bool) -> dict[str, list[Any]]:
        path = self.path
        if fetch and self.env and self.remote:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            _rclone(self.env, self.remote, str(self.path))
        try:
            data = json.loads(gzip.decompress(path.read_bytes()))
        except (OSError, ValueError, EOFError):
            return {}
        if not isinstance(data, dict):
            return {}
        mine = (VERSION, self.user_id, self.project, self.logic)
        if (data.get("v"), data.get("user"), data.get("project"), data.get("logic")) != mine:
            return {}
        rows = data.get("rows")
        return rows if isinstance(rows, dict) else {}

    def unchanged(self, client: Any, prints: dict[str, str]) -> dict[str, str]:
        """{empreinte d'upsert : id} des offres inchangées sans relecture, parmi celles de
        `prints` (empreinte d'upsert → empreinte de l'apport). Prend d'abord l'horizon de la
        passe : tout ce qu'elle ne voit pas sera écrit par une transaction de numéro au moins
        égal. Sans la migration 235 : rien, et la mémoire ne s'écrit pas."""
        try:
            self.horizon = int(client.rpc("kairo_xid_horizon", {}).execute().data)
        except Exception as exc:  # noqa: BLE001 — sans horizon, pas de mémoire cette passe
            self.horizon = None
            if not _function_missing(exc):
                print(f"   mémoire du scan : horizon illisible ({str(exc)[:120]}), tout est relu")
            return {}
        asked = [
            (h, e)
            for h, fp in prints.items()
            if (e := self.entries.get(h)) and len(e) == 5 and e[1] == fp
        ]
        moved: set[str] = set()
        try:
            for i in range(0, len(asked), _CHUNK):
                chunk = asked[i : i + _CHUNK]
                data = (
                    client.rpc(
                        "kairo_catalogue_delta",
                        {
                            "p_hashes": [h for h, _ in chunk],
                            "p_since": [int(e[2]) for _, e in chunk],
                            "p_read": [bool(e[3]) for _, e in chunk],
                        },
                    )
                    .execute()
                    .data
                )
                moved.update(pair[0] for pair in data or [])
        except Exception as exc:  # noqa: BLE001 — une base muette : tout est relu
            print(f"   mémoire du scan : vérification impossible ({str(exc)[:120]}), tout est relu")
            return {}
        hits: dict[str, str] = {}
        today = _today()
        for h, e in asked:
            if h in moved:
                self.forget(h)
                continue
            hits[h] = str(e[0])
            self.entries[h] = [e[0], e[1], self.horizon, e[3], today]
        self.skipped = len(hits)
        return hits

    def remember(self, dedupe_hash: str, offer_id: str, print_: str, had_reading: bool) -> None:
        """Une offre trouvée inchangée par son empreinte d'upsert, à cet horizon."""
        if self.horizon is not None:
            self.entries[dedupe_hash] = [offer_id, print_, self.horizon, had_reading, _today()]

    def forget(self, dedupe_hash: str) -> None:
        gone = self.entries.pop(dedupe_hash, None)
        if gone is not None:
            self.dropped[dedupe_hash] = max(int(gone[2]), self.dropped.get(dedupe_hash, 0))

    def save(self) -> None:
        """Écrit la mémoire (oublie les offres non revues depuis KEEP_DAYS jours), fusionnée
        avec celle d'une passe parallèle déposée entre-temps : chaque entrée est revérifiée
        par la base avant de servir, en garder une de trop ne coûte qu'une relecture."""
        if self.horizon is None:
            return
        floor = _today() - KEEP_DAYS
        merged: dict[str, list[Any]] = {}
        if self.env and self.remote:
            for h, e in self._read(fetch=True).items():
                if isinstance(e, list) and len(e) == 5 and int(e[2]) > self.dropped.get(h, -1):
                    merged[h] = e
        for h, e in self.entries.items():
            if h not in merged or int(e[2]) >= int(merged[h][2]):
                merged[h] = e
        rows = {h: e for h, e in merged.items() if int(e[4]) >= floor}
        body = gzip.compress(
            json.dumps(
                {
                    "v": VERSION,
                    "user": self.user_id,
                    "project": self.project,
                    "logic": self.logic,
                    "rows": rows,
                },
                separators=(",", ":"),
            ).encode()
        )
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=self.path.parent, suffix=".tmp")
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(body)
            os.replace(tmp, self.path)
        finally:
            with contextlib.suppress(FileNotFoundError):
                os.unlink(tmp)
        if self.env and self.remote and not _rclone(self.env, str(self.path), self.remote):
            print("   mémoire du scan : dépôt dans le bucket en échec (la passe suivante relira)")
        self.entries = rows
