"""Exercices inventés SUR LE MODÈLE DES MIENS — Entretiens › Préparation (migration 143).

Pour chacun de MES exercices (ceux de mes entretiens), l'IA écrit un exercice NOUVEAU du même
type : même compétence, même niveau, mêmes bibliothèques — jamais une reformulation. Il n'est
gardé que s'il est jouable et n'est pas une copie :
  - ni le titre, ni la fonction, ni une suite de six mots de la consigne d'origine ;
  - sa solution (écrite par le modèle, jamais gardée) passe ses tests d'exemple, et le code
    de départ les fait échouer — vérifié par le harnais de « S'entraîner » (`practice_harness`).

Confidentialité : le script tourne sur le Mac du propriétaire, SON abonnement Claude
(`claude-cli`, jamais l'API facturée) ; l'exercice d'origine ne part que dans ce prompt-là, et la
variante s'écrit dans SES lignes (`practice_variant`, privée), sous SA session (lien de connexion
généré puis échangé, comme l'import des entretiens). Rien ne va au catalogue public.

  uv run python practice_variants.py --compte <e-mail> [--entreprise <nom>] [--entretien <id>]
                                     [--par-exercice 1] [--essai] [--env-file ../app/.env.local]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

HERE = Path(__file__).resolve().parent
HARNESS = (HERE / "practice_harness.py").read_text(encoding="utf-8")
VERIFY_TIMEOUT_S = 30
SHINGLE = 6
MAX_OUTPUT_TOKENS = 4096

SYSTEM = """Tu écris un exercice d'entraînement à un test technique de recrutement, en français.

On te donne un exercice qu'une personne a passé. Écris un exercice NOUVEAU du même type : même
compétence, même niveau, mêmes bibliothèques Python, même forme (une fonction à écrire). Mais un
AUTRE sujet, d'autres données, un autre nom de fonction : jamais une reformulation, jamais une
phrase de l'énoncé d'origine.

Réponds par UN objet JSON, rien d'autre :
{
  "title": "titre court, en français",
  "summary": "une phrase : ce qu'il faut faire",
  "statement": "la consigne complète, précise, en français",
  "rules": ["règles et cas limites, une par entrée"],
  "signature": "nom_de_fonction(arguments) -> type",
  "imports": ["import pandas as pd", "…"],
  "example_tests": "des fonctions Python test_… avec assert (sans pytest), qui appellent la fonction",
  "solution": "le code Python complet de la solution (sans les imports), qui passe ces tests",
  "difficulty": "easy | medium | hard",
  "time_limit_minutes": 20
}
Les tests doivent échouer tant que la fonction n'est pas écrite."""


def _words(text: str) -> list[str]:
    return re.findall(r"[\w']+", text.lower().replace("’", "'"))


def _function(signature: str) -> str | None:
    m = re.match(r"\s*([A-Za-z_]\w*)\s*\(", signature or "")
    return m.group(1) if m else None


def copy_problems(source: dict, variant: dict) -> list[str]:
    """Ce que la variante reprend de l'exercice d'origine (vide : rien)."""
    out: list[str] = []
    if _words(source.get("title") or "") == _words(variant.get("title") or ""):
        out.append("titre repris de l'exercice d'origine")
    name = _function(variant.get("signature") or "")
    if name and name == _function(source.get("signature") or ""):
        out.append(f"même fonction que l'exercice d'origine ({name})")
    origin = _words(
        " ".join(
            [
                source.get("statement") or "",
                source.get("summary") or "",
                *(source.get("rules") or []),
            ]
        )
    )
    shingles = {" ".join(origin[i : i + SHINGLE]) for i in range(len(origin) - SHINGLE + 1)}
    mine = _words(" ".join([variant.get("statement") or "", *(variant.get("rules") or [])]))
    for i in range(len(mine) - SHINGLE + 1):
        window = " ".join(mine[i : i + SHINGLE])
        if window in shingles:
            out.append(f"consigne reprise de l'exercice d'origine (« {window} »)")
            break
    return out


def shape_problems(variant: dict) -> list[str]:
    """Ce qui manque pour qu'un exercice se joue (vide : rien)."""
    out: list[str] = []
    if not str(variant.get("title") or "").strip():
        out.append("titre manquant")
    if not str(variant.get("statement") or "").strip():
        out.append("consigne manquante")
    if not _function(variant.get("signature") or ""):
        out.append("signature illisible")
    if not re.search(r"^def test", str(variant.get("example_tests") or ""), re.M):
        out.append("aucun test d'exemple (def test_…)")
    if not str(variant.get("solution") or "").strip():
        out.append("pas de solution de référence")
    return out


def _imports(variant: dict) -> str:
    lines = [str(i) for i in variant.get("imports") or [] if str(i).strip()]
    return "\n".join(lines) + ("\n\n\n" if lines else "")


def starter(variant: dict) -> str:
    """Le code de départ, comme l'app le montre (`catalogStarter`)."""
    return f"{_imports(variant)}def {variant['signature']}:\n    # Ton code ici\n    raise NotImplementedError\n"


def _run(code: str, tests: str, python: str) -> dict:
    """Exécute le code écrit par le modèle dans un Python à part : mode isolé (`-I`), dossier
    temporaire vide, et SANS l'environnement du script (qui porte les clés du compte)."""
    driver = (
        HARNESS
        + "\nimport sys, json\nargs = json.loads(sys.stdin.read())\nprint(kairo_run(args['code'], args['tests'], 2000))"
    )
    with tempfile.TemporaryDirectory(prefix="kairo-variante-") as cwd:
        proc = subprocess.run(
            [python, "-I", "-c", driver],
            input=json.dumps({"code": code, "tests": tests}),
            capture_output=True,
            text=True,
            timeout=VERIFY_TIMEOUT_S,
            cwd=cwd,
            env={"PATH": "/usr/bin:/bin", "HOME": cwd, "LANG": "C.UTF-8"},
        )
    try:
        return json.loads(proc.stdout.strip().splitlines()[-1])
    except (IndexError, ValueError):
        return {"status": "error"}


def verify(variant: dict, python: str = sys.executable) -> list[str]:
    """La variante se joue : sa solution passe ses tests, le code de départ les fait échouer."""
    try:
        solved = _run(
            _imports(variant) + str(variant["solution"]), variant["example_tests"], python
        )
        if solved.get("status") != "passed":
            return [f"la solution du modèle ne passe pas ses tests ({solved.get('status')})"]
        empty = _run(starter(variant), variant["example_tests"], python)
    except subprocess.TimeoutExpired:
        return [f"la vérification a dépassé {VERIFY_TIMEOUT_S} s"]
    return ["les tests passent sans rien coder"] if empty.get("status") == "passed" else []


def parse_answer(text: str) -> dict:
    """L'objet JSON de la réponse, même entouré de texte ou d'une clôture ```json."""
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("réponse sans objet JSON")
    data = json.loads(text[start : end + 1])
    if not isinstance(data, dict):
        raise ValueError("réponse sans objet JSON")
    return data


def prompt_for(source: dict) -> str:
    rules = "\n".join(f"- {r}" for r in source.get("rules") or [])
    return (
        f"Exercice d'origine (ne pas le recopier) :\n"
        f"Titre : {source.get('title')}\n"
        f"Langage : {source.get('language') or 'Python'}\n"
        f"Signature : {source.get('signature') or '—'}\n"
        f"Résumé : {source.get('summary') or '—'}\n"
        f"Consigne :\n{(source.get('statement') or '—')[:6000]}\n"
        f"Règles :\n{rules or '—'}\n"
    )


KEEP = (
    "title",
    "summary",
    "statement",
    "rules",
    "signature",
    "imports",
    "example_tests",
    "difficulty",
    "time_limit_minutes",
)


@dataclass
class Made:
    variant: dict | None
    problems: list[str] = field(default_factory=list)


def generate(source: dict, client, attempts: int = 2, python: str = sys.executable) -> Made:
    """Jusqu'à `attempts` essais ; la première variante jouable et non copiée est gardée (sans
    sa solution). Sinon, les raisons de chaque refus."""
    problems: list[str] = []
    for n in range(1, attempts + 1):
        try:
            data = parse_answer(
                client.complete(SYSTEM, prompt_for(source), max_out=MAX_OUTPUT_TOKENS)
            )
        except Exception as exc:  # noqa: BLE001 — réponse illisible ou panne : on le dit, on réessaie
            problems.append(f"essai {n} : {exc}")
            continue
        found = shape_problems(data) or copy_problems(source, data) or verify(data, python)
        if found:
            problems.extend(f"essai {n} : {p}" for p in found)
            continue
        variant = {k: data.get(k) for k in KEEP}
        if variant["difficulty"] not in ("easy", "medium", "hard"):
            variant["difficulty"] = None
        if not (
            isinstance(variant["time_limit_minutes"], int)
            and 1 <= variant["time_limit_minutes"] <= 600
        ):
            variant["time_limit_minutes"] = None
        variant["rules"] = [str(r)[:2000] for r in variant.get("rules") or []][:30]
        variant["imports"] = [str(i)[:200] for i in variant.get("imports") or []][:10]
        variant["model"] = getattr(client, "model", None)
        return Made(variant, problems)
    return Made(None, problems)


# ------------------------------------------------------------------ commande


def _session(email: str):
    """Une session du compte : la clé service-role ne sert qu'à générer son lien de connexion."""
    from supabase import create_client

    url = os.environ.get("SUPABASE_URL") or os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
    anon = os.environ.get("SUPABASE_ANON_KEY") or os.environ.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")
    service = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not (url and anon and service):
        raise SystemExit(
            "Variables manquantes : SUPABASE_URL, SUPABASE_ANON_KEY (ou NEXT_PUBLIC_…), SUPABASE_SERVICE_ROLE_KEY."
        )
    admin = create_client(url, service)
    link = admin.auth.admin.generate_link({"type": "magiclink", "email": email})
    token = getattr(getattr(link, "properties", None), "hashed_token", None)
    if not token:
        raise SystemExit(f"Session refusée pour {email}.")
    user = create_client(url, anon)
    session = user.auth.verify_otp({"type": "magiclink", "token_hash": token}).session
    if not session:
        raise SystemExit(f"Session refusée pour {email}.")
    user.postgrest.auth(session.access_token)
    return user


def _load_env(path: str | None) -> None:
    if not path:
        return
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        m = re.match(r"\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$", line)
        if m and m.group(1) not in os.environ:
            os.environ[m.group(1)] = m.group(2).strip().strip('"').strip("'")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description="Inventer des exercices sur le modèle des miens (privés)."
    )
    ap.add_argument("--compte", required=True)
    ap.add_argument(
        "--entreprise",
        help="seulement les entretiens chez cette entreprise (nom, sans tenir compte de la casse)",
    )
    ap.add_argument(
        "--entretien", action="append", default=[], help="seulement cet entretien (répétable)"
    )
    ap.add_argument("--par-exercice", type=int, default=1)
    ap.add_argument(
        "--essai", action="store_true", help="dire ce qui serait fait, sans appeler l'IA ni écrire"
    )
    ap.add_argument("--env-file")
    args = ap.parse_args(argv)
    _load_env(args.env_file)
    email = args.compte.strip().lower()

    from scoring import routing

    route = routing.resolve_for_user(email)
    if route.backend != "claude-cli":
        print(
            "✗ Réservé au propriétaire pour l'instant : l'IA tourne sur son abonnement Claude (claude-cli)."
        )
        return 1

    sb = _session(email)
    try:
        query = sb.table("interview").select("id,company,language")
        if args.entretien:
            query = query.in_("id", args.entretien)
        interviews = [
            i
            for i in query.execute().data or []
            if not args.entreprise
            or i["company"].strip().casefold() == args.entreprise.strip().casefold()
        ]
        if not interviews:
            print("Aucun entretien ne correspond.")
            return 0
        language = {i["id"]: i.get("language") for i in interviews}
        exercises = (
            sb.table("interview_exercise")
            .select("id,interview_id,title,summary,statement,rules,signature")
            .in_("interview_id", list(language))
            .execute()
            .data
            or []
        )
        have = sb.table("practice_variant").select("source_exercise_id").execute().data or []
        counts: dict[str, int] = {}
        for v in have:
            counts[v["source_exercise_id"]] = counts.get(v["source_exercise_id"], 0) + 1
        todo = [e for e in exercises if counts.get(e["id"], 0) < args.par_exercice]
        print(
            f"{len(exercises)} exercice(s), {len(todo)} à compléter (objectif : {args.par_exercice} variante(s) chacun)."
        )
        if args.essai:
            print("Essai : rien n'a été demandé à l'IA ni écrit.")
            return 0
        made_total = 0
        for e in todo:
            source = {**e, "language": language.get(e["interview_id"])}
            for _ in range(args.par_exercice - counts.get(e["id"], 0)):
                made = generate(source, route.client)
                for p in made.problems:
                    print(f"  ! {p}")
                if not made.variant:
                    print("  ✗ un exercice d'origine n'a pas donné de variante jouable.")
                    continue
                row = {**made.variant, "source_exercise_id": e["id"]}
                sb.table("practice_variant").insert(row).execute()
                made_total += 1
                print(f"  ✓ variante écrite : {made.variant['title']}")
        print(f"✓ {made_total} variante(s) écrite(s) dans le compte {email}.")
        return 0
    finally:
        sb.auth.sign_out()


if __name__ == "__main__":
    sys.exit(main())
