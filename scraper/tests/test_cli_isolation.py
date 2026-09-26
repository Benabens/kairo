"""Backend `claude-cli` ISOLÉ (chantier LLM, point 1) : un appel `claude -p` ne charge
plus tout Claude Code (hooks, MCP, skills, CLAUDE.md du projet, outils) — mesuré le
26/09 : 41 939 tokens d'entrée et 7 hooks lancés par appel → 1 220 tokens (1 894 avec
`--json-schema`) et aucun processus annexe. Le système et l'utilisateur sont séparés,
le cwd est un dossier vide dédié, l'environnement est nettoyé, la sortie est contrainte
par schéma quand un schéma est fourni."""

from __future__ import annotations

import json
import os
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

from scoring import backends
from scoring.backends import (
    ClaudeCLIBackend,
    Completion,
    build_cli_command,
    isolated_env,
    parse_cli_envelope,
)

SCHEMA = {
    "type": "object",
    "properties": {"items": {"type": "array"}},
    "required": ["items"],
    "additionalProperties": False,
}


class CommandTests(unittest.TestCase):
    def test_system_and_user_are_separate_and_the_session_is_bare(self) -> None:
        cmd = build_cli_command("/bin/claude", "claude-haiku-4-5", "SYSTEM", "USER", None)
        self.assertEqual(cmd[0], "/bin/claude")
        self.assertEqual(cmd[cmd.index("-p") + 1], "USER")
        self.assertEqual(cmd[cmd.index("--system-prompt") + 1], "SYSTEM")
        self.assertNotIn("SYSTEM\n\nUSER", cmd)  # plus jamais concaténés
        self.assertEqual(cmd[cmd.index("--model") + 1], "claude-haiku-4-5")
        self.assertEqual(cmd[cmd.index("--output-format") + 1], "json")
        # Flags d'isolement, noms vérifiés dans `claude --help` (2.1.263).
        self.assertEqual(cmd[cmd.index("--setting-sources") + 1], "project")
        self.assertIn("--strict-mcp-config", cmd)
        self.assertEqual(json.loads(cmd[cmd.index("--mcp-config") + 1]), {"mcpServers": {}})
        self.assertEqual(cmd[cmd.index("--tools") + 1], "")
        self.assertIn("--no-session-persistence", cmd)
        self.assertIn("--disable-slash-commands", cmd)
        self.assertIn("--no-chrome", cmd)
        self.assertNotIn("--json-schema", cmd)
        self.assertNotIn("--bare", cmd)  # --bare ignore l'OAuth : l'abonnement ne marcherait plus

    def test_schema_is_passed_as_json(self) -> None:
        cmd = build_cli_command("/bin/claude", "m", "S", "U", SCHEMA)
        self.assertEqual(json.loads(cmd[cmd.index("--json-schema") + 1]), SCHEMA)

    def test_env_is_cleaned_but_keeps_what_the_binary_needs(self) -> None:
        env = isolated_env(
            {
                "PATH": "/usr/bin",
                "HOME": "/Users/x",
                "ANTHROPIC_BASE_URL": "http://proxy",
                "ANTHROPIC_API_KEY": "sk-x",
                "ANTHROPIC_AUTH_TOKEN": "t",
                "CLAUDE_CODE_EXECPATH": "/bin/claude",
            }
        )
        self.assertEqual(env["PATH"], "/usr/bin")
        self.assertEqual(env["HOME"], "/Users/x")
        self.assertFalse([k for k in env if k.startswith("ANTHROPIC_")])
        self.assertEqual(env["MAX_THINKING_TOKENS"], "0")

    def test_env_keeps_an_explicit_thinking_budget(self) -> None:
        env = isolated_env({"MAX_THINKING_TOKENS": "2048"})
        self.assertEqual(env["MAX_THINKING_TOKENS"], "2048")


class EnvelopeTests(unittest.TestCase):
    def _env(self, **over) -> str:
        base = {
            "type": "result",
            "subtype": "success",
            "is_error": False,
            "result": '{"items":[{"i":1,"score":70}]}',
            "structured_output": {"items": [{"i": 1, "score": 70}]},
            "total_cost_usd": 0.0031,
            "usage": {
                "input_tokens": 1200,
                "cache_creation_input_tokens": 10,
                "cache_read_input_tokens": 5,
                "output_tokens": 44,
            },
        }
        base.update(over)
        return json.dumps(base)

    def test_structured_output_is_returned_with_token_details(self) -> None:
        comp = parse_cli_envelope(self._env())
        self.assertIsInstance(comp, Completion)
        self.assertEqual(comp.structured, {"items": [{"i": 1, "score": 70}]})
        self.assertEqual(comp.text, '{"items":[{"i":1,"score":70}]}')
        self.assertEqual((comp.input_tokens, comp.output_tokens), (1200, 44))
        self.assertEqual((comp.cache_write_tokens, comp.cache_read_tokens), (10, 5))
        self.assertAlmostEqual(comp.cost_usd, 0.0031)

    def test_without_schema_the_text_is_the_answer(self) -> None:
        raw = self._env(result="[1,2]")
        data = json.loads(raw)
        del data["structured_output"]
        comp = parse_cli_envelope(json.dumps(data))
        self.assertEqual(comp.text, "[1,2]")
        self.assertIsNone(comp.structured)

    def test_error_envelope_raises(self) -> None:
        with self.assertRaises(RuntimeError):
            parse_cli_envelope(self._env(is_error=True, subtype="error_during_execution"))

    def test_empty_answer_raises(self) -> None:
        with self.assertRaises(RuntimeError):
            parse_cli_envelope(self._env(result="  ", structured_output=None))

    def test_non_json_stdout_raises(self) -> None:
        with self.assertRaises(RuntimeError):
            parse_cli_envelope("Usage: claude [options]")


class BackendTests(unittest.TestCase):
    def test_complete_runs_the_isolated_command_in_the_dedicated_empty_cwd(self) -> None:
        calls: list[dict] = []

        def fake_run(cmd, **kw):
            calls.append({"cmd": cmd, **kw})
            out = json.dumps(
                {
                    "is_error": False,
                    "result": '{"items":[]}',
                    "structured_output": {"items": []},
                    "total_cost_usd": 0.001,
                    "usage": {"input_tokens": 300, "output_tokens": 9},
                }
            )
            return subprocess.CompletedProcess(cmd, 0, stdout=out, stderr="")

        with TemporaryDirectory() as tmp:
            cwd = Path(tmp) / "llm-cwd"
            env = {"KAIRO_LLM_CWD": str(cwd), "ANTHROPIC_BASE_URL": "x"}
            with mock.patch.dict(os.environ, env):
                be = ClaudeCLIBackend("claude-haiku-4-5", binary="/bin/claude", runner=fake_run)
                comp = be.complete("S", "U", 512, SCHEMA)
            self.assertEqual(comp.structured, {"items": []})
            self.assertEqual(comp.input_tokens, 300)
            call = calls[0]
            self.assertEqual(call["cwd"], str(cwd))
            self.assertTrue(cwd.is_dir() and not any(cwd.iterdir()))  # dossier vide dédié
            self.assertEqual(call["stdin"], subprocess.DEVNULL)
            self.assertNotIn("ANTHROPIC_BASE_URL", call["env"])
            self.assertEqual(call["cmd"][cmd_index(call["cmd"], "--system-prompt") + 1], "S")
            self.assertEqual(call["cmd"][cmd_index(call["cmd"], "-p") + 1], "U")
            schema_arg = call["cmd"][cmd_index(call["cmd"], "--json-schema") + 1]
            self.assertEqual(json.loads(schema_arg), SCHEMA)

    def test_backend_flags(self) -> None:
        be = ClaudeCLIBackend("m", binary="/bin/claude", runner=lambda *a, **k: None)
        self.assertEqual(be.name, "claude-cli")
        self.assertTrue(be.real)
        self.assertFalse(be.billed)

    def test_missing_binary_is_loud(self) -> None:
        with (
            mock.patch.object(backends, "_find_claude_binary", return_value=None),
            self.assertRaises(RuntimeError),
        ):
            ClaudeCLIBackend("m")


def cmd_index(cmd: list[str], flag: str) -> int:
    return cmd.index(flag)


if __name__ == "__main__":
    unittest.main()
