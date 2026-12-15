#!/usr/bin/env python3
"""
Validate Replacer's offline SymSpell frequency dictionaries in crates/engine/data/.

Checks entry syntax (<word> <freq>), encoding safety, duplicate entries, and presence
of common autocorrect target words without modifying any desktop binary dependencies.
"""

from __future__ import annotations

import pathlib
import sys

DATA_DIR = pathlib.Path(__file__).resolve().parents[2] / "crates" / "engine" / "data"

ENGLISH_GOLDEN_TARGETS = [
    "the",
    "definitely",
    "receive",
    "separate",
    "occurred",
    "until",
    "without",
    "because",
    "language",
    "keyboard",
]


def audit_file(path: pathlib.Path) -> tuple[int, int, list[str]]:
    seen: set[str] = set()
    duplicates = 0
    bad_lines: list[str] = []
    count = 0

    for lineno, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw.strip()
        if not line:
            continue
        parts = line.split()
        if len(parts) != 2:
            bad_lines.append(f"{path.name}:{lineno}: expected 2 columns, got {len(parts)}")
            continue
        word, freq_str = parts
        try:
            freq = int(freq_str)
            if freq <= 0:
                raise ValueError("non-positive")
        except ValueError:
            bad_lines.append(f"{path.name}:{lineno}: invalid frequency '{freq_str}'")
            continue

        low = word.lower()
        if low in seen:
            duplicates += 1
        seen.add(low)
        count += 1

    if path.name == "en_us_frequency.txt":
        for target in ENGLISH_GOLDEN_TARGETS:
            if target not in seen:
                bad_lines.append(f"{path.name}: missing golden target '{target}'")

    return count, duplicates, bad_lines


def main() -> int:
    if not DATA_DIR.is_dir():
        print(f"Data directory not found: {DATA_DIR}", file=sys.stderr)
        return 1

    files = sorted(DATA_DIR.glob("*_frequency.txt"))
    if not files:
        print(f"No *_frequency.txt files in {DATA_DIR}", file=sys.stderr)
        return 1

    total_errors: list[str] = []
    for path in files:
        count, dups, errs = audit_file(path)
        print(f"{path.name:24s} entries={count:7d} duplicates={dups}")
        total_errors.extend(errs)

    if total_errors:
        print("\nValidation errors:", file=sys.stderr)
        for err in total_errors[:25]:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print("\nAll frequency dictionaries validated cleanly.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
