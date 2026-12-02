# Copyright (c) 2026 LFC Foundry. MIT License.
import os
from pathlib import Path
import tempfile
import unittest

from task_a_paths import resolve_file_within


class ResolveFileWithinTests(unittest.TestCase):
    def test_containment_and_escapes(self):
        with tempfile.TemporaryDirectory(prefix="lfcp-path-check-") as tmp:
            base = Path(tmp)
            root = base / "allowed"
            sibling = base / "allowed-secret"
            root.mkdir()
            sibling.mkdir()
            (root / "ok.txt").write_text("ok")
            (sibling / "secret.txt").write_text("secret")

            self.assertEqual(resolve_file_within(root, "ok.txt"), (root / "ok.txt").resolve())
            self.assertIsNone(resolve_file_within(root, "../allowed-secret/secret.txt"))
            self.assertIsNone(resolve_file_within(root, "../../etc/passwd"))
            os.symlink(sibling, root / "linked", target_is_directory=True)
            self.assertIsNone(resolve_file_within(root, "linked/secret.txt"))


if __name__ == "__main__":
    unittest.main()
