# Copyright (c) 2026 LFC Foundry. MIT License.
"""Resolve an existing file only when its canonical path stays under root."""
from pathlib import Path


def resolve_file_within(root, relative):
    try:
        root = Path(root).resolve(strict=True)
        relative = Path(relative)
        if relative.is_absolute():
            return None
        candidate = (root / relative).resolve(strict=True)
        candidate.relative_to(root)
        if candidate == root or not candidate.is_file():
            return None
        return candidate
    except (OSError, RuntimeError, ValueError):
        return None
