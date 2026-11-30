"""Banc egress des workers (chantier egress, 30/11/2026) : requêtes et octets par heure, avant /
après l'écoute de `kairo_jobs` (migration 230), mesurés sur la passerelle PostgREST LOCALE.

Les VRAIES boucles du worker Railway (llm_worker.serve + sa voie rapide, le rythme du copilote,
l'exécuteur apply) tournent `--seconds` secondes chacune, file vide, derrière un proxy qui compte
chaque requête et les octets rendus (ce que Supabase facture en egress). Puis, à l'écoute, un job
de la Capture est enfilé en base : délai jusqu'à sa prise.

    cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up
    KAIRO_TEST_REST_URL=http://127.0.0.1:54380 \\
    KAIRO_TEST_REST_DB_URL=postgresql://postgres@127.0.0.1:54329/kairo_rest \\
      uv run python bench/egress_workers.py --seconds 180

Jamais la prod : refuse toute URL qui n'est pas 127.0.0.1.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import http.client
import json
import os
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

SECRET = os.environ.get(
    "KAIRO_TEST_JWT_SECRET", "kairo-local-test-secret-not-a-real-key-0123456789"
)


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def jwt(claims: dict) -> str:
    head, body = _b64(b'{"alg":"HS256","typ":"JWT"}'), _b64(json.dumps(claims).encode())
    sig = hmac.new(SECRET.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest()
    return f"{head}.{body}.{_b64(sig)}"


class Counter:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.rows: list[tuple[float, str, str, int]] = []

    def add(self, method: str, path: str, size: int) -> None:
        with self.lock:
            self.rows.append((time.monotonic(), method, path, size))

    def window(self, start: float, end: float) -> list[tuple[float, str, str, int]]:
        with self.lock:
            return [r for r in self.rows if start <= r[0] < end]


def proxy(upstream: str, counter: Counter) -> ThreadingHTTPServer:
    target = urlsplit(upstream)

    class Handler(BaseHTTPRequestHandler):
        def _forward(self) -> None:
            length = int(self.headers.get("content-length") or 0)
            body = self.rfile.read(length) if length else None
            conn = http.client.HTTPConnection(target.hostname, target.port, timeout=30)
            headers = {k: v for k, v in self.headers.items() if k.lower() != "host"}
            conn.request(self.command, self.path, body=body, headers=headers)
            resp = conn.getresponse()
            data = resp.read()
            self.send_response(resp.status)
            head = 0
            for k, v in resp.getheaders():
                if k.lower() in ("transfer-encoding", "connection", "content-length"):
                    continue
                self.send_header(k, v)
                head += len(k) + len(v) + 4
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            counter.add(self.command, self.path.split("?")[0], len(data) + head + 17)

        do_GET = do_POST = do_PATCH = do_DELETE = do_HEAD = _forward  # noqa: N815

        def log_message(self, *_a) -> None:
            return

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def run_workers(seconds: float, *, listen_url: str | None, probe=None) -> dict:
    """Le worker Railway (sdk) : boucle principale + voie rapide, copilote, exécuteur."""
    import apply_worker
    import copilot_worker
    import db
    import llm_worker
    import wakeup
    from scoring import routing

    stop = threading.Event()
    say = lambda _m: None  # noqa: E731
    picked: dict[str, float] = {}

    def served(client, job, backend, **_k):
        picked.setdefault(job["id"], time.monotonic())
        client.table("llm_job").update({"status": "done"}).eq("id", job["id"]).execute()
        return "done"

    def make(accept, label):
        if not listen_url:
            return None
        return wakeup.Waker(listen_url, accept=accept, label=label, log=say).start()

    lane = llm_worker.SEPARATE_LANE
    wakers = [
        make(llm_worker.main_note(routing.SDK, lane), "bench-main"),
        make(llm_worker.lane_note(routing.SDK), "bench-lane"),
        make(copilot_worker.task_note(routing.SDK, fallback=True), "bench-copilot"),
        make(apply_worker.job_note, "bench-apply"),
    ]
    main_waker, lane_waker, copilot_waker, apply_waker = wakers
    client = db.get_client()

    def llm():
        llm_worker.serve(
            client,
            routing.SDK,
            interval=30.0,
            limit=20,
            stop=stop,
            log=say,
            capture_client=db.get_client(),
            waker=main_waker,
            capture_waker=lane_waker,
        )

    def copilot():
        queue = db.get_client()
        pace = copilot_worker.Pace(
            run=lambda: len(
                queue.rpc("copilot_task_claim", {"p_backend": routing.SDK, "p_worker": "bench"})
                .execute()
                .data
                or []
            ),
            filling=lambda: copilot_worker._someone_is_filling(queue),
            has_work=lambda: copilot_worker._queue_has_work(queue, routing.SDK, fallback=True),
            rests=copilot_worker.IDLE_SECONDS[routing.SDK],
            waker=copilot_waker,
            fallback=True,
            stopped=stop.is_set,
        )
        copilot_worker.serve(
            pace.one_pass, pace.pause, wait=pace.wait, stopped=stop.is_set, log=say
        )

    def apply():
        apply_worker.serve(
            db.get_client(),
            "bench",
            waker=apply_waker,
            sleep=lambda s: stop.wait(s),
            stopped=stop.is_set,
            supervise_job=lambda *_a: None,
        )

    with (
        mock.patch.object(llm_worker, "run_capture_job", side_effect=served),
        mock.patch.object(llm_worker, "run_job", return_value="done"),
        mock.patch.object(apply_worker, "log", say),
    ):
        threads = [threading.Thread(target=f, daemon=True) for f in (llm, copilot, apply)]
        start = time.monotonic()
        for t in threads:
            t.start()
        # D'abord la file vide (la fenêtre comptée), puis le délai de prise d'une note.
        stop.wait(max(0.0, seconds - (time.monotonic() - start)))
        latency = probe(picked) if probe else None
        stop.set()
        for t in threads:
            t.join(timeout=10)
    for w in wakers:
        if w is not None:
            w.stop()
    return {"start": start, "latency": latency}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--seconds", type=float, default=180.0)
    ap.add_argument("--warmup", type=float, default=10.0, help="secondes ignorées (démarrage)")
    args = ap.parse_args()
    rest = os.environ.get("KAIRO_TEST_REST_URL", "")
    dbu = os.environ.get("KAIRO_TEST_REST_DB_URL", "")
    if "127.0.0.1" not in rest or "127.0.0.1" not in dbu:
        raise SystemExit("base et passerelle LOCALES seulement (127.0.0.1)")

    import psycopg

    from tests.pgtenancy import make_user

    counter = Counter()
    server = proxy(rest, counter)
    os.environ.update(
        {
            "SUPABASE_URL": f"http://127.0.0.1:{server.server_address[1]}",
            "SUPABASE_SERVICE_ROLE_KEY": jwt({"role": "service_role"}),
            "KAIRO_SECRETS_FROM_BWS": "0",
        }
    )
    for name in ("KAIRO_LISTEN_DB_URL", "SUPABASE_DB_URL", "ANTHROPIC_API_KEY"):
        os.environ.pop(name, None)

    admin = psycopg.connect(dbu, autocommit=True)
    cur = admin.cursor()
    user = make_user(cur, f"bench-{uuid.uuid4().hex[:6]}@example.com")

    def probe(picked: dict) -> list[float]:
        """Trois notes de la Capture enfilées en base, une toutes les 5 s : délai de prise."""
        out = []
        for _ in range(3):
            cur.execute(
                "insert into public.llm_job (user_id, kind, backend, payload) "
                "values (%s, 'capture_extract', 'sdk', '{\"note\": \"essai\"}') returning id",
                (user,),
            )
            job_id = str(cur.fetchone()[0])
            at = time.monotonic()
            end = at + 30
            while job_id not in picked and time.monotonic() < end:
                time.sleep(0.01)
            out.append(round(picked[job_id] - at, 3) if job_id in picked else float("inf"))
            time.sleep(5)
        return out

    report = {}
    try:
        for mode, url in (("avant (sondage)", None), ("après (LISTEN + filet)", dbu)):
            res = run_workers(args.seconds, listen_url=url, probe=probe)
            # File vide : la fenêtre commence après le démarrage, finit avant les notes du banc.
            rows = counter.window(res["start"] + args.warmup, res["start"] + args.seconds)
            span = args.seconds - args.warmup
            by_path: dict[str, int] = {}
            for _t, method, path, _size in rows:
                key = f"{method} {path}"
                by_path[key] = by_path.get(key, 0) + 1
            report[mode] = {
                "requetes_par_heure": round(len(rows) / span * 3600),
                "octets_par_jour": round(sum(r[3] for r in rows) / span * 86400),
                "delai_prise_capture_s": res["latency"],
                "detail_par_heure": {
                    k: round(v / span * 3600)
                    for k, v in sorted(by_path.items(), key=lambda x: -x[1])
                },
            }
    finally:
        cur.execute("delete from auth.users where id = %s", (user,))
        admin.close()
        server.shutdown()
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
