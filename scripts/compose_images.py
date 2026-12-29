# SPDX-License-Identifier: Elastic-2.0
"""Read the pinned database image from the block mappings in compose.yaml."""

import re
from pathlib import Path

COMPOSE = Path(__file__).resolve().parent.parent / "compose.yaml"
type Line = tuple[int, int, str]


def _child(path: Path, lines: list[Line], key: str) -> tuple[int, str, list[Line]]:
    """Inspect direct keys only. Keep the matching block for the next lookup."""
    found = None
    children: list[Line] = []
    active = False
    for number, indent, text in lines:
        if indent > lines[0][1]:
            if active:
                children.append((number, indent, text))
            continue
        match = re.fullmatch(r"""(['"]?)([\w.-]+)\1 *:(?:\s+(.*))?""", text)
        if indent < lines[0][1] or not match:
            raise ValueError(f"{path}:{number}: expected a simple mapping for {key}")
        active = match[2] == key
        if active:
            if found:
                raise ValueError(f"{path}:{number}: duplicate {key}")
            value = re.split(r"\s+#", match[3] or "", maxsplit=1)[0].rstrip()
            found = number, "" if value.startswith("#") else value
    if not found:
        raise ValueError(f"{path}: missing {key}")
    return *found, children


def _qualify(value: str) -> str | None:
    pin = re.fullmatch(
        r"""(['"]?)([^'"]+)(:[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}@sha256:[0-9a-fA-F]{64})\1""",
        value,
    )
    if not pin:
        return None
    parts = pin[2].split("/")
    host = parts[0]
    if len(parts) == 1:
        registry = "docker.io/library"
    elif "." in host or ":" in host or host == "localhost":
        label = r"[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?"
        if not re.fullmatch(rf"{label}(?:\.{label})*(?::[0-9]+)?", host):
            return None
        registry = parts.pop(0)
    else:
        registry = "docker.io"
    component = r"[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*"
    if not all(re.fullmatch(component, part) for part in parts):
        return None
    repository = "/".join([registry, *parts])
    return repository + pin[3] if len(repository) <= 255 else None


def postgres_image(path: Path = COMPOSE) -> str:
    try:
        source = path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as error:
        raise ValueError(f"{path}: cannot read Compose file") from error

    lines: list[Line] = []
    for number, line in enumerate(source.splitlines(), 1):
        text = line.lstrip(" ")
        if text and not text.startswith("#"):
            lines.append((number, len(line) - len(text), text.rstrip()))
    for key in ("services", "postgres"):
        number, value, lines = _child(path, lines, key)
        if value or not lines:
            raise ValueError(f"{path}:{number}: expected a block mapping for {key}")
    number, value, children = _child(path, lines, "image")
    image = _qualify(value)
    if children or not image:
        raise ValueError(f"{path}:{number}: expected a Postgres image with tag and sha256 digest")
    return image
