# SPDX-License-Identifier: Elastic-2.0
"""Builds the API image and runs it as hardened as a user can.

The check fails when the image has a shell, runs as root, lacks a label, does not start with a
read-only file system and all capabilities dropped, does not answer its health check, or does not
stop with exit code 0 on SIGTERM. The server needs a database, so the check starts a PostgreSQL in
a network of its own, migrates it with the image and then runs the server with its ports published
on the loopback address. It reads real answers: the probes, that the API refuses a request without
a sign-in, the metrics and the request ID header.

The check also starts the app profile from the checkout and verifies migration, API and web.
The image is built from the root of the repository with the Containerfile that ships.

Usage:
    python scripts/image_run.py "<compose command>"

The container engine is the first word of the Compose command.
"""

from __future__ import annotations

import json
import os
import shlex
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable, Mapping, Sequence
from http.client import HTTPException
from pathlib import Path

from compose_images import COMPOSE, postgres_image

ROOT = Path(__file__).resolve().parent.parent
PROGRAM = "inbox-agent"
IMAGE = f"localhost/{PROGRAM}-api:check"
HTTP_PORT = 8080
STARTUP_TIMEOUT = 900
METRICS_PORT = 9090
REQUIRED_LABELS = (
    "org.opencontainers.image.title",
    "org.opencontainers.image.source",
    "org.opencontainers.image.licenses",
    "org.opencontainers.image.version",
    "org.opencontainers.image.revision",
)
HEALTH_WAIT_SECONDS = 20
NETWORK = f"{PROGRAM}-check"
DATABASE = f"{PROGRAM}-check-postgres"
# The two roles and the owner of the database, the files that compose.yaml runs too.
INIT_FILES = {"roles.sql": "10-roles.sql", "owner.sql": "20-owner.sql"}
# The settings the server needs to start. The values are made up: the check signs nobody in.
SETTINGS = {
    "INBOX_AGENT_DATABASE_URL": (
        f"postgres://inbox_agent_app:inbox_agent_app@{DATABASE}:5432/inbox_agent?sslmode=disable"
    ),
    "INBOX_AGENT_MIGRATE_DATABASE_URL": (
        f"postgres://inbox_agent_owner:inbox_agent_owner@{DATABASE}:5432/inbox_agent"
        "?sslmode=disable"
    ),
    "INBOX_AGENT_APP_URL": "http://localhost:3000",
    "INBOX_AGENT_ALLOWED_HOSTS": "127.0.0.1",
    "INBOX_AGENT_OIDC_ISSUER": "http://localhost:1",
    "INBOX_AGENT_OIDC_CLIENT_ID": "check",
    "INBOX_AGENT_OIDC_CLIENT_SECRET": "check",
    "INBOX_AGENT_ALLOWED_EMAILS": "user@example.com",
    "INBOX_AGENT_SECRETS_ENCRYPTION_KEY": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
}


def engine_of(compose: str) -> str:
    """Returns the container engine, the first word of the Compose command."""
    return shlex.split(compose)[0]


def build_command(engine: str) -> list[str]:
    """The build of the image, from the root of the repository."""
    return [engine, "build", "--file", "build/api/Containerfile", "--tag", IMAGE, "."]


def hardened_run_command(
    engine: str, container: str, image: str, arguments: Sequence[str] = ()
) -> list[str]:
    """Runs the image detached, read-only and without capabilities, with its ports published."""
    command = [
        engine, "run", "--detach", "--name", container, "--read-only",
        "--cap-drop=ALL", "--security-opt=no-new-privileges", "--network", NETWORK,
    ]  # fmt: skip
    if engine.endswith("podman"):
        # Podman mounts a tmpfs under a read-only root by default. Docker does not.
        command.insert(command.index("--read-only") + 1, "--read-only-tmpfs=false")
    for key, value in SETTINGS.items():
        command += ["--env", f"{key}={value}"]
    command += [
        "--publish",
        f"127.0.0.1::{HTTP_PORT}",
        "--publish",
        f"127.0.0.1::{METRICS_PORT}",
    ]
    return [*command, image, *arguments]


def database_command(engine: str, database: str) -> list[str]:
    command = [
        engine, "run", "--detach", "--name", DATABASE, "--network", NETWORK,
        "--env", "POSTGRES_USER=postgres", "--env", "POSTGRES_PASSWORD=postgres",
        "--env", "POSTGRES_DB=inbox_agent",
    ]  # fmt: skip
    for source, target in INIT_FILES.items():
        path = ROOT / "build" / "postgres" / source
        command += ["--volume", f"{path}:/docker-entrypoint-initdb.d/{target}:ro,z"]
    return [*command, database]


def image_findings(config: Mapping[str, object]) -> list[str]:
    """Findings in the configuration of an image, as `podman image inspect` shows it."""
    findings = []
    if config.get("User") != "65532:65532":
        findings.append(f"the image runs as {config.get('User')!r}, want '65532:65532'")
    if config.get("Entrypoint") != [f"/{PROGRAM}"]:
        findings.append(f"the entrypoint is {config.get('Entrypoint')!r}, want ['/{PROGRAM}']")
    labels = config.get("Labels") or {}
    if not isinstance(labels, dict):
        labels = {}
    findings += [f"the label {name} is missing" for name in REQUIRED_LABELS if not labels.get(name)]
    return findings


def container_findings(inspect: Mapping[str, object]) -> list[str]:
    """Findings in the way a container was started. Dropped capabilities leave none in the sets."""
    host = inspect.get("HostConfig")
    if not isinstance(host, dict):
        return ["the container has no HostConfig"]
    findings = []
    if host.get("ReadonlyRootfs") is not True:
        findings.append("the root file system is writable")
    if inspect.get("EffectiveCaps") or inspect.get("BoundingCaps"):
        findings.append("the container holds capabilities")
    if "no-new-privileges" not in [
        str(option).split(":")[0].split("=")[0] for option in host.get("SecurityOpt") or []
    ]:
        findings.append("the container may gain privileges")
    return findings


def answer_findings(
    health: tuple[int, str],
    ready: tuple[int, str],
    anonymous: tuple[int, str],
    post: int,
    metrics: tuple[int, str],
    request_id: str | None,
) -> list[str]:
    """Findings in the answers of a published container."""
    findings = []
    if health[0] != 200 or '"ok"' not in health[1]:
        findings.append(f"/healthz answers {health[0]}")
    if ready[0] != 200 or '"ready"' not in ready[1]:
        findings.append(f"/readyz answers {ready[0]}")
    if anonymous[0] != 401 or "unauthenticated" not in anonymous[1]:
        findings.append(f"/v1/me without a sign-in answers {anonymous[0]}")
    if post != 405:
        findings.append(f"POST /healthz answers {post}, want 405")
    if metrics[0] != 200 or "http_server_request_duration_seconds_count" not in metrics[1]:
        findings.append(f"/metrics answers {metrics[0]} without the request counter")
    if not request_id:
        findings.append("the answer has no X-Request-ID header")
    return findings


def run(command: Sequence[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    """Runs a command in the repository and returns its output."""
    print("+", *command[:2], flush=True)
    result = subprocess.run(  # noqa: S603
        list(command), cwd=ROOT, check=False, text=True, capture_output=True
    )
    if check and result.returncode != 0:
        raise RuntimeError(f"{command[0]} failed ({result.returncode})")
    return result


def inspect_json(engine: str, kind: str, name: str) -> dict[str, object]:
    data = json.loads(run([engine, kind, "inspect", name]).stdout)
    if not isinstance(data, list) or not data:
        raise RuntimeError(f"{kind} inspect {name} returned no data")
    return data[0]


def wait_healthy(engine: str, container: str) -> None:
    """Polls the health command of the binary inside the container."""
    deadline = time.monotonic() + HEALTH_WAIT_SECONDS
    while time.monotonic() < deadline:
        if (
            run([engine, "exec", container, f"/{PROGRAM}", "healthcheck"], check=False).returncode
            == 0
        ):
            return
        time.sleep(0.5)
    raise RuntimeError(f"{container} is not healthy after {HEALTH_WAIT_SECONDS}s")


def fetch(url: str, method: str = "GET") -> tuple[int, dict[str, str], str]:
    request = urllib.request.Request(url, method=method)  # noqa: S310
    try:
        with urllib.request.urlopen(request, timeout=5) as response:  # noqa: S310
            return response.status, dict(response.headers), response.read().decode()
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read().decode()


def compose_command(compose: str, *args: str) -> list[str]:
    return [*shlex.split(compose), "--profile", "app", *args]


def wait_stack(
    request: Callable[[str], tuple[int, dict[str, str], str]],
    clock: Callable[[], float],
    sleep: Callable[[float], None],
) -> None:
    deadline = clock() + 60
    while clock() < deadline:
        try:
            status, _, body = request("http://127.0.0.1:8080/readyz")
            if status == 200 and '"ready"' in body:
                status, _, body = request("http://127.0.0.1:3000/")
                if status == 200 and 'id="__nuxt"' in body:
                    return
        except OSError, HTTPException:
            # A published port can refuse or close connections during startup.
            pass
        sleep(1)
    raise RuntimeError("Compose API or web app did not become ready in 60s")


def run_stack_command(
    command: list[str], *, cwd: Path, env: Mapping[str, str], timeout: int
) -> subprocess.CompletedProcess[bytes]:
    # Compose can launch a separate provider. Stop both before project teardown.
    with subprocess.Popen(
        command,
        cwd=cwd,
        env=env,
        start_new_session=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    ) as process:
        try:
            stdout, _ = process.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            raise
        return subprocess.CompletedProcess(command, process.returncode, stdout)


def check_stack(compose: str) -> None:
    """Run the documented quick start with a fresh project and its own volumes."""
    # A CLI project flag would override COMPOSE_PROJECT_NAME, including during teardown.
    if shlex.split(compose)[1:] != ["compose"]:
        raise RuntimeError("expected an engine and compose without extra options")
    project = f"{PROGRAM}-check-{uuid.uuid4().hex}"
    env = {
        **os.environ,
        "COMPOSE_PROJECT_NAME": project,
        "COMPOSE_FILE": "compose.yaml",
        "HTTP_PORT": str(HTTP_PORT),
        "WEB_PORT": "3000",
    }
    engine = engine_of(compose)

    def execute(command: list[str], step: str, timeout: int) -> str:
        try:
            result = run_stack_command(command, cwd=ROOT, env=env, timeout=timeout)
        except subprocess.TimeoutExpired:
            raise RuntimeError(f"Compose {step} timed out after {timeout}s") from None
        if result.returncode:
            raise RuntimeError(f"Compose {step} failed ({result.returncode})")
        return result.stdout.decode().strip()

    try:
        execute(compose_command(compose, "up", "--build", "--detach"), "startup", STARTUP_TIMEOUT)
        # Query the engine so exited jobs are visible with either Compose provider.
        migration = execute(
            [
                engine,
                "ps",
                "-aq",
                "--filter",
                f"label=com.docker.compose.project={project}",
                "--filter",
                "label=com.docker.compose.service=migrate",
            ],
            "migration lookup",
            15,
        )
        if len(migration.split()) != 1:
            raise RuntimeError("expected one Compose migration container")
        if execute([engine, "wait", migration], "migration", 60) != "0":
            raise RuntimeError("Compose migration failed")
        wait_stack(fetch, time.monotonic, time.sleep)
        execute(
            [
                "pnpm",
                "--filter",
                "@inbox-agent/app",
                "exec",
                "playwright",
                "test",
                "--config=playwright.image.ts",
            ],
            "browser",
            180,
        )
    finally:
        execute(compose_command(compose, "down", "--volumes"), "cleanup", 90)


def published_address(engine: str, container: str, port: int) -> str:
    return run([engine, "port", container, f"{port}/tcp"]).stdout.split()[0]


def stop_and_check_exit(engine: str, container: str) -> list[str]:
    run([engine, "stop", "--time", "15", container])
    state = inspect_json(engine, "container", container).get("State")
    code = state.get("ExitCode") if isinstance(state, dict) else None
    return [] if code == 0 else [f"{container} exited with {code} on SIGTERM"]


def check_published(engine: str, container: str) -> list[str]:
    """Reads real answers from an image that publishes its ports."""
    base = f"http://{published_address(engine, container, HTTP_PORT)}"
    metrics_base = f"http://{published_address(engine, container, METRICS_PORT)}"
    health = fetch(base + "/healthz")
    return answer_findings(
        (health[0], health[2]),
        fetch(base + "/readyz")[::2],
        fetch(base + "/v1/me")[::2],
        fetch(base + "/healthz", "POST")[0],
        fetch(metrics_base + "/metrics")[::2],
        {k.lower(): v for k, v in health[1].items()}.get("x-request-id"),
    )


def check_image(engine: str, image: str, database: str) -> list[str]:
    """Runs the image against a database of its own."""
    findings = image_findings(_config(inspect_json(engine, "image", image)))
    shell = run(
        [engine, "run", "--rm", "--entrypoint", "/bin/sh", image, "-c", "true"], check=False
    )
    if shell.returncode == 0:
        findings.append("the image has a shell")
    container = f"{PROGRAM}-check-api"
    migration = f"{PROGRAM}-check-migrate"
    cleanup = [
        [engine, "rm", "--force", "--volumes", container, migration, DATABASE],
        [engine, "network", "rm", NETWORK],
    ]
    for command in cleanup:
        run(command, check=False)
    try:
        run([engine, "network", "create", NETWORK])
        run(database_command(engine, database))
        # The migration waits for the database itself.
        run(hardened_run_command(engine, migration, image, ["migrate"]))
        if run([engine, "wait", migration]).stdout.strip() != "0":
            raise RuntimeError("the migration failed")
        run(hardened_run_command(engine, container, image))
        wait_healthy(engine, container)
        findings += container_findings(inspect_json(engine, "container", container))
        findings += check_published(engine, container)
        findings += stop_and_check_exit(engine, container)
    finally:
        for command in cleanup:
            run(command, check=False)
    return findings


def _config(inspected: Mapping[str, object]) -> Mapping[str, object]:
    config = inspected.get("Config")
    return config if isinstance(config, dict) else {}


def main(argv: Sequence[str], compose: Path = COMPOSE) -> int:
    if len(argv) != 1:
        print("usage: image_run.py <compose command>", file=sys.stderr)
        return 2
    engine = engine_of(argv[0])
    try:
        # Validate the Compose pin before even building the API.
        database = postgres_image(compose)
        run(build_command(engine))
        findings = check_image(engine, IMAGE, database)
        check_stack(argv[0])
    except (OSError, RuntimeError, ValueError) as error:
        print(f"image run: {error}", file=sys.stderr)
        return 1
    for finding in findings:
        print(f"image run: {finding}", file=sys.stderr)
    print("image run:", "failed" if findings else "ok")
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
