# SPDX-License-Identifier: Elastic-2.0
"""Tests of the image run check, with the container engine replaced."""

import fcntl
import io
import os
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, call, patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import image_run  # noqa: E402

GOOD_CONFIG = {
    "User": "65532:65532",
    "Entrypoint": ["/inbox-agent"],
    "Labels": {name: "x" for name in image_run.REQUIRED_LABELS},
}
GOOD_ANSWERS = {
    "health": (200, '{"status":"ok"}'),
    "ready": (200, '{"status":"ready"}'),
    "anonymous": (401, '{"code":"unauthenticated"}'),
    "post": 405,
    "metrics": (200, "http_server_request_duration_seconds_count 1"),
    "request_id": "abc",
}


class EngineTest(unittest.TestCase):
    def test_docker_gets_no_podman_flag(self) -> None:
        command = image_run.hardened_run_command("docker", "c", "img")
        self.assertNotIn("--read-only-tmpfs=false", command)
        self.assertIn("--read-only", command)

    def test_the_engine_is_the_first_word(self) -> None:
        self.assertEqual(image_run.engine_of("podman compose"), "podman")
        self.assertEqual(image_run.engine_of("docker compose"), "docker")

    def test_the_build_uses_the_containerfile_of_the_repository(self) -> None:
        command = image_run.build_command("podman")
        self.assertIn("build/api/Containerfile", command)
        self.assertTrue((ROOT / "build" / "api" / "Containerfile").is_file())
        self.assertEqual(command[-1], ".")


class RunCommandTest(unittest.TestCase):
    def test_the_run_is_hardened_and_binds_both_ports_to_the_loopback_address(self) -> None:
        command = image_run.hardened_run_command("podman", "c", "img", ["migrate"])
        for flag in ("--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges"):
            self.assertIn(flag, command)
        self.assertEqual(command.count("--publish"), 2)
        self.assertIn("127.0.0.1::8080", command)
        self.assertIn("127.0.0.1::9090", command)
        self.assertEqual(command[-2:], ["img", "migrate"])

    def test_bad_compose_runs_nothing(self) -> None:
        with TemporaryDirectory() as directory:
            path = Path(directory) / "compose.yaml"
            for content in (
                None,
                "services:",
                "services:\n  postgres:\n    image: bad",
                "services:\nservices:",
            ):
                if content:
                    path.write_text(content, encoding="utf-8")
                with (
                    patch("image_run.subprocess.run") as run,
                    patch("sys.stderr", new_callable=io.StringIO) as stderr,
                ):
                    self.assertEqual(image_run.main(["docker compose"], path), 1)
                    run.assert_not_called()
                    self.assertEqual(len(stderr.getvalue().splitlines()), 1)
                    self.assertIn(str(path), stderr.getvalue())

    def test_database_follows_compose(self) -> None:
        root = ROOT / "compose.yaml"
        # Read the real pin independently of the script under test.
        real = (
            root.read_text(encoding="utf-8")
            .split("\n  postgres:\n", 1)[1]
            .split("image:", 1)[1]
            .split()[0]
        )
        with TemporaryDirectory() as directory:
            fixture = Path(directory) / "compose.yaml"
            for engine in ("docker", "podman"):
                previous = None
                for pin in (
                    real,
                    "postgres:one@sha256:" + "1" * 64,
                    "postgres:two@sha256:" + "2" * 64,
                ):
                    path = root if pin == real else fixture
                    if path == fixture:
                        path.write_text(
                            f"services:\n  api:\n    image: other\n  postgres:\n    image: {pin}\n",
                            encoding="utf-8",
                        )
                    source = "docker.io/library/" + pin
                    # Stop at migration failure after recording the database run.
                    with (
                        patch.object(
                            image_run, "inspect_json", return_value={"Config": GOOD_CONFIG}
                        ),
                        patch.object(image_run, "run") as run,
                    ):
                        run.return_value.stdout = "1"
                        self.assertEqual(image_run.main([engine + " compose"], path), 1)
                    commands = [item.args[0] for item in run.call_args_list]
                    init = ROOT / "build" / "postgres"
                    self.assertIn(
                        [
                            engine,
                            "run",
                            "--detach",
                            "--name",
                            "inbox-agent-check-postgres",
                            "--network",
                            "inbox-agent-check",
                            "--env",
                            "POSTGRES_USER=postgres",
                            "--env",
                            "POSTGRES_PASSWORD=postgres",
                            "--env",
                            "POSTGRES_DB=inbox_agent",
                            "--volume",
                            f"{init}/roles.sql:/docker-entrypoint-initdb.d/10-roles.sql:ro,z",
                            "--volume",
                            f"{init}/owner.sql:/docker-entrypoint-initdb.d/20-owner.sql:ro,z",
                            source,
                        ],
                        commands,
                    )
                    normalized = [
                        [arg if arg != source else "PIN" for arg in command] for command in commands
                    ]
                    if previous is not None:
                        self.assertEqual(normalized, previous)
                    previous = normalized


class ImageFindingsTest(unittest.TestCase):
    def test_a_good_image_has_none(self) -> None:
        self.assertEqual(image_run.image_findings(GOOD_CONFIG), [])

    def test_root_a_wrong_entrypoint_and_a_missing_label_are_found(self) -> None:
        config = {"User": "", "Entrypoint": ["/bin/sh"], "Labels": {}}
        findings = image_run.image_findings(config)
        self.assertEqual(len(findings), 2 + len(image_run.REQUIRED_LABELS))
        self.assertTrue(any("runs as" in f for f in findings))
        self.assertTrue(any("entrypoint" in f for f in findings))

    def test_labels_that_are_no_mapping_are_missing_labels(self) -> None:
        config = {**GOOD_CONFIG, "Labels": None}
        self.assertEqual(len(image_run.image_findings(config)), len(image_run.REQUIRED_LABELS))


class ContainerFindingsTest(unittest.TestCase):
    GOOD = {"HostConfig": {"ReadonlyRootfs": True, "SecurityOpt": ["no-new-privileges"]}}

    def test_a_hardened_container_has_none(self) -> None:
        self.assertEqual(image_run.container_findings(self.GOOD), [])

    def test_the_docker_spelling_of_the_option_counts(self) -> None:
        inspect = {
            "HostConfig": {"ReadonlyRootfs": True, "SecurityOpt": ["no-new-privileges=true"]}
        }
        self.assertEqual(image_run.container_findings(inspect), [])

    def test_a_writable_root_capabilities_and_privileges_are_found(self) -> None:
        inspect = {
            "HostConfig": {"ReadonlyRootfs": False, "SecurityOpt": []},
            "EffectiveCaps": ["x"],
        }
        self.assertEqual(len(image_run.container_findings(inspect)), 3)

    def test_a_container_without_host_config_is_a_finding(self) -> None:
        self.assertEqual(len(image_run.container_findings({})), 1)


class AnswerFindingsTest(unittest.TestCase):
    def findings(self, **changes: object) -> list[str]:
        answers = {**GOOD_ANSWERS, **changes}
        return image_run.answer_findings(**answers)  # type: ignore[arg-type]

    def test_good_answers_have_none(self) -> None:
        self.assertEqual(self.findings(), [])

    def test_every_wrong_answer_is_found(self) -> None:
        cases = {
            "health": (500, ""),
            "ready": (503, ""),
            "anonymous": (200, "{}"),
            "post": 200,
            "metrics": (200, "nothing"),
            "request_id": None,
        }
        for name, value in cases.items():
            with self.subTest(name):
                self.assertEqual(len(self.findings(**{name: value})), 1)


class StackTest(unittest.TestCase):
    def test_commands_match_the_documented_alternatives(self) -> None:
        projects = set()
        for engine in ("docker", "podman"):
            with (
                self.subTest(engine),
                patch("image_run.run_stack_command") as run,
                patch("image_run.wait_stack") as ready,
                patch.dict(
                    os.environ,
                    COMPOSE_PROJECT_NAME="developer",
                    HTTP_PORT="18080",
                    WEB_PORT="13000",
                ),
            ):
                run.return_value.returncode = 0
                run.return_value.stdout = b"0\n"
                image_run.check_stack(f"{engine} compose")
                prefix = [engine, "compose", "--profile", "app"]
                start = [*prefix, "up", "--build", "--detach"]
                calls = run.call_args_list
                self.assertEqual(calls[0].args[0], start)
                self.assertEqual(calls[-1].args[0], [*prefix, "down", "--volumes"])
                project = calls[0].kwargs["env"]["COMPOSE_PROJECT_NAME"]
                self.assertNotEqual(project, "developer")
                self.assertNotIn(project, projects)
                projects.add(project)
                self.assertIn(f"label=com.docker.compose.project={project}", calls[1].args[0])
                self.assertIn("label=com.docker.compose.service=migrate", calls[1].args[0])
                for invocation in calls:
                    self.assertEqual(invocation.kwargs["cwd"], ROOT)
                    self.assertEqual(invocation.kwargs["env"]["HTTP_PORT"], "8080")
                    self.assertEqual(invocation.kwargs["env"]["WEB_PORT"], "3000")
                    self.assertGreater(invocation.kwargs["timeout"], 0)
                    self.assertEqual(invocation.kwargs["env"]["COMPOSE_PROJECT_NAME"], project)
                ready.assert_called_once()
                self.assertEqual(
                    calls[-2].args[0],
                    [
                        "pnpm",
                        "--filter",
                        "@inbox-agent/app",
                        "exec",
                        "playwright",
                        "test",
                        "--config=playwright.image.ts",
                    ],
                )
                guide = "01.getting-started/1.run-inbox-agent.md"
                for path in ("README.md", f"docs/{guide}", f"docs/de/{guide}"):
                    lines = (ROOT / path).read_text(encoding="utf-8").splitlines()
                    self.assertIn(" ".join(start), [line.strip() for line in lines], path)

    def test_startup_timeout_stops_the_provider_before_cleanup(self) -> None:
        with TemporaryDirectory() as directory:
            lock = Path(directory) / "provider"
            launcher = """
import fcntl, os, sys, time
if os.fork() == 0:
    with open(sys.argv[1], "w") as file:
        fcntl.flock(file, fcntl.LOCK_EX)
        file.write("started")
        file.flush()
        time.sleep(10)
else:
    os.wait()
"""
            start = [sys.executable, "-S", "-c", launcher, str(lock)]
            cleanup = [sys.executable, "-S", "-c", "pass"]
            with (
                patch("image_run.compose_command", side_effect=[start, cleanup]),
                patch("image_run.STARTUP_TIMEOUT", 2),
                self.assertRaisesRegex(RuntimeError, "startup timed out"),
            ):
                image_run.check_stack("podman compose")
            with lock.open(encoding="utf-8") as file:
                self.assertEqual(file.read(), "started")
                fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)

    def test_project_override_never_reaches_cleanup(self) -> None:
        with patch("image_run.run_stack_command") as run, self.assertRaises(RuntimeError):
            image_run.check_stack("docker compose -p developer")
        run.assert_not_called()

    def test_partial_start_and_failed_migration_always_remove_volumes(self) -> None:
        ok = subprocess.CompletedProcess([], 0, b"")
        migration = subprocess.CompletedProcess([], 0, b"abc\n")
        for reason, results in (
            ("startup timed out", [subprocess.TimeoutExpired([], 900)]),
            ("startup failed", [subprocess.CompletedProcess([], 1, b"private")]),
            (
                "browser failed",
                [
                    ok,
                    migration,
                    subprocess.CompletedProcess([], 0, b"0"),
                    subprocess.CompletedProcess([], 1, b"private"),
                ],
            ),
            ("migration failed", [ok, migration, subprocess.CompletedProcess([], 0, b"1")]),
        ):
            with (
                self.subTest(reason),
                patch("image_run.wait_stack"),
                patch("image_run.run_stack_command", side_effect=[*results, ok]) as run,
            ):
                with self.assertRaisesRegex(RuntimeError, reason) as error:
                    image_run.check_stack("docker compose")
                self.assertNotIn("private", str(error.exception))
                self.assertEqual(run.call_args.args[0][-2:], ["down", "--volumes"])
                if reason == "migration failed":
                    self.assertEqual(run.call_args_list[-2].args[0], ["docker", "wait", "abc"])

    def test_wait_retries_until_both_endpoints_answer(self) -> None:
        ready = (200, {}, '{"status":"ready"}')
        request = Mock(
            side_effect=[
                ConnectionRefusedError(),
                (503, {}, ""),
                ready,
                (200, {}, "wrong page"),
                ready,
                (200, {}, '<div id="__nuxt"></div>'),
            ]
        )
        sleep = Mock()
        image_run.wait_stack(request, lambda: 0, sleep)
        api = call("http://127.0.0.1:8080/readyz")
        web = call("http://127.0.0.1:3000/")
        self.assertEqual(request.call_args_list, [api, api, api, web, api, web])
        self.assertEqual(sleep.call_count, 3)

    def test_wait_stops_at_deadline(self) -> None:
        request = Mock(return_value=(200, {}, "not ready"))
        with self.assertRaisesRegex(RuntimeError, "60s"):
            image_run.wait_stack(request, Mock(side_effect=[0, 0, 60]), Mock())
        request.assert_called_once_with("http://127.0.0.1:8080/readyz")


class MainTest(unittest.TestCase):
    def test_wrong_usage_returns_two(self) -> None:
        self.assertEqual(image_run.main([]), 2)


if __name__ == "__main__":
    unittest.main()
