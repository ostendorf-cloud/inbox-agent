# SPDX-License-Identifier: Elastic-2.0
"""Tests of the narrow Compose image reader."""

import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

from compose_images import postgres_image  # noqa: E402

PREFIX = "services:\n  postgres:\n    image: "
PIN = ":v1.2-alpine@sha256:" + "a" * 64


class ComposeTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "compose.yaml"

    def test_only_direct_image_and_qualified_names(self) -> None:
        for name, expected in (
            ("pg", "docker.io/library/pg"),
            ("team/pg", "docker.io/team/pg"),
            ("registry.example/team/pg", "registry.example/team/pg"),
            ("registry:5000/pg", "registry:5000/pg"),
            ("localhost/pg", "localhost/pg"),
        ):
            for quote in ("", "'", '"'):
                self.path.write_text(
                    f"""x-other:
  services:
    postgres:
      image: unrelated
services: # services
   api:
      depends_on:
         postgres:
            image: unrelated
      image: unrelated

   postgres:
      environment:
         image: unrelated
      # image: ignored
      image: {quote}{name}{PIN}{quote} # pinned
   web:
      image: unrelated
volumes:
   postgres:
      image: unrelated
""",
                    encoding="utf-8",
                )
                self.assertEqual(postgres_image(self.path), expected + PIN)

    def test_unreadable(self) -> None:
        for content in (None, b"\xff"):
            if content:
                self.path.write_bytes(content)
            with self.assertRaises(ValueError) as caught:
                postgres_image(self.path)
            self.assertIn(str(self.path), str(caught.exception))

    def test_missing_duplicate_and_ambiguous(self) -> None:
        valid = PREFIX + "pg" + PIN + "\n"
        for content in (
            "",
            "volumes:",
            "services:\n  api:",
            "services:\n  postgres:\n    build: .",
            valid + valid,
            valid + "  postgres:",
            valid + "    'image': other",
            "services: {}",
            "services:\n  postgres: *alias",
            valid + "      extra",
            valid + "    <<: *other",
            valid + "   image: other",
        ):
            with self.subTest(content=content), self.assertRaises(ValueError):
                self.path.write_text(content, encoding="utf-8")
                postgres_image(self.path)

    def test_invalid_images_do_not_leak_the_value(self) -> None:
        for value in (
            "",
            "''",
            "# empty",
            PIN,
            "pg",
            "pg:tag",
            "pg//name" + PIN,
            "pg@sha256:" + "a" * 64,
            "pg:" + PIN,
            "pg" + PIN.replace(":v", ":-"),
            "pg" + PIN.replace("sha256", "sha512"),
            "pg" + PIN[:-1],
            "pg" + PIN + "a",
            "pg" + PIN[:-1] + "g",
            "'pg" + PIN,
            "pg" + PIN + "#comment",
            "secret value" + PIN,
        ):
            self.path.write_text(PREFIX + value, encoding="utf-8")
            with self.subTest(value=value), self.assertRaises(ValueError) as caught:
                postgres_image(self.path)
            self.assertIn(f"{self.path}:3:", str(caught.exception))
            self.assertNotIn("secret", str(caught.exception))
